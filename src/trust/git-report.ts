import { lstat, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { MAX_CONFIG_BYTES } from '../git-remotes.js';
import { repoKey } from '../remote-url.js';
import { readSmallFile } from '../small-file.js';
import type { Finding, Parsed } from './findings.js';
import { gitEntries } from './git-config.js';
import type { GitEntry } from './git-config.js';
import { maskUrls } from './visible.js';

const CONFIG = '.git/config';
const HOOKS = '.git/hooks';

// What `git init`, `git clone` and common tools write, and settings that only name things.
const ORDINARY =
  /^(core\.(repositoryformatversion|filemode|bare|logallrefupdates|ignorecase|precomposeunicode|symlinks)|remote\.(url|fetch|pushurl|tagopt|gh-resolved|promisor|partialclonefilter)|branch\.(remote|merge|rebase|description|pushremote|vscode-merge-base|gh-merge-base|github-pr-owner-number)|user\.(name|email|signingkey)|submodule\.(url|active)|lfs\.repositoryformatversion)$/;
const SECRET_VALUE = /extraheader|password|token/;

export interface GitReport extends Parsed {
  origin: string;
  // Raw content, for the code only.
  content: string[];
}

function originOf(entries: GitEntry[]): string {
  const origin = entries.find((e) => e.name === 'remote.url' && e.subsection === 'origin');
  if (!origin) return 'none';
  // Never the raw address: it can hold a token.
  return repoKey(origin.value) ?? 'set, but not a web or SSH address';
}

function settingFinding({ name, value }: GitEntry): Finding {
  const shown = SECRET_VALUE.test(name) ? '(value hidden)' : maskUrls(value);
  return { group: 'git', file: CONFIG, detail: `${name}: ${shown}` };
}

async function addConfig(repoPath: string, report: GitReport): Promise<void> {
  const text = await readSmallFile(join(repoPath, CONFIG), MAX_CONFIG_BYTES);
  const entries = text === undefined ? undefined : gitEntries(text);
  if (text === undefined || !entries) {
    report.unchecked.push(`${CONFIG} (missing, or written in an unusual way)`);
    return;
  }
  report.content.push(text);
  report.origin = originOf(entries);
  report.findings.push(
    ...entries.filter(({ name }) => !ORDINARY.test(name)).map((entry) => settingFinding(entry)),
  );
  if (entries.some(({ name }) => /^include(if)?\./.test(name))) {
    report.unchecked.push(`${CONFIG} (it loads another file)`);
  }
}

async function addHooks(repoPath: string, report: GitReport): Promise<void> {
  const names = await readdir(join(repoPath, HOOKS)).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') report.unchecked.push(`${HOOKS} (cannot be read)`);
    return [];
  });
  for (const name of names.filter((hook) => !hook.endsWith('.sample')).sort()) {
    const text = await readSmallFile(join(repoPath, HOOKS, name), MAX_CONFIG_BYTES);
    if (text === undefined) report.unchecked.push(`${HOOKS}/${name} (cannot be read)`);
    report.content.push(name, text ?? '');
    report.findings.push({ group: 'git', file: HOOKS, detail: name });
  }
}

export async function gitReport(repoPath: string): Promise<GitReport> {
  const report: GitReport = { origin: 'unknown', findings: [], unchecked: [], content: [] };
  await addConfig(repoPath, report);
  await addHooks(repoPath, report);
  // A main checkout has no such file; with one, git reads its settings and hooks elsewhere.
  if (await lstat(join(repoPath, '.git', 'commondir')).catch(() => undefined)) {
    report.unchecked.push('.git/commondir (its git data is kept in another folder)');
  }
  return report;
}
