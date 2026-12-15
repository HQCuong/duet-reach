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
