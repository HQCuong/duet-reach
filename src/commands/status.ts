import { labelFor } from '../backend/label.js';
import { readSidecar } from '../sidecar.js';
import type { Ctx, Result } from './context.js';
import { findRepo } from './find-repo.js';
import { formatStatusRow, statusRow } from './status-row.js';
import type { StatusRow } from './status-row.js';

export interface StatusArgs {
  id?: string;
}

async function managedRows(ctx: Ctx): Promise<StatusRow[]> {
  const rows: StatusRow[] = [];
  for (const label of await ctx.backend.listManaged()) {
    const id = (await readSidecar(ctx.stateDir, label))?.id ?? label;
    rows.push(await statusRow(ctx, label, id));
  }
  return rows;
}

async function repoRow(ctx: Ctx, query: string): Promise<StatusRow> {
  const repo = await findRepo(ctx, query);
  return statusRow(ctx, labelFor(repo.id, repo.path), repo.id);
}

export async function runStatus(ctx: Ctx, args: StatusArgs): Promise<Result> {
  const rows = args.id ? [await repoRow(ctx, args.id)] : await managedRows(ctx);
  const text = rows.length > 0 ? rows.map(formatStatusRow).join('\n') : 'No servers are managed.';
  return { ok: true, data: { servers: rows }, text };
}
