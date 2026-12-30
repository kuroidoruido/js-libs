import { Buffer } from 'buffer';
import {
  emitDiagnostic,
  expandDiagnosticSecrets,
  type DiagnosticObserver,
} from '@anthonypena/git-core';
import { DiagnosticHeadRedactor } from './diagnostic-secrets';
import type {
  GitHttpRequest,
  GitHttpResponse,
  HttpClient,
} from 'isomorphic-git';

export interface TracedHttpOptions {
  /** The client every request is delegated to. */
  readonly http: HttpClient;
  /** Diagnostic namespace attached to every emitted entry. */
  readonly namespace: string;
  /** Optional observer receiving the structured entries. */
  readonly diagnostics?: DiagnosticObserver;
}

/** HTTP client with an operation-scoped diagnostic redaction seam. */
export interface TracedHttpClient extends HttpClient {
  /** Return a client that redacts the supplied values from its diagnostics. */
  withDiagnosticSecrets(secrets: readonly string[]): TracedHttpClient;
}

/** Body preview cap, in latin1 characters, matching the historical adapter. */
const PREVIEW_LIMIT = 120;

/** Query parameter names whose values must never appear in diagnostics. */
const SENSITIVE_QUERY_KEY =
  /token|password|secret|authorization|credential|key|sig/i;

/** Placeholder emitted for any non-absolute or unparseable URL (fail closed). */
const REDACTED_URL = '[redacted-url]';

/** URLSearchParams percent-encodes the placeholder brackets; restore them. */
function readable(url: string): string {
  return url.replaceAll('%5Bredacted%5D', '[redacted]');
}

/**
 * Clear userinfo and redact sensitive query values in place. Returns whether
 * anything was changed.
 */
function redactParsedUrl(url: URL): boolean {
  const sensitiveKeys = [...url.searchParams.keys()].filter((key) =>
    SENSITIVE_QUERY_KEY.test(key),
  );
  const hasUserinfo = url.username !== '' || url.password !== '';
  if (!hasUserinfo && sensitiveKeys.length === 0) return false;
  url.username = '';
  url.password = '';
  for (const key of sensitiveKeys) {
    url.searchParams.set(key, '[redacted]');
  }
  return true;
}

/**
 * Remove URL userinfo and sensitive query values so a serialized diagnostic
 * entry never contains a credential value. Fails closed: real isomorphic-git
 * request URLs are absolute, so any input that is not absolute or cannot be
 * parsed is replaced with {@link REDACTED_URL} rather than echoed — it may
 * embed userinfo or sensitive query values. An absolute URL with nothing to
 * redact is returned untouched.
 */
function sanitizeUrl(rawUrl: string): string {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return REDACTED_URL;
  }
  return redactParsedUrl(url) ? readable(url.toString()) : rawUrl;
}

/** The delegated client returns either an async iterator or a sync iterable. */
function asAsyncIterator(body: unknown): AsyncIterator<Uint8Array> {
  const b = body as AsyncIterable<Uint8Array> & Iterable<Uint8Array>;
  if (b[Symbol.asyncIterator]) return b[Symbol.asyncIterator]();
  const sync = b[Symbol.iterator]();
  return {
    next: async () => sync.next(),
    return: async (value) => {
      if (sync.return) return sync.return(value);
      return { value, done: true };
    },
    throw: async (error) => {
      if (sync.throw) return sync.throw(error);
      throw error;
    },
  };
}

interface TraceSummary {
  readonly bytes: number;
  readonly head: string;
}

/**
 * Adapt a sync or async body to a real {@link AsyncIterableIterator} that
 * counts bytes, keeps a bounded latin1 preview, and reports completion
 * exactly once. `next()` is available directly and via
 * `[Symbol.asyncIterator]()`; early `return()`/`throw()` forward their
 * arguments and the underlying results or errors unchanged. Termination is
 * latched when completion is seen OR when an early `return()`/`throw()`
 * begins (before delegating, so a rethrow cannot unlock it), which prevents
 * any late completion entry — including on `return()`→`next()` and
 * `throw()`→`next()` sequences and repeated post-completion `next()` calls.
 */
function traceBody(
  body: unknown,
  onComplete: (summary: TraceSummary) => void,
  secrets: readonly string[],
): AsyncIterableIterator<Uint8Array> {
  const iter = asAsyncIterator(body);
  const redactor = new DiagnosticHeadRedactor(secrets, PREVIEW_LIMIT);
  let count = 0;
  let terminated = false;

  const iterator: AsyncIterableIterator<Uint8Array> = {
    next: async () => {
      const result = await iter.next();
      const { value, done } = result;
      if (value) {
        count += value.byteLength;
        redactor.push(Buffer.from(value).toString('latin1'));
      }
      if (done && !terminated) {
        terminated = true;
        redactor.finish();
        onComplete({ bytes: count, head: redactor.value() });
      }
      return result;
    },
    return: async (value) => {
      // Latch before delegating: even if the underlying return() rethrows, no
      // later next() may emit a completion entry.
      terminated = true;
      if (iter.return) return iter.return(value);
      return { value, done: true };
    },
    throw: async (error) => {
      // Latch before delegating, same reasoning as return().
      terminated = true;
      if (iter.throw) return iter.throw(error);
      throw error;
    },
    [Symbol.asyncIterator]: () => iterator,
  };
  return iterator;
}

/**
 * Wrap a supplied HTTP client so ref advertisements (`info/refs`) and
 * upload-pack POSTs emit one structured diagnostic entry — URL, status, byte
 * count and a bounded body preview — after the response body completes.
 *
 * Unrelated requests and missing bodies pass through unchanged, sync and
 * async bodies are both adapted, and an early-terminated body delegates
 * `return()` without emitting a completion entry. Authentication headers are
 * never inspected or logged, and `Buffer` is imported explicitly from
 * `buffer` rather than assumed as a global. `withDiagnosticSecrets` scopes
 * redaction of URLs and response previews to one operation; `createGitPort`
 * applies that scope automatically for credential-bearing calls.
 */
export function createTracedHttp(options: TracedHttpOptions): TracedHttpClient {
  const build = (secrets: readonly string[]): TracedHttpClient => {
    const expandedSecrets = expandDiagnosticSecrets(secrets);
    return {
      request: async (req: GitHttpRequest): Promise<GitHttpResponse> => {
        const res = await options.http.request(req);
        const isInfoRefs = /info\/refs/.test(req.url);
        const isPackPost =
          /git-upload-pack$/.test(req.url) && (req.method ?? 'GET') === 'POST';
        if ((!isInfoRefs && !isPackPost) || !res.body) return res;

        const body = traceBody(
          res.body,
          ({ bytes, head }) => {
            emitDiagnostic(
              options,
              {
                level: 'info',
                scope: 'git.http',
                message: isInfoRefs ? 'info/refs' : 'upload-pack POST',
                details: {
                  url: sanitizeUrl(req.url),
                  status: res.statusCode,
                  bytes,
                  head,
                },
              },
              secrets,
            );
          },
          expandedSecrets,
        );
        return { ...res, body };
      },
      withDiagnosticSecrets: (additionalSecrets) =>
        build([...secrets, ...additionalSecrets]),
    };
  };
  return build([]);
}
