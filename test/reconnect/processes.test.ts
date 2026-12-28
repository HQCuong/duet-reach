import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { describe, expect, test } from 'vitest';
import { hasChildProcess } from '../../src/backend/processes.js';
import { realRunner } from '../../src/runner.js';
import type { Runner } from '../../src/runner.js';

const ps = (stdout: string, code = 0): Runner => ({
  run: async () => ({ code, stdout, stderr: '' }),
});
const SELF = 50;

describe('hasChildProcess', () => {
  test('finds a child, or surely none', async () => {
    expect(await hasChildProcess(ps('  10     1\n  11    10\n  50     1\n'), 10, SELF)).toBe(true);
    expect(await hasChildProcess(ps('  10     1\n  11     1\n  50     1\n'), 10, SELF)).toBe(false);
    expect(await hasChildProcess(ps(' 10 1\n 11 110\n 50 1\n'), 10, SELF)).toBe(false);
  });

  test.each([
    ['ps failed', '10 1\n50 1\n', 1],
    ['nothing was printed', '', 0],
    ['the server is not listed', '11 1\n50 1\n', 0],
    ['this process is not listed', '10 1\n11 1\n', 0],
    ['the output looks different', 'PID PPID\n10 : 1\n50 : 1\n', 0],
  ])('cannot tell when %s', async (_, stdout, code) => {
    expect(await hasChildProcess(ps(stdout, code), 10, SELF)).toBeUndefined();
  });

  // pgrep leaves its own ancestors out: this is the case it gets wrong.
  test('sees the process that asks, and its parent, as children (real ps)', async () => {
    expect(await hasChildProcess(realRunner, process.ppid)).toBe(true);
  });

  test('sees a child come and go (real ps)', async () => {
    const parent = spawn(process.execPath, [
      '-e',
      `const c = require('node:child_process').spawn('/bin/sleep', ['30']);
       console.log('up');
       process.stdin.once('data', () => { c.once('exit', () => console.log('alone')); c.kill(); });`,
    ]);
    try {
      await once(parent.stdout, 'data');
      expect(await hasChildProcess(realRunner, parent.pid ?? 0)).toBe(true);
      parent.stdin.write('x');
      await once(parent.stdout, 'data');
      expect(await hasChildProcess(realRunner, parent.pid ?? 0)).toBe(false);
    } finally {
      parent.kill();
    }
  });
});
