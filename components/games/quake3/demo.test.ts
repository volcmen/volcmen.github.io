import { describe, expect, test } from 'bun:test';
import { deflateRawSync, gzipSync } from 'node:zlib';

import { demoFiles, readDemo } from './demo';
import { unpackDemo } from './demo-installer';

// Tiny made-up archives in the shape of the installer. None of id's data.
const PAK = 'PK\x03\x04 not a real pak';
const TERMS = 'Be nice.';

const bytes = (text: string) => new TextEncoder().encode(text);

function tar(members: [name: string, content: string][]): Uint8Array<ArrayBuffer> {
  const out: Uint8Array[] = [];
  for (const [name, content] of members) {
    const header = new Uint8Array(512);
    header.set(bytes(name));
    header.set(bytes(content.length.toString(8).padStart(11, '0')), 124);
    const body = new Uint8Array(Math.ceil(content.length / 512) * 512);
    body.set(bytes(content));
    out.push(header, body);
  }
  out.push(new Uint8Array(1024));
  return new Uint8Array(Buffer.concat(out));
}

const members: [string, string][] = [
  ['Help/Q3A_EULA.txt', `\n ${TERMS}\n`],
  ['README', 'x'.repeat(700)],
  ['demoq3/pak0.pk3', PAK],
];

function installer(files = members): Blob {
  const script = '#!/bin/sh\nskip=4\necho never run\n';
  return new Blob([script, new Uint8Array(gzipSync(tar(files)))]);
}

function zip(file: Uint8Array): Blob {
  const data = new Uint8Array(deflateRawSync(file));
  const name = bytes('demo.sh');
  const header = new DataView(new ArrayBuffer(30));
  header.setUint32(0, 0x04034b50, true);
  header.setUint16(8, 8, true);
  header.setUint32(18, data.length, true);
  header.setUint16(26, name.length, true);
  return new Blob([header, name, data]);
}

const expected = {
  bytes: PAK.length,
  sha256: new Bun.CryptoHasher('sha256').update(PAK).digest('hex'),
};

describe('the demo installer', () => {
  test('gives the pak and the licence, from the script or a zip of it', async () => {
    const zipped = zip(new Uint8Array(await installer().arrayBuffer()));
    for (const file of [installer(), zipped]) {
      const found = await unpackDemo(file);
      expect(await found.pak.text()).toBe(PAK);
      expect(found.license).toBe(TERMS);
    }
  });

  test('refuses other files', async () => {
    const whole = installer();
    for (const [file, message] of [
      [new Blob(['hello']), 'not the Quake III demo installer'],
      [new Blob(['#!/bin/sh\nskip=9\n']), 'cut short'],
      [new Blob(['#!/bin/sh\nskip=2\nplain']), 'Unknown installer format'],
      [installer([['README', 'x']]), 'is not in this file'],
    ] as const) {
      await expect(unpackDemo(file)).rejects.toThrow(message);
    }
    await expect(unpackDemo(whole.slice(0, whole.size - 40))).rejects.toThrow();
  });

  test('stops when cancelled', async () => {
    await expect(unpackDemo(installer(), AbortSignal.abort())).rejects.toThrow('abort');
  });

  test('stops unpacking past the limit, in the zip and in the tar', async () => {
    const big = installer([['README', 'x'.repeat(200_000)], ...members]);
    for (const file of [big, zip(new Uint8Array(200_000))]) {
      await expect(unpackDemo(file, undefined, 100_000)).rejects.toThrow('far more than the demo');
    }
    expect((await unpackDemo(big)).license).toBe(TERMS);
  });

  test('can be cancelled while a zip is being unpacked', async () => {
    const control = new AbortController();
    const zipped = zip(new Uint8Array(await installer().arrayBuffer()));
    const unpacking = unpackDemo(zipped, control.signal);
    control.abort();
    await expect(unpacking).rejects.toThrow('abort');
  });

  test('a picked file is checked by SHA-256', async () => {
    const pak = new File([PAK], 'pak0.pk3');
    expect((await readDemo(pak, undefined, expected)).license).toBe('');
    expect((await readDemo(installer(), undefined, expected)).license).toBe(TERMS);
    const changed = new File([PAK.replace('real', 'fake')], 'pak0.pk3');
    await expect(readDemo(changed, undefined, expected)).rejects.toThrow("not the demo's");
    await expect(readDemo(installer())).rejects.toThrow("not the demo's");
  });

  test('the engine gets the pak, always with its checksum, and our game code', () => {
    const [pak, code] = demoFiles(new Blob([PAK]), '/base');
    expect(pak?.name).toBe('pak0.pk3');
    expect(pak && 'sha256' in pak && pak.sha256).toStartWith('e77abad2');
    expect(code?.source).toBe('/base/quake3/demo/zz-ioq3-qvm.pk3');
  });
});
