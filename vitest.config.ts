import { defineConfig } from 'vitest/config';

export default defineConfig({
  // forks, not threads: some tests change the process umask.
  test: { include: ['test/**/*.test.ts'], pool: 'forks' },
});
