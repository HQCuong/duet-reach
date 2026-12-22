import { labelFor } from '../backend/label.js';
import { scanRoots } from '../discover.js';
import { ConfigInvalidError, ConfigMissingError } from '../errors.js';
import {
  TRUST_UNKNOWN_MESSAGE,
  checkClaude,
  checkPlatform,
  trustCheck,
  readTrust,
} from '../preflight.js';
import type { Check, TrustLookup } from '../preflight.js';
import { managedServices } from '../managed-services.js';
import { exactMatch } from '../repo-id.js';
import { shellArg } from '../shell-arg.js';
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

async function entryCheck(ctx: Ctx, entry: string): Promise<Check> {
  const { repos } = await scanRoots(ctx.cfg.roots, ctx.cfg.depth);
  const repo = exactMatch(entry, repos);
  if (!repo) {
    const message = `No repo has the id "${entry}". Set "entry" in the config to an id from "duet-reach list".`;
    return { name: 'entry', ok: false, message };
  }
  if ((await ctx.backend.status(labelFor(repo.id, repo.path))).loaded) {
    return { name: 'entry', ok: true, message: `${entry} is on.` };
  }
  const message = `${entry} is off. Run "duet-reach on ${shellArg(entry)}".`;
  return { name: 'entry', ok: true, warn: true, message };
}

type Trust = (repoPath: string) => TrustLookup;

async function loadedTrustChecks(ctx: Ctx, trust: Trust): Promise<Check[]> {
  const checks: Check[] = [];
  for (const { label, sidecar } of await managedServices(ctx)) {
    if (!sidecar || !(await ctx.backend.status(label)).loaded) continue;
    const check = trustCheck(trust(sidecar.path), sidecar.path);
    checks.push({ ...check, message: `${sidecar.id}: ${check.message}` });
  }
  return checks;
}

const LISTED_IDS = 3;

async function allReposTrustCheck(ctx: Ctx, trust: Trust): Promise<Check> {
  const { repos } = await scanRoots(ctx.cfg.roots, ctx.cfg.depth);
  if (trust(repos[0]?.path ?? '') === 'unknown') {
    return { name: 'trust-all', ok: false, message: TRUST_UNKNOWN_MESSAGE };
  }
  if (repos.length === 0) {
    return { name: 'trust-all', ok: true, message: 'No repos found to check.' };
  }
  const missing = repos.filter((repo) => trust(repo.path) === 'untrusted').map((repo) => repo.id);
  if (missing.length === 0) {
    return { name: 'trust-all', ok: true, message: `All ${repos.length} repos are trusted.` };
  }
  const shown = missing.slice(0, LISTED_IDS).join(', ');
  const more = missing.length > LISTED_IDS ? ` and ${missing.length - LISTED_IDS} more` : '';
  return {
    name: 'trust-all',
    ok: true,
    warn: true,
    message: `${missing.length} of ${repos.length} repos still need the trust prompt: ${shown}${more}. Run \`claude\` once in each; \`duet-reach list --untrusted\` shows them all.`,
  };
}

function report(checks: Check[]): Result {
  const text = checks.map(formatCheck).join('\n');
  const failures = checks.filter((check) => !check.ok).map((check) => check.message);
  if (failures.length > 0) return failed(failures.join('\n'), { checks }, text);
  return { ok: true, data: { checks }, text };
}

export async function runDoctor(ctx: Ctx, _args: DoctorArgs): Promise<Result> {
  const trust = await readTrust(ctx.claudeJsonPath);
  return report([
    { name: 'config', ok: true, message: 'Config loaded.' },
    await rootsCheck(ctx),
    await checkClaude(ctx.cfg.claudePath, ctx.cfg.env?.PATH),
    checkPlatform(ctx.platform),
    ...(ctx.cfg.entry === undefined ? [] : [await entryCheck(ctx, ctx.cfg.entry)]),
    ...(await loadedTrustChecks(ctx, trust)),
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
