import { lstat } from 'node:fs/promises';
import { dirname, join, sep } from 'node:path';
import { assertInsideRoots } from '../discover.js';
import type { Repo } from '../discover.js';
import { UntrustableError, UsageError } from '../errors.js';
import { preview } from '../trust/preview.js';
import { trustReport } from '../trust/report.js';
import { repoTrust } from '../trust/repo-trust.js';
import { trustKey } from '../trust/root.js';
import { saveTrust } from '../trust/store.js';
import { refused } from './checks.js';
import { failed } from './context.js';
import type { Ctx, Result } from './context.js';
import { findRepo } from './find-repo.js';
import { askRuleCheck } from './protect.js';

export interface TrustArgs {
  id: string;
}

export interface TrustConfirmArgs extends TrustArgs {
  code?: string;
}

interface Target {
  repo: Repo;
  root: string;
  trusted: boolean;
}

async function findTrustTarget(ctx: Ctx, id: string): Promise<Target> {
  const repo = await findRepo(ctx, id);
  await assertInsideRoots(repo.path, ctx.cfg.roots);
  const { verdict, root } = await (await repoTrust(ctx.claudeJsonPath))(repo.path);
  if (verdict === 'trusted') return { repo, root, trusted: true };
  const home = dirname(ctx.claudeJsonPath);
  if (home === root || home.startsWith(root + sep)) {
    throw new UntrustableError(repo.id, 'it holds your home folder');
  }
  if (root !== trustKey(repo.path)) {
    throw new UntrustableError(repo.id, `it is a worktree and uses the trust of ${root}`);
  }
  if (!(await lstat(join(repo.path, '.git'))).isDirectory()) {
    throw new UntrustableError(repo.id, 'its git data is kept in another folder');
  }
  return { repo, root, trusted: false };
}

function alreadyTrusted({ repo }: Target): Result {
  const data = { id: repo.id, path: repo.path, trusted: true, changed: false };
  return { ok: true, data, text: `${repo.id} is already trusted. Nothing was changed.` };
}

export async function runTrust(ctx: Ctx, { id }: TrustArgs): Promise<Result> {
  const target = await findTrustTarget(ctx, id);
  if (target.trusted) return alreadyTrusted(target);
  return { ok: true, ...preview(target.repo, await trustReport(target.repo.path)) };
}

export async function runTrustConfirm(ctx: Ctx, { id, code }: TrustConfirmArgs): Promise<Result> {
  if (code === undefined) {
    throw new UsageError('trust-confirm needs the code that "duet-reach trust <id>" shows.');
  }
  const target = await findTrustTarget(ctx, id);
  if (target.trusted) return alreadyTrusted(target);
  const asks = await askRuleCheck(ctx);
  if (!asks.ok) return refused([asks]);
  const report = await trustReport(target.repo.path);
  if (report.unchecked.length > 0 || report.code !== code) {
    const { data, text } = preview(target.repo, report);
    const error = 'Not trusted: this is not what was shown before. Show the user again.';
    return failed(error, { ...data }, `${error}\n${text}`);
  }
  await saveTrust(ctx.claudeJsonPath, target.root);
  const { repo } = target;
  const data = { id: repo.id, path: repo.path, trusted: true, changed: true };
  return { ok: true, data, text: `${repo.id} is now trusted.` };
}
