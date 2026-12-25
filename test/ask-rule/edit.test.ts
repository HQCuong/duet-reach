import { describe, expect, test } from 'vitest';
import { ASK_RULE, createdWith, withRule, withoutRule } from '../../src/ask-rule/edit.js';

const RULE = JSON.stringify(ASK_RULE);

// Each text must come back exactly as it was once the rule is added and removed again.
const LAYOUTS: Record<string, string> = {
  'no permissions': '{\n  "model": "x"\n}\n',
  'no ask list': '{\n  "permissions": {\n    "allow": [\n      "Read"\n    ]\n  },\n  "a": 1\n}',
  'an ask list, one item a line':
    '{\n  "permissions": {\n    "ask": [\n      "Bash(rm *)"\n    ]\n  }\n}\n',
  'an ask list on one line':
    '{ "permissions": { "ask": ["Bash(rm *)", "X"], "deny": [] }, "b": {} }',
  tabs: '{\n\t"permissions": {\n\t\t"deny": ["a"]\n\t}\n}\n',
  minified: '{"a":{"permissions":{"ask":[]}},"permissions":{"allow":["x"]}}',
  'Windows line ends':
    '{\r\n  "permissions": {\r\n    "ask": [\r\n      "a"\r\n    ]\r\n  }\r\n}\r\n',
  'Windows line ends, no ask list': '{\r\n  "permissions": {\r\n    "allow": []\r\n  }\r\n}\r\n',
  'odd strings and numbers':
    '{\n  "a]},:\\"": "{[\\\\",\n  "n": 12345678901234567890,\n  "e": 1.0,\n  "permissions": {"allow": ["[,]"]}\n}',
};

describe('the ask rule', () => {
  test.each(Object.entries(LAYOUTS))('is added and removed cleanly: %s', (_, text) => {
    const added = withRule(text) ?? '';
    expect(added.split(RULE)).toHaveLength(2);
    expect(added.replace(/\s/g, '').length).toBeGreaterThan(text.replace(/\s/g, '').length);
    expect(withRule(added)).toBe(added);
    if (text.includes('\r\n')) expect(added).not.toMatch(/[^\r]\n/);
    expect(withoutRule(added, createdWith(text))).toBe(text);
  });

  test('is laid out like the rest', () => {
    expect(withRule(LAYOUTS['no ask list'] ?? '')).toBe(
      `{\n  "permissions": {\n    "allow": [\n      "Read"\n    ],\n    "ask": [\n      ${RULE}\n    ]\n  },\n  "a": 1\n}`,
    );
    expect(withRule('{}')).toBe(
      `{\n  "permissions": {\n    "ask": [\n      ${RULE}\n    ]\n  }\n}\n`,
    );
  });

  test('is removed from any place in the list, and only it', () => {
    for (const list of [`${RULE}, "a", "b"`, `"a", ${RULE}, "b"`, `"a", "b", ${RULE}`]) {
      const after = withoutRule(`{"permissions": {"ask": [${list}]}}`, 'nothing') ?? '';
      expect(after).toBe('{"permissions": {"ask": ["a", "b"]}}');
    }
  });

  test('goes into the group that counts when a key is repeated', () => {
    const text = '{"permissions": {"ask": ["old"]}, "permissions": {"ask": ["new"]}}';
    expect(withRule(text)).toBe(
      `{"permissions": {"ask": ["old"]}, "permissions": {"ask": ["new",${RULE}]}}`,
    );
  });

  test.each([
    '',
    'x',
    '[]',
    'null',
    '{"a":1,}',
    '{ // c\n}',
    '\uFEFF{}',
    '{"permissions":[]}',
    '{"permissions":null}',
    '{"permissions":{"ask":"x"}}',
    '{"permissions":{"ask":null}}',
  ])('refuses %j', (text) => {
    expect(withRule(text)).toBeUndefined();
    expect(withoutRule(text, 'nothing')).toBeUndefined();
  });
});
