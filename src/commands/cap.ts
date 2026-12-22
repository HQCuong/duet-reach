import { managedServices, serviceId } from '../managed-services.js';
import type { ManagedService } from '../managed-services.js';
import type { Check } from '../preflight.js';
import type { Ctx } from './context.js';
import { statusRow } from './status-row.js';
import type { StatusRow } from './status-row.js';

type IdleRow = StatusRow & { idleSince: string };

function isIdle(row: StatusRow): row is IdleRow {
  return row.idleSince !== undefined;
}

// ISO times sort as text, so the repo idle the longest comes first.
async function idleIds(ctx: Ctx, services: ManagedService[]): Promise<string[]> {
  // Without a sidecar there is no repo id to pass to `off`.
  const known = services.filter((service) => service.sidecar);
  const rows = await Promise.all(
    known.map((service) => statusRow(ctx, service.label, serviceId(service))),
  );
  const idle = rows.filter(isIdle).sort((a, b) => a.idleSince.localeCompare(b.idleSince));
  return idle.map((row) => row.id);
}

function idleHint(ids: string[]): string {
  if (ids.length === 0) return 'None is idle.';
  const list = `Idle (no open session), longest first: ${ids.join(', ')}.`;
  return `${list} Suggestion: "duet-reach off ${ids[0]}".`;
}

export async function checkCap(ctx: Ctx): Promise<Check> {
  const { cap } = ctx.cfg;
  const services = await managedServices(ctx);
  const statuses = await Promise.all(services.map(({ label }) => ctx.backend.status(label)));
  const loaded = services.filter((_, i) => statuses[i]?.loaded);
  if (loaded.length < cap) {
    return { name: 'cap', ok: true, message: `${loaded.length} of ${cap} servers loaded.` };
  }
  const reached = `Cap of ${cap} servers reached: ${loaded.map(serviceId).join(', ')}.`;
  return { name: 'cap', ok: false, message: `${reached} ${idleHint(await idleIds(ctx, loaded))}` };
}
