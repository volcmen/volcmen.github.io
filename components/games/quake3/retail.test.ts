import { describe, expect, test } from 'bun:test';

import manifest from '../../../public/quake3/data/manifest.json';
import { describeError } from './messages';
import { FREE_MAPS, groupMaps, missingRetailFiles } from './options';
import { mergePaks, oddSizes, PAK_SIZES, RETAIL_NAMES, selectPaks } from './retail-paks';
import {
  DEMO_SET,
  forgetPaks,
  loadPaks,
  RETAIL_SET,
  savePaks,
  storageProblem,
} from './retail-store';

/** A file that only claims a size: nothing here reads its contents. */
function fake(name: string, size = PAK_SIZES[name.toLowerCase()] ?? 1): File {
  const file = new File([], name);
  Object.defineProperty(file, 'size', { value: size });
  return file;
}

const at = (path: string, size?: number) => ({
  path,
  file: fake(path.split('/').at(-1) as string, size),
});

describe('finding the pak files', () => {
  test('takes all nine from baseq3 and never from missionpack', () => {
    const base = RETAIL_NAMES.map(name => at(`Games/Quake III Arena/baseq3/${name}`));
    const picked = selectPaks([
      at('Games/Quake III Arena/missionpack/pak0.pk3', 5),
      at('Games/Quake III Arena/demoq3/pak0.pk3'),
      ...base,
      at('Games/Quake III Arena/baseq3/zz-mod.pk3'),
    ]);
    expect(picked).toEqual(base.map(candidate => candidate.file));
    expect(missingRetailFiles(picked.map(file => file.name))).toEqual([]);
  });

  test('does not fill gaps in baseq3 from elsewhere, and joins separate picks', () => {
    const first = selectPaks([at('q3/baseq3/pak1.pk3'), at('q3/mod/pak0.pk3')]);
    expect(first.map(file => file.name)).toEqual(['pak1.pk3']);
    const both = mergePaks(first, selectPaks([at('q3/loose/pak0.pk3')]));
    expect(both.map(file => file.name)).toEqual(['pak0.pk3', 'pak1.pk3']);
    expect(missingRetailFiles(both.map(file => file.name))).toEqual(RETAIL_NAMES.slice(2));
  });

  test('tells loose files of the same name apart by size', () => {
    const genuine = fake('PAK0.PK3');
    const other = fake('pak0.pk3', 5);
    const loose = [other, genuine].map(file => ({ path: file.name, file }));
    expect(selectPaks(loose)).toEqual([genuine]);
    expect(mergePaks([genuine], [other])).toEqual([genuine]);
    expect(oddSizes([other])).toEqual(['pak0.pk3']);
    expect(oddSizes([genuine])).toEqual([]);
  });
});

/** Enough of the origin private file system, in memory. */
function memoryRoot(limit = Infinity) {
  const room = { limit };
  const files = new Map<string, Blob>();
  const written = new Map<string, number>();
  let clock = 0;
  const commit = (name: string, parts: BlobPart[]) => {
    files.set(name, new Blob(parts));
    written.set(name, ++clock);
  };
  const directory = {
    getFileHandle: async (name: string, options?: { create: boolean }) => {
      if (!files.has(name) && !options?.create) throw new DOMException('', 'NotFoundError');
      return {
        getFile: async () =>
          new File([files.get(name) ?? ''], name, { lastModified: written.get(name) ?? 0 }),
        createWritable: async () => {
          const parts: BlobPart[] = [];
          const add = (part: BlobPart) => {
            parts.push(part);
            if (new Blob(parts).size > room.limit) throw new DOMException('', 'QuotaExceededError');
          };
          const stream = new WritableStream<BlobPart>({
            write: add,
            close: () => commit(name, parts),
          });
          return Object.assign(stream, {
            write: async (part: BlobPart) => add(part),
            close: async () => commit(name, parts),
          });
        },
      };
    },
    removeEntry: async (name: string) => void files.delete(name),
  };
  const root = {
    getDirectoryHandle: async () => directory,
    removeEntry: async () => files.clear(),
  };
  return { files, written, room, get: async () => root as unknown as FileSystemDirectoryHandle };
}

describe('remembering the pak files', () => {
  const set = RETAIL_NAMES.map(name => new File([name], name));

  test('saves a set and loads it again', async () => {
    const store = memoryRoot();
    let last = 0;
    await savePaks(set, done => (last = done), store.get);
    expect(last).toBe(set.length * 'pak0.pk3'.length);
    expect((await loadPaks(store.get))?.map(file => file.name)).toEqual(RETAIL_NAMES);
  });

  test('offers an older set of pak0 alone, so the page can ask for the rest', async () => {
    const store = memoryRoot();
    await savePaks(set.slice(0, 1), () => undefined, store.get);
    const files = await loadPaks(store.get);
    expect(files?.map(file => file.name)).toEqual(['pak0.pk3']);
    expect(missingRetailFiles(['pak0.pk3'])).toEqual(RETAIL_NAMES.slice(1));
  });

  test('offers nothing when a saved file is short or missing', async () => {
    const store = memoryRoot();
    await savePaks(set, () => undefined, store.get);
    store.files.set('pak0.pk3', new Blob(['x']));
    expect(await loadPaks(store.get)).toBeNull();
  });

  test('does not rewrite a file that was read from storage', async () => {
    const store = memoryRoot();
    await savePaks(set.slice(0, 1), () => undefined, store.get);
    const stored = (await loadPaks(store.get)) as File[];
    const before = store.written.get('pak0.pk3');
    await savePaks([...stored, ...set.slice(1)], () => undefined, store.get);
    expect(store.written.get('pak0.pk3')).toBe(before as number);
    expect(await loadPaks(store.get)).toHaveLength(9);
  });

  test('a failure while adding keeps what was saved', async () => {
    const store = memoryRoot();
    await savePaks(set.slice(0, 1), () => undefined, store.get);
    const stored = (await loadPaks(store.get)) as File[];
    store.room.limit = 4;
    await expect(
      savePaks([...stored, ...set.slice(1)], () => undefined, store.get),
    ).rejects.toThrow();
    expect((await loadPaks(store.get))?.map(file => file.name)).toEqual(['pak0.pk3']);
  });

  test('keeps the demo apart from the full game', async () => {
    const asked: string[] = [];
    const store = memoryRoot();
    const root = async () => {
      const real = await store.get();
      return {
        getDirectoryHandle: (name: string) => (asked.push(name), real.getDirectoryHandle(name)),
        removeEntry: (name: string) => (asked.push(name), real.removeEntry(name)),
      } as unknown as FileSystemDirectoryHandle;
    };
    const demo = [new File(['pak'], 'pak0.pk3'), new File(['terms'], 'license.txt')];
    await savePaks(demo, () => undefined, root, DEMO_SET);
    const loaded = await loadPaks(root, DEMO_SET);
    expect(loaded?.map(file => file.name)).toEqual(['pak0.pk3', 'license.txt']);
    await forgetPaks(root, DEMO_SET);
    expect(new Set(asked)).toEqual(new Set(['quake3-demo']));
    // The name under which earlier sets of the full game were saved.
    expect(RETAIL_SET.directory).toBe('quake3-retail');
  });

  test('a failure that damages the saved set removes it', async () => {
    const store = memoryRoot();
    await savePaks([new File(['old'], 'pak0.pk3')], () => undefined, store.get);
    // The new pak0 fits, pak1 does not.
    store.room.limit = 'pak0.pk3'.length;
    const next = [new File(['pak0.pk3'], 'pak0.pk3'), new File(['too large for it'], 'pak1.pk3')];
    await expect(savePaks(next, () => undefined, store.get)).rejects.toThrow();
    expect(await loadPaks(store.get)).toBeNull();
    expect(store.files.size).toBe(0);
  });

  test('a full disk leaves nothing behind and is explained', async () => {
    const store = memoryRoot(4);
    const error = await savePaks(set, () => undefined, store.get).catch((e: unknown) => e);
    expect(storageProblem(error)).toContain('not enough free space');
    expect(store.files.size).toBe(0);
    expect(storageProblem(new DOMException('', 'SecurityError'))).toContain('Private windows');
  });
});

test('every map offered for OpenArena is in the data pack, and the reverse', () => {
  const published = manifest.files.flatMap(entry => ('map' in entry ? [entry.map] : []));
  expect(FREE_MAPS.map(map => map.id).sort()).toEqual(published.sort() as string[]);
});

test('maps are grouped by kind of game', () => {
  const groups = groupMaps(FREE_MAPS);
  expect(groups.flatMap(([, maps]) => maps)).toHaveLength(FREE_MAPS.length);
  expect(groupMaps(FREE_MAPS.filter(map => !map.ctf && !map.duel))).toHaveLength(1);
});

test('a joiner without the files is told what to do', () => {
  const detail = 'The host is playing with Quake III Arena data and you have OpenArena data';
  expect(describeError({ code: 'data', message: detail }).message).toContain('own copy');
});
