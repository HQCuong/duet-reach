import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { shellArg } from './shell-arg.js';
import { trustKey, trustRoot } from './trust/root.js';
import { isExecutableFile } from './which.js';

export interface Check {
  name:
    | 'config'
    | 'claude'
    | 'trust'
    | 'trust-all'
    | 'ask-rule'
    | 'reconnect'
    | 'cap'
    | 'platform'
    | 'roots'
    | 'entry'
    | 'replace';
  ok: boolean;
  warn?: boolean;
  message: string;
}

// The server runs inside each repo, so a relative program or PATH entry would resolve there.
function relativePathProblem(path: string, pathEnv: unknown): string | undefined {
  if (!isAbsolute(path)) return 'claudePath must be an absolute path.';
  if (typeof pathEnv !== 'string' || pathEnv.split(':').some((dir) => !isAbsolute(dir))) {
    return 'every env.PATH entry must be an absolute path.';
  }
  return undefined;
}

export async function checkClaude(path: string, pathEnv: unknown): Promise<Check> {
  const problem = relativePathProblem(path, pathEnv);
  if (problem) {
    return { name: 'claude', ok: false, message: `${problem} Run "duet-reach init --yes".` };
  }
  if (await isExecutableFile(path)) {
    return { name: 'claude', ok: true, message: `claude found at ${path}` };
  }
  return { name: 'claude', ok: false, message: `claude is not executable at ${path}` };
}

export type TrustLookup = 'trusted' | 'untrusted' | 'unknown';

export const TRUST_UNKNOWN_MESSAGE =
  'Could not verify the trust prompt (unreadable or unexpected ~/.claude.json).';

// Reads ~/.claude.json once; the returned lookup exposes only a verdict per repo path.
export async function readTrust(
  claudeJsonPath: string,
): Promise<(repoPath: string) => TrustLookup> {
  try {
    const data: unknown = JSON.parse(await readFile(claudeJsonPath, 'utf8'));
    const projects = (data as { projects?: unknown } | null)?.projects;
    if (typeof projects !== 'object' || projects === null) return () => 'unknown';
    const entries = projects as Record<string, { hasTrustDialogAccepted?: unknown } | null>;
    return (repoPath) =>
      entries[repoPath]?.hasTrustDialogAccepted === true ? 'trusted' : 'untrusted';
  } catch {
    return () => 'unknown';
  }
}

export interface TrustSubject {
  id: string;
  path: string;
}

function untrustedMessage({ id, path }: TrustSubject, root: string): string {
  if (root !== trustKey(path)) {
    return `${id} is a worktree and uses the trust of ${root}, which is not trusted yet. Trust that repo first.`;
  }
  return `${id} is not trusted yet. Run "duet-reach trust ${shellArg(id)}" to see what trusting it turns on.`;
}

export function trustCheck(result: TrustLookup, repo: TrustSubject, root: string): Check {
  if (result === 'trusted') return { name: 'trust', ok: true, message: `${repo.id} is trusted.` };
  if (result === 'untrusted') {
    return { name: 'trust', ok: false, message: untrustedMessage(repo, root) };
  }
  return { name: 'trust', ok: false, message: `${repo.id}: ${TRUST_UNKNOWN_MESSAGE}` };
}

export async function checkTrust(
  repo: TrustSubject,
  claudeJsonPath: string = join(homedir(), '.claude.json'),
): Promise<Check> {
  const root = await trustRoot(repo.path);
  return trustCheck((await readTrust(claudeJsonPath))(root), repo, root);
}

export function checkPlatform(platform: string = process.platform): Check {
  if (platform === 'darwin') return { name: 'platform', ok: true, message: 'macOS detected.' };
  return { name: 'platform', ok: false, message: `${platform} is not supported; macOS only.` };
}
