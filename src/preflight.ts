import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { managedServices, serviceId } from './managed-services.js';
import type { ServiceStore } from './managed-services.js';
import { isExecutableFile } from './which.js';

export interface Check {
  name: 'config' | 'claude' | 'trust' | 'trust-all' | 'cap' | 'platform' | 'roots';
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

export function trustCheck(result: TrustLookup, repoPath: string): Check {
  if (result === 'trusted') return { name: 'trust', ok: true, message: 'Trust prompt accepted.' };
  if (result === 'untrusted') {
    return {
      name: 'trust',
      ok: false,
      message: `Run \`claude\` once in ${repoPath} and accept the trust prompt.`,
    };
  }
  return { name: 'trust', ok: false, message: TRUST_UNKNOWN_MESSAGE };
}

export async function checkTrust(
  repoPath: string,
  claudeJsonPath: string = join(homedir(), '.claude.json'),
): Promise<Check> {
  return trustCheck((await readTrust(claudeJsonPath))(repoPath), repoPath);
}

export async function checkCap(store: ServiceStore, cap: number): Promise<Check> {
  const services = await managedServices(store);
  const statuses = await Promise.all(services.map(({ label }) => store.backend.status(label)));
  const loaded = services.filter((_, i) => statuses[i]?.loaded).map(serviceId);
  if (loaded.length >= cap) {
    return {
      name: 'cap',
      ok: false,
      message: `Cap of ${cap} servers reached: ${loaded.join(', ')}.`,
    };
  }
  return { name: 'cap', ok: true, message: `${loaded.length} of ${cap} servers loaded.` };
}

export function checkPlatform(platform: string = process.platform): Check {
  if (platform === 'darwin') return { name: 'platform', ok: true, message: 'macOS detected.' };
  return { name: 'platform', ok: false, message: `${platform} is not supported; macOS only.` };
}
