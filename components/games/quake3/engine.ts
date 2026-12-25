// ioquake3 in the browser. Framework-free: give it an element to draw into.
//
// The client runs in a same-origin iframe (/quake3/client.html), so leaving a
// game releases everything it created. A hosted match runs the dedicated server
// in a web worker. Remote players reach it through WebRTC data channels.
//
// The engine sources, patch and build script are in engines/ioquake3/.

import { netCvars } from './netcode';
import { configPath, openSettings, SETTINGS_HOME } from './settings';
import {
  createRoomCode,
  decodeManual,
  encodeManual,
  formatRoomCode,
  parseRoomCode,
  roomLink,
  type RoomSignalling,
} from './signalling';
import { trysteroSignalling } from './signalling-trystero';
import {
  createWebRtcTransport,
  DEFAULT_ICE_SERVERS,
  type SignalledTransport,
  type TransportEvents,
  type TransportFactory,
} from './transport';

export { formatRoomCode, parseRoomCode, roomLink, type RoomSignalling } from './signalling';
export { trysteroSignalling } from './signalling-trystero';
export type { SignalledTransport, TransportFactory } from './transport';

export interface Quake3DataFile {
  /** Path inside the game directory, for example `pak0.pk3`. */
  name: string;
  /** URL to download, or a file the player selected. */
  source: string | Blob;
  /** Expected SHA-256 in hex. The file is rejected if it differs. */
  sha256?: string;
}

/**
 * The files to load, or a function of the map about to be played. A player who
 * joins calls it with the host's map, so a map pack can be fetched on demand.
 */
export type Quake3Files =
  Quake3DataFile[] | ((map: string) => Quake3DataFile[] | Promise<Quake3DataFile[]>);

export interface MatchSettings {
  /** Map name without extension, for example `oa_dm1`. */
  map: string;
  /**
   * Names of bots to add, or a number of bots for the game to pick. A number
   * uses bot_minplayers, so a bot leaves when a player takes its place.
   */
  bots?: number | string[];
  /** 1 (easy) to 5. */
  skill?: number;
  /** g_gametype: 0 free for all, 1 tournament, 3 team, 4 capture the flag. */
  gameType?: number;
  fragLimit?: number;
  timeLimit?: number;
}

export interface GameOptions {
  files: Quake3Files;
}

export interface HostOptions extends GameOptions, MatchSettings {
  /** Including the host. 2 to 16, default 8. */
  maxPlayers?: number;
  /**
   * How players find the room. Default: public relays through Trystero. Pass
   * null to contact no signalling service and use invitations only.
   */
  signalling?: RoomSignalling | null;
}

export interface JoinOptions extends GameOptions {
  /** A room code or an invitation link. */
  room: string;
  signalling?: RoomSignalling;
}

export interface ManualJoinOptions extends GameOptions {
  /** Invitation code pasted from the host. */
  invite: string;
}

export type Quake3Phase =
  | 'idle'
  | 'signalling'
  | 'awaiting-host'
  | 'loading-data'
  | 'starting-server'
  | 'connecting'
  | 'playing';

export type Quake3ErrorCode =
  'invalid-room-code' | 'room-not-found' | 'data' | 'download' | 'connect' | 'engine' | 'aborted';

export class Quake3Error extends Error {
  constructor(
    readonly code: Quake3ErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'Quake3Error';
  }
}

export type Quake3Event =
  | { type: 'phase'; phase: Quake3Phase }
  | { type: 'progress'; loadedBytes: number; totalBytes: number | null; file: string }
  | { type: 'room'; code: string; link: string }
  | { type: 'peers'; event: 'join' | 'leave'; peerId: string; count: number }
  | { type: 'log'; source: 'client' | 'server'; line: string }
  | { type: 'error'; error: Quake3Error }
  /** The game stopped without leave() being called. */
  | { type: 'ended'; reason: string };

export interface Quake3Options {
  /** The client iframe is appended here and fills it. */
  container: HTMLElement;
  onEvent?: (event: Quake3Event) => void;
  /** Prefix of the static site, default NEXT_PUBLIC_BASE_PATH. */
  basePath?: string;
  /** Game directory of the data files, default `baseoa`. */
  baseGame?: string;
  playerName?: string;
  iceServers?: RTCIceServer[];
  transport?: TransportFactory;
}

export interface ServerStatus {
  info: Record<string, string>;
  players: { name: string; score: number; ping: number }[];
}

export interface Quake3Engine {
  /** Runs entirely in the page and pauses when the page is hidden. */
  singlePlayer: (options: GameOptions & MatchSettings) => Promise<void>;
  host: (options: HostOptions) => Promise<{ code: string; link: string }>;
  join: (options: JoinOptions) => Promise<void>;
  /** Host: create an invitation code to send to one player. */
  createInvite: () => Promise<string>;
  /** Host: paste the reply that the invited player sent back. */
  acceptReply: (reply: string) => Promise<void>;
  /**
   * Player: answer an invitation. Send `reply` to the host; `joined` resolves
   * once the host has pasted it and the game has started.
   */
  joinWithInvite: (options: ManualJoinOptions) => Promise<{
    reply: string;
    joined: Promise<void>;
  }>;
  /** Players and settings of the current hosted or joined match. */
  serverStatus: () => Promise<ServerStatus | null>;
  /** Run a console command in the local client. */
  command: (text: string) => void;
  focus: () => void;
  leave: () => Promise<void>;
  /** Leave and remove page listeners. The object cannot be used afterwards. */
  dispose: () => Promise<void>;
}

// Synthetic engine addresses, as big-endian IPv4. Peers never choose them.
const ip = (a: number, b: number, c: number, d: number) =>
  ((a << 24) | (b << 16) | (c << 8) | d) >>> 0;
const SERVER_LOCAL_IP = ip(10, 0, 0, 1); // the worker, seen by the host's client
const LOCAL_CLIENT_IP = ip(10, 0, 0, 2); // the host's client, seen by the worker
const QUERY_IP = ip(127, 0, 0, 2); // status queries from the host page
const REMOTE_HOST_IP = ip(198, 18, 0, 1); // the host, seen by a remote player
const PEER_NET = ip(198, 18, 1, 0); // remote players, seen by the worker
const PORT = 27960;
/** The data sets the page offers, by game directory. */
const GAME_NAMES: Record<string, string> = {
  baseoa: 'OpenArena',
  demoq3: 'Quake III demo',
  baseq3: 'Quake III Arena',
};

const HOST_PEER = 'host';
const CA_DISCONNECTED = 1;
const CA_CONNECTED = 5;
const CA_ACTIVE = 8;
const CONNECT_TIMEOUT_MS = 90_000;
const SERVER_TIMEOUT_MS = 90_000;
const RESIZE_SETTLE_MS = 750;
const MAX_PIXEL_RATIO = 1.5;
const MAX_VIDEO_SIDE = 1920;
const HIDDEN_TICK_MS = 50;
const SAVE_SETTINGS_MS = 2000;

interface ClientHandle {
  push: (ip: number, port: number, data: Uint8Array<ArrayBuffer>) => void;
  command: (text: string) => void;
  cvar: (name: string) => string;
  state: () => number;
  tick: () => void;
  focus: () => void;
  /** The engine's q3config.cfg, or null before it has written one. */
  config: () => string | null;
}

interface ClientBoot {
  args: string[];
  baseGame: string;
  files: LoadedFile[];
  /** Written to configPath before the engine starts, unless empty. */
  config: string;
  configPath: string;
  onPacket: (ip: number, port: number, data: Uint8Array<ArrayBuffer>) => void;
  onPrint: (line: string) => void;
  onAbort: (reason: string) => void;
  /** `reason` is the engine's error message when `code` is not zero. */
  onExit: (code: number, reason: string) => void;
}

type ClientWindow = Window & { q3boot?: (boot: ClientBoot) => Promise<ClientHandle> };

interface LoadedFile {
  name: string;
  blob: Blob;
}

type WorkerMessage =
  | { type: 'packet'; ip: number; port: number; data: Uint8Array<ArrayBuffer> }
  | { type: 'print'; line: string }
  | { type: 'ready' }
  | { type: 'abort'; reason: string }
  | { type: 'exit'; code: number; reason: string };

interface Session {
  kind: 'single' | 'host' | 'join';
  abort: AbortController;
  cleanups: (() => void)[];
  client?: ClientHandle;
  playing?: boolean;
  saveSettings?: () => void;
  iframe?: HTMLIFrameElement;
  worker?: Worker;
  transport?: SignalledTransport;
  roomClose?: () => Promise<void>;
  statusWaiters: Map<string, (status: ServerStatus) => void>;
  /** The first failure, which later rejections of the same session report too. */
  failure?: Quake3Error;
  connected: Set<string>;
  peerIps: Map<string, number>;
  ipPeers: Map<number, string>;
  nextPeer: number;
  /** One answer per offer, because a joiner repeats an offer whose answer it missed. */
  answers: Map<string, { peerId: string; answer: Promise<string> }>;
  /** The invitation nobody has replied to, and the one being made. */
  invite?: string;
  inviting?: Promise<string>;
}

/**
 * Runs one step of a download. Browsers only say "Failed to fetch", so name the
 * file and the likely cause.
 */
async function download<T>(
  name: string,
  step: () => Promise<T>,
  cause: string,
  signal?: AbortSignal,
): Promise<T> {
  try {
    return await step();
  } catch (error) {
    signal?.throwIfAborted();
    const reason = error instanceof Error ? error.message : String(error);
    throw new Quake3Error('download', `Could not download ${name}: ${cause} (${reason})`);
  }
}

const NO_ANSWER = 'the site did not answer';
const CUT_SHORT = 'the download stopped, or the disk is full';

/**
 * The files of a data pack described by manifest.json: everything marked
 * required, plus the listed maps (default: all of them, so that any host's map
 * can be joined and map votes work).
 */
export async function dataPackFiles(
  options: { baseUrl?: string; maps?: string[] } = {},
): Promise<Quake3DataFile[]> {
  const baseUrl = options.baseUrl ?? `${process.env.NEXT_PUBLIC_BASE_PATH ?? ''}/quake3/data`;
  const name = 'manifest.json';
  const response = await download(name, () => fetch(`${baseUrl}/${name}`), NO_ANSWER);
  if (!response.ok) {
    throw new Quake3Error('download', `Could not download ${name}: HTTP ${response.status}`);
  }
  const manifest = (await response.json()) as {
    files: { file: string; sha256?: string; required?: boolean; map?: string }[];
  };
  return manifest.files
    .filter(entry => entry.required || (entry.map && (options.maps?.includes(entry.map) ?? true)))
    .map(({ file, sha256 }) => ({ name: file, source: `${baseUrl}/${file}`, sha256 }));
}

/** Render size for a frame of the given CSS size, without going desktop sized. */
export function videoSize(width: number, height: number, pixelRatio: number) {
  const [w, h] = width > 0 && height > 0 ? [width, height] : [640, 480];
  const ratio = Math.min(pixelRatio || 1, MAX_PIXEL_RATIO);
  const scale = Math.min(ratio, MAX_VIDEO_SIDE / Math.max(w, h));
  return { width: Math.round(w * scale), height: Math.round(h * scale) };
}

async function checkHash(
  name: string,
  blob: Blob,
  expected: string,
  advice = 'Reload the page.',
): Promise<void> {
  if (!crypto.subtle) {
    throw new Quake3Error('data', 'Checking the game data needs an HTTPS page');
  }
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  const actual = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0'));
  if (actual.join('') !== expected.toLowerCase()) {
    throw new Quake3Error('data', `${name} is damaged or out of date. ${advice}`);
  }
}

/** Settle as soon as the session is aborted, even if the promise never does. */
function abortable<T>(promise: T | Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    if (signal.aborted) return abort();
    signal.addEventListener('abort', abort, { once: true });
    Promise.resolve(promise)
      .then(resolve, reject)
      .finally(() => signal.removeEventListener('abort', abort));
  });
}

/** Names in a zip file, read from its central directory. */
async function zipEntries(blob: Blob): Promise<string[]> {
  const tail = new DataView(await blob.slice(-65_557).arrayBuffer());
  for (let end = tail.byteLength - 22; end >= 0; end--) {
    if (tail.getUint32(end, true) !== 0x06054b50) continue;
    const size = tail.getUint32(end + 12, true);
    const offset = tail.getUint32(end + 16, true);
    const bytes = new Uint8Array(await blob.slice(offset, offset + size).arrayBuffer());
    const view = new DataView(bytes.buffer);
    const names: string[] = [];
    for (let at = 0; at + 46 <= size && view.getUint32(at, true) === 0x02014b50;) {
      const length = view.getUint16(at + 28, true);
      names.push(new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + length)));
      at += 46 + length + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    }
    return names;
  }
  throw new Error('not a zip file');
}

/** Fail with a readable message before the engine fails with an obscure one. */
async function checkData(files: LoadedFile[], baseGame: string, map: string): Promise<void> {
  if (baseGame === 'baseq3') {
    // Retail data: the engine refuses to start without the 1.32 point release.
    const names = new Set(files.map(file => file.name.toLowerCase()));
    const missing = Array.from({ length: 9 }, (_, i) => `pak${i}.pk3`).filter(
      name => !names.has(name),
    );
    if (missing.length) {
      throw new Quake3Error('data', `Quake III data is incomplete. Missing: ${missing.join(', ')}`);
    }
  }
  const wanted = `maps/${map}.bsp`.toLowerCase();
  for (const file of files) {
    if (!file.name.toLowerCase().endsWith('.pk3')) continue;
    const entries = await zipEntries(file.blob).catch(() => {
      throw new Quake3Error('data', `${file.name} is not a pk3 file`);
    });
    if (entries.some(entry => entry.toLowerCase() === wanted)) return;
  }
  throw new Quake3Error('data', `The map ${map} is not in your game data`);
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const done = () => {
      signal?.removeEventListener('abort', cancel);
      resolve();
    };
    const timer = setTimeout(done, ms);
    const cancel = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    signal?.addEventListener('abort', cancel, { once: true });
  });

const randomHex = (bytes: number) =>
  Array.from(crypto.getRandomValues(new Uint8Array(bytes)), byte =>
    byte.toString(16).padStart(2, '0'),
  ).join('');

function checkName(value: string, what: string): string {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(value)) {
    throw new Quake3Error('engine', `Invalid ${what}: ${value}`);
  }
  return value;
}

const cleanPlayerName = (name: string) =>
  name.replace(/[^\x20-\x7e]|[;"\\%+]/g, '').slice(0, 31) || 'Player';

const dotted = (address: number) => [24, 16, 8, 0].map(bit => (address >>> bit) & 255).join('.');

const integer = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, Math.trunc(value) || min));

// Connectionless engine packets start with four 0xff bytes.
function oob(text: string): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(4 + text.length).fill(255, 0, 4);
  for (let i = 0; i < text.length; i++) bytes[4 + i] = text.charCodeAt(i) & 255;
  return bytes;
}

function parseStatus(data: Uint8Array): { challenge: string; status: ServerStatus } | null {
  if (data.length < 4 || data[0] !== 255 || data[1] !== 255) return null;
  const [command, infoLine = '', ...rows] = new TextDecoder().decode(data.subarray(4)).split('\n');
  if (command !== 'statusResponse') return null;
  const info: Record<string, string> = Object.create(null) as Record<string, string>;
  const parts = infoLine.split('\\');
  for (let i = 1; i + 1 < parts.length; i += 2) info[parts[i] as string] = parts[i + 1] as string;
  const players = rows.flatMap(row => {
    const match = /^(-?\d+) (-?\d+) "(.*)"$/.exec(row);
    return match ? [{ score: Number(match[1]), ping: Number(match[2]), name: match[3] ?? '' }] : [];
  });
  return { challenge: info.challenge ?? '', status: { info: { ...info }, players } };
}

export function createQuake3(options: Quake3Options): Quake3Engine {
  const basePath = options.basePath ?? process.env.NEXT_PUBLIC_BASE_PATH ?? '';
  const baseGame = checkName(options.baseGame ?? 'baseoa', 'game directory');
  const iceServers = options.iceServers ?? DEFAULT_ICE_SERVERS;
  const playerName = cleanPlayerName(options.playerName ?? 'Player');
  const createTransport = options.transport ?? createWebRtcTransport;

  // Run the game modules as bytecode: there is no native or JIT VM in wasm.
  const commonCvars = [
    ['vm_game', '1'],
    ['vm_cgame', '1'],
    ['vm_ui', '1'],
  ];

  let session: Session | null = null;
  let leaving: Promise<void> = Promise.resolve();
  let disposed = false;
  // Counts calls to leave(), so that a start can tell it has been overtaken.
  let generation = 0;

  const emit = (event: Quake3Event) => options.onEvent?.(event);
  const phase = (value: Quake3Phase) => emit({ type: 'phase', phase: value });
  const current = (s: Session) => session === s && !s.abort.signal.aborted;

  async function begin(kind: Session['kind']): Promise<Session> {
    if (disposed) throw new Quake3Error('aborted', 'The engine was disposed');
    const left = leave();
    const turn = generation;
    await left;
    if (disposed || turn !== generation) throw new Quake3Error('aborted', 'Cancelled');
    session = {
      kind,
      abort: new AbortController(),
      cleanups: [],
      statusWaiters: new Map(),
      connected: new Set(),
      peerIps: new Map(),
      ipPeers: new Map(),
      nextPeer: 1,
      answers: new Map(),
    };
    return session;
  }

  /** Report a failure and release the session it belongs to. */
  function failureCode(error: unknown): Quake3Error['code'] {
    const name = error instanceof Error ? error.name : '';
    if (name === 'RoomNotFoundError') return 'room-not-found';
    return name === 'NoNetworkError' ? 'connect' : 'engine';
  }

  async function fail(s: Session, error: unknown): Promise<Quake3Error> {
    if (s.failure) {
      await leaving;
      return s.failure;
    }
    const result = s.abort.signal.aborted
      ? new Quake3Error('aborted', 'Cancelled')
      : error instanceof Quake3Error
        ? error
        : new Quake3Error(
            failureCode(error),
            error instanceof Error ? error.message : String(error),
          );
    if (session === s) {
      s.failure = result;
      await leave();
      if (result.code !== 'aborted') emit({ type: 'error', error: result });
    } else {
      await leaving;
    }
    return result;
  }

  function end(s: Session, reason: string) {
    if (!current(s)) return;
    void leave().then(() => emit({ type: 'ended', reason }));
  }

  async function loadFiles(s: Session, source: Quake3Files, map: string): Promise<LoadedFile[]> {
    checkName(map, 'map name');
    phase('loading-data');
    const files = await abortable(
      typeof source === 'function' ? source(map) : source,
      s.abort.signal,
    );
    const loaded: LoadedFile[] = [];
    for (const { name, source, sha256 } of files) {
      s.abort.signal.throwIfAborted();
      if (!/^(?:[\w+-][\w.+-]*\/)*[\w+-][\w.+-]*$/.test(name)) {
        throw new Quake3Error('data', `Invalid data file name: ${name}`);
      }
      if (typeof source !== 'string') {
        if (sha256) {
          const advice =
            baseGame === 'demoq3'
              ? 'Get the demo again.'
              : 'Copy it again from a Quake III Arena install patched to 1.32.';
          await checkHash(name, source, sha256, advice);
        }
        loaded.push({ name, blob: source });
        continue;
      }
      const { signal } = s.abort;
      const response = await download(name, () => fetch(source, { signal }), NO_ANSWER, signal);
      const { body } = response;
      if (!response.ok || !body) {
        throw new Quake3Error('download', `Could not download ${name}: HTTP ${response.status}`);
      }
      const totalBytes = Number(response.headers.get('content-length')) || null;
      let loadedBytes = 0;
      const counter = new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
        transform(chunk, controller) {
          loadedBytes += chunk.byteLength;
          emit({ type: 'progress', loadedBytes, totalBytes, file: name });
          controller.enqueue(chunk);
        },
      });
      const blob = await download(
        name,
        () => new Response(body.pipeThrough(counter)).blob(),
        CUT_SHORT,
        signal,
      );
      if (sha256) await checkHash(name, blob, sha256);
      loaded.push({ name, blob });
    }
    await checkData(loaded, baseGame, map);
    s.abort.signal.throwIfAborted();
    return loaded;
  }

  // Browsers stop requestAnimationFrame in hidden pages, which would silence a
  // networked client until the server dropped it. Worker timers keep running.
  function tickWhileHidden(s: Session) {
    const url = URL.createObjectURL(
      new Blob([`setInterval(() => postMessage(0), ${HIDDEN_TICK_MS})`], {
        type: 'text/javascript',
      }),
    );
    const ticker = new Worker(url);
    URL.revokeObjectURL(url);
    ticker.onmessage = () => {
      if (document.hidden && current(s)) s.client?.tick();
    };
    s.cleanups.push(() => ticker.terminate());
  }

  async function startClient(
    s: Session,
    files: LoadedFile[],
    commands: string[],
    onPacket: ClientBoot['onPacket'],
  ): Promise<ClientHandle> {
    s.abort.signal.throwIfAborted();
    const iframe = document.createElement('iframe');
    iframe.title = 'Quake III';
    iframe.allow = 'autoplay; fullscreen';
    iframe.style.cssText = 'display:block;width:100%;height:100%;border:0';
    s.iframe = iframe;
    await new Promise<void>((resolve, reject) => {
      iframe.onload = () => resolve();
      iframe.onerror = () => reject(new Quake3Error('engine', 'Could not load the engine page'));
      s.abort.signal.addEventListener('abort', () => reject(s.abort.signal.reason));
      iframe.src = `${basePath}/quake3/client.html`;
      options.container.appendChild(iframe);
    });
    s.abort.signal.throwIfAborted();
    const frame = iframe.contentWindow as ClientWindow | null;
    if (!frame?.q3boot) throw new Quake3Error('engine', 'The engine page is missing');

    const settings = openSettings(baseGame);
    const role = s.kind === 'join' ? 'guest' : s.kind === 'host' ? 'hostClient' : null;
    const args = [
      ['fs_homepath', SETTINGS_HOME],
      ['com_basegame', baseGame],
      ['com_introplayed', '1'],
      ...videoCvars(),
      // Otherwise SDL takes over the screen and hides the page's own controls.
      ['r_fullscreen', '0'],
      ['net_enabled', '1'],
      ['sv_pure', '0'],
      ['cl_allowDownload', '0'],
      ['name', playerName],
      ...commonCvars,
      ...(role ? netCvars(role, baseGame) : []),
      // The default model is not in these data sets.
      ...(baseGame === 'baseoa' || baseGame === 'demoq3'
        ? [
            ['team_model', 'sarge'],
            ['team_headmodel', 'sarge'],
          ]
        : []),
    ].flatMap(([key, value]) => ['+set', key as string, value as string]);
    args.push(...commands);

    const lastLines: string[] = [];
    const booting = frame.q3boot({
      args,
      baseGame,
      files,
      config: settings.restored,
      configPath: configPath(baseGame),
      onPacket,
      onPrint: line => {
        if (line.trim()) lastLines.push(line);
        if (lastLines.length > 8) lastLines.shift();
        emit({ type: 'log', source: 'client', line });
      },
      onAbort: reason => void fail(s, new Quake3Error('engine', reason)),
      onExit: (code, reason) =>
        // Later, so that the engine has left its own call stack.
        setTimeout(() => {
          // Zero: quit from the console or the game menu.
          if (code === 0) end(s, 'The game was closed');
          else {
            const message = `The game stopped: ${reason || lastLines.join(' ')}`;
            void fail(s, new Quake3Error('engine', message));
          }
        }),
    });
    const client = await Promise.race([
      booting,
      new Promise<never>((_, reject) =>
        s.abort.signal.addEventListener('abort', () => reject(s.abort.signal.reason)),
      ),
    ]);
    s.abort.signal.throwIfAborted();
    s.client = client;
    s.saveSettings = () => settings.save(client.config());
    const autosave = setInterval(() => s.saveSettings?.(), SAVE_SETTINGS_MS);
    s.cleanups.push(() => clearInterval(autosave));
    // The engine cannot rebuild its textures. The match itself runs on, so
    // report this instead of ending the session for everyone.
    frame.document.querySelector('canvas')?.addEventListener('webglcontextlost', event => {
      // Without this the browser never gives a context back to the canvas.
      event.preventDefault();
      const message = 'The browser lost the graphics context. Leave and start again.';
      emit({ type: 'error', error: new Quake3Error('engine', message) });
    });
    client.focus();
    return client;
  }

  function frameSize() {
    const { clientWidth, clientHeight } = options.container;
    return videoSize(clientWidth, clientHeight, window.devicePixelRatio);
  }

  function videoCvars() {
    const { width, height } = frameSize();
    return [
      ['r_mode', '-1'],
      ['r_customwidth', String(width)],
      ['r_customheight', String(height)],
    ];
  }

  // Changing the render size restarts the renderer, which takes a while, so
  // wait for the size to settle and ignore small changes.
  function followSize(s: Session, client: ClientHandle) {
    if (typeof ResizeObserver !== 'function' || !s.iframe) return;
    let applied = frameSize();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const apply = () => {
      const next = frameSize();
      const differs = (a: number, b: number) => Math.abs(a - b) > b * 0.1;
      if (!current(s) || document.hidden) return;
      if (!differs(next.width, applied.width) && !differs(next.height, applied.height)) return;
      applied = next;
      client.command(
        `set r_customwidth ${next.width}; set r_customheight ${next.height}; vid_restart`,
      );
    };
    const observer = new ResizeObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(apply, RESIZE_SETTLE_MS);
    });
    observer.observe(s.iframe);
    s.cleanups.push(() => {
      clearTimeout(timer);
      observer.disconnect();
    });
  }

  /** Resolve once the client is in the game, then watch for disconnection. */
  async function watchClient(s: Session): Promise<void> {
    const client = s.client;
    if (!client) throw new Quake3Error('engine', 'No client');
    phase('connecting');
    const deadline = Date.now() + CONNECT_TIMEOUT_MS;
    // In single player nobody else is involved, so do not blame a connection.
    const code = s.kind === 'single' ? 'engine' : 'connect';
    let connected = false;
    for (;;) {
      await sleep(200, s.abort.signal);
      const state = client.state();
      if (state >= CA_CONNECTED) connected = true;
      if (state === CA_ACTIVE) break;
      const message = client.cvar('com_errorMessage');
      if (message || (connected && state <= CA_DISCONNECTED)) {
        throw new Quake3Error(code, message || 'The server closed the connection');
      }
      if (Date.now() > deadline) {
        throw new Quake3Error(code, 'Timed out while connecting to the game');
      }
    }
    s.playing = true;
    followSize(s, client);
    phase('playing');
    s.abort.signal.throwIfAborted();
    // Single player keeps the game's main menu, except with the player's own
    // Quake III: that menu asks for the CD key, so leaving ends the game.
    if (s.kind === 'single' && baseGame !== 'baseq3') return;
    const gone = s.kind === 'single' ? 'You left the match' : 'Disconnected from the game';
    // Twice in a row in single player, so that a passing state does not end it.
    const needed = s.kind === 'single' ? 2 : 1;
    let polls = 0;
    const watch = setInterval(() => {
      polls = current(s) && client.state() <= CA_DISCONNECTED ? polls + 1 : 0;
      if (polls === needed) end(s, client.cvar('com_errorMessage') || gone);
    }, 500);
    s.cleanups.push(() => clearInterval(watch));
  }

  function matchCommands(settings: MatchSettings): string[] {
    const commands = [
      // Told to joiners: the game's own `gamename` is baseq3 for the demo too.
      `sets web_data ${baseGame}`,
      `set g_gametype ${integer(settings.gameType ?? 0, 0, 7)}`,
      `set g_spSkill ${integer(settings.skill ?? 2, 1, 5)}`,
    ];
    if (settings.fragLimit !== undefined) {
      commands.push(`set fraglimit ${integer(settings.fragLimit, 0, 999)}`);
    }
    if (settings.timeLimit !== undefined) {
      commands.push(`set timelimit ${integer(settings.timeLimit, 0, 999)}`);
    }
    // In team games, put players on a team instead of leaving them spectating.
    commands.push('set g_teamAutoJoin 1');
    commands.push('set bot_enable 1', `map ${checkName(settings.map, 'map name')}`);
    if (Array.isArray(settings.bots)) {
      const skill = integer(settings.skill ?? 2, 1, 5);
      for (const bot of settings.bots.slice(0, 15)) {
        commands.push(`addbot ${checkName(bot, 'bot name')} ${skill}`);
      }
    }
    return commands;
  }

  async function singlePlayer(settings: GameOptions & MatchSettings): Promise<void> {
    const s = await begin('single');
    try {
      const commands = matchCommands(settings);
      if (typeof settings.bots === 'number') {
        commands.splice(-1, 0, `set bot_minplayers ${integer(settings.bots, 0, 15) + 1}`);
      }
      const files = await loadFiles(s, settings.files, settings.map);
      const client = await startClient(s, files, ['+set', 'sv_maxclients', '16'], () => undefined);
      for (const command of commands) client.command(command);
      await watchClient(s);
    } catch (error) {
      throw await fail(s, error);
    }
  }

  // --- hosting -------------------------------------------------------------

  function hostEvents(s: Session): TransportEvents {
    return {
      connected(peerId) {
        s.connected.add(peerId);
        emit({ type: 'peers', event: 'join', peerId, count: s.connected.size });
      },
      disconnected(peerId) {
        const address = s.peerIps.get(peerId);
        forgetPeer(s, peerId);
        if (s.connected.delete(peerId)) {
          // Otherwise the server holds the slot until it times out, and a player
          // who rejoins a small match finds it full.
          if (address !== undefined) {
            s.worker?.postMessage({ type: 'command', text: `web_drop ${dotted(address)}` });
          }
          emit({ type: 'peers', event: 'leave', peerId, count: s.connected.size });
        }
      },
      message(peerId, data) {
        const address = s.peerIps.get(peerId);
        if (address === undefined) return;
        s.worker?.postMessage({ type: 'packet', ip: address, port: PORT, data }, [data.buffer]);
      },
    };
  }

  function addPeer(s: Session, peerId: string) {
    const address = (PEER_NET + s.nextPeer++) >>> 0;
    s.peerIps.set(peerId, address);
    s.ipPeers.set(address, peerId);
  }

  function forgetPeer(s: Session, peerId: string) {
    const address = s.peerIps.get(peerId);
    if (address !== undefined) s.ipPeers.delete(address);
    s.peerIps.delete(peerId);
    for (const [offer, held] of s.answers) if (held.peerId === peerId) s.answers.delete(offer);
  }

  function answerOffer(s: Session, offer: string): Promise<string> {
    const transport = s.transport;
    if (!transport || !current(s)) return Promise.reject(new Error('The room is closed'));
    const held = s.answers.get(offer);
    if (held) return held.answer;
    const peerId = randomHex(4);
    addPeer(s, peerId);
    const answer = transport.createAnswer(peerId, offer).catch((error: unknown) => {
      forgetPeer(s, peerId);
      throw error;
    });
    s.answers.set(offer, { peerId, answer });
    return answer;
  }

  async function startServer(
    s: Session,
    files: LoadedFile[],
    settings: HostOptions,
    maxPlayers: number,
    localPort: MessagePort,
  ): Promise<void> {
    phase('starting-server');
    const worker = new Worker(`${basePath}/quake3/server-worker.js`, { type: 'module' });
    s.worker = worker;
    const commands = matchCommands(settings);
    if (typeof settings.bots === 'number') {
      commands.splice(-1, 0, `set bot_minplayers ${integer(settings.bots, 0, 15) + 1}`);
    }

    await new Promise<void>((resolve, reject) => {
      s.abort.signal.addEventListener('abort', () => reject(s.abort.signal.reason));
      const broken = (reason: string) => {
        const error = new Quake3Error('engine', `The game server stopped: ${reason}`);
        reject(error);
        if (current(s)) void fail(s, error);
      };
      worker.onerror = event => broken(event.message || 'it could not be loaded');
      worker.onmessage = ({ data }: MessageEvent<WorkerMessage>) => {
        if (data.type === 'packet') {
          if (data.ip === QUERY_IP) {
            const parsed = parseStatus(data.data);
            if (parsed) s.statusWaiters.get(parsed.challenge)?.(parsed.status);
            return;
          }
          const peerId = s.ipPeers.get(data.ip);
          if (peerId) s.transport?.send(peerId, data.data);
        } else if (data.type === 'print') {
          emit({ type: 'log', source: 'server', line: data.line });
        } else if (data.type === 'ready') {
          resolve();
        } else if (data.type === 'abort') {
          broken(data.reason);
        } else if (data.type === 'exit' && data.code !== 0) {
          broken(data.reason || `exit code ${data.code}`);
        }
      };
      const args = [
        ['dedicated', '1'],
        ['com_basegame', baseGame],
        ['net_enabled', '1'],
        ['sv_pure', '0'],
        ['sv_maxclients', String(maxPlayers)],
        // Half the default: the server draws nothing.
        ['com_hunkMegs', '64'],
        ['sv_hostname', `${playerName} match`],
        ['sv_allowDownload', '0'],
        ['rconPassword', ''],
        ...commonCvars,
        ...netCvars('server', baseGame),
      ].flatMap(([key, value]) => ['+set', key as string, value as string]);
      worker.postMessage(
        { type: 'boot', args, baseGame, files, localPort, localIp: LOCAL_CLIENT_IP },
        [localPort],
      );
    });
    for (const text of commands) worker.postMessage({ type: 'command', text });

    // The first status reply shows that the map is loaded.
    const deadline = Date.now() + SERVER_TIMEOUT_MS;
    for (;;) {
      const status = await queryHost(s, 500);
      s.abort.signal.throwIfAborted();
      if (status?.info.mapname) return;
      if (Date.now() > deadline) {
        throw new Quake3Error('engine', `The server could not load the map ${settings.map}`);
      }
    }
  }

  function statusRequest(
    s: Session,
    timeout: number,
    send: (packet: Uint8Array<ArrayBuffer>) => void,
  ): Promise<ServerStatus | null> {
    const challenge = randomHex(8);
    return new Promise(resolve => {
      const done = (status: ServerStatus | null) => {
        clearTimeout(timer);
        s.statusWaiters.delete(challenge);
        resolve(status);
      };
      const timer = setTimeout(done, timeout, null);
      s.statusWaiters.set(challenge, done);
      send(oob(`getstatus ${challenge}`));
    });
  }

  const queryHost = (s: Session, timeout: number) =>
    statusRequest(s, timeout, data =>
      s.worker?.postMessage({ type: 'packet', ip: QUERY_IP, port: PORT, data }, [data.buffer]),
    );

  async function host(settings: HostOptions): Promise<{ code: string; link: string }> {
    const s = await begin('host');
    try {
      const maxPlayers = integer(settings.maxPlayers ?? 8, 2, 16);
      const files = await loadFiles(s, settings.files, settings.map);
      const channel = new MessageChannel();
      s.cleanups.push(() => channel.port2.close());
      s.transport = createTransport(hostEvents(s), { iceServers, maxPeers: maxPlayers - 1 });
      await startServer(s, files, settings, maxPlayers, channel.port1);

      const client = await startClient(
        s,
        files,
        ['+connect', '10.0.0.1'],
        (address, port, data) => {
          if (address === SERVER_LOCAL_IP) channel.port2.postMessage({ port, data }, [data.buffer]);
        },
      );
      channel.port2.onmessage = ({
        data,
      }: MessageEvent<Extract<WorkerMessage, { type: 'packet' }>>) =>
        client.push(SERVER_LOCAL_IP, data.port, data.data);
      tickWhileHidden(s);
      await watchClient(s);

      const signalling =
        settings.signalling === undefined ? trysteroSignalling : settings.signalling;
      const code = (await signalling?.createCode?.()) ?? createRoomCode();
      s.abort.signal.throwIfAborted();
      const link = roomLink(code, window.location.href);
      if (signalling) {
        const room = await signalling.host(code, offer => answerOffer(s, offer), {
          iceServers,
          signal: s.abort.signal,
        });
        if (!current(s)) await room.close();
        s.abort.signal.throwIfAborted();
        s.roomClose = room.close;
      }
      emit({ type: 'room', code: formatRoomCode(code), link });
      return { code: formatRoomCode(code), link };
    } catch (error) {
      throw await fail(s, error);
    }
  }

  function connectError(error: unknown): Quake3Error {
    if (error instanceof Quake3Error) return error;
    return new Quake3Error('connect', error instanceof Error ? error.message : String(error));
  }

  async function invite(s: Session, transport: SignalledTransport): Promise<string> {
    // An invitation nobody replied to would hold its slot for ten minutes.
    if (s.invite && !s.connected.has(s.invite)) transport.disconnect(s.invite);
    const id = randomHex(4);
    s.invite = id;
    addPeer(s, id);
    try {
      return await encodeManual('invite', id, await transport.createOffer(id));
    } catch (error) {
      transport.disconnect(id);
      // In a full room the transport never had this peer, so it reports nothing.
      forgetPeer(s, id);
      throw connectError(error);
    }
  }

  function createInvite(): Promise<string> {
    const s = session;
    if (s?.kind !== 'host' || !s.transport) {
      return Promise.reject(new Quake3Error('engine', 'Not hosting'));
    }
    s.inviting ??= invite(s, s.transport).finally(() => (s.inviting = undefined));
    return s.inviting;
  }

  async function acceptReply(reply: string): Promise<void> {
    const s = session;
    if (s?.kind !== 'host' || !s.transport) throw new Quake3Error('engine', 'Not hosting');
    try {
      const { id, sdp } = await decodeManual('reply', reply);
      // From here the invitation is in use, and a new one must not replace it.
      const pending = s.invite === id;
      if (pending) s.invite = undefined;
      await s.transport.acceptAnswer(id, sdp).catch((error: unknown) => {
        if (pending) s.invite ??= id;
        throw error;
      });
    } catch (error) {
      // The match goes on, so only this exchange fails.
      throw connectError(error);
    }
  }

  // --- joining -------------------------------------------------------------

  /** Transport for a player, and a promise for the channel to the host. */
  function playerTransport(s: Session) {
    let opened: () => void;
    let failed: (error: Error) => void;
    const open = new Promise<void>((resolve, reject) => {
      opened = resolve;
      failed = reject;
    });
    // Observed by play(); this only marks an early failure as handled.
    open.catch(() => undefined);
    s.abort.signal.addEventListener('abort', () => failed(new Quake3Error('aborted', 'Cancelled')));
    let connected = false;
    s.transport = createTransport(
      {
        connected: () => {
          connected = true;
          opened();
        },
        disconnected: () => {
          failed(new Quake3Error('connect', 'Could not open a connection to the host'));
          if (!current(s)) return;
          if (s.playing) end(s, 'Lost the connection to the host');
          else if (connected) {
            const message = 'The host left before the game had loaded';
            void fail(s, new Quake3Error('connect', message));
          }
        },
        message: (_, data) => {
          const parsed = parseStatus(data);
          const waiter = parsed && s.statusWaiters.get(parsed.challenge);
          if (parsed && waiter) waiter(parsed.status);
          else s.client?.push(REMOTE_HOST_IP, PORT, data);
        },
      },
      { iceServers, maxPeers: 1 },
    );
    return { transport: s.transport, open };
  }

  /** Ask the host what it is running, before loading any data. */
  async function hostInfo(s: Session): Promise<Record<string, string>> {
    for (let attempt = 0; attempt < 20; attempt++) {
      const status = await statusRequest(s, 1000, data => s.transport?.send(HOST_PEER, data));
      s.abort.signal.throwIfAborted();
      if (status?.info.mapname) return status.info;
    }
    throw new Quake3Error('connect', 'The host did not answer');
  }

  async function play(s: Session, open: Promise<void>, files: Quake3Files): Promise<void> {
    await open;
    phase('connecting');
    const { web_data, gamename = '', mapname = '' } = await hostInfo(s);
    const theirs = web_data ?? gamename;
    if (Object.hasOwn(GAME_NAMES, theirs) && theirs !== baseGame) {
      throw new Quake3Error(
        'data',
        `The host is playing with ${GAME_NAMES[theirs]} data and you have ${GAME_NAMES[baseGame]} data`,
      );
    }
    const loaded = await loadFiles(s, files, mapname);
    await startClient(s, loaded, ['+connect', '198.18.0.1'], (address, _, data) => {
      if (address === REMOTE_HOST_IP) s.transport?.send(HOST_PEER, data);
    });
    tickWhileHidden(s);
    await watchClient(s);
  }

  async function join(settings: JoinOptions): Promise<void> {
    const code = parseRoomCode(settings.room);
    if (!code) {
      const error = new Quake3Error('invalid-room-code', 'That is not a room code or link');
      emit({ type: 'error', error });
      throw error;
    }
    const s = await begin('join');
    try {
      phase('signalling');
      const { transport, open } = playerTransport(s);
      const offer = await transport.createOffer(HOST_PEER);
      s.abort.signal.throwIfAborted();
      const signalling = settings.signalling ?? trysteroSignalling;
      const answer = await signalling.join(code, offer, { iceServers, signal: s.abort.signal });
      s.abort.signal.throwIfAborted();
      await transport.acceptAnswer(HOST_PEER, answer);
      await play(s, open, settings.files);
    } catch (error) {
      throw await fail(s, error);
    }
  }

  async function joinWithInvite(
    settings: ManualJoinOptions,
  ): Promise<{ reply: string; joined: Promise<void> }> {
    // Reject a bad paste before leaving the current game.
    const { id, sdp } = await decodeManual('invite', settings.invite).catch((error: unknown) => {
      throw connectError(error);
    });
    const s = await begin('join');
    try {
      phase('signalling');
      const { transport, open } = playerTransport(s);
      const answer = await transport.createAnswer(HOST_PEER, sdp);
      const reply = await encodeManual('reply', id, answer);
      s.abort.signal.throwIfAborted();
      phase('awaiting-host');
      const joined = play(s, open, settings.files).catch(async (error: unknown) => {
        throw await fail(s, error);
      });
      // The caller may not await this; errors are also reported as events.
      joined.catch(() => undefined);
      return { reply, joined };
    } catch (error) {
      throw await fail(s, error);
    }
  }

  // --- shared --------------------------------------------------------------

  async function serverStatus(): Promise<ServerStatus | null> {
    const s = session;
    if (s?.kind === 'host') return queryHost(s, 2000);
    if (s?.kind !== 'join' || !s.client) return null;
    return statusRequest(s, 2000, data => s.transport?.send(HOST_PEER, data));
  }

  function destroy(s: Session) {
    for (const cleanup of s.cleanups.splice(0)) cleanup();
    s.transport?.close();
    s.worker?.terminate();
    s.iframe?.remove();
  }

  async function shutdown(s: Session) {
    s.abort.abort(new Quake3Error('aborted', 'Cancelled'));
    try {
      // Tell the other side, so that player slots are freed at once.
      if (s.client) {
        s.client.command('disconnect');
        s.client.tick();
      }
      if (s.worker) {
        s.worker.postMessage({ type: 'command', text: 'quit' });
      }
      if (s.client || s.worker) await sleep(200);
    } catch (error) {
      console.warn('Quake III did not shut down cleanly', error);
    } finally {
      // After the last frame, in which the engine wrote any last change.
      s.saveSettings?.();
      destroy(s);
      await s.roomClose?.().catch(error => console.warn('Could not leave the room', error));
    }
  }

  function leave(): Promise<void> {
    generation++;
    const s = session;
    if (!s) return leaving;
    session = null;
    leaving = shutdown(s).then(() => phase('idle'));
    return leaving;
  }

  // Closing or reloading the tab: no time to wait for anything.
  const onPageHide = () => {
    generation++;
    const s = session;
    if (!s) return;
    session = null;
    s.abort.abort(new Quake3Error('aborted', 'Cancelled'));
    try {
      s.client?.command('disconnect');
      s.client?.tick();
    } finally {
      s.saveSettings?.();
      destroy(s);
    }
    void s.roomClose?.();
    phase('idle');
  };
  window.addEventListener('pagehide', onPageHide);

  return {
    singlePlayer,
    host,
    join,
    createInvite,
    acceptReply,
    joinWithInvite,
    serverStatus,
    command: text => session?.client?.command(text),
    focus: () => session?.client?.focus(),
    leave,
    async dispose() {
      disposed = true;
      window.removeEventListener('pagehide', onPageHide);
      await leave();
    },
  };
}
