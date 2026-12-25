import type { Parsed } from './findings.js';
import { unreadable } from './findings.js';

const PLAIN_LINE = /^([A-Za-z][\w-]*:(\s|$)|[ \t]|- |-$|#|$)/;
const POWER_KEY = /^(hooks|mcpServers|allowed-tools|permissionMode):/;
const POWER_WORD = /hooks|mcpServers|allowed-tools|permissionMode/i;
// Ways to spell a word so that it is not found by searching for it.
const DISGUISE = /\\|!!/;
const ODD_BREAK = /[\r\u0085\u2028\u2029]/;
const REFERENCE = /(^|[\s:,[{-])[&*]\w|<</;
const SHELL = /!`|(```|~~~)[ \t]*!/;

// The lines between the first two "---", if the file starts with one.
function headerOf(lines: string[]): string[] | undefined {
  const first = lines.findIndex((line) => line.trim() !== '');
  if (!lines[first]?.trimStart().startsWith('---')) return [];
  const end = lines.findIndex((line, i) => i > first && /^---[ \t]*$/.test(line));
  if (!/^---[ \t]*$/.test(lines[first] ?? '') || end < 0) return undefined;
  return lines.slice(first + 1, end);
}

function isPlain(header: string[]): boolean {
  const indented = /^[ \t]/.test(header.find((line) => line.trim() !== '') ?? '');
  return !indented && header.every((line) => PLAIN_LINE.test(line));
}

// The lines the user must read: undefined when it is not certain which.
function linesToShow(text: string): string[] | undefined {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  const header = headerOf(lines);
  if (!header) return undefined;
  const headerText = header.join('\n');
  const power = header.some((line) => POWER_KEY.test(line));
  const doubtful = isPlain(header)
    ? ODD_BREAK.test(headerText) || (power && REFERENCE.test(headerText))
    : [POWER_WORD, DISGUISE, ODD_BREAK].some((pattern) => pattern.test(headerText));
  if (doubtful) return undefined;
  // Shell lines can start and end in many ways, so the whole file is shown.
  if (SHELL.test(text)) return lines;
  return power ? header : [];
}

// Skills, agents and commands can carry hooks, permissions and shell lines of their own.
export function parseExtension(file: string, text: string): Parsed {
  const lines = linesToShow(text);
  if (!lines) return unreadable(file, 'its header is written in an unusual way');
  const findings = lines
    .filter((line) => line.trim() !== '')
    .map((detail) => ({ group: 'extensions' as const, file, detail }));
  return { findings, unchecked: [] };
}
