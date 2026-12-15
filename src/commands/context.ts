import type { Backend } from '../backend/types.js';
import type { Config } from '../config.js';

export interface Ctx {
  cfg: Config;
  backend: Backend;
  stateDir: string;
  now: () => Date;
  claudeJsonPath: string;
}

export interface Result {
  ok: boolean;
  data: unknown;
  text: string;
}
