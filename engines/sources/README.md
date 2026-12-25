# Corresponding source for the games

`manifest.json` lists the source of every GPL part served by this site with its URL, SHA-256, licence and the games it belongs to.

```sh
bun engines/sources/fetch.ts ../game-sources-v1
```

That downloads the listed files, checks them and writes `SHA256SUMS` next
to them. Git sources are archived from the pinned commit. The folder has to be
outside the repository.

Attach every file in that folder to a GitHub Release with the tag
`game-sources-v1`; the Quake III and OpenTTD pages and READMEs link to it. When a
version changes, update the manifest and publish a new tag.

This site's own patches and build scripts are not in the archives: they are in
`engines/`.
