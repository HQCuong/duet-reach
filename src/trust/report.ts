import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { readSmallFile } from '../small-file.js';
import { parseExtension } from './extensions.js';
import type { Finding, Parsed } from './findings.js';
import { unreadable } from './findings.js';
import { gitReport } from './git-report.js';
import { fold } from './names.js';
import { parseServers, parseSettings } from './settings.js';
import { MAX_SHOWN, visible } from './visible.js';
import { configFiles } from './walk.js';

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_FINDINGS = 300;
const MAX_TEXT = 30_000;
const CODE_LENGTH = 32;

export interface TrustReport {
  origin: string;
  findings: Finding[];
  unchecked: string[];
  notes: string[];
  code: string;
}

function parseFile(file: string, text: string | undefined): Parsed {
  if (text === undefined) return unreadable(file, 'too large, or not a plain file');
  const name = fold(file);
  if (/(^|\/)\.mcp\.json$/.test(name)) return parseServers(file, text);
  if (/(^|\/)\.claude\/settings[^/]*\.json$/.test(name)) return parseSettings(file, text);
  return parseExtension(file, text);
}

// What the user cannot read in full, they cannot agree to.
function tooMuch(findings: Finding[]): string[] {
  const long = findings.filter(({ detail }) => detail.length > MAX_SHOWN);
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
  const { files, unchecked, skippedModules } = await configFiles(repoPath);
  const git = await gitReport(repoPath);
  const hash = createHash('sha256');
  hash.update(JSON.stringify([repoPath, git.content, skippedModules]));
  let findings: Finding[] = [];
  for (const file of files) {
    const text = await readSmallFile(join(repoPath, file), MAX_FILE_BYTES);
    const parsed = parseFile(file, text);
    findings = findings.concat(parsed.findings);
    unchecked.push(...parsed.unchecked);
    hash.update(JSON.stringify([file, text ?? null]));
  }
  findings = findings.concat(git.findings);
  unchecked.push(...git.unchecked, ...tooMuch(findings));
  const notes = files.length > 0 ? [`Claude Code files checked: ${files.length}.`] : [];
  if (skippedModules > 0) notes.push(`node_modules folders not looked into: ${skippedModules}.`);
  return {
    origin: git.origin,
    findings: findings.slice(0, MAX_FINDINGS).map(shown),
    unchecked: unchecked.slice(0, MAX_FINDINGS).map(visible),
    notes,
    code: hash.digest('hex').slice(0, CODE_LENGTH),
  };
}
