import type { Ctx } from '../commands/context.js';
import { messageOf } from '../commands/context.js';
import { DEFAULT_POLL_MS, logSize, readLog, waitForConnected } from '../logfile.js';
import { parseLog } from '../logparse.js';
import type { LostSession } from '../logparse.js';
import { serviceId } from '../managed-services.js';
import type { ManagedService } from '../managed-services.js';
import { logPath } from '../state-layout.js';
import { decide } from './decide.js';
import type { Decision } from './decide.js';
import { readRecord, stillLost, writeRecord } from './record.js';

// What was seen may no longer hold after this long, for instance when the Mac slept in between.
const MAX_LOOK_AGE_MS = 5000;

export type Outcome = 'back' | 'other-session' | 'not-yet' | 'waiting' | 'gave-up' | 'failed';

export interface Row {
  id: string;
  outcome: Outcome;
  detail: string;
  sessionUrl?: string;
}

// Longer than the short wakes of a sleeping Mac, in which a restart would be cut off again.
const AWAKE_MS = 5 * 60 * 1000;

// A person who runs the command is proof enough that the Mac is awake.
export async function awakeEnough(ctx: Ctx, byHand: boolean): Promise<boolean> {
  return byHand || ((await ctx.awakeMs()) ?? 0) > AWAKE_MS;
}

interface Look {
  at: Date;
  decision: Decision;
  pid?: number;
  lost?: LostSession;
}

// A session connected, so the saved loss is over. The tries still count until one lasts.
async function forgetLoss(ctx: Ctx, label: string): Promise<void> {
  const { attempts } = await readRecord(ctx.stateDir, label);
  await writeRecord(ctx.stateDir, label, { attempts });
}

async function look(ctx: Ctx, label: string, byHand: boolean): Promise<Look> {
  const at = ctx.now();
  const { loaded, pid } = await ctx.backend.status(label);
  const record = await readRecord(ctx.stateDir, label);
  const readInfo = async () =>
    stillLost(parseLog(await readLog(logPath(ctx.stateDir, label)), ctx.now()), record);
  const first = await readInfo();
  const hasChild = first.lost && pid !== undefined ? await ctx.backend.hasChild(pid) : undefined;
  // The log is read last: a session that came back while the processes were listed shows there.
  const info = first.lost ? await readInfo() : first;
  if (record.lost && info.hadSession) await forgetLoss(ctx, label);
  const decision = decide({
    loaded,
    info,
    hasChild,
    attempts: record.attempts,
    now: ctx.now(),
    byHand,
  });
  return { at, decision, pid, lost: info.lost };
}

async function restart(
  ctx: Ctx,
  label: string,
  id: string,
  seen: Look,
  byHand: boolean,
): Promise<Row> {
  const { at, decision, pid, lost } = seen;
  if (pid === undefined || !lost) return { id, outcome: 'waiting', detail: 'it just changed' };
  const log = logPath(ctx.stateDir, label);
  const from = await logSize(log);
  const before = await readRecord(ctx.stateDir, label);
  // Saved first, so a restart that goes wrong still counts as a try.
  await writeRecord(ctx.stateDir, label, { attempts: [...decision.attempts, ctx.now()], lost });
  // Asked last: a sleep during the check, however short, starts the time awake again.
  const awake = await awakeEnough(ctx, byHand);
  if (!awake || Math.abs(ctx.now().getTime() - at.getTime()) > MAX_LOOK_AGE_MS) {
    await writeRecord(ctx.stateDir, label, before);
    return { id, outcome: 'waiting', detail: 'the check was interrupted' };
  }
  await ctx.backend.restart(pid);
  // The old server may still log a line or two: only a session of the new one counts.
  const info = await waitForConnected(
    log,
    from,
    ctx.cfg.waitSeconds * 1000,
    DEFAULT_POLL_MS,
    ({ sessionUrl }) => sessionUrl !== undefined,
  );
  const sessionUrl = info?.sessionUrl;
  if (sessionUrl === undefined) {
    return {
      id,
      outcome: 'not-yet',
      detail: 'asked to restart, no session yet; the repo stays on',
    };
  }
  await forgetLoss(ctx, label);
  return sessionUrl.endsWith(`_${lost.id}`)
    ? { id, outcome: 'back', detail: 'the same session is back', sessionUrl }
    : { id, outcome: 'other-session', detail: 'restarted with another session', sessionUrl };
}

// undefined when the repo has no lost session.
export async function checkService(
  ctx: Ctx,
  service: ManagedService,
  byHand: boolean,
): Promise<Row | undefined> {
  const { label } = service;
  const id = serviceId(service);
  try {
    const { action, reason } = (await look(ctx, label, byHand)).decision;
    if (action === 'none') return undefined;
    if (action === 'wait') return { id, outcome: 'waiting', detail: reason };
    if (action === 'give-up') return { id, outcome: 'gave-up', detail: reason };
    // Looked at again at the last moment: a session may have come back since.
    const seen = await look(ctx, label, byHand);
    if (seen.decision.action !== 'restart') {
      return { id, outcome: 'waiting', detail: seen.decision.reason };
    }
    return await restart(ctx, label, id, seen, byHand);
  } catch (error) {
    return { id, outcome: 'failed', detail: messageOf(error) };
  }
}
