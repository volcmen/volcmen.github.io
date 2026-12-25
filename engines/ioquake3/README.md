# ioquake3 for the web

WebAssembly build of [ioquake3](https://github.com/ioquake/ioq3) with
browser-to-browser multiplayer. The built files are in `public/quake3/`; the
TypeScript API is `components/games/quake3/engine.ts`. The engine build holds no
game data; the free data pack in `public/quake3/data/` is separate and has its
own notices.


## Rebuild

Needs a running Docker daemon and network access. Nothing is installed on the
host.

```sh
./engines/ioquake3/build.sh
```

It fetches the pinned commit inside `emscripten/emsdk:6.0.12` (pinned by
digest, the version upstream's CI uses), applies the patch, builds, and writes
`public/quake3/`. `CPUS`, `MEMORY`, `JOBS`, `NAME` and `OUT` can be overridden.

To move to a newer upstream commit, change `COMMIT` in `build.sh`, check that
the patch applies, rebuild and repeat the two-browser test.

Emscripten's JavaScript is copied out as `ioquake3.min.js` and `ioq3ded.min.js`.
It is minified, and the name makes the site's linter and formatter skip it.

The hand-written runtime files live in `web/` and are copied into
`public/quake3/` by the build. Edit them here, not there.

## What the patch changes (Emscripten builds only)

- `net_ip.c`: no sockets. Datagrams go to `Module.q3net`. Addresses are
  synthetic IPv4 addresses chosen by JavaScript; there is no name resolution.
- `net_chan.c`: datagrams are at most 1150 bytes, so each fits one SCTP packet.
  Every peer must run this build; native clients cannot connect.
- `common.c`, `sys_main.c`: the dedicated server never busy-waits and is paced
  by timers, so it works in a web worker.
- `sys_main.c`, `cl_main.c`: a few functions for the page (run a command, read
  a cvar, read the connection state, run one frame).
- `sv_main.c`: remote console compiled out.
- `sv_init.c`, `cl_main.c`: `sv_allowDownload` and `cl_allowDownload` are
  read-only and off.
- `emscripten.cmake`: builds the dedicated server too, allows memory growth.
- The build also turns off voice chat (it asked for the microphone on start).

## Runtime

| Piece             | Where it runs                                             |
| ----------------- | --------------------------------------------------------- |
| Client            | Same-origin iframe (`client.html`); removing it frees all |
| Dedicated server  | Web worker (`server-worker.js`), reads data via WORKERFS  |
| Host's own client | MessageChannel to the worker                              |
| Remote players    | WebRTC data channel, unordered, no retransmits            |
| Signalling        | Trystero over public Nostr relays, or copy and paste      |

No pthreads or `SharedArrayBuffer`, so no COOP/COEP headers are needed.

## Checksums and notices

`build.sh` ends by comparing its output with `SHA256SUMS` and fails if anything
differs. After a deliberate change run it with `UPDATE_SUMS=1` and commit the new
file. The build also writes `THIRD-PARTY.txt`, the notices of the libraries that
are linked in, followed by `third-party-web.txt` (the signalling libraries;
update it when their versions change).

## Game data

`dataPackFiles()` lists the pack from `data/manifest.json`: the required files
and, by default, every map. A player who joins asks the host for its map first
and gets a clear error if their files do not include it.


## Network and privacy

Trystero never sees the room code: the room ID and password are each derived from
it with 600,000 rounds of PBKDF2. A new room's code is also a slow hash of a key
pair made by the host's page, and the host signs its answers, so a player who
knows the code cannot pose as the host.

- STUN only (Google and Cloudflare), no TURN. Players behind symmetric NAT or
  strict firewalls will not connect.
- Players learn each other's IP address, as with any peer-to-peer game.
- Room signalling publishes encrypted session descriptions to public relays.
  Anyone who has the room code can join.
- Pass `signalling: null` to host with invitation codes only, and
  `iceServers: []` to skip STUN as well.
