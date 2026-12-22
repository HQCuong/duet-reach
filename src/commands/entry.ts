import { labelFor } from '../backend/label.js';
import { scanRoots } from '../discover.js';
import { redactCredentials } from '../errors.js';
import type { Check } from '../preflight.js';
import { shellArg } from '../shell-arg.js';
import type { Ctx } from './context.js';
import { statusRow } from './status-row.js';

// A shortened id counts too: protecting one repo too many beats stopping the entry-point session.
export function isEntry(ctx: Ctx, id: string): boolean {
  const { entry } = ctx.cfg;
  return entry !== undefined && (id === entry || id.endsWith(`/${entry}`));
}

const failure = (message: string): Check => ({ name: 'entry', ok: false, message });

export async function entryChecks(ctx: Ctx): Promise<Check[]> {
  if (ctx.cfg.entry === undefined) return [];
  const entry = redactCredentials(ctx.cfg.entry);
  const { repos } = await scanRoots(ctx.cfg.roots, ctx.cfg.depth);
  const matches = repos.filter((repo) => isEntry(ctx, repo.id));
  const [repo] = matches;
  if (!repo) {
    const advice = 'Set "entry" in the config to an id from "duet-reach list".';
    return [failure(`No repo has the id "${entry}". ${advice}`)];
  }
  if (matches.length > 1) {
    const ids = matches.map(({ id }) => id).join(', ');
    return [failure(`"${entry}" matches several repos: ${ids}. Use the full id.`)];
  }
  const { state } = await statusRow(ctx, labelFor(repo.id, repo.path), repo.id);
  if (state === 'on') return [{ name: 'entry', ok: true, message: `${repo.id} is on.` }];
  const command = state === 'off' ? 'on' : 'status';
  const message = `${repo.id} is ${state}. Run "duet-reach ${command} ${shellArg(repo.id)}".`;
  return [{ name: 'entry', ok: true, warn: true, message }];
}
