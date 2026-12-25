// Runs the ioquake3 dedicated server in a web worker, so the match keeps going
// while the host's tab is in the background.
//
// Packets arrive on two message ports: the worker's own port carries remote
// peers (routed by the page), and `localPort` carries the host's own client.

const MAX_QUEUE = 2048;
const MAX_PACKET = 16384;

const queue = [];
let localPort;
let localIp = 0;
let server;

function push({ ip, port, data }) {
  if (!(data instanceof Uint8Array) || data.length > MAX_PACKET) return;
  if (queue.length >= MAX_QUEUE) queue.shift();
  queue.push({ ip, port, data });
}

function send(ip, port, data) {
  const target = ip === localIp ? localPort : self;
  target.postMessage({ type: 'packet', ip, port, data }, [data.buffer]);
}

async function boot(message) {
  localPort = message.localPort;
  localIp = message.localIp;
  localPort.onmessage = event => {
    // The address of the local client is fixed here, not taken from the message.
    push({ ip: localIp, port: event.data.port, data: event.data.data });
  };

  // Built next to this file in public/quake3/, not next to the source.
  const built = new URL('./ioq3ded.min.js', import.meta.url).href;
  const factory = (await import(built)).default;
  let engine;
  server = await factory({
    arguments: message.args,
    q3net: { send, recv: () => queue.shift() },
    print: line => self.postMessage({ type: 'print', line }),
    printErr: line => self.postMessage({ type: 'print', line }),
    onAbort: reason => self.postMessage({ type: 'abort', reason: String(reason) }),
    onExit: code => {
      const reason = code
        ? engine.ccall('Q3_Cvar', 'string', ['string'], ['com_errorMessage'])
        : '';
      self.postMessage({ type: 'exit', code, reason });
    },
    preRun: [
      instance => {
        engine = instance;
        const root = `/${message.baseGame}`;
        instance.FS.mkdirTree(root);
        // WORKERFS reads the Blobs on demand instead of copying them.
        instance.FS.mount(
          instance.WORKERFS,
          { blobs: message.files.map(file => ({ name: file.name, data: file.blob })) },
          root,
        );
      },
    ],
  });
  self.postMessage({ type: 'ready' });
}

self.onmessage = event => {
  const message = event.data;
  if (message.type === 'packet') push(message);
  else if (message.type === 'command')
    server?.ccall('Q3_Command', null, ['string'], [message.text]);
  else if (message.type === 'boot') {
    boot(message).catch(error => self.postMessage({ type: 'abort', reason: String(error) }));
  }
};
