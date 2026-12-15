import { labelFor } from '../backend/label.js';
import { UsageError } from '../errors.js';
import { checkPlatform } from '../preflight.js';
import { readSidecar } from '../sidecar.js';
import { refused } from './checks.js';
import type { Ctx, Result } from './context.js';
import { findRepo } from './find-repo.js';
import { stopService } from './stop-service.js';

export interface OffArgs {
  id?: string;
  all?: boolean;
}

function stopped(ids: string[]): Result {
  const text = ids.length > 0 ? `Off: ${ids.join(', ')}.` : 'Nothing was on.';
  return { ok: true, data: { stopped: ids }, text };
}

async function offAll(ctx: Ctx): Promise<Result> {
  const ids: string[] = [];
  for (const label of await ctx.backend.listManaged()) {
    ids.push((await readSidecar(ctx.stateDir, label))?.id ?? label);
    await stopService(ctx, label);
  }
  return stopped(ids.sort());
}

async function offOne(ctx: Ctx, query: string): Promise<Result> {
  const repo = await findRepo(ctx, query);
  await stopService(ctx, labelFor(repo.id, repo.path));
  return stopped([repo.id]);
}

export async function runOff(ctx: Ctx, args: OffArgs): Promise<Result> {
  const platform = checkPlatform();
  if (!platform.ok) return refused([platform]);
  if (args.all) return offAll(ctx);
  if (!args.id) throw new UsageError('off needs a repo id or --all.');
  return offOne(ctx, args.id);
}
