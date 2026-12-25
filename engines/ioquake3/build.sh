#!/usr/bin/env bash
# Rebuild public/quake3/ from the pinned ioquake3 commit plus web-transport.patch.
# Needs only a Docker daemon and network access. See README.md.
set -euo pipefail

COMMIT=2d3151f65e23f5959020ba030d68db546b6729f5
REPO=https://github.com/ioquake/ioq3.git
# emsdk 6.0.12, the version in upstream's CI (multi-arch manifest digest).
IMAGE=emscripten/emsdk:6.0.12@sha256:77638e6c215a65f25a704c0c831d5c2463a8c0468a58c6cb82489dbe621dfa05
NAME=${NAME:-q3web-build}
CPUS=${CPUS:-3}
MEMORY=${MEMORY:-3g}

here=$(cd "$(dirname "$0")" && pwd)
out=${OUT:-$here/../../public/quake3}

cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; }
trap cleanup EXIT
cleanup

# Files are copied in and out with `docker cp`, so no host directory is mounted.
docker create --name "$NAME" --cpus "$CPUS" --memory "$MEMORY" \
  -e COMMIT="$COMMIT" -e REPO="$REPO" -e JOBS="${JOBS:-3}" \
  "$IMAGE" bash /in/container-build.sh >/dev/null

stage=$(mktemp -d)
mkdir "$stage/in"
# Everything in /in also goes into the source archive.
mkdir "$stage/in/web"
cp "$here/README.md" "$here/build.sh" "$here/container-build.sh" "$here/third-party-web.txt" \
  "$here/web-transport.patch" "$here/qvm-demo.patch" "$stage/in/"
cp "$here"/web/* "$stage/in/web/"
docker cp "$stage/in" "$NAME:/in"
rm -r "${stage:?}"

docker start --attach "$NAME"

mkdir -p "$out"
docker cp "$NAME:/out/." "$out/"
chmod 644 "$out"/*.wasm
cp "$here"/web/client.html "$here"/web/client.js "$here"/web/server-worker.js "$out/"

# The committed checksums say what these sources are expected to produce. After
# a deliberate change, record the new ones with UPDATE_SUMS=1.
sums=$here/SHA256SUMS
if [ "${UPDATE_SUMS:-0}" = 1 ]; then
  (cd "$out" && shasum -a 256 COPYING.txt THIRD-PARTY.txt ioq3ded.min.js ioq3ded.wasm \
    ioquake3.min.js ioquake3.wasm demo/*.pk3 source/*.tar.xz) >"$sums"
fi
(cd "$out" && shasum -a 256 -c "$sums")
