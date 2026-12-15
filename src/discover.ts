import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { OutsideRootsError } from './errors.js';
import { repoId } from './repo-id.js';

export { resolveId } from './repo-id.js';

export interface Repo {
  id: string;
  path: string;
  root: string;
  worktree: boolean;
}

const SKIPPED_DIRS = new Set(['node_modules']);

async function tryRealpath(path: string): Promise<string | undefined> {
  try {
    return await realpath(path);
  } catch {
    return undefined;
  }
}

async function readMarker(dir: string): Promise<{ worktree: boolean } | undefined> {
  const marker = join(dir, '.git');
  try {
    if ((await stat(marker)).isDirectory()) return { worktree: false };
    const content = await readFile(marker, 'utf8');
    return { worktree: /^gitdir:.*\/worktrees\//m.test(content) };
  } catch {
    return undefined;
  }
}

async function subdirectories(dir: string): Promise<string[]> {
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    return entries
      .filter((e) => e.isDirectory() && !e.name.startsWith('.') && !SKIPPED_DIRS.has(e.name))
      .map((e) => join(dir, e.name));
  } catch {
    return [];
  }
}

async function walk(root: string, dir: string, level: number, depth: number): Promise<Repo[]> {
  if (level > depth) return [];
  const found: Repo[] = [];
  for (const child of await subdirectories(dir)) {
    const marker = await readMarker(child);
    if (marker) {
      found.push({ id: repoId(root, child), path: child, root, worktree: marker.worktree });
    } else {
      found.push(...(await walk(root, child, level + 1, depth)));
    }
  }
  return found;
}

export async function scanRoots(
  roots: string[],
  depth: number,
): Promise<{ repos: Repo[]; missingRoots: string[] }> {
  const resolved: string[] = [];
  const missingRoots: string[] = [];
  for (const root of roots) {
    const real = await tryRealpath(root);
    if (real) resolved.push(real);
    else missingRoots.push(root);
  }
  // Outermost root first, so an overlapping inner root never claims a repo's id.
  resolved.sort((a, b) => a.length - b.length);
  const seen = new Set<string>();
  const repos: Repo[] = [];
  for (const root of new Set(resolved)) {
    for (const repo of await walk(root, root, 1, depth)) {
      if (seen.has(repo.path)) continue;
      seen.add(repo.path);
      repos.push(repo);
    }
  }
  return { repos, missingRoots };
}

export async function assertInsideRoots(repoPath: string, roots: string[]): Promise<void> {
  const real = await tryRealpath(repoPath);
  for (const root of roots) {
    const realRoot = await tryRealpath(root);
    if (real && realRoot && (real === realRoot || real.startsWith(realRoot + sep))) return;
  }
  throw new OutsideRootsError(repoPath);
}
