import { EventEmitter } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { describe, expect, test, vi } from 'vitest';
import { whileInterruptible } from '../../src/commands/interrupt.js';

function harness() {
  const signals = new EventEmitter();
  const exit = vi.fn();
  const cleanup = vi.fn(async () => {});
  let finish: (value: string) => void = () => {};
  const work = () =>
    new Promise<string>((resolve) => {
      finish = resolve;
    });
  const run = whileInterruptible(work, cleanup, { signals, exit });
  return { signals, exit, cleanup, run, finish: (value: string) => finish(value) };
}

describe('whileInterruptible', () => {
  test.each([
    ['SIGINT', 130],
    ['SIGTERM', 143],
  ])('%s during the work runs cleanup, then exits %i', async (signal, code) => {
    const h = harness();
    h.signals.emit(signal);
    await sleep(0);
    expect(h.cleanup).toHaveBeenCalledOnce();
    expect(h.exit).toHaveBeenCalledWith(code);
  });

  test('cleanup runs once even when signals repeat', async () => {
    const h = harness();
    h.signals.emit('SIGINT');
    h.signals.emit('SIGTERM');
    await sleep(0);
    expect(h.cleanup).toHaveBeenCalledOnce();
    expect(h.exit).toHaveBeenCalledOnce();
  });

  test('a failing cleanup still exits non-zero', async () => {
    const h = harness();
    h.cleanup.mockRejectedValueOnce(new Error('bootout broke'));
    h.signals.emit('SIGINT');
    await sleep(0);
    expect(h.exit).toHaveBeenCalledWith(130);
  });

  test('returns the work result and removes its handlers afterwards', async () => {
    const h = harness();
    h.finish('done');
    expect(await h.run).toBe('done');
    expect(h.signals.listenerCount('SIGINT')).toBe(0);
    expect(h.signals.listenerCount('SIGTERM')).toBe(0);
    h.signals.emit('SIGINT');
    await sleep(0);
    expect(h.cleanup).not.toHaveBeenCalled();
    expect(h.exit).not.toHaveBeenCalled();
  });

  test('removes its handlers when the work fails', async () => {
    const signals = new EventEmitter();
    const failing = whileInterruptible(() => Promise.reject(new Error('x')), vi.fn(), {
      signals,
      exit: vi.fn(),
    });
    await expect(failing).rejects.toThrow('x');
    expect(signals.listenerCount('SIGINT')).toBe(0);
  });
});
