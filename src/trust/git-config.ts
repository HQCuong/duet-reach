const HEADER = /^[ \t]*\[([A-Za-z0-9.-]+)(?:[ \t]+"([^"\\]*)")?\]/;
const ENTRY = /^[ \t]*([A-Za-z][A-Za-z0-9-]*)[ \t]*(?:=([^\r]*))?$/;
const SKIPPABLE = /^[ \t]*(?:[#;].*)?$/;

export interface GitEntry {
  section: string;
  key: string;
  // section.key, without the subsection
  name: string;
  subsection: string;
  value: string;
}

// undefined when a line is anything but a plain header, setting or comment: git's own rules for
// the rest (continued lines, escapes) could make it mean something else than it looks.
export function gitEntries(config: string): GitEntry[] | undefined {
  const entries: GitEntry[] = [];
  let section = '';
  let subsection = '';
  for (const line of config.split(/\r?\n/)) {
    const header = HEADER.exec(line);
    if (header) {
      section = (header[1] ?? '').toLowerCase();
      subsection = header[2] ?? '';
    }
    // git accepts a setting on the same line as its section header.
    const rest = header ? line.slice(header[0].length) : line;
    if (SKIPPABLE.test(rest)) continue;
    const entry = ENTRY.exec(rest);
    if (!entry || rest.endsWith('\\')) return undefined;
    const value = (entry[2] ?? '').trim().replace(/^"(.*)"$/, '$1');
    const key = (entry[1] ?? '').toLowerCase();
    entries.push({ section, key, name: `${section}.${key}`, subsection, value });
  }
  return entries;
}
