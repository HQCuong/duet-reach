export class DuetReachError extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

export class ConfigMissingError extends DuetReachError {
  constructor(path: string) {
    super(`Config not found at ${path}. Run "duet-reach init" first.`);
  }
}

// Masks userinfo (through the last "@", plain or %40) and any query or fragment, where tokens
// also travel, so user input is never echoed with a credential.
export function redactCredentials(text: string): string {
  return text.replace(/^[\s\S]*(?:@|%40)/i, '***@').replace(/[?#][\s\S]*$/, '?***');
}

export class UnknownRepoError extends DuetReachError {
  constructor(query: string) {
    super(
      `No repo matches "${redactCredentials(query)}". Run "duet-reach list" to see available ids.`,
    );
  }
}

// Takes the folder's own id and path, never what was typed.
export class NotARepoError extends DuetReachError {
  constructor(id: string, path: string) {
    super(
      `${id} is a folder, but not a git repo yet (${path}). Run "git init" in it, then try again.`,
    );
  }
}

// Takes the normalised key, never the raw link; a key a malformed link could have filled with a
// credential is left out.
export class NoRemoteMatchError extends DuetReachError {
  constructor(key?: string) {
    const what =
      key && redactCredentials(key) === key ? `${key} as a remote` : 'a remote matching that link';
    super(`No repo under your roots has ${what}. Run "duet-reach list" to see available ids.`);
  }
}

export class AmbiguousRepoError extends DuetReachError {
  constructor(
    query: string,
    readonly matches: string[],
  ) {
    super(
      `"${redactCredentials(query)}" matches several repos: ${matches.join(', ')}. Use a longer id.`,
    );
  }
}

export class OutsideRootsError extends DuetReachError {
  constructor(path: string) {
    super(`${path} is outside the configured roots.`);
  }
}

export class LaunchctlError extends DuetReachError {
  constructor(
    action: string,
    readonly code: number,
    readonly stderr: string,
  ) {
    super(`launchctl ${action} failed (exit ${code}): ${stderr.trim()}`);
  }
}

export class StillStoppingError extends DuetReachError {
  constructor(label: string, seconds: number) {
    super(`${label} is still stopping after ${seconds} s; launchd has not unloaded it yet.`);
  }
}

export class UntrustableError extends DuetReachError {
  constructor(id: string, reason: string) {
    super(`duet-reach cannot trust ${id}: ${reason}.`);
  }
}

export class TrustNotSavedError extends DuetReachError {
  constructor(reason: string) {
    super(
      `Could not save the trust in ~/.claude.json: ${reason}. Try again, or run \`claude\` in the repo and accept its prompt.`,
    );
  }
}

export class AskRuleError extends DuetReachError {
  constructor(file: string, reason: string) {
    super(
      `Could not change ${file}: ${reason}. Look for "Bash(*trust-confirm*)" under permissions.ask there, and add or remove it by hand.`,
    );
  }
}

export class UsageError extends DuetReachError {}

export class NoUserIdError extends DuetReachError {
  constructor() {
    super('Cannot determine the current user id on this platform; duet-reach supports macOS only.');
  }
}

export class ClaudeNotFoundError extends DuetReachError {
  constructor() {
    super('Could not find "claude" on your PATH. Install Claude Code, then run init again.');
  }
}

export class NoRootsError extends DuetReachError {
  constructor() {
    super('No roots given. Pass --root <dir> (repeatable) to say where your repos live.');
  }
}

export class ConfigExistsError extends DuetReachError {
  constructor(path: string) {
    super(`Config already exists at ${path}. Pass --yes to overwrite it.`);
  }
}

export class HomeMissingError extends DuetReachError {
  constructor() {
    super('HOME is not set, so the server environment cannot be configured.');
  }
}

export class ConfigInvalidError extends DuetReachError {
  constructor(detail: string) {
    super(`Invalid config: ${detail}`);
  }
}
