# OpenArena data pack

A small subset of OpenArena 0.8.8 (GPLv2) that lets a browser build of ioquake3
play without any Quake III Arena data. The output is in `public/quake3/data/`.

## Build

```sh
bun engines/openarena-data/build.ts <input-dir> [out-dir]
```

`<input-dir>` is any directory outside the repository. Missing inputs are
downloaded into it (about 615 MB) and every input is checked against the SHA-256
in `config.ts`. It also needs a `tar` that reads bzip2.

The same inputs and scripts give the same bytes: pk3 members are copied without
recompression, and generated text is stored uncompressed, with fixed dates. No
image, sound, model or map is re-encoded.

`openarena-0.8.8.zip` matches the MD5 `9f353d96d7889c377349d692c3905e5b` and
SHA-1 `37ab41990b37459822ce8c2fe590607616e1f6d1` listed on the
[OpenArena wiki](https://openarena.fandom.com/wiki/Manual/Download_mirrors).

## Output

| File             | Contents                                                    |
| ---------------- | ----------------------------------------------------------- |
| `oa-base.pk3`    | game code, menu, HUD, weapons, items, sounds, players, bots |
| `map-<name>.pk3` | one map: BSP, AAS, textures, sounds, music, arena entry     |
| `manifest.json`  | file, bytes, SHA-256, and `required: true` or `map`         |
| `source/`        | GPL corresponding source (see `SOURCE.txt`)                 |

`config.ts` holds the map and player model lists. A map added to `ADDED_MAPS`
leaves every other pk3 byte for byte the same, so returning players keep their
cache; assets it shares with another map are then stored twice. `wrackdm17` is
left out on purpose: it was ported from a third-party Nexuiz map whose author is
not named, and it reproduces the layout of an id map. `resolve.ts` follows the
references from them: BSP shader and entity lumps, shader scripts, MD3 surfaces,
skins and the string literals of the three QVMs.

## Running it in an engine

Put the pk3 files in `<fs_basepath>/baseoa/` and pass:

```
+set com_basegame baseoa
+set team_model sarge +set team_headmodel sarge
```

- `com_basegame baseoa` makes ioquake3 standalone. `com_standalone` is read-only
  and the engine sets it itself when no id pak is present.
- ioquake3 defaults `team_model` to `james`, which OpenArena does not have.
- The game code is QVM. Without a JIT compiler use `vm_game 1`, `vm_cgame 1`,
  `vm_ui 1`.
- A map needs `oa-base.pk3` and its own pk3. Fetch a map pack before starting the
  engine, or run `fs_restart` after adding one.

## Verify

`verify.sh` loads the menu and every map with bots, fires each weapon, and saves
logs and screenshots. Build ioquake3 in a Linux container that has `xvfb` and
`libgl1-mesa-dri`, then:

```sh
verify.sh /build/Release/ioquake3 /data/pack /out/pack   # this pack
verify.sh /build/Release/ioquake3 /data/full /out/full   # all of OpenArena 0.8.8
```

Compare the two `problems.txt` files. A line that appears only for this pack is a
missing file. When changing `MAPS` or `MODELS`, change the bot lists in
`verify.sh` too.

## Known limits

- The "Start server" menu preselects some characters in team game types that are
  not shipped; the game reports them as undefined bots.
- Only the maps in `config.ts` are offered.

## Source of the assets

`SOURCE.txt` points to Debian's archives for the upstream working files of the
assets. A link to someone else's server is probably not enough for GPLv2
section 3: offer the archives next to the game, as described in
[`engines/sources/`](../sources/README.md) (about 1.1 GB, each file under
500 MB).
