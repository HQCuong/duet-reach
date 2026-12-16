import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';

const SECTION = /^\s*\[([^\]]+)\]/;
// A quoted value, or an unquoted one that ends at whitespace or an inline comment.
const URL_LINE = /^\s*url\s*=\s*(?:"([^"]+)"|([^\s#;]+))/i;
const MAX_CONFIG_BYTES = 1024 * 1024;

export function remoteUrls(config: string): string[] {
  const urls: string[] = [];
  let inRemote = false;
  for (const line of config.split('\n')) {
    const section = SECTION.exec(line);
    if (section) {
      inRemote = /^remote\s+"/i.test(section[1] ?? '');
      continue;
    }
    const url = inRemote ? URL_LINE.exec(line) : null;
    const value = url?.[1] ?? url?.[2];
    if (value) urls.push(value);
  }
  return urls;
}

// Only a regular, small file is read, so a FIFO or device in place of the config cannot hang the
// lookup.
export async function readRemotes(repoPath: string): Promise<string[]> {
  const file = join(repoPath, '.git', 'config');
  try {
    const info = await stat(file);
    if (!info.isFile() || info.size > MAX_CONFIG_BYTES) return [];
    return remoteUrls(await readFile(file, 'utf8'));
  } catch {
    return [];
  }
}
