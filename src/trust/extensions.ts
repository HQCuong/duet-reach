import type { Parsed } from './findings.js';
import { unreadable } from './findings.js';
import { fold } from './names.js';

const PLUGIN_FILE = /(^|\/)(plugin|marketplace|hooks)\.json$/;
const WORKFLOW = /(^|\/)\.claude\/workflows\//;
const LINE_BREAK = /\r\n|[\n\r\u0085\u2028\u2029]/;
const PLAIN_LINE = /^([A-Za-z][\w-]*:(\s|$)|[ \t]|- |-$|#|$)/;
const MARKS: [RegExp, string][] = [
  [/^[ \t]*hooks[ \t]*:/m, 'hooks'],
  [/^[ \t]*mcpServers[ \t]*:/m, 'tool servers'],
  [/^[ \t]*(allowed-tools|permissionMode)[ \t]*:/m, 'permissions'],
  [/!`|^[ \t]*(```|~~~)!/m, 'shell lines'],
];

// YAML can spell a key in many ways. Only plain "key:" lines are accepted, so none can hide.
function plainHeader(text: string): boolean {
  const lines = text.replace(/^\uFEFF/, '').split(LINE_BREAK);
  const first = lines.findIndex((line) => line.trim() !== '');
  if (!lines[first]?.trimStart().startsWith('---')) return true;
  const end = lines.findIndex((line, i) => i > first && line.trimEnd() === '---');
  if (lines[first]?.trimEnd() !== '---' || end < 0) return false;
  const header = lines.slice(first + 1, end);
  const indented = /^[ \t]/.test(header.find((line) => line.trim() !== '') ?? '');
  return !indented && header.every((line) => PLAIN_LINE.test(line));
}

// Skills, agents and commands can carry hooks, permissions and shell lines of their own.
export function parseExtension(file: string, text: string): Parsed {
  const found = (detail: string): Parsed => ({
    findings: [{ group: 'extensions', file, detail }],
    unchecked: [],
  });
  const name = fold(file);
  if (PLUGIN_FILE.test(name)) return found('plugin file');
  if (WORKFLOW.test(name)) return found('workflow');
  if (!name.endsWith('.md')) return { findings: [], unchecked: [] };
  if (!plainHeader(text)) return unreadable(file, 'its header is written in an unusual way');
  const marks = MARKS.filter(([pattern]) => pattern.test(text)).map(([, mark]) => mark);
  return marks.length > 0 ? found(marks.join(', ')) : { findings: [], unchecked: [] };
}
