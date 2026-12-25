import { scanRoots } from '../discover.js';
import type { Repo } from '../discover.js';
import { NotARepoError, UnknownRepoError } from '../errors.js';
import { findPlainFolder } from '../plain-folder.js';
import { isLink } from '../remote-url.js';
import { exactMatch, matchId } from '../repo-id.js';
import { findByLink, findByOwnerName } from '../repo-link.js';
import type { Ctx } from './context.js';

async function findByName(ctx: Ctx, query: string, repos: Repo[]): Promise<Repo> {
  const repo = matchId(query, repos);
  if (repo) return repo;
  try {
    return await findByOwnerName(query, repos);
  } catch (error) {
    if (!(error instanceof UnknownRepoError)) throw error;
    const folder = await findPlainFolder(query, ctx.cfg, repos);
    throw folder ? new NotARepoError(folder.id, folder.path) : error;
  }
}

export async function findRepo(ctx: Ctx, query: string): Promise<Repo> {
  const { repos } = await scanRoots(ctx.cfg.roots, ctx.cfg.depth);
  if (!isLink(query)) return findByName(ctx, query, repos);
  // An exact id wins, so a root laid out by host (github.com/o/r) still works by id.
  return exactMatch(query, repos) ?? findByLink(query, repos);
}
