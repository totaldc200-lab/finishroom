# HEVC decoder build (FFmpeg 9.0.3)

The HEVC decoder in `index.html` (inline WASM) and `vendor/libav-hevc/libav-6.10.9.0-decoder-hevc.wasm.mjs` (its JS glue) are built here from public sources, because the npm package @suemor/libav-hevc 0.1.1 still ships FFmpeg 9.0, which lacks the HEVC decoder fixes released in 9.0.1–9.0.3 (including an OSS-Fuzz NULL-pointer dereference fix, FFmpeg commit d3231a0).

Sources, exact commands and SHA-256 of the outputs are in `libav-hevc-BUILD.json`. The corresponding source code is:
- FFmpeg: https://github.com/FFmpeg/FFmpeg, tag `n9.0.3`
- libav.js (HEVC fork): https://github.com/suemor233/libav.js, commit `1b4c2d032d509861ac85e75cf77ec17c6705d16f`

Licensed LGPL-2.1-or-later; see `libav-hevc-LICENSE.md` and `libav-hevc-THIRD-PARTY-LICENSES.txt`.

To rebuild: install emsdk 6.0.5, check out the libav.js commit above, put `ffmpeg-9.0.3.tar.xz` (tag n9.0.3, top folder `ffmpeg-9.0.3`) and `emfiberthreads-1.3.tar.gz` in `build/`, run the `make` line from the JSON, and compare SHA-256.
