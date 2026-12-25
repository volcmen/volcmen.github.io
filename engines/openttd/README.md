# OpenTTD 16.0 for the web

A single player WebAssembly build of [OpenTTD](https://github.com/OpenTTD/OpenTTD).
The built files are in `public/openttd/`, the page is
`components/games/openttd/openttd-game.tsx`. Saved games and settings are kept
in the browser (IndexedDB).

## Source and licences

| Part               | Version                                                       | Licence      | Source                                         |
| ------------------ | ------------------------------------------------------------- | ------------ | ---------------------------------------------- |
| OpenTTD            | tag `16.0`, commit `c86acf0b05839aa7b973bef5f8591a60caa8a13a` | GPL-2.0      | <https://github.com/OpenTTD/OpenTTD/tree/16.0> |
| Our changes        | `single-player.patch`, December 2026                          | GPL-2.0      | this directory                                 |
| OpenGFX (graphics) | 8.0                                                           | GPL-2.0      | <https://github.com/OpenTTD/OpenGFX/tree/8.0>  |
| OpenSFX (sounds)   | 1.0.3                                                         | CC BY-SA 3.0 | <https://github.com/OpenTTD/OpenSFX>           |

The licence texts and credits are shipped in `public/openttd/licences/`.

**Corresponding source.** Archives of OpenTTD, OpenGFX and OpenSFX at these
versions are attached to the
[game-sources-v1 release](https://github.com/volcmen/volcmen.github.io/releases/tag/game-sources-v1)
of this repository (see [`../sources/`](../sources/)). Together with
`single-player.patch`, `web/bridge.js` and the build scripts here they are the
source of `openttd.js`, `openttd.wasm` and `openttd.data`.

The build also links zlib, liblzma, libpng, SDL2, OpenTTD's bundled libraries
and the Emscripten runtime. Their notices are in
`public/openttd/licences/THIRD-PARTY.txt`.

## Rebuild

Needs a running Docker daemon, network access, 2 CPUs and 2 GB of memory. It
takes about half an hour. Nothing is installed on the host.

```sh
./engines/openttd/build.sh
```

It clones the tag inside `emscripten/emsdk:6.0.1` (pinned by digest, the version
upstream's CI uses), checks the commit, applies the patch, downloads OpenGFX and
OpenSFX from `cdn.openttd.org` and checks their SHA-256, then writes
`public/openttd/`. `CPUS`, `MEMORY`, `JOBS`, `NAME` and `OUT` can be overridden.

`SHA256SUMS` records the built engine files. `build.sh` fails if a rebuild does
not give the same ones.

`web/bridge.js` is hand written and copied into the output. Edit it here.

## What the patch changes (Emscripten builds only)

- Networking is off, so the game contacts no server.
- The Multiplayer and Online Content buttons are removed from the main menu, and
  the survey question is not shown.
- Sound is on (upstream's web build starts with it off).

There is no music: the web build has no MIDI driver, so OpenMSX is left out.
