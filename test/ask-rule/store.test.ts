import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { ASK_RULE } from '../../src/ask-rule/edit.js';
import { addRule, removeRule, rulePlaces, ruleState } from '../../src/ask-rule/store.js';
import type { RulePlaces } from '../../src/ask-rule/store.js';
import { main } from '../../src/cli.js';

let home: string;
let places: RulePlaces;
beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'duet-ask-'));
  places = rulePlaces(home, join(home, 'state'));
});
afterEach(() => rm(home, { recursive: true, force: true }));

const TEXT = '{\n  "model": "x"\n}\n';
const read = () => readFile(places.settings, 'utf8');
async function given(text: string): Promise<void> {
  await mkdir(join(home, '.claude'), { recursive: true });
  await writeFile(places.settings, text);
}

describe('adding and removing the ask rule', () => {
  test('creates a missing file, private to the person', async () => {
    expect(await ruleState(places)).toBe('missing');
    expect(await addRule(places)).toBe('added');
    expect(await ruleState(places)).toBe('present');
    expect((await stat(places.settings)).mode & 0o777).toBe(0o600);
    expect(await removeRule(places)).toBe('removed');
    expect(JSON.parse(await read())).toEqual({});
  });

  test.each([0o600, 0o644])('keeps mode %o, and gives the file back as it was', async (mode) => {
    await given(TEXT);
    await chmod(places.settings, mode);
    expect(await addRule(places)).toBe('added');
    expect(await addRule(places)).toBe('present');
    expect((await stat(places.settings)).mode & 0o777).toBe(mode);
    expect(await removeRule(places)).toBe('removed');
    expect(await removeRule(places)).toBe('absent');
    expect(await read()).toBe(TEXT);
    expect((await stat(places.settings)).mode & 0o777).toBe(mode);
    expect(await readdir(join(home, '.claude'))).toEqual(['settings.json']);
  });

  test('never removes a rule the person wrote', async () => {
    const own = JSON.stringify({ permissions: { ask: [ASK_RULE] } });
    await given(own);
    expect(await addRule(places)).toBe('present');
    expect(await removeRule(places)).toBe('kept');
    expect(await read()).toBe(own);
  });

  test('keeps a linked settings file a link', async () => {
    await given(TEXT);
    const real = join(home, 'dotfiles.json');
    await writeFile(real, TEXT);
    await rm(places.settings);
    await symlink(real, places.settings);
    await addRule(places);
    expect((await lstat(places.settings)).isSymbolicLink()).toBe(true);
    expect(await readFile(real, 'utf8')).toContain(ASK_RULE);
  });

  test.each(['broken', '[]'])('refuses %j and leaves it alone', async (text) => {
    await given(text);
    expect(await ruleState(places)).toBe('unreadable');
    await expect(addRule(places)).rejects.toThrow('Could not change');
    await expect(removeRule(places)).rejects.toThrow('Could not change');
    expect(await read()).toBe(text);
  });

  test('refuses to remove from a broken file even when it added the rule', async () => {
    await given(TEXT);
    await addRule(places);
    await writeFile(places.settings, 'broken');
    await expect(removeRule(places)).rejects.toThrow('Could not change');
    expect(await read()).toBe('broken');
  });

  test('gives back an empty list or group the person already had', async () => {
    for (const text of ['{"permissions":{}}', '{"permissions":{"ask":[]}}']) {
      await given(text);
      await addRule(places);
      await removeRule(places);
      expect(await read()).toBe(text);
    }
  });

  test('a second copy of the rule stays, and is reported', async () => {
    await given('{}');
    await addRule(places);
    await given(JSON.stringify({ permissions: { ask: [ASK_RULE, ASK_RULE] } }));
    expect(await removeRule(places)).toBe('kept');
    expect(await removeRule(places)).toBe('kept');
  });

  test('adds nothing when it could not remember that it did', async () => {
    await given(TEXT);
    await writeFile(join(home, 'state'), '');
    await expect(addRule(places)).rejects.toThrow();
    expect(await read()).toBe(TEXT);
  });

  test('a read-only file, a pipe or very deep nesting is refused, with no marker left', async () => {
    await given(TEXT);
    await chmod(places.settings, 0o444);
    await expect(addRule(places)).rejects.toThrow('cannot be written');
    await rm(places.settings);
    execFileSync('mkfifo', [places.settings]);
    await expect(addRule(places)).rejects.toThrow('cannot be read as text');
    await rm(places.settings);
    await given(`{"a":${'['.repeat(20_000)}${']'.repeat(20_000)}}`);
    await expect(addRule(places)).rejects.toThrow('Could not change');
    await expect(stat(places.marker)).rejects.toThrow();
  });

  test('a folder in place of the file, or a broken link, is refused', async () => {
    await mkdir(places.settings, { recursive: true });
    await expect(addRule(places)).rejects.toThrow('cannot be read as text');
    await rm(places.settings, { recursive: true });
    await symlink(join(home, 'gone.json'), places.settings);
    await expect(addRule(places)).rejects.toThrow('cannot be created');
  });
});

test('protect works from the command line without any config', async () => {
  const buildCtx = vi.fn();
  const out: string[] = [];
  const env = { HOME: home, XDG_STATE_HOME: join(home, 'state') };
  const run = (...argv: string[]) =>
    main(argv, buildCtx, (line) => out.push(line), { env, isTTY: false });
  expect(await run('protect', '--json')).toBe(0);
  expect(JSON.parse(out.at(-1) ?? '')).toEqual({
    askRule: 'added',
    rule: ASK_RULE,
    settings: places.settings,
  });
  expect(await run('protect', '--remove')).toBe(0);
  expect(out.at(-1)).toContain('Removed');
  expect(await run('protect', 'x')).toBe(1);
  expect(await run('list', '--remove')).toBe(1);
  expect(buildCtx).not.toHaveBeenCalled();
});
