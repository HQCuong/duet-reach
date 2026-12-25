import type { Group, Parsed } from './findings.js';
import { unreadable } from './findings.js';
import { jsonLeaves, parseObject, pathText } from './json-leaves.js';
import type { Leaf } from './json-leaves.js';
import { secretOr, withoutLogin } from './secrets.js';

const RUNS =
  /^(hooks|statusLine|subagentStatusLine|fileSuggestion|processWrapper|sshHostCommands|\w+(Helper|Refresh|Export))$/;
const ALLOWS = new Set(['allow', 'additionalDirectories', 'defaultMode']);

function settingGroup([top = '', next = '']: string[]): Group {
  if (RUNS.test(top)) return 'runs';
  if (top === 'env') return 'env';
  return top === 'permissions' && ALLOWS.has(next) ? 'allows' : 'other';
}

const shownSetting = ({ path, value }: Leaf) =>
  path[0] === 'env' && path.length === 2 ? secretOr(path[1] ?? '', value) : value;

function shownServer({ path, value }: Leaf): string {
  const [top, , part, name = ''] = path;
  if (top !== 'mcpServers') return value;
  if (path.length === 3 && part === 'url') return withoutLogin(value);
  const named = path.length === 4 && (part === 'env' || part === 'headers');
  return named ? secretOr(name, value) : value;
}

function parse(
  file: string,
  text: string,
  groupOf: (path: string[]) => Group,
  shown: (leaf: Leaf) => string,
): Parsed {
  const data = parseObject(text);
  if (!data) return unreadable(file, 'not valid JSON');
  const leaves = jsonLeaves(data);
  if (!leaves) return unreadable(file, 'too much to show');
  // Every value is listed, so a setting this version does not know is still shown.
  const findings = leaves.map((leaf) => ({
    group: groupOf(leaf.path),
    file,
    detail: `${pathText(leaf.path) || '(empty)'}: ${shown(leaf)}`,
  }));
  return { findings, unchecked: [] };
}

export const parseSettings = (file: string, text: string) =>
  parse(file, text, settingGroup, shownSetting);

export const parseServers = (file: string, text: string) =>
  parse(file, text, () => 'servers', shownServer);

export const parsePlugin = (file: string, text: string) =>
  parse(
    file,
    text,
    () => 'extensions',
    ({ value }) => value,
  );
