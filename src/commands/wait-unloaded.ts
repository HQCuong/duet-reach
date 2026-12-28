import { setTimeout as sleep } from 'node:timers/promises';
import { StillStoppingError } from '../errors.js';
import type { Ctx } from './context.js';

export async function waitUntilUnloaded(
  ctx: Ctx,
  label: string,
  backend = ctx.backend,
): Promise<void> {
  const { intervalMs, timeoutMs } = ctx.unloadWait;
  const deadline = Date.now() + timeoutMs;
  while ((await backend.status(label)).loaded) {
    if (Date.now() >= deadline) throw new StillStoppingError(label, timeoutMs / 1000);
    await sleep(intervalMs);
  }
}
