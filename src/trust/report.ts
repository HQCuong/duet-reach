import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { readSmallBytes, strictText } from '../small-file.js';
import { parseExtension } from './extensions.js';
import type { Finding, Parsed } from './findings.js';
import { unreadable } from './findings.js';
import { gitReport } from './git-report.js';
import { fold } from './names.js';
import { parsePlugin, parseServers, parseSettings } from './settings.js';
import { MAX_SHOWN, visible } from './visible.js';
import { configFiles } from './walk.js';

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_FINDINGS = 300;
// Well under what Claude Code passes on in full from one command.
const MAX_TEXT = 15_000;
const MAX_TOTAL_BYTES = 50 * 1024 * 1024;
const CODE_LENGTH = 32;

const PARSERS: [RegExp, (file: string, text: string) => Parsed][] = [
  [/(^|\/)\.mcp\.json$/, parseServers],
  [/(^|\/)\.claude\/settings[^/]*\.json$/, parseSettings],
  [/(^|\/)(plugin|marketplace|hooks)\.json$/, parsePlugin],
  [/\.md$/, parseExtension],
];

export interface TrustReport {
  origin: string;
  findings: Finding[];
  unchecked: string[];
  notes: string[];
  code: string;
}

const nothing: Parsed = { findings: [], unchecked: [] };

function parseFile(file: string, bytes: Buffer): Parsed {
  const name = fold(file);
  if (/(^|\/)\.claude\/workflows\//.test(name)) {
    const detail = 'workflow (content not shown)';
    return { findings: [{ group: 'extensions', file, detail }], unchecked: [] };
  }
  const parser = PARSERS.find(([pattern]) => pattern.test(name))?.[1];
  if (!parser) return nothing;
  const text = strictText(bytes);
  return text === undefined ? unreadable(file, 'not valid text') : parser(file, text);
}

// What the user cannot read in full, they cannot agree to.
function tooMuch(found: Finding[], findings: Finding[]): string[] {
  const long = found.filter(({ detail }) => detail.length > MAX_SHOWN);
  const size = findings.reduce((sum, { file, detail }) => sum + file.length + detail.length, 0);
  const all = findings.length > MAX_FINDINGS || size > MAX_TEXT;
  return [
    ...new Set(long.map(({ file }) => `${file} (a value is too long to show)`)),
    ...(all ? [`the full list (${findings.length} items, too many to show)`] : []),
  ];
}

const shown = ({ group, file, detail }: Finding): Finding => ({
  group,
  file: visible(file),
  detail: visible(detail),
});

// The code stands for the full content of every file read, not only for what is shown.
export async function trustReport(repoPath: string): Promise<TrustReport> {
  const { files, nestedRepos, unchecked, skippedModules } = await configFiles(repoPath);
  const git = await gitReport(repoPath, nestedRepos);
  const hash = createHash('sha256');
  hash.update(JSON.stringify([repoPath, git.content, skippedModules, files]));
  let found: Finding[] = [];
  let left = MAX_TOTAL_BYTES;
  for (const file of files) {
    const bytes = await readSmallBytes(join(repoPath, file), Math.min(left, MAX_FILE_BYTES));
    const parsed = bytes ? parseFile(file, bytes) : unreadable(file, 'too large, or not a file');
    found = found.concat(parsed.findings);
    unchecked.push(...parsed.unchecked);
    if (!bytes) break;
    left -= bytes.length;
    hash.update(createHash('sha256').update(bytes).digest());
  }
  found = found.concat(git.findings);
  const findings = found.map(shown);
  unchecked.push(...git.unchecked, ...tooMuch(found, findings));
  const notes = files.length > 0 ? [`Claude Code files checked: ${files.length}.`] : [];
  if (skippedModules > 0) notes.push(`node_modules folders not looked into: ${skippedModules}.`);
  return {
    origin: git.origin,
    findings: findings.slice(0, MAX_FINDINGS),
    unchecked: unchecked.slice(0, MAX_FINDINGS).map(visible),
    notes,
    code: hash.digest('hex').slice(0, CODE_LENGTH),
  };
}
