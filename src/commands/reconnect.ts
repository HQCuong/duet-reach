import { DEFAULT_POLL_MS, logSize, readLog, waitForConnected } from '../logfile.js';
import { parseLog } from '../logparse.js';
import { managedServices, serviceId } from '../managed-services.js';
import type { ManagedService } from '../managed-services.js';
import { checkPlatform } from '../preflight.js';
import type { Check } from '../preflight.js';
import { readAttempts, writeAttempts } from '../reconnect/attempts.js';
import { decide } from '../reconnect/decide.js';
import type { Decision } from '../reconnect/decide.js';
import {
  disableSchedule,
  enableSchedule,
  missingProgram,
  resumeSchedule,
  scheduleState,
} from '../reconnect/schedule.js';
import { logPath } from '../state-layout.js';
import { refused } from './checks.js';
import { failed, messageOf } from './context.js';
import type { Ctx, Result } from './context.js';

export interface ReconnectArgs {
  enable: boolean;
  disable: boolean;
  quiet: boolean;
}

type Outcome = 'back' | 'other-session' | 'not-yet' | 'waiting' | 'gave-up' | 'failed';

interface Row {
  id: string;
  outcome: Outcome;
  detail: string;
  sessionUrl?: string;
}

async function look(ctx: Ctx, label: string): Promise<{ decision: Decision; lostId?: string }> {
  const { loaded, pid } = await ctx.backend.status(label);
  const attempts = await readAttempts(ctx.stateDir, label);
  // Read last, so that both say how things are now, not before the log was read.
  const readInfo = async () => parseLog(await readLog(logPath(ctx.stateDir, label)), ctx.now());
  const first = await readInfo();
  const hasChild = first.lost && pid !== undefined ? await ctx.backend.hasChild(pid) : undefined;
  const info = first.lost ? await readInfo() : first;
  const decision = decide({ loaded, info, hasChild, attempts, now: ctx.now() });
  return { decision, lostId: info.lost?.id };
}

async function restart(ctx: Ctx, label: string, id: string, lostId?: string): Promise<Row> {
  const log = logPath(ctx.stateDir, label);
  const from = await logSize(log);
  await ctx.backend.restart(label);
  // The old server may still log a line or two: only a session of the new one counts.
  const info = await waitForConnected(
    log,
    from,
    ctx.cfg.waitSeconds * 1000,
    DEFAULT_POLL_MS,
    ({ sessionUrl }) => sessionUrl !== undefined,
  );
  const { sessionUrl } = info ?? {};
  if (!sessionUrl) {
    return { id, outcome: 'not-yet', detail: 'restarted; it is still on and keeps trying' };
  }
  const same = lostId !== undefined && sessionUrl.endsWith(`_${lostId}`);
  return same
    ? { id, outcome: 'back', detail: 'the same session is back', sessionUrl }
    : { id, outcome: 'other-session', detail: 'restarted with another session', sessionUrl };
}

async function checkOne(ctx: Ctx, service: ManagedService): Promise<Row | undefined> {
  const { label } = service;
  const id = serviceId(service);
  try {
    const { action, reason } = (await look(ctx, label)).decision;
    if (action === 'none') return undefined;
    if (action === 'wait') return { id, outcome: 'waiting', detail: reason };
    if (action === 'give-up') return { id, outcome: 'gave-up', detail: reason };
    // Looked at again at the last moment: a session may have come back since.
    const { decision, lostId } = await look(ctx, label);
    if (decision.action !== 'restart') return { id, outcome: 'waiting', detail: decision.reason };
    // Saved first, so a restart that goes wrong still counts as a try.
    await writeAttempts(ctx.stateDir, label, [...decision.attempts, ctx.now()]);
    return await restart(ctx, label, id, lostId);
  } catch (error) {
    return { id, outcome: 'failed', detail: messageOf(error) };
  }
}

function report(ctx: Ctx, rows: Row[], quiet: boolean): Result {
  const lines = rows.map(({ id, detail, sessionUrl }) =>
    [`${id}: ${detail}`, sessionUrl].filter(Boolean).join('  '),
  );
  const bad = rows.filter(({ outcome }) => outcome === 'failed');
  // In the background only what was done is worth a line in the log.
  const shown = quiet
    ? lines.filter((_, i) => !['waiting', 'gave-up'].includes(rows[i]?.outcome ?? ''))
    : lines;
  const stamp = quiet ? `[${ctx.now().toISOString()}] ` : '';
  const none = quiet ? [] : ['No session is lost.'];
  const text = (shown.length > 0 || quiet ? shown : none).map((line) => stamp + line).join('\n');
  if (bad.length === 0) return { ok: true, data: { sessions: rows }, text };
  return failed(
    bad.map(({ id, detail }) => `${id}: ${detail}`).join('\n'),
    { sessions: rows },
    text,
  );
}

async function setSchedule(ctx: Ctx, on: boolean): Promise<Result> {
  await (on ? enableSchedule(ctx) : disableSchedule(ctx));
  const text = on
    ? 'Automatic reconnect is on: every 5 minutes while the Mac is awake, a repo whose session is gone is restarted. Turn it off with "duet-reach reconnect --disable".'
    : 'Automatic reconnect is off.';
  return { ok: true, data: { automatic: on }, text };
}

export async function runReconnect(ctx: Ctx, args: ReconnectArgs): Promise<Result> {
  const platform = checkPlatform(ctx.platform);
  if (!platform.ok) return refused([platform]);
  if (args.enable || args.disable) return setSchedule(ctx, args.enable);
  const rows: Row[] = [];
  // One after the other: a restart needs the network, which may only just be back.
  for (const service of await managedServices(ctx)) {
    const row = await checkOne(ctx, service);
    if (row) rows.push(row);
  }
  return report(ctx, rows, args.quiet);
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
  const say = (message: string, warn = false): Check => ({
    name: 'reconnect',
    ok: true,
    ...(warn ? { warn } : {}),
    message,
  });
  const state = await scheduleState(ctx);
  if (state === 'off') {
    return say('Automatic reconnect is off. "duet-reach reconnect --enable" turns it on.');
  }
  const missing = await missingProgram(ctx);
  if (state === 'on' && !missing) return say('Automatic reconnect is on.');
  const why = missing ? `${missing} is gone` : 'it is not running, as after a reboot';
  return say(
    `Automatic reconnect is set up but ${why}. Run "duet-reach reconnect --enable".`,
    true,
  );
}
