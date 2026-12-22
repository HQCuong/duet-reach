import { managedServices, serviceId } from '../managed-services.js';
import type { ManagedService } from '../managed-services.js';
import type { Check } from '../preflight.js';
import { shellArg } from '../shell-arg.js';
import type { Ctx } from './context.js';
import { MIN_IDLE_MINUTES, idleIds } from './idle.js';
import { statusRow } from './status-row.js';

async function suggestion(ctx: Ctx, services: ManagedService[], id: string): Promise<string> {
  // Without a sidecar there is no repo id to pass to `--replace`.
  const known = services.filter((service) => service.sidecar);
  const rows = await Promise.all(
    known.map((service) => statusRow(ctx, service.label, serviceId(service))),
  );
  const idle = idleIds(rows, ctx.now());
  if (idle[0] === undefined) {
    return `None has been idle for ${MIN_IDLE_MINUTES} minutes. Run "duet-reach status" to choose one to turn off.`;
  }
  const command = `duet-reach on ${shellArg(id)} --replace ${shellArg(idle[0])}`;
  return `Idle (no open session), longest first: ${idle.join(', ')}. Suggestion: "${command}".`;
}

// `leaving` is the label of a server about to be stopped to make room.
export async function checkCap(ctx: Ctx, id: string, leaving?: string): Promise<Check> {
  const { cap, entry } = ctx.cfg;
  if (id === entry) return { name: 'cap', ok: true, message: 'The entry-point session is exempt.' };
  const services = (await managedServices(ctx)).filter(
    (service) => serviceId(service) !== entry && service.label !== leaving,
  );
  const statuses = await Promise.all(services.map(({ label }) => ctx.backend.status(label)));
  const loaded = services.filter((_, i) => statuses[i]?.loaded);
  if (loaded.length < cap) {
    return { name: 'cap', ok: true, message: `${loaded.length} of ${cap} servers loaded.` };
  }
  const reached = `Cap of ${cap} servers reached: ${loaded.map(serviceId).join(', ')}.`;
  return { name: 'cap', ok: false, message: `${reached} ${await suggestion(ctx, loaded, id)}` };
}
