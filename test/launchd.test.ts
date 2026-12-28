import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { FakeBackend } from '../src/backend/fake.js';
import { LaunchdBackend } from '../src/backend/launchd.js';
import { parseLaunchctlPrint } from '../src/backend/launchctl-print.js';
import type { ServiceSpec } from '../src/backend/types.js';
import { LaunchctlError } from '../src/errors.js';
import type { Runner, RunResult } from '../src/runner.js';

const fixture = await readFile(new URL('./fixtures/launchctl-print.txt', import.meta.url), 'utf8');
const LABEL = 'dev.duetreach.x.1';
// Observed on macOS for a label that is not loaded.
const PRINT_NOT_FOUND: RunResult = {
  code: 113,
  stdout: '',
  stderr: `Bad request.\nCould not find service "${LABEL}" in domain for user gui: 501\n`,
};
const BOOTOUT_NOT_FOUND: RunResult = {
  code: 3,
  stdout: '',
  stderr: 'Boot-out failed: 3: No such process\n',
};
const OK: RunResult = { code: 0, stdout: '', stderr: '' };

function fakeRunner(results: Partial<Record<string, RunResult>>) {
  const calls: [string, string[]][] = [];
  const runner: Runner = {
    async run(cmd, args) {
      calls.push([cmd, args]);
      return results[args[0] ?? ''] ?? OK;
    },
  };
  return { runner, calls };
}

function spec(label = LABEL): ServiceSpec {
  return { label, cwd: '/r', argv: ['/c'], env: { PATH: '/bin', HOME: '/h' }, logPath: '/l.log' };
}

let dir: string;
beforeEach(async () => {
  dir = join(await mkdtemp(join(tmpdir(), 'duet-launchd-')), 'plists');
});
afterEach(async () => {
  await rm(join(dir, '..'), { recursive: true, force: true });
});

describe('parseLaunchctlPrint', () => {
  test('reads top-level fields only', () => {
    expect(parseLaunchctlPrint(fixture)).toEqual({
      loaded: true,
      pid: 30510,
      runs: 2,
      lastExit: '(never exited)',
    });
  });

  test('numeric last exit code becomes a number', () => {
    const text = 'gui/501/x = {\n\truns = 4\n\tlast exit code = 1\n}\n';
    expect(parseLaunchctlPrint(text)).toEqual({ loaded: true, runs: 4, lastExit: 1 });
  });
});

describe('LaunchdBackend.status', () => {
  test('parses launchctl print fixture', async () => {
    const { runner, calls } = fakeRunner({ print: { code: 0, stdout: fixture, stderr: '' } });
    const b = new LaunchdBackend(runner, dir, 501);
    expect(await b.status(LABEL)).toEqual({
      loaded: true,
      pid: 30510,
      runs: 2,
      lastExit: '(never exited)',
    });
    expect(calls).toEqual([['launchctl', ['print', `gui/501/${LABEL}`]]]);
  });

  test('unknown label is not loaded', async () => {
    const { runner } = fakeRunner({ print: PRINT_NOT_FOUND });
    expect(await new LaunchdBackend(runner, dir, 501).status(LABEL)).toEqual({ loaded: false });
  });

  test.each([1, 3, 5])('any other print failure (exit %i) throws LaunchctlError', async (code) => {
    const { runner } = fakeRunner({ print: { code, stdout: '', stderr: 'odd\n' } });
    const error = await new LaunchdBackend(runner, dir, 501).status(LABEL).catch((e) => e);
    expect(error).toBeInstanceOf(LaunchctlError);
    expect(error).toMatchObject({ code, stderr: 'odd\n' });
  });
});

describe('LaunchdBackend.start', () => {
  test('writes plist then bootstraps with gui/<uid>', async () => {
    const { runner, calls } = fakeRunner({});
    await new LaunchdBackend(runner, dir, 501).start(spec());
    const file = join(dir, `${LABEL}.plist`);
    expect(await readFile(file, 'utf8')).toContain(`<string>${LABEL}</string>`);
    expect(calls).toEqual([['launchctl', ['bootstrap', 'gui/501', file]]]);
  });

  test('throws LaunchctlError carrying stderr and code on failure', async () => {
    const failure = { code: 5, stdout: '', stderr: 'Bootstrap failed: 5: Input/output error\n' };
    const { runner } = fakeRunner({ bootstrap: failure });
    const error = await new LaunchdBackend(runner, dir, 501).start(spec()).catch((e) => e);
    expect(error).toBeInstanceOf(LaunchctlError);
    expect(error).toMatchObject({ code: 5, stderr: failure.stderr });
  });
});

describe('LaunchdBackend.stop', () => {
  test('boots out and removes the plist', async () => {
    const { runner, calls } = fakeRunner({});
    const b = new LaunchdBackend(runner, dir, 501);
    await b.start(spec());
    await b.stop(LABEL);
    expect(calls.at(-1)).toEqual(['launchctl', ['bootout', `gui/501/${LABEL}`]]);
    expect(await readdir(dir)).toEqual([]);
  });

  test('is idempotent: not-found bootout and missing plist succeed', async () => {
    const { runner } = fakeRunner({ bootout: BOOTOUT_NOT_FOUND });
    const b = new LaunchdBackend(runner, dir, 501);
    await expect(b.stop(LABEL)).resolves.toBeUndefined();
    await expect(b.stop(LABEL)).resolves.toBeUndefined();
  });

  test('other bootout failures throw and keep the plist', async () => {
    const { runner } = fakeRunner({});
    const b = new LaunchdBackend(runner, dir, 501);
    await b.start(spec());
    const failing = fakeRunner({ bootout: { code: 1, stdout: '', stderr: 'boom' } });
    const error = await new LaunchdBackend(failing.runner, dir, 501).stop(LABEL).catch((e) => e);
    expect(error).toBeInstanceOf(LaunchctlError);
    expect(await readdir(dir)).toEqual([`${LABEL}.plist`]);
  });
});

describe('LaunchdBackend.listManaged', () => {
  test('lists dev.duetreach plists only', async () => {
    const { runner } = fakeRunner({});
    const b = new LaunchdBackend(runner, dir, 501);
    await b.start(spec('dev.duetreach.b.2'));
    await b.start(spec('dev.duetreach.a.1'));
    await writeFile(join(dir, 'com.other.plist'), '');
    await writeFile(join(dir, 'dev.duetreach.notes.txt'), '');
    expect((await b.listManaged()).sort()).toEqual(['dev.duetreach.a.1', 'dev.duetreach.b.2']);
  });

  test('missing plist dir lists nothing', async () => {
    const { runner } = fakeRunner({});
    expect(await new LaunchdBackend(runner, dir, 501).listManaged()).toEqual([]);
  });
});

describe('FakeBackend', () => {
  test('tracks state, records calls and runs onStart', async () => {
    const started: string[] = [];
    const b = new FakeBackend();
    b.onStart = (s) => started.push(s.label);
    await b.start(spec());
    expect(await b.status(LABEL)).toMatchObject({ loaded: true });
    expect(await b.listManaged()).toEqual([LABEL]);
    await b.stop(LABEL);
    expect(await b.status(LABEL)).toEqual({ loaded: false });
    expect(await b.listManaged()).toEqual([]);
    expect(b.calls).toEqual([
      `start:${LABEL}`,
      `status:${LABEL}`,
      'listManaged',
      `stop:${LABEL}`,
      `status:${LABEL}`,
      'listManaged',
    ]);
    expect(started).toEqual([LABEL]);
  });

  test('restart ends the process in order and leaves the job and its plist in place', async () => {
    const { runner, calls } = fakeRunner({});
    const backend = new LaunchdBackend(runner, dir, 501);
    await backend.start(spec());
    await backend.restart(LABEL);
    expect(calls.at(-1)).toEqual(['launchctl', ['kill', 'SIGTERM', `gui/501/${LABEL}`]]);
    expect(await readdir(dir)).toEqual([`${LABEL}.plist`]);
  });

  test('restart reports a job that is not loaded', async () => {
    const { runner } = fakeRunner({ kill: PRINT_NOT_FOUND });
    await expect(new LaunchdBackend(runner, dir, 501).restart(LABEL)).rejects.toBeInstanceOf(
      LaunchctlError,
    );
  });
});
