const MAX_DEPTH = 40;
const MAX_LEAVES = 2000;

export interface Leaf {
  path: string[];
  value: string;
}

export function parseObject(text: string): object | undefined {
  try {
    const data: unknown = JSON.parse(text);
    return typeof data === 'object' && data !== null && !Array.isArray(data) ? data : undefined;
  } catch {
    return undefined;
  }
}

// Every value with its path, or undefined when there is too much to show.
export function jsonLeaves(data: object): Leaf[] | undefined {
  const leaves: Leaf[] = [];
  const visit = (value: unknown, path: string[]): boolean => {
    if (path.length > MAX_DEPTH || leaves.length > MAX_LEAVES) return false;
    if (typeof value !== 'object' || value === null) {
      leaves.push({ path, value: String(value) });
      return true;
    }
    const entries = Object.entries(value);
    if (entries.length === 0) leaves.push({ path, value: Array.isArray(value) ? '[]' : '{}' });
    return entries.every(([key, child]) => visit(child, [...path, key]));
  };
  return visit(data, []) ? leaves : undefined;
}

export function pathText(path: string[]): string {
  return path.map((key) => (/^[\w$-]+$/.test(key) ? key : JSON.stringify(key))).join('.');
}
