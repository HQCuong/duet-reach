import {
  appendFile,
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { FakeBackend } from '../src/backend/fake.js';
import { labelFor } from '../src/backend/label.js';
import { main } from '../src/cli.js';
import { runDoctor } from '../src/commands/doctor.js';
import { runList } from '../src/commands/list.js';
import { runOff } from '../src/commands/off.js';
import { runOn } from '../src/commands/on.js';
import { runStatus } from '../src/commands/status.js';
import type { Ctx } from '../src/commands/context.js';
import { defaultConfig } from '../src/config.js';
import type { Config } from '../src/config.js';
import { ConfigMissingError } from '../src/errors.js';
import { readSidecar, writeSidecar } from '../src/sidecar.js';
import { logPath, sidecarPath } from '../src/state-layout.js';

const NOW = new Date('2026-12-15T08:00:00.000Z');

let tmp: string;
let root: string;
let stateDir: string;
let claudeJsonPath: string;
let claudePath: string;
let fake: FakeBackend;

async function makeRepo(rel: string): Promise<string> {
  const dir = join(root, rel);
  await mkdir(join(dir, '.git'), { recursive: true });
  return dir;
}

async function trust(...paths: string[]): Promise<void> {
  const projects = Object.fromEntries(paths.map((p) => [p, { hasTrustDialogAccepted: true }]));
  await writeFile(claudeJsonPath, JSON.stringify({ projects }));
}

function ctx(overrides: Partial<Config> = {}): Ctx {
  const cfg = defaultConfig({ roots: [root], claudePath, waitSeconds: 2, ...overrides });
  return { cfg, backend: fake, stateDir, now: () => NOW, claudeJsonPath };
}

function servingLine(at: Date): string {
  return `[${at.toISOString()}] Serving /x · Spawn mode: same-dir · Environment ID: env_01ABC\n`;
}

const CONNECTED =
  '[2026-12-15T08:00:01.000Z] Connected · https://claude.ai/code/session_01XYZ?from=cli\n';

function connectOnStart(): void {
  fake.onStart = (spec) => {
    void appendFile(spec.logPath, servingLine(NOW) + CONNECTED);
  };
}

let appPath: string;
let appLabel: string;

beforeEach(async () => {
  tmp = await realpath(await mkdtemp(join(tmpdir(), 'duet-cmd-')));
  root = join(tmp, 'root');
  stateDir = join(tmp, 'state');
  claudeJsonPath = join(tmp, 'claude.json');
  claudePath = join(tmp, 'claude');
  await writeFile(claudePath, '#!/bin/sh\n');
  await chmod(claudePath, 0o755);
  appPath = await makeRepo('team/app');
  await makeRepo('x/web');
  await makeRepo('y/web');
  appLabel = labelFor('root/team/app', appPath);
  await trust(appPath);
  fake = new FakeBackend();
});

afterEach(async () => {
  await rm(tmp, { recursive: true, force: true });
});

describe('on', () => {
  test('success path returns session url and writes sidecar', async () => {
    connectOnStart();
    const r = await runOn(ctx(), { id: 'app' });
    expect(r.ok).toBe(true);
    expect(r.data).toEqual({
      id: 'root/team/app',
      label: appLabel,
      pid: 1,
      environmentId: 'env_01ABC',
      sessionUrl: 'https://claude.ai/code/session_01XYZ',
      logPath: logPath(stateDir, appLabel),
    });
    expect(r.text).toContain('https://claude.ai/code/session_01XYZ');
    expect(await readSidecar(stateDir, appLabel)).toEqual({ id: 'root/team/app', path: appPath });
  });

  test('spawns the server with the exact argv, cwd and env', async () => {
    connectOnStart();
    await runOn(ctx({ capacity: 3 }), { id: 'app' });
    const spec = fake.services.get(appLabel);
    expect(spec?.argv).toEqual([
      claudePath,
      'remote-control',
      '--name',
      'root/team/app',
      '--spawn',
      'same-dir',
      '--capacity',
      '3',
    ]);
    expect(spec?.cwd).toBe(appPath);
    expect(spec?.env).toEqual(ctx().cfg.env);
    expect(spec?.logPath).toBe(join(stateDir, 'logs', `${appLabel}.log`));
  });

  test('rotates the previous log so old Connected lines do not count', async () => {
    const log = logPath(stateDir, appLabel);
    await mkdir(join(stateDir, 'logs'), { recursive: true });
    await writeFile(log, servingLine(NOW) + CONNECTED);
    const r = await runOn(ctx({ waitSeconds: 0.3 }), { id: 'app' });
    expect(r.ok).toBe(false);
    expect(await readFile(`${log}.1`, 'utf8')).toContain('Connected');
  });

  test('timeout stops job, removes sidecar and returns tail', async () => {
    fake.onStart = (spec) => {
      void appendFile(spec.logPath, 'boom: something failed\n');
    };
    const r = await runOn(ctx({ waitSeconds: 0.3 }), { id: 'app' });
    expect(r.ok).toBe(false);
    expect(fake.calls).toContain(`stop:${appLabel}`);
    expect(r.text).toContain('boom: something failed');
    expect(r.data).toMatchObject({ tail: ['boom: something failed'] });
    expect(existsSync(sidecarPath(stateDir, appLabel))).toBe(false);
  });

  test('already loaded → ok, no second start, even at the cap', async () => {
    connectOnStart();
    await runOn(ctx(), { id: 'app' });
    const r = await runOn(ctx({ cap: 1 }), { id: 'root/team/app' });
    expect(r.ok).toBe(true);
    expect(r.data).toMatchObject({ id: 'root/team/app', state: 'on' });
    expect(fake.calls.filter((c) => c.startsWith('start:'))).toHaveLength(1);
  });

  test('untrusted repo refused, nothing started', async () => {
    await writeFile(
      claudeJsonPath,
      JSON.stringify({ projects: { [appPath]: { hasTrustDialogAccepted: false } } }),
    );
    const r = await runOn(ctx(), { id: 'app' });
    expect(r.ok).toBe(false);
    expect(r.text).toContain(`Run \`claude\` once in ${appPath}`);
    expect(fake.calls.filter((c) => c.startsWith('start:'))).toHaveLength(0);
  });

  test('reports every failed check at once', async () => {
    await writeFile(claudeJsonPath, JSON.stringify({ projects: {} }));
    const r = await runOn(ctx({ claudePath: join(tmp, 'missing') }), { id: 'app' });
    expect(r.ok).toBe(false);
    expect(r.text).toContain('claude is not executable');
    expect(r.text).toContain('trust prompt');
  });

  test('cap reached refused', async () => {
    connectOnStart();
    await trust(appPath, join(root, 'x/web'));
    await runOn(ctx(), { id: 'x/web' });
    const r = await runOn(ctx({ cap: 1 }), { id: 'app' });
    expect(r.ok).toBe(false);
    expect(r.text).toContain('Cap of 1 servers reached');
    expect(fake.services.has(appLabel)).toBe(false);
  });

  test('unknown and ambiguous ids refused', async () => {
    await expect(runOn(ctx(), { id: 'nope' })).rejects.toThrow('No repo matches "nope"');
    await expect(runOn(ctx(), { id: 'web' })).rejects.toThrow('matches several repos');
    expect(fake.calls).toEqual([]);
  });

  test('launchctl failure is reported and cleaned up', async () => {
    const { LaunchctlError } = await import('../src/errors.js');
    fake.onStart = () => {
      throw new LaunchctlError('bootstrap', 5, 'Input/output error');
    };
    const r = await runOn(ctx(), { id: 'app' });
    expect(r.ok).toBe(false);
    expect(r.text).toContain('Input/output error');
    expect(fake.calls).toContain(`stop:${appLabel}`);
    expect(existsSync(sidecarPath(stateDir, appLabel))).toBe(false);
  });
});

describe('off', () => {
  test('stops one repo and removes its sidecar', async () => {
    connectOnStart();
    await runOn(ctx(), { id: 'app' });
    const r = await runOff(ctx(), { id: 'app' });
    expect(r.ok).toBe(true);
    expect(fake.services.size).toBe(0);
    expect(existsSync(sidecarPath(stateDir, appLabel))).toBe(false);
  });

  test('is ok when nothing was on', async () => {
    const r = await runOff(ctx(), { id: 'app' });
    expect(r.ok).toBe(true);
  });

  test('--all stops every managed job and removes files', async () => {
    connectOnStart();
    await trust(appPath, join(root, 'x/web'));
    await runOn(ctx(), { id: 'app' });
    await runOn(ctx(), { id: 'x/web' });
    fake.markStale(appLabel);
    const r = await runOff(ctx(), { all: true });
    expect(r.ok).toBe(true);
    expect(fake.services.size).toBe(0);
    expect(r.data).toEqual({ stopped: ['root/team/app', 'root/x/web'] });
    expect(existsSync(sidecarPath(stateDir, appLabel))).toBe(false);
  });
});

describe('list', () => {
  test('rows with state, worktree flag and path', async () => {
    connectOnStart();
    await runOn(ctx(), { id: 'app' });
    const r = await runList(ctx(), {});
    expect(r.ok).toBe(true);
    expect(r.data).toEqual([
      { id: 'root/team/app', path: appPath, worktree: false, state: 'on' },
      { id: 'root/x/web', path: join(root, 'x/web'), worktree: false, state: 'off' },
      { id: 'root/y/web', path: join(root, 'y/web'), worktree: false, state: 'off' },
    ]);
    expect(r.text).toContain('root/team/app');
  });

  test('deletes stale plist and shows off', async () => {
    connectOnStart();
    await runOn(ctx(), { id: 'app' });
    fake.markStale(appLabel);
    const r = await runList(ctx(), {});
    expect(fake.calls).toContain(`stop:${appLabel}`);
    expect(existsSync(sidecarPath(stateDir, appLabel))).toBe(false);
    expect(r.data).toContainEqual(expect.objectContaining({ id: 'root/team/app', state: 'off' }));
  });

  test('skips a missing root and mentions it', async () => {
    const r = await runList(ctx({ roots: [root, join(tmp, 'gone')] }), {});
    expect(r.ok).toBe(true);
    expect(r.text).toContain(join(tmp, 'gone'));
  });
});

describe('status', () => {
  test('shows crash-looping from log', async () => {
    fake.services.set(appLabel, {
      label: appLabel,
      cwd: appPath,
      argv: [],
      env: {},
      logPath: logPath(stateDir, appLabel),
    });
    await writeSidecar(stateDir, appLabel, { id: 'root/team/app', path: appPath });
    await mkdir(join(stateDir, 'logs'), { recursive: true });
    const minute = 60 * 1000;
    await writeFile(
      logPath(stateDir, appLabel),
      [3, 2, 1].map((m) => servingLine(new Date(NOW.getTime() - m * minute))).join(''),
    );
    const r = await runStatus(ctx(), {});
    expect(r.ok).toBe(true);
    expect(r.data).toEqual([
      {
        id: 'root/team/app',
        state: 'crash-looping',
        pid: 1,
        since: new Date(NOW.getTime() - minute).toISOString(),
        runs: 1,
        lastExit: undefined,
        logPath: logPath(stateDir, appLabel),
        environmentId: 'env_01ABC',
        sessionUrl: undefined,
      },
    ]);
  });

  test('one repo by id, off when not loaded', async () => {
    const r = await runStatus(ctx(), { id: 'app' });
    expect(r.data).toMatchObject([{ id: 'root/team/app', state: 'off' }]);
  });

  test('nothing managed', async () => {
    const r = await runStatus(ctx(), {});
    expect(r.data).toEqual([]);
    expect(r.text).toContain('No servers');
  });
});

describe('doctor', () => {
  test('all checks pass and nothing is started', async () => {
    const r = await runDoctor(ctx(), {});
    expect(r.ok).toBe(true);
    const names = (r.data as { checks: { name: string }[] }).checks.map((c) => c.name);
    expect(names).toEqual(['config', 'roots', 'claude', 'platform']);
    expect(fake.calls.filter((c) => c.startsWith('start:'))).toHaveLength(0);
  });

  test('reports missing roots, missing claude and untrusted loaded repos', async () => {
    connectOnStart();
    await runOn(ctx(), { id: 'app' });
    await writeFile(claudeJsonPath, JSON.stringify({ projects: {} }));
    const r = await runDoctor(
      ctx({ roots: [root, join(tmp, 'gone')], claudePath: join(tmp, 'nope') }),
      {},
    );
    expect(r.ok).toBe(false);
    expect(r.text).toContain(join(tmp, 'gone'));
    expect(r.text).toContain('claude is not executable');
    expect(r.text).toContain('root/team/app');
  });
});

describe('cli', () => {
  let out: string[];
  const print = (s: string) => out.push(s);
  beforeEach(() => {
    out = [];
  });

  test('--json prints parseable JSON and exit 0 on success', async () => {
    const code = await main(['list', '--json'], async () => ctx(), print);
    expect(code).toBe(0);
    expect(JSON.parse(out.join('\n'))).toHaveLength(3);
  });

  test('--json prints parseable JSON and exit code 1 on failure', async () => {
    const code = await main(['on', 'nope', '--json'], async () => ctx(), print);
    expect(code).toBe(1);
    expect(JSON.parse(out.join('\n'))).toEqual({ error: expect.stringContaining('nope') });
  });

  test('missing config is reported with exit 1', async () => {
    const code = await main(
      ['doctor'],
      async () => {
        throw new ConfigMissingError('/x/config.json');
      },
      print,
    );
    expect(code).toBe(1);
    expect(out.join('\n')).toContain('/x/config.json');
  });

  test('unknown command and missing id are usage errors', async () => {
    expect(await main(['bogus'], async () => ctx(), print)).toBe(1);
    expect(await main(['on'], async () => ctx(), print)).toBe(1);
    expect(fake.calls).toEqual([]);
  });

  test('--help prints usage with exit 0', async () => {
    const buildCtx = vi.fn(async () => ctx());
    expect(await main(['--help'], buildCtx, print)).toBe(0);
    expect(out.join('\n')).toContain('Usage');
    expect(buildCtx).not.toHaveBeenCalled();
  });
});
