/** Parsers for the id Tech 3 formats that name other files. Field offsets follow ioquake3's qfiles.h. */

import { must } from './zip';

const latin1 = new TextDecoder('latin1');

function cString(data: Uint8Array, at: number, length: number): string {
  const field = data.subarray(at, at + length);
  const end = field.indexOf(0);
  return latin1.decode(end < 0 ? field : field.subarray(0, end));
}

const viewOf = (data: Uint8Array) => new DataView(data.buffer, data.byteOffset, data.byteLength);

export function parseBsp(data: Uint8Array): {
  shaders: string[];
  entities: [string, string][];
} {
  if (cString(data, 0, 4) !== 'IBSP') throw new Error('Not a BSP');
  const view = viewOf(data);
  const lump = (index: number) => {
    const offset = view.getInt32(8 + index * 8, true);
    return data.subarray(offset, offset + view.getInt32(12 + index * 8, true));
  };
  const shaders: string[] = [];
  const textures = lump(1); // dshader_t: char[64] and two ints
  for (let at = 0; at < textures.length; at += 72) shaders.push(cString(textures, at, 64));
  const fogs = lump(12); // dfog_t: char[64] and two ints
  for (let at = 0; at < fogs.length; at += 72) shaders.push(cString(fogs, at, 64));
  const entities = [...latin1.decode(lump(0)).matchAll(/"([^"]*)"\s+"([^"]*)"/g)].map(
    (match): [string, string] => [must(match[1]).toLowerCase(), must(match[2])],
  );
  return { shaders, entities };
}

export function parseMd3Shaders(data: Uint8Array): string[] {
  if (cString(data, 0, 4) !== 'IDP3') throw new Error('Not an MD3');
  const view = viewOf(data);
  const names: string[] = [];
  let surface = view.getInt32(100, true);
  for (let i = 0; i < view.getInt32(84, true); i++) {
    const count = view.getInt32(surface + 76, true);
    const first = surface + view.getInt32(surface + 92, true);
    for (let j = 0; j < count; j++) names.push(cString(data, first + j * 68, 64));
    surface += view.getInt32(surface + 104, true);
  }
  return names.filter(Boolean);
}

export function parseSkinShaders(data: Uint8Array): string[] {
  return latin1
    .decode(data)
    .split(/\r?\n/)
    .flatMap(line => {
      const [surface, shader] = line.split(',').map(part => part.trim());
      return surface && shader && !surface.startsWith('tag_') ? [shader] : [];
    });
}

/** Maps each shader name to the images (and sky box stems) that any definition of it uses. */
export function parseShaderScript(data: Uint8Array, into: Map<string, Set<string>>): void {
  const lines = latin1
    .decode(data)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .map(line => line.replace(/\/\/.*/, '').replace(/([{}])/g, ' $1 '));
  let depth = 0;
  let images: Set<string> | undefined;
  for (const line of lines) {
    let words = line.trim().split(/\s+/).filter(Boolean);
    while (words.length > 0) {
      const word = must(words[0]);
      if (word === '{') {
        depth++;
        words = words.slice(1);
      } else if (word === '}') {
        depth--;
        words = words.slice(1);
      } else if (depth === 0) {
        const name = stripExtension(word.toLowerCase().replaceAll('\\', '/'));
        images = into.get(name) ?? new Set();
        into.set(name, images);
        words = words.slice(1);
      } else {
        const rest = words.findIndex(other => other === '{' || other === '}');
        collect(rest < 0 ? words : words.slice(0, rest), must(images));
        words = rest < 0 ? [] : words.slice(rest);
      }
    }
  }
}

function collect([keyword, ...args]: string[], images: Set<string>): void {
  const add = (path?: string) => {
    if (path && !path.startsWith('$') && !path.startsWith('*') && path !== '-') images.add(path);
  };
  switch (keyword?.toLowerCase()) {
    case 'map':
    case 'clampmap':
      add(args[0]);
      break;
    case 'animmap':
      args.slice(1).forEach(add);
      break;
    case 'skyparms':
      for (const box of [args[0], args[2]])
        if (box && box !== '-')
          for (const side of ['rt', 'bk', 'lf', 'ft', 'up', 'dn']) add(`${box}_${side}.tga`);
  }
}

export const stripExtension = (path: string) => path.replace(/\.[^./]*$/, '');

/** String literals of a QVM: everything the game code can name is in its literal segment. */
export function parseQvmStrings(data: Uint8Array): string[] {
  const view = viewOf(data);
  const start = view.getInt32(16, true) + view.getInt32(20, true);
  return latin1
    .decode(data.subarray(start, start + view.getInt32(24, true)))
    .split('\0')
    .filter(Boolean);
}
