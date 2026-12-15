import { execFile } from 'node:child_process';

export interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

export interface Runner {
  run(cmd: string, args: string[]): Promise<RunResult>;
}

export const realRunner: Runner = {
  run(cmd, args) {
    return new Promise((resolve, reject) => {
      execFile(cmd, args, { encoding: 'utf8' }, (error, stdout, stderr) => {
        if (error && typeof error.code !== 'number') return reject(error);
        resolve({ code: error ? Number(error.code) : 0, stdout, stderr });
      });
    });
  },
};
