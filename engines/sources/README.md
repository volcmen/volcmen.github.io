# Corresponding source for the games

The site hosts the source of the Quake III engine next to its binaries, and the
Quake III page links to it:

- `public/quake3/source/ioquake3-2d3151f6.tar.xz`: the pinned ioquake3 commit.
- `public/quake3/source/ioquake3-web-build.tar.xz`: the patches, build scripts
  and `web/` from `engines/ioquake3/`. This includes the source of the changes
  in the demo's game code, `public/quake3/demo/zz-ioq3-qvm.pk3`.

`public/quake3/data/source/` holds the OpenArena game code, the map sources and
the data pack scripts. The one thing not hosted is OpenArena's asset archives
(about 1.1 GB), which `SOURCE.txt` there links to on Debian's servers.

`manifest.json` lists those archives and the ioquake3 commit, each with its URL,
SHA-256, licence and game, so that all of them can go into one release.

```sh
bun engines/sources/fetch.ts ../game-sources-v1
```

That downloads the listed files, checks them and writes `SHA256SUMS` next
to them. Git sources are archived from the pinned commit. The folder has to be
outside the repository.

Git does not promise that `git archive` writes the same bytes in every version.
The ioquake3 archive was identical with git 2.43, 2.54 and 2.56. If only its
checksum differs, compare the file list with the pinned commit before changing
the manifest.

## Release

The release `game-sources-v1` has not been created yet, and no page links to it.
To publish it, attach every file in that folder to a GitHub Release with that
tag, on the commit whose build is deployed. When a version changes, update the
manifest and publish a new tag.
