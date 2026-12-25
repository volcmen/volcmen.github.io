import { describe, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import manifest from '../public/quake3/data/manifest.json';

const publicDir = resolve(import.meta.dir, '../public');
const engineDir = resolve(import.meta.dir, '../engines/ioquake3');

const sha256Of = async (path: string) =>
  new Bun.CryptoHasher('sha256').update(await Bun.file(path).bytes()).digest('hex');

// Written by engines/ioquake3/build.sh: the hash and path under public/quake3/
// of everything it builds.
const engineSums = (await Bun.file(join(engineDir, 'SHA256SUMS')).text())
  .trim()
  .split('\n')
  .map(line => line.split(/\s+/) as [string, string]);

// The site is deployed from git, so only tracked files are published. Untracked
// ones, such as the owner's own game files for local play, never are.
const tracked = Bun.spawnSync(['git', 'ls-files', '-z'], { cwd: publicDir })
  .stdout.toString()
  .split('\0')
  .filter(Boolean);

// id Software's commercial files and its 1.32 point release.
const ID_PAK_MD5 = new Set([
  // baseq3 pak0.pk3 to pak8.pk3
  '1197ca3df1e65f3c380f8abc10ca43bf',
  '48911719d91be25adb957f2d325db4a0',
  'd550ce896130c47166ca44b53f8a670a',
  '968dfd0f30dad67056115c8e92344ddc',
  '24bb1f4fcabd95f6e320c0e2f62f19ca',
  '734dcd06d2cbc7a16432ff6697f1c5ba',
  '873888a73055c023f6c38b8ca3f2ce05',
  '8fd38c53ed814b64f6ab03b5290965e4',
  'd8b96d429ca4a9c289071cb7e77e14d2',
  // missionpack pak0.pk3 to pak3.pk3
  'e8ba9e3bf06210930bc0e7fdbcdd01c2',
  '8b8a51f9edf2671dfeb53e0405bac3c6',
  '4e02be54614ca7dbed81b5c44a19302d',
  'e7f91f4eb6e3d28d978b8cca54631695',
]);

describe('published files', () => {
  test.each(manifest.files.map(entry => [entry.file, entry] as const))(
    '%s matches the manifest',
    async (_, { file, bytes, sha256 }) => {
      const pack = Bun.file(resolve(publicDir, 'quake3/data', file));
      expect(pack.size).toBe(bytes);
      expect(await sha256Of(resolve(publicDir, 'quake3/data', file))).toBe(sha256);
    },
  );

  test('the engine build lists its nine files', () => {
    expect(engineSums).toHaveLength(9);
  });

  test.each(engineSums.map(([sha256, file]) => [file, sha256] as const))(
    '%s is what the engine build wrote',
    async (file, sha256) => {
      expect(await sha256Of(resolve(publicDir, 'quake3', file))).toBe(sha256);
    },
  );

  // The published source must be what the engine was built from. tar reads xz by
  // itself on macOS and with xz-utils, which GitHub's Ubuntu runners have.
  test('the web build source archive matches engines/ioquake3', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'web-build-'));
    try {
      const archive = resolve(publicDir, 'quake3/source/ioquake3-web-build.tar.xz');
      expect(Bun.spawnSync(['tar', '-xf', archive, '-C', dir]).exitCode).toBe(0);
      const list = (cwd: string) => [...new Bun.Glob('**/*').scanSync({ cwd })].sort();
      const packed = join(dir, 'engines/ioquake3');
      const files = list(engineDir).filter(file => file !== 'SHA256SUMS');
      expect(list(packed)).toEqual(files);
      const changed: string[] = [];
      for (const file of files) {
        const same =
          (await sha256Of(join(packed, file))) === (await sha256Of(join(engineDir, file)));
        if (!same) changed.push(file);
      }
      expect(changed).toEqual([]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('git lists the published files', () => {
    expect(tracked).toContain('quake3/data/manifest.json');
  });

  test('nothing from the game folders is published', () => {
    expect(tracked.filter(path => /^quake3\/(baseq3|missionpack)\//i.test(path))).toEqual([]);
  });

  test('no id Software pak is published under any name', async () => {
    const found: string[] = [];
    for (const path of tracked) {
      const bytes = await Bun.file(resolve(publicDir, path)).bytes();
      if (ID_PAK_MD5.has(new Bun.CryptoHasher('md5').update(bytes).digest('hex'))) found.push(path);
    }
    expect(found).toEqual([]);
  });

  // GitHub rejects files over 100 MB.
  test('no published file is over 95 MB', () => {
    expect(tracked.filter(path => Bun.file(resolve(publicDir, path)).size > 95_000_000)).toEqual(
      [],
    );
  });
});
