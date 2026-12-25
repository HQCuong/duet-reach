import { basename } from 'node:path';
import type { Finding } from './findings.js';

const PLUGIN_FILES = new Set(['plugin.json', 'marketplace.json', 'hooks.json']);
const MARKS: [RegExp, string][] = [
  [/^\s*["']?hooks["']?\s*:/m, 'hooks'],
  [/^\s*["']?mcpServers["']?\s*:/m, 'tool servers'],
  [/^\s*["']?(allowed-tools|permissionMode)["']?\s*:/m, 'permissions'],
  [/!`|^\s*(```|~~~)!/m, 'shell lines'],
];

// Skills, agents and commands can carry hooks, permissions and shell lines of their own.
export function extensionFindings(file: string, text: string): Finding[] {
  if (PLUGIN_FILES.has(basename(file).toLowerCase())) {
    return [{ group: 'extensions', file, detail: 'plugin file' }];
  }
  if (!/\.md$/i.test(file)) return [];
  const marks = MARKS.filter(([pattern]) => pattern.test(text)).map(([, name]) => name);
  return marks.length > 0 ? [{ group: 'extensions', file, detail: marks.join(', ') }] : [];
}
