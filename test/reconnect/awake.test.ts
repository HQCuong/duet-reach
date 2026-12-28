import { describe, expect, test } from 'vitest';
import { awakeMs } from '../../src/backend/awake.js';
import { realRunner } from '../../src/runner.js';
import type { Runner } from '../../src/runner.js';

const sysctl = (stdout: string, code = 0): Runner => ({
  run: async () => ({ code, stdout, stderr: '' }),
});

describe('awakeMs', () => {
  test('counts from the last wake, in the unit this Mac counts in', async () => {
    expect(await awakeMs(sysctl('99 7224000000\n24000000\n24000000\n'))).toBe(300_000);
    expect(await awakeMs(sysctl('99 301000000000\n1000000000\n1000000000\n'))).toBe(300_000);
  });

  test('a Mac that never slept has been awake since it started', async () => {
    expect(await awakeMs(sysctl('99 2400000000\n0\n24000000\n'))).toBe(100_000);
  });

  test.each([
    ['the Mac slept while it was asked', '99 100\n200\n24000000\n', 0],
    ['a counter is missing', '99 200\n24000000\n', 1],
    ['a counter is missing but no error is given', '99 200\n24000000\n', 0],
    ['the output looks different', '{ sec = 1 }\n2\n3\n', 0],
    ['the unit is zero', '99 200\n100\n0\n', 0],
    ['nothing was printed', '', 0],
  ])('cannot tell when %s', async (_, stdout, code) => {
    expect(await awakeMs(sysctl(stdout, code))).toBeUndefined();
  });

  test('cannot tell when the program cannot be started', async () => {
    const broken: Runner = { run: () => Promise.reject(new Error('spawn EAGAIN')) };
    expect(await awakeMs(broken)).toBeUndefined();
  });

  test('this Mac can tell, and the time goes on (real sysctl)', async () => {
    const first = await awakeMs(realRunner);
    await new Promise((resolve) => setTimeout(resolve, 60));
    const second = await awakeMs(realRunner);
    expect(first).toBeGreaterThan(0);
    expect((second ?? 0) - (first ?? 0)).toBeGreaterThan(40);
    expect((second ?? 0) - (first ?? 0)).toBeLessThan(5000);
  });
});
