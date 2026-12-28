import { appendFile, chmod, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ASK_RULE } from '../../src/ask-rule/edit.js';
import { FakeBackend } from '../../src/backend/fake.js';
import { labelFor } from '../../src/backend/label.js';
import type { Ctx } from '../../src/commands/context.js';
import { defaultConfig } from '../../src/config.js';
import type { Config } from '../../src/config.js';

export const NOW = new Date('2026-12-15T08:00:00.000Z');
export const SESSION_URL = 'https://claude.ai/code/session_01XYZ';
export const CONNECTED = `[2026-12-15T08:00:01.000Z] Connected · ${SESSION_URL}?from=cli\n`;

export function servingLine(at: Date): string {
  return `[${at.toISOString()}] Serving /x · Spawn mode: same-dir · Environment ID: env_01ABC\n`;
}

export const ASK_SETTINGS = `${JSON.stringify({ permissions: { ask: [ASK_RULE] } }, null, 2)}\n`;

export interface Fixture {
  tmp: string;
  root: string;
  stateDir: string;
  claudeJsonPath: string;
  claudePath: string;
  fake: FakeBackend;
  jobs: FakeBackend;
  appPath: string;
  appLabel: string;
  webPath: string;
  webLabel: string;
  ctx(overrides?: Partial<Config>, platform?: string): Ctx;
  trust(...paths: string[]): Promise<void>;
  connectOnStart(): void;
  cleanup(): Promise<void>;
}

async function makeRepo(root: string, rel: string): Promise<string> {
  const dir = join(root, rel);
  await mkdir(join(dir, '.git'), { recursive: true });
  return dir;
}

// Repos: root/team/app (trusted), root/x/web and root/y/web (ambiguous "web").
export async function createFixture(): Promise<Fixture> {
  const tmp = await realpath(await mkdtemp(join(tmpdir(), 'duet-cmd-')));
  const root = join(tmp, 'root');
  const claudePath = join(tmp, 'claude');
  await writeFile(claudePath, '#!/bin/sh\n');
  await chmod(claudePath, 0o755);
  const appPath = await makeRepo(root, 'team/app');
  const webPath = await makeRepo(root, 'x/web');
  await makeRepo(root, 'y/web');
  const fake = new FakeBackend();
  const jobs = new FakeBackend();
  const f: Fixture = {
    tmp,
    root,
    stateDir: join(tmp, 'state'),
    claudeJsonPath: join(tmp, 'claude.json'),
    claudePath,
    fake,
    jobs,
    appPath,
    appLabel: labelFor('root/team/app', appPath),
    webPath,
    webLabel: labelFor('root/x/web', webPath),
    ctx(overrides = {}, platform = 'darwin') {
      const cfg = defaultConfig({ roots: [root], claudePath, waitSeconds: 2, ...overrides });
      return {
        cfg,
        backend: fake,
        jobs,
        awakeMs: async () => 60 * 60 * 1000,
        self: { argv: [claudePath, claudePath], env: { HOME: tmp } },
        stateDir: f.stateDir,
        now: () => NOW,
        claudeJsonPath: f.claudeJsonPath,
        platform,
        unloadWait: { intervalMs: 1, timeoutMs: 50 },
      };
    },
    async trust(...paths) {
      const projects = Object.fromEntries(paths.map((p) => [p, { hasTrustDialogAccepted: true }]));
      await writeFile(f.claudeJsonPath, JSON.stringify({ projects }));
    },
    connectOnStart() {
      fake.onStart = (spec) => {
        void appendFile(spec.logPath, servingLine(NOW) + CONNECTED);
      };
    },
    cleanup: () => rm(tmp, { recursive: true, force: true }),
  };
  await f.trust(appPath, webPath);
  await mkdir(join(tmp, '.claude'));
  await writeFile(join(tmp, '.claude/settings.json'), ASK_SETTINGS);
  return f;
}
