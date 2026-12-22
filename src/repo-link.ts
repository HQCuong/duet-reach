import { AmbiguousRepoError, NoRemoteMatchError, UnknownRepoError } from './errors.js';
import { readRemotes } from './git-remotes.js';
import type { Repo } from './repo-id.js';
import { repoKey } from './remote-url.js';

// GitHub owners never start with a dot, which also rules out relative paths.
const OWNER_NAME = /^\w[\w.-]*\/[\w.-]+$/;

async function hasRemote(repo: Repo, key: string): Promise<boolean> {
  return (await readRemotes(repo.path)).some((url) => repoKey(url) === key);
}

// Only main checkouts match: worktrees share their remote, so a worktree is picked by its id.
async function findByKey(key: string, repos: Repo[]): Promise<Repo | undefined> {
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
  return matches[0];
}

export async function findByLink(link: string, repos: Repo[]): Promise<Repo> {
  const key = repoKey(link);
  if (!key) throw new NoRemoteMatchError();
  const repo = await findByKey(key, repos);
  if (!repo) throw new NoRemoteMatchError(link.includes('@') ? undefined : key);
  return repo;
}

// "owner/name" as GitHub writes it, for a query that matched no id.
export async function findByOwnerName(query: string, repos: Repo[]): Promise<Repo> {
  const key = OWNER_NAME.test(query) ? repoKey(`github.com/${query}`) : undefined;
  const repo = key && (await findByKey(key, repos));
  if (!repo) throw new UnknownRepoError(query);
  return repo;
}
