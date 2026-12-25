export const GROUPS = {
  runs: 'Commands it can run by itself',
  allows: 'Actions it allows without asking you',
  servers: 'Tool servers it can start (.mcp.json)',
  extensions: 'Skills, agents and plugins with commands or permissions of their own',
  git: 'Unusual git settings',
  other: 'Other settings',
} as const;

export type Group = keyof typeof GROUPS;

export interface Finding {
  group: Group;
  file: string;
  detail: string;
}
