import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { FakeBackend } from '../src/backend/fake.js';
import type { ServiceSpec } from '../src/backend/types.js';
import { managedServices, serviceId } from '../src/managed-services.js';
import { writeSidecar } from '../src/sidecar.js';

let stateDir: string;
beforeEach(async () => {
  stateDir = await mkdtemp(join(tmpdir(), 'duet-managed-'));
});
afterEach(() => rm(stateDir, { recursive: true, force: true }));

describe('managedServices', () => {
  test('pairs each label with its sidecar, or none when it is missing', async () => {
    const backend = new FakeBackend();
    await backend.start({ label: 'dev.duetreach.a.1' } as ServiceSpec);
    await backend.start({ label: 'dev.duetreach.b.2' } as ServiceSpec);
    await writeSidecar(stateDir, 'dev.duetreach.a.1', { id: 'root/a', path: '/r/a' });
    const services = await managedServices({ backend, stateDir });
    expect(services).toEqual([
      { label: 'dev.duetreach.a.1', sidecar: { id: 'root/a', path: '/r/a' } },
      { label: 'dev.duetreach.b.2', sidecar: undefined },
    ]);
    expect(services.map(serviceId)).toEqual(['root/a', 'dev.duetreach.b.2']);
  });
});
