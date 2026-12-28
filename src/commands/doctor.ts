import { scanRoots } from '../discover.js';
import { ConfigInvalidError, ConfigMissingError } from '../errors.js';
import { TRUST_UNKNOWN_MESSAGE, checkClaude, checkPlatform, trustCheck } from '../preflight.js';
import type { Check } from '../preflight.js';
import { managedServices } from '../managed-services.js';
import { repoTrust } from '../trust/repo-trust.js';
import { trustKey } from '../trust/root.js';
import type { RepoTrust } from '../trust/repo-trust.js';
import { formatCheck } from './checks.js';
import { failed } from './context.js';
import type { Ctx, Result } from './context.js';
import { entryChecks } from './entry.js';
import { askRuleCheck } from './protect.js';
import { reconnectCheck } from './reconnect.js';

export type DoctorArgs = Record<string, never>;

async function rootsCheck(ctx: Ctx): Promise<Check> {
  const { missingRoots } = await scanRoots(ctx.cfg.roots, ctx.cfg.depth);
  if (missingRoots.length === 0) {
    return { name: 'roots', ok: true, message: `${ctx.cfg.roots.length} roots found.` };
  }
  return { name: 'roots', ok: false, message: `Missing roots: ${missingRoots.join(', ')}.` };
}

type Trust = (repoPath: string) => Promise<RepoTrust>;

async function loadedTrustChecks(ctx: Ctx, trust: Trust): Promise<Check[]> {
  const checks: Check[] = [];
  for (const { label, sidecar } of await managedServices(ctx)) {
    if (!sidecar || !(await ctx.backend.status(label)).loaded) continue;
    const { verdict, root } = await trust(sidecar.path);
    checks.push(trustCheck(verdict, sidecar, root));
  }
  return checks;
}

const LISTED_IDS = 3;

async function allReposTrustCheck(ctx: Ctx, trust: Trust): Promise<Check> {
  const { repos } = await scanRoots(ctx.cfg.roots, ctx.cfg.depth);
  if ((await trust(repos[0]?.path ?? '')).verdict === 'unknown') {
    return { name: 'trust-all', ok: false, message: TRUST_UNKNOWN_MESSAGE };
  }
  if (repos.length === 0) {
    return { name: 'trust-all', ok: true, message: 'No repos found to check.' };
  }
  const trusts = await Promise.all(repos.map(({ path }) => trust(path)));
  // A worktree is left out: it is its main checkout that needs trust.
  const missing = repos
    .filter(
      (repo, i) => trusts[i]?.verdict === 'untrusted' && trusts[i].root === trustKey(repo.path),
    )
    .map((repo) => repo.id);
  if (missing.length === 0) {
    return { name: 'trust-all', ok: true, message: `All ${repos.length} repos are trusted.` };
  }
  const shown = missing.slice(0, LISTED_IDS).join(', ');
  const more = missing.length > LISTED_IDS ? ` and ${missing.length - LISTED_IDS} more` : '';
  return {
    name: 'trust-all',
    ok: true,
    warn: true,
    message: `${missing.length} of ${repos.length} repos still need the trust prompt: ${shown}${more}. Run \`duet-reach trust <id>\` for the ones you use; \`duet-reach list --untrusted\` shows them all.`,
  };
}

// A warning only: everything but trusting a repo works without the rule.
async function askRuleWarning(ctx: Ctx): Promise<Check> {
  const check = await askRuleCheck(ctx);
  return check.ok ? check : { ...check, ok: true, warn: true };
}

function report(checks: Check[]): Result {
  const text = checks.map(formatCheck).join('\n');
  const failures = checks.filter((check) => !check.ok).map((check) => check.message);
  if (failures.length > 0) return failed(failures.join('\n'), { checks }, text);
  return { ok: true, data: { checks }, text };
}

export async function runDoctor(ctx: Ctx, _args: DoctorArgs): Promise<Result> {
  const trust = await repoTrust(ctx.claudeJsonPath);
  return report([
    { name: 'config', ok: true, message: 'Config loaded.' },
    await rootsCheck(ctx),
    await checkClaude(ctx.cfg.claudePath, ctx.cfg.env?.PATH),
    checkPlatform(ctx.platform),
    ...(await entryChecks(ctx)),
    ...(await loadedTrustChecks(ctx, trust)),
    await askRuleWarning(ctx),
    await reconnectCheck(ctx),
    await allReposTrustCheck(ctx, trust),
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
