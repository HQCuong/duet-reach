export const MAX_SHOWN = 1000;

// Control, format and separator characters, odd spaces, and letters that draw nothing.
const HIDDEN = /[\p{C}\p{Zl}\p{Zp}\u115F\u1160\u2800\u3164\uFFA0]|[^\S ]/gu;

// Repo text ends up in a chat: hidden or reordering characters are spelled out.
export function visible(text: string): string {
  const shown = text.length > MAX_SHOWN ? `${text.slice(0, MAX_SHOWN)}… (cut)` : text;
  return shown.replace(HIDDEN, (char) => `\\u{${(char.codePointAt(0) ?? 0).toString(16)}}`);
}

// Only plain characters are masked, so nothing a shell would run can hide behind the mask.
export function maskUrls(text: string): string {
  return text
    .replace(/:\/\/[\w.~%+:-]+@/g, '://***@')
    .replace(/([?&][\w.-]+=)[\w.~%+-]+/g, '$1***');
}
