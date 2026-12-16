import { resolveId, scanRoots } from '../discover.js';
import type { Repo } from '../discover.js';
import { isLink } from '../remote-url.js';
import { findByLink } from '../repo-link.js';
import type { Ctx } from './context.js';

export async function findRepo(ctx: Ctx, query: string): Promise<Repo> {
  const { repos } = await scanRoots(ctx.cfg.roots, ctx.cfg.depth);
  return isLink(query) ? findByLink(query, repos) : resolveId(query, repos);
}
