import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { saveTrust, withTrust } from '../../src/trust/store.js';

const REPO = '/u/repo';
let tmp: string;
let file: string;
beforeEach(async () => {
  tmp = await mkdtemp(join(tmpdir(), 'duet-store-'));
  file = join(tmp, '.claude.json');
});
afterEach(() => rm(tmp, { recursive: true, force: true }));

const text = (data: unknown) => JSON.stringify(data, null, 2);
const DATA = {
  oauthAccount: { id: 'x' },
  projects: { '/u': { a: 1 }, [REPO]: { allowedTools: [], hasTrustDialogAccepted: false } },
  last: 'é',
};

describe('withTrust', () => {
  test('changes one key and keeps everything else, order included', () => {
    const after = withTrust(text(DATA), REPO);
    expect(after).toBe(
      text(DATA).replace('"hasTrustDialogAccepted": false', '"hasTrustDialogAccepted": true'),
    );
  });

  test('adds an entry, or the whole list, when missing', () => {
    expect(JSON.parse(withTrust(text({ projects: {} }), REPO))).toEqual({
      projects: { [REPO]: { hasTrustDialogAccepted: true } },
    });
    expect(JSON.parse(withTrust(text({ a: 1 }), REPO))).toMatchObject({ a: 1 });
  });

  test.each([
    ['malformed JSON', '{'],
    ['another format', '{"projects":{}}'],
    ['a number that would lose digits', '{\n  "n": 12345678901234567890\n}'],
    ['a repeated key', '{\n  "a": 1,\n  "a": 2\n}'],
    ['a list', '[]'],
    ['projects as a list', text({ projects: [] })],
    ['a null entry', text({ projects: { [REPO]: null } })],
  ])('refuses %s', (_, content) => {
    expect(() => withTrust(content, REPO)).toThrow('Could not save the trust');
  });
});

describe('saveTrust', () => {
  test.each([0o600, 0o644])('keeps mode %o and leaves no other file behind', async (mode) => {
    await writeFile(file, text(DATA));
    await chmod(file, mode);
    await saveTrust(file, REPO);
    expect((await stat(file)).mode & 0o777).toBe(mode);
    expect(await readFile(file, 'utf8')).toBe(withTrust(text(DATA), REPO));
    expect(await readdir(tmp)).toEqual(['.claude.json']);
  });

  test('waits for the lock, and never removes one it did not take', async () => {
    await writeFile(file, text(DATA));
    await mkdir(`${file}.lock`);
    await expect(saveTrust(file, REPO, 150)).rejects.toThrow('Claude Code is using the file');
    expect(await readFile(file, 'utf8')).toBe(text(DATA));
    expect((await stat(`${file}.lock`)).isDirectory()).toBe(true);
    setTimeout(() => void rm(`${file}.lock`, { recursive: true }), 150);
    await saveTrust(file, REPO, 5000);
    expect(await readFile(file, 'utf8')).toBe(withTrust(text(DATA), REPO));
  });

  test('two saves at once keep both entries', async () => {
    await writeFile(file, text(DATA));
    await Promise.all([saveTrust(file, '/u/a'), saveTrust(file, '/u/b')]);
    const { projects } = JSON.parse(await readFile(file, 'utf8')) as typeof DATA;
    expect(projects).toMatchObject({
      '/u/a': { hasTrustDialogAccepted: true },
      '/u/b': { hasTrustDialogAccepted: true },
    });
  });

  test('refuses a missing file or a link', async () => {
    await expect(saveTrust(file, REPO)).rejects.toThrow('missing or is a link');
    await writeFile(join(tmp, 'real.json'), text(DATA));
    await symlink(join(tmp, 'real.json'), file);
    await expect(saveTrust(file, REPO)).rejects.toThrow('missing or is a link');
  });

  test('refuses broken text instead of replacing it', async () => {
    const bytes = Buffer.concat([
      Buffer.from('{\n  "a": "'),
      Buffer.from([0xff]),
      Buffer.from('"\n}'),
    ]);
    await writeFile(file, bytes);
    await expect(saveTrust(file, REPO)).rejects.toThrow('not valid text');
    expect(await readFile(file)).toEqual(bytes);
  });

  test('a refused file is left as it was and unlocked', async () => {
    await writeFile(file, '{"projects":{}}');
    await expect(saveTrust(file, REPO)).rejects.toThrow('not in the format');
    expect(await readFile(file, 'utf8')).toBe('{"projects":{}}');
    expect(await readdir(tmp)).toEqual(['.claude.json']);
  });
});
