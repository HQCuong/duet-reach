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

function uniqueMatch<T extends { id: string }>(query: string, matches: T[]): T | undefined {
  if (matches.length > 1) {
    throw new AmbiguousRepoError(
      query,
      matches.map((match) => match.id),
    );
  }
  return matches[0];
}

export function exactMatch<T extends { id: string }>(query: string, repos: T[]): T | undefined {
  return uniqueMatch(
    query,
    repos.filter((repo) => repo.id === query),
  );
}

export function matchId<T extends { id: string }>(query: string, repos: T[]): T | undefined {
  const suffixMatches = () => repos.filter((repo) => repo.id.endsWith(`/${query}`));
  return exactMatch(query, repos) ?? uniqueMatch(query, suffixMatches());
}

export function resolveId<T extends { id: string }>(query: string, repos: T[]): T {
  const match = matchId(query, repos);
  if (!match) throw new UnknownRepoError(query);
  return match;
}
