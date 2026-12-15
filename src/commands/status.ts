import { labelFor } from '../backend/label.js';
import { managedServices, serviceId } from '../managed-services.js';
import type { Ctx, Result } from './context.js';
import { findRepo } from './find-repo.js';
import { formatStatusRow, statusRow } from './status-row.js';
import type { StatusRow } from './status-row.js';

export interface StatusArgs {
  id?: string;
}

async function managedRows(ctx: Ctx): Promise<StatusRow[]> {
  const rows: StatusRow[] = [];
  for (const service of await managedServices(ctx)) {
    rows.push(await statusRow(ctx, service.label, serviceId(service)));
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
