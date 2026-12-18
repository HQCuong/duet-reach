import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { labelFor } from '../../src/backend/label.js';
import { renderPlist } from '../../src/backend/plist.js';
import type { ServiceSpec } from '../../src/backend/types.js';

const NASTY = [
  '&<>"\'',
  ']]>',
  '</string><key>Program</key><string>/bin/sh',
  '&#x41;&amp;',
  '<!-- x -->',
  'line\nbreak\ttab',
  'ünïcødé 🚀',
  '$(id) `id` ;id',
];

const LABEL_SHAPE = /^dev\.duetreach\.[a-z0-9-]*\.[0-9a-f]{8}$/;

describe('labelFor always yields a safe launchd label and file name', () => {
  test.each([...NASTY, '../../etc/passwd', 'a/../../b', '', '-', 'x'.repeat(400), 'é'.repeat(300)])(
    '%j',
    (id) => {
      const label = labelFor(id, `/p/${id}`);
      expect(label).toMatch(LABEL_SHAPE);
      expect(Buffer.byteLength(`${label}.plist`)).toBeLessThanOrEqual(255);
      expect(Buffer.byteLength(`${label}.log.1`)).toBeLessThanOrEqual(255);
    },
  );

  test('long ids that share a prefix still get different labels', () => {
    const a = 'x'.repeat(400);
    expect(labelFor(`${a}1`, '/p/1')).not.toBe(labelFor(`${a}2`, '/p/2'));
  });
});

describe.runIf(process.platform === 'darwin')('every plist field survives hostile text', () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'duet-plist-'));
  });
  afterAll(() => rm(dir, { recursive: true, force: true }));

  test.each(NASTY)('%j', async (text) => {
    const spec: ServiceSpec = {
      label: `dev.duetreach.${text}`,
      cwd: `/r/${text}`,
      argv: ['/c', text, '--name', text],
      env: { PATH: '/bin', HOME: `/h/${text}`, [`K${text}`]: text },
      logPath: `/l/${text}.log`,
    };
    const file = join(dir, 'a.plist');
    await writeFile(file, renderPlist(spec));
    execFileSync('plutil', ['-lint', file]);
    const json = JSON.parse(
      execFileSync('plutil', ['-convert', 'json', '-o', '-', file], { encoding: 'utf8' }),
    ) as Record<string, unknown>;
    expect(json).toMatchObject({
      Label: spec.label,
      ProgramArguments: spec.argv,
      WorkingDirectory: spec.cwd,
      EnvironmentVariables: spec.env,
      StandardOutPath: spec.logPath,
      StandardErrorPath: spec.logPath,
    });
    expect(Object.keys(json).sort()).toEqual(
      [
        'EnvironmentVariables',
        'KeepAlive',
        'Label',
        'ProgramArguments',
        'RunAtLoad',
        'StandardErrorPath',
        'StandardOutPath',
        'ThrottleInterval',
        'WorkingDirectory',
      ].sort(),
    );
  });
});
