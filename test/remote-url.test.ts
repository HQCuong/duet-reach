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
  ])('%s -> %s', (input, key) => {
    expect(repoKey(input)).toBe(key);
  });

  test.each(['https://github.com/only-owner', 'git@github.com:', 'not a url', ''])(
    '%j has no key',
    (input) => {
      expect(repoKey(input)).toBeUndefined();
    },
  );
});

describe('isLink', () => {
  test.each([
    'https://github.com/a/b',
    'http://github.com/a/b',
    'ssh://git@github.com/a/b',
    'git@github.com:a/b.git',
    'github.com/a/b',
  ])('%s is a link', (input) => {
    expect(isLink(input)).toBe(true);
  });

  test.each(['app', 'root/team/app', 'my.site/app', 'github'])('%s is an id', (input) => {
    expect(isLink(input)).toBe(false);
  });
});
