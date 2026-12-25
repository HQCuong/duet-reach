import { constants } from 'node:fs';
import { access, mkdir, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { isEnoent } from '../errno.js';
import { AskRuleError } from '../errors.js';
import { ensurePrivateDir, writePrivateFile } from '../private-fs.js';
import { replaceFile } from '../replace-file.js';
import { readSmallBytes, readSmallFile, strictText } from '../small-file.js';
import { ASK_RULE, createdWith, readSettings, withRule, withoutRule } from './edit.js';
import type { Created } from './edit.js';

const MAX_BYTES = 5 * 1024 * 1024;

export interface RulePlaces {
  settings: string;
  // Left when duet-reach adds the rule, with what else it had to create. Without it, nothing is removed.
  marker: string;
}

export const rulePlaces = (home: string, stateDir: string): RulePlaces => ({
  settings: join(home, '.claude', 'settings.json'),
  marker: join(stateDir, 'ask-rule-added'),
});

export type RuleState = 'present' | 'missing' | 'unreadable';

async function readOrMissing(file: string): Promise<string | undefined> {
  const info = await stat(file).catch((error: unknown) => {
    if (isEnoent(error)) return undefined;
    throw new AskRuleError(file, 'it cannot be read');
  });
  if (!info) return undefined;
  const bytes = await readSmallBytes(file, MAX_BYTES);
  const text = bytes && strictText(bytes);
  if (text === undefined) throw new AskRuleError(file, 'it cannot be read as text');
  return text;
}

export async function ruleState({ settings }: RulePlaces): Promise<RuleState> {
  try {
    const text = await readOrMissing(settings);
    if (text === undefined) return 'missing';
    const parsed = readSettings(text);
    if (!parsed) return 'unreadable';
    return parsed.ask?.includes(ASK_RULE) ? 'present' : 'missing';
  } catch {
    return 'unreadable';
  }
}

async function save(settings: string, before: string, after: string): Promise<void> {
  // A link, as in a dotfiles folder, stays a link: the file it names is the one replaced.
  const file = await realpath(settings);
  const problem = await access(file, constants.W_OK)
    .then(() => replaceFile(file, before, after))
    .catch(() => 'it cannot be written');
  if (problem !== undefined) throw new AskRuleError(settings, problem);
}

async function create(settings: string, text: string): Promise<void> {
  try {
    await mkdir(dirname(settings), { recursive: true, mode: 0o700 });
    await writeFile(settings, text, { mode: 0o600, flag: 'wx' });
  } catch {
    throw new AskRuleError(settings, 'it cannot be created');
  }
}

// Some text nests too deeply to edit; it is refused like any other that is not understood.
function edited(settings: string, edit: () => string | undefined): string {
  let after: string | undefined;
  try {
    after = edit();
  } catch {
    after = undefined;
  }
  if (after === undefined) throw new AskRuleError(settings, 'it is not laid out as expected');
  return after;
}

export async function addRule(places: RulePlaces): Promise<'added' | 'present'> {
  const { settings, marker } = places;
  const before = await readOrMissing(settings);
  const after = edited(settings, () => withRule(before ?? '{}'));
  if (after === before) return 'present';
  // Written first: a rule without its marker could never be removed again.
  await ensurePrivateDir(dirname(marker));
  await writePrivateFile(marker, createdWith(before ?? '{}'));
  try {
    await (before === undefined ? create(settings, after) : save(settings, before, after));
  } catch (error) {
    if ((await ruleState(places)) !== 'present') await rm(marker, { force: true });
    throw error;
  }
  return 'added';
}

async function readMarker(marker: string): Promise<Created | undefined> {
  const text = await readSmallFile(marker, 1024);
  return (['nothing', 'ask', 'permissions'] as const).find((created) => created === text);
}

export async function removeRule(places: RulePlaces): Promise<'removed' | 'absent' | 'kept'> {
  const { settings, marker } = places;
  const before = await readOrMissing(settings);
  const created = await readMarker(marker);
  const after = edited(settings, () => withoutRule(before ?? '{}', created ?? 'nothing'));
  if (before !== undefined && after !== before) {
    if (!created) return 'kept';
    await save(settings, before, after);
  }
  await rm(marker, { force: true });
  if (before === undefined || after === before) return 'absent';
  // A second copy of the rule is the person's own.
  return (await ruleState(places)) === 'present' ? 'kept' : 'removed';
}
