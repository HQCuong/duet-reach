import { lstat, realpath } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { readSmallFile } from '../small-file.js';

const MAX_POINTER_BYTES = 4096;

async function readPointer(path: string): Promise<string | undefined> {
  return (await readSmallFile(path, MAX_POINTER_BYTES))?.trim();
}

async function mainCheckout(worktree: string): Promise<string | undefined> {
  const marker = join(worktree, '.git');
  if (!(await lstat(marker)).isFile()) return undefined;
  const target = /^gitdir: (.+)$/.exec((await readPointer(marker)) ?? '')?.[1];
  if (target === undefined) return undefined;
  const gitDir = await realpath(resolve(worktree, target));
  const common = await readPointer(join(gitDir, 'commondir'));
  const back = await readPointer(join(gitDir, 'gitdir'));
  if (!common || !back) return undefined;
  const commonDir = await realpath(resolve(gitDir, common));
  // The main checkout must name this worktree too: a forged .git file must not borrow its trust.
  const mutual =
    dirname(gitDir) === join(commonDir, 'worktrees') &&
    (await realpath(resolve(gitDir, back))) === (await realpath(marker));
  if (!mutual) return undefined;
  return basename(commonDir) === '.git' ? dirname(commonDir) : commonDir;
}

export const trustKey = (path: string) => path.normalize('NFC');

// The key Claude Code saves trust under: the repo's own folder, or the main checkout of a worktree.
export async function trustRoot(repoPath: string): Promise<string> {
  const root = (await mainCheckout(repoPath).catch(() => undefined)) ?? repoPath;
  return trustKey(root);
}
