import type { Check } from '../preflight.js';
import type { Result } from './context.js';

export function formatCheck(check: Check): string {
  const mark = !check.ok ? 'FAIL' : check.warn ? 'warn' : 'ok';
  return `${mark.padEnd(4)}  ${check.name}: ${check.message}`;
}

export function refused(checks: Check[]): Result {
  return { ok: false, data: { checks }, text: checks.map((check) => check.message).join('\n') };
}
