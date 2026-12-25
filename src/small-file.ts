import { constants } from 'node:fs';
import { open } from 'node:fs/promises';

// Only a regular, small file is read, so a FIFO or device in its place cannot hang the caller.
// Opened non-blocking and checked through the same handle, so it cannot be swapped between the
// check and the read.
export async function readSmallBytes(path: string, maxBytes: number): Promise<Buffer | undefined> {
  try {
    const handle = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
    try {
      const info = await handle.stat();
      if (!info.isFile() || info.size > maxBytes) return undefined;
      return await handle.readFile();
    } finally {
      await handle.close();
    }
  } catch {
    return undefined;
  }
}

export async function readSmallFile(path: string, maxBytes: number): Promise<string | undefined> {
  return (await readSmallBytes(path, maxBytes))?.toString('utf8');
}

// undefined for broken text, so two different files never read the same.
export function strictText(bytes: Uint8Array): string | undefined {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return undefined;
  }
}
