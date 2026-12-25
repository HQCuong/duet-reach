import { join } from 'node:path';
import { readSmallFile } from './small-file.js';

const SECTION = /^\s*\[([^\]]+)\]/;
// A quoted value, or an unquoted one that ends at whitespace or an inline comment.
const URL_LINE = /^\s*url\s*=\s*(?:"([^"]+)"|([^\s#;]+))/i;
export const MAX_CONFIG_BYTES = 1024 * 1024;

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

export async function readRemotes(repoPath: string): Promise<string[]> {
  const config = await readSmallFile(join(repoPath, '.git', 'config'), MAX_CONFIG_BYTES);
  return config === undefined ? [] : remoteUrls(config);
}
