import type { Dirent } from 'node:fs';
import { readdir, realpath, stat } from 'node:fs/promises';
import { basename, join, relative, sep } from 'node:path';
import { looksBare, lookAlikes } from './names.js';
import { trustKey, trustRoot } from './root.js';

const MAX_FOLDERS = 50_000;
const MAX_FILES = 5_000;
const SKIPPED = new Set(['.git', 'node_modules']);
const SPECIAL = ['.claude', '.mcp.json'];
const SETTINGS = ['settings.json', 'settings.local.json'];

export interface ConfigFiles {
  files: string[];
  // Folders with a .git of their own, such as submodules.
  nestedRepos: string[];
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
  const found: ConfigFiles = { files: [], nestedRepos: [], unchecked: [], skippedModules: 0 };
  let folders = 0;
  const full = () => folders > MAX_FOLDERS || found.files.length > MAX_FILES;
  const unchecked = (path: string, reason: string) =>
    found.unchecked.push(`${relative(repoPath, path) || '.'} (${reason})`);
  const inRepo = (path: string) => path === repoPath || path.startsWith(repoPath + sep);

  async function visitLink(path: string, folder: Folder, relevant: boolean): Promise<void> {
    const target = await realpath(path).catch(() => undefined);
    const isFolder = target !== undefined && (await stat(target)).isDirectory();
    if (!relevant) {
      // Its own config is found where it really is, unless that place is not looked into.
      const seen =
        !isFolder ||
        (inRepo(target) &&
          !relative(repoPath, target)
            .split(sep)
            .some((part) => SKIPPED.has(part)));
      if (!seen) unchecked(path, 'a link to a folder that is not looked into');
    } else if (target === undefined || !inRepo(target)) {
      unchecked(path, 'a link that leaves the repo or is broken');
    } else if (!isFolder) found.files.push(relative(repoPath, path));
    else if (folder.parents.includes(target)) unchecked(path, 'a link to a folder above it');
    else await visitFolder({ path, parents: [...folder.parents, target], inClaude: true });
  }

  async function visitSubfolder(path: string, folder: Folder, name: string): Promise<void> {
    if (!folder.inClaude && SKIPPED.has(name)) {
      if (name === 'node_modules') found.skippedModules += 1;
      return;
    }
    // Claude Code keeps whole checkouts in .claude/worktrees; only their own config counts.
    const worktrees = name === 'worktrees' && basename(folder.path) === '.claude';
    const real = join(folder.parents.at(-1) ?? repoPath, name);
    const inClaude = (folder.inClaude && !worktrees) || name === '.claude';
    await visitFolder({ path, parents: [...folder.parents, real], inClaude });
  }

  async function visitEntry(folder: Folder, entry: Dirent): Promise<void> {
    const path = join(folder.path, entry.name);
    const relevant = folder.inClaude || SPECIAL.includes(entry.name);
    if (entry.name === 'node_modules' && !entry.isDirectory() && !folder.inClaude)
      found.skippedModules += 1;
    else if (entry.isDirectory()) await visitSubfolder(path, folder, entry.name);
    else if (entry.isSymbolicLink()) await visitLink(path, folder, relevant);
    else if (relevant) found.files.push(relative(repoPath, path));
  }

  async function checkNames(folder: Folder, names: Set<string>): Promise<void> {
    const special = basename(folder.path) === '.claude' ? [...SPECIAL, ...SETTINGS] : SPECIAL;
    for (const name of await lookAlikes(folder.path, names, special)) {
      unchecked(folder.path, `holds a file or folder whose name passes for ${name}`);
    }
    if (folder.path === repoPath) return;
    if (looksBare(names)) unchecked(folder.path, 'git would take it for a repo of its own');
    const own = names.has('.git') || (await lookAlikes(folder.path, names, ['.git'])).length > 0;
    // A worktree of this same repo reads the git data that is already looked into.
    if (own && (await trustRoot(folder.path)) !== trustKey(repoPath)) {
      found.nestedRepos.push(folder.path);
    }
  }

  async function visitFolder(folder: Folder): Promise<void> {
    folders += 1;
    if (full()) return;
    const entries = await readdir(folder.path, { withFileTypes: true }).catch(() => undefined);
    if (!entries) return void unchecked(folder.path, 'cannot be read');
    await checkNames(folder, new Set(entries.map((entry) => entry.name)));
    for (const entry of entries) {
      if (full()) return;
      await visitEntry(folder, entry);
    }
  }

  await visitFolder({ path: repoPath, parents: [repoPath], inClaude: false });
  if (full()) unchecked(repoPath, 'too many files or folders');
  found.files.sort();
  found.unchecked.sort();
  return found;
}
