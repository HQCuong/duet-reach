import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';

const SECTION = /^\s*\[([^\]]+)\]/;
const URL_LINE = /^\s*url\s*=\s*"?(.+?)"?\s*$/;

export function remoteUrls(config: string): string[] {
  const urls: string[] = [];
  let inRemote = false;
  for (const line of config.split('\n')) {
    const section = SECTION.exec(line);
    if (section) {
      inRemote = /^remote\s+"/.test(section[1] ?? '');
      continue;
    }
    const url = inRemote ? URL_LINE.exec(line) : null;
    if (url?.[1]) urls.push(url[1]);
  }
  return urls;
}

// Only a regular file is read, so a FIFO or device in place of the config cannot hang the lookup.
export async function readRemotes(repoPath: string): Promise<string[]> {
  const file = join(repoPath, '.git', 'config');
  try {
    if (!(await stat(file)).isFile()) return [];
    return remoteUrls(await readFile(file, 'utf8'));
  } catch {
    return [];
  }
}
