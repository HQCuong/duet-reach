import { removeSidecar } from '../sidecar.js';
import type { Ctx } from './context.js';

export async function stopService(ctx: Ctx, label: string): Promise<void> {
  await ctx.backend.stop(label);
  await removeSidecar(ctx.stateDir, label);
}

export async function removeStale(ctx: Ctx): Promise<void> {
  for (const label of await ctx.backend.listManaged()) {
    if (!(await ctx.backend.status(label)).loaded) await stopService(ctx, label);
  }
}
