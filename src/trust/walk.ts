import type { Dirent } from 'node:fs';
import { readdir, realpath, stat } from 'node:fs/promises';
import { basename, join, relative, sep } from 'node:path';
import { lookAlikes } from './names.js';

const MAX_FOLDERS = 50_000;
const SKIPPED = new Set(['.git', 'node_modules']);
const SPECIAL = ['.claude', '.mcp.json'];
const SETTINGS = ['settings.json', 'settings.local.json'];

export interface ConfigFiles {
  files: string[];
  unchecked: string[];
  skippedModules: number;
}

interface Folder {
  path: string;
  // Real paths from the repo down to here, to notice a link that leads back up.
  parents: string[];
  inClaude: boolean;
}

// Finds every .mcp.json and everything under a .claude folder, at any depth. Files keep the path
// they were reached by, because Claude Code gives them their role by that path.
export async function configFiles(repoPath: string): Promise<ConfigFiles> {
  const found: ConfigFiles = { files: [], unchecked: [], skippedModules: 0 };
  let folders = 0;
  const unchecked = (path: string, reason: string) =>
    found.unchecked.push(`${relative(repoPath, path) || '.'} (${reason})`);

  async function visitLink(path: string, folder: Folder): Promise<void> {
    const target = await realpath(path).catch(() => undefined);
    if (!target?.startsWith(repoPath + sep) && target !== repoPath) {
      return void unchecked(path, 'a link that leaves the repo or is broken');
    }
    if (!(await stat(target)).isDirectory()) return void found.files.push(relative(repoPath, path));
    if (folder.parents.includes(target)) return void unchecked(path, 'a link to a folder above it');
    await visitFolder({ path, parents: [...folder.parents, target], inClaude: true });
  }

  async function visitEntry(folder: Folder, entry: Dirent): Promise<void> {
    const path = join(folder.path, entry.name);
    const relevant = folder.inClaude || SPECIAL.includes(entry.name);
    if (entry.isDirectory()) {
      if (!folder.inClaude && SKIPPED.has(entry.name)) {
        if (entry.name === 'node_modules') found.skippedModules += 1;
        return;
      }
      // Claude Code keeps whole checkouts in .claude/worktrees; only their own config counts.
      const worktrees = entry.name === 'worktrees' && basename(folder.path) === '.claude';
      const real = join(folder.parents.at(-1) ?? repoPath, entry.name);
      const inClaude = (folder.inClaude && !worktrees) || entry.name === '.claude';
      await visitFolder({ path, parents: [...folder.parents, real], inClaude });
    } else if (relevant && entry.isSymbolicLink()) await visitLink(path, folder);
    else if (relevant) found.files.push(relative(repoPath, path));
  }

  async function visitFolder(folder: Folder): Promise<void> {
    folders += 1;
    if (folders === MAX_FOLDERS + 1) unchecked(repoPath, 'too many folders');
    if (folders > MAX_FOLDERS) return;
    const entries = await readdir(folder.path, { withFileTypes: true }).catch(() => undefined);
    if (!entries) return void unchecked(folder.path, 'cannot be read');
    const names = new Set(entries.map((entry) => entry.name));
    const special = basename(folder.path) === '.claude' ? [...SPECIAL, ...SETTINGS] : SPECIAL;
    for (const name of await lookAlikes(folder.path, names, special)) {
      unchecked(folder.path, `holds a file or folder whose name passes for ${name}`);
    }
    for (const entry of entries) await visitEntry(folder, entry);
  }

  await visitFolder({ path: repoPath, parents: [repoPath], inClaude: false });
  found.files.sort();
  found.unchecked.sort();
  return found;
}
