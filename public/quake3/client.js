// Runs the ioquake3 client inside its own iframe, so that removing the iframe
// releases everything the engine and SDL created: audio contexts, event
// listeners, the WebGL context and the wasm memory.
//
// The parent page (components/games/quake3/engine.ts) calls window.q3boot().

const canvas = document.getElementById('canvas');
canvas.addEventListener('contextmenu', event => event.preventDefault());
canvas.addEventListener('mousedown', () => canvas.focus());

// SDL asks for the mouse with requestPointerLock(). Ask for movement without the
// system's acceleration, and keep refusals out of the console: browsers refuse
// for about a second after Esc, and the next click asks again.
const lockPointer = canvas.requestPointerLock?.bind(canvas);
if (lockPointer) {
  let raw = true;
  // Older browsers return nothing and ignore the option.
  const ask = async options => lockPointer(options);
  canvas.requestPointerLock = () =>
    ask(raw ? { unadjustedMovement: true } : undefined).catch(error => {
      if (!raw || error?.name !== 'NotSupportedError') return;
      raw = false;
      return ask().catch(() => undefined);
    });
}

const MAX_QUEUE = 512;

window.q3boot = async ({
  args,
  baseGame,
  files,
  config,
  configPath,
  onPacket,
  onPrint,
  onAbort,
  onExit,
}) => {
  const queue = [];
  const push = (ip, port, data) => {
    if (queue.length >= MAX_QUEUE) queue.shift();
    queue.push({ ip, port, data });
  };
  // Built next to this file in public/quake3/, not next to the source.
  const built = new URL('./ioquake3.min.js', import.meta.url).href;
  const factory = (await import(built)).default;
  let loadError;
  let engine;
  // Set once the engine has stopped: its functions must not be called again.
  let exited = false;
  let lastConfig = null;

  const readConfig = () => {
    try {
      return engine.FS.readFile(configPath, { encoding: 'utf8' });
    } catch {
      return null; // Not written yet.
    }
  };
  const call = (name, type, types = [], values = []) => engine.ccall(name, type, types, values);
  const crashed = reason => {
    if (exited) return;
    exited = true;
    onAbort(String(reason));
  };
  // A wasm trap stops the main loop without telling the module.
  const trapped = error => error instanceof WebAssembly.RuntimeError;
  window.addEventListener('error', event => {
    if (trapped(event.error)) crashed(event.error);
  });

  const game = await factory({
    canvas,
    arguments: args,
    q3net: { send: onPacket, recv: () => queue.shift() },
    print: line => onPrint(line),
    printErr: line => onPrint(line),
    onAbort: crashed,
    onExit: code => {
      if (exited) return;
      // The page takes the config, which the engine wrote as it quit, and the
      // error message while the module can still give them.
      lastConfig = readConfig();
      const reason = code ? call('Q3_Cvar', 'string', ['string'], ['com_errorMessage']) : '';
      exited = true;
      onExit(code, reason);
    },
    preRun: [
      instance => {
        engine = instance;
        // The player's saved settings, in place before the engine reads them.
        if (config) {
          instance.FS.mkdirTree(configPath.slice(0, configPath.lastIndexOf('/')));
          instance.FS.writeFile(configPath, config);
        }
        instance.addRunDependency('q3-data');
        (async () => {
          // Take each file off the list, so that its Blob can be freed once
          // the bytes are in the engine's filesystem.
          let file;
          while ((file = files.shift())) {
            const path = `/${baseGame}/${file.name}`;
            instance.FS.mkdirTree(path.slice(0, path.lastIndexOf('/')));
            const bytes = new Uint8Array(await file.blob.arrayBuffer());
            instance.FS.writeFile(path, bytes, { canOwn: true });
          }
        })()
          .catch(error => {
            loadError = error;
            onAbort(`Could not load game data: ${error}`);
          })
          .finally(() => {
            if (!loadError) instance.removeRunDependency('q3-data');
          });
      },
    ],
  });

  return {
    push,
    command: text => {
      if (!exited) game.ccall('Q3_Command', null, ['string'], [text]);
    },
    cvar: name => (exited ? '' : game.ccall('Q3_Cvar', 'string', ['string'], [name])),
    // 1 is the engine's "disconnected".
    state: () => (exited ? 1 : game.ccall('Q3_ClientState', 'number', [], [])),
    tick: () => {
      if (exited) return;
      try {
        game.ccall('Q3_Tick', null, [], []);
      } catch (error) {
        // A quit inside this frame unwinds through here.
        if (trapped(error)) crashed(error);
        else if (!exited) throw error;
      }
    },
    config: () => (exited ? lastConfig : readConfig()),
    focus: () => canvas.focus(),
  };
};
