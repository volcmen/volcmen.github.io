// Finding the Quake III Arena 1.32 files: pak0.pk3 from the player's own
// copy, and the free 1.32 point release pak1.pk3 to pak8.pk3 from the site.

export const PAK_SIZES: Record<string, number> = {
  'pak0.pk3': 479_493_658,
  'pak1.pk3': 374_405,
  'pak2.pk3': 7_511_182,
  'pak3.pk3': 276_305,
  'pak4.pk3': 9_600_350,
  'pak5.pk3': 191_872,
  'pak6.pk3': 7_346_884,
  'pak7.pk3': 320_873,
  'pak8.pk3': 454_478,
};

export const RETAIL_NAMES = Object.keys(PAK_SIZES);

/** The base game file the site does not ship; the player picks their own. */
export const USER_PAKS = ['pak0.pk3'];

/** The free 1.32 point release, published in public/quake3/baseq3/. */
export const SITE_PAKS = RETAIL_NAMES.filter(name => !USER_PAKS.includes(name));

export const SITE_PAK_SHA256: Record<string, string> = {
  'pak1.pk3': 'd4ffd60b4b414c3419499e321b6f5c2e933cf082df85823ad2d6ae2f803e1682',
  'pak2.pk3': 'ccae938a2f13a03b24902d675181d516a431699701ed88023a307f34b5bcd58c',
  'pak3.pk3': 'd03c0a0e06b99f9ecca2be7389f57faed406e85f7c09b9c56afdfa53ba25e312',
  'pak4.pk3': 'af5f6d5c82fe4440ae0bb660f0648d1fa1731a9e8305a9eb652aa243428697f1',
  'pak5.pk3': '69f87070ca7719e252a3ba97e6483f6663939c987ede550d1268d4d9a07b45bc',
  'pak6.pk3': 'bb4f0ae2bf603b050fb665436d3178ce7c1c20360e67bacf7c14d93daff38daf',
  'pak7.pk3': 'de6283ce23e3486a2622c5dbf73d3721a59f24debd380e90f43a97d952fea283',
  'pak8.pk3': '812c9e97f231e89cefede3848c6110b7bd34245093af6f22c2cacde3e6b15663',
};

export const isPakName = (name: string) => Object.hasOwn(PAK_SIZES, name.toLowerCase());

export const isUserPak = (name: string) => USER_PAKS.includes(name.toLowerCase());

export interface Candidate {
  /** Path inside what was picked, or just the file name for a loose file. */
  path: string;
  file: File;
}

const sizeMatches = (file: File) => file.size === PAK_SIZES[file.name.toLowerCase()];

const parentOf = (path: string) => path.split('/').at(-2)?.toLowerCase() ?? '';

/** One file per name: the one of the expected size, else the first. */
function onePerName(files: File[], names: string[]): File[] {
  const chosen = new Map<string, File>();
  for (const file of files) {
    const name = file.name.toLowerCase();
    const held = chosen.get(name);
    if (!held || (!sizeMatches(held) && sizeMatches(file))) chosen.set(name, file);
  }
  return names.flatMap(name => chosen.get(name) ?? []);
}

/**
 * pak0.pk3 from the player's baseq3 folder. Team Arena uses the same name in
 * missionpack/, so that folder is never used, and if there is a baseq3/ folder
 * nothing else is. The point release files are supplied by the site.
 */
export function selectPaks(candidates: Candidate[]): File[] {
  const paks = candidates.filter(
    ({ path, file }) => isPakName(file.name) && parentOf(path) !== 'missionpack',
  );
  const base = paks.filter(({ path }) => parentOf(path) === 'baseq3');
  return onePerName(
    (base.length ? base : paks).map(({ file }) => file),
    USER_PAKS,
  );
}

/** Adds a new pick to an earlier one. A new file replaces an old one of the same name. */
export const mergePaks = (held: File[], picked: File[]) =>
  onePerName([...picked, ...held], USER_PAKS);

export const oddSizes = (files: File[]) =>
  files.filter(file => !sizeMatches(file)).map(file => file.name.toLowerCase());

export const fromFileList = (list: ArrayLike<File>): Candidate[] =>
  Array.from(list, file => ({ path: file.webkitRelativePath || file.name, file }));

async function walk(entry: FileSystemEntry, found: Candidate[]): Promise<void> {
  if (entry.isFile) {
    if (!isPakName(entry.name)) return;
    const file = await new Promise<File>((resolve, reject) =>
      (entry as FileSystemFileEntry).file(resolve, reject),
    );
    found.push({ path: entry.fullPath.replace(/^\//, ''), file });
    return;
  }
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  for (;;) {
    // A directory is listed in batches. An empty one marks the end.
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) =>
      reader.readEntries(resolve, reject),
    );
    if (!batch.length) return;
    for (const child of batch) await walk(child, found);
  }
}

/** Files and folders dropped on the page. */
export async function fromDrop(transfer: DataTransfer): Promise<Candidate[]> {
  // The items are gone after the first await, so take the entries at once.
  const entries = Array.from(transfer.items, item => item.webkitGetAsEntry()).filter(
    entry => entry !== null,
  );
  if (!entries.length) return fromFileList(transfer.files);
  const found: Candidate[] = [];
  for (const entry of entries) await walk(entry, found);
  return found;
}
