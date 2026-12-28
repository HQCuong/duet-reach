import type { Backend } from '../backend/types.js';
import type { Config } from '../config.js';

export interface UnloadWait {
  intervalMs: number;
  timeoutMs: number;
}

export interface Ctx {
  cfg: Config;
  backend: Backend;
  // duet-reach's own background job, kept apart from the repos.
  jobs: Backend;
  // How launchd can run this same program again.
  self: { argv: string[]; env: Record<string, string> };
  stateDir: string;
  now: () => Date;
  claudeJsonPath: string;
  platform: string;
  unloadWait: UnloadWait;
}

export interface Result {
  ok: boolean;
  data: unknown;
  text: string;
}

// Every failure carries `error`, so `--json` consumers can rely on one field.
export function failed(error: string, details: Record<string, unknown> = {}, text = error): Result {
  return { ok: false, data: { error, ...details }, text };
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
