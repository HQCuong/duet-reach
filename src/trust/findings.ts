export const GROUPS = {
  runs: 'Commands it can run by itself',
  allows: 'Actions it allows without asking you',
  env: 'Environment variables it sets (some can run code or redirect traffic)',
  servers: 'Tool servers it can start (.mcp.json)',
  extensions: 'Skills, agents, plugins and workflows with commands or permissions of their own',
  git: 'Unusual git settings and git hooks',
  other: 'Other settings',
} as const;

export type Group = keyof typeof GROUPS;

export interface Finding {
  group: Group;
  file: string;
  detail: string;
}

// `unchecked` says why a file could not be judged; then no code is given.
export interface Parsed {
  findings: Finding[];
  unchecked: string[];
}

export const unreadable = (file: string, reason: string): Parsed => ({
  findings: [],
  unchecked: [`${file} (${reason})`],
});
