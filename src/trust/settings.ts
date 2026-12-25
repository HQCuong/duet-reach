import type { Group, Parsed } from './findings.js';
import { unreadable } from './findings.js';
import { jsonLeaves, parseObject, pathText } from './json-leaves.js';
import type { Leaf } from './json-leaves.js';
import { maskUrls } from './visible.js';

const RUNS =
  /^(hooks|statusLine|subagentStatusLine|fileSuggestion|processWrapper|sshHostCommands|\w+(Helper|Refresh|Export))$/;
const ALLOWS = new Set(['allow', 'additionalDirectories', 'defaultMode']);
const SECRET_NAME = /TOKEN|KEY|SECRET|PASSWORD|PASSWD|AUTH|CREDENTIAL|COOKIE/i;

const secretVariable = (name = '') => SECRET_NAME.test(name) && !/^GIT_/i.test(name);

// Values are hidden only at these exact places, so no command can pass for a secret.
function hiddenSetting(path: string[]): boolean {
  if (path[0] === 'env') return path.length === 2 && secretVariable(path[1]);
  return path[0] === 'hooks' && path.length === 7 && path[3] === 'hooks' && path[5] === 'headers';
}

function hiddenServerValue(path: string[]): boolean {
  if (path[0] !== 'mcpServers' || path.length !== 4) return false;
  return path[2] === 'headers' || (path[2] === 'env' && secretVariable(path[3]));
}

function settingGroup([top = '', next = '']: string[]): Group {
  if (RUNS.test(top)) return 'runs';
  if (top === 'env') return 'env';
  return top === 'permissions' && ALLOWS.has(next) ? 'allows' : 'other';
}

function parse(
  file: string,
  text: string,
  groupOf: (path: string[]) => Group,
  hidden: (path: string[]) => boolean,
): Parsed {
  const data = parseObject(text);
  if (!data) return unreadable(file, 'not valid JSON');
  const leaves = jsonLeaves(data);
  if (!leaves) return unreadable(file, 'too much to show');
  // Every value is listed, so a setting this version does not know is still shown.
  const detail = ({ path, value }: Leaf) =>
    `${pathText(path) || '(empty)'}: ${hidden(path) ? '(value hidden)' : maskUrls(value)}`;
  const findings = leaves.map((leaf) => ({
    group: groupOf(leaf.path),
    file,
    detail: detail(leaf),
  }));
  return { findings, unchecked: [] };
}

export const parseSettings = (file: string, text: string) =>
  parse(file, text, settingGroup, hiddenSetting);

export const parseServers = (file: string, text: string) =>
  parse(file, text, () => 'servers', hiddenServerValue);
