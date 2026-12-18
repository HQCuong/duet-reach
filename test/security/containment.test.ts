import { mkdir, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { runOn } from '../../src/commands/on.js';
import { OutsideRootsError } from '../../src/errors.js';
import { createFixture } from '../commands/fixture.js';
import type { Fixture } from '../commands/fixture.js';

// A lookup bug that hands back a repo outside the roots must still be stopped by `on` itself.
const found = vi.hoisted(() => ({ repo: undefined as unknown }));
vi.mock('../../src/commands/find-repo.js', () => ({ findRepo: async () => found.repo }));

let f: Fixture;
beforeEach(async () => {
  f = await createFixture();
  f.connectOnStart();
});
afterEach(() => f.cleanup());

test.each(['outside folder', 'symlink inside a root to an outside folder'])(
  'on refuses a %s',
  async (kind) => {
    const outside = join(f.tmp, 'outside');
    await mkdir(join(outside, '.git'), { recursive: true });
    let path = outside;
    if (kind.startsWith('symlink')) {
      path = join(f.root, 'link');
      await symlink(outside, path);
    }
    await f.trust(path, outside);
    found.repo = { id: 'root/evil', path, root: f.root, worktree: false };
    await expect(runOn(f.ctx(), { id: 'root/evil' })).rejects.toBeInstanceOf(OutsideRootsError);
    expect(f.fake.calls.filter((call) => call.startsWith('start:'))).toEqual([]);
  },
);
