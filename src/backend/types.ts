export interface ServiceSpec {
  label: string;
  cwd: string;
  argv: string[];
  env: Record<string, string>;
  logPath: string;
  // Runs and exits every so often, instead of being kept running.
  everySeconds?: number;
}

export interface ServiceStatus {
  loaded: boolean;
  pid?: number;
  runs?: number;
  lastExit?: number | string;
}

export interface Backend {
  start(spec: ServiceSpec): Promise<void>;
  stop(label: string): Promise<void>;
  // Ends exactly the process that was looked at, so a server that has replaced it is never hit. Its
  // job stays loaded, and launchd starts it again, over and over if it has to.
  restart(pid: number): Promise<void>;
  status(label: string): Promise<ServiceStatus>;
  // undefined when it cannot be told.
  hasChild(pid: number): Promise<boolean | undefined>;
  listManaged(): Promise<string[]>;
}
