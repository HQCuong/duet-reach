import { describe, expect, test } from 'vitest';
import { realRunner } from '../src/runner.js';

describe('realRunner', () => {
  test('returns output and a zero code', async () => {
    expect(await realRunner.run('printf', ['a b'])).toEqual({ code: 0, stdout: 'a b', stderr: '' });
  });

  test('returns a non-zero code instead of throwing', async () => {
    expect((await realRunner.run('sh', ['-c', 'echo e >&2; exit 3'])).code).toBe(3);
  });

  test('rejects when the command cannot be spawned', async () => {
    await expect(realRunner.run('/nonexistent/duet-reach-cmd', [])).rejects.toThrow();
  });
});
