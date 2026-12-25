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

# Game code (QVM) for id's demo data, whose own only runs in the demo program.
# A separate, native build: its patch and options cannot reach the engine.
git apply --verbose /in/qvm-demo.patch
cmake -S . -B build-qvm -DCMAKE_BUILD_TYPE=Release -DBUILD_CLIENT=OFF -DBUILD_SERVER=OFF \
  -DBUILD_GAME_LIBRARIES=OFF -DBUILD_GAME_QVMS=ON
cmake --build build-qvm --parallel "$JOBS" \
  --target cgameqvm_baseq3 qagameqvm_baseq3 uiqvm_baseq3
mkdir /out/demo
# Stored entries in a fixed order with a fixed date, so that rebuilds are identical.
python3 - <<'PY'
import zipfile

files = [(f'vm/{m}.qvm', f'build-qvm/Release/baseq3/vm/{m}.qvm') for m in ('cgame', 'qagame', 'ui')]
with zipfile.ZipFile('/out/demo/zz-ioq3-qvm.pk3', 'w') as pk3:
    for name, path in files + [('COPYING.txt', 'COPYING.txt')]:
        with open(path, 'rb') as file:
            pk3.writestr(zipfile.ZipInfo(name, (1980, 1, 1, 0, 0, 0)), file.read())
PY

# The corresponding source, offered next to the binaries: the whole upstream
# tree at the pinned commit (the same tar as engines/sources/fetch.ts writes),
# and this directory's patches, build scripts and runtime files.
mkdir /out/source
upstream=ioquake3-${COMMIT:0:8}
GIT_ATTR_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 \
  git -c core.attributesFile=/dev/null -c tar.umask=0022 \
  archive --format=tar --prefix="$upstream/" "$COMMIT" |
  xz -9 >"/out/source/$upstream.tar.xz"
tar -C /in --sort=name --mtime="@$SOURCE_DATE_EPOCH" --owner=0 --group=0 --numeric-owner \
  --mode=u=rwX,go=rX --transform='s,^\.,engines/ioquake3,' -c . |
  xz -9 >/out/source/ioquake3-web-build.tar.xz

# Notices for what is linked in besides ioquake3 itself. The bundled libraries
# are the ones that actually produced object files.
notices=/out/THIRD-PARTY.txt
notice() {
  printf '\n==== %s ====\n\n' "$1" >>"$notices"
  cat "$2" >>"$notices"
}
echo 'Third-party code in the ioquake3 web build' >"$notices"

# The upstream tree ships these libraries without their licence files, so the
# texts come from each library's release, pinned by checksum.
fetch() {
  curl -fsSL --retry 3 -o "/tmp/$1" "$2"
  echo "$3  /tmp/$1" | sha256sum -c --quiet -
}
xiph() {
  fetch "$1" "https://raw.githubusercontent.com/xiph/$1/$2/COPYING" "$3"
  notice "$1 ${2#v}" "/tmp/$1"
}

libraries=$(find build -name '*.o' -path '*thirdparty*' |
  sed -E 's#.*/thirdparty/([^/]+)/.*#\1#' | sort -u)
test -n "$libraries"
for library in $libraries; do
  # An unknown name or version fails the build until its notice is added here.
  case $library in
  jpeg-9f)
    fetch jpeg.tar.gz https://www.ijg.org/files/jpegsrc.v9f.tar.gz \
      04705c110cb2469caa79fb71fba3d7bf834914706e9641a4589485c1f832565b
    tar -xzOf /tmp/jpeg.tar.gz jpeg-9f/README |
      sed -n '/^LEGAL ISSUES$/,/^REFERENCES$/p' | sed '$d' >/tmp/jpeg
    notice 'libjpeg 9f' /tmp/jpeg
    echo 'This software is based in part on the work of the Independent JPEG Group.' >>"$notices"
    ;;
  libogg-1.3.6)
    xiph ogg v1.3.6 d2ab5758336489da61c12cc5bb757da5339c4ae9001f9bb0562b4370249af814
    ;;
  libvorbis-1.3.7)
    xiph vorbis v1.3.7 ec1815db59fcd302846df949d7424876cb2e2dc5ed1606c5fb0b36787b1cf43a
    ;;
  opus-1.5.2)
    xiph opus v1.5.2 01e1167d54a096d123cf6dfbbeb19587278845c6481d2d66d545669846079551
    ;;
  opusfile-0.12)
    xiph opusfile v0.12 0267ae795ab744c4e0f9c45e249440fdf2e75dac8c804f36066b28649bf74aaf
    ;;
  zlib-1.3.1)
    sed -n '1,/\*\//p' "code/thirdparty/$library/zlib.h" >/tmp/zlib
    notice 'zlib 1.3.1' /tmp/zlib
    ;;
  *)
    echo "No notice for bundled library $library" >&2
    exit 1
    ;;
  esac
done

# Code from others inside the ioquake3 tree whose terms differ from COPYING.
excerpt() {
  sed -n "$2" "$1" >/tmp/excerpt
  test -s /tmp/excerpt
  notice "$1" /tmp/excerpt
}
excerpt code/client/snd_adpcm.c '1,/\*\//p'
excerpt code/qcommon/unzip.h '1,/\*\//p'
excerpt code/qcommon/unzip.c '/Copyright (c) 1990-2000 Info-ZIP/,/\*\//p'
excerpt code/renderercommon/puff.h '1,/\*\//p'
# The C library of the game modules in demo/zz-ioq3-qvm.pk3.
excerpt code/game/bg_lib.c '/^\/\*-$/,/\*\//p'
excerpt code/game/bg_lib.c '/Copyright Patrick Powell/,/\*\//p'

sdk=/emsdk/upstream/emscripten
notice 'Emscripten runtime' "$sdk/LICENSE"
notice 'musl C library' "$sdk/system/lib/libc/musl/COPYRIGHT"
notice 'compiler-rt' "$sdk/system/lib/compiler-rt/LICENSE.TXT"
sdl=$(find "$sdk/cache/ports/sdl2" -maxdepth 2 -name 'LICENSE*' | head -n 1)
test -n "$sdl"
notice 'SDL 2' "$sdl"
cat /in/third-party-web.txt >>"$notices"
