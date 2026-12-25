import { mkdir, realpath, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { isEnoent } from '../errno.js';
import { AskRuleError } from '../errors.js';
import { ensurePrivateDir, writePrivateFile } from '../private-fs.js';
import { readExact, replaceFile } from '../replace-file.js';
import { readSmallFile } from '../small-file.js';
import { ASK_RULE, readSettings, withRule, withoutRule } from './edit.js';

export interface RulePlaces {
  settings: string;
  // Left when duet-reach added the rule, so it never removes one the person wrote.
  marker: string;
}

export const rulePlaces = (home: string, stateDir: string): RulePlaces => ({
  settings: join(home, '.claude', 'settings.json'),
  marker: join(stateDir, 'ask-rule-added'),
});

export type RuleState = 'present' | 'missing' | 'unreadable';

async function readOrMissing(file: string): Promise<string | undefined> {
  try {
    const text = await readExact(file);
    if (text === undefined) throw new AskRuleError(file, 'it is not valid text');
    return text;
  } catch (error) {
    if (isEnoent(error)) return undefined;
    throw error instanceof AskRuleError ? error : new AskRuleError(file, 'it cannot be read');
  }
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

async function save(settings: string, before: string, after: string | undefined): Promise<void> {
  if (after === undefined) throw new AskRuleError(settings, 'it is not laid out as expected');
  // A link, as in a dotfiles folder, stays a link: the file it names is the one replaced.
  const problem = await replaceFile(await realpath(settings), before, after);
  if (problem !== undefined) throw new AskRuleError(settings, problem);
}

async function create(settings: string): Promise<void> {
  await mkdir(dirname(settings), { recursive: true, mode: 0o700 });
  await writeFile(settings, withRule('{}') ?? '', { mode: 0o600, flag: 'wx' }).catch(() => {
    throw new AskRuleError(settings, 'it cannot be created');
  });
}

export async function addRule(places: RulePlaces): Promise<'added' | 'present'> {
  const { settings, marker } = places;
  const before = await readOrMissing(settings);
  if (before === undefined) await create(settings);
  else {
    const after = withRule(before);
    if (after === before) return 'present';
    await save(settings, before, after);
  }
  await ensurePrivateDir(dirname(marker));
  await writePrivateFile(marker, `${ASK_RULE}\n`);
  return 'added';
}

export async function removeRule(places: RulePlaces): Promise<'removed' | 'absent' | 'kept'> {
  const { settings, marker } = places;
  const before = await readOrMissing(settings);
  const after = before === undefined ? before : withoutRule(before);
  const present = before !== undefined && after !== before;
  if (present) {
    const ours = (await readSmallFile(marker, 1024)) !== undefined;
    if (after !== undefined && !ours) return 'kept';
    await save(settings, before, after);
  }
  await rm(marker, { force: true });
  return present ? 'removed' : 'absent';
}
