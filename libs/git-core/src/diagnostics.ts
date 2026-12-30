import { expandDiagnosticSecrets } from './diagnostic-secrets';

export type DiagnosticLevel = 'info' | 'error';

export interface DiagnosticEntry {
  readonly level: DiagnosticLevel;
  readonly namespace: string;
  readonly scope: string;
  readonly message: string;
  readonly error?: unknown;
  readonly details?: Readonly<Record<string, unknown>>;
}

export type DiagnosticEntryInput = Omit<DiagnosticEntry, 'namespace'>;

export interface DiagnosticObserver {
  emit(entry: DiagnosticEntry): void;
}

export interface DiagnosticOptions {
  readonly namespace: string;
  readonly diagnostics?: DiagnosticObserver;
}

const SENSITIVE_KEY = /token|password|secret|authorization|credential/i;
const REDACTED = '[redacted]';

interface SecretMatch {
  readonly index: number;
  readonly secret: string;
}

function findNextSecret(
  text: string,
  secrets: readonly string[],
  start: number,
): SecretMatch | undefined {
  let best: SecretMatch | undefined;
  for (const secret of secrets) {
    if (!secret) continue;
    const index = text.indexOf(secret, start);
    if (index < 0) continue;
    if (
      !best ||
      index < best.index ||
      (index === best.index && secret.length > best.secret.length)
    )
      best = { index, secret };
  }
  return best;
}

function redactPass(
  text: string,
  secrets: readonly string[],
  replacement: string,
): string {
  let result = '';
  let cursor = 0;
  while (cursor < text.length) {
    const match = findNextSecret(text, secrets, cursor);
    if (!match) return result + text.slice(cursor);
    result += text.slice(cursor, match.index) + replacement;
    cursor = match.index + match.secret.length;
  }
  return result;
}

function containsSecret(text: string, secrets: readonly string[]): boolean {
  for (const secret of secrets) {
    if (secret && text.includes(secret)) return true;
  }
  return false;
}

function redact(text: string, secrets: readonly string[]): string {
  if (!text || secrets.length === 0) return text;
  const marked = redactPass(text, secrets, REDACTED);
  if (!containsSecret(marked, secrets)) return marked;

  let result = text;
  // Every fallback pass removes a non-empty match, so this reaches a fixed point.
  while (containsSecret(result, secrets)) {
    result = redactPass(result, secrets, '');
  }
  return result;
}

function sanitize(
  value: unknown,
  secrets: readonly string[],
  seen: WeakSet<object>,
): unknown {
  if (typeof value === 'string') return redact(value, secrets);
  if (value === null || typeof value === 'number' || typeof value === 'boolean')
    return value;
  if (typeof value === 'bigint') return value.toString();
  if (
    value === undefined ||
    typeof value === 'function' ||
    typeof value === 'symbol'
  )
    return undefined;

  if (value instanceof Error) {
    const result: Record<string, unknown> = {
      name: redact(value.name, secrets),
      message: redact(value.message, secrets),
    };
    const code = (value as Error & { code?: unknown }).code;
    if (typeof code === 'string') result.code = redact(code, secrets);
    return result;
  }

  if (typeof value === 'object') {
    if (seen.has(value)) return redact('[circular]', secrets);
    seen.add(value);
    if (Array.isArray(value))
      return value.map((item) => sanitize(item, secrets, seen));

    const result: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      if (key.toLowerCase() === 'hastoken') {
        result[key] = Boolean(item);
        continue;
      }
      if (SENSITIVE_KEY.test(key)) continue;
      const clean = sanitize(item, secrets, seen);
      if (clean !== undefined) result[key] = clean;
    }
    return result;
  }

  return String(value);
}

/** Emit a structured entry without writing to the console or exposing supplied secrets. */
export function emitDiagnostic(
  options: DiagnosticOptions,
  entry: DiagnosticEntryInput,
  secrets: readonly string[] = [],
): void {
  const expandedSecrets = expandDiagnosticSecrets(secrets);
  options.diagnostics?.emit({
    ...entry,
    namespace: options.namespace,
    message: redact(entry.message, expandedSecrets),
    error: sanitize(entry.error, expandedSecrets, new WeakSet()),
    details: entry.details
      ? (sanitize(entry.details, expandedSecrets, new WeakSet()) as Readonly<
          Record<string, unknown>
        >)
      : undefined,
  });
}
