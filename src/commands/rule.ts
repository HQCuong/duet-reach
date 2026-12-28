import { UsageError } from '../errors.js';
import type { Result } from './context.js';

export interface RuleArgs {
  entry?: string;
}

const DEFAULT_ENTRY = 'duet-entry';
const ENTRY_NAME = /^[\w.-][\w ./-]*$/;

function ruleText(entry: string): string {
  return [
    `For any task that needs code from my repos (reading or changing it), don't guess: ask "${entry}" to run \`duet-reach on <GitHub link or repo name> --json\`, then send the task to the sessionUrl it returns.`,
    `For files or tools on my Mac, ask "${entry}" to do the job. Ask me before anything that installs, upgrades, deletes or restarts a tool.`,
    `If the cap is reached, tell me which idle repo it suggests turning off (or that none is idle), and run its suggestion only after my OK.`,
    `If ${entry} is not connected, its session may have dropped: a message cannot reach it. Tell me to run \`duet-reach reconnect\` in a terminal on my Mac, and wait for my reply. If that does not help, I say to go on without it, or the command fails otherwise, tell me why in one line and use a cloud session, but only for repo work: for files or tools, stop.`,
    `When I confirm the task is done, ask ${entry} to run \`duet-reach off <id>\`.`,
  ].join('\n');
}

export async function runRule({ entry = DEFAULT_ENTRY }: RuleArgs): Promise<Result> {
  if (!ENTRY_NAME.test(entry)) {
    throw new UsageError(`--entry must be a session name such as "${DEFAULT_ENTRY}".`);
  }
  const rule = ruleText(entry);
  return { ok: true, data: { rule }, text: rule };
}
