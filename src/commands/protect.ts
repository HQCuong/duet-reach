import { dirname } from 'node:path';
import type { Check } from '../preflight.js';
import { ASK_RULE } from '../ask-rule/edit.js';
import { addRule, removeRule, rulePlaces, ruleState } from '../ask-rule/store.js';
import type { RulePlaces } from '../ask-rule/store.js';
import type { Ctx, Result } from './context.js';

export interface ProtectArgs {
  remove: boolean;
}

export const placesOf = (ctx: Ctx): RulePlaces =>
  rulePlaces(dirname(ctx.claudeJsonPath), ctx.stateDir);

const describe = (outcome: string, settings: string): string =>
  ({
    added: `Added one "ask" rule to ${settings}: ${ASK_RULE}. Claude Code now always asks you before a repo is trusted.`,
    present: `Claude Code already asks you before a repo is trusted (${settings}).`,
    removed: `Removed the "ask" rule ${ASK_RULE} from ${settings}.`,
    absent: `The "ask" rule ${ASK_RULE} is not in ${settings}.`,
    kept: `Left ${ASK_RULE} in ${settings}: duet-reach did not add it. Remove it yourself if you want to.`,
  })[outcome] ?? outcome;

export async function protect(places: RulePlaces, remove = false): Promise<Result> {
  const outcome = remove ? await removeRule(places) : await addRule(places);
  const data = { askRule: outcome, rule: ASK_RULE, settings: places.settings };
  return { ok: true, data, text: describe(outcome, places.settings) };
}

export const runProtect = (places: RulePlaces, { remove }: ProtectArgs) => protect(places, remove);

export async function askRuleCheck(ctx: Ctx): Promise<Check> {
  const places = placesOf(ctx);
  const state = await ruleState(places);
  const messages = {
    present: 'Claude Code asks you before a repo is trusted.',
    missing:
      'Claude Code is not set to ask you before a repo is trusted. Run "duet-reach protect".',
    unreadable: `${places.settings} cannot be read for certain, so it is unknown whether Claude Code asks you before a repo is trusted. Fix it, then run "duet-reach protect".`,
  };
  const ok = state === 'present';
  return { name: 'ask-rule', ok, message: messages[state] };
}
