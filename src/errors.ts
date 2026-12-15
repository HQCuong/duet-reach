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

export class UnknownRepoError extends DuetReachError {
  constructor(query: string) {
    super(`No repo matches "${query}". Run "duet-reach list" to see available ids.`);
  }
}

export class AmbiguousRepoError extends DuetReachError {
  constructor(
    query: string,
    readonly matches: string[],
  ) {
    super(`"${query}" matches several repos: ${matches.join(', ')}. Use a longer id.`);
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

export class UsageError extends DuetReachError {}

export class NoUserIdError extends DuetReachError {
  constructor() {
    super('Cannot determine the current user id on this platform; duet-reach supports macOS only.');
  }
}
