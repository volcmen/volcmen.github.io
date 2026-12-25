import { describe, expect, test } from 'bun:test';
import { resolve } from 'node:path';

import {
  PAK_SIZES,
  RETAIL_NAMES,
  SITE_PAK_SHA256,
  SITE_PAKS,
  USER_PAKS,
} from '../components/games/quake3/retail-paks';
import manifest from '../public/quake3/data/manifest.json';

const publicDir = resolve(import.meta.dir, '../public');

// Quake III Arena 1.32
const RETAIL_MD5 = new Set([
  '1197ca3df1e65f3c380f8abc10ca43bf',
  '48911719d91be25adb957f2d325db4a0',
  'd550ce896130c47166ca44b53f8a670a',
  '968dfd0f30dad67056115c8e92344ddc',
  '24bb1f4fcabd95f6e320c0e2f62f19ca',
  '734dcd06d2cbc7a16432ff6697f1c5ba',
  '873888a73055c023f6c38b8ca3f2ce05',
  '8fd38c53ed814b64f6ab03b5290965e4',
  'd8b96d429ca4a9c289071cb7e77e14d2',
]);

const sitePakPath = (name: string) => `quake3/baseq3/${name}`;

describe('published files', () => {
  test.each(manifest.files.map(entry => [entry.file, entry] as const))(
    '%s matches the manifest',
    async (_, { file, bytes, sha256 }) => {
      const pack = Bun.file(resolve(publicDir, 'quake3/data', file));
      expect(pack.size).toBe(bytes);
      expect(new Bun.CryptoHasher('sha256').update(await pack.bytes()).digest('hex')).toBe(sha256);
    },
  );

  test.each(SITE_PAKS.map(name => [name] as const))(
    'site pak %s is the free 1.32 point release file',
    async name => {
      const pack = Bun.file(resolve(publicDir, sitePakPath(name)));
      expect(pack.size).toBe(PAK_SIZES[name as keyof typeof PAK_SIZES]);
      expect(new Bun.CryptoHasher('sha256').update(await pack.bytes()).digest('hex')).toBe(
        SITE_PAK_SHA256[name],
      );
    },
  );


  // GitHub rejects files over 100 MB.
  test('nothing under public/ is over 95 MB', async () => {
    const large: string[] = [];
    for await (const path of new Bun.Glob('**/*').scan({ cwd: publicDir, dot: true })) {
      if (Bun.file(resolve(publicDir, path)).size > 95_000_000) large.push(path);
    }
    expect(large).toEqual([]);
  });
});
