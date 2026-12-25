import { strictText } from '../small-file.js';
import { parseExtension } from './extensions.js';
import type { Parsed } from './findings.js';
import { unreadable } from './findings.js';
import { fold } from './names.js';
import { parsePlugin, parseServers, parseSettings } from './settings.js';

type Parser = (file: string, text: string) => Parsed;

const PARSERS: [RegExp, Parser][] = [
  [/(^|\/)\.mcp\.json$/, parseServers],
  [/(^|\/)\.claude\/settings[^/]*\.json$/, parseSettings],
  [/(^|\/)\.claude\/[^/]+\.json$/, parsePlugin],
  [/(^|\/)(plugin|marketplace|hooks|monitors|\.lsp)\.json$/, parsePlugin],
  [/\.md$/, parseExtension],
];

// Folders that hold a plugin: any file in one can be used by its manifest.
export function pluginFolders(files: string[]): string[] {
  const roots = files.map((file) => /^(.*\/)\.claude-plugin\//.exec(fold(file))?.[1]);
  return [...new Set(roots.filter((root) => root !== undefined))];
}

// undefined for a file that Claude Code gives no role by itself, such as a script or an image.
export function parseFile(file: string, bytes: Buffer, plugins: string[]): Parsed | undefined {
  const name = fold(file);
  const inPlugin = plugins.some((folder) => name.startsWith(folder));
  const parser =
    PARSERS.find(([pattern]) => pattern.test(name))?.[1] ??
    (inPlugin && name.endsWith('.json') ? parsePlugin : undefined);
  if (parser) {
    const text = strictText(bytes);
    return text === undefined ? unreadable(file, 'not valid text') : parser(file, text);
  }
  if (!inPlugin && !/(^|\/)\.claude\/([^/]+$|workflows\/)/.test(name)) return undefined;
  return {
    findings: [{ group: 'extensions', file, detail: '(content not shown)' }],
    unchecked: [],
  };
}
