import type { Runner } from '../runner.js';

const SYSCTL = '/usr/sbin/sysctl';
// Counters of the kernel that stand still while the Mac sleeps, so a changed clock cannot fool them.
// "Now" is asked for first: if the Mac sleeps in between, the wake comes out later than "now".
const NAMES = ['kern.monotonicclock_usecs', 'kern.wake_abs_time', 'hw.tbfrequency'];

// How long the Mac has been awake without a break; a short wake in the night counts as a wake.
// undefined when it cannot be told.
export async function awakeMs(runner: Runner): Promise<number | undefined> {
  const result = await runner.run(SYSCTL, ['-n', ...NAMES]).catch(() => undefined);
  const match = /^\d+ (\d+)\n(\d+)\n(\d+)\n?$/.exec(result?.stdout ?? '');
  if (result?.code !== 0 || !match) return undefined;
  const [now, wake, perSecond] = match.slice(1).map(Number) as [number, number, number];
  if (perSecond === 0 || now < wake) return undefined;
  return ((now - wake) / perSecond) * 1000;
}
