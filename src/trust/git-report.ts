import { createHash } from 'node:crypto';
import { lstat, readdir } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { MAX_CONFIG_BYTES } from '../git-remotes.js';
import { repoKey } from '../remote-url.js';
import { readSmallBytes, strictText } from '../small-file.js';
import type { Finding, Parsed } from './findings.js';
import { gitEntries } from './git-config.js';
import type { GitEntry } from './git-config.js';
import { gitDirs } from './git-dirs.js';
import { withoutLogin } from './secrets.js';

// Each makes git read settings or hooks from somewhere this preview does not look.
const ELSEWHERE = ['commondir', 'config.worktree'];
const LOADS_MORE = /^include(if)?\./;

// What `git init`, `git clone` and common tools write, and settings that only name things.
const ORDINARY =
  /^(core\.(repositoryformatversion|filemode|bare|logallrefupdates|ignorecase|precomposeunicode|symlinks)|remote\.(fetch|tagopt|gh-resolved|promisor|partialclonefilter)|branch\.(merge|rebase|description|vscode-merge-base|gh-merge-base|github-pr-owner-number)|user\.(name|email|signingkey)|lfs\.repositoryformatversion)$/;

export interface GitReport extends Parsed {
  origin: string;
  // Stands for the raw content, for the code only.
  content: string[];
}

const isOrigin = ({ name, subsection }: GitEntry) =>
  name === 'remote.url' && subsection === 'origin';

function isOrdinary({ name, value }: GitEntry): boolean {
  if (name === 'branch.remote' || name === 'branch.pushremote') return /^[\w.-]+$/.test(value);
  return ORDINARY.test(name);
}

function settingFinding(
  file: string,
  { section, subsection, key, name, value }: GitEntry,
): Finding {
  const path = subsection === '' ? name : `${section}.${subsection}.${key}`;
  // A saved login header is the one git setting that is only ever a secret.
  const shown = name === 'http.extraheader' ? '(login header hidden)' : withoutLogin(value);
  return { group: 'git', file, detail: `${path}: ${shown}` };
}

interface GitDir {
  path: string;
  name: string;
  main: boolean;
}

async function addConfig(dir: GitDir, report: GitReport): Promise<void> {
  const file = `${dir.name}/config`;
  const bytes = await readSmallBytes(join(dir.path, 'config'), MAX_CONFIG_BYTES);
  const text = bytes && strictText(bytes);
  const entries = text === undefined ? undefined : gitEntries(text);
  if (text === undefined || !entries) {
    report.unchecked.push(`${file} (missing, or written in an unusual way)`);
    return;
  }
  report.content.push(file, text);
  const origin = dir.main ? entries.find(isOrigin) : undefined;
  // Never the raw address: it can hold a token.
  if (origin) report.origin = repoKey(origin.value) ?? 'set, but not a web or SSH address';
  const unusual = entries.filter((entry) => entry !== origin && !isOrdinary(entry));
  report.findings = report.findings.concat(unusual.map((entry) => settingFinding(file, entry)));
  if (entries.some(({ name }) => LOADS_MORE.test(name))) {
    report.unchecked.push(`${file} (it loads another file)`);
  }
}

async function addHooks(dir: GitDir, report: GitReport): Promise<void> {
  const file = `${dir.name}/hooks`;
  const names = await readdir(join(dir.path, 'hooks')).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') report.unchecked.push(`${file} (cannot be read)`);
    return [];
  });
  for (const name of names.filter((hook) => !hook.endsWith('.sample')).sort()) {
    const bytes = await readSmallBytes(join(dir.path, 'hooks', name), MAX_CONFIG_BYTES);
    if (!bytes) report.unchecked.push(`${file}/${name} (cannot be read)`);
    else report.content.push(file, name, createHash('sha256').update(bytes).digest('hex'));
    report.findings.push({ group: 'git', file, detail: `${name} (content not shown)` });
  }
}

// With extensions.worktreeConfig, each worktree can add settings of its own.
async function addWorktrees(dir: GitDir, report: GitReport): Promise<void> {
  const names = await readdir(join(dir.path, 'worktrees')).catch(() => []);
  for (const name of names) {
    const file = join('worktrees', name, 'config.worktree');
    if (await lstat(join(dir.path, file)).catch(() => undefined)) {
      report.unchecked.push(`${dir.name}/${file} (git settings kept in another place)`);
    }
  }
}

export async function gitReport(repoPath: string, nested: string[]): Promise<GitReport> {
  const { dirs, unchecked } = await gitDirs(repoPath, nested);
  const report: GitReport = { origin: 'none', findings: [], unchecked, content: [] };
  for (const [i, path] of dirs.entries()) {
    const dir = { path, name: relative(repoPath, path), main: i === 0 };
    await addConfig(dir, report);
    await addHooks(dir, report);
    await addWorktrees(dir, report);
    for (const name of ELSEWHERE) {
      const there = await lstat(join(path, name)).catch(() => undefined);
      if (there) report.unchecked.push(`${dir.name}/${name} (git settings kept in another place)`);
    }
  }
  return report;
}
