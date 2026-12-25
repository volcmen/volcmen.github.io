#!/usr/bin/env bash
# Rebuild public/openttd/ from the OpenTTD 16.0 tag plus single-player.patch.
# Needs only a Docker daemon and network access. See README.md.
set -euo pipefail

# emsdk 6.0.1, the version in OpenTTD 16.0's CI (multi-arch manifest digest).
IMAGE=emscripten/emsdk:6.0.1@sha256:d0be652409a4d3362b8a36c3279dd1123ff1c9327e603d86d9361aa84f1d2e4c
NAME=${NAME:-openttd-web-build}
CPUS=${CPUS:-2}
MEMORY=${MEMORY:-1536m}

here=$(cd "$(dirname "$0")" && pwd)
out=${OUT:-$here/../../public/openttd}

cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; }
trap cleanup EXIT
cleanup

# Files are copied in and out with `docker cp`, so no host directory is mounted.
docker create --name "$NAME" --cpus "$CPUS" --memory "$MEMORY" --memory-swap "$MEMORY" \
  -e JOBS="${JOBS:-2}" "$IMAGE" bash /container-build.sh >/dev/null
docker cp "$here/container-build.sh" "$NAME:/container-build.sh"
docker cp "$here/single-player.patch" "$NAME:/single-player.patch"
docker start --attach "$NAME"

mkdir -p "$out"
docker cp "$NAME:/out/." "$out/"
cp "$here/web/bridge.js" "$out/"
chmod 644 "$out"/*.wasm
# The build is reproducible: it must give the same files as the ones recorded.
(cd "$out" && shasum -a 256 -c "$here/SHA256SUMS")
