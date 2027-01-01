#!/usr/bin/env node
// FinishRoom self-test: runs the real index.html in headless Chromium and checks the security promises.
//   node tests/security-check.cjs            (needs: node, playwright, npm, ffmpeg)
//   FR_BROWSER_CHANNEL=chrome node tests/security-check.cjs   (macOS: use installed Chrome for H.264/AAC)
// Checks
//   1. integrity: every importmap hash equals the sha384 of the published npm file
//   2. function: H.264 / 10-bit HEVC / ProRes open, H.264 exports
//   3. tamper: a modified CDN file is refused by the browser
//   4. limits: an over-8K video is refused with a message
//   5. fuzz: broken / random files fail cleanly within a time limit and the page stays responsive
//   6. privacy: no request leaves for a host outside the allow-list, no CSP violation
// CDN requests are answered from npm tarballs (same bytes jsDelivr serves), so it works offline from the CDN.
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto'), { execFileSync } = require('child_process');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const CACHE = path.join(__dirname, '.cache');
const MEDIA = path.join(CACHE, 'media');
const ALLOWED_HOSTS = new Set(['app.test', 'cdn.jsdelivr.net']);
const STEP_TIMEOUT = 60000;
// FR_BROWSER_CHANNEL=chrome uses installed Google Chrome (has H.264/AAC); Playwright's bundled Chromium on macOS lacks them.
const LAUNCH = process.env.FR_BROWSER_CHANNEL ? { channel: process.env.FR_BROWSER_CHANNEL } : {};
fs.mkdirSync(MEDIA, { recursive: true });

const results = [];
const record = (name, ok, detail = '') => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

// ---------- 1. integrity hashes vs npm ----------
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const map = JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);
const cdnFiles = {}; // url path after /npm/ -> local file
function npmFile(spec, file) {
  const dir = path.join(CACHE, 'npm', spec.replace(/[@/]/g, '_'));
  if (!fs.existsSync(path.join(dir, 'package'))) {
    fs.mkdirSync(dir, { recursive: true });
    const tgz = execFileSync('npm', ['pack', spec, '--silent', '--pack-destination', dir], { encoding: 'utf8' }).trim().split('\n').pop();
    execFileSync('tar', ['xzf', path.join(dir, tgz), '-C', dir]);
  }
  return path.join(dir, 'package', file);
}
for (const [url, want] of Object.entries(map.integrity || {})) {
  if (url.startsWith('./')) continue; // same-origin files are checked against the recorded build below
  const m = url.match(/^https:\/\/cdn\.jsdelivr\.net\/npm\/((?:@[^/]+\/)?[^@/]+@[^/]+)\/(.+)$/);
  if (!m) { record(`integrity ${url}`, false, 'not a jsDelivr npm URL'); continue; }
  try {
    const f = npmFile(m[1], m[2]);
    const got = 'sha384-' + crypto.createHash('sha384').update(fs.readFileSync(f)).digest('base64');
    cdnFiles[`${m[1]}/${m[2]}`] = f;
    record(`integrity ${m[1]}/${path.basename(m[2])}`, got === want, got === want ? '' : `importmap ${want} != npm ${got}`);
  } catch (e) { record(`integrity ${url}`, false, e.message.split('\n')[0]); }
}
// inline HEVC decoder WASM (not covered by SRI) and its self-hosted glue must match the recorded reproducible build
{
  const m = html.match(/__def\("libav-hevc-wasm",function\(module\)\{module\.exports="([A-Za-z0-9+/=]+)"/);
  try {
    const rec = JSON.parse(fs.readFileSync(path.join(ROOT, 'licenses/libav-hevc-BUILD.json'), 'utf8'));
    const sha = b => crypto.createHash('sha256').update(b).digest('hex');
    const inline = m ? Buffer.from(m[1], 'base64') : Buffer.alloc(0);
    record('inline WASM matches recorded build', !!m && sha(inline) === rec.sha256['libav-6.10.9.0-decoder-hevc.wasm.wasm'], `${inline.length} bytes, FFmpeg ${rec.ffmpeg}`);
    const glue = fs.readFileSync(path.join(ROOT, 'vendor/libav-hevc/libav-6.10.9.0-decoder-hevc.wasm.mjs'));
    record('decoder glue matches recorded build', sha(glue) === rec.sha256['libav-6.10.9.0-decoder-hevc.wasm.mjs']);
    const want = (map.integrity || {})['./vendor/libav-hevc/libav-6.10.9.0-decoder-hevc.wasm.mjs'];
    record('decoder glue pinned by importmap integrity', want === 'sha384-' + crypto.createHash('sha384').update(glue).digest('base64'), want || 'no entry');
    const [maj, min, pat] = rec.ffmpeg.split('.').map(Number);
    // newer FFmpeg point release on the same branch -> rebuild with tests/tools/rebuild-hevc.sh <version> --apply
    try {
      const tags = execFileSync('git', ['ls-remote', '--tags', 'https://github.com/FFmpeg/FFmpeg', `n${maj}.${min}.*`], { encoding: 'utf8', timeout: 30000 })
        .split('\n').map(l => (l.match(/refs\/tags\/n(\d+\.\d+\.\d+)$/) || [])[1]).filter(Boolean);
      const newest = tags.sort((a, b) => a.split('.').map(Number).reduce((r, x, i) => r || x - b.split('.').map(Number)[i], 0)).pop();
      const behind = newest && newest.split('.').map(Number)[2] > (pat || 0);
      record('decoder FFmpeg is the newest point release', !behind, behind ? `FFmpeg ${newest} is out: run tests/tools/rebuild-hevc.sh ${newest} --apply` : `newest ${newest || 'unknown'}`);
    } catch (e) { record('decoder FFmpeg is the newest point release', true, 'could not check (offline): ' + e.message.split('\n')[0]); }
    // newer release branch: an x.y.0 tag can lack fixes backported to the older branch later
    // (n9.1 lacks 9.0.3's HEVC QP-75 fix), so move only once that branch has a point release (x.y.1+)
    try {
      const vers = execFileSync('git', ['ls-remote', '--tags', 'https://github.com/FFmpeg/FFmpeg', 'n*'], { encoding: 'utf8', timeout: 30000 })
        .split('\n').map(l => (l.match(/refs\/tags\/n(\d+)\.(\d+)(?:\.(\d+))?$/) || []).slice(1).map(Number)).filter(v => v.length && (v[0] > maj || (v[0] === maj && v[1] > min)));
      const ready = vers.filter(v => v[2] >= 1).map(v => v.join('.'));
      record('decoder FFmpeg branch has no newer patched release', !ready.length, ready.length ? `FFmpeg ${ready.join(', ')} out: evaluate rebuild-hevc.sh on it` : `newer x.y.0 only: ${vers.map(v => v.slice(0, 2).join('.')).join(', ') || 'none'}`);
    } catch (e) { record('decoder FFmpeg branch has no newer patched release', true, 'could not check (offline): ' + e.message.split('\n')[0]); }
    record('decoder FFmpeg >= 9.0.3 (HEVC NULL-deref fix d3231a0)', maj > 9 || (maj === 9 && (min > 0 || (pat || 0) >= 3)), rec.ffmpeg);
  } catch (e) { record('inline WASM matches recorded build', false, e.message.split('\n')[0]); }
}
// <link> stylesheets from the CDN must carry integrity matching npm
for (const [, href, want] of html.matchAll(/<link[^>]*href="(https:\/\/cdn\.jsdelivr\.net\/npm\/[^"]+)"[^>]*integrity="([^"]+)"/g)) {
  const m = href.match(/^https:\/\/cdn\.jsdelivr\.net\/npm\/((?:@[^/]+\/)?[^@/]+@[^/]+)\/(.+)$/);
  try { const f = npmFile(m[1], m[2]); const got = 'sha384-' + crypto.createHash('sha384').update(fs.readFileSync(f)).digest('base64');
    cdnFiles[`${m[1]}/${m[2]}`] = f; record(`integrity ${m[1]}/${m[2]}`, got === want, got === want ? '' : `html ${want} != npm ${got}`); }
  catch (e) { record(`integrity ${href}`, false, e.message.split('\n')[0]); }
}
for (const [tag] of html.matchAll(/<link[^>]*href="https?:\/\/[^"]+"[^>]*>/g)) if (!/integrity="sha384-/.test(tag) && !/rel="preconnect"/.test(tag)) record(`integrity on ${tag.slice(0, 80)}`, false, 'external <link> without integrity');
// every CDN URL used in code must be covered by an integrity hash
const linked = new Set([...html.matchAll(/<link[^>]*href="([^"]+)"[^>]*integrity=/g)].map(m => m[1]));
for (const u of new Set(html.match(/https:\/\/cdn\.jsdelivr\.net\/npm\/[^"'`\s);]+/g) || [])) {
  if (!(u in (map.integrity || {})) && !linked.has(u) && !/\.wasm\.mjs$/.test(u)) record(`integrity covers ${u}`, false, 'URL used without a hash');
}

// ---------- static guards: security settings must survive a rebuild from the app source ----------
{
  const csp = (html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/) || [])[1] || '';
  const dir = n => ((csp.split(';').map(x => x.trim()).find(x => x.startsWith(n + ' ')) || '').split(/\s+/).slice(1));
  record('guard: CSP meta present', !!csp);
  const conn = dir('connect-src');
  // connect-src may only add exact CDN file URLs that are pinned by an integrity hash (the HEVC worker script)
  record('guard: CSP connect-src limited to self/blob/data + pinned files', conn.length > 0 && conn.every(x => ["'self'", 'blob:', 'data:'].includes(x) || (/^https:\/\/cdn\.jsdelivr\.net\/npm\/.+\.[a-z]+$/.test(x) && x in (map.integrity || {}))), conn.join(' '));
  record('guard: CSP default-src none, no wildcards', dir('default-src').join(' ') === "'none'" && !/(^|\s)\*(\s|;|$)|https:\s|http:\s/.test(csp + ' '));
  record('guard: CSP base-uri/form-action/object-src locked', ["base-uri", "form-action", "object-src"].every(d => dir(d).join(' ') === "'none'"));
  record('guard: referrer no-referrer', /<meta name="referrer" content="no-referrer">/.test(html));
  record('guard: test hook gated by __FR_TEST', /if\(window\.__FR_TEST\)window\.__fr=/.test(html) && !/[^)]window\.__fr=\{/.test(html.replace(/if\(window\.__FR_TEST\)window\.__fr=\{/g, '')));
  record('guard: local mode limited to localhost', /__FR_LOCAL&&\/\^\(localhost/.test(html));
  record('guard: no Google Fonts (privacy, F-03)', !/fonts\.(googleapis|gstatic)\.com/.test(html));
  record('guard: saved names go through saveName()', /function saveName\(name\)/.test(html) && /outName=saveName\(/.test(html));
  record('guard: file size/resolution/duration limits present', /MAX_BYTES=/.test(html) && /MAX_PIXELS=/.test(html) && /MAX_SECONDS=/.test(html));
  record('guard: HEVC decoder refuses decode/flush when not open', (html.match(/if\(!this\.c\)throw Error\("HEVC decoder not open"\)/g) || []).length >= 2);
  record('guard: damaged-audio notice in ko/en/zh', (html.match(/xNoAudio:"/g) || []).length === 3);
  record('guard: reference images limited to 8K pixels', /bmp\.width\*bmp\.height<=MAX_IMAGE_PIXELS/.test(html));
  record('guard: decoded frame size checked against MAX_PIXELS', /probe\.codedWidth\*probe\.codedHeight<=MAX_PIXELS/.test(html));
  // frame-threaded HEVC decoding deadlocks on a damaged PPS (seen with FFmpeg 6.1.1 on fuzz hvcc-pps-2); keep it single-threaded
  { const calls = html.match(/LibAV\(\{[^}]*\}\)/g) || [];
    record('guard: HEVC decoder stays single-threaded (nothreads)', calls.length > 0 && calls.every(c => /nothreads:true/.test(c)), `${calls.length} LibAV() call(s)`); }
}

// ---------- test media ----------
const ff = (out, args) => { const p = path.join(MEDIA, out); if (!fs.existsSync(p)) execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...args, p]); return p; };
const media = {};
try {
  media.h264 = ff('h264.mp4', ['-f', 'lavfi', '-i', 'testsrc2=s=320x180:d=3:r=24', '-c:v', 'libx264', '-pix_fmt', 'yuv420p']);
  media.hevc10 = ff('hevc10.mp4', ['-f', 'lavfi', '-i', 'testsrc2=s=320x180:d=2:r=24', '-c:v', 'libx265', '-pix_fmt', 'yuv420p10le', '-tag:v', 'hvc1', '-x265-params', 'log-level=error']);
  media.prores = ff('prores.mov', ['-f', 'lavfi', '-i', 'testsrc2=s=320x180:d=2:r=24', '-c:v', 'prores_ks', '-profile:v', '2']);
  media.aac = ff('h264-aac.mp4', ['-f', 'lavfi', '-i', 'testsrc2=s=320x180:d=3:r=24', '-f', 'lavfi', '-i', 'sine=f=440:d=3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest']);
  media.long = ff('long.mp4', ['-f', 'lavfi', '-i', 'color=gray:s=16x16:r=1:d=10860', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p']);
  media.mkv = ff('h264.mkv', ['-f', 'lavfi', '-i', 'testsrc2=s=320x180:d=2:r=24', '-c:v', 'libx264', '-pix_fmt', 'yuv420p']);
  media.webm = ff('vp9.webm', ['-f', 'lavfi', '-i', 'testsrc2=s=320x180:d=2:r=24', '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-b:v', '200k']);
  media.hevcHd = ff('hevc-1080p.mp4', ['-f', 'lavfi', '-i', 'testsrc2=s=1920x1080:d=4:r=30', '-c:v', 'libx265', '-pix_fmt', 'yuv420p10le', '-tag:v', 'hvc1', '-x265-params', 'log-level=error']);
  media.huge = ff('huge.mp4', ['-f', 'lavfi', '-i', 'color=gray:s=8704x4608:d=0.1:r=10', '-c:v', 'libx264', '-pix_fmt', 'yuv420p']);
} catch (e) { record('generate test media (ffmpeg)', false, e.message.split('\n')[0]); }
// resolution that grows mid-stream: a small start (which the first-frame size check sees) and then a key frame
// above 8K with its own in-band SPS; the page must survive it (H.264 through the browser, HEVC through the WASM decoder)
for (const [key, codec, extra] of [['midH264', 'libx264', ['-bsf:v', 'h264_mp4toannexb']], ['midHevc', 'libx265', ['-x265-params', 'log-level=error:repeat-headers=1']]]) try {
  const out = path.join(MEDIA, `mid-${key}.mp4`);
  if (!fs.existsSync(out)) {
    const raw = n => path.join(MEDIA, `mid-${key}-${n}.es`), fmt = codec === 'libx264' ? 'h264' : 'hevc', pix = codec === 'libx264' ? 'yuv420p' : 'yuv420p10le';
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=320x180:d=1:r=24', '-c:v', codec, '-pix_fmt', pix, ...extra, '-f', fmt, raw('a')]);
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=gray:s=8704x4608:d=0.1:r=10', '-c:v', codec, '-preset', 'ultrafast', '-pix_fmt', pix, ...extra, '-f', fmt, raw('b')]);
    fs.writeFileSync(raw('ab'), Buffer.concat([fs.readFileSync(raw('a')), fs.readFileSync(raw('b')), fs.readFileSync(raw('a'))]));
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-r', '24', '-f', fmt, '-i', raw('ab'), '-c', 'copy', ...(fmt === 'hevc' ? ['-tag:v', 'hvc1'] : []), out]);
    for (const n of ['a', 'b', 'ab']) fs.rmSync(raw(n), { force: true });
  }
  media[key] = out;
} catch (e) { record(`generate mid-stream size change (${key})`, false, e.message.split('\n')[0]); }
// header that lies about the size: the over-8K stream above with its MP4 tkhd and avc1 sizes rewritten to 16x16
// (the real size is still in the H.264 SPS); the limit must not trust the container header alone
if (media.huge) try {
  const b = Buffer.from(fs.readFileSync(media.huge)), i = b.indexOf('tkhd'), end = i - 4 + b.readUInt32BE(i - 4);
  b.writeUInt32BE(16 << 16, end - 8); b.writeUInt32BE(16 << 16, end - 4);
  const j = b.indexOf('avc1', b.indexOf('stsd')); b.writeUInt16BE(16, j + 28); b.writeUInt16BE(16, j + 30);
  fs.writeFileSync(media.liar = path.join(MEDIA, 'huge-liar.mp4'), b);
} catch (e) { record('generate size-liar media', false, e.message); }
// fuzz inputs, seeded so runs are reproducible
let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32;
const fuzz = {};
if (media.h264 && media.hevc10) {
  const h = fs.readFileSync(media.h264), v = fs.readFileSync(media.hevc10);
  const flip = (buf, n) => { const b = Buffer.from(buf); for (let i = 0; i < n; i++) b[Math.floor(rnd() * b.length)] = Math.floor(rnd() * 256); return b; };
  fuzz['empty.mp4'] = Buffer.alloc(0);
  fuzz['garbage.mp4'] = Buffer.from(Array.from({ length: 65536 }, () => Math.floor(rnd() * 256)));
  fuzz['truncated.mp4'] = h.subarray(0, h.length >> 1);
  fuzz['header-only.mp4'] = h.subarray(0, 2048);
  for (let i = 0; i < 4; i++) fuzz[`flip-h264-${i}.mp4`] = flip(h, 40);
  for (let i = 0; i < 4; i++) fuzz[`flip-hevc-${i}.mp4`] = flip(v, 40);
  if (media.prores) { const pr = fs.readFileSync(media.prores); for (let i = 0; i < 3; i++) fuzz[`flip-prores-${i}.mov`] = flip(pr, 40); fuzz['truncated-prores.mov'] = pr.subarray(0, pr.length >> 1); }
  if (media.mkv) { const mk = fs.readFileSync(media.mkv); for (let i = 0; i < 3; i++) fuzz[`flip-mkv-${i}.mkv`] = flip(mk, 40); fuzz['truncated.mkv'] = mk.subarray(0, mk.length >> 1); }
  if (media.webm) { const wb = fs.readFileSync(media.webm); for (let i = 0; i < 2; i++) fuzz[`flip-webm-${i}.webm`] = flip(wb, 40); }
  // header-level damage: every 4th byte of the first 4 KB scrambled (box/element sizes and counts)
  fuzz['scrambled-header.mp4'] = (() => { const b = Buffer.from(h); for (let i = 0; i < 4096; i += 4) b[i] = Math.floor(rnd() * 256); return b; })();
  // HEVC parameter-set damage: bytes inside the hvcC box (VPS/SPS/PPS) feed the decoder's ps/QP-table code,
  // where FFmpeg 9.0.3 fixed bugs; random whole-file flips almost never land there
  const hv = v.indexOf('hvcC');
  if (hv > 4) {
    // walk the hvcC NAL arrays and keep only VPS(32)/SPS(33)/PPS(34) payloads (x265 also stores a long SEI here)
    const ps = []; let p = hv + 4 + 22; const arrays = v[p++];
    for (let a = 0; a < arrays; a++) {
      const type = v[p] & 0x3f, n = v.readUInt16BE(p + 1); p += 3;
      for (let k = 0; k < n; k++) { const len = v.readUInt16BE(p); if (type >= 32 && type <= 34) ps.push([type, p + 4, len - 2]); p += 2 + len; } // skip 2-byte NAL header
    }
    for (let i = 0; i < 6 && ps.length; i++) {
      const [type, off, len] = ps[i % ps.length], b = Buffer.from(v);
      for (let k = 0; k < 3; k++) b[off + Math.floor(rnd() * len)] = Math.floor(rnd() * 256);
      fuzz[`hvcc-${{ 32: 'vps', 33: 'sps', 34: 'pps' }[type]}-${i}.mp4`] = b;
    }
  }
  // ProRes frame/picture header damage (turbores decoder): 'icpf' + frame header (size, version, creator, width, height, ...)
  // then the picture header and slice index table; whole-file flips mostly hit slice data instead
  if (media.prores) {
    const pr = fs.readFileSync(media.prores), frames = [];
    for (let j = pr.indexOf('icpf'); j > 0; j = pr.indexOf('icpf', j + 4)) frames.push(j);
    const each = f => { const b = Buffer.from(pr); for (const j of frames) f(b, j, j + 4 + pr.readUInt16BE(j + 4)); return b; };
    fuzz['prores-dim-huge.mov'] = each((b, j) => { b.writeUInt16BE(0xffff, j + 12); b.writeUInt16BE(0xffff, j + 14); });
    fuzz['prores-dim-zero.mov'] = each((b, j) => { b.writeUInt16BE(0, j + 12); b.writeUInt16BE(0, j + 14); });
    for (let i = 0; i < 3; i++) fuzz[`prores-framehdr-${i}.mov`] = each((b, j) => { for (let k = 0; k < 4; k++) b[j + 4 + Math.floor(rnd() * pr.readUInt16BE(j + 4))] = Math.floor(rnd() * 256); });
    for (let i = 0; i < 2; i++) fuzz[`prores-pichdr-${i}.mov`] = each((b, j, p) => { for (let k = 0; k < 4; k++) b[p + Math.floor(rnd() * 48)] = Math.floor(rnd() * 256); });
  }
  // Matroska/WebM: rewrite EBML element size fields (same vint length) to "unknown" (all ones) or a huge value,
  // and corrupt CodecPrivate. Elements are found by walking the EBML tree, not by byte search (SeekHead repeats IDs).
  const ebml = buf => {
    const vint = (o, keepMarker) => { const f = buf[o]; let len = 1; while (len <= 8 && !(f & (0x80 >> (len - 1)))) len++; if (len > 8) return null;
      let v = keepMarker ? f : f & (0xff >> len); for (let k = 1; k < len; k++) v = v * 256 + buf[o + k]; return { len, v }; };
    const masters = new Set(['18538067', '1654ae6b', 'ae', '1f43b675']), out = [];
    const walk = (from, to, depth) => { for (let o = from; o < to && depth < 4;) {
      const id = vint(o, true), sz = id && vint(o + id.len); if (!id || !sz) return;
      const hid = buf.subarray(o, o + id.len).toString('hex'), data = o + id.len + sz.len, unknown = sz.v === 2 ** (7 * sz.len) - 1;
      out.push({ hid, sizeAt: o + id.len, szLen: sz.len, data, size: sz.v });
      if (masters.has(hid)) walk(data, unknown ? to : Math.min(to, data + sz.v), depth + 1);
      if (unknown) return; o = data + sz.v; } };
    walk(0, buf.length, 0); return out;
  };
  const setSize = (b, el, allOnes) => { for (let k = 0; k < el.szLen; k++) b[el.sizeAt + k] = 0xff; b[el.sizeAt] = 0xff >> (el.szLen - 1); if (!allOnes) b[el.sizeAt + el.szLen - 1] = 0xfe; };
  for (const [kind, file] of [['mkv', media.mkv], ['webm', media.webm]]) {
    if (!file) continue;
    const src = fs.readFileSync(file), els = ebml(src), find = h => els.find(e => e.hid === h);
    const cases = { 'tracks-huge': ['1654ae6b', false], 'tracks-unknown': ['1654ae6b', true], 'cluster-huge': ['1f43b675', false], 'block-huge': ['a3', false], 'codecpriv-huge': ['63a2', false] };
    for (const [name, [h, allOnes]] of Object.entries(cases)) { const el = find(h); if (!el) continue; const b = Buffer.from(src); setSize(b, el, allOnes); fuzz[`ebml-${kind}-${name}.${kind}`] = b; }
    const cp = find('63a2');
    if (cp && cp.size > 4) { const b = Buffer.from(src); for (let k = 0; k < 4; k++) b[cp.data + Math.floor(rnd() * cp.size)] = Math.floor(rnd() * 256); fuzz[`ebml-${kind}-codecpriv-flip.${kind}`] = b; }
  }
  for (const [n, b] of Object.entries(fuzz)) fs.writeFileSync(path.join(MEDIA, n), b);
}

const ctype = f => /\.css$/.test(f) ? 'text/css' : /\.woff2$/.test(f) ? 'font/woff2' : /\.woff$/.test(f) ? 'font/woff' : 'text/javascript';
// ---------- browser ----------
async function withPage(opts, fn) {
  const browser = await chromium.launch(LAUNCH);
  const page = await browser.newPage(opts.locale ? { locale: opts.locale } : {});
  const seen = { hosts: new Set(), csp: [], errors: [], cdn: new Set() };
  page.on('console', m => { if (/Content Security Policy|integrity/i.test(m.text())) seen.csp.push(m.text()); if (/HEVC decoder runs on the page/.test(m.text())) seen.pageDecoder = m.text(); });
  page.on('pageerror', e => seen.errors.push(e.message));
  await page.addInitScript(() => { window.__FR_TEST = true; });
  if (opts.noWorker) await page.addInitScript(() => { window.Worker = function () { throw new Error('Worker disabled for test'); }; });
  // browser that cannot compile the (SIMD) HEVC decoder: any WASM module over 1 MB fails to compile, as on Safari < 16.4
  if (opts.noBigWasm) await page.addInitScript(() => {
    const W = WebAssembly, big = b => !!b && (b.byteLength || 0) > 1e6, fail = () => Promise.reject(new W.CompileError('WebAssembly SIMD unsupported (test)'));
    const inst = W.instantiate.bind(W), comp = W.compile.bind(W);
    W.instantiate = (src, imp) => big(src) ? fail() : inst(src, imp);
    W.compile = src => big(src) ? fail() : comp(src);
    W.instantiateStreaming = (res, imp) => Promise.resolve(res).then(r => r.arrayBuffer()).then(b => W.instantiate(b, imp));
    W.compileStreaming = res => Promise.resolve(res).then(r => r.arrayBuffer()).then(b => W.compile(b));
  });
  await page.addInitScript(() => { document.addEventListener('securitypolicyviolation', e => console.log('Content Security Policy violation: ' + e.violatedDirective + ' ' + e.blockedURI)); });
  await page.route('**/*', async r => {
    const u = new URL(r.request().url()); seen.hosts.add(u.hostname); if (u.hostname === 'cdn.jsdelivr.net') seen.cdn.add(u.origin + u.pathname);
    if (u.hostname === 'app.test') {
      const f = u.pathname === '/' ? path.join(ROOT, 'index.html') : u.pathname.startsWith('/vendor/') ? path.join(ROOT, path.normalize(u.pathname).replace(/^\/+/, '')) : path.join(MEDIA, path.basename(u.pathname));
      return r.fulfill({ body: fs.readFileSync(f), contentType: f.endsWith('.html') ? 'text/html' : f.endsWith('.mjs') ? 'text/javascript' : 'application/octet-stream' });
    }
    if (u.hostname === 'cdn.jsdelivr.net') {
      const local = cdnFiles[u.pathname.replace(/^\/npm\//, '')] || (() => {
        const m = u.pathname.match(/^\/npm\/((?:@[^/]+\/)?[^@/]+@[^/]+)\/(.+)$/); try { return m && npmFile(m[1], m[2]); } catch { return null; } })();
      if (!local || !fs.existsSync(local)) return r.fulfill({ status: 404, body: '' });
      let body = fs.readFileSync(local); if (opts.tamper) body = Buffer.concat([body, Buffer.from('\n//tampered')]);
      return r.fulfill({ body, contentType: ctype(local), headers: { 'access-control-allow-origin': '*' } });
    }
    return r.abort();
  });
  await page.goto('https://app.test/');
  await page.waitForFunction(() => !!window.__fr, null, { timeout: STEP_TIMEOUT });
  try { await fn(page, seen); } finally { await browser.close(); }
  return seen;
}
const load = (page, name) => page.evaluate(async u => {
  const before = window.__fr.state.clips.length;
  try { await window.__fr.load([u]); } catch (e) { return { added: 0, msg: 'threw ' + e.message }; }
  return { added: window.__fr.state.clips.length - before, msg: window.__fr.state.status.clip };
}, '/media/' + name);
const timed = (p, ms) => Promise.race([p, new Promise((_, j) => setTimeout(() => j(new Error(`timeout ${ms}ms`)), ms))]);

(async () => {
  // 2. function + 4. limits + 6. privacy
  const seen = await withPage({}, async (page, live) => {
    const fontsOk = await page.evaluate(async () => Promise.all(['400 16px "IBM Plex Sans KR"', '600 16px "IBM Plex Sans KR"', '500 16px "IBM Plex Mono"'].map(async f => (await document.fonts.load(f, '가A')).length > 0 && document.fonts.check(f, '가A'))));
    record('fonts load from pinned CDN', fontsOk.every(Boolean), JSON.stringify(fontsOk));
    for (const k of ['h264', 'hevc10', 'prores']) {
      if (!media[k]) continue;
      try { const r = await timed(load(page, path.basename(media[k])), STEP_TIMEOUT); record(`open ${k}`, r.added === 1, r.msg); }
      catch (e) { record(`open ${k}`, false, e.message); }
    }
    try {
      const size = await timed(page.evaluate(async () => { const b = await window.__fr.exportBlob(0); return b && (b.size || b.byteLength) || 0; }), STEP_TIMEOUT * 2);
      record('export h264', size > 1000, `${size} bytes`);
    } catch (e) { record('export h264', false, e.message); }
    // audio survives export with video/audio durations in sync (mediabunny 1.66.5 changed AAC priming handling)
    if (media.aac) try {
      const r = await load(page, 'h264-aac.mp4');
      const idx = await page.evaluate(() => window.__fr.state.clips.length - 1);
      const b64 = await timed(page.evaluate(async i => { const b = await window.__fr.exportBlob(i); const u = new Uint8Array(b instanceof Blob ? await b.arrayBuffer() : b.buffer || b);
        let s = ''; for (let k = 0; k < u.length; k += 0x8000) s += String.fromCharCode(...u.subarray(k, k + 0x8000)); return btoa(s); }, idx), STEP_TIMEOUT * 2);
      const out = path.join(CACHE, 'export-aac.mp4'); fs.writeFileSync(out, Buffer.from(b64, 'base64'));
      const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,duration', '-of', 'json', out], { encoding: 'utf8' })).streams;
      const v = probe.find(x => x.codec_type === 'video'), a = probe.find(x => x.codec_type === 'audio');
      const ok = r.added === 1 && v && a && Math.abs(+v.duration - +a.duration) < 0.1;
      record('export keeps audio in sync', ok, a ? `video ${v && v.duration}s / audio ${a.duration}s` : 'no audio track in export');
    } catch (e) { record('export keeps audio in sync', false, e.message); }
    // damaged AAC setup (AudioSpecificConfig bytes overwritten): the export keeps the picture, drops the sound and says so
    if (media.aac) try {
      const src = fs.readFileSync(media.aac), e = src.indexOf('esds'), asc = src.indexOf(Buffer.from([5, 0x80, 0x80, 0x80]), e) + 5, bad = Buffer.from(src);
      bad[asc] = 0xff; bad[asc + 1] = 0xff; fs.writeFileSync(path.join(MEDIA, 'aac-asc-bad.mp4'), bad);
      const r = await timed(load(page, 'aac-asc-bad.mp4'), STEP_TIMEOUT);
      const ex = await timed(page.evaluate(async () => { const b = await window.__fr.exportBlob(window.__fr.state.clips.length - 1); const u = new Uint8Array(await b.arrayBuffer());
        let s = ''; for (let k = 0; k < u.length; k += 0x8000) s += String.fromCharCode(...u.subarray(k, k + 0x8000)); return { b64: btoa(s), notes: window.__frNotes }; }), STEP_TIMEOUT * 2);
      const out = path.join(CACHE, 'export-aac-bad.mp4'); fs.writeFileSync(out, Buffer.from(ex.b64, 'base64'));
      const types = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type', '-of', 'json', out], { encoding: 'utf8' })).streams.map(x => x.codec_type);
      record('export with damaged audio keeps the video', r.added === 1 && types.includes('video') && !types.includes('audio') && ex.notes.includes('audio'), `streams ${types.join('+')}, notes ${ex.notes}`);
    } catch (e) { record('export with damaged audio keeps the video', false, e.message.split('\n')[0]); }
    // F-05: how long the page freezes while the software HEVC decoder works (main-thread stall)
    if (media.hevcHd) try {
      const res = await timed(page.evaluate(async u => {
        let last = performance.now(), worst = 0; const t = setInterval(() => { const n = performance.now(); worst = Math.max(worst, n - last); last = n; }, 10);
        const before = window.__fr.state.clips.length; await window.__fr.load([u]);
        clearInterval(t); const sw = performance.getEntriesByType('resource').some(e => /decoder-hevc/.test(e.name));
        return { added: window.__fr.state.clips.length - before, worst: Math.round(worst), sw };
      }, '/media/hevc-1080p.mp4'), STEP_TIMEOUT * 3);
      const ex = await timed(page.evaluate(async () => {
        let last = performance.now(), worst = 0; const t = setInterval(() => { const n = performance.now(); worst = Math.max(worst, n - last); last = n; }, 10);
        const t0 = performance.now(); const b = await window.__fr.exportBlob(window.__fr.state.clips.length - 1);
        clearInterval(t); const u = new Uint8Array(b instanceof Blob ? await b.arrayBuffer() : b.buffer || b);
        let s = ''; for (let k = 0; k < u.length; k += 0x8000) s += String.fromCharCode(...u.subarray(k, k + 0x8000));
        return { worst: Math.round(worst), ms: Math.round(performance.now() - t0), size: u.length, b64: btoa(s) };
      }), STEP_TIMEOUT * 5);
      fs.writeFileSync(path.join(CACHE, 'export-hevc-1080p.mp4'), Buffer.from(ex.b64, 'base64')); // kept for colour comparisons
      // the worker script is fetched (with its integrity hash) instead of imported into the page
      const viaFetch = await page.evaluate(() => performance.getEntriesByType('resource').filter(e => /decoder-hevc\.wasm\.mjs/.test(e.name)).map(e => e.initiatorType).join(','));
      record('HEVC decoder runs in a Worker (F-05)', /fetch/.test(viaFetch) && !live.pageDecoder, `worker script loaded via: ${viaFetch || 'none'}${live.pageDecoder ? '; ' + live.pageDecoder : ''}`);
      record('HEVC 1080p export main-thread stall', ex.size > 1000, `longest freeze ${ex.worst} ms over ${ex.ms} ms export (measured only)`);
      const limit = +(process.env.FR_MAX_STALL_MS || 0);
      record('HEVC 1080p main-thread stall', res.added === 1 && (!limit || res.worst <= limit), `longest freeze ${res.worst} ms, ${res.sw ? 'software decoder' : 'browser decoder'}${limit ? ` (limit ${limit})` : ' (measured only)'}`);
    } catch (e) { record('HEVC 1080p main-thread stall', false, e.message); }
    for (const k of ['mkv', 'webm']) if (media[k]) { try { const r = await timed(load(page, path.basename(media[k])), STEP_TIMEOUT); record(`open ${k}`, r.added === 1, r.msg); } catch (e) { record(`open ${k}`, false, e.message); } }
    if (media.long) { const r = await timed(load(page, 'long.mp4'), STEP_TIMEOUT); record('reject over-3h', r.added === 0 && /3|hour|시간|小时/.test(r.msg), r.msg); }
    if (media.huge) { const r = await load(page, 'huge.mp4'); record('reject over-8K', r.added === 0 && /8K|large|크거나|过大/.test(r.msg), r.msg); }
    for (const key of ['midH264', 'midHevc']) if (media[key]) try {
      const r = await timed(load(page, path.basename(media[key])), STEP_TIMEOUT), next = await timed(load(page, 'h264.mp4'), STEP_TIMEOUT);
      record(`survive mid-stream jump above 8K (${key})`, next.added === 1 && (r.added === 1 || (r.msg || '').includes('mid-')), `${r.added ? 'accepted' : r.msg}; next file added ${next.added}`);
    } catch (e) { record(`survive mid-stream jump above 8K (${key})`, false, e.message); }
    if (media.liar) { const r = await timed(load(page, 'huge-liar.mp4'), STEP_TIMEOUT).catch(e => ({ added: -1, msg: e.message })); record('reject over-8K with a header claiming 16x16', r.added === 0 && /8K|large|크거나|过大/.test(r.msg), `added ${r.added}: ${r.msg}`); }
    // 5. fuzz
    for (const n of Object.keys(fuzz)) {
      try {
        const r = await timed(load(page, n), STEP_TIMEOUT);
        const alive = await timed(page.evaluate(() => 1 + 1), 5000);
        // a refusal must show one of the page's own messages (the file name is in all of them), not a decoder's text
        const raw = !r.added && !(r.msg || '').includes(n);
        record(`fuzz ${n}`, alive === 2 && !raw, r.added ? 'accepted (decoded partially)' : raw ? `raw message: ${r.msg}` : 'refused cleanly');
      } catch (e) { record(`fuzz ${n}`, false, e.message); }
    }
    // same for the ProRes software decoder: damaged ProRes files, then a good one
    if (media.prores) try {
      const bad = []; for (const n of ['flip-prores-0.mov', 'prores-dim-huge.mov', 'prores-framehdr-0.mov']) if (fuzz[n]) bad.push((await timed(load(page, n), STEP_TIMEOUT)).added);
      const ok = await timed(load(page, 'prores.mov'), STEP_TIMEOUT);
      record('ProRes opens after damaged ProRes files failed', ok.added === 1, `damaged added ${bad.join(',')} / next: added ${ok.added}`);
    } catch (e) { record('ProRes opens after damaged ProRes files failed', false, e.message); }
    // a damaged HEVC file that fails to open must not break the decoder for the next file (it crashed the tab)
    if (media.hevc10 && fuzz['flip-hevc-3.mp4']) try {
      const bad = await timed(load(page, 'flip-hevc-3.mp4'), STEP_TIMEOUT), ok = await timed(load(page, 'hevc10.mp4'), STEP_TIMEOUT);
      record('HEVC opens after a damaged HEVC file failed', bad.added === 0 && ok.added === 1, `damaged: ${bad.msg} / next: added ${ok.added}`);
    } catch (e) { record('HEVC opens after a damaged HEVC file failed', false, e.message); }
  });
  const stray = [...seen.hosts].filter(h => !ALLOWED_HOSTS.has(h));
  // every CDN file the page really fetched is pinned: by an integrity hash, or (font files, which @font-face
  // cannot hash) under the exact @fontsource package@version whose CSS is hashed
  {
    const hashed = new Set([...Object.keys(map.integrity || {}), ...linked]);
    const fontPkgs = new Set([...linked].map(u => (u.match(/\/npm\/(@fontsource\/[^@/]+@\d+\.\d+\.\d+)\//) || [])[1]).filter(Boolean));
    const unpinned = [...seen.cdn].filter(u => !hashed.has(u) && !(() => { const m = u.match(/\/npm\/(@fontsource\/[^@/]+@\d+\.\d+\.\d+)\/files\/[\w.-]+\.woff2$/); return m && fontPkgs.has(m[1]); })());
    record('every CDN file fetched at run time is pinned', seen.cdn.size > 0 && unpinned.length === 0, `${seen.cdn.size} files${unpinned.length ? '; unpinned: ' + unpinned.slice(0, 3).join(', ') : ''}`);
  }
  record('no requests to unexpected hosts', stray.length === 0, stray.join(', '));
  record('no CSP / integrity violations', seen.csp.length === 0, seen.csp.slice(0, 3).join(' | '));

  // F-04: public page exposes no test hook, and a forged __FR_LOCAL off localhost does not enable local mode
  {
    const browser = await chromium.launch(LAUNCH); const page = await browser.newPage(); const posts = [];
    await page.addInitScript(() => { window.__FR_LOCAL = true; });
    await page.route('**/*', r => { const u = new URL(r.request().url());
      if (u.hostname === 'app.test' && u.pathname === '/') return r.fulfill({ body: fs.readFileSync(path.join(ROOT, 'index.html')), contentType: 'text/html' });
      if (u.pathname.startsWith('/api/')) posts.push(u.pathname);
      if (u.hostname === 'cdn.jsdelivr.net') { const m = u.pathname.replace(/^\/npm\//, ''); const f = cdnFiles[m]; return f ? r.fulfill({ body: fs.readFileSync(f), contentType: ctype(f), headers: { 'access-control-allow-origin': '*' } }) : r.fulfill({ status: 404, body: '' }); }
      return r.abort(); });
    await page.goto('https://app.test/'); await page.waitForTimeout(500);
    record('no test hook on public page', await page.evaluate(() => typeof window.__fr === 'undefined'));
    if (media.h264) { await page.setInputFiles('#clip-input', media.h264).catch(() => {}); await page.waitForTimeout(3000); }
    record('forged local mode sends nothing to /api', posts.length === 0, posts.join(', '));
    await browser.close();
  }
  // 20 GB size cap: a sparse 21 GB file (no disk used) picked through the file input must be refused up front,
  // with the size message and without reading the file
  if (media.h264) await withPage({}, async page => {
    const big = path.join(MEDIA, 'over-20gb.mp4'), fd = fs.openSync(big, 'w');
    try { fs.ftruncateSync(fd, 21 * 1024 ** 3); } finally { fs.closeSync(fd); }
    try {
      const t0 = Date.now();
      await page.setInputFiles('#clip-input', big);
      await page.waitForFunction(() => /8K|20 ?GB|크거나|过大/.test(window.__fr.state.status.clip || ''), null, { timeout: STEP_TIMEOUT });
      const r = await page.evaluate(() => ({ n: window.__fr.state.clips.length, msg: window.__fr.state.status.clip }));
      record('reject over-20GB file (size cap)', r.n === 0 && Date.now() - t0 < 15000, `${r.msg} (${Date.now() - t0} ms)`);
    } catch (e) { record('reject over-20GB file (size cap)', false, e.message); }
    finally { fs.rmSync(big, { force: true }); }
  });
  // reference images: a normal PNG works; a small PNG declaring more than 8K pixels, and a damaged PNG,
  // are refused with the page's own messages (not the browser's English decode error)
  await withPage({}, async page => {
    const zlib = require('zlib');
    const png = (w, h) => { const crc = b => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c >>> 1 ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
      const chunk = (t, b) => { const tb = Buffer.concat([Buffer.from(t), b]), out = Buffer.alloc(tb.length + 8); out.writeUInt32BE(b.length, 0); tb.copy(out, 4); out.writeUInt32BE(crc(tb), tb.length + 4); return out; };
      const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
      const raw = Buffer.alloc((w * 3 + 1) * h, 0x40); for (let y = 0; y < h; y++) raw[y * (w * 3 + 1)] = 0;
      return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]); };
    const good = png(640, 360), cases = [['ref-ok.png', good, 'ok'], ['ref-over-8k.png', png(9000, 5000), 'big'], ['ref-damaged.png', Buffer.concat([good.subarray(0, 60), Buffer.alloc(200, 0x55)]), 'bad']];
    for (const [name, buffer, want] of cases) {
      try {
        await page.evaluate(() => { window.__fr.state.ref = null; window.__fr.state.status.ref = ''; });
        await page.setInputFiles('#ref-input', { name, mimeType: 'image/png', buffer });
        await page.waitForFunction(() => window.__fr.state.ref || window.__fr.state.status.ref, null, { timeout: STEP_TIMEOUT });
        const r = await page.evaluate(() => ({ ref: !!window.__fr.state.ref, msg: window.__fr.state.status.ref }));
        const pass = want === 'ok' ? r.ref : !r.ref && r.msg.includes(name) && (want === 'big' ? /8K|large|크거나|过大/.test(r.msg) : true);
        record(`reference image ${name}`, pass, r.ref ? 'accepted' : r.msg);
      } catch (e) { record(`reference image ${name}`, false, e.message); }
    }
  });
  // refusals in Korean and Chinese browsers: the page's own message in that language, with the file name,
  // for the size limit, an unreadable file and a decoder error (all fixed in English first)
  for (const [locale, script] of [['ko-KR', /[\uac00-\ud7a3]/], ['zh-CN', /[\u4e00-\u9fff]/]]) await withPage({ locale }, async page => {
    const names = ['huge.mp4', 'garbage.mp4', 'flip-prores-0.mov'].filter(n => fs.existsSync(path.join(MEDIA, n))), bad = [];
    for (const n of names) {
      try { const r = await timed(load(page, n), STEP_TIMEOUT); if (r.added || !r.msg.includes(n) || !script.test(r.msg) || /can't|too large|Invalid|Error/.test(r.msg)) bad.push(`${n}: ${r.added ? 'accepted' : r.msg}`); }
      catch (e) { bad.push(`${n}: ${e.message}`); }
    }
    record(`refusal messages in ${locale}`, names.length === 3 && bad.length === 0, bad.length ? bad.join(' | ') : `${names.length} files`);
  });
  // XSS / spoofing through file names: names are shown on the page and reused for the saved file
  if (media.h264) await withPage({}, async (page, live) => {
    const buf = fs.readFileSync(media.h264);
    const names = ['<img src=x onerror="window.__xss=1">.mp4', '"><svg onload=window.__xss=1>.mp4', 'clip\u202Egnp.mp4', 'a\u0000b\u0007c.mp4'];
    for (const name of names) { await page.setInputFiles('#clip-input', { name, mimeType: 'video/mp4', buffer: buf }); await page.waitForTimeout(1500); }
    await page.waitForFunction(() => window.__fr.state.clips.length >= 2 || window.__fr.state.status.clip, null, { timeout: STEP_TIMEOUT }).catch(() => {});
    const r = await page.evaluate(() => ({ xss: window.__xss, imgs: document.querySelectorAll('img[src="x"], svg[onload]').length,
      shown: window.__fr.state.clips.map(c => c.name), text: document.body.innerText.includes('<img src=x') }));
    record('file names cannot inject HTML/script', !r.xss && r.imgs === 0, `clips ${r.shown.length}, injected ${r.imgs}, shown as text ${r.text}`);
    // the saved file name must not carry bidi overrides or control characters (spoofed extensions)
    const idx = r.shown.findIndex(n => /\u202E/.test(n));
    if (idx >= 0) {
      const dl = page.waitForEvent('download', { timeout: STEP_TIMEOUT * 2 }).catch(() => null);
      const outName = await page.evaluate(i => window.__fr.saveName ? window.__fr.saveName(i) : null, idx);
      const fname = outName || (await dl.then(d => d && d.suggestedFilename()));
      record('saved file name has no bidi/control characters', !!fname && !/[\u0000-\u001f\u202A-\u202E\u2066-\u2069]/.test(fname), JSON.stringify(fname));
    } else record('saved file name has no bidi/control characters', false, 'clip with bidi name did not load');
  });
  // fallback: without Worker support the decoder must still load (on the page) with the matching glue
  if (media.hevc10) await withPage({ noWorker: true }, async (page, live) => {
    try { const r = await timed(load(page, 'hevc10.mp4'), STEP_TIMEOUT); record('HEVC opens without Worker (fallback)', r.added === 1 && !!live.pageDecoder, r.msg || (live.pageDecoder ? 'page decoder used' : 'fallback not used')); }
    catch (e) { record('HEVC opens without Worker (fallback)', false, e.message); }
  });
  // decoder WASM cannot be compiled (no WASM SIMD): HEVC must be refused with a message, the page must stay usable
  if (media.hevc10 && media.h264) await withPage({ noWorker: true, noBigWasm: true }, async page => {
    try {
      const r = await timed(load(page, 'hevc10.mp4'), STEP_TIMEOUT), alive = await timed(page.evaluate(() => 1 + 1), 5000);
      const h = await timed(load(page, 'h264.mp4'), STEP_TIMEOUT);
      record('HEVC decoder that cannot compile is refused cleanly', r.added === 0 && /HEVC \(H\.265\)/.test(r.msg || '') && !/Aborted|ASSERTIONS|CompileError|unavailable/.test(r.msg) && alive === 2 && h.added === 1, `hevc: ${r.msg || 'no message'} / h264 after: ${h.added}`);
    } catch (e) { record('HEVC decoder that cannot compile is refused cleanly', false, e.message); }
  });
  // 3. tamper
  if (media.h264) await withPage({ tamper: true }, async (page, s) => {
    const r = await load(page, 'h264.mp4');
    record('tampered CDN file refused', r.added === 0 && s.csp.some(t => /integrity/i.test(t)), r.msg);
  });

  const failed = results.filter(r => !r.ok);
  fs.writeFileSync(path.join(CACHE, 'last-result.json'), JSON.stringify({ date: new Date().toISOString(), results }, null, 1));
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
