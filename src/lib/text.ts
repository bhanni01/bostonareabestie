// Text cleanup shared by the client validators and the API routes.
//
// Postgres `text` and `jsonb` reject two things JSON happily carries: the NUL
// character (\u0000) and unpaired UTF-16 surrogates ("\ud800"). Either one makes
// PostgREST answer 400, which the API would surface as a 500. Every string we
// store goes through `cleanText` first so the database never sees them.
//
// Lengths are measured in Unicode code points (`charLength`), the same unit as
// Postgres `char_length()`. JS `.length` counts UTF-16 units, so "😀" is 2 in
// JS but 1 in Postgres.

/** Replaces unpaired surrogates with U+FFFD. Works in every browser (no `toWellFormed`). */
export function toWellFormed(s: string): string {
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const next = s.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += s[i] + s[i + 1];
        i++;
      } else {
        out += "�";
      }
    } else if (c >= 0xdc00 && c <= 0xdfff) {
      out += "�";
    } else {
      out += s[i];
    }
  }
  return out;
}

// C0 and C1 control characters, DEL included.
const CONTROL_ALL = /[\u0000-\u001f\u007f-\u009f]/g;
// Same, but keeps \n and \t for multi-line answers.
const CONTROL_EXCEPT_NEWLINE_TAB = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g;

/**
 * Makes a string safe to store: well-formed UTF-16, NFC, no control characters,
 * trimmed. Single-line mode turns every control character (newlines too) into a space.
 */
export function cleanText(raw: string, opts: { multiline?: boolean } = {}): string {
  const s = toWellFormed(raw).normalize("NFC");
  if (opts.multiline) {
    return s.replace(/\r\n?/g, "\n").replace(CONTROL_EXCEPT_NEWLINE_TAB, "").trim();
  }
  return s.replace(CONTROL_ALL, " ").trim();
}

/** Length in Unicode code points, the unit Postgres `char_length()` uses. */
export function charLength(s: string): number {
  return Array.from(s).length;
}

/** Cuts to at most `max` code points, never splitting a surrogate pair. */
export function truncate(s: string, max: number): string {
  if (s.length <= max) return s;
  let out = "";
  let n = 0;
  for (const ch of s) {
    if (n === max) break;
    out += ch;
    n++;
  }
  return out;
}
