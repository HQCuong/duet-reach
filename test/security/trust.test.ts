import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { runOn } from '../../src/commands/on.js';
import { readTrust } from '../../src/preflight.js';
import { createFixture } from '../commands/fixture.js';

const REPO = '/u/repo';
let tmp: string;
beforeEach(async () => {
  tmp = await mkdtemp(join(tmpdir(), 'duet-trust-'));
});
afterEach(() => rm(tmp, { recursive: true, force: true }));

async function verdict(content: unknown, repoPath = REPO): Promise<string> {
  const file = join(tmp, 'claude.json');
  await writeFile(file, typeof content === 'string' ? content : JSON.stringify(content));
  return (await readTrust(file))(repoPath);
}

describe('only an explicit true for the exact path is trusted', () => {
  test.each([
    ['the string "true"', { projects: { [REPO]: { hasTrustDialogAccepted: 'true' } } }],
    ['the number 1', { projects: { [REPO]: { hasTrustDialogAccepted: 1 } } }],
    ['an empty entry', { projects: { [REPO]: {} } }],
    ['a null entry', { projects: { [REPO]: null } }],
    ['an entry that is just true', { projects: { [REPO]: true } }],
    ['projects as a list', { projects: [] }],
    ['only the parent folder trusted', { projects: { '/u': { hasTrustDialogAccepted: true } } }],
    ['a trailing-slash key', { projects: { [`${REPO}/`]: { hasTrustDialogAccepted: true } } }],
    ['a different case', { projects: { '/U/REPO': { hasTrustDialogAccepted: true } } }],
  ])('%s → not trusted', async (_, content) => {
    expect(await verdict(content)).not.toBe('trusted');
  });

  test.each(['__proto__', 'constructor', 'toString', 'hasOwnProperty'])(
    'a repo path named %s is not trusted by inheritance',
    async (key) => {
      expect(await verdict({ projects: {} }, key)).not.toBe('trusted');
    },
  );

  test.each([
    ['a missing file', undefined],
    ['malformed JSON', '{ "projects": '],
    ['a top-level null', 'null'],
    ['a top-level list', '[]'],
    ['a top-level string', '"x"'],
    ['projects as a string', { projects: 'x' }],
  ])('%s → unknown', async (_, content) => {
    if (content === undefined) {
      expect((await readTrust(join(tmp, 'missing.json')))(REPO)).toBe('unknown');
      return;
    }
    expect(await verdict(content)).toBe('unknown');
  });

  test('trust saved for a symlink does not trust its real folder', async () => {
    await symlink(join(tmp), join(tmp, 'link'));
    const projects = { [join(tmp, 'link')]: { hasTrustDialogAccepted: true } };
    expect(await verdict({ projects }, tmp)).toBe('untrusted');
  });
});

test('on refuses and starts nothing when ~/.claude.json is missing', async () => {
  const f = await createFixture();
  try {
    await rm(f.claudeJsonPath);
    const r = await runOn(f.ctx(), { id: 'app' });
    expect(r.ok).toBe(false);
    expect(f.fake.calls.filter((call) => call.startsWith('start:'))).toEqual([]);
  } finally {
    await f.cleanup();
  }
});
