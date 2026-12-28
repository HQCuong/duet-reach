import { rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { LABEL_PREFIX } from '../backend/label.js';
import type { ServiceSpec } from '../backend/types.js';
import type { Ctx } from '../commands/context.js';
import { waitUntilUnloaded } from '../commands/wait-unloaded.js';
import { ensurePrivateDir, writePrivateFile } from '../private-fs.js';
import { readSmallFile } from '../small-file.js';
import { logsDir, reconnectDir, reconnectLogPath } from '../state-layout.js';

// Repo labels always end in ".<hash>", so this one can never be taken for a repo.
const LABEL = `${LABEL_PREFIX}reconnect`;
const EVERY_SECONDS = 300;

// 'broken': the program it was set up with is gone, for example after a change of Node version.
export type ScheduleState = 'off' | 'on' | 'not-running' | 'broken';

const programFile = (ctx: Ctx) => join(reconnectDir(ctx.stateDir), 'program.json');

function spec(ctx: Ctx, program: string[]): ServiceSpec {
  return {
    label: LABEL,
    cwd: ctx.stateDir,
    argv: [...program, 'reconnect', '--quiet'],
    env: ctx.self.env,
    logPath: reconnectLogPath(ctx.stateDir),
    everySeconds: EVERY_SECONDS,
  };
}

// The program the job was set up with, if all of it is still there.
async function savedProgram(ctx: Ctx): Promise<string[] | undefined> {
  try {
    const text = (await readSmallFile(programFile(ctx), 64 * 1024)) ?? '';
    const files: unknown = JSON.parse(text);
    if (!Array.isArray(files) || files.length === 0) return undefined;
    const program = files.map(String);
    await Promise.all(program.map((file) => stat(file)));
    return program;
  } catch {
    return undefined;
  }
}

export async function scheduleState(ctx: Ctx): Promise<ScheduleState> {
  if (!(await ctx.jobs.listManaged()).includes(LABEL)) return 'off';
  if (!(await savedProgram(ctx))) return 'broken';
  return (await ctx.jobs.status(LABEL)).loaded ? 'on' : 'not-running';
}

export async function enableSchedule(ctx: Ctx): Promise<void> {
  await ensurePrivateDir(logsDir(ctx.stateDir));
  await ensurePrivateDir(reconnectDir(ctx.stateDir));
  if ((await ctx.jobs.status(LABEL)).loaded) {
    await ctx.jobs.stop(LABEL);
    await waitUntilUnloaded(ctx, LABEL, ctx.jobs);
  }
  await writePrivateFile(programFile(ctx), JSON.stringify(ctx.self.argv));
  await ctx.jobs.start(spec(ctx, ctx.self.argv));
}

export async function disableSchedule(ctx: Ctx): Promise<void> {
  await ctx.jobs.stop(LABEL);
  await rm(programFile(ctx), { force: true });
}

// Like the repos, the job is not loaded after a reboot: the first `on` brings it back. It keeps the
// program it was set up with, unless that is gone.
export async function resumeSchedule(ctx: Ctx): Promise<void> {
  const state = await scheduleState(ctx);
  const program = await savedProgram(ctx);
  if (state === 'not-running' && program) await ctx.jobs.start(spec(ctx, program));
  else if (state === 'not-running' || state === 'broken') await enableSchedule(ctx);
}
