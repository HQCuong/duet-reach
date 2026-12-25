export const MAX_SHOWN = 1000;

// Control, format, separator and invisible characters, and odd spaces.
const HIDDEN = /[\p{C}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800]|[^\S ]/gu;

// Repo text ends up in a chat: hidden or reordering characters are spelled out.
export function visible(text: string): string {
  const shown = text.length > MAX_SHOWN ? `${text.slice(0, MAX_SHOWN)}… (cut)` : text;
  return shown.replace(HIDDEN, (char) => `\\u{${(char.codePointAt(0) ?? 0).toString(16)}}`);
}
