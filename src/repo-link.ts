import { AmbiguousRepoError, NoRemoteMatchError } from './errors.js';
import { readRemotes } from './git-remotes.js';
import type { Repo } from './repo-id.js';
import { repoKey } from './remote-url.js';

async function hasRemote(repo: Repo, key: string): Promise<boolean> {
  return (await readRemotes(repo.path)).some((url) => repoKey(url) === key);
}

// Only main checkouts match: worktrees share their remote, so a worktree is picked by its id.
export async function findByLink(link: string, repos: Repo[]): Promise<Repo> {
  const key = repoKey(link);
  if (!key) throw new NoRemoteMatchError();
  const matches: Repo[] = [];
  for (const repo of repos) {
    if (!repo.worktree && (await hasRemote(repo, key))) matches.push(repo);
  }
  if (matches.length > 1) {
    throw new AmbiguousRepoError(
      key,
      matches.map((repo) => repo.id),
    );
  }
  if (!matches[0]) throw new NoRemoteMatchError(link.includes('@') ? undefined : key);
  return matches[0];
}
