import { managedServices } from '../managed-services.js';
import { checkPlatform } from '../preflight.js';
import type { Check } from '../preflight.js';
import { awakeEnough, checkService } from '../reconnect/check.js';
import type { Row } from '../reconnect/check.js';
import { withReconnectLock } from '../reconnect/lock.js';
import {
  disableSchedule,
  enableSchedule,
  resumeSchedule,
  scheduleState,
} from '../reconnect/schedule.js';
import { refused } from './checks.js';
import { failed, messageOf } from './context.js';
import type { Ctx, Result } from './context.js';
import { findTarget } from './find-target.js';

export interface ReconnectArgs {
  id?: string;
  enable: boolean;
  disable: boolean;
  // The background check: careful about when it runs, and silent unless it did something.
  quiet: boolean;
}

function report(ctx: Ctx, rows: Row[], quiet: boolean): Result {
  // In the background only what was done is worth a line in the log.
  const worthALine = ({ outcome }: Row) => !quiet || !['waiting', 'gave-up'].includes(outcome);
  const stamp = quiet ? `[${ctx.now().toISOString()}] ` : '';
  const lines = rows
    .filter(worthALine)
    .map(({ id, detail, sessionUrl }) => `${stamp}${id}: ${detail}  ${sessionUrl ?? ''}`.trimEnd());
  if (rows.length === 0 && !quiet) lines.push('No session is lost.');
  const text = lines.join('\n');
  const errors = rows.filter(({ outcome }) => outcome === 'failed');
  if (errors.length === 0) return { ok: true, data: { sessions: rows }, text };
  const error = errors.map(({ id, detail }) => `${id}: ${detail}`).join('\n');
  return failed(error, { sessions: rows }, text);
}

async function checkAll(ctx: Ctx, byHand: boolean, query?: string): Promise<Row[]> {
  if (!(await awakeEnough(ctx, byHand))) return [];
  const only = query === undefined ? undefined : (await findTarget(ctx, query)).label;
  const rows: Row[] = [];
  // One after the other: a restart needs the network, which may only just be back.
  for (const service of await managedServices(ctx)) {
    if (only !== undefined && service.label !== only) continue;
    const row = await checkService(ctx, service, byHand);
    if (row) rows.push(row);
  }
  return rows;
}

const CANNOT_TELL =
  'This Mac does not say how long it has been awake, so automatic reconnect would never act.';

async function setSchedule(ctx: Ctx, on: boolean): Promise<Result> {
  if (on && (await ctx.awakeMs()) === undefined) return failed(CANNOT_TELL);
  await (on ? enableSchedule(ctx) : disableSchedule(ctx));
  const text = on
    ? 'Automatic reconnect is on: once the Mac has been awake for 5 minutes, a repo whose session is gone is restarted, checked every 5 minutes. Turn it off with "duet-reach reconnect --disable".'
    : 'Automatic reconnect is off.';
  return { ok: true, data: { automatic: on }, text };
}

export async function runReconnect(ctx: Ctx, args: ReconnectArgs): Promise<Result> {
  const platform = checkPlatform(ctx.platform);
  if (!platform.ok) return refused([platform]);
  if (args.enable || args.disable) return setSchedule(ctx, args.enable);
  const rows = await withReconnectLock(ctx.stateDir, () => checkAll(ctx, !args.quiet, args.id));
  if (rows) return report(ctx, rows, args.quiet);
  const text = args.quiet ? '' : 'Another reconnect is running. Try again in a minute.';
  return { ok: true, data: { sessions: [], busy: true }, text };
}

// Never fails `on` itself: the repo is already on.
export async function withSchedule(ctx: Ctx, result: Result): Promise<Result> {
  if (!result.ok) return result;
  const problem = await resumeSchedule(ctx).then(() => undefined, messageOf);
  if (problem === undefined) return result;
  const warning = `Automatic reconnect could not start: ${problem}`;
  const data = result.data as { warnings: string[] };
  return {
    ...result,
    data: { ...data, warnings: [...data.warnings, warning] },
    text: `${result.text}\nWarning: ${warning}`,
  };
}

export async function reconnectCheck(ctx: Ctx): Promise<Check> {
  const again = 'Run "duet-reach reconnect --enable".';
  const state = await scheduleState(ctx);
  const messages = {
    off: 'Automatic reconnect is off. "duet-reach reconnect --enable" turns it on.',
    on: 'Automatic reconnect is on.',
    'not-running': `Automatic reconnect is set up but not running, as after a reboot. ${again}`,
    broken: `Automatic reconnect cannot run: the program it was set up with is gone. ${again}`,
  };
  if (state === 'on' && (await ctx.awakeMs()) === undefined) {
    return { name: 'reconnect', ok: true, warn: true, message: CANNOT_TELL };
  }
  const warn = state === 'not-running' || state === 'broken';
  return { name: 'reconnect', ok: true, ...(warn ? { warn } : {}), message: messages[state] };
}
