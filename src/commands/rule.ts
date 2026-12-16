import { UsageError } from '../errors.js';
import type { Result } from './context.js';

export interface RuleArgs {
  entry?: string;
}

const DEFAULT_ENTRY = 'duet-entry';
const ENTRY_NAME = /^[\w.-][\w ./-]*$/;

function ruleText(entry: string): string {
  return [
    'Whenever a task depends on code in one of my repos, whether it changes code (update a PR, fix an issue) or only reads it (explain how something works, review, plan, estimate, find a bug), work in a session in that repo on my Mac. Don\'t answer from memory or guess about the code, and never use "create session" directly. Instead:',
    `1. Ask the "${entry}" session to run \`duet-reach on <link> --json\`, where <link> is the GitHub link of the PR, issue or repo. If you have no link, ask it to run \`duet-reach list <repo name> --json\` and use the id it shows. If no repo or several repos match, show me the result and ask which one.`,
    '2. Use the session from its sessionUrl (reuse it if alreadyRunning) and send it the task with the link. If the task only reads code, tell that session not to change anything.',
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
