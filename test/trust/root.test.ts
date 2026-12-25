import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { trustRoot } from '../../src/trust/root.js';

let tmp: string;
const git = (...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
    cwd: tmp,
    stdio: 'ignore',
  });

beforeEach(async () => {
  tmp = await realpath(await mkdtemp(join(tmpdir(), 'duet-root-')));
  git('init', 'main');
  git('-C', 'main', 'commit', '--allow-empty', '-m', 'x');
  git('-C', 'main', 'worktree', 'add', '../wt');
});
afterEach(() => rm(tmp, { recursive: true, force: true }));

async function fakeWorktree(name: string, pointer: string): Promise<string> {
  const dir = join(tmp, name);
  await mkdir(dir);
  await writeFile(join(dir, '.git'), pointer);
  return dir;
}

describe('trustRoot', () => {
  test('a repo is its own root', async () => {
    expect(await trustRoot(join(tmp, 'main'))).toBe(join(tmp, 'main'));
  });

  test('a real worktree uses its main checkout', async () => {
    expect(await trustRoot(join(tmp, 'wt'))).toBe(join(tmp, 'main'));
  });

  test('a worktree of a bare repo uses the bare folder', async () => {
    git('clone', '--bare', 'main', 'bare.git');
    git('-C', 'bare.git', 'worktree', 'add', '../bwt', '-b', 'b');
    expect(await trustRoot(join(tmp, 'bwt'))).toBe(join(tmp, 'bare.git'));
  });

  test('a forged .git file never borrows the trust of another repo', async () => {
    for (const [name, target] of [
      ['fake', join(tmp, 'main/.git/worktrees/wt')],
      ['direct', join(tmp, 'main/.git')],
      ['missing', join(tmp, 'nowhere/.git/worktrees/x')],
    ] as const) {
      const dir = await fakeWorktree(name, `gitdir: ${target}\n`);
      expect(await trustRoot(dir)).toBe(dir);
    }
  });

  test('a git folder built inside a forged worktree must sit under the main one', async () => {
    const dir = await fakeWorktree('forged', `gitdir: ${join(tmp, 'store/worktrees/f')}\n`);
    const store = join(tmp, 'store/worktrees/f');
    await mkdir(store, { recursive: true });
    await writeFile(join(store, 'commondir'), `${join(tmp, 'main/.git')}\n`);
    await writeFile(join(store, 'gitdir'), `${join(dir, '.git')}\n`);
    expect(await trustRoot(dir)).toBe(dir);
  });
});
