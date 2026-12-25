// id Software's free Quake III Arena demo as game data. The site hosts none of
// it: the player's browser fetches it from archive.org, or the player picks a
// copy. Either happens only after a click.

import { type DemoFiles, MAX_FILE_BYTES, unpackDemo } from './demo-installer';

export const DEMO_PAK_BYTES = 46_853_694;
export const DEMO_PAK_SHA256 = 'e77abad2466f45a0a7ea018445528f9b95a0fe7789fa1abc1a7718bbf0754b08';
export const DEMO_DOWNLOAD_BYTES = 49_285_903;
const ITEM = 'tucows_286139_Quake_III_Arena';
const INSTALLER = `${ITEM}/linuxq3ademo-1.11-6.x86.gz.zip`;
export const DEMO_ITEM_URL = `https://archive.org/details/${ITEM}`;
/** For the player to download by hand. */
export const DEMO_LINK_URL = `https://archive.org/download/${INSTALLER}`;
/** The same file with CORS headers, so the page can read it. */
const DEMO_FETCH_URL = `https://archive.org/cors/${INSTALLER}`;

/**
 * The files the engine needs for the demo. The demo's own game code only runs
 * in the demo program, so ours is loaded over it.
 */
export const demoFiles = (pak: Blob, basePath: string) => [
  { name: 'pak0.pk3', source: pak, sha256: DEMO_PAK_SHA256 },
  { name: 'zz-ioq3-qvm.pk3', source: `${basePath}/quake3/demo/zz-ioq3-qvm.pk3` },
];

async function sha256(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

/** What the player picked: the installer, archive.org's zip of it, or pak0.pk3. */
export async function readDemo(
  file: File | Blob,
  signal?: AbortSignal,
  expected = { bytes: DEMO_PAK_BYTES, sha256: DEMO_PAK_SHA256 },
): Promise<DemoFiles> {
  const name = file instanceof File ? file.name.toLowerCase() : '';
  if (file.size > MAX_FILE_BYTES) throw new Error('This file is too large to be the demo');
  // A pk3 is a zip too, so it is told apart before looking for an installer.
  const bare = name.endsWith('.pk3') || file.size === expected.bytes;
  const found = bare ? { pak: file, license: '' } : await unpackDemo(file, signal);
  if (found.pak.size !== expected.bytes || (await sha256(found.pak)) !== expected.sha256) {
    throw new Error("This is not the demo's pak0.pk3, or it is damaged");
  }
  return found;
}

/** Fetches the installer from archive.org. */
export async function downloadDemo(
  onProgress: (loadedBytes: number, totalBytes: number) => void,
  signal: AbortSignal,
): Promise<Blob> {
  const response = await fetch(DEMO_FETCH_URL, { signal, referrerPolicy: 'no-referrer' });
  if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
  const total = Number(response.headers.get('content-length')) || DEMO_DOWNLOAD_BYTES;
  let loaded = 0;
  const counter = new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
    transform(chunk, controller) {
      loaded += chunk.byteLength;
      if (loaded > MAX_FILE_BYTES) throw new Error('The download is too large');
      onProgress(loaded, Math.max(total, loaded));
      controller.enqueue(chunk);
    },
  });
  return new Response(response.body.pipeThrough(counter)).blob();
}
