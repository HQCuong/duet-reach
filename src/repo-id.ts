import { AmbiguousRepoError, UnknownRepoError } from './errors.js';
import type { Repo } from './discover.js';

export function repoId(root: string, repoPath: string): string {
  const relative = repoPath.slice(root.length + 1);
  return `${root.slice(root.lastIndexOf('/') + 1)}/${relative}`;
}

export function resolveId(query: string, repos: Repo[]): Repo {
  const exact = repos.find((repo) => repo.id === query);
  if (exact) return exact;
  const matches = repos.filter((repo) => repo.id.endsWith(`/${query}`));
  if (matches.length === 0) throw new UnknownRepoError(query);
  if (matches.length > 1) {
    throw new AmbiguousRepoError(
      query,
      matches.map((repo) => repo.id),
    );
  }
  return matches[0]!;
}
