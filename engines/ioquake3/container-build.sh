#!/usr/bin/env bash
# Runs inside the emsdk container. Called by build.sh.
set -euo pipefail

git init -q /src
cd /src
git remote add origin "$REPO"
git fetch -q --depth 1 origin "$COMMIT"
git checkout -q FETCH_HEAD
test "$(git rev-parse HEAD)" = "$COMMIT"
git apply --verbose /in/web-transport.patch

# Fixed timestamp and version string, so that rebuilds give identical output.
SOURCE_DATE_EPOCH=$(git show -s --format=%ct HEAD)
export SOURCE_DATE_EPOCH

emcmake cmake -S . -B build \
  -DCMAKE_BUILD_TYPE=Release \
  -DPRODUCT_VERSION="1.36_g${COMMIT:0:7}-web" \
  -DUSE_VOIP=OFF \
  -DUSE_MUMBLE=OFF \
  -DBUILD_GAME_QVMS=OFF
cmake --build build --parallel "$JOBS"

mkdir /out
cp build/Release/ioquake3.wasm build/Release/ioq3ded.wasm /out/
# Emscripten's JavaScript is minified; the .min.js name also tells the site's
# linter and formatter to leave this generated code alone.
cp build/Release/ioquake3.js /out/ioquake3.min.js
cp build/Release/ioq3ded.js /out/ioq3ded.min.js
cp COPYING.txt /out/

# Notices for what is linked in besides ioquake3 itself. The bundled libraries
# are the ones that actually produced object files.
notices=/out/THIRD-PARTY.txt
notice() {
  printf '\n==== %s ====\n\n' "$1" >>"$notices"
  cat "$2" >>"$notices"
}
echo 'Third-party code in the ioquake3 web build' >"$notices"

libraries=$(find build -name '*.o' -path '*thirdparty*' |
  sed -E 's#.*/thirdparty/([^/]+)/.*#\1#' | sort -u)
test -n "$libraries"
for library in $libraries; do
  found=$(find "code/thirdparty/$library" -maxdepth 2 -type f \
    \( -iname 'COPYING*' -o -iname 'LICENSE*' -o -iname 'README*' \) | sort)
  if [ -z "$found" ]; then
    # No notice file: take the comment at the top of each public header.
    for header in "code/thirdparty/$library"/*.h; do
      printf '\n==== %s ====\n\n' "$header" >>"$notices"
      sed -n '1,/\*\//p' "$header" >>"$notices"
    done
  fi
  for file in $found; do notice "$file" "$file"; done
done

sdk=/emsdk/upstream/emscripten
notice 'Emscripten runtime' "$sdk/LICENSE"
notice 'musl C library' "$sdk/system/lib/libc/musl/COPYRIGHT"
notice 'compiler-rt' "$sdk/system/lib/compiler-rt/LICENSE.TXT"
sdl=$(find "$sdk/cache/ports/sdl2" -maxdepth 2 -name 'LICENSE*' | head -n 1)
test -n "$sdl"
notice 'SDL 2' "$sdl"
cat /in/third-party-web.txt >>"$notices"
