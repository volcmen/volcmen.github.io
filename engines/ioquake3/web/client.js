// Runs the ioquake3 client inside its own iframe, so that removing the iframe
// releases everything the engine and SDL created: audio contexts, event
// listeners, the WebGL context and the wasm memory.
//
// The parent page (components/games/quake3/engine.ts) calls window.q3boot().

const canvas = document.getElementById('canvas');
canvas.addEventListener('contextmenu', event => event.preventDefault());
canvas.addEventListener('mousedown', () => canvas.focus());

const MAX_QUEUE = 512;

window.q3boot = async ({ args, baseGame, files, onPacket, onPrint, onAbort, onExit }) => {
  const queue = [];
  const push = (ip, port, data) => {
    if (queue.length >= MAX_QUEUE) queue.shift();
    queue.push({ ip, port, data });
  };
  // Built next to this file in public/quake3/, not next to the source.
  const built = new URL('./ioquake3.min.js', import.meta.url).href;
  const factory = (await import(built)).default;
  let loadError;

  const game = await factory({
    canvas,
    arguments: args,
    q3net: { send: onPacket, recv: () => queue.shift() },
    print: line => onPrint(line),
    printErr: line => onPrint(line),
    onAbort: reason => onAbort(String(reason)),
    onExit: code => onExit(code),
    preRun: [
      instance => {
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
    command: text => game.ccall('Q3_Command', null, ['string'], [text]),
    cvar: name => game.ccall('Q3_Cvar', 'string', ['string'], [name]),
    state: () => game.ccall('Q3_ClientState', 'number', [], []),
    tick: () => game.ccall('Q3_Tick', null, [], []),
    focus: () => canvas.focus(),
  };
};
