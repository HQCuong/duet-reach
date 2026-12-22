import { labelFor } from '../backend/label.js';
import { scanRoots } from '../discover.js';
import type { Repo } from '../discover.js';
import { UsageError } from '../errors.js';
import { checkPlatform } from '../preflight.js';
import { exactMatch, matchId } from '../repo-id.js';
import { managedServices } from '../managed-services.js';
import { isLink } from '../remote-url.js';
import { findByLink, findByOwnerName } from '../repo-link.js';
import { refused } from './checks.js';
import { failed } from './context.js';
import type { Ctx, Result } from './context.js';
import { stopEach, stopQuietly } from './stop-service.js';

export interface OffArgs {
  id?: string;
  all?: boolean;
}

interface Target {
  id: string;
  label: string;
}

async function offAll(ctx: Ctx): Promise<Result> {
  const report = await stopEach(ctx, await managedServices(ctx));
  if (report.failed.length > 0) {
    const lines = report.failed.map(({ id, error }) => `Could not stop ${id}: ${error}`);
    return failed(lines.join('\n'), { ...report });
  }
  const text = report.stopped.length > 0 ? `Off: ${report.stopped.join(', ')}.` : 'Nothing was on.';
  return { ok: true, data: report, text };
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
async function findTarget(ctx: Ctx, query: string): Promise<Target> {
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

async function offOne(ctx: Ctx, query: string): Promise<Result> {
  const { id, label } = await findTarget(ctx, query);
  const wasRunning = (await ctx.backend.status(label)).loaded;
  const error = await stopQuietly(ctx, label);
  if (error !== undefined) return failed(`Could not stop ${id}: ${error}`, { id, wasRunning });
  const text = wasRunning ? `Off: ${id}.` : `${id} was not running.`;
  return { ok: true, data: { id, wasRunning }, text };
}

export async function runOff(ctx: Ctx, args: OffArgs): Promise<Result> {
  const platform = checkPlatform(ctx.platform);
  if (!platform.ok) return refused([platform]);
  if (args.all) return offAll(ctx);
  if (!args.id) throw new UsageError('off needs a repo id or --all.');
  return offOne(ctx, args.id);
}
