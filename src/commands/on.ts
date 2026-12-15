import { mkdir } from 'node:fs/promises';
import type { ServiceSpec } from '../backend/types.js';
import { assertInsideRoots } from '../discover.js';
import { LaunchctlError } from '../errors.js';
import { rotateLog, tailLines, waitForConnected } from '../logfile.js';
import { checkCap, checkClaude, checkPlatform, checkTrust } from '../preflight.js';
import { buildSpec } from '../service-spec.js';
import { writeSidecar } from '../sidecar.js';
import { logsDir } from '../state-layout.js';
import { refused } from './checks.js';
import type { Ctx, Result } from './context.js';
import { findRepo } from './find-repo.js';
import { formatStatusRow, statusRow } from './status-row.js';
import { stopService } from './stop-service.js';

export interface OnArgs {
  id: string;
}

const TAIL_LINES = 20;

async function alreadyLoaded(ctx: Ctx, label: string, id: string): Promise<Result> {
  const row = await statusRow(ctx, label, id);
  return { ok: true, data: row, text: `Already loaded: ${formatStatusRow(row)}` };
}

async function startService(ctx: Ctx, id: string, spec: ServiceSpec): Promise<Result | undefined> {
  await mkdir(logsDir(ctx.stateDir), { recursive: true });
  await rotateLog(spec.logPath);
  await writeSidecar(ctx.stateDir, spec.label, { id, path: spec.cwd });
  try {
    await ctx.backend.start(spec);
    return undefined;
  } catch (error) {
    await stopService(ctx, spec.label);
    if (!(error instanceof LaunchctlError)) throw error;
    return {
      ok: false,
      data: { error: error.message, stderr: error.stderr },
      text: `Could not start ${id}: ${error.stderr.trim()}`,
    };
  }
}

async function timedOut(ctx: Ctx, id: string, spec: ServiceSpec): Promise<Result> {
  await stopService(ctx, spec.label);
  const tail = await tailLines(spec.logPath, TAIL_LINES);
  const error = `${id} did not connect within ${ctx.cfg.waitSeconds} s; stopped it.`;
  return {
    ok: false,
    data: { error, tail, logPath: spec.logPath },
    text: [error, `Last log lines (${spec.logPath}):`, ...tail].join('\n'),
  };
}

async function startAndWait(ctx: Ctx, id: string, spec: ServiceSpec): Promise<Result> {
  const failure = await startService(ctx, id, spec);
  if (failure) return failure;
  const info = await waitForConnected(spec.logPath, 0, ctx.cfg.waitSeconds * 1000);
  if (!info) return timedOut(ctx, id, spec);
  const { pid } = await ctx.backend.status(spec.label);
  return {
    ok: true,
    data: {
      id,
      label: spec.label,
      pid,
      environmentId: info.environmentId,
      sessionUrl: info.sessionUrl,
      logPath: spec.logPath,
    },
    text: `${id} is on: ${info.sessionUrl}`,
  };
}

export async function runOn(ctx: Ctx, args: OnArgs): Promise<Result> {
  const repo = await findRepo(ctx, args.id);
  await assertInsideRoots(repo.path, ctx.cfg.roots);
  const platform = checkPlatform();
  if (!platform.ok) return refused([platform]);
  const spec = buildSpec(ctx.cfg, repo, ctx.stateDir);
  // Before the cap check, so a running repo at the cap still reports itself.
  if ((await ctx.backend.status(spec.label)).loaded) return alreadyLoaded(ctx, spec.label, repo.id);
  const checks = await Promise.all([
    checkClaude(ctx.cfg.claudePath),
    checkTrust(repo.path, ctx.claudeJsonPath),
    checkCap(ctx.backend, ctx.cfg.cap),
  ]);
  const failed = checks.filter((check) => !check.ok);
  if (failed.length > 0) return refused(failed);
  return startAndWait(ctx, repo.id, spec);
}
