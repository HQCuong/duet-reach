import { readTrust } from '../preflight.js';
import type { TrustLookup } from '../preflight.js';
import { trustRoot } from './root.js';

export interface RepoTrust {
  verdict: TrustLookup;
  root: string;
}

export async function repoTrust(
  claudeJsonPath: string,
): Promise<(repoPath: string) => Promise<RepoTrust>> {
  const lookup = await readTrust(claudeJsonPath);
  return async (repoPath) => {
    const root = await trustRoot(repoPath);
    return { verdict: lookup(root), root };
  };
}
