// Room signalling over public Nostr relays using Trystero (MIT). There is no
// server of our own. Session descriptions are encrypted with a key derived from
// the room code before they reach a relay.
//
// The room code never reaches Trystero. Trystero publishes a single SHA-256 of
// the room ID, so both the ID and the password are derived with slow PBKDF2.
//
// The code is also a slow hash of the host's public key, and the host signs its
// answers. A player who knows the code can enter the room, but cannot pose as
// the host.
//
// Needs the dependency "trystero": "0.27.0".

import {
  codeFromBytes,
  RoomNotFoundError,
  type RoomSignalling,
  type SignallingOptions,
} from './signalling';
import { validateSdp } from './transport';

const APP_ID = 'ioquake3-web';
// A join normally takes a second or two.
const ATTEMPT_MS = 12_000;
const ATTEMPTS = 3;
const RECYCLE_MS = 4000;
const KDF_ITERATIONS = 600_000;
const MAX_REPLY_CHARS = 32_768;
const SIGNATURE = { name: 'ECDSA', hash: 'SHA-256' } as const;
const CURVE = { name: 'ECDSA', namedCurve: 'P-256' } as const;

const utf8 = (text: string) => new TextEncoder().encode(text);
const toBase64 = (bytes: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const fromBase64 = (text: string) => Uint8Array.from(atob(text), char => char.charCodeAt(0));

async function slowHash(secret: Uint8Array<ArrayBuffer>, label: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', secret, 'PBKDF2', false, ['deriveBits']);
  const salt = utf8(`${APP_ID}/${label}/v1`);
  const algorithm = { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: KDF_ITERATIONS };
  return new Uint8Array(await crypto.subtle.deriveBits(algorithm, key, 256));
}

const hex = (bytes: Uint8Array) =>
  Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');

const secrets = new Map<string, Promise<{ roomId: string; password: string }>>();

/** What Trystero is given instead of the room code. */
export function roomSecrets(code: string): Promise<{ roomId: string; password: string }> {
  let derived = secrets.get(code);
  if (!derived) {
    derived = Promise.all([
      slowHash(utf8(code), 'room-id'),
      slowHash(utf8(code), 'room-password'),
    ]).then(([roomId, password]) => ({ roomId: hex(roomId), password: hex(password) }));
    secrets.set(code, derived);
  }
  return derived;
}

export const codeForHostKey = async (publicKey: Uint8Array<ArrayBuffer>) =>
  codeFromBytes(await slowHash(publicKey, 'host-key'));

export interface HostIdentity {
  code: string;
  publicKey: ArrayBuffer;
  privateKey: CryptoKey;
}

export async function createHostIdentity(): Promise<HostIdentity> {
  const pair = await crypto.subtle.generateKey(CURVE, false, ['sign', 'verify']);
  const publicKey = await crypto.subtle.exportKey('raw', pair.publicKey);
  return {
    code: await codeForHostKey(new Uint8Array(publicKey)),
    publicKey,
    privateKey: pair.privateKey,
  };
}

/** Covers the offer too, so an answer cannot be replayed to another player. */
async function signedBytes(offer: string, answer: string) {
  const digest = await crypto.subtle.digest('SHA-256', utf8(offer));
  return utf8(`q3web-answer-v1\n${toBase64(digest)}\n${answer}`);
}

export async function signAnswer(identity: HostIdentity, offer: string, sdp: string) {
  const data = await signedBytes(offer, sdp);
  const signature = await crypto.subtle.sign(SIGNATURE, identity.privateKey, data);
  return JSON.stringify({
    key: toBase64(identity.publicKey),
    signature: toBase64(signature),
    sdp,
  });
}

/** The answer's session description, if it comes from the host named by the code. */
export async function verifyAnswer(code: string, offer: string, reply: unknown): Promise<string> {
  if (typeof reply !== 'string' || reply.length > MAX_REPLY_CHARS) {
    throw new Error('Invalid answer');
  }
  const { key, signature, sdp } = JSON.parse(reply) as Record<string, unknown>;
  if (typeof key !== 'string' || typeof signature !== 'string' || key.length !== 88) {
    throw new Error('Invalid answer');
  }
  const answer = validateSdp(sdp);
  const raw = fromBase64(key);
  if ((await codeForHostKey(raw)) !== code) throw new Error('Answer is not from the host');
  const publicKey = await crypto.subtle.importKey('raw', raw, CURVE, false, ['verify']);
  const data = await signedBytes(offer, answer);
  if (!(await crypto.subtle.verify(SIGNATURE, publicKey, fromBase64(signature), data))) {
    throw new Error('Answer is not from the host');
  }
  return answer;
}

async function openRoom(code: string, options: SignallingOptions) {
  const { joinRoom } = await import('trystero');
  const { roomId, password } = await roomSecrets(code);
  options.signal.throwIfAborted();
  const room = joinRoom(
    {
      appId: APP_ID,
      password,
      rtcConfig: { iceServers: options.iceServers },
      maxReceiveBytes: 32_768,
      relayConfig: { warnOnRelayFailure: false },
    },
    roomId,
  );
  return { room, exchange: room.makeAction<string, string>('sdp', { kind: 'request' }) };
}

async function tryJoin(code: string, offer: string, options: SignallingOptions) {
  const { room, exchange } = await openRoom(code, options);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  try {
    return await new Promise<string>((resolve, reject) => {
      const giveUp = () => reject(new RoomNotFoundError(code));
      timer = setTimeout(giveUp, ATTEMPT_MS);
      onAbort = () => reject(options.signal.reason);
      options.signal.addEventListener('abort', onAbort);
      room.onError(error => {
        if (error.code === 'peer-connect-failed') giveUp();
      });
      room.onPeerJoin(({ peerId }) => {
        exchange
          .request(offer, { target: peerId, timeoutMs: ATTEMPT_MS })
          .then(async reply => resolve(await verifyAnswer(code, offer, reply)))
          // Another member that is not the host, or a full room: keep waiting
          // until the deadline.
          .catch(error => console.warn('Room member did not answer', error));
      });
    });
  } finally {
    clearTimeout(timer);
    if (onAbort) options.signal.removeEventListener('abort', onAbort);
    await room.leave();
  }
}

// Private keys of the rooms this page is about to host or is hosting.
const identities = new Map<string, HostIdentity>();

export const trysteroSignalling: RoomSignalling = {
  async createCode() {
    const identity = await createHostIdentity();
    identities.set(identity.code, identity);
    return identity.code;
  },

  async host(code, answer, options) {
    const identity = identities.get(code);
    if (!identity) throw new Error('This room code was not created here');
    let pending = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let closed = false;
    let room: Awaited<ReturnType<typeof openRoom>>['room'];
    // Room changes run one after another.
    let queue: Promise<void> = Promise.resolve();

    const open = async () => {
      const opened = await openRoom(code, options);
      room = opened.room;
      opened.exchange.onRequest(async offer => {
        clearTimeout(timer);
        pending++;
        try {
          const sdp = validateSdp(offer);
          return await signAnswer(identity, sdp, await answer(sdp));
        } finally {
          pending--;
          if (!closed && pending === 0) timer = setTimeout(recycle, RECYCLE_MS);
        }
      });
    };
    // Trystero keeps state about a member that has been and gone, and then
    // ignores it if the same page comes back. Start the room afresh once the
    // answers are delivered.
    const recycle = () => {
      queue = queue
        .then(async () => {
          if (closed || pending > 0) return;
          await room.leave();
          if (!closed) await open();
        })
        .catch(error => console.warn('Could not reopen the room', error));
    };

    await open();
    return {
      close: async () => {
        closed = true;
        identities.delete(code);
        clearTimeout(timer);
        await queue;
        await room.leave();
      },
    };
  },

  async join(code, offer, options) {
    // One attempt can fail although the host is there: after a player has left
    // and come back, Trystero's first connection to the host often does not
    // open, and the next one does. So try afresh a few times.
    for (let attempt = 1; ; attempt++) {
      try {
        return await tryJoin(code, offer, options);
      } catch (error) {
        if (!(error instanceof RoomNotFoundError) || attempt >= ATTEMPTS) throw error;
      }
    }
  },
};
