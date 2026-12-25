import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { MAX_CONFIG_BYTES } from '../git-remotes.js';
import { repoKey } from '../remote-url.js';
import { readSmallFile } from '../small-file.js';
import type { Finding } from './findings.js';

const CONFIG = '.git/config';
const HEADER = /^\s*\[\s*([\w.-]+)(?:\s+"((?:[^"\\]|\\.)*)")?\s*\]/;
const ENTRY = /^\s*([A-Za-z][\w-]*)\s*(?:=\s*(.*))?$/;

// What `git init` and `git clone` write, and settings that only name branches or people.
const ORDINARY = [
  /^core\.(repositoryformatversion|filemode|bare|logallrefupdates|ignorecase|precomposeunicode|symlinks)$/,
  /^remote\.(url|fetch|pushurl|tagopt|gh-resolved|promisor|partialclonefilter)$/,
  /^branch\./,
  /^user\./,
  /^submodule\.(url|active)$/,
  /^lfs\.repositoryformatversion$/,
];

interface Entry {
  name: string;
  subsection: string;
  value: string;
}

export function gitEntries(config: string): Entry[] {
  const entries: Entry[] = [];
  let section = '';
  let subsection = '';
  for (const line of config.split('\n')) {
    const header = HEADER.exec(line);
    if (header) {
      section = (header[1] ?? '').toLowerCase();
      subsection = header[2] ?? '';
    }
    // git accepts a setting on the same line as its section header.
    const rest = header ? line.slice(header[0].length) : line;
    const entry = ENTRY.exec(rest);
    if (!entry) {
      if (rest.trim() !== '' && !/^\s*[#;]/.test(rest)) {
        entries.push({ name: `${section}.(unreadable line)`, subsection, value: '' });
      }
      continue;
    }
    const name = `${section}.${(entry[1] ?? '').toLowerCase()}`;
    entries.push({ name, subsection, value: (entry[2] ?? '').trim().replace(/^"(.*)"$/, '$1') });
  }
  return entries;
}

function originOf(entries: Entry[]): string {
  const origin = entries.find((e) => e.name === 'remote.url' && e.subsection === 'origin');
  if (!origin) return 'none';
  // Never the raw address: it can hold a token.
  return repoKey(origin.value) ?? 'set, but not a web or SSH address';
}

async function gitHooks(repoPath: string): Promise<string[]> {
  const names = await readdir(join(repoPath, '.git', 'hooks')).catch(() => []);
  return names.filter((name) => !name.endsWith('.sample')).sort();
}

export interface GitReport {
  origin: string;
  findings: Finding[];
}

export async function gitReport(repoPath: string): Promise<GitReport | undefined> {
  const config = await readSmallFile(join(repoPath, CONFIG), MAX_CONFIG_BYTES);
  if (config === undefined) return undefined;
  const entries = gitEntries(config);
  const unusual = entries.filter(({ name }) => !ORDINARY.some((pattern) => pattern.test(name)));
  const findings: Finding[] = [
    ...[...new Set(unusual.map(({ name }) => name))].map((detail) => ({
      group: 'git' as const,
      file: CONFIG,
      detail,
    })),
    ...(await gitHooks(repoPath)).map((detail) => ({
      group: 'git' as const,
      file: '.git/hooks',
      detail,
    })),
  ];
  return { origin: originOf(entries), findings };
}
