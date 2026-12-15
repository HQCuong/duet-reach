import { basename, relative } from 'node:path';
import { AmbiguousRepoError, UnknownRepoError } from './errors.js';

export interface Repo {
  id: string;
  path: string;
  root: string;
  worktree: boolean;
}

export function repoId(root: string, repoPath: string): string {
  const rel = relative(root, repoPath);
  return rel === '' ? basename(root) : `${basename(root)}/${rel}`;
}

function uniqueMatch(query: string, matches: Repo[]): Repo | undefined {
  if (matches.length > 1) {
    throw new AmbiguousRepoError(
      query,
      matches.map((repo) => repo.id),
    );
  }
  return matches[0];
}

export function resolveId(query: string, repos: Repo[]): Repo {
  const exact = uniqueMatch(
    query,
    repos.filter((repo) => repo.id === query),
  );
  if (exact) return exact;
  const suffix = uniqueMatch(
    query,
    repos.filter((repo) => repo.id.endsWith(`/${query}`)),
  );
  if (!suffix) throw new UnknownRepoError(query);
  return suffix;
}
