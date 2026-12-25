#!/usr/bin/env bash
# Runs inside the emsdk container started by build.sh. Writes /out.
set -euo pipefail

REPO=https://github.com/OpenTTD/OpenTTD.git
TAG=16.0
COMMIT=c86acf0b05839aa7b973bef5f8591a60caa8a13a
CDN=https://cdn.openttd.org
JOBS=${JOBS:-2}

git clone -q --depth 1 --branch "$TAG" "$REPO" /build/openttd 2>/dev/null
cd /build/openttd
test "$(git rev-parse HEAD)" = "$COMMIT"
git apply /single-player.patch
# Compiled-in dates come from the commit, so that rebuilding gives equal files.
SOURCE_DATE_EPOCH=$(git log -1 --format=%ct)
export SOURCE_DATE_EPOCH

cp os/emscripten/ports/liblzma.py /emsdk/upstream/emscripten/tools/ports/contrib/

echo "Building host tools"
cmake -S . -B build-host -DOPTION_TOOLS_ONLY=ON >/build/host.log
cmake --build build-host -j "$JOBS" --target tools >>/build/host.log 2>&1 ||
  { tail -60 /build/host.log; exit 1; }

echo "Configuring the web build"
emcmake cmake -S . -B build -DHOST_BINARY_DIR=/build/openttd/build-host \
  -DCMAKE_BUILD_TYPE=Release -DOPTION_USE_ASSERTS=OFF >/build/web.log 2>&1 ||
  { tail -60 /build/web.log; exit 1; }

# Base sets go into build/baseset, which the build packs into openttd.data.
# OpenMSX is left out: the web build has no MIDI music driver.
mkdir -p /build/sets
while read -r set version sha; do
  zip="/build/sets/$set.zip"
  curl -sfL -o "$zip" "$CDN/$set-releases/$version/$set-$version-all.zip"
  echo "$sha  $zip" | sha256sum -c
  unzip -q -o "$zip" -d /build/sets
done <<'SETS'
opengfx 8.0 43a0c1dabf39cb865394f3a6cc36d4da5c10ecfaaf55652043104806810903be
opensfx 1.0.3 e0a218b7dd9438e701503b0f84c25a97c1c11b7c2f025323fb19d6db16ef3759
SETS
mkdir -p build/baseset
cp /build/sets/*.tar build/baseset/

echo "Building"
cmake --build build -j "$JOBS" --target openttd >>/build/web.log 2>&1 ||
  { grep -m20 -i error /build/web.log; tail -30 /build/web.log; exit 1; }

mkdir -p /out/licences
cp build/openttd.js build/openttd.wasm build/openttd.data /out/
# bridge.js has to run after the shell defines Module and before the engine.
sed 's#<script[^>]*src="\{0,1\}openttd\.js"\{0,1\}[^>]*>#<script src="bridge.js"></script>&#' \
  build/openttd.html >/out/index.html
grep -q 'src="bridge.js"' /out/index.html

cp COPYING.md /out/licences/OpenTTD-GPL-2.0.txt
for set in opengfx-8.0 opensfx-1.0.3; do
  tar -xf "/build/sets/$set.tar" -C /build/sets
  mkdir -p "/out/licences/$set"
  cp /build/sets/"$set"/*.txt "/out/licences/$set/"
done

{
  echo "Third party code compiled into openttd.js and openttd.wasm."
  printf '\n===== OpenTTD src/3rdparty =====\n'
  cat src/3rdparty/README.licensing
  for file in fmt/LICENSE.rst icu/LICENSE monocypher/LICENCE.md nlohmann/LICENSE.MIT \
    openttd_social_integration_api/LICENSE squirrel/COPYRIGHT; do
    printf '\n===== %s =====\n' "$file"
    cat "src/3rdparty/$file"
  done
  printf '\n===== md5 =====\n'
  sed -n '/\/\*/,/\*\//p;/\*\//q' src/3rdparty/md5/md5.h
  ports=/emsdk/upstream/emscripten/cache/ports
  for port in zlib contrib.liblzma libpng sdl2; do
    found=$(find "$ports/$port" -mindepth 2 -maxdepth 2 \( -name LICENSE -o -name LICENSE.txt -o -name COPYING \) -type f | sort)
    test -n "$found" || { echo "no licence text for $port" >&2; exit 1; }
    while IFS= read -r file; do
      printf '\n===== %s: %s =====\n' "$port" "${file##*/}"
      cat "$file"
    done <<<"$found"
  done
  printf '\n===== Emscripten runtime =====\n'
  cat /emsdk/upstream/emscripten/LICENSE
  printf '\n===== musl libc =====\n'
  cat /emsdk/upstream/emscripten/system/lib/libc/musl/COPYRIGHT
  printf '\n===== compiler-rt =====\n'
  cat /emsdk/upstream/emscripten/system/lib/compiler-rt/LICENSE.TXT
} >/out/licences/THIRD-PARTY.txt
ls -l build/baseset /out
