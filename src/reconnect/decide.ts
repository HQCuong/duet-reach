import type { LogInfo } from '../logparse.js';

const MINUTE = 60 * 1000;
// A session that drops usually comes back within seconds; this leaves it ample time.
const GONE_AFTER = 5 * MINUTE;
const BETWEEN_TRIES = 5 * MINUTE;
const LASTED = 30 * MINUTE;
const FORGET_AFTER = 6 * 60 * MINUTE;
export const MAX_TRIES = 3;

export interface Facts {
  loaded: boolean;
  info: LogInfo;
  // undefined when it could not be told, which counts as "maybe".
  hasChild: boolean | undefined;
  attempts: Date[];
  now: Date;
  // Asked for by a person, who need not wait for the rest after too many tries.
  byHand: boolean;
}

export interface Decision {
  action: 'none' | 'wait' | 'restart' | 'give-up';
  reason: string;
  // The tries that still count, for the next one to be added to.
  attempts: Date[];
}

// Tries stop counting once a session lasted after them, or after a long pause.
export function countingAttempts(attempts: Date[], lostAt: Date, now: Date): Date[] {
  const last = attempts.at(-1);
  if (!last) return [];
  const lasted = lostAt.getTime() - last.getTime() >= LASTED;
  const old = now.getTime() - last.getTime() >= FORGET_AFTER;
  return lasted || old ? [] : attempts;
}

// Anything short of certain leaves the server alone: a restart would cut off a working session.
export function decide({ loaded, info, hasChild, attempts, now, byHand }: Facts): Decision {
  const { lost } = info;
  if (!loaded || !info.connected || info.sessionUrl || !lost) {
    return { action: 'none', reason: 'no lost session', attempts };
  }
  const counted = countingAttempts(attempts, lost.at, now);
  const counting = byHand && counted.length >= MAX_TRIES ? [] : counted;
  const wait = (reason: string): Decision => ({ action: 'wait', reason, attempts: counting });
  // Written so that an unreadable time or a clock that went back also waits.
  if (!(now.getTime() - lost.at.getTime() >= GONE_AFTER)) return wait('it may still come back');
  if (info.offline) return wait('the server is offline');
  if (hasChild !== false) return wait('a session process may still be running');
  if (counting.length >= MAX_TRIES) {
    return {
      action: 'give-up',
      reason: `${MAX_TRIES} restarts did not help`,
      attempts: counting,
    };
  }
  const last = counted.at(-1);
  if (last && now.getTime() - last.getTime() < BETWEEN_TRIES) return wait('it was just restarted');
  return { action: 'restart', reason: 'its session is gone', attempts: counting };
}
