function attempt(transform: () => string): string | undefined {
  try {
    return transform();
  } catch {
    // Malformed Unicode must not mask the operation's original diagnostic.
    return undefined;
  }
}

/** Encode UTF-8 bytes as latin1 characters without Node or DOM globals. */
function utf8Latin1(value: string): string {
  let result = '';
  for (let index = 0; index < value.length; index += 1) {
    let codePoint = value.charCodeAt(index);
    if (codePoint >= 0xd800 && codePoint <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        codePoint = 0x10000 + ((codePoint - 0xd800) << 10) + (next - 0xdc00);
        index += 1;
      } else {
        codePoint = 0xfffd;
      }
    } else if (codePoint >= 0xdc00 && codePoint <= 0xdfff) {
      codePoint = 0xfffd;
    }

    if (codePoint <= 0x7f) {
      result += String.fromCharCode(codePoint);
    } else if (codePoint <= 0x7ff) {
      result += String.fromCharCode(
        0xc0 | (codePoint >> 6),
        0x80 | (codePoint & 0x3f),
      );
    } else if (codePoint <= 0xffff) {
      result += String.fromCharCode(
        0xe0 | (codePoint >> 12),
        0x80 | ((codePoint >> 6) & 0x3f),
        0x80 | (codePoint & 0x3f),
      );
    } else {
      result += String.fromCharCode(
        0xf0 | (codePoint >> 18),
        0x80 | ((codePoint >> 12) & 0x3f),
        0x80 | ((codePoint >> 6) & 0x3f),
        0x80 | (codePoint & 0x3f),
      );
    }
  }
  return result;
}

/**
 * Expand secrets into representations found in errors, URLs and latin1
 * previews. Longest values come first so complete credentials are redacted
 * before any substring they contain.
 */
export function expandDiagnosticSecrets(
  secrets: readonly string[],
): readonly string[] {
  const expanded = new Set<string>();
  const add = (value: string | undefined): void => {
    if (value) expanded.add(value);
  };

  for (const secret of secrets) {
    if (!secret) continue;
    add(secret);
    const component = attempt(() => encodeURIComponent(secret));
    add(component);
    add(attempt(() => encodeURI(secret)));
    if (component !== undefined) {
      add(component.replace(/%20/g, '+'));
      add(component.replace(/%[0-9A-F]{2}/g, (match) => match.toLowerCase()));
      add(attempt(() => encodeURIComponent(component)));
    }
    add(utf8Latin1(secret));
  }

  return [...expanded].sort(
    (a, b) => b.length - a.length || (a < b ? -1 : a > b ? 1 : 0),
  );
}
