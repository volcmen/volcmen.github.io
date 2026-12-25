// Signalling gets one offer to the host of a room and one answer back. It is
// independent of the transport and can be replaced. Everything read here comes
// from strangers: bound it and check it before use.

import { validateSdp } from './transport';

export interface SignallingOptions {
  iceServers: RTCIceServer[];
  signal: AbortSignal;
}

export interface RoomSignalling {
  /** A code for a new room, if the signalling ties the code to its host. */
  createCode?: () => Promise<string>;
  /** Answer every offer sent to this room until the returned close is called. */
  host: (
    code: string,
    answer: (offer: string) => Promise<string>,
    options: SignallingOptions,
  ) => Promise<{ close: () => Promise<void> }>;
  /** Send an offer to the room's host and resolve with its answer. */
  join: (code: string, offer: string, options: SignallingOptions) => Promise<string>;
}

export class RoomNotFoundError extends Error {
  constructor(code: string) {
    super(`No host answered in room ${formatRoomCode(code)}. Check the code and try again.`);
    this.name = 'RoomNotFoundError';
  }
}

// 32 symbols without 0/O and 1/I, so a random byte maps to one without bias.
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const CODE_LENGTH = 10;
const LINK_KEY = 'q3room';

/** A room code made from the first ten bytes. */
export function codeFromBytes(bytes: Uint8Array): string {
  return Array.from(bytes.subarray(0, CODE_LENGTH), byte => ALPHABET[byte % ALPHABET.length]).join(
    '',
  );
}

export function createRoomCode(): string {
  return codeFromBytes(crypto.getRandomValues(new Uint8Array(CODE_LENGTH)));
}

export function formatRoomCode(code: string): string {
  return `${code.slice(0, 5)}-${code.slice(5)}`;
}

/** Accepts a room code or an invitation link. Returns null if it is neither. */
export function parseRoomCode(input: string): string | null {
  if (input.length > 2048) return null;
  let text = input.trim();
  const linked = new RegExp(`[#?&]${LINK_KEY}=([^&#]*)`).exec(text);
  if (linked?.[1] !== undefined) text = linked[1];
  const code = text.replace(/[\s-]/g, '').toUpperCase();
  return code.length === CODE_LENGTH && [...code].every(char => ALPHABET.includes(char))
    ? code
    : null;
}

/** The code goes in the fragment, which is never sent to the web server. */
export function roomLink(code: string, pageUrl: string): string {
  const url = new URL(pageUrl);
  url.hash = `${LINK_KEY}=${formatRoomCode(code)}`;
  return url.toString();
}

// Manual copy and paste signalling: `Q3O1.<id>.<data>` is an invitation and
// `Q3A1.<id>.<data>` is the reply. <data> is the deflated session description.

const MAX_MANUAL_CHARS = 12_000;

export type ManualKind = 'invite' | 'reply';
const PREFIX: Record<ManualKind, string> = { invite: 'Q3O1', reply: 'Q3A1' };

async function pipe(
  data: Uint8Array<ArrayBuffer>,
  transform: CompressionStream | DecompressionStream,
  limit: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const reader = new Blob([data]).stream().pipeThrough(transform).getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw new Error('Pasted code is too large');
    }
    chunks.push(value);
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}

export async function encodeManual(kind: ManualKind, id: string, sdp: string): Promise<string> {
  const packed = await pipe(
    new TextEncoder().encode(sdp),
    new CompressionStream('deflate-raw'),
    MAX_MANUAL_CHARS,
  );
  const base64 = btoa(String.fromCharCode(...packed));
  return `${PREFIX[kind]}.${id}.${base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
}

export async function decodeManual(
  kind: ManualKind,
  text: string,
): Promise<{ id: string; sdp: string }> {
  const wrong = new Error(`That is not a valid ${kind} code`);
  if (text.length > MAX_MANUAL_CHARS * 2) throw wrong;
  // Chat programs like to wrap long lines.
  const compact = text.replace(/\s+/g, '');
  const match = /^(Q3[OA]1)\.([0-9a-f]{8})\.([A-Za-z0-9_-]+)$/.exec(compact);
  if (!match || match[1] !== PREFIX[kind] || compact.length > MAX_MANUAL_CHARS) throw wrong;
  const [, , id = '', data = ''] = match;
  try {
    const binary = atob(data.replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
    const sdp = await pipe(bytes, new DecompressionStream('deflate-raw'), 16_384);
    return { id, sdp: validateSdp(new TextDecoder().decode(sdp)) };
  } catch {
    throw wrong;
  }
}
