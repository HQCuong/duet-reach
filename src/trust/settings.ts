import type { Finding, Group } from './findings.js';

const RUNS =
  /^(hooks|statusLine|subagentStatusLine|fileSuggestion|processWrapper|sshHostCommands|\w+(Helper|Refresh|Export))$/;
const ALLOWS = /^permissions\.(allow|additionalDirectories|defaultMode)\b/;
const SECRET_PARENT = /^(env|headers)$/i;

type Leaf = [path: string, value: string];

// Every value is listed, so a setting this version does not know is still shown.
function leaves(value: unknown, path: string, hidden = false): Leaf[] {
  if (typeof value === 'object' && value !== null) {
    const entries = Object.entries(value);
    if (entries.length === 0) return [[path, Array.isArray(value) ? '[]' : '{}']];
    return entries.flatMap(([key, child]) => {
      const next = Array.isArray(value) ? `${path}[${key}]` : path ? `${path}.${key}` : key;
      return leaves(child, next, hidden || SECRET_PARENT.test(key));
    });
  }
  return [[path, hidden ? '(value hidden)' : String(value)]];
}

function groupOf(path: string): Group {
  if (RUNS.test(/^[^.[]*/.exec(path)?.[0] ?? '')) return 'runs';
  return ALLOWS.test(path) ? 'allows' : 'other';
}

function parseObject(text: string): object | undefined {
  try {
    const data: unknown = JSON.parse(text);
    return typeof data === 'object' && data !== null && !Array.isArray(data) ? data : undefined;
  } catch {
    return undefined;
  }
}

export function settingsFindings(file: string, text: string): Finding[] | undefined {
  const data = parseObject(text);
  return data && leaves(data, '').map(([path, value]) => finding(groupOf(path), file, path, value));
}

export function mcpFindings(file: string, text: string): Finding[] | undefined {
  const data = parseObject(text);
  return data && leaves(data, '').map(([path, value]) => finding('servers', file, path, value));
}

function finding(group: Group, file: string, path: string, value: string): Finding {
  return { group, file, detail: path === '' ? '(empty)' : `${path}: ${value}` };
}
