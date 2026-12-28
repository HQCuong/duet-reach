import { join } from 'node:path';

export function plistDir(stateDir: string): string {
  return join(stateDir, 'plists');
}

export function logsDir(stateDir: string): string {
  return join(stateDir, 'logs');
}

export function logPath(stateDir: string, label: string): string {
  return join(logsDir(stateDir), `${label}.log`);
}

export function jobsDir(stateDir: string): string {
  return join(stateDir, 'jobs');
}

export function reconnectDir(stateDir: string): string {
  return join(stateDir, 'reconnect');
}

export function reconnectLogPath(stateDir: string): string {
  return join(logsDir(stateDir), 'reconnect.log');
}

export function servicesDir(stateDir: string): string {
  return join(stateDir, 'services');
}

export function sidecarPath(stateDir: string, label: string): string {
  return join(servicesDir(stateDir), `${label}.json`);
}
