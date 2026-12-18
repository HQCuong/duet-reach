import { describe, expect, test } from 'vitest';
import { isLink, repoKey } from '../src/remote-url.js';

describe('repoKey', () => {
  test.each([
    ['https://github.com/HQCuong/duet-reach', 'github.com/hqcuong/duet-reach'],
    ['https://github.com/HQCuong/duet-reach/pull/12', 'github.com/hqcuong/duet-reach'],
    [
      'https://github.com/example-org/helpdesk/issues/468#issuecomment-1',
      'github.com/example-org/helpdesk',
    ],
    ['http://github.com/a/b.git', 'github.com/a/b'],
    ['git@github.com:example-org/helpdesk.git', 'github.com/example-org/helpdesk'],
    ['ssh://git@github.com:22/a/b.git', 'github.com/a/b'],
    ['github.com/a/b', 'github.com/a/b'],
    ['https://user@gitlab.example.com/team/app', 'gitlab.example.com/team/app'],
    ['https://www.github.com/a/b', 'github.com/a/b'],
    ['ssh://git@ssh.github.com:443/a/b.git', 'github.com/a/b'],
    ['https://user:token@github.com/a/b', 'github.com/a/b'],
    ['https://user:p@SECRET@github.com/o/r', 'github.com/o/r'],
    ['oauth2:SECRET@gitlab.com:o/r', 'gitlab.com/o/r'],
    ['https://github.com/o/r/blob/main/a@b.md', 'github.com/o/r'],
    ['https://github.com/o/r/tree/v1@2', 'github.com/o/r'],
    ['https://github.com/o/r/tree/main/packages/@scope/pkg/src', 'github.com/o/r'],
    ['https://github.com/good/repo/tree/x@github.com/evil/repo', 'github.com/good/repo'],
  ])('%s -> %s', (input, key) => {
    expect(repoKey(input)).toBe(key);
  });

  test.each([
    'https://user:secret@github.com/only',
    'https://github.com/only-owner',
    'https://github.com/o?x/r',
    'https://github.com/o#x/r',
    'git@github.com:',
    'not a url',
    '',
  ])('%j has no key', (input) => {
    expect(repoKey(input)).toBeUndefined();
  });
});

describe('isLink', () => {
  test.each([
    'https://github.com/a/b',
    'http://github.com/a/b',
    'ssh://git@github.com/a/b',
    'git@github.com:a/b.git',
    'github.com/a/b',
    'www.github.com/a/b',
  ])('%s is a link', (input) => {
    expect(isLink(input)).toBe(true);
  });

  test.each(['app', 'root/team/app', 'my.site/app', 'github'])('%s is an id', (input) => {
    expect(isLink(input)).toBe(false);
  });
});
