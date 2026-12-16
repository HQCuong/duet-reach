import { resolveId, scanRoots } from '../discover.js';
import type { Repo } from '../discover.js';
import { isLink } from '../remote-url.js';
import { exactMatch } from '../repo-id.js';
import { findByLink } from '../repo-link.js';
import type { Ctx } from './context.js';

export async function findRepo(ctx: Ctx, query: string): Promise<Repo> {
  const { repos } = await scanRoots(ctx.cfg.roots, ctx.cfg.depth);
  if (!isLink(query)) return resolveId(query, repos);
  // An exact id wins, so a root laid out by host (github.com/o/r) still works by id.
  return exactMatch(query, repos) ?? findByLink(query, repos);
}
