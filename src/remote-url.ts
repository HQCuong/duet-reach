const LINK_PREFIXES = ['https://', 'http://', 'ssh://', 'git@', 'github.com/', 'www.github.com/'];
const HOST_ALIASES: Record<string, string> = { 'ssh.github.com': 'github.com' };

// scheme? user@? host :port? then ":" or "/" then owner/repo, ignoring anything after.
const REPO_ADDRESS =
  /^(?:[a-z+]+:\/\/)?(?:[^@/\s]+@)?([^/:\s]+)(?::\d+)?[:/]([^/\s@]+)\/([^/\s#?@]+)/i;

export function isLink(query: string): boolean {
  const lower = query.toLowerCase();
  return LINK_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

// "host/owner/repo" in lower case, from a web link or a git remote address.
export function repoKey(input: string): string | undefined {
  const match = REPO_ADDRESS.exec(input.trim());
  if (!match) return undefined;
  const [, host, owner, repo] = match as unknown as [string, string, string, string];
  const name = repo.replace(/\.git$/i, '');
  if (name === '') return undefined;
  const bare = host.toLowerCase().replace(/^www\./, '');
  return `${HOST_ALIASES[bare] ?? bare}/${owner}/${name}`.toLowerCase();
}
