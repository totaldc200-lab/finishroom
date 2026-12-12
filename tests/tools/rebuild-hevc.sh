#!/usr/bin/env bash
# Rebuild the HEVC decoder (WASM + JS glue) from public sources and check it against licenses/libav-hevc-BUILD.json.
# Usage: tests/tools/rebuild-hevc.sh [ffmpeg-version] [work-dir]
#   ffmpeg-version defaults to the one recorded in BUILD.json; give a newer one (e.g. 9.0.4) to upgrade.
# Needs: git, python3, make, and network access to github.com (emsdk downloads its toolchain from storage.googleapis.com).
# With --apply it also writes the new WASM into index.html, the glue into vendor/, and updates BUILD.json + importmap.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
REC="$ROOT/licenses/libav-hevc-BUILD.json"
APPLY=0; ARGS=()
for a in "$@"; do [ "$a" = --apply ] && APPLY=1 || ARGS+=("$a"); done
FF=${ARGS[0]:-$(python3 -c "import json;print(json.load(open('$REC'))['ffmpeg'])")}
WORK=${ARGS[1]:-${TMPDIR:-/tmp}/finishroom-hevc-build}
LIBAVJS_COMMIT=1b4c2d032d509861ac85e75cf77ec17c6705d16f
EMSDK_VERSION=6.0.5
STEM=dist/libav-6.10.9.0-decoder-hevc
mkdir -p "$WORK" && cd "$WORK"
[ -d emsdk ] || git clone -q --depth 1 https://github.com/emscripten-core/emsdk
(cd emsdk && ./emsdk install "$EMSDK_VERSION" >/dev/null && ./emsdk activate "$EMSDK_VERSION" >/dev/null)
# shellcheck disable=SC1091
source emsdk/emsdk_env.sh >/dev/null 2>&1
[ -d libav.js ] || git clone -q https://github.com/suemor233/libav.js
(cd libav.js && git fetch -q origin && git checkout -q "$LIBAVJS_COMMIT")
mkdir -p libav.js/build
if [ ! -f "libav.js/build/ffmpeg-$FF.tar.xz" ]; then
  rm -rf "ffmpeg-$FF" && git clone -q --depth 1 --branch "n$FF" https://github.com/FFmpeg/FFmpeg "ffmpeg-$FF"
  rm -rf "ffmpeg-$FF/.git" && tar cJf "libav.js/build/ffmpeg-$FF.tar.xz" "ffmpeg-$FF"
fi
if [ ! -f libav.js/build/emfiberthreads-1.3.tar.gz ]; then
  rm -rf emfiberthreads-1.3 && git clone -q --depth 1 --branch v1.3 https://github.com/Yahweasel/emfiberthreads emfiberthreads-1.3
  rm -rf emfiberthreads-1.3/.git && tar czf libav.js/build/emfiberthreads-1.3.tar.gz emfiberthreads-1.3
fi
cd libav.js && rm -f "$STEM".wasm.*
make -j"$(nproc)" PWD="$PWD" FFMPEG_VERSION="$FF" LIBAVJS_VERSION=6.10.9.0 AR=emar RANLIB=emranlib OPTFLAGS=-O3 \
  LIBAVJS_MAXIMUM_MEMORY=805306368 LIBAVJS_PTHREAD_POOL_SIZE=5 LIBAVJS_PTHREAD_STACK_SIZE=1048576 "$STEM.wasm.mjs" >"$WORK/build.log" 2>&1
W=$(sha256sum < "$STEM.wasm.wasm" | cut -d' ' -f1); G=$(sha256sum < "$STEM.wasm.mjs" | cut -d' ' -f1)
echo "FFmpeg $FF  wasm sha256 $W  glue sha256 $G"
python3 - "$REC" "$FF" "$W" "$G" <<'PY'
import json,sys
rec=json.load(open(sys.argv[1])); ff,w,g=sys.argv[2:]
same = rec['ffmpeg']==ff and rec['sha256']['libav-6.10.9.0-decoder-hevc.wasm.wasm']==w and rec['sha256']['libav-6.10.9.0-decoder-hevc.wasm.mjs']==g
print('MATCHES recorded build' if same else 'DIFFERS from recorded build (expected when upgrading FFmpeg)')
PY
[ "$APPLY" = 1 ] || exit 0
python3 - "$ROOT" "$PWD/$STEM" "$FF" "$W" "$G" <<'PY'
import base64,hashlib,json,re,sys
root,stem,ff,w,g=sys.argv[1:]
wasm=open(stem+'.wasm.wasm','rb').read(); glue=open(stem+'.wasm.mjs','rb').read()
open(root+'/vendor/libav-hevc/libav-6.10.9.0-decoder-hevc.wasm.mjs','wb').write(glue)
p=root+'/index.html'; s=open(p).read()
m=re.search(r'(__def\("libav-hevc-wasm",function\(module\)\{module\.exports=")([A-Za-z0-9+/=]+)"',s)
s=s[:m.start(2)]+base64.b64encode(wasm).decode()+s[m.end(2):]
h='sha384-'+base64.b64encode(hashlib.sha384(glue).digest()).decode()
s=re.sub(r'("\./vendor/libav-hevc/libav-6\.10\.9\.0-decoder-hevc\.wasm\.mjs":")sha384-[A-Za-z0-9+/=]+',lambda m:m.group(1)+h,s)
open(p,'w').write(s)
rp=root+'/licenses/libav-hevc-BUILD.json'; rec=json.load(open(rp))
rec['ffmpeg']=ff; rec['ffmpegSource']=f'https://github.com/FFmpeg/FFmpeg tag n{ff} (git archive, repacked as ffmpeg-{ff}.tar.xz)'
rec['make']=rec['make'].replace(re.search(r'FFMPEG_VERSION=\S+',rec['make']).group(0),'FFMPEG_VERSION='+ff)
rec['sha256']={'libav-6.10.9.0-decoder-hevc.wasm.wasm':w,'libav-6.10.9.0-decoder-hevc.wasm.mjs':g}
json.dump(rec,open(rp,'w'),indent=2,ensure_ascii=False); open(rp,'a').write('\n')
print('applied: index.html, vendor glue, BUILD.json updated — now run node tests/security-check.cjs')
PY
