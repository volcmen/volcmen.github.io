import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';

import {
  createQuake3,
  dataPackFiles,
  type Quake3Error,
  type Quake3Event,
  videoSize,
} from './engine';
import type { SignalledTransport, TransportEvents, TransportFactory } from './transport';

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

const files = [{ name: 'map.pk3', source: pk3('maps/oa_dm1.bsp') }];
const never = () => new Promise<never>(() => undefined);
const tick = (ms = 20) => new Promise(resolve => setTimeout(resolve, ms));

let workers: FakeWorker[] = [];
let frames = new Set<object>();

// For the parts of the browser that these tests do not look at.
const ignore = () => undefined;

class FakeWorker {
  terminated = false;
  onmessage: unknown = null;
  onerror: unknown = null;
  constructor() {
    workers.push(this);
  }
  postMessage = ignore;
  terminate() {
    this.terminated = true;
  }
}

const container = {
  clientWidth: 800,
  clientHeight: 600,
  appendChild: (frame: object) => void frames.add(frame),
} as unknown as HTMLElement;

const saved = { window: globalThis.window, document: globalThis.document, Worker };

beforeAll(() => {
  Object.assign(globalThis, {
    window: {
      addEventListener: ignore,
      removeEventListener: ignore,
      devicePixelRatio: 1,
      location: { href: 'https://example.test/' },
    },
    document: {
      hidden: false,
      createElement() {
        const frame = { style: {}, remove: () => void frames.delete(frame) };
        return frame;
      },
    },
    Worker: FakeWorker,
  });
});
afterAll(() => void Object.assign(globalThis, saved));
beforeEach(() => {
  workers = [];
  frames = new Set();
});

function stubTransport(info = '') {
  const state = { closed: 0, events: undefined as TransportEvents | undefined };
  const factory: TransportFactory = events => {
    state.events = events;
    const transport: SignalledTransport = {
      createOffer: async () => SDP,
      createAnswer: async () => SDP,
      acceptAnswer: async () => events.connected('host'),
      send(peerId, data) {
        const [, challenge] = new TextDecoder().decode(data.subarray(4)).split(' ');
        const reply = `\xff\xff\xff\xffstatusResponse\n\\mapname\\oa_dm1${info}\\challenge\\${challenge}\n`;
        const bytes = Uint8Array.from(reply, char => char.charCodeAt(0));
        queueMicrotask(() => events.message(peerId, bytes));
      },
      disconnect: ignore,
      close: () => void state.closed++,
    };
    return transport;
  };
  return { state, factory };
}

function setup() {
  const events: Quake3Event[] = [];
  const transport = stubTransport();
  const engine = createQuake3({
    container,
    basePath: '',
    transport: transport.factory,
    onEvent: event => events.push(event),
  });
  return { engine, events, transport: transport.state };
}

const codeOf = (promise: Promise<unknown>) =>
  promise.then(
    () => 'resolved',
    (error: Quake3Error) => error.code,
  );

describe('Quake III engine teardown', () => {
  test('leave during a download cancels it and starts nothing', async () => {
    const { engine } = setup();
    const started = codeOf(engine.host({ files: never, map: 'oa_dm1', signalling: null }));
    await tick();
    await engine.leave();
    expect(await started).toBe('aborted');
    expect(workers).toHaveLength(0);
    expect(frames.size).toBe(0);
  });

  test('leave while the server starts leaves no worker or peer behind', async () => {
    const { engine, transport } = setup();
    const started = codeOf(engine.host({ files, map: 'oa_dm1', signalling: null }));
    await tick();
    expect(workers).toHaveLength(1);
    await engine.leave();
    expect(await started).toBe('aborted');
    expect(workers[0]?.terminated).toBe(true);
    expect(transport.closed).toBe(1);
    expect(frames.size).toBe(0);
  });

  test('dispose while the client page loads removes the frame', async () => {
    const { engine, events } = setup();
    const started = codeOf(engine.singlePlayer({ files, map: 'oa_dm1' }));
    await tick();
    expect(frames.size).toBe(1);
    await engine.dispose();
    expect(await started).toBe('aborted');
    expect(frames.size).toBe(0);
    expect(events.filter(event => event.type === 'error')).toEqual([]);
  });

  test('leave or dispose overtakes a start that is waiting for the last game', async () => {
    for (const stop of ['leave', 'dispose'] as const) {
      workers = [];
      const { engine } = setup();
      const first = codeOf(engine.host({ files, map: 'oa_dm1', signalling: null }));
      await tick();
      // The first game takes a moment to shut down.
      const second = codeOf(engine.host({ files, map: 'oa_dm1', signalling: null }));
      await engine[stop]();
      expect([await first, await second]).toEqual(['aborted', 'aborted']);
      await tick(250);
      expect(workers).toHaveLength(1);
      expect(workers[0]?.terminated).toBe(true);
    }
  });

  test('of two starts, only the later one runs', async () => {
    const { engine } = setup();
    const loaded: string[] = [];
    const load = (map: string) => {
      loaded.push(map);
      return never();
    };
    const first = codeOf(engine.singlePlayer({ files: load, map: 'first' }));
    const second = codeOf(engine.singlePlayer({ files: load, map: 'second' }));
    await tick();
    expect(await first).toBe('aborted');
    expect(loaded).toEqual(['second']);
    await engine.leave();
    expect(await second).toBe('aborted');
  });

  test('dispose is safe to repeat and nothing starts afterwards', async () => {
    const { engine } = setup();
    await Promise.all([engine.dispose(), engine.dispose()]);
    await engine.dispose();
    expect(await codeOf(engine.singlePlayer({ files, map: 'oa_dm1' }))).toBe('aborted');
    expect(frames.size).toBe(0);
  });

  test.each([
    ['\\gamename\\baseq3\\web_data\\demoq3', 'Quake III demo'],
    ['\\gamename\\baseq3', 'Quake III Arena'],
  ])('a joiner with other data is told what the host has: %s', async (info, name) => {
    const transport = stubTransport(info);
    const engine = createQuake3({ container, basePath: '', transport: transport.factory });
    const joined = engine.join({
      room: 'ABCDE-FGH23',
      files: never,
      signalling: {
        host: never,
        join: async () => {
          queueMicrotask(() => transport.state.events?.connected('host'));
          return SDP;
        },
      },
    });
    await expect(joined).rejects.toThrow(`The host is playing with ${name} data`);
  });

  test('a host that drops while the joiner loads ends the join at once', async () => {
    const { engine, events, transport } = setup();
    const joined = codeOf(
      engine.join({
        room: 'ABCDE-FGH23',
        files: never,
        signalling: { host: never, join: async () => SDP },
      }),
    );
    await tick();
    transport.events?.disconnected('host');
    expect(await joined).toBe('connect');
    const errors = events.flatMap(event => (event.type === 'error' ? [event.error.message] : []));
    expect(errors).toEqual(['The host left before the game had loaded']);
  });
});

describe('Quake III game data and video size', () => {
  test('rejects a file whose SHA-256 differs', async () => {
    const { engine } = setup();
    const bad = [{ name: 'map.pk3', source: pk3('maps/oa_dm1.bsp'), sha256: '00'.repeat(32) }];
    expect(await codeOf(engine.singlePlayer({ files: bad, map: 'oa_dm1' }))).toBe('data');
    expect(frames.size).toBe(0);
  });

  test('a failed download names the file and is not an engine fault', async () => {
    const real = globalThis.fetch;
    const failed = () => Promise.reject(new TypeError('Failed to fetch'));
    const cutShort = async () =>
      new Response(
        new ReadableStream({
          pull(controller) {
            controller.error(new TypeError('network error'));
          },
        }),
      );
    const missing = async () => new Response('', { status: 404 });
    const start = () => {
      const files = [{ name: 'oa-base.pk3', source: 'https://example.test/oa-base.pk3' }];
      return setup()
        .engine.singlePlayer({ files, map: 'oa_dm1' })
        .then(
          () => 'resolved',
          (error: Quake3Error) => `${error.code}: ${error.message}`,
        );
    };
    const use = (stub: () => Promise<Response>) => {
      globalThis.fetch = Object.assign(stub, { preconnect: real.preconnect });
    };
    try {
      use(failed);
      expect(await start()).toBe(
        'download: Could not download oa-base.pk3: the site did not answer (Failed to fetch)',
      );
      expect(await codeOf(dataPackFiles())).toBe('download');
      use(cutShort);
      expect(await start()).toBe(
        'download: Could not download oa-base.pk3: the download stopped, or the disk is full (network error)',
      );
      use(missing);
      expect(await start()).toBe('download: Could not download oa-base.pk3: HTTP 404');
    } finally {
      globalThis.fetch = real;
    }
    expect(frames.size).toBe(0);
  });

  test('follows the frame and caps the pixel ratio and size', () => {
    expect(videoSize(800, 600, 1)).toEqual({ width: 800, height: 600 });
    expect(videoSize(800, 600, 3)).toEqual({ width: 1200, height: 900 });
    expect(videoSize(1600, 900, 2)).toEqual({ width: 1920, height: 1080 });
    expect(videoSize(0, 0, 0)).toEqual({ width: 640, height: 480 });
  });
});
