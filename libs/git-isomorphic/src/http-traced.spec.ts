import { Buffer } from 'buffer';
import type {
  DiagnosticEntry,
  DiagnosticObserver,
} from '@anthonypena/git-core';
import type {
  GitHttpRequest,
  GitHttpResponse,
  HttpClient,
} from 'isomorphic-git';
import { beforeEach, expect, test, vi } from 'vitest';
import { createTracedHttp } from './http-traced';

// Pure Node tests with the delegated HTTP client and observer faked: no network is used.

function request(url: string, method?: string): GitHttpRequest {
  return { url, method };
}

function response(body?: unknown, statusCode = 200): GitHttpResponse {
  return {
    url: 'https://example.invalid/response',
    statusCode,
    statusMessage: 'fixture status',
    body: body as GitHttpResponse['body'],
  };
}

async function collect(body: AsyncIterable<Uint8Array>): Promise<Uint8Array[]> {
  const chunks: Uint8Array[] = [];
  for await (const chunk of body) chunks.push(chunk);
  return chunks;
}

function bodyOf(res: GitHttpResponse): AsyncIterableIterator<Uint8Array> {
  if (!res.body)
    throw new Error('Expected a traced response body in this fixture');
  return res.body;
}

function returnOf(iterator: AsyncIterator<Uint8Array>) {
  if (!iterator.return)
    throw new Error('Expected an iterator return method in this fixture');
  return iterator.return();
}

function makeHarness() {
  const requestMock =
    vi.fn<(req: GitHttpRequest) => Promise<GitHttpResponse>>();
  const http: HttpClient = { request: requestMock };
  const entries: DiagnosticEntry[] = [];
  const observer: DiagnosticObserver = {
    emit: (entry) => entries.push(entry),
  };
  const client = createTracedHttp({
    http,
    namespace: 'fixture-ns',
    diagnostics: observer,
  });
  return { client, requestMock, entries };
}

beforeEach(() => {
  vi.resetAllMocks();
});

test('request passes through unrelated responses, missing bodies, and non-POST upload-pack URLs', async () => {
  const { client, requestMock, entries } = makeHarness();
  const unrelated = response([new Uint8Array([1])]);
  const missingBody = response();
  const packGet = response([new Uint8Array([2])]);
  requestMock
    .mockResolvedValueOnce(unrelated)
    .mockResolvedValueOnce(missingBody)
    .mockResolvedValueOnce(packGet);

  await expect(
    client.request(request('https://example.invalid/repo.git/other')),
  ).resolves.toBe(unrelated);
  await expect(
    client.request(request('https://example.invalid/repo.git/info/refs')),
  ).resolves.toBe(missingBody);
  await expect(
    client.request(request('https://example.invalid/repo.git/git-upload-pack')),
  ).resolves.toBe(packGet);
  expect(entries).toHaveLength(0);
});

test('an async info/refs body is preserved and emits one completion entry with its byte count and head', async () => {
  const { client, requestMock, entries } = makeHarness();
  async function* body() {
    yield new Uint8Array([65, 66]);
    yield new Uint8Array([67]);
  }
  requestMock.mockResolvedValue(response(body()));
  const req = request(
    'https://example.invalid/repo.git/info/refs?service=git-upload-pack',
  );

  const result = await client.request(req);
  // Completion-only: nothing is emitted before the body completes.
  expect(entries).toHaveLength(0);
  const chunks = await collect(bodyOf(result));
  expect(chunks.map((chunk) => [...chunk])).toEqual([[65, 66], [67]]);
  expect(entries).toHaveLength(1);
  expect(entries[0]).toMatchObject({
    level: 'info',
    namespace: 'fixture-ns',
    scope: 'git.http',
    message: 'info/refs',
    details: { url: req.url, status: 200, bytes: 3, head: 'ABC' },
  });
});

test('a sync upload-pack POST body is adapted to an async iterator and emits a completion entry', async () => {
  const { client, requestMock, entries } = makeHarness();
  requestMock.mockResolvedValue(
    response([new Uint8Array([80, 65]), new Uint8Array([76])], 201),
  );
  const req = request(
    'https://example.invalid/repo.git/git-upload-pack',
    'POST',
  );

  const result = await client.request(req);
  const chunks = await collect(bodyOf(result));
  expect(chunks.map((chunk) => [...chunk])).toEqual([[80, 65], [76]]);
  expect(entries).toHaveLength(1);
  expect(entries[0]).toMatchObject({
    level: 'info',
    namespace: 'fixture-ns',
    scope: 'git.http',
    message: 'upload-pack POST',
    details: { url: req.url, status: 201, bytes: 3, head: 'PAL' },
  });
});

test('the emitted head is capped at 120 latin1 characters while all bytes are counted', async () => {
  const { client, requestMock, entries } = makeHarness();
  async function* body() {
    yield Buffer.from('a'.repeat(100), 'latin1');
    yield Buffer.from('b'.repeat(50), 'latin1');
    yield Buffer.from('c', 'latin1');
  }
  requestMock.mockResolvedValue(response(body()));
  const req = request('https://example.invalid/repo.git/info/refs');

  const result = await client.request(req);
  await collect(bodyOf(result));
  expect(entries).toHaveLength(1);
  expect(entries[0]).toMatchObject({
    message: 'info/refs',
    details: {
      url: req.url,
      status: 200,
      bytes: 151,
      head: `${'a'.repeat(100)}${'b'.repeat(20)}`,
    },
  });
});

test('early return delegates to an async iterator without emitting a completion entry', async () => {
  const { client, requestMock, entries } = makeHarness();
  const iter = {
    next: vi
      .fn()
      .mockResolvedValue({ value: new Uint8Array([65]), done: false }),
    return: vi.fn().mockResolvedValue({ value: undefined, done: true }),
  };
  const body = { [Symbol.asyncIterator]: () => iter };
  requestMock.mockResolvedValue(response(body));

  const result = await client.request(
    request('https://example.invalid/repo.git/info/refs'),
  );
  const iterator = bodyOf(result)[Symbol.asyncIterator]();
  await expect(iterator.next()).resolves.toEqual({
    value: new Uint8Array([65]),
    done: false,
  });
  await expect(returnOf(iterator)).resolves.toEqual({
    value: undefined,
    done: true,
  });
  expect(iter.return).toHaveBeenCalledTimes(1);
  expect(entries).toHaveLength(0);
});

test('early return delegates to a sync iterator without emitting a completion entry', async () => {
  const { client, requestMock, entries } = makeHarness();
  const iter = {
    next: vi.fn().mockReturnValue({ value: new Uint8Array([66]), done: false }),
    return: vi.fn().mockReturnValue({ value: undefined, done: true }),
  };
  const body = { [Symbol.iterator]: () => iter };
  requestMock.mockResolvedValue(response(body));

  const result = await client.request(
    request('https://example.invalid/repo.git/info/refs'),
  );
  const iterator = bodyOf(result)[Symbol.asyncIterator]();
  await expect(iterator.next()).resolves.toEqual({
    value: new Uint8Array([66]),
    done: false,
  });
  await expect(returnOf(iterator)).resolves.toEqual({
    value: undefined,
    done: true,
  });
  expect(iter.return).toHaveBeenCalledTimes(1);
  expect(entries).toHaveLength(0);
});

test('diagnostics never contain credential values from URL userinfo or sensitive query parameters', async () => {
  const { client, requestMock, entries } = makeHarness();
  async function* body() {
    yield new Uint8Array([65]);
  }
  requestMock.mockResolvedValue(response(body()));
  const secret = 'FAKE_TOKEN_NOT_A_SECRET';
  const req = request(
    `https://fixture-user:${secret}@example.invalid/repo.git/info/refs?service=git-upload-pack&token=${secret}&api_key=${secret}`,
  );

  const result = await client.request(req);
  await collect(bodyOf(result));
  expect(entries).toHaveLength(1);
  const serialized = JSON.stringify(entries[0]);
  expect(serialized).not.toContain(secret);
  expect(serialized).not.toContain('fixture-user:');
  const url = (entries[0].details as Record<string, unknown>).url as string;
  expect(url).toContain('[redacted]');
  expect(url).toContain('https://example.invalid/repo.git/info/refs');
});

test('a clean URL is emitted unchanged', async () => {
  const { client, requestMock, entries } = makeHarness();
  async function* body() {
    yield new Uint8Array([65]);
  }
  requestMock.mockResolvedValue(response(body()));
  const req = request(
    'https://example.invalid/repo.git/info/refs?service=git-upload-pack',
  );

  const result = await client.request(req);
  await collect(bodyOf(result));
  expect(entries).toHaveLength(1);
  expect(entries[0].details).toMatchObject({ url: req.url });
});

test('no entry is emitted when no observer is supplied', async () => {
  const requestMock =
    vi.fn<(req: GitHttpRequest) => Promise<GitHttpResponse>>();
  const http: HttpClient = { request: requestMock };
  const client = createTracedHttp({ http, namespace: 'fixture-ns' });
  async function* body() {
    yield new Uint8Array([65]);
  }
  requestMock.mockResolvedValue(response(body()));

  const result = await client.request(
    request('https://example.invalid/repo.git/info/refs'),
  );
  const chunks = await collect(bodyOf(result));
  expect(chunks.map((chunk) => [...chunk])).toEqual([[65]]);
});

test('the traced body is a real AsyncIterableIterator with a direct next()', async () => {
  const { client, requestMock, entries } = makeHarness();
  async function* body() {
    yield new Uint8Array([65, 66]);
    yield new Uint8Array([67]);
  }
  requestMock.mockResolvedValue(response(body()));
  const req = request('https://example.invalid/repo.git/info/refs');

  const result = await client.request(req);
  const traced = result.body;
  if (!traced) throw new Error('Expected a traced body in this fixture');
  // Direct next(), without going through [Symbol.asyncIterator]().
  await expect(traced.next()).resolves.toEqual({
    value: new Uint8Array([65, 66]),
    done: false,
  });
  expect(entries).toHaveLength(0);
  await expect(traced.next()).resolves.toEqual({
    value: new Uint8Array([67]),
    done: false,
  });
  await expect(traced.next()).resolves.toEqual({
    value: undefined,
    done: true,
  });
  expect(entries).toHaveLength(1);
  expect(entries[0]).toMatchObject({
    message: 'info/refs',
    details: { bytes: 3, head: 'ABC' },
  });
  // [Symbol.asyncIterator]() returns the same iterator.
  expect(traced[Symbol.asyncIterator]()).toBe(traced);
});

test('early return() forwards its argument and the underlying result instead of forcing a default', async () => {
  const { client, requestMock, entries } = makeHarness();
  const underlyingResult = { value: 'sentinel-result', done: true };
  const iter = {
    next: vi
      .fn()
      .mockResolvedValue({ value: new Uint8Array([65]), done: false }),
    return: vi.fn().mockResolvedValue(underlyingResult),
  };
  const body = { [Symbol.asyncIterator]: () => iter };
  requestMock.mockResolvedValue(response(body));

  const result = await client.request(
    request('https://example.invalid/repo.git/info/refs'),
  );
  const traced = result.body;
  if (!traced || !traced.return) throw new Error('Expected a traced body');
  await expect(traced.return('forwarded-value')).resolves.toBe(
    underlyingResult,
  );
  expect(iter.return).toHaveBeenCalledWith('forwarded-value');
  expect(entries).toHaveLength(0);
});

test('early return() on a sync body forwards the argument and underlying result', async () => {
  const { client, requestMock, entries } = makeHarness();
  const underlyingResult = { value: 'sync-sentinel', done: true };
  const iter = {
    next: vi.fn().mockReturnValue({ value: new Uint8Array([66]), done: false }),
    return: vi.fn().mockReturnValue(underlyingResult),
  };
  const body = { [Symbol.iterator]: () => iter };
  requestMock.mockResolvedValue(response(body));

  const result = await client.request(
    request('https://example.invalid/repo.git/info/refs'),
  );
  const traced = result.body;
  if (!traced || !traced.return) throw new Error('Expected a traced body');
  await expect(traced.return('sync-forwarded')).resolves.toBe(underlyingResult);
  expect(iter.return).toHaveBeenCalledWith('sync-forwarded');
  expect(entries).toHaveLength(0);
});

test('a completion latch prevents duplicate entries when next() is called again after completion', async () => {
  const { client, requestMock, entries } = makeHarness();
  async function* body() {
    yield new Uint8Array([65]);
  }
  requestMock.mockResolvedValue(response(body()));
  const req = request('https://example.invalid/repo.git/info/refs');

  const result = await client.request(req);
  const traced = result.body;
  if (!traced) throw new Error('Expected a traced body');
  await collect(traced);
  expect(entries).toHaveLength(1);
  // Repeated post-completion next() calls forward the underlying result but
  // never emit a second entry.
  await expect(traced.next()).resolves.toEqual({
    value: undefined,
    done: true,
  });
  await expect(traced.next()).resolves.toEqual({
    value: undefined,
    done: true,
  });
  expect(entries).toHaveLength(1);
});

test('throw() forwards to the underlying iterator when present', async () => {
  const { client, requestMock, entries } = makeHarness();
  const failure = new Error('fixture stream failure');
  const iter = {
    next: vi
      .fn()
      .mockResolvedValue({ value: new Uint8Array([65]), done: false }),
    throw: vi.fn().mockResolvedValue({ value: undefined, done: true }),
  };
  const body = { [Symbol.asyncIterator]: () => iter };
  requestMock.mockResolvedValue(response(body));

  const result = await client.request(
    request('https://example.invalid/repo.git/info/refs'),
  );
  const traced = result.body;
  if (!traced || !traced.throw) throw new Error('Expected a traced body');
  await expect(traced.throw(failure)).resolves.toEqual({
    value: undefined,
    done: true,
  });
  expect(iter.throw).toHaveBeenCalledWith(failure);
  expect(entries).toHaveLength(0);
});

test('throw() rethrows when the underlying iterator has no throw method', async () => {
  const { client, requestMock, entries } = makeHarness();
  const body = {
    [Symbol.asyncIterator]: () => ({
      next: async () => ({ value: undefined, done: true }),
    }),
  };
  requestMock.mockResolvedValue(response(body));

  const result = await client.request(
    request('https://example.invalid/repo.git/info/refs'),
  );
  const traced = result.body;
  if (!traced || !traced.throw) throw new Error('Expected a traced body');
  const failure = new Error('fixture no-throw failure');
  await expect(traced.throw(failure)).rejects.toBe(failure);
  expect(entries).toHaveLength(0);
});

test('sanitizeUrl fails closed for malformed URLs: the sensitive original is never echoed', async () => {
  const { client, requestMock, entries } = makeHarness();
  async function* body() {
    yield new Uint8Array([65]);
  }
  requestMock.mockResolvedValue(response(body()));
  const secret = 'FAKE_TOKEN_NOT_A_SECRET';
  // Invalid authority (broken bracketed host) with embedded userinfo: neither
  // the absolute parse nor the dummy-origin parse can succeed.
  const req = request(`http://fixture-user:${secret}@[::1/info/refs`);

  const result = await client.request(req);
  await collect(result.body as AsyncIterableIterator<Uint8Array>);
  expect(entries).toHaveLength(1);
  const serialized = JSON.stringify(entries[0]);
  expect(serialized).not.toContain(secret);
  expect(serialized).not.toContain('fixture-user:');
  expect((entries[0].details as Record<string, unknown>).url).toBe(
    '[redacted-url]',
  );
});

test('sanitizeUrl fails closed for relative URLs with sensitive query values', async () => {
  const { client, requestMock, entries } = makeHarness();
  async function* body() {
    yield new Uint8Array([65]);
  }
  requestMock.mockResolvedValue(response(body()));
  const secret = 'FAKE_TOKEN_NOT_A_SECRET';
  const req = request(
    `/repo.git/info/refs?service=git-upload-pack&token=${secret}`,
  );

  const result = await client.request(req);
  await collect(result.body as AsyncIterableIterator<Uint8Array>);
  expect(entries).toHaveLength(1);
  const serialized = JSON.stringify(entries[0]);
  expect(serialized).not.toContain(secret);
  expect((entries[0].details as Record<string, unknown>).url).toBe(
    '[redacted-url]',
  );
});

test('sanitizeUrl fails closed for protocol-relative URLs with userinfo', async () => {
  const { client, requestMock, entries } = makeHarness();
  async function* body() {
    yield new Uint8Array([65]);
  }
  requestMock.mockResolvedValue(response(body()));
  const secret = 'FAKE_TOKEN_NOT_A_SECRET';
  const req = request(
    `//fixture-user:${secret}@example.invalid/repo.git/info/refs?token=${secret}`,
  );

  const result = await client.request(req);
  await collect(result.body as AsyncIterableIterator<Uint8Array>);
  expect(entries).toHaveLength(1);
  const serialized = JSON.stringify(entries[0]);
  expect(serialized).not.toContain(secret);
  expect(serialized).not.toContain('fixture-user:');
  expect((entries[0].details as Record<string, unknown>).url).toBe(
    '[redacted-url]',
  );
});

test('sanitizeUrl fails closed for clean relative and protocol-relative URLs too', async () => {
  const { client, requestMock, entries } = makeHarness();
  async function* body() {
    yield new Uint8Array([65]);
  }
  // Even with nothing sensitive to redact, non-absolute inputs are replaced:
  // real isomorphic-git request URLs are absolute, so there is no rawUrl
  // fallback at all.
  requestMock.mockResolvedValueOnce(response(body()));
  requestMock.mockResolvedValueOnce(response(body()));

  const relative = await client.request(
    request('/repo.git/info/refs?service=git-upload-pack'),
  );
  await collect(relative.body as AsyncIterableIterator<Uint8Array>);
  const protocolRelative = await client.request(
    request('//example.invalid/repo.git/info/refs?service=git-upload-pack'),
  );
  await collect(protocolRelative.body as AsyncIterableIterator<Uint8Array>);

  expect(entries).toHaveLength(2);
  for (const entry of entries) {
    expect((entry.details as Record<string, unknown>).url).toBe(
      '[redacted-url]',
    );
  }
});

test('return() latches termination before delegating: a later next() never emits a late completion entry', async () => {
  const { client, requestMock, entries } = makeHarness();
  // A real async generator: return() ends it, and a later next() reports done.
  async function* body() {
    yield new Uint8Array([65]);
    yield new Uint8Array([66]);
  }
  requestMock.mockResolvedValue(response(body()));

  const result = await client.request(
    request('https://example.invalid/repo.git/info/refs'),
  );
  const traced = result.body;
  if (!traced || !traced.return) throw new Error('Expected a traced body');
  await expect(traced.next()).resolves.toEqual({
    value: new Uint8Array([65]),
    done: false,
  });
  // Early termination begins here; the latch must already be set.
  await traced.return();
  // The generator is finished; next() reports done but must NOT emit.
  await expect(traced.next()).resolves.toEqual({
    value: undefined,
    done: true,
  });
  await expect(traced.next()).resolves.toEqual({
    value: undefined,
    done: true,
  });
  expect(entries).toHaveLength(0);
});

test('throw() latches termination before delegating, even when the underlying generator rethrows', async () => {
  const { client, requestMock, entries } = makeHarness();
  async function* body() {
    yield new Uint8Array([65]);
    yield new Uint8Array([66]);
  }
  requestMock.mockResolvedValue(response(body()));

  const result = await client.request(
    request('https://example.invalid/repo.git/info/refs'),
  );
  const traced = result.body;
  if (!traced || !traced.throw) throw new Error('Expected a traced body');
  await expect(traced.next()).resolves.toEqual({
    value: new Uint8Array([65]),
    done: false,
  });
  // A real async generator rethrows an uncaught injected error and finishes.
  const failure = new Error('fixture injected stream error');
  await expect(traced.throw(failure)).rejects.toBe(failure);
  // The generator is finished; next() reports done but must NOT emit, even
  // though the underlying throw() rethrew.
  await expect(traced.next()).resolves.toEqual({
    value: undefined,
    done: true,
  });
  expect(entries).toHaveLength(0);
});

test('operation-scoped secrets redact response previews without changing the body', async () => {
  const { client, requestMock, entries } = makeHarness();
  const token = 'FAKE_TOKEN_NOT_A_SECRET';
  async function* body() {
    yield new TextEncoder().encode(`advertisement ${token}`);
  }
  requestMock.mockResolvedValue(response(body()));
  const scoped = client.withDiagnosticSecrets([token]);

  const result = await scoped.request(
    request('https://example.invalid/repo.git/info/refs'),
  );
  const chunks = await collect(bodyOf(result));
  expect(new TextDecoder().decode(chunks[0])).toContain(token);
  expect(JSON.stringify(entries)).not.toContain(token);
  expect(entries[0]?.details?.head).toContain('[redacted]');
});

test('scoped HTTP preview redacts a boundary-crossing token before applying the cap', async () => {
  const { client, requestMock, entries } = makeHarness();
  const token = '0123456789ABCDEF';
  const original = `${'x'.repeat(110)}${token}tail`;
  async function* body() {
    yield new TextEncoder().encode(original.slice(0, 115));
    yield new TextEncoder().encode(original.slice(115));
  }
  requestMock.mockResolvedValue(response(body()));
  const scoped = client.withDiagnosticSecrets([token]);

  const result = await scoped.request(
    request('https://example.invalid/repo.git/info/refs'),
  );
  const chunks = await collect(bodyOf(result));
  expect(
    Buffer.from(chunks[0]).toString('utf8') +
      Buffer.from(chunks[1]).toString('utf8'),
  ).toBe(original);
  expect(entries[0]?.details?.head).toBe('x'.repeat(110) + '[redacted]');
  expect(JSON.stringify(entries)).not.toContain(token);
});
