import { managedServices, serviceId } from '../managed-services.js';
import type { ManagedService } from '../managed-services.js';
import { clearAttempts } from '../reconnect/attempts.js';
import { removeSidecar } from '../sidecar.js';
import { messageOf } from './context.js';
import type { Ctx } from './context.js';
import { waitUntilUnloaded } from './wait-unloaded.js';

export interface StopReport {
  stopped: string[];
  failed: { id: string; error: string }[];
}

export async function stopService(ctx: Ctx, label: string): Promise<void> {
  await ctx.backend.stop(label);
  // launchd can keep reporting the job as loaded for seconds after bootout returns.
  await waitUntilUnloaded(ctx, label);
  await removeSidecar(ctx.stateDir, label);
  await clearAttempts(ctx.stateDir, label);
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
export async function stopEach(ctx: Ctx, services: ManagedService[]): Promise<StopReport> {
  const report: StopReport = { stopped: [], failed: [] };
  for (const service of services) {
    const id = serviceId(service);
    const error = await stopQuietly(ctx, service.label);
    if (error === undefined) report.stopped.push(id);
    else report.failed.push({ id, error });
  }
  report.stopped.sort();
  return report;
}

export async function removeStale(ctx: Ctx): Promise<StopReport> {
  const stale: ManagedService[] = [];
  const unclear: StopReport['failed'] = [];
  for (const service of await managedServices(ctx)) {
    try {
      if (!(await ctx.backend.status(service.label)).loaded) stale.push(service);
    } catch (error) {
      // The job may still be running, so it is reported and left alone.
      unclear.push({ id: serviceId(service), error: messageOf(error) });
    }
  }
  const report = await stopEach(ctx, stale);
  return { ...report, failed: [...unclear, ...report.failed] };
}
