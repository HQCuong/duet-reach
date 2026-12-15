import { labelFor } from '../backend/label.js';
import { UnknownRepoError, UsageError } from '../errors.js';
import { checkPlatform } from '../preflight.js';
import { resolveId } from '../repo-id.js';
import { readSidecar } from '../sidecar.js';
import { refused } from './checks.js';
import { failed } from './context.js';
import type { Ctx, Result } from './context.js';
import { findRepo } from './find-repo.js';
import { stopEach, stopService } from './stop-service.js';

export interface OffArgs {
  id?: string;
  all?: boolean;
}

interface Target {
  id: string;
  label: string;
}

async function offAll(ctx: Ctx): Promise<Result> {
  const report = await stopEach(ctx, await ctx.backend.listManaged());
  if (report.failed.length > 0) {
    const lines = report.failed.map(({ id, error }) => `Could not stop ${id}: ${error}`);
    return failed(lines.join('\n'), { ...report });
  }
  const text = report.stopped.length > 0 ? `Off: ${report.stopped.join(', ')}.` : 'Nothing was on.';
  return { ok: true, data: report, text };
}

async function managedTargets(ctx: Ctx): Promise<Target[]> {
  const targets: Target[] = [];
  for (const label of await ctx.backend.listManaged()) {
    const sidecar = await readSidecar(ctx.stateDir, label);
    if (sidecar) targets.push({ id: sidecar.id, label });
  }
  return targets;
}

// Managed services first, so a running repo whose folder was moved or deleted can still be stopped.
async function findTarget(ctx: Ctx, query: string): Promise<Target> {
  try {
    return resolveId(query, await managedTargets(ctx));
  } catch (error) {
    if (!(error instanceof UnknownRepoError)) throw error;
  }
  const repo = await findRepo(ctx, query);
  return { id: repo.id, label: labelFor(repo.id, repo.path) };
}

async function offOne(ctx: Ctx, query: string): Promise<Result> {
  const { id, label } = await findTarget(ctx, query);
  const wasRunning = (await ctx.backend.status(label)).loaded;
  await stopService(ctx, label);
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
