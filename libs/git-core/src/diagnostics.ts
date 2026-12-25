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

function redact(text: string, secrets: readonly string[]): string {
  let result = text;
  for (const secret of secrets) {
    if (secret) result = result.split(secret).join('[redacted]');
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
      name: value.name,
      message: redact(value.message, secrets),
    };
    const code = (value as Error & { code?: unknown }).code;
    if (typeof code === 'string') result.code = redact(code, secrets);
    return result;
  }

  if (typeof value === 'object') {
    if (seen.has(value)) return '[circular]';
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
  options.diagnostics?.emit({
    ...entry,
    namespace: options.namespace,
    message: redact(entry.message, secrets),
    error: sanitize(entry.error, secrets, new WeakSet()),
    details: entry.details
      ? (sanitize(entry.details, secrets, new WeakSet()) as Readonly<
          Record<string, unknown>
        >)
      : undefined,
  });
}
