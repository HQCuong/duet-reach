import { chmod, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { assertInsideRoots, scanRoots } from '../src/discover.js';
import { AmbiguousRepoError, OutsideRootsError, UnknownRepoError } from '../src/errors.js';
import { resolveId } from '../src/repo-id.js';
import type { Repo } from '../src/repo-id.js';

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

  test('a root that is itself a repo is listed once and not walked into', async () => {
    await gitDir(join(root, 'app'));
    const app = join(root, 'app');
    await gitFile(join(app, 'src/sdk'), 'gitdir: ../.git/modules/sdk');
    const { repos } = await scanRoots([app], 3);
    expect(repos.map((r) => r.id)).toEqual(['app']);
    expect(repos[0]).toMatchObject({ path: app, root: app });
  });

  test('repo root inside an outer root does not leak submodules', async () => {
    const app = join(root, 'team/app');
    await gitDir(app);
    await gitFile(join(app, 'src/sdk'), 'gitdir: ../.git/modules/sdk');
    const { repos } = await scanRoots([root, app], 3);
    expect(repos.map((r) => r.path).sort()).toEqual([app]);
  });

  test('symlinked directories are not followed', async () => {
    const outside = join(tmp, 'outside/repo');
    await gitDir(outside);
    await symlink(join(tmp, 'outside'), join(root, 'link'));
    expect((await scanRoots([root], 3)).repos).toEqual([]);
  });

  test('a .git that is a FIFO does not hang and counts as a plain repo', async () => {
    const dir = join(root, 'weird');
    await mkdir(dir);
    try {
      execFileSync('mkfifo', [join(dir, '.git')]);
    } catch {
      return;
    }
    const { repos } = await scanRoots([root], 3);
    expect(repos.map((r) => [r.id, r.worktree])).toEqual([[`${base}/weird`, false]]);
  });

  test('repos are sorted by id', async () => {
    await gitDir(join(root, 'z'));
    await gitDir(join(root, 'a'));
    expect((await scanRoots([root], 3)).repos.map((r) => r.id)).toEqual([`${base}/a`, `${base}/z`]);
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

  test('duplicate exact ids are ambiguous', () => {
    const dupes = [
      { ...repo('work/app'), path: '/a/work/app' },
      { ...repo('work/app'), path: '/b/work/app' },
    ];
    expect(() => resolveId('work/app', dupes)).toThrow(AmbiguousRepoError);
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

  test('accepts the root itself', async () => {
    await expect(assertInsideRoots(root, [root])).resolves.toBeUndefined();
  });

  test('rejects a sibling that only shares the root name as a prefix', async () => {
    const short = join(tmp, 'q');
    await mkdir(short);
    await gitDir(join(tmp, 'qq/x'));
    await expect(assertInsideRoots(join(tmp, 'qq/x'), [short])).rejects.toThrow(OutsideRootsError);
  });

  test('rejects a nonexistent path', async () => {
    await expect(assertInsideRoots(join(root, 'nope'), [root])).rejects.toThrow(OutsideRootsError);
  });
});
