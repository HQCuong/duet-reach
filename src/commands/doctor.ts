import { scanRoots } from '../discover.js';
import { ConfigInvalidError, ConfigMissingError } from '../errors.js';
import {
  TRUST_UNKNOWN_MESSAGE,
  checkClaude,
  checkPlatform,
  checkTrust,
  readTrust,
} from '../preflight.js';
import type { Check } from '../preflight.js';
import { managedServices } from '../managed-services.js';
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
  for (const { label, sidecar } of await managedServices(ctx)) {
    if (!sidecar || !(await ctx.backend.status(label)).loaded) continue;
    const check = await checkTrust(sidecar.path, ctx.claudeJsonPath);
    checks.push({ ...check, message: `${sidecar.id}: ${check.message}` });
  }
  return checks;
}

const LISTED_IDS = 10;

async function allReposTrustCheck(ctx: Ctx): Promise<Check> {
  const { repos } = await scanRoots(ctx.cfg.roots, ctx.cfg.depth);
  const trust = await readTrust(ctx.claudeJsonPath);
  if (repos.some((repo) => trust(repo.path) === 'unknown')) {
    return { name: 'trust', ok: true, warn: true, message: TRUST_UNKNOWN_MESSAGE };
  }
  const missing = repos.filter((repo) => trust(repo.path) === 'untrusted').map((repo) => repo.id);
  if (missing.length === 0) {
    return { name: 'trust', ok: true, message: `All ${repos.length} repos are trusted.` };
  }
  const shown = missing.slice(0, LISTED_IDS).join(', ');
  const more = missing.length > LISTED_IDS ? ` and ${missing.length - LISTED_IDS} more` : '';
  return {
    name: 'trust',
    ok: true,
    warn: true,
    message: `${missing.length} of ${repos.length} repos still need the trust prompt: ${shown}${more} (run \`claude\` once in each)`,
  };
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
    await allReposTrustCheck(ctx),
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
