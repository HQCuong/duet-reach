import { open, readdir, realpath, stat } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { OutsideRootsError } from './errors.js';
import { repoId } from './repo-id.js';
import type { Repo } from './repo-id.js';

export { resolveId } from './repo-id.js';
export type { Repo } from './repo-id.js';

const SKIPPED_DIRS = new Set(['node_modules']);
const MARKER_READ_LIMIT = 4096;

async function tryRealpath(path: string): Promise<string | undefined> {
  try {
    return await realpath(path);
  } catch {
    return undefined;
  }
}

async function readHead(file: string): Promise<string> {
  const handle = await open(file, 'r');
  try {
    const buffer = Buffer.alloc(MARKER_READ_LIMIT);
    const { bytesRead } = await handle.read(buffer, 0, MARKER_READ_LIMIT, 0);
    return buffer.subarray(0, bytesRead).toString('utf8');
  } finally {
    await handle.close();
  }
}

// A .git that is neither a directory nor a regular file (FIFO, device) is
// still a repo marker but is never opened, so it cannot hang the scan.
async function readMarker(dir: string): Promise<{ worktree: boolean } | undefined> {
  const marker = join(dir, '.git');
  try {
    const info = await stat(marker);
    if (!info.isFile()) return { worktree: false };
    return { worktree: /^gitdir:.*\/worktrees\//m.test(await readHead(marker)) };
  } catch {
    return undefined;
  }
}

// A control character (newline included) in a name could forge rows in text output or break a
// plist, so such folders are never scanned.
function isPlainName(name: string): boolean {
  return !name.startsWith('.') && !SKIPPED_DIRS.has(name) && !/\p{Cc}/u.test(name);
}

async function subdirectories(dir: string): Promise<string[]> {
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    return entries
      .filter((e) => e.isDirectory() && isPlainName(e.name))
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

async function reposUnder(root: string, depth: number): Promise<Repo[]> {
  const marker = await readMarker(root);
  if (marker) return [{ id: repoId(root, root), path: root, root, worktree: marker.worktree }];
  return walk(root, root, 1, depth);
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
    for (const repo of await reposUnder(root, depth)) {
      if (seen.has(repo.path)) continue;
      seen.add(repo.path);
      repos.push(repo);
    }
  }
  repos.sort((a, b) => a.id.localeCompare(b.id));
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
