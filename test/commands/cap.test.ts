import { mkdir, writeFile } from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { ServiceSpec } from '../../src/backend/types.js';
import { checkCap } from '../../src/commands/cap.js';
import { writeSidecar } from '../../src/sidecar.js';
import { logPath, logsDir } from '../../src/state-layout.js';
import { createFixture, servingLine } from './fixture.js';
import type { Fixture } from './fixture.js';

const NONE_IDLE =
  'None has been idle for 5 minutes. Run "duet-reach status" to choose one to turn off.';

let f: Fixture;

beforeEach(async () => {
  f = await createFixture();
  await mkdir(logsDir(f.stateDir), { recursive: true });
});
afterEach(() => f.cleanup());

interface Server {
  name: string;
  endedAt?: string;
  sidecar?: boolean;
}

async function serve({ name, endedAt, sidecar = true }: Server): Promise<void> {
  const label = `dev.duetreach.${name}`;
  await f.fake.start({ label } as ServiceSpec);
  if (sidecar) await writeSidecar(f.stateDir, label, { id: `root/${name}`, path: `/r/${name}` });
  const lines = [
    servingLine(new Date('2026-12-15T07:00:00Z')).trimEnd(),
    `[2026-12-15T07:00:01Z] Connected · https://claude.ai/code/session_${name}?from=cli`,
    ...(endedAt ? [`[${endedAt}] Session disconnected · session_${name}`] : []),
  ];
  await writeFile(logPath(f.stateDir, label), `${lines.join('\n')}\n`);
}

describe('checkCap', () => {
  test('ok below the cap', async () => {
    await serve({ name: 'a' });
    expect(await checkCap(f.ctx({ cap: 2 }), 'root/new')).toMatchObject({ name: 'cap', ok: true });
  });

  test('suggests the repo idle the longest', async () => {
    await serve({ name: 'busy' });
    await serve({ name: 'recent', endedAt: '2026-12-15T07:50:00Z' });
    await serve({ name: 'old', endedAt: '2026-12-15T07:10:00Z' });
    const check = await checkCap(f.ctx({ cap: 3 }), 'root/new');
    expect(check.ok).toBe(false);
    expect(check.message).toBe(
      'Cap of 3 servers reached: root/busy, root/recent, root/old. ' +
        'Idle (no open session), longest first: root/old, root/recent. ' +
        'Suggestion: "duet-reach on root/new --replace root/old".',
    );
  });

  test('quotes an id that a shell would interpret', async () => {
    await serve({ name: 'old', endedAt: '2026-12-15T07:10:00Z' });
    const check = await checkCap(f.ctx({ cap: 1 }), "root/a $(b) 'c'");
    expect(check.message).toContain(`on 'root/a $(b) '\\''c'\\''' --replace root/old`);
  });

  test('over the cap, one swap is not enough, so it suggests off', async () => {
    await serve({ name: 'a', endedAt: '2026-12-15T07:10:00Z' });
    await serve({ name: 'b', endedAt: '2026-12-15T07:20:00Z' });
    const { message } = await checkCap(f.ctx({ cap: 1 }), 'root/new');
    expect(message).toContain('Suggestion: "duet-reach off root/a".');
  });

  test('says so when none is idle', async () => {
    await serve({ name: 'busy' });
    expect((await checkCap(f.ctx({ cap: 1 }), 'root/new')).message).toBe(
      'Cap of 1 servers reached: root/busy. ' + NONE_IDLE,
    );
  });

  test('a session that just dropped may be reconnecting, so its repo is not suggested', async () => {
    await serve({ name: 'dropped', endedAt: '2026-12-15T07:59:58Z' });
    expect((await checkCap(f.ctx({ cap: 1 }), 'root/new')).message).toBe(
      'Cap of 1 servers reached: root/dropped. ' + NONE_IDLE,
    );
  });

  test('a server without a sidecar is listed by label but never suggested', async () => {
    await serve({ name: 'lost', endedAt: '2026-12-15T07:10:00Z', sidecar: false });
    expect((await checkCap(f.ctx({ cap: 1 }), 'root/new')).message).toBe(
      'Cap of 1 servers reached: dev.duetreach.lost. ' + NONE_IDLE,
    );
  });
});
