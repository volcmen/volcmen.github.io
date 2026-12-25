import { crc32, inflateRawSync } from 'node:zlib';

/** One archive member. `raw` holds the bytes exactly as stored (deflated or not). */
export interface Entry {
  name: string;
  method: number;
  crc: number;
  size: number;
  raw: Uint8Array;
}

const END = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
/** 1980-01-01, the DOS epoch, so output does not depend on the clock or time zone. */
const DOS_DATE = 0x21;

export function readZip(data: Uint8Array): Entry[] {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let end = data.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== END) end--;
  if (end < 0) throw new Error('Not a zip archive');
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const entries: Entry[] = [];
  for (let i = 0; i < count; i++) {
    if (view.getUint32(at, true) !== CENTRAL) throw new Error('Bad central directory');
    const method = view.getUint16(at + 10, true);
    const crc = view.getUint32(at + 16, true);
    const packed = view.getUint32(at + 20, true);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const skip = view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(data.subarray(at + 46, at + 46 + nameLength));
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    if (!name.endsWith('/'))
      entries.push({ name, method, crc, size, raw: data.subarray(start, start + packed) });
    at += 46 + nameLength + skip;
  }
  return entries;
}

export function contents(entry: Entry): Uint8Array {
  if (entry.method !== 0 && entry.method !== 8)
    throw new Error(`${entry.name}: unsupported method ${entry.method}`);
  const data = entry.method === 0 ? entry.raw : new Uint8Array(inflateRawSync(entry.raw));
  if (data.length !== entry.size || crc32(data) !== entry.crc)
    throw new Error(`${entry.name}: corrupt`);
  return data;
}

export function must<T>(value: T | null | undefined, what = 'value'): T {
  if (value === null || value === undefined) throw new Error(`Missing ${what}`);
  return value;
}

/** A generated file, stored uncompressed so that no zlib version can change the output. */
export function stored(name: string, text: string): Entry {
  const raw = new TextEncoder().encode(text);
  return { name, method: 0, crc: crc32(raw), size: raw.length, raw };
}

/** Copies every member's stored bytes unchanged: lossless and byte-for-byte reproducible. */
export function writeZip(entries: Entry[]): Uint8Array {
  const local: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = new TextEncoder().encode(entry.name);
    const head = new DataView(new ArrayBuffer(30));
    head.setUint32(0, LOCAL, true);
    head.setUint16(4, 20, true);
    head.setUint16(8, entry.method, true);
    head.setUint16(12, DOS_DATE, true);
    head.setUint32(14, entry.crc, true);
    head.setUint32(18, entry.raw.length, true);
    head.setUint32(22, entry.size, true);
    head.setUint16(26, name.length, true);
    const record = new DataView(new ArrayBuffer(46));
    record.setUint32(0, CENTRAL, true);
    record.setUint16(4, 20, true);
    record.setUint16(6, 20, true);
    record.setUint16(10, entry.method, true);
    record.setUint16(14, DOS_DATE, true);
    record.setUint32(16, entry.crc, true);
    record.setUint32(20, entry.raw.length, true);
    record.setUint32(24, entry.size, true);
    record.setUint16(28, name.length, true);
    record.setUint32(42, offset, true);
    local.push(new Uint8Array(head.buffer), name, entry.raw);
    central.push(new Uint8Array(record.buffer), name);
    offset += 30 + name.length + entry.raw.length;
  }
  const directory = Buffer.concat(central);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, END, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, directory.length, true);
  end.setUint32(16, offset, true);
  return Buffer.concat([...local, directory, new Uint8Array(end.buffer)]);
}
