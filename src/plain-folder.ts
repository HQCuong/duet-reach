import { readMarker, subdirectories, tryRealpath } from './discover.js';
import type { Repo } from './discover.js';
import { repoId } from './repo-id.js';

export interface PlainFolder {
  id: string;
  path: string;
}

async function foldersUnder(root: string, dir: string, depth: number): Promise<PlainFolder[]> {
  if (depth < 1) return [];
  const found: PlainFolder[] = [];
  for (const path of await subdirectories(dir)) {
    if (await readMarker(path)) continue;
    found.push({ id: repoId(root, path), path }, ...(await foldersUnder(root, path, depth - 1)));
  }
  return found;
}

// The one folder a query names that is not a git repo yet. A folder that only groups repos does
// not count: it is not a project waiting for `git init`.
export async function findPlainFolder(
  query: string,
  { roots, depth }: { roots: string[]; depth: number },
  repos: Repo[],
): Promise<PlainFolder | undefined> {
  const real = (await Promise.all(roots.map(tryRealpath))).filter((root) => root !== undefined);
  const all: PlainFolder[] = [];
  for (const root of new Set(real)) {
    // Inside a root that is itself a repo, every folder already belongs to that repo.
    if (!(await readMarker(root))) all.push(...(await foldersUnder(root, root, depth)));
  }
  const projects = all.filter(
    ({ path }) => !repos.some((repo) => repo.path.startsWith(`${path}/`)),
  );
  const exact = projects.filter(({ id }) => id === query);
  const matches = exact.length > 0 ? exact : projects.filter(({ id }) => id.endsWith(`/${query}`));
  return new Set(matches.map(({ path }) => path)).size === 1 ? matches[0] : undefined;
}
