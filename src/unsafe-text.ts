// Control characters, line/paragraph separators and bidi overrides can forge or reorder rows in
// text output, or break a plist; names holding them are never turned into repo ids.
const UNSAFE = /[\p{Cc}\p{Zl}\p{Zp}\u202A-\u202E\u2066-\u2069]/u;

export function hasUnsafeText(text: string): boolean {
  return UNSAFE.test(text);
}
