import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { main } from '../../src/cli.js';
import * as errors from '../../src/errors.js';
import { createFixture } from '../commands/fixture.js';
import type { Fixture } from '../commands/fixture.js';

let f: Fixture;
let out: string[];

beforeEach(async () => {
  f = await createFixture();
  out = [];
});
afterEach(() => f.cleanup());

async function output(...argv: string[]): Promise<string> {
  out = [];
  await main(
    argv,
    async () => f.ctx(),
    (line) => out.push(line),
  );
  return out.join('\n');
}

const SECRET_INPUTS = [
  'https://u:SECRET@github.com/o/r',
  'https://u:SEC RET@github.com/o/r',
  'https://u:SECRET%40github.com/o/r',
  'git+https://SECRET@h/x',
  'oauth2:SECRET@gitlab.com:o/r',
  'gitlab.com/o/r?private_token=SECRET',
  'https://github.com/o?token=SECRET/r',
  'https://github.com/o/r#SECRET',
  'https://u:SECRET@github.com/o/r\n',
];

const POSITIONS: [string, (input: string) => string[]][] = [
  ['as the command', (input) => [input]],
  ['as the on id', (input) => ['on', input]],
  ['as the off id', (input) => ['off', input]],
  ['as the status id', (input) => ['status', input]],
  ['as an extra argument', (input) => ['on', 'app', input]],
  ['as the --replace value', (input) => ['on', 'app', '--replace', input]],
  ['as the --depth value', (input) => ['init', '--depth', input]],
  ['as the --entry value', (input) => ['rule', '--entry', input]],
];

describe('no output ever carries a secret from the input', () => {
  for (const [where, argv] of POSITIONS) {
    test.each(SECRET_INPUTS)(`${where}: %j`, async (input) => {
      expect(await output(...argv(input))).not.toMatch(/sec ?ret/i);
      expect(await output(...argv(input), '--json')).not.toMatch(/sec ?ret/i);
    });
  }

  test('an ambiguous link with a token', async () => {
    await writeFile(
      join(f.root, 'x/web/.git/config'),
      '[remote "origin"]\n\turl = https://github.com/org/web\n',
    );
    await writeFile(
      join(f.root, 'y/web/.git/config'),
      '[remote "origin"]\n\turl = https://github.com/org/web\n',
    );
    const text = await output('on', 'https://x-access-token:SECRET@github.com/org/web/pull/1');
    expect(text).toContain('matches several repos');
    expect(text).not.toMatch(/secret/i);
  });
});

test('a failure never carries a stack trace', async () => {
  for (const argv of [['on', 'nope'], ['bogus'], ['init', '--depth', 'x']]) {
    expect(await output(...argv, '--json')).not.toMatch(/\n\s+at |\.ts:\d+/);
  }
});

describe('~/.claude.json content never reaches output', () => {
  const CANARY = 'CANARY_7f3a';
  const files = {
    valid: JSON.stringify({ oauthAccount: { token: CANARY }, projects: {} }),
    malformed: `{ "oauthAccount": "${CANARY}"`,
    'odd shape': JSON.stringify({ projects: CANARY }),
  };

  test.each(Object.entries(files))('%s file', async (_, content) => {
    await writeFile(f.claudeJsonPath, content);
    for (const argv of [['list'], ['doctor'], ['on', 'app'], ['status'], ['off', 'app']]) {
      expect(await output(...argv)).not.toContain(CANARY);
      expect(await output(...argv, '--json')).not.toContain(CANARY);
    }
  });
});

// Errors whose argument is the tool's own path, never user input, may print it as is.
// UsageError messages are built by the CLI, which redacts user values (see the table above).
const TRUSTED_ARGUMENT = new Set([
  'UsageError',
  'ConfigMissingError',
  'ConfigExistsError',
  'ConfigInvalidError',
  'OutsideRootsError',
  'LaunchctlError',
  'StillStoppingError',
  'UntrustableError',
  'TrustNotSavedError',
  'AskRuleError',
  'NotARepoError',
]);

describe('every error that takes user input redacts it', () => {
  const classes = Object.entries(errors).filter(
    ([name, value]) =>
      typeof value === 'function' &&
      value.prototype instanceof errors.DuetReachError &&
      !TRUSTED_ARGUMENT.has(name),
  ) as [string, new (...args: unknown[]) => Error][];

  test.each(classes)('%s', (_, ErrorClass) => {
    const error = new ErrorClass('https://u:SECRET@github.com/o/r?token=SECRET', ['a', 'b']);
    expect(error.message).not.toMatch(/secret/i);
  });
});
