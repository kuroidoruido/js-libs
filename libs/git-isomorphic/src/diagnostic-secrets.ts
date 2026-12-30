const REDACTED = '[redacted]';

interface SecretMatch {
  readonly index: number;
  readonly secret: string;
}

/**
 * Incrementally redact a latin1 byte stream before applying a hard head cap.
 * Only a suffix that can begin a secret across the next chunk is retained;
 * emitted text can therefore never later become part of an undetected match.
 */
export class DiagnosticHeadRedactor {
  private pending = '';
  private head = '';
  private readonly secrets: readonly string[];

  constructor(
    secrets: readonly string[],
    private readonly limit: number,
  ) {
    this.secrets = [...secrets]
      .filter(Boolean)
      .sort((a, b) => b.length - a.length || a.localeCompare(b));
  }

  push(text: string): void {
    this.pending += text;
    this.drain(false);
  }

  finish(): void {
    this.drain(true);
  }

  value(): string {
    return this.head;
  }

  private drain(final: boolean): void {
    while (this.pending) {
      const match = this.findMatch();
      if (match) {
        this.append(this.pending.slice(0, match.index));
        this.append(REDACTED);
        this.pending = this.pending.slice(match.index + match.secret.length);
        continue;
      }
      if (final) {
        this.append(this.pending);
        this.pending = '';
        return;
      }

      const keep = this.prefixSuffixLength();
      const safeLength = this.pending.length - keep;
      if (safeLength <= 0) return;
      this.append(this.pending.slice(0, safeLength));
      this.pending = this.pending.slice(safeLength);
      return;
    }
  }

  private findMatch(): SecretMatch | undefined {
    let best: SecretMatch | undefined;
    for (const secret of this.secrets) {
      const index = this.pending.indexOf(secret);
      if (index < 0) continue;
      if (
        !best ||
        index < best.index ||
        (index === best.index && secret.length > best.secret.length)
      ) {
        best = { index, secret };
      }
    }
    return best;
  }

  private prefixSuffixLength(): number {
    let longest = 0;
    for (const secret of this.secrets) {
      const maximum = Math.min(secret.length - 1, this.pending.length);
      for (let length = maximum; length > longest; length -= 1) {
        if (this.pending.endsWith(secret.slice(0, length))) {
          longest = length;
          break;
        }
      }
    }
    return longest;
  }

  private append(text: string): void {
    if (!text || this.head.length >= this.limit) return;
    this.head += text.slice(0, this.limit - this.head.length);
  }
}
