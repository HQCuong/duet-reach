import { labelFor } from '../backend/label.js';
import { scanRoots } from '../discover.js';
import type { Repo } from '../discover.js';
import { managedServices } from '../managed-services.js';
import { isLink } from '../remote-url.js';
import { exactMatch, matchId } from '../repo-id.js';
import { findByLink, findByOwnerName } from '../repo-link.js';
import type { Ctx } from './context.js';

export interface Target {
  id: string;
  label: string;
}

async function managedTargets(ctx: Ctx): Promise<Target[]> {
  return (await managedServices(ctx)).flatMap(({ label, sidecar }) =>
    sidecar ? [{ id: sidecar.id, label }] : [],
  );
}

function targetOf(repo: Repo): Target {
  return { id: repo.id, label: labelFor(repo.id, repo.path) };
}

// Managed ids come from sidecars, so a running repo whose folder was moved or deleted can still be
// stopped. Exact ids are tried before any suffix, so "foo" never stops a running "x/foo" by accident,
// and before a link, so a root laid out by host (github.com/o/r) still works by id.
export async function findTarget(ctx: Ctx, query: string): Promise<Target> {
  const managed = await managedTargets(ctx);
  const exactManaged = exactMatch(query, managed);
  if (exactManaged) return exactManaged;
  const { repos } = await scanRoots(ctx.cfg.roots, ctx.cfg.depth);
  const exactScanned = exactMatch(query, repos);
  if (exactScanned) return targetOf(exactScanned);
  if (isLink(query)) return targetOf(await findByLink(query, repos));
  const scanned = repos.map(targetOf);
  const managedIds = new Set(managed.map((target) => target.id));
  const targets = [...managed, ...scanned.filter((target) => !managedIds.has(target.id))];
  return matchId(query, targets) ?? targetOf(await findByOwnerName(query, repos));
}
