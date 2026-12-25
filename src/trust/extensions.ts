import type { Parsed } from './findings.js';
import { unreadable } from './findings.js';

const PLAIN_LINE = /^([A-Za-z][\w-]*:(\s|$)|[ \t]|- |-$|#|$)/;
const POWER = /^(hooks|mcpServers|allowed-tools|permissionMode):/;
const FENCE = /^[ \t]*(```|~~~)/;
const OPEN_FENCE = /^[ \t]*(```|~~~)[ \t]*!/;

interface Parts {
  header: string[];
  body: string[];
}

// YAML can spell a key in many ways. Only plain "key:" lines are accepted, so none can hide.
function split(text: string): Parts | undefined {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  const first = lines.findIndex((line) => line.trim() !== '');
  if (!lines[first]?.trimStart().startsWith('---')) return { header: [], body: lines };
  const end = lines.findIndex((line, i) => i > first && /^---[ \t]*$/.test(line));
  if (!/^---[ \t]*$/.test(lines[first] ?? '') || end < 0) return undefined;
  const header = lines.slice(first + 1, end);
  const indented = /^[ \t]/.test(header.find((line) => line.trim() !== '') ?? '');
  const plain = header.every(
    (line) => PLAIN_LINE.test(line) && !/[\r\u0085\u2028\u2029]/.test(line),
  );
  return plain && !indented ? { header, body: lines.slice(end + 1) } : undefined;
}

// Each setting that gives power, with the lines that belong to it.
function powerLines(header: string[]): string[] {
  let inside = false;
  return header.filter((line) => {
    if (/^[A-Za-z]/.test(line)) inside = POWER.test(line);
    return inside && line.trim() !== '';
  });
}

// Shell lines run when a skill or command is used: !`command`, and blocks that open with ```!.
// Each is followed to its end, over as many lines as it takes.
function shellLines(body: string[]): string[] {
  let until: RegExp | undefined;
  return body.filter((line) => {
    if (until) {
      if (until.test(line)) until = undefined;
      return true;
    }
    if (OPEN_FENCE.test(line)) until = FENCE;
    else if (/!`[^`]*$/.test(line)) until = /`/;
    return until !== undefined || line.includes('!`');
  });
}

// Skills, agents and commands can carry hooks, permissions and shell lines of their own.
export function parseExtension(file: string, text: string): Parsed {
  const parts = split(text);
  if (!parts) return unreadable(file, 'its header is written in an unusual way');
  const lines = [...powerLines(parts.header), ...shellLines(parts.body)];
  return {
    findings: lines.map((detail) => ({ group: 'extensions', file, detail })),
    unchecked: [],
  };
}
