// Downloads the corresponding source of the GPL parts of the games and checks
// every file against manifest.json, ready to attach to a GitHub Release.
//
//   bun engines/sources/fetch.ts [output directory outside this repository]
//
// Needs git. It only downloads and writes; it publishes nothing.
import { mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';

import manifest from './manifest.json';

interface Source {
  file: string;
  games: string[];
  licence: string;
  url: string;
  // Set for Git sources: the pinned commit, archived as an uncompressed tar.
  commit?: string;
  sha256: string;
}

// GitHub rejects release assets of 2 GiB and more.
const LIMIT = 2 * 1024 ** 3;
const repo = resolve(import.meta.dir, '../..');
const out = resolve(process.argv[2] ?? join(repo, '..', manifest.tag));
const inside = relative(repo, out);
if (inside === '' || !inside.startsWith('..')) {
  throw new Error(`Choose a folder outside the repository, not ${out}`);
}
await mkdir(out, { recursive: true });

async function sha256(path: string): Promise<string> {
  const hash = new Bun.CryptoHasher('sha256');
  for await (const chunk of Bun.file(path).stream()) hash.update(chunk);
  return hash.digest('hex');
}

async function git(cwd: string, args: string[], env = process.env) {
  const child = Bun.spawn(['git', ...args], { cwd, env, stdout: 'inherit', stderr: 'inherit' });
  if ((await child.exited) !== 0) throw new Error(`git ${args.join(' ')} failed`);
}

async function archive(source: Source, commit: string, path: string) {
  const work = await mkdtemp(join(tmpdir(), 'game-source-'));
  try {
    await git(work, ['init', '-q']);
    await git(work, ['fetch', '-q', '--depth', '1', source.url, commit]);
    const prefix = `${source.file.replace(/\.tar$/, '')}/`;
    // Settings from this machine must not change the bytes. Git does not promise
    // the same tar from every version; the checksum below shows a difference.
    await git(
      work,
      [
        ...['-c', 'core.attributesFile=/dev/null', '-c', 'tar.umask=0022'],
        ...['archive', '--format=tar', `--prefix=${prefix}`, `--output=${path}`, commit],
      ],
      {
        ...process.env,
        GIT_ATTR_NOSYSTEM: '1',
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_CONFIG_NOSYSTEM: '1',
      },
    );
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

async function download(source: Source, path: string) {
  const response = await fetch(source.url);
  if (!response.ok) throw new Error(`${response.status} for ${source.url}`);
  await Bun.write(path, response);
}

const sums: string[] = [];
let total = 0;
let failed = false;
for (const source of manifest.sources as Source[]) {
  const path = join(out, source.file);
  const existing = (await Bun.file(path).exists()) && (await sha256(path)) === source.sha256;
  if (!existing) {
    const partial = `${path}.partial`;
    await (source.commit ? archive(source, source.commit, partial) : download(source, partial));
    await rename(partial, path);
  }
  const actual = await sha256(path);
  const { size } = Bun.file(path);
  total += size;
  const problem =
    actual !== source.sha256 ? `WRONG sha256 ${actual}` : size >= LIMIT ? 'TOO LARGE' : 'ok';
  if (problem !== 'ok') failed = true;
  console.log(`${String(size).padStart(11)}  ${source.file}  ${problem}`);
  sums.push(`${actual}  ${source.file}`);
}
await Bun.write(join(out, 'SHA256SUMS'), `${sums.join('\n')}\n`);
await Bun.write(join(out, 'manifest.json'), Bun.file(join(import.meta.dir, 'manifest.json')));
console.log(`${String(total).padStart(11)}  total, in ${out}`);
if (failed) process.exit(1);
