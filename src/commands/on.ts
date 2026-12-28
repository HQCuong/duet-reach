import type { ServiceSpec } from '../backend/types.js';
import { assertInsideRoots } from '../discover.js';
import { LaunchctlError } from '../errors.js';
import { rotateLog, tailLines, waitForConnected } from '../logfile.js';
import type { LogInfo } from '../logparse.js';
import { ensurePrivateDir } from '../private-fs.js';
import { checkClaude, checkPlatform, checkTrust } from '../preflight.js';
import { buildSpec } from '../service-spec.js';
import { readSidecar, writeSidecar } from '../sidecar.js';
import { logsDir } from '../state-layout.js';
import { checkCap } from './cap.js';
import { refused, warningsOf } from './checks.js';
import { failed, messageOf } from './context.js';
import type { Ctx, Result } from './context.js';
import { findRepo } from './find-repo.js';
import { findTarget } from './find-target.js';
import type { Target } from './find-target.js';
import { whileInterruptible } from './interrupt.js';
import { withSchedule } from './reconnect.js';
import { checkReplace, withReplaced } from './replace.js';
import { formatStatusRow, statusRow } from './status-row.js';
import { stopQuietly } from './stop-service.js';
import { waitUntilUnloaded } from './wait-unloaded.js';

export interface OnArgs {
  id: string;
  replace?: string;
}

interface Launch {
  id: string;
  spec: ServiceSpec;
  warnings: string[];
}

const TAIL_LINES = 20;

async function alreadyLoaded(ctx: Ctx, label: string, id: string): Promise<Result> {
  const row = await statusRow(ctx, label, id);
  const data = { ...row, label, warnings: [], alreadyRunning: true };
  return { ok: true, data, text: `Already loaded: ${formatStatusRow(row)}` };
}

function withCleanupError(result: Result, cleanupError: string | undefined): Result {
  if (cleanupError === undefined) return result;
  return {
    ok: false,
    data: { ...(result.data as object), cleanupError },
    text: `${result.text}\nCleanup also failed: ${cleanupError}`,
  };
}

async function timedOut(ctx: Ctx, { id, spec }: Launch): Promise<Result> {
  const cleanupError = await stopQuietly(ctx, spec.label);
  const tail = await tailLines(spec.logPath, TAIL_LINES);
  const outcome = cleanupError === undefined ? 'stopped it' : 'could not stop it';
  const error = `${id} did not connect within ${ctx.cfg.waitSeconds} s; ${outcome}.`;
  const text = [error, `Last log lines (${spec.logPath}):`, ...tail].join('\n');
  return withCleanupError(failed(error, { tail, logPath: spec.logPath }, text), cleanupError);
}

function connected({ id, spec, warnings }: Launch, info: LogInfo, pid?: number): Result {
  const data = {
    id,
    label: spec.label,
    state: 'on',
    pid,
    environmentId: info.environmentId,
    sessionUrl: info.sessionUrl,
    logPath: spec.logPath,
    warnings,
    alreadyRunning: false,
  };
  const text = [
    `${id} is on: ${info.sessionUrl ?? '(idle)'}`,
    ...warnings.map((w) => `Warning: ${w}`),
  ];
  return { ok: true, data, text: text.join('\n') };
}

async function launch(ctx: Ctx, run: Launch): Promise<Result> {
  const { id, spec } = run;
  await ensurePrivateDir(logsDir(ctx.stateDir));
  await rotateLog(spec.logPath);
  await writeSidecar(ctx.stateDir, spec.label, { id, path: spec.cwd });
  try {
    const info = await whileInterruptible(
      async () => {
        await ctx.backend.start(spec);
        return waitForConnected(spec.logPath, 0, ctx.cfg.waitSeconds * 1000);
      },
      () => stopQuietly(ctx, spec.label),
    );
    if (!info) return await timedOut(ctx, run);
    return connected(run, info, (await ctx.backend.status(spec.label)).pid);
  } catch (error) {
    if (!(error instanceof LaunchctlError)) {
      await stopQuietly(ctx, spec.label);
      throw error;
    }
    const text = `Could not start ${id}: ${error.stderr.trim()}`;
    return withCleanupError(
      failed(error.message, { stderr: error.stderr }, text),
      await stopQuietly(ctx, spec.label),
    );
  }
}

async function loadedTarget(ctx: Ctx, query: string): Promise<Target | undefined> {
  const target = await findTarget(ctx, query);
  return (await ctx.backend.status(target.label)).loaded ? target : undefined;
}

async function swap(ctx: Ctx, old: Target, run: Launch): Promise<Result> {
  const error = await stopQuietly(ctx, old.label);
  if (error !== undefined) {
    return failed(`Could not stop ${old.id}, so ${run.id} was not started: ${error}`);
  }
  // Even an unexpected error must say that the old repo is already off.
  const result = await launch(ctx, run).catch((e: unknown) =>
    failed(`Could not start ${run.id}: ${messageOf(e)}`),
  );
  return withReplaced(result, old.id);
}

async function turnOn(ctx: Ctx, args: OnArgs): Promise<Result> {
  const repo = await findRepo(ctx, args.id);
  await assertInsideRoots(repo.path, ctx.cfg.roots);
  const platform = checkPlatform(ctx.platform);
  if (!platform.ok) return refused([platform]);
  const spec = buildSpec(ctx.cfg, repo, ctx.stateDir);
  // Before the cap check, so a running repo at the cap still reports itself.
  if ((await ctx.backend.status(spec.label)).loaded) {
    // Loaded without a sidecar is a job being torn down, not a running server.
    if (await readSidecar(ctx.stateDir, spec.label)) return alreadyLoaded(ctx, spec.label, repo.id);
    await waitUntilUnloaded(ctx, spec.label);
  }
  const old = args.replace === undefined ? undefined : await loadedTarget(ctx, args.replace);
  const checks = await Promise.all([
    checkClaude(ctx.cfg.claudePath, ctx.cfg.env?.PATH),
    checkTrust(repo, ctx.claudeJsonPath),
    checkCap(ctx, repo.id, old?.label),
    ...(old ? [checkReplace(ctx, old)] : []),
  ]);
  const failedChecks = checks.filter((check) => !check.ok);
  if (failedChecks.length > 0) return refused(failedChecks);
  const run = { id: repo.id, spec, warnings: warningsOf(checks) };
  return old ? swap(ctx, old, run) : launch(ctx, run);
}

export async function runOn(ctx: Ctx, args: OnArgs): Promise<Result> {
  return withSchedule(ctx, await turnOn(ctx, args));
}
