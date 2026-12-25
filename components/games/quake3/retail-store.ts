// Keeps game files the player has picked in the origin private file system, so
// they are picked once. Nothing here talks to the network.

import { RETAIL_NAMES } from './retail-paks';

/** A directory and the files that may be kept in it. */
export interface FileSet {
  directory: string;
  names: string[];
}

export const RETAIL_SET: FileSet = { directory: 'quake3-retail', names: RETAIL_NAMES };
export const DEMO_SET: FileSet = { directory: 'quake3-demo', names: ['pak0.pk3', 'license.txt'] };
/** Lists the whole files. Written last, so a half-copied one is never offered. */
const MARKER = 'complete.json';

const storageRoot = () => navigator.storage.getDirectory();

export const canRemember = () =>
  typeof navigator !== 'undefined' &&
  typeof navigator.storage?.getDirectory === 'function' &&
  typeof FileSystemFileHandle !== 'undefined' &&
  'createWritable' in FileSystemFileHandle.prototype;

export async function forgetPaks(getRoot = storageRoot, set = RETAIL_SET): Promise<void> {
  const root = await getRoot();
  await root.removeEntry(set.directory, { recursive: true }).catch((error: unknown) => {
    if ((error as Error).name !== 'NotFoundError') throw error;
  });
}

/**
 * The saved files, or null if there are none or a copy is damaged. A set saved
 * by an earlier version of the page holds pak0.pk3 alone.
 */
export async function loadPaks(getRoot = storageRoot, set = RETAIL_SET): Promise<File[] | null> {
  try {
    const directory = await (await getRoot()).getDirectoryHandle(set.directory);
    const read = async (name: string) => (await directory.getFileHandle(name)).getFile();
    const sizes = JSON.parse(await (await read(MARKER)).text()) as Record<string, number>;
    const names = set.names.filter(name => Object.hasOwn(sizes, name));
    const files = await Promise.all(names.map(read));
    return files.length && files.every(file => file.size === sizes[file.name]) ? files : null;
  } catch {
    return null;
  }
}

/** Whether the stored file of that name already is this one, for example read from it. */
async function isStored(directory: FileSystemDirectoryHandle, file: File): Promise<boolean> {
  try {
    const stored = await (await directory.getFileHandle(file.name.toLowerCase())).getFile();
    return stored.size === file.size && stored.lastModified === file.lastModified;
  } catch {
    return false;
  }
}

export async function savePaks(
  files: File[],
  onProgress: (savedBytes: number, totalBytes: number) => void,
  getRoot = storageRoot,
  set = RETAIL_SET,
): Promise<void> {
  const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
  let savedBytes = 0;
  try {
    const directory = await (await getRoot()).getDirectoryHandle(set.directory, { create: true });
    // What an earlier save listed stays listed.
    const sizes = await directory
      .getFileHandle(MARKER)
      .then(async handle => JSON.parse(await (await handle.getFile()).text()))
      .then((held: Record<string, number>) => held)
      .catch((): Record<string, number> => ({}));
    for (const file of files) {
      const name = file.name.toLowerCase();
      sizes[name] = file.size;
      if (await isStored(directory, file)) {
        onProgress((savedBytes += file.size), totalBytes);
        continue;
      }
      // The old copy stays until the new one is complete.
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
    }
    const marker = await (await directory.getFileHandle(MARKER, { create: true })).createWritable();
    await marker.write(JSON.stringify(sizes));
    await marker.close();
  } catch (error) {
    // An earlier set that can still be loaded stays. Anything else would take up
    // space that the page offers no way to free.
    if (!(await loadPaks(getRoot, set))) await forgetPaks(getRoot, set).catch(() => undefined);
    throw error;
  }
}

export function storageProblem(error: unknown): string {
  return (error as Error).name === 'QuotaExceededError'
    ? 'There is not enough free space to keep the files. Free some disk space, or pick the files again next time.'
    : 'This browser would not store the files. Private windows often do not allow it. You can still play, but you will have to pick the files again next time.';
}
