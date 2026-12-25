import type { Dirent } from 'node:fs';
import { readdir, realpath, stat } from 'node:fs/promises';
import { basename, join, relative, sep } from 'node:path';

const MAX_FOLDERS = 50_000;
const SKIPPED = new Set(['.git', 'node_modules']);

export interface ConfigFiles {
  files: string[];
  unchecked: string[];
  skippedModules: number;
}

// Finds every .mcp.json and everything under a .claude folder, at any depth. Names are compared
// without case, because macOS opens ".Claude" as ".claude".
export async function configFiles(repoPath: string): Promise<ConfigFiles> {
  const found: ConfigFiles = { files: [], unchecked: [], skippedModules: 0 };
  const visited = new Set<string>();
  const rel = (path: string) => relative(repoPath, path);
  const inRepo = (path: string) => path === repoPath || path.startsWith(repoPath + sep);

  async function visitLink(path: string): Promise<void> {
    const target = await realpath(path).catch(() => undefined);
    if (target === undefined || !inRepo(target)) {
      found.unchecked.push(`${rel(path)} (a link that leaves the repo or is broken)`);
    } else if ((await stat(target)).isDirectory()) await visitFolder(path, target, true);
    else found.files.push(rel(path));
  }

  async function visitEntry(folder: string, entry: Dirent, inClaude: boolean): Promise<void> {
    const path = join(folder, entry.name);
    const name = entry.name.toLowerCase();
    const relevant = inClaude || name === '.claude' || name === '.mcp.json';
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules') found.skippedModules += 1;
      if (SKIPPED.has(entry.name)) return;
      // Claude Code keeps whole checkouts in .claude/worktrees; only their own config counts.
      const worktrees = name === 'worktrees' && basename(folder).toLowerCase() === '.claude';
      await visitFolder(path, path, (inClaude && !worktrees) || name === '.claude');
    } else if (relevant && entry.isSymbolicLink()) await visitLink(path);
    else if (relevant) found.files.push(rel(path));
  }

  async function visitFolder(path: string, real: string, inClaude: boolean): Promise<void> {
    const key = `${inClaude}:${real}`;
    if (visited.has(key)) return;
    visited.add(key);
    if (visited.size > MAX_FOLDERS) {
      if (visited.size === MAX_FOLDERS + 1) found.unchecked.push('the repo has too many folders');
      return;
    }
    const entries = await readdir(path, { withFileTypes: true }).catch(() => undefined);
    if (!entries) {
      found.unchecked.push(`${rel(path) || '.'} (cannot be read)`);
      return;
    }
    for (const entry of entries) await visitEntry(path, entry, inClaude);
  }

  await visitFolder(repoPath, repoPath, false);
  found.files.sort();
  found.unchecked.sort();
  return found;
}
