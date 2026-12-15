import { chmod, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { assertInsideRoots, scanRoots } from '../src/discover.js';
import { AmbiguousRepoError, OutsideRootsError, UnknownRepoError } from '../src/errors.js';
import { resolveId } from '../src/repo-id.js';
import type { Repo } from '../src/discover.js';

let tmp: string;
let root: string;
let base: string;
const lockedDirs: string[] = [];

beforeEach(async () => {
  tmp = await realpath(await mkdtemp(join(tmpdir(), 'duet-')));
  root = join(tmp, 'acme');
  base = basename(root);
  await mkdir(root);
});

afterEach(async () => {
  for (const dir of lockedDirs.splice(0)) await chmod(dir, 0o755);
  await rm(tmp, { recursive: true, force: true });
});

async function gitDir(path: string): Promise<void> {
  await mkdir(join(path, '.git'), { recursive: true });
}

async function gitFile(path: string, content: string): Promise<void> {
  await mkdir(path, { recursive: true });
  await writeFile(join(path, '.git'), content);
}

describe('scanRoots', () => {
  test('finds nested repo and stops descending (submodule ignored)', async () => {
    await gitDir(join(root, 'team/app'));
    await gitFile(join(root, 'team/app/src/sdk'), 'gitdir: ../../.git/modules/sdk');
    const { repos } = await scanRoots([root], 3);
    expect(repos.map((r) => r.id)).toEqual([`${base}/team/app`]);
    expect(repos[0]).toMatchObject({ path: join(root, 'team/app'), root, worktree: false });
  });

  test('marks worktree copies', async () => {
    await gitFile(join(root, 'team/app-wt'), 'gitdir: /x/app/.git/worktrees/app-wt\n');
    const { repos } = await scanRoots([root], 3);
    expect(repos.find((r) => r.id.endsWith('app-wt'))!.worktree).toBe(true);
  });

  test('respects depth', async () => {
    await gitDir(join(root, 'a/b/c/d'));
    expect((await scanRoots([root], 3)).repos).toEqual([]);
    expect((await scanRoots([root], 4)).repos).toHaveLength(1);
  });

  test('skips dot-directories and node_modules', async () => {
    await gitDir(join(root, '.hidden/app'));
    await gitDir(join(root, 'node_modules/app'));
    expect((await scanRoots([root], 3)).repos).toEqual([]);
  });

  test.skipIf(process.getuid?.() === 0)('unreadable directory is skipped', async () => {
    await gitDir(join(root, 'ok'));
    const locked = join(root, 'locked');
    await mkdir(locked);
    await chmod(locked, 0o000);
    lockedDirs.push(locked);
    const { repos } = await scanRoots([root], 3);
    expect(repos.map((r) => r.id)).toEqual([`${base}/ok`]);
  });

  test('overlapping roots list each repo once with id from the outer root', async () => {
    await gitDir(join(root, 'shop/portal'));
    const inner = join(root, 'shop');
    const { repos } = await scanRoots([inner, root], 3);
    expect(repos.map((r) => r.id)).toEqual([`${base}/shop/portal`]);
    expect(repos[0]!.root).toBe(root);
  });

  test('missing root reported, not thrown', async () => {
    expect((await scanRoots([root, '/nope'], 3)).missingRoots).toEqual(['/nope']);
  });
});

describe('resolveId', () => {
  const repo = (id: string): Repo => ({ id, path: `/r/${id}`, root: '/r', worktree: false });
  const repos = [repo('acme/shop/shop-portal'), repo('acme/shop/api')];
  const twoApps = [repo('a/app'), repo('b/app')];

  test('full id and unique suffix resolve', () => {
    expect(resolveId('acme/shop/api', repos).id).toBe('acme/shop/api');
    expect(resolveId('shop-portal', repos).id).toBe('acme/shop/shop-portal');
  });

  test('suffix must align on a slash boundary', () => {
    expect(() => resolveId('portal', repos)).toThrow(UnknownRepoError);
  });

  test('ambiguous suffix lists matches', () => {
    expect(() => resolveId('app', twoApps)).toThrow(AmbiguousRepoError);
    try {
      resolveId('app', twoApps);
    } catch (err) {
      expect((err as AmbiguousRepoError).matches).toEqual(['a/app', 'b/app']);
    }
  });
});

describe('assertInsideRoots', () => {
  test('accepts a repo inside a root', async () => {
    await gitDir(join(root, 'team/app'));
    await expect(assertInsideRoots(join(root, 'team/app'), [root])).resolves.toBeUndefined();
  });

  test('rejects a symlink that escapes the root', async () => {
    const outside = join(tmp, 'outside/repo');
    await gitDir(outside);
    await mkdir(join(root, 'team'));
    await symlink(outside, join(root, 'team/link'));
    await expect(assertInsideRoots(join(root, 'team/link'), [root])).rejects.toThrow(
      OutsideRootsError,
    );
  });
});
