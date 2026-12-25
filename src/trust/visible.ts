export const MAX_SHOWN = 1000;

// Repo text ends up in a chat: hidden or reordering characters are spelled out, and a cut is said.
export function visible(text: string): string {
  const cut = text.length > MAX_SHOWN;
  const shown = cut ? text.slice(0, MAX_SHOWN) : text;
  const escaped = shown.replace(
    /[\p{C}\p{Zl}\p{Zp}]/gu,
    (char) => `\\u{${(char.codePointAt(0) ?? 0).toString(16)}}`,
  );
  return cut ? `${escaped}… (${text.length - MAX_SHOWN} more characters not shown)` : escaped;
}
