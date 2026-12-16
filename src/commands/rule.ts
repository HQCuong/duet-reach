import { UsageError } from '../errors.js';
import type { Result } from './context.js';

export interface RuleArgs {
  entry?: string;
}

const DEFAULT_ENTRY = 'duet-entry';
const ENTRY_NAME = /^[\w.-][\w ./-]*$/;

function ruleText(entry: string): string {
  return [
    'When a task needs code on my Mac (update a PR, fix an issue, any change in a repo), never use "create session" directly. Instead:',
    `1. Ask the "${entry}" session to run \`duet-reach on <link> --json\`, where <link> is the GitHub link of the PR, issue or repo (a repo id from \`duet-reach list\` also works). If no repo or several repos match, show me the error and ask which one.`,
    '2. Use the session from its sessionUrl (reuse it if alreadyRunning) and send it the task with the link.',
    `3. When the task is done and I confirm, ask "${entry}" to run \`duet-reach off <id>\`, with the id from step 1.`,
  ].join('\n');
}

export async function runRule({ entry = DEFAULT_ENTRY }: RuleArgs): Promise<Result> {
  if (!ENTRY_NAME.test(entry)) {
    throw new UsageError(`--entry must be a session name such as "${DEFAULT_ENTRY}".`);
  }
  const rule = ruleText(entry);
  return { ok: true, data: { rule }, text: rule };
}
