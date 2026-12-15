const SIGNALS = ['SIGINT', 'SIGTERM'] as const;
type Signal = (typeof SIGNALS)[number];

// Shell convention: 128 + the signal number.
const EXIT_CODES: Record<Signal, number> = { SIGINT: 130, SIGTERM: 143 };

export interface SignalSource {
  on(signal: Signal, listener: () => void): unknown;
  off(signal: Signal, listener: () => void): unknown;
}

export interface InterruptDeps {
  signals: SignalSource;
  exit: (code: number) => void;
}

const processDeps: InterruptDeps = { signals: process, exit: (code) => process.exit(code) };

// A Ctrl-C or kill during `work` runs `cleanup` before exiting, so nothing is left running that
// no one is waiting for. Handlers exist only while `work` runs.
export async function whileInterruptible<T>(
  work: () => Promise<T>,
  cleanup: () => Promise<unknown>,
  deps: InterruptDeps = processDeps,
): Promise<T> {
  let interrupted = false;
  const handlers = SIGNALS.map((signal) => {
    const handler = () => {
      if (interrupted) return;
      interrupted = true;
      void cleanup()
        .catch(() => undefined)
        .then(() => deps.exit(EXIT_CODES[signal]));
    };
    deps.signals.on(signal, handler);
    return { signal, handler };
  });
  try {
    return await work();
  } finally {
    for (const { signal, handler } of handlers) deps.signals.off(signal, handler);
  }
}
