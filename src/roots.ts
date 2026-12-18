import { basename, isAbsolute } from 'node:path';
import { ConfigInvalidError } from './errors.js';
import { hasUnsafeText } from './unsafe-text.js';

function sameNameRoots(roots: string[]): [string, string] | undefined {
  const byName = new Map<string, string>();
  for (const root of new Set(roots)) {
    const other = byName.get(basename(root));
    if (other !== undefined) return [other, root];
    byName.set(basename(root), root);
  }
  return undefined;
}

// A repo id starts with its root's folder name, so two roots with the same name give clashing ids.
export function validateRoots(roots: string[]): void {
  const relative = roots.find((root) => !isAbsolute(root));
  if (relative !== undefined) {
    throw new ConfigInvalidError(`root "${relative}" is not an absolute path.`);
  }
  const unsafe = roots.find(hasUnsafeText);
  if (unsafe !== undefined) {
    throw new ConfigInvalidError(`root ${JSON.stringify(unsafe)} holds a control character.`);
  }
  const clash = sameNameRoots(roots);
  if (clash) {
    const [first, second] = clash;
    throw new ConfigInvalidError(
      `roots ${first} and ${second} share the folder name "${basename(first)}", so their repo ids would clash.`,
    );
  }
}
