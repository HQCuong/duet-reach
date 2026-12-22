import { UsageError } from '../errors.js';
import type { ManagedService } from '../managed-services.js';
import { checkPlatform } from '../preflight.js';
import { managedServices, serviceId } from '../managed-services.js';
import { refused } from './checks.js';
import { failed } from './context.js';
import type { Ctx, Result } from './context.js';
import { isEntry } from './entry.js';
import { findTarget } from './find-target.js';
import { stopEach, stopQuietly } from './stop-service.js';

export interface OffArgs {
  id?: string;
  all?: boolean;
}

async function runningEntry(ctx: Ctx, services: ManagedService[]): Promise<string[]> {
  const entries = services.filter((service) => isEntry(ctx, serviceId(service)));
  const statuses = await Promise.all(entries.map(({ label }) => ctx.backend.status(label)));
  return entries.filter((_, i) => statuses[i]?.loaded).map(serviceId);
}

async function offAll(ctx: Ctx): Promise<Result> {
  const services = await managedServices(ctx);
  const kept = await runningEntry(ctx, services);
  const stops = await stopEach(
    ctx,
    services.filter((service) => !kept.includes(serviceId(service))),
  );
  const report = kept.length > 0 ? { ...stops, kept } : stops;
  if (report.failed.length > 0) {
    const lines = report.failed.map(({ id, error }) => `Could not stop ${id}: ${error}`);
    return failed(lines.join('\n'), { ...report });
  }
  const off = report.stopped.length > 0 ? `Off: ${report.stopped.join(', ')}.` : 'Nothing was on.';
  const keptText = kept.map((id) => `Kept the entry-point session: ${id}.`);
  return { ok: true, data: report, text: [off, ...keptText].join('\n') };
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
