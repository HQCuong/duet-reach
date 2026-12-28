import { stat } from 'node:fs/promises';
import { LABEL_PREFIX } from '../backend/label.js';
import type { ServiceSpec } from '../backend/types.js';
import type { Ctx } from '../commands/context.js';
import { waitUntilUnloaded } from '../commands/wait-unloaded.js';
import { ensurePrivateDir } from '../private-fs.js';
import { logsDir, reconnectLogPath } from '../state-layout.js';

// Repo labels always end in ".<hash>", so this one can never be taken for a repo.
const LABEL = `${LABEL_PREFIX}reconnect`;
const EVERY_SECONDS = 300;

export type ScheduleState = 'off' | 'on' | 'not-running';

function spec(ctx: Ctx): ServiceSpec {
  return {
    label: LABEL,
    cwd: ctx.stateDir,
    argv: [...ctx.self.argv, 'reconnect', '--quiet'],
    env: ctx.self.env,
    logPath: reconnectLogPath(ctx.stateDir),
    everySeconds: EVERY_SECONDS,
  };
}

const isEnabled = async (ctx: Ctx) => (await ctx.jobs.listManaged()).includes(LABEL);

export async function scheduleState(ctx: Ctx): Promise<ScheduleState> {
  if (!(await isEnabled(ctx))) return 'off';
  return (await ctx.jobs.status(LABEL)).loaded ? 'on' : 'not-running';
}

export async function enableSchedule(ctx: Ctx): Promise<void> {
  await ensurePrivateDir(logsDir(ctx.stateDir));
  if ((await ctx.jobs.status(LABEL)).loaded) {
    await disableSchedule(ctx);
    await waitUntilUnloaded(ctx, LABEL, ctx.jobs);
  }
  await ctx.jobs.start(spec(ctx));
}

export async function disableSchedule(ctx: Ctx): Promise<void> {
  await ctx.jobs.stop(LABEL);
}

// Like the repos, the job is not loaded after a reboot: the first `on` brings it back.
export async function resumeSchedule(ctx: Ctx): Promise<void> {
  if ((await scheduleState(ctx)) === 'not-running') await ctx.jobs.start(spec(ctx));
}

export async function missingProgram(ctx: Ctx): Promise<string | undefined> {
  for (const file of ctx.self.argv) {
    const found = await stat(file).catch(() => undefined);
    if (!found) return file;
  }
  return undefined;
}
