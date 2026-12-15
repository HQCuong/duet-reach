import { readSidecar, removeSidecar } from '../sidecar.js';
import { messageOf } from './context.js';
import type { Ctx } from './context.js';

export interface StopReport {
  stopped: string[];
  failed: { id: string; error: string }[];
}

export async function stopService(ctx: Ctx, label: string): Promise<void> {
  await ctx.backend.stop(label);
  await removeSidecar(ctx.stateDir, label);
}

// Cleanup after a failure must never hide that failure: returns the error instead of throwing.
export async function stopQuietly(ctx: Ctx, label: string): Promise<string | undefined> {
  try {
    await stopService(ctx, label);
    return undefined;
  } catch (error) {
    return messageOf(error);
  }
}

// Attempts every label, so one stuck job never leaves the others running.
export async function stopEach(ctx: Ctx, labels: string[]): Promise<StopReport> {
  const report: StopReport = { stopped: [], failed: [] };
  for (const label of labels) {
    const id = (await readSidecar(ctx.stateDir, label))?.id ?? label;
    const error = await stopQuietly(ctx, label);
    if (error === undefined) report.stopped.push(id);
    else report.failed.push({ id, error });
  }
  report.stopped.sort();
  return report;
}

export async function removeStale(ctx: Ctx): Promise<StopReport> {
  const stale: string[] = [];
  for (const label of await ctx.backend.listManaged()) {
    if (!(await ctx.backend.status(label)).loaded) stale.push(label);
  }
  return stopEach(ctx, stale);
}
