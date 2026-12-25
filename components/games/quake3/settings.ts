// Keeps the engine's q3config.cfg (key binds, mouse, view, volume) between
// games. The engine's filesystem is in memory, so the file is copied to and
// from localStorage, which also works while the page is closing. No network.

/** fs_homepath of the client: the engine writes its config under here. */
export const SETTINGS_HOME = '/q3home';

export const configPath = (baseGame: string) => `${SETTINGS_HOME}/${baseGame}/q3config.cfg`;

const GAMES = ['baseoa', 'demoq3', 'baseq3'];
const storageKey = (baseGame: string) => `quake3:config:${baseGame}`;
/** Changes on reset, so that a game open in another tab stops saving. */
const RESET_KEY = 'quake3:config-reset';

// The engine writes about 10 KB.
const MAX_SAVED = 32_000;
const MAX_ENGINE = 128_000;

// Only what the player sets for taste. Everything the page sets, and anything
// about video mode, files, network, server or game modules, is left out.
const NUMBERS = new Set(
  [
    'sensitivity',
    'm_pitch',
    'm_yaw',
    'm_forward',
    'm_side',
    'm_filter',
    'cl_freelook',
    'cl_mouseAccel',
    'cl_mouseAccelOffset',
    'cl_mouseAccelStyle',
    'cl_run',
    'cl_yawspeed',
    'cl_pitchspeed',
    'cl_anglespeedkey',
    's_volume',
    's_musicvolume',
    's_doppler',
    's_muteWhenMinimized',
    's_muteWhenUnfocused',
    'r_gamma',
    'r_picmip',
    'r_lodbias',
    'r_subdivisions',
    'r_dynamiclight',
    'r_flares',
    'r_fastsky',
    'r_vertexLight',
    'r_texturebits',
    'r_detailtextures',
    'r_railWidth',
    'r_railCoreWidth',
    'r_railSegmentLength',
    'com_blood',
    'con_autochat',
    'con_notifytime',
    'color1',
    'color2',
    'handicap',
  ].map(name => name.toLowerCase()),
);
const MODELS = new Set(['model', 'headmodel', 'team_model', 'team_headmodel']);

function allowedCvar(name: string, value: string): boolean {
  if (NUMBERS.has(name)) return /^-?\d{0,6}\.?\d{1,8}$/.test(value);
  if (MODELS.has(name)) return /^\*?[\w-]{1,32}(\/[\w-]{1,32})?$/.test(value);
  if (name === 'r_texturemode') return /^GL_[A-Z_]{1,32}$/.test(value);
  if (name === 'sex') return /^\w{1,16}$/.test(value);
  // The game module's own display options, such as cg_fov and the crosshair.
  return /^cg_\w{1,40}$/.test(name) && value.length <= 64;
}

// A key is one printable character other than a quote or semicolon, or a name.
const KEY = String.raw`([!#-:<-~]|\w{2,32})`;
const BIND = new RegExp(`^bind ${KEY} "([ !#-~]{1,256})"$`, 'i');
const SETA = /^seta (\w{1,48}) "([ !#-~]{0,256})"$/i;

/** The lines of a config that are safe to restore, in a stable order. */
export function filterConfig(text: string): string {
  const binds = new Map<string, string>();
  const cvars = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    const bind = BIND.exec(line);
    if (bind) {
      binds.set((bind[1] as string).toLowerCase(), line);
      continue;
    }
    const set = SETA.exec(line);
    const name = set?.[1]?.toLowerCase();
    if (name && allowedCvar(name, set?.[2] as string)) cvars.set(name, line);
  }
  const sorted = (lines: Map<string, string>) =>
    [...lines.keys()].sort().map(key => lines.get(key) as string);
  // The engine's file starts with unbindall, so that a removed bind stays
  // removed. Never without binds to put back.
  const lines = [...(binds.size ? ['unbindall'] : []), ...sorted(binds), ...sorted(cvars)];
  return lines.length ? `${lines.join('\n')}\n` : '';
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

// Reading the property alone throws when the browser blocks storage.
function browserStorage(): Store | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function read(store: Store | null, key: string): string | null {
  try {
    return store?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

/** The settings of one game session. */
export function openSettings(baseGame: string, store = browserStorage()) {
  const reset = read(store, RESET_KEY);
  const saved = read(store, storageKey(baseGame)) ?? '';
  const restored = saved.length <= MAX_SAVED ? filterConfig(saved) : '';
  let last = restored;
  return {
    /** The config to give the engine before it starts, or an empty string. */
    restored,
    /**
     * Takes the engine's current config. Writes only when this game changed
     * something, so an idle game in another tab does not undo newer settings.
     */
    save(text: string | null): void {
      if (!text || text.length > MAX_ENGINE) return;
      const next = filterConfig(text);
      if (!next || next === last || next.length > MAX_SAVED) return;
      if (read(store, RESET_KEY) !== reset) return;
      try {
        store?.setItem(storageKey(baseGame), next);
        last = next;
      } catch {
        // Full or blocked: the game goes on without keeping settings.
      }
    },
  };
}

/** Back to the game's defaults. False if the browser would not do it. */
export function resetSettings(store = browserStorage()): boolean {
  if (!store) return false;
  try {
    for (const game of GAMES) store.removeItem(storageKey(game));
    store.setItem(RESET_KEY, `${Date.now()}-${Math.random()}`);
    return true;
  } catch {
    return false;
  }
}
