import { createHash } from 'node:crypto';
import { basename, dirname, join } from 'node:path';
import { readSmallFile } from '../small-file.js';
import { extensionFindings } from './extensions.js';
import type { Finding } from './findings.js';
import { gitReport } from './git-config.js';
import { mcpFindings, settingsFindings } from './settings.js';
import { MAX_SHOWN, visible } from './visible.js';
import { configFiles } from './walk.js';

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const CODE_LENGTH = 16;

export interface TrustReport {
  origin: string;
  findings: Finding[];
  unchecked: string[];
  notes: string[];
  code: string;
}

function findingsIn(file: string, text: string): Finding[] | undefined {
  const name = basename(file).toLowerCase();
  if (name === '.mcp.json') return mcpFindings(file, text);
  const inClaude = basename(dirname(file)).toLowerCase() === '.claude';
  if (inClaude && /^settings.*\.json$/.test(name)) return settingsFindings(file, text);
  return extensionFindings(file, text);
}

const shown = (finding: Finding): Finding => ({
  ...finding,
  file: visible(finding.file),
  detail: visible(finding.detail),
});

// The code stands for the full content of every file read, not only for what is shown.
export async function trustReport(repoPath: string): Promise<TrustReport> {
  const { files, unchecked, skippedModules } = await configFiles(repoPath);
  const git = await gitReport(repoPath);
  if (!git) unchecked.push('.git/config (missing, or not a plain file)');
  const hash = createHash('sha256').update(JSON.stringify([repoPath, git, skippedModules]));
  const findings: Finding[] = [];
  for (const file of files) {
    const text = await readSmallFile(join(repoPath, file), MAX_FILE_BYTES);
    const found = text === undefined ? undefined : findingsIn(file, text);
    if (!found) unchecked.push(`${file} (too large, not a plain file, or not valid JSON)`);
    findings.push(...(found ?? []));
    hash.update(JSON.stringify([file, text ?? null]));
  }
  // What the user cannot read in full, they cannot agree to.
  const long = findings.filter(({ detail }) => detail.length > MAX_SHOWN);
  unchecked.push(...long.map(({ file }) => `${file} (a value is too long to show)`));
  const notes = files.length > 0 ? [`${files.length} Claude Code files checked.`] : [];
  if (skippedModules > 0) notes.push(`Not looked into: ${skippedModules} node_modules folders.`);
  return {
    origin: git?.origin ?? 'unknown',
    findings: [...findings, ...(git?.findings ?? [])].map(shown),
    unchecked: unchecked.map(visible),
    notes,
    code: hash.digest('hex').slice(0, CODE_LENGTH),
  };
}
