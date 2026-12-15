import { scanRoots } from '../discover.js';
import { ConfigInvalidError, ConfigMissingError } from '../errors.js';
import { checkClaude, checkPlatform, checkTrust } from '../preflight.js';
import type { Check } from '../preflight.js';
import { readSidecar } from '../sidecar.js';
import { formatCheck } from './checks.js';
import { failed } from './context.js';
import type { Ctx, Result } from './context.js';

export type DoctorArgs = Record<string, never>;

async function rootsCheck(ctx: Ctx): Promise<Check> {
  const { missingRoots } = await scanRoots(ctx.cfg.roots, ctx.cfg.depth);
  if (missingRoots.length === 0) {
    return { name: 'roots', ok: true, message: `${ctx.cfg.roots.length} roots found.` };
  }
  return { name: 'roots', ok: false, message: `Missing roots: ${missingRoots.join(', ')}.` };
}

async function loadedTrustChecks(ctx: Ctx): Promise<Check[]> {
  const checks: Check[] = [];
  for (const label of await ctx.backend.listManaged()) {
    const sidecar = await readSidecar(ctx.stateDir, label);
    if (!sidecar || !(await ctx.backend.status(label)).loaded) continue;
    const check = await checkTrust(sidecar.path, ctx.claudeJsonPath);
    checks.push({ ...check, message: `${sidecar.id}: ${check.message}` });
  }
  return checks;
}

function report(checks: Check[]): Result {
  const text = checks.map(formatCheck).join('\n');
  const failures = checks.filter((check) => !check.ok).map((check) => check.message);
  if (failures.length > 0) return failed(failures.join('\n'), { checks }, text);
  return { ok: true, data: { checks }, text };
}

export async function runDoctor(ctx: Ctx, _args: DoctorArgs): Promise<Result> {
  return report([
    { name: 'config', ok: true, message: 'Config loaded.' },
    await rootsCheck(ctx),
    await checkClaude(ctx.cfg.claudePath),
    checkPlatform(ctx.platform),
    ...(await loadedTrustChecks(ctx)),
  ]);
}

// Builds the context itself, so a broken config becomes a failed check instead of a bare error.
export async function runDoctorFrom(buildCtx: () => Promise<Ctx>): Promise<Result> {
  let ctx: Ctx;
  try {
    ctx = await buildCtx();
  } catch (error) {
    if (!(error instanceof ConfigInvalidError || error instanceof ConfigMissingError)) throw error;
    return report([{ name: 'config', ok: false, message: error.message }]);
  }
  return runDoctor(ctx, {});
}
