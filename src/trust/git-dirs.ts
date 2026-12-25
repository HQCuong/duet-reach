import { lstat, readdir, realpath } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { readSmallBytes, strictText } from '../small-file.js';

const MAX_DIRS = 300;
const MAX_POINTER_BYTES = 4096;

export interface GitDirs {
  dirs: string[];
  unchecked: string[];
}

// Submodules keep their git data in .git/modules/<name>, and a name can hold slashes.
async function addModules(repoPath: string, folder: string, found: GitDirs): Promise<void> {
  const entries = await readdir(folder, { withFileTypes: true }).catch(() => undefined);
  if (!entries) return void found.unchecked.push(`${relative(repoPath, folder)} (cannot be read)`);
  for (const entry of entries) {
    const path = join(folder, entry.name);
    if (found.dirs.length >= MAX_DIRS) return;
    if (!entry.isDirectory()) {
      found.unchecked.push(`${relative(repoPath, path)} (not a plain folder)`);
    } else await addGitDir(repoPath, path, found);
  }
}

async function addGitDir(repoPath: string, dir: string, found: GitDirs): Promise<void> {
  const opens = (name: string) => lstat(join(dir, name)).catch(() => undefined);
  if (!(await opens('HEAD'))) return addModules(repoPath, dir, found);
  found.dirs.push(dir);
  if (await opens('modules')) await addModules(repoPath, join(dir, 'modules'), found);
}

async function pointerTarget(folder: string): Promise<string | undefined> {
  const bytes = await readSmallBytes(join(folder, '.git'), MAX_POINTER_BYTES);
  const target = /^gitdir: ([^\r\n]+)\n?$/.exec((bytes && strictText(bytes)) ?? '')?.[1];
  if (target === undefined) return undefined;
  return realpath(resolve(folder, target)).catch(() => undefined);
}

// Every git folder that a git command in this repo may read settings and hooks from. `nested` are
// the subfolders with a .git of their own.
export async function gitDirs(repoPath: string, nested: string[]): Promise<GitDirs> {
  const main = join(repoPath, '.git');
  const found: GitDirs = { dirs: [main], unchecked: [] };
  const modules = join(main, 'modules');
  if (await lstat(modules).catch(() => undefined)) await addModules(repoPath, modules, found);
  for (const folder of nested) {
    const own = join(folder, '.git');
    const info = await lstat(own).catch(() => undefined);
    if (info?.isDirectory()) {
      found.dirs.push(own);
      const inner = join(own, 'modules');
      if (await lstat(inner).catch(() => undefined)) await addModules(repoPath, inner, found);
      continue;
    }
    const target = info?.isFile() ? await pointerTarget(folder) : undefined;
    if (target === undefined || !found.dirs.includes(target)) {
      found.unchecked.push(`${relative(repoPath, own)} (its git data is kept in another place)`);
    }
  }
  if (found.dirs.length >= MAX_DIRS) found.unchecked.push('.git (too many repos inside this one)');
  return found;
}
