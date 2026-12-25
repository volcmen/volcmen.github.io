import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';

import { createQuake3, type Quake3Event } from './engine';
import { encodeManual, type RoomSignalling } from './signalling';
import type { SignalledTransport, TransportEvents, TransportFactory } from './transport';

// A hosted match with the server, the client page and WebRTC faked.

const SDP = 'v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n';

/** A zip with only a central directory, which is all the data check reads. */
function pk3(entry: string): Blob {
  const name = new TextEncoder().encode(entry);
  const directory = new Uint8Array(46 + name.length);
  const view = new DataView(directory.buffer);
  view.setUint32(0, 0x02014b50, true);
  view.setUint16(28, name.length, true);
  directory.set(name, 46);
  const end = new Uint8Array(22);
  const tail = new DataView(end.buffer);
  tail.setUint32(0, 0x06054b50, true);
  tail.setUint32(12, directory.length, true);
  return new Blob([directory, end]);
}

interface Message {
  type: string;
  text?: string;
  args?: string[];
  ip?: number;
  data?: Uint8Array;
}

let posted: Message[] = [];
let clientArgs: string[] = [];
let clientExit: (code: number, reason: string) => void = () => undefined;
/** A message from the game server worker. */
let serverSays: (data: unknown) => void = () => undefined;
let events: Quake3Event[] = [];
/** What the fake client says it is doing: 8 is in the game, 1 disconnected. */
let clientState = 8;

class FakeWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: unknown = null;
  terminate = () => undefined;
  postMessage(message: Message) {
    posted.push(message);
    if (message.type === 'boot') serverSays = data => this.onmessage?.({ data });
    const reply = (data: unknown) => queueMicrotask(() => this.onmessage?.({ data }));
    if (message.type === 'boot') reply({ type: 'ready' });
    if (message.type !== 'packet' || !message.data) return;
    const challenge = new TextDecoder().decode(message.data.subarray(4)).split(' ')[1];
    const text = `\xff\xff\xff\xffstatusResponse\n\\mapname\\oa_dm1\\challenge\\${challenge}\n`;
    const data = Uint8Array.from(text, char => char.charCodeAt(0));
    reply({ type: 'packet', ip: message.ip, data });
  }
}

const client = {
  push: () => undefined,
  command: () => undefined,
  cvar: () => '',
  state: () => clientState,
  tick: () => undefined,
  focus: () => undefined,
  config: () => null,
};

const container = {
  clientWidth: 800,
  clientHeight: 600,
  appendChild(frame: { onload?: () => void }) {
    queueMicrotask(() => frame.onload?.());
  },
} as unknown as HTMLElement;

const saved = { window: globalThis.window, document: globalThis.document, Worker };

beforeAll(() => {
  Object.assign(globalThis, {
    window: {
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      devicePixelRatio: 1,
      location: { href: 'https://example.test/' },
    },
    document: {
      hidden: false,
      createElement: () => ({
        style: {},
        remove: () => undefined,
        contentWindow: {
          q3boot: async (boot: { args: string[]; onExit: typeof clientExit }) => {
            clientArgs = boot.args;
            clientExit = boot.onExit;
            return client;
          },
          document: { querySelector: () => null },
        },
      }),
    },
    Worker: FakeWorker,
  });
});
afterAll(() => void Object.assign(globalThis, saved));
beforeEach(() => {
  posted = [];
  clientArgs = [];
  events = [];
  clientState = 8;
});

/** Peers are only names here. A full room refuses as the real transport does. */
function fakeTransport() {
  const peers = new Set<string>();
  const state = {
    peers,
    events: undefined as TransportEvents | undefined,
    answered: 0,
    limit: Infinity,
    failAnswer: false,
  };
  const factory: TransportFactory = events => {
    state.events = events;
    const open = (peerId: string) => {
      if (peers.size >= state.limit) throw new Error('The room is full');
      peers.add(peerId);
    };
    const disconnect = (peerId: string) => {
      if (peers.delete(peerId)) events.disconnected(peerId);
    };
    const transport: SignalledTransport = {
      createOffer: async peerId => {
        open(peerId);
        return SDP;
      },
      createAnswer: async peerId => {
        open(peerId);
        state.answered++;
        if (!state.failAnswer) return `${SDP}a=${peerId}\r\n`;
        disconnect(peerId);
        throw new Error('bad offer');
      },
      acceptAnswer: async () => undefined,
      send: () => undefined,
      disconnect,
      close: () => peers.clear(),
    };
    return transport;
  };
  return { state, factory };
}

async function host(baseGame = 'baseoa') {
  const transport = fakeTransport();
  let answer: ((offer: string) => Promise<string>) | undefined;
  const signalling: RoomSignalling = {
    host: async (_, onOffer) => {
      answer = onOffer;
      return { close: async () => undefined };
    },
    join: async () => SDP,
  };
  const engine = createQuake3({
    container,
    basePath: '',
    baseGame,
    transport: transport.factory,
    onEvent: event => events.push(event),
  });
  // The demo has one pak, and needs no point release files.
  const names =
    baseGame === 'baseq3'
      ? Array.from({ length: 9 }, (_, i) => `pak${i}.pk3`)
      : [baseGame === 'demoq3' ? 'pak0.pk3' : 'map.pk3'];
  const files = names.map(name => ({ name, source: pk3('maps/oa_dm1.bsp') }));
  await engine.host({ files, map: 'oa_dm1', signalling });
  return { engine, transport: transport.state, answer: answer as NonNullable<typeof answer> };
}

/** The value of a +set on a command line. */
const cvar = (args: string[] = [], name: string) => {
  const at = args.indexOf(name);
  return at < 0 ? undefined : args[at + 1];
};

const commands = () =>
  posted.flatMap(message => (message.type === 'command' ? (message.text ?? '') : []));

describe('hosting', () => {
  test('forces the netcode cvars, with lag compensation for OpenArena only', async () => {
    for (const [game, delag] of [
      ['baseoa', '1'],
      ['baseq3', undefined],
    ] as const) {
      posted = [];
      const { engine } = await host(game);
      const server = posted.find(message => message.type === 'boot')?.args;
      expect(cvar(server, 'sv_fps')).toBe('40');
      expect(cvar(server, 'sv_minRate')).toBe('100000');
      expect(cvar(server, 'sv_timeout')).toBe('90');
      expect(cvar(server, 'g_delagHitscan')).toBe(delag);
      expect(cvar(clientArgs, 'snaps')).toBe('40');
      expect(cvar(clientArgs, 'cl_maxpackets')).toBeUndefined();
      await engine.dispose();
    }
  });

  test('hosts the demo from one pak and says which data it is', async () => {
    const { engine } = await host('demoq3');
    expect(commands()).toContain('sets web_data demoq3');
    expect(cvar(clientArgs, 'com_basegame')).toBe('demoq3');
    expect(cvar(clientArgs, 'team_model')).toBe('sarge');
    await engine.dispose();
  });

  test('frees the slot of a player who was connected and left', async () => {
    const { engine, transport, answer } = await host();
    await answer(`${SDP}a=never\r\n`);
    const [never = ''] = transport.peers;
    await answer(SDP);
    const [, joined = ''] = transport.peers;
    transport.events?.disconnected(never);
    transport.events?.connected(joined);
    transport.events?.disconnected(joined);
    expect(commands().filter(text => text.startsWith('web_drop'))).toEqual(['web_drop 198.18.1.2']);
    await engine.dispose();
  });

  test('gives one answer per offer, until that peer is gone', async () => {
    const { engine, transport, answer } = await host();
    const [first, again] = await Promise.all([answer(SDP), answer(SDP)]);
    expect(again).toBe(first);
    expect(await answer(SDP)).toBe(first);
    expect(transport.answered).toBe(1);
    expect(transport.peers.size).toBe(1);
    const [peer = ''] = transport.peers;
    transport.peers.delete(peer);
    transport.events?.disconnected(peer);
    expect(await answer(SDP)).not.toBe(first);
    await engine.dispose();
  });

  test('tries again after an answer that failed', async () => {
    const { engine, transport, answer } = await host();
    transport.failAnswer = true;
    await expect(answer(SDP)).rejects.toThrow('bad offer');
    transport.failAnswer = false;
    expect(await answer(SDP)).toContain('v=0');
    expect(transport.answered).toBe(2);
    await engine.dispose();
  });

  test('a new invitation replaces an unanswered one, not an answered one', async () => {
    const { engine, transport } = await host();
    await engine.createInvite();
    const [first = ''] = transport.peers;
    await engine.createInvite();
    expect(transport.peers.size).toBe(1);
    expect(transport.peers.has(first)).toBe(false);

    const [second = ''] = transport.peers;
    await engine.acceptReply(await encodeManual('reply', second, SDP));
    await engine.createInvite();
    expect(transport.peers.has(second)).toBe(true);
    expect(transport.peers.size).toBe(2);
    await engine.dispose();
  });

  test('two clicks make one invitation, and a full room leaves nothing behind', async () => {
    const { engine, transport } = await host();
    const [a, b] = await Promise.all([engine.createInvite(), engine.createInvite()]);
    expect(a).toBe(b);
    expect(transport.peers.size).toBe(1);

    const [held = ''] = transport.peers;
    await engine.acceptReply(await encodeManual('reply', held, SDP));
    transport.limit = 1;
    await expect(engine.createInvite()).rejects.toThrow('full');
    // The next peer gets the next address: a failed one left no entry to drop.
    transport.limit = Infinity;
    await engine.createInvite();
    const [, next = ''] = transport.peers;
    transport.events?.connected(next);
    transport.events?.disconnected(next);
    expect(commands()).toContain('web_drop 198.18.1.3');
    await engine.dispose();
  });
});

const settled = () => new Promise(resolve => setTimeout(resolve, 300));
const outcome = () =>
  events.flatMap(event =>
    event.type === 'ended' ? event.reason : event.type === 'error' ? event.error.message : [],
  );

describe('the engine stopping by itself', () => {
  test('a quit in the game ends the match and stops the server without an error', async () => {
    await host();
    clientExit(0, '');
    await settled();
    expect(commands()).toContain('quit');
    serverSays({ type: 'exit', code: 0, reason: '' });
    expect(outcome()).toEqual(['The game was closed']);
  });

  test('a fatal error in the client shows its message', async () => {
    await host();
    clientExit(3, 'Hunk_Alloc failed');
    await settled();
    expect(outcome()).toEqual(['The game stopped: Hunk_Alloc failed']);
  });

  test('a fatal error in the server shows its message', async () => {
    await host();
    serverSays({ type: 'exit', code: 3, reason: 'Z_Malloc failed' });
    await settled();
    expect(outcome()).toEqual(['The game server stopped: Z_Malloc failed']);
  });
});

async function single(baseGame: string) {
  const engine = createQuake3({
    container,
    basePath: '',
    baseGame,
    onEvent: event => events.push(event),
  });
  const names =
    baseGame === 'baseq3' ? Array.from({ length: 9 }, (_, i) => `pak${i}.pk3`) : ['map.pk3'];
  const files = names.map(name => ({ name, source: pk3('maps/oa_dm1.bsp') }));
  await engine.singlePlayer({ files, map: 'oa_dm1' });
  return engine;
}

describe('leaving the match in single player', () => {
  test("ends the game with the player's own Quake III", async () => {
    const engine = await single('baseq3');
    clientState = 1;
    await new Promise(resolve => setTimeout(resolve, 1300));
    expect(outcome()).toEqual(['You left the match']);
    await engine.dispose();
  });

  test('a map change or one disconnected poll does not end it', async () => {
    const engine = await single('baseq3');
    // The states of a map change on the local server, then one passing poll.
    for (const state of [5, 4, 1, 8]) {
      clientState = state;
      // Shorter than the time between polls, so only one of them can see it.
      await new Promise(resolve => setTimeout(resolve, 450));
    }
    expect(outcome()).toEqual([]);
    await engine.dispose();
  });

  test('keeps the main menu with free data', async () => {
    const engine = await single('baseoa');
    clientState = 1;
    await new Promise(resolve => setTimeout(resolve, 1300));
    expect(outcome()).toEqual([]);
    await engine.dispose();
  });
});
