import type { Check } from '../preflight.js';
import { failed } from './context.js';
import type { Result } from './context.js';

export function formatCheck(check: Check): string {
  const mark = !check.ok ? 'FAIL' : check.warn ? 'warn' : 'ok';
  return `${mark.padEnd(4)}  ${check.name}: ${check.message}`;
}

export function refused(checks: Check[]): Result {
  return failed(checks.map((check) => check.message).join('\n'), { checks });
}

export function warningsOf(checks: Check[]): string[] {
  return checks.filter((check) => check.ok && check.warn).map((check) => check.message);
}
