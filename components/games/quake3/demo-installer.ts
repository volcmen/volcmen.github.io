// Takes demoq3/pak0.pk3 and the licence out of id's Linux demo installer, in
// the browser. The installer is a shell script followed by a gzipped tar, which
// archive.org keeps inside a zip. Nothing in it is executed.

const BLOCK = 512;
const PAK = 'demoq3/pak0.pk3';
const LICENSE = 'Help/Q3A_EULA.txt';
const HEADER_LIMIT = 64 * 1024;
// The real files are 46,853,694 and 9,958 bytes. Refuse anything far larger.
const PAK_LIMIT = 64 * 1024 * 1024;
const LICENSE_LIMIT = 64 * 1024;
/** Of the file the player gives, and of what it unpacks to (about 55 MB). */
export const MAX_FILE_BYTES = 80 * 1024 * 1024;

export interface DemoFiles {
  pak: Blob;
  /** The demo's licence agreement, or an empty string if it was not there. */
  license: string;
}

/** Where the gzip data starts: Makeself's `skip=N` is its first line number. */
async function payloadOffset(installer: Blob): Promise<number> {
  const head = new Uint8Array(await installer.slice(0, HEADER_LIMIT).arrayBuffer());
  const text = new TextDecoder('latin1').decode(head);
  const skip = Number(/^skip=(\d+)$/m.exec(text)?.[1]);
  if (!text.startsWith('#!') || !skip) throw new Error('This is not the Quake III demo installer');
  let at = 0;
  for (let line = 1; line < skip; line++) {
    at = text.indexOf('\n', at) + 1;
    if (!at) throw new Error('The installer is cut short');
  }
  if (head[at] !== 0x1f || head[at + 1] !== 0x8b) throw new Error('Unknown installer format');
  return at;
}

/** Stops a decompression that is cancelled or grows past the limit. */
function bounded(stream: ReadableStream<Uint8Array>, limit: number, signal?: AbortSignal) {
  let total = 0;
  return stream.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array<ArrayBuffer>>({
      transform(chunk, controller) {
        signal?.throwIfAborted();
        total += chunk.byteLength;
        if (total > limit) throw new Error('This file unpacks to far more than the demo');
        controller.enqueue(chunk as Uint8Array<ArrayBuffer>);
      },
    }),
  );
}

/** Returns exactly `length` bytes per call from a stream of any chunking. */
function byteReader(stream: ReadableStream<Uint8Array>, signal?: AbortSignal) {
  const reader = stream.getReader();
  let rest: Uint8Array = new Uint8Array(0);
  return {
    async read(length: number, keep = true): Promise<Uint8Array<ArrayBuffer>> {
      const out = new Uint8Array(keep ? length : 0);
      for (let done = 0; done < length;) {
        signal?.throwIfAborted();
        if (!rest.length) {
          const next = await reader.read();
          if (next.done) throw new Error('The installer is cut short');
          rest = next.value;
        }
        const n = Math.min(rest.length, length - done);
        if (keep) out.set(rest.subarray(0, n), done);
        rest = rest.subarray(n);
        done += n;
      }
      return out;
    },
    cancel: () => reader.cancel(),
  };
}

const field = (block: Uint8Array, at: number, length: number) =>
  new TextDecoder('latin1').decode(block.subarray(at, at + length)).split('\0')[0] as string;

/** The first member of a zip, or the file itself if it is not a zip. */
async function unzipFirst(file: Blob, limit: number, signal?: AbortSignal): Promise<Blob> {
  const head = new DataView(await file.slice(0, 30).arrayBuffer());
  if (head.byteLength < 30 || head.getUint32(0, true) !== 0x04034b50) return file;
  const method = head.getUint16(8, true);
  const size = head.getUint32(18, true);
  const start = 30 + head.getUint16(26, true) + head.getUint16(28, true);
  if (method !== 8 || !size) throw new Error('Unknown zip format');
  const inflate = new DecompressionStream('deflate-raw');
  const member = file
    .slice(start, start + size)
    .stream()
    .pipeThrough(inflate);
  return new Response(bounded(member as ReadableStream<Uint8Array>, limit, signal)).blob();
}

export async function unpackDemo(
  file: Blob,
  signal?: AbortSignal,
  limit = MAX_FILE_BYTES,
): Promise<DemoFiles> {
  const installer = await unzipFirst(file, limit, signal);
  const offset = await payloadOffset(installer);
  const unzipped = installer.slice(offset).stream().pipeThrough(new DecompressionStream('gzip'));
  const tar = byteReader(bounded(unzipped as ReadableStream<Uint8Array>, limit, signal), signal);
  try {
    let license = '';
    for (;;) {
      const header = await tar.read(BLOCK);
      const name = field(header, 0, 100).replace(/^\.\//, '');
      if (!name) break;
      const size = parseInt(field(header, 124, 12).trim(), 8) || 0;
      const padding = Math.ceil(size / BLOCK) * BLOCK - size;
      if (name === PAK) {
        if (size > PAK_LIMIT) break;
        return { pak: new Blob([await tar.read(size)]), license };
      }
      if (name === LICENSE && size <= LICENSE_LIMIT) {
        license = new TextDecoder('latin1').decode(await tar.read(size)).trim();
        await tar.read(padding, false);
      } else await tar.read(size + padding, false);
    }
    throw new Error(`${PAK} is not in this file`);
  } finally {
    await tar.cancel().catch(() => undefined);
  }
}
