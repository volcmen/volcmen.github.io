// Keeps the player's own pak files in the origin private file system, so they
// are picked once. Nothing here talks to the network.

import { USER_PAKS } from './retail-paks';

const DIRECTORY = 'quake3-retail';
/** Written last, so a half-copied set is never offered. */
const MARKER = 'complete.json';

const storageRoot = () => navigator.storage.getDirectory();

export const canRemember = () =>
  typeof navigator !== 'undefined' &&
  typeof navigator.storage?.getDirectory === 'function' &&
  typeof FileSystemFileHandle !== 'undefined' &&
  'createWritable' in FileSystemFileHandle.prototype;

export async function forgetPaks(getRoot = storageRoot): Promise<void> {
  const root = await getRoot();
  await root.removeEntry(DIRECTORY, { recursive: true }).catch((error: unknown) => {
    if ((error as Error).name !== 'NotFoundError') throw error;
  });
}

/** The saved set, or null if there is none or it is not whole. */
export async function loadPaks(getRoot = storageRoot): Promise<File[] | null> {
  try {
    const directory = await (await getRoot()).getDirectoryHandle(DIRECTORY);
    const read = async (name: string) => (await directory.getFileHandle(name)).getFile();
    const sizes = JSON.parse(await (await read(MARKER)).text()) as Record<string, number>;
    const files = await Promise.all(USER_PAKS.map(read));
    return files.every(file => file.size === sizes[file.name]) ? files : null;
  } catch {
    return null;
  }
}

export async function savePaks(
  files: File[],
  onProgress: (savedBytes: number, totalBytes: number) => void,
  getRoot = storageRoot,
): Promise<void> {
  const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
  let savedBytes = 0;
  try {
    const directory = await (await getRoot()).getDirectoryHandle(DIRECTORY, { create: true });
    await directory.removeEntry(MARKER).catch(() => undefined);
    const sizes: Record<string, number> = {};
    for (const file of files) {
      const name = file.name.toLowerCase();
      const handle = await directory.getFileHandle(name, { create: true });
      const counter = new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          savedBytes += chunk.byteLength;
          onProgress(savedBytes, totalBytes);
          controller.enqueue(chunk);
        },
      });
      // pak0 is about 480 MB, so it is streamed and never held in memory.
      await file
        .stream()
        .pipeThrough(counter)
        .pipeTo((await handle.createWritable()) as WritableStream<Uint8Array>);
      sizes[name] = file.size;
    }
    const marker = await (await directory.getFileHandle(MARKER, { create: true })).createWritable();
    await marker.write(JSON.stringify(sizes));
    await marker.close();
  } catch (error) {
    await forgetPaks(getRoot).catch(() => undefined);
    throw error;
  }
}

export function storageProblem(error: unknown): string {
  return (error as Error).name === 'QuotaExceededError'
    ? 'There is not enough free space to keep the files. Nothing was saved. Free some disk space, or pick the files again next time.'
    : 'This browser would not store the files. Private windows often do not allow it. You can still play, but you will have to pick the files again next time.';
}
