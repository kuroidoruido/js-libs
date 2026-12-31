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

function lowercasePercents(value: string): string {
  return value.replace(/%[0-9A-F]{2}/g, (match) => match.toLowerCase());
}

/** Serialize like URLSearchParams using the USVString replacement from utf8Latin1. */
function formUrlEncoded(value: string): string {
  const bytes = utf8Latin1(value);
  let result = '';
  for (let index = 0; index < bytes.length; index += 1) {
    const code = bytes.charCodeAt(index);
    if (code === 0x20) {
      result += '+';
      continue;
    }
    const alphaNumeric =
      (code >= 0x30 && code <= 0x39) ||
      (code >= 0x41 && code <= 0x5a) ||
      (code >= 0x61 && code <= 0x7a);
    if (
      alphaNumeric ||
      code === 0x2a ||
      code === 0x2d ||
      code === 0x2e ||
      code === 0x5f
    ) {
      result += String.fromCharCode(code);
    } else {
      result += `%${code.toString(16).toUpperCase().padStart(2, '0')}`;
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
    // Lowercase percent triplets of the canonical value itself, for secrets
    // that already contain a literal percent triplet.
    add(lowercasePercents(secret));
    const component = attempt(() => encodeURIComponent(secret));
    add(component);
    const uri = attempt(() => encodeURI(secret));
    add(uri);
    if (uri !== undefined) {
      add(lowercasePercents(uri));
      // Legacy space handling applied to the URI form as well.
      const uriLegacy = uri.replace(/%20/g, '+');
      add(uriLegacy);
      add(lowercasePercents(uriLegacy));
    }
    if (component !== undefined) {
      // Retain the legacy component forms for backward compatibility.
      const legacy = component.replace(/%20/g, '+');
      add(legacy);
      add(lowercasePercents(component));
      add(lowercasePercents(legacy));
      add(attempt(() => encodeURIComponent(component)));
    }
    const form = formUrlEncoded(secret);
    add(form);
    add(lowercasePercents(form));
    // Double standard form and its lowercase-percent variant, symmetric with
    // the double URI-component form above. Lowercasing is a no-op only when
    // no lettered triplet survives outside %25; a secret containing a space
    // produces %2B in the double form, whose lowercase variant must be
    // covered too. Inner-lowercase and mixed-case double variants remain
    // explicit exclusions pinned by the permanent gate.
    const doubleForm = formUrlEncoded(form);
    add(doubleForm);
    add(lowercasePercents(doubleForm));
    add(utf8Latin1(secret));
  }

  return [...expanded].sort(
    (a, b) => b.length - a.length || (a < b ? -1 : a > b ? 1 : 0),
  );
}
