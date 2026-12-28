import type { Runner } from '../runner.js';

// Not pgrep: it leaves out its own ancestors, so asked from inside a session it would say that the
// session's server has no child process.
const PS = '/bin/ps';

function parsePairs(stdout: string): [pid: number, parent: number][] {
  return stdout.split('\n').flatMap((line): [number, number][] => {
    const match = /^\s*(\d+)\s+(\d+)\s*$/.exec(line);
    return match ? [[Number(match[1]), Number(match[2])]] : [];
  });
}

// undefined unless the list surely is complete: it must hold both the server and this process.
export async function hasChildProcess(
  runner: Runner,
  pid: number,
  self = process.pid,
): Promise<boolean | undefined> {
  const { code, stdout } = await runner.run(PS, ['-axo', 'pid=,ppid=']);
  if (code !== 0) return undefined;
  const pairs = parsePairs(stdout);
  const listed = (wanted: number) => pairs.some(([id]) => id === wanted);
  if (!listed(pid) || !listed(self)) return undefined;
  return pairs.some(([, parent]) => parent === pid);
}
