import { isDeepStrictEqual } from 'node:util';
import { jsonSpans } from './json-spans.js';
import type { Item, Node } from './json-spans.js';

export const ASK_RULE = 'Bash(*trust-confirm*)';

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

interface Settings {
  data: Json;
  permissions?: Json;
  ask?: unknown[];
}

// undefined when the file is not laid out as Claude Code's settings are.
export function readSettings(text: string): Settings | undefined {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!isObject(data)) return undefined;
  const { permissions } = data;
  if (permissions === undefined) return { data };
  if (!isObject(permissions)) return undefined;
  const { ask } = permissions;
  if (ask === undefined) return { data, permissions };
  return Array.isArray(ask) ? { data, permissions, ask: ask as unknown[] } : undefined;
}

// What has to be created around the rule, and so may be removed with it.
export type Created = 'nothing' | 'ask' | 'permissions';

export function createdWith(text: string): Created {
  const { permissions, ask } = readSettings(text) ?? {};
  if (!permissions) return 'permissions';
  return ask ? 'nothing' : 'ask';
}

const member = (node: Node, key: string) => node.items.filter((item) => item.key === key).at(-1);

function indentOf(text: string): string {
  return /^[ \t]+(?=")/m.exec(text)?.[0] ?? '  ';
}

// The new item takes the line break and indent of the item before it.
function append(text: string, node: Node, entry: string): string {
  const last = node.items.at(-1);
  if (!last) return `${text.slice(0, node.start + 1)}${entry}${text.slice(node.end - 1)}`;
  const gap = /\s*$/.exec(text.slice(0, last.start))?.[0] ?? '';
  return `${text.slice(0, last.end)},${gap}${entry}${text.slice(last.end)}`;
}

function entryAt(text: string, node: Node, key: string, value: unknown): string {
  const first = node.items[0];
  const own = first ? (/\n([ \t]*)$/.exec(text.slice(0, first.start))?.[1] ?? '') : '';
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = JSON.stringify(value, null, indentOf(text)).replaceAll('\n', `${eol}${own}`);
  return `${JSON.stringify(key)}: ${lines}`;
}

function cut(text: string, node: Node, item: Item): string {
  const i = node.items.indexOf(item);
  const before = node.items[i - 1];
  const after = node.items[i + 1];
  if (before) return text.slice(0, before.end) + text.slice(item.end);
  if (after) return text.slice(0, item.start) + text.slice(after.start);
  return text.slice(0, node.start + 1) + text.slice(node.end - 1);
}

// Edits the text itself, so the rest keeps its layout, then checks that only the rule changed.
export function withRule(text: string): string | undefined {
  const settings = readSettings(text);
  if (!settings) return undefined;
  const { data, permissions, ask } = settings;
  if (ask?.includes(ASK_RULE)) return text;
  const root = jsonSpans(text);
  const rights = member(root, 'permissions')?.value;
  const list = rights && member(rights, 'ask')?.value;
  let after: string;
  if (list) after = append(text, list, JSON.stringify(ASK_RULE));
  else if (rights) after = append(text, rights, entryAt(text, rights, 'ask', [ASK_RULE]));
  else if (root.items.length === 0) {
    after = `${JSON.stringify({ permissions: { ask: [ASK_RULE] } }, null, 2)}\n`;
  } else after = append(text, root, entryAt(text, root, 'permissions', { ask: [ASK_RULE] }));
  const wanted = { ...data, permissions: { ...permissions, ask: [...(ask ?? []), ASK_RULE] } };
  return isDeepStrictEqual(readSettings(after)?.data, wanted) ? after : undefined;
}

export function withoutRule(text: string, created: Created): string | undefined {
  const settings = readSettings(text);
  if (!settings) return undefined;
  const { data, permissions, ask } = settings;
  if (!ask?.includes(ASK_RULE)) return text;
  const index = ask.indexOf(ASK_RULE);
  const root = jsonSpans(text);
  const rightsItem = member(root, 'permissions');
  const askItem = rightsItem && member(rightsItem.value, 'ask');
  const rule = askItem?.value.items[index];
  if (!rightsItem || !askItem || !rule) return undefined;
  const left = ask.filter((_, i) => i !== index);
  let after: string;
  let wanted: Json;
  if (left.length > 0 || created === 'nothing') {
    after = cut(text, askItem.value, rule);
    wanted = { ...data, permissions: { ...permissions, ask: left } };
  } else if (created === 'permissions' && rightsItem.value.items.length === 1) {
    after = cut(text, root, rightsItem);
    const { permissions: _, ...rest } = data;
    wanted = rest;
  } else {
    after = cut(text, rightsItem.value, askItem);
    const { ask: _, ...others } = permissions ?? {};
    wanted = { ...data, permissions: others };
  }
  return isDeepStrictEqual(readSettings(after)?.data, wanted) ? after : undefined;
}
