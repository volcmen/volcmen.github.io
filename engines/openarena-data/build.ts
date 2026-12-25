/** Builds the OpenArena data pack. Usage: bun engines/openarena-data/build.ts <input-dir> [out-dir] */
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import {
  ADDED_MAPS,
  BASE_MAPS,
  FALLBACK_BOTS,
  INPUTS,
  MAP_NOTICES,
  MAPS,
  MODELS,
  PAKS,
} from './config';
import { ADDED_NOTICE, ARENA_HEADER, NOTICE, SOURCE } from './docs';
import { type Files, Resolver } from './resolve';
import { contents, type Entry, must, readZip, stored, writeZip } from './zip';

const MAX_FILE = 90_000_000;
const latin1 = new TextDecoder('latin1');
const sha256 = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');

/** Returns a verified input, downloading it if the input directory lacks it. */
async function input(directory: string, { file, url, sha256: expected }: typeof INPUTS.game) {
  const path = join(directory, file);
  if (!(await Bun.file(path).exists())) {
    console.log(`Downloading ${url}`);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    await Bun.write(path, response);
  }
  const data = await Bun.file(path).bytes();
  if (sha256(data) !== expected) throw new Error(`${path}: sha256 mismatch`);
  return { path, data };
}

/** Splits `{ key "value" }` blocks, as used by arenas and bots files. */
function infoBlocks(text: string): Map<string, string>[] {
  const bare = text.replace(/\/\/.*$/gm, '');
  return [...bare.matchAll(/\{([^}]*)\}/g)].map(
    block =>
      new Map(
        [...must(block[1]).matchAll(/^[ \t]*(\w+)[ \t]+(?:"([^"]*)"|(\S+))/gm)].map(pair => [
          must(pair[1]).toLowerCase(),
          pair[2] ?? must(pair[3]),
        ]),
      ),
  );
}

const writeBlocks = (blocks: Map<string, string>[]) =>
  blocks
    .map(block => `{\n${[...block].map(([key, value]) => `${key} "${value}"\n`).join('')}}\n`)
    .join('');

/** Arenas and bots restricted to what is shipped, so menus offer nothing that is missing. */
function listings(files: Files) {
  const read = (path: string) => latin1.decode(contents(must(files.get(path), path)));
  const bots = infoBlocks(read('scripts/bots.txt')).filter(bot =>
    (MODELS as readonly string[]).includes(
      (bot.get('model') ?? '').replace(/\/.*/, '').toLowerCase(),
    ),
  );
  const names = new Set(bots.map(bot => must(bot.get('name'), 'bot name').toLowerCase()));
  const arenaFiles = ['scripts/arenas.txt', ...[...files.keys()].filter(p => p.endsWith('.arena'))];
  const all = arenaFiles.flatMap(path => infoBlocks(read(path)));
  const arena = (map: string) => {
    const found = new Map(all.find(block => block.get('map')?.toLowerCase() === map));
    if (!found.has('map')) throw new Error(`No arena entry for ${map}`);
    const listed = (found.get('bots') ?? '').split(/\s+/).filter(b => names.has(b.toLowerCase()));
    found.set('bots', (listed.length > 0 ? listed : FALLBACK_BOTS).join(' '));
    found.delete('special');
    return found;
  };
  return {
    base: [
      stored('scripts/arenas.txt', writeBlocks(BASE_MAPS.map(arena))),
      stored('scripts/bots.txt', writeBlocks(bots)),
    ],
    // The game also reads every scripts/*.arena, so an added map lists itself.
    added: new Map<string, Entry>(
      ADDED_MAPS.map(map => [
        map,
        stored(`scripts/${map}.arena`, ARENA_HEADER + writeBlocks([arena(map)])),
      ]),
    ),
  };
}

async function mapSources(tarball: string): Promise<Uint8Array> {
  const work = await mkdtemp(join(tmpdir(), 'oa-src-'));
  const root = 'openarena-088-data-0.8.8.orig/source/assets/maps';
  try {
    // `.ent` overrides exist for only some maps, so list the archive's members first.
    const wanted = new RegExp(`^${root}/(${MAPS.join('|')})\\.(map|ent)$`);
    const tar = (...args: string[]) => {
      const run = Bun.spawnSync(['tar', ...args]);
      if (run.exitCode !== 0) throw new Error(run.stderr.toString());
      return run.stdout.toString();
    };
    const members = tar('-tjf', tarball)
      .split('\n')
      .filter(name => wanted.test(name))
      .sort();
    for (const map of MAPS)
      if (!members.includes(`${root}/${map}.map`)) throw new Error(`No map source for ${map}`);
    members.push(...MAP_NOTICES.map(name => `${root}/${name}`));
    tar('-xjf', tarball, '-C', work, ...members);
    const entries = await Promise.all(
      members.map(async name => ({
        ...stored(`maps/${name.slice(root.length + 1)}`, ''),
        ...(await file(join(work, name))),
      })),
    );
    return writeZip(entries);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

/** Stored-entry fields for a file on disk, byte for byte. */
async function file(path: string) {
  const raw = await Bun.file(path).bytes();
  return { raw, size: raw.length, crc: Bun.hash.crc32(raw) };
}

async function main() {
  const [inputArgument, outArgument] = Bun.argv.slice(2);
  if (!inputArgument) throw new Error('Usage: bun build.ts <input-dir> [out-dir]');
  const inputs = resolve(inputArgument);
  const out = resolve(outArgument ?? join(import.meta.dir, '../../public/quake3/data'));
  await mkdir(inputs, { recursive: true });
  await mkdir(join(out, 'source'), { recursive: true });

  const game = await input(inputs, INPUTS.game);
  const outer = new Map(readZip(game.data).map(entry => [entry.name, entry]));
  const member = (name: string) => {
    const entry = outer.get(`openarena-0.8.8/${name}`);
    if (!entry) throw new Error(`${name} is not in the archive`);
    return contents(entry);
  };

  // Merge the pk3s as the engine would, and remember each winner's place for load order.
  const files: Files = new Map();
  const rank = new Map<Entry, number>();
  PAKS.forEach((pak, priority) => {
    readZip(member(`baseoa/${pak}.pk3`)).forEach((entry, index) => {
      files.set(entry.name.toLowerCase(), entry);
      rank.set(entry, (PAKS.length - priority) * 100_000 + index);
    });
  });
  // ioquake3 ranks same-named shaders by the order files are listed, so keep that order.
  const ordered = (paths: Iterable<string>) =>
    [...paths]
      .map(path => must(files.get(path), path))
      .sort((a, b) => must(rank.get(a)) - must(rank.get(b)));

  const resolver = new Resolver(files, MODELS);
  const core = resolver.core();
  const maps = new Map(MAPS.map(map => [map, resolver.map(map)]));
  const uses = new Map<string, number>();
  for (const map of BASE_MAPS)
    for (const p of must(maps.get(map))) uses.set(p, (uses.get(p) ?? 0) + 1);
  for (const [path, count] of uses) if (count > 1) core.add(path);
  core.delete('scripts/arenas.txt');
  core.delete('scripts/bots.txt');

  const arenas = listings(files);
  const licence = member('COPYING');
  const credits = member('CREDITS');
  const text = (name: string, data: Uint8Array) => stored(name, latin1.decode(data));
  const packs: { file: string; map?: string; entries: Entry[] }[] = [
    {
      file: 'oa-base.pk3',
      entries: [
        ...ordered(core),
        ...arenas.base,
        stored('NOTICE.txt', NOTICE),
        text('COPYING', licence),
        text('CREDITS', credits),
      ],
    },
    ...MAPS.map(map => ({
      file: `map-${map}.pk3`,
      map,
      entries: [
        ...ordered([...must(maps.get(map))].filter(path => !core.has(path))),
        ...[arenas.added.get(map)].flatMap(entry => entry ?? []),
      ],
    })),
  ];

  for (const name of await readdir(out))
    if (name.endsWith('.pk3') && !packs.some(pack => pack.file === name)) await rm(join(out, name));

  const manifest = [];
  for (const { file: name, map, entries } of packs) {
    const data = writeZip(entries);
    if (data.length > MAX_FILE) throw new Error(`${name} exceeds ${MAX_FILE} bytes`);
    await Bun.write(join(out, name), data);
    manifest.push({
      file: name,
      bytes: data.length,
      sha256: sha256(data),
      ...(map ? { map } : { required: true }),
    });
    console.log(`${name}: ${entries.length} files, ${(data.length / 1e6).toFixed(2)} MB`);
  }

  const code = await input(inputs, INPUTS.code);
  const assets = await input(inputs, INPUTS.assets);
  const scripts = (await readdir(import.meta.dir)).filter(name => /\.(ts|md)$/.test(name)).sort();
  const scriptEntries = await Promise.all(
    scripts.map(async name => ({
      ...stored(`openarena-data/${name}`, ''),
      ...(await file(join(import.meta.dir, name))),
    })),
  );
  await Bun.write(join(out, 'source/openarena-code-0.8.8.tar.xz'), code.data);
  await Bun.write(join(out, 'source/openarena-maps-source.zip'), await mapSources(assets.path));
  await Bun.write(join(out, 'source/openarena-data-build.zip'), writeZip(scriptEntries));
  await Bun.write(join(out, 'COPYING.txt'), licence);
  await Bun.write(join(out, 'CREDITS.txt'), credits);
  await Bun.write(join(out, 'NOTICE.txt'), NOTICE + ADDED_NOTICE);
  await Bun.write(join(out, 'SOURCE.txt'), SOURCE);
  await Bun.write(join(out, 'manifest.json'), `${JSON.stringify({ files: manifest }, null, 2)}\n`);

  const total = manifest.reduce((sum, item) => sum + item.bytes, 0);
  console.log(`Total ${(total / 1e6).toFixed(2)} MB`);
}

await main();
