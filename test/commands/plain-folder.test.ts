import { mkdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { runOn } from '../../src/commands/on.js';
import { runTrust } from '../../src/commands/trust.js';
import { createFixture } from './fixture.js';
import type { Fixture } from './fixture.js';

let f: Fixture;
beforeEach(async () => {
  f = await createFixture();
  await mkdir(join(f.root, 'team/new-app/src'), { recursive: true });
});
afterEach(() => f.cleanup());

const refusal = (id: string) => runOn(f.ctx(), { id }).then(String, (e: Error) => e.message);

describe('a folder that is not a git repo yet', () => {
  test.each(['new-app', 'team/new-app', 'root/team/new-app'])(
    '%s: says so, suggests git init and does not run it',
    async (id) => {
      const path = join(f.root, 'team/new-app');
      const message = `root/team/new-app is a folder, but not a git repo yet (${path}). Run "git init" in it, then try again.`;
      expect(await refusal(id)).toBe(message);
      await expect(runTrust(f.ctx(), { id })).rejects.toThrow(message);
      await expect(stat(join(path, '.git'))).rejects.toThrow();
    },
  );

  test.each(['nope', 'team', 'root', 'app/src', '..', '../root', 'new', '', '/', 'x/new-app'])(
    '%j is still just not found',
    async (id) => {
      await mkdir(join(f.appPath, 'src'), { recursive: true });
      expect(await refusal(id)).toContain('No repo matches');
    },
  );

  test('hidden, skipped, too deep or ambiguous folders are not suggested', async () => {
    for (const path of ['.hid', 'node_modules/m', 'a/b/c/deep', 'x/twin', 'y/twin']) {
      await mkdir(join(f.root, path), { recursive: true });
    }
    for (const id of ['.hid', 'm', 'deep', 'twin']) {
      expect(await refusal(id)).toContain('No repo matches');
    }
  });

  test('a repo wins over a folder of the same name', async () => {
    await mkdir(join(f.root, 'other/app'), { recursive: true });
    f.connectOnStart();
    expect((await runOn(f.ctx(), { id: 'app' })).ok).toBe(true);
  });
});
