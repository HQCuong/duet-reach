import { chmod, mkdir, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { which } from '../src/which.js';
import { createFixture } from './commands/fixture.js';
import type { Fixture } from './commands/fixture.js';

let f: Fixture;
beforeEach(async () => {
  f = await createFixture();
});
afterEach(() => f.cleanup());

describe('which', () => {
  test('returns the first executable on PATH', async () => {
    const a = join(f.tmp, 'a');
    const b = join(f.tmp, 'b');
    await mkdir(a);
    await mkdir(b);
    await writeFile(join(a, 'tool'), '');
    await chmod(join(a, 'tool'), 0o644);
    await writeFile(join(b, 'tool'), '');
    await chmod(join(b, 'tool'), 0o755);
    expect(await which('tool', `${a}::${b}`)).toBe(join(b, 'tool'));
  });

  test('skips directories and finds nothing when absent', async () => {
    await mkdir(join(f.tmp, 'a', 'tool'), { recursive: true });
    expect(await which('tool', join(f.tmp, 'a'))).toBeUndefined();
    expect(await which('tool', undefined)).toBeUndefined();
  });

  test('skips relative PATH entries', async () => {
    await mkdir(join(f.tmp, 'bin'));
    await writeFile(join(f.tmp, 'bin', 'tool'), '');
    await chmod(join(f.tmp, 'bin', 'tool'), 0o755);
    const cwd = process.cwd();
    process.chdir(f.tmp);
    try {
      expect(await which('tool', 'bin:.')).toBeUndefined();
    } finally {
      process.chdir(cwd);
    }
  });

  test('keeps a symlink path unresolved', async () => {
    await symlink(f.claudePath, join(f.tmp, 'link'));
    expect(await which('link', f.tmp)).toBe(join(f.tmp, 'link'));
  });
});
