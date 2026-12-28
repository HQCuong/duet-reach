import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { labelFor } from '../src/backend/label.js';
import { renderPlist } from '../src/backend/plist.js';
import type { ServiceSpec } from '../src/backend/types.js';

const SPEC: ServiceSpec = {
  label: 'dev.duetreach.a.12345678',
  cwd: '/Users/x/My Apps 2.0/a&b',
  argv: ['/c', 'remote-control', '--name', 'a&b'],
  env: { PATH: '/bin', HOME: '/Users/x' },
  logPath: '/tmp/l.log',
};

describe('labelFor', () => {
  test('is stable and collision-safe', () => {
    const label = labelFor('acme/shop/shop-portal', '/Users/x/acme/shop/shop-portal');
    expect(label).toMatch(/^dev\.duetreach\.acme-shop-shop-portal\.[0-9a-f]{8}$/);
    expect(labelFor('acme/shop/shop-portal', '/Users/x/acme/shop/shop-portal')).toBe(label);
    expect(labelFor('acme/shop/shop-portal', '/Users/y/other')).not.toBe(label);
  });

  test('lowercases and trims the slug', () => {
    expect(labelFor('_My Repo!/A.B_', '/p')).toMatch(/^dev\.duetreach\.my-repo-a-b\.[0-9a-f]{8}$/);
  });
});

describe('renderPlist', () => {
  test('a job that runs every so often is not kept running', () => {
    const xml = renderPlist({ ...SPEC, everySeconds: 300 });
    expect(xml).toContain('<key>StartInterval</key>\n  <integer>300</integer>');
    expect(xml).not.toContain('KeepAlive');
  });

  test('escapes spaces and XML specials', () => {
    const xml = renderPlist(SPEC);
    expect(xml).toContain('<string>/Users/x/My Apps 2.0/a&amp;b</string>');
    expect(xml).toContain('<string>a&amp;b</string>');
    expect(xml).toContain('<key>KeepAlive</key>\n  <true/>');
    expect(xml).toContain('<key>RunAtLoad</key>\n  <true/>');
    expect(xml).toContain('<key>ThrottleInterval</key>\n  <integer>30</integer>');
    expect(xml).not.toMatch(/&(?!amp;|lt;|gt;|quot;|apos;)/);
  });

  test('escapes < > " and \' too', () => {
    const xml = renderPlist({ ...SPEC, argv: [`<"x">'`] });
    expect(xml).toContain('<string>&lt;&quot;x&quot;&gt;&apos;</string>');
  });

  test('uses the given throttle', () => {
    expect(renderPlist(SPEC, 5)).toContain('<key>ThrottleInterval</key>\n  <integer>5</integer>');
  });

  test.runIf(process.platform === 'darwin')('passes plutil and round-trips values', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'duet-plist-'));
    try {
      const file = join(dir, 'a.plist');
      await writeFile(file, renderPlist(SPEC));
      execFileSync('plutil', ['-lint', file]);
      const json = JSON.parse(
        execFileSync('plutil', ['-convert', 'json', '-o', '-', file], { encoding: 'utf8' }),
      ) as Record<string, unknown>;
      expect(json).toEqual({
        Label: SPEC.label,
        ProgramArguments: SPEC.argv,
        WorkingDirectory: SPEC.cwd,
        EnvironmentVariables: SPEC.env,
        RunAtLoad: true,
        KeepAlive: true,
        ThrottleInterval: 30,
        StandardOutPath: SPEC.logPath,
        StandardErrorPath: SPEC.logPath,
      });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
