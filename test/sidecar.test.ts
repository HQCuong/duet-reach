import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { readSidecar, writeSidecar } from '../src/sidecar.js';
import { servicesDir, sidecarPath } from '../src/state-layout.js';

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'duet-side-'));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

test('round-trips id and path', async () => {
  await writeSidecar(dir, 'l', { id: 'a/b', path: '/p' });
  expect(await readSidecar(dir, 'l')).toEqual({ id: 'a/b', path: '/p' });
});

test.each(['{"id":1,"path":"/p"}', '{"id":"a"}', 'null', '[]', 'garbage'])(
  'rejects malformed %s',
  async (content) => {
    await mkdir(servicesDir(dir), { recursive: true });
    await writeFile(sidecarPath(dir, 'l'), content);
    expect(await readSidecar(dir, 'l')).toBeUndefined();
  },
);

test('missing sidecar is undefined', async () => {
  expect(await readSidecar(dir, 'nope')).toBeUndefined();
});
