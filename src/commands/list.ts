import { labelFor } from '../backend/label.js';
import { readTrust } from '../preflight.js';
import type { TrustLookup } from '../preflight.js';
import { scanRoots } from '../discover.js';
import type { Repo } from '../discover.js';
import type { ServerState } from '../logparse.js';
import type { Ctx, Result } from './context.js';
import { statusRow } from './status-row.js';
import { removeStale } from './stop-service.js';

export type ListArgs = Record<string, never>;

interface ListRow {
  id: string;
  path: string;
  worktree: boolean;
  state: ServerState;
  trusted: boolean | null;
}

async function rowFor(
  ctx: Ctx,
  repo: Repo,
  managed: Set<string>,
  trust: (repoPath: string) => TrustLookup,
): Promise<ListRow> {
  const label = labelFor(repo.id, repo.path);
  // Only managed labels can be loaded; skipping the rest avoids one launchctl call per repo.
  const state = managed.has(label) ? (await statusRow(ctx, label, repo.id)).state : 'off';
  const verdict = trust(repo.path);
  const trusted = verdict === 'unknown' ? null : verdict === 'trusted';
  return { id: repo.id, path: repo.path, worktree: repo.worktree, state, trusted };
}

function trustLabel(trusted: boolean | null): string {
  if (trusted === null) return '?';
  return trusted ? 'trusted' : 'untrusted';
}

function formatRows(rows: ListRow[], missingRoots: string[], warnings: string[]): string {
  const width = Math.max(0, ...rows.map((row) => row.id.length));
  const lines = rows.map(
    (row) =>
      `${row.id.padEnd(width)}  ${row.state.padEnd(13)}  ${trustLabel(row.trusted).padEnd(9)}  ${row.path}${row.worktree ? '  (worktree)' : ''}`,
  );
  if (rows.length === 0) lines.push('No repos found under the configured roots.');
  lines.push(...missingRoots.map((root) => `Skipped missing root: ${root}`));
  lines.push(...warnings.map((warning) => `Warning: ${warning}`));
  return lines.join('\n');
}

export async function runList(ctx: Ctx, _args: ListArgs): Promise<Result> {
  const stale = await removeStale(ctx);
  const warnings = stale.failed.map(({ id, error }) => `Could not clean up ${id}: ${error}`);
  const { repos, missingRoots } = await scanRoots(ctx.cfg.roots, ctx.cfg.depth);
  const managed = new Set(await ctx.backend.listManaged());
  const trust = await readTrust(ctx.claudeJsonPath);
  const rows: ListRow[] = [];
  for (const repo of repos) rows.push(await rowFor(ctx, repo, managed, trust));
  return {
    ok: true,
    data: { repos: rows, missingRoots, warnings },
    text: formatRows(rows, missingRoots, warnings),
  };
}
