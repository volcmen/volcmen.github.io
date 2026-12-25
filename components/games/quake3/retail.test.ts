import { describe, expect, test } from 'bun:test';

import { describeError } from './messages';
import { mergePaks, oddSizes, PAK_SIZES, RETAIL_NAMES, selectPaks, USER_PAKS } from './retail-paks';
import { loadPaks, savePaks, storageProblem } from './retail-store';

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
  test('takes only pak0 from baseq3 and never missionpack, wherever they are', () => {
    const base = RETAIL_NAMES.map(name => at(`Games/Quake III Arena/baseq3/${name}`));
    const picked = selectPaks([
      at('Games/Quake III Arena/missionpack/pak0.pk3', 5),
      at('Games/Quake III Arena/demoq3/pak0.pk3'),
      ...base,
      at('Games/Quake III Arena/baseq3/zz-mod.pk3'),
    ]);
    expect(picked).toEqual([base[0]?.file]);
  });

  test('ignores the point release files and does not fill gaps in baseq3 from elsewhere', () => {
    expect(selectPaks([at('q3/baseq3/pak1.pk3'), at('q3/mod/pak0.pk3')])).toEqual([]);
    expect(selectPaks([at('q3/loose/pak0.pk3')])).toHaveLength(1);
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
  const files = new Map<string, Blob>();
  const directory = {
    getFileHandle: async (name: string, options?: { create: boolean }) => {
      if (!files.has(name) && !options?.create) throw new DOMException('', 'NotFoundError');
      return {
        getFile: async () => new File([files.get(name) ?? ''], name),
        createWritable: async () => {
          const parts: BlobPart[] = [];
          const add = (part: BlobPart) => {
            parts.push(part);
            if (new Blob(parts).size > limit) throw new DOMException('', 'QuotaExceededError');
          };
          const stream = new WritableStream<BlobPart>({
            write: add,
            close: () => void files.set(name, new Blob(parts)),
          });
          return Object.assign(stream, {
            write: async (part: BlobPart) => add(part),
            close: async () => void files.set(name, new Blob(parts)),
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
  return { files, get: async () => root as unknown as FileSystemDirectoryHandle };
}

describe('remembering the pak files', () => {
  const set = USER_PAKS.map(name => new File([name], name));

  test('saves a set and loads it again', async () => {
    const store = memoryRoot();
    let last = 0;
    await savePaks(set, done => (last = done), store.get);
    expect(last).toBe(set.length * 'pak0.pk3'.length);
    expect((await loadPaks(store.get))?.map(file => file.name)).toEqual(USER_PAKS);
  });

  test('offers nothing when a saved file is short or missing', async () => {
    const store = memoryRoot();
    await savePaks(set, () => undefined, store.get);
    store.files.set('pak0.pk3', new Blob(['x']));
    expect(await loadPaks(store.get)).toBeNull();
  });

  test('a full disk leaves nothing behind and is explained', async () => {
    const store = memoryRoot(4);
    const error = await savePaks(set, () => undefined, store.get).catch((e: unknown) => e);
    expect(storageProblem(error)).toContain('not enough free space');
    expect(store.files.size).toBe(0);
    expect(storageProblem(new DOMException('', 'SecurityError'))).toContain('Private windows');
  });
});

test('a joiner without the files is told what to do', () => {
  const detail = 'The host is playing with Quake III Arena data and you have OpenArena data';
  expect(describeError({ code: 'data', message: detail }).message).toContain('own copy');
});
