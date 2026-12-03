'use strict';
// GPU(NVENC)エンコード: ffmpeg が 画面/ウィンドウを取得 → NVENC で H.264 化 → RTP で localhost へ出力。
// ここでは RTP パケットをそのまま (1フレーム単位にまとめて) ホスト画面へ渡し、友達側ブラウザが WebCodecs で復号する。
const { spawn, execFile } = require('child_process');
const dgram = require('dgram');
const fs = require('fs');
const path = require('path');

let exe = null, cb = {};
let info = { available: false, reason: '未確認' };
let proc = null, sock = null, stopping = false;
let frame = [], count = { bytes: 0, frames: 0, t: Date.now() }, statTimer = null;

function init(dir, callbacks) { exe = path.join(dir, 'ffmpeg', 'ffmpeg.exe'); cb = callbacks; }
const get = () => info;

function reasonFrom(text) {
  if (/does not support the required nvenc API version|minimum required Nvidia driver/i.test(text)) return 'NVIDIAドライバーが古いため、NVENCを使えません';
  if (/No NVENC capable devices|Cannot load nvcuda|OpenEncodeSessionEx failed|unsupported device/i.test(text)) return 'NVENCに対応したNVIDIA GPUが見つかりません';
  if (/Cannot load|not found|No such file/i.test(text)) return 'ffmpegを起動できません';
  return 'NVENCを開始できませんでした';
}

// 実際に1秒ほどエンコードしてみて、使えるかどうかを確かめる
function probe() {
  return new Promise((resolve) => {
    if (!exe || !fs.existsSync(exe)) { info = { available: false, reason: 'ffmpeg が見つかりません (bin/ffmpeg)' }; return resolve(info); }
    execFile(exe, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'nullsrc=s=640x360:r=30', '-frames:v', '10', '-c:v', 'h264_nvenc', '-f', 'null', '-'],
      { timeout: 15000, windowsHide: true }, (err, _o, stderr) => {
        info = err ? { available: false, reason: reasonFrom(String(stderr || err.message)) } : { available: true, reason: '' };
        resolve(info);
      });
  });
}

function expCfg() { try { return JSON.parse(fs.readFileSync(path.join(path.dirname(path.dirname(exe)), 'nv-exp.json'), 'utf8')); } catch (_) { return {}; } }
function buildArgs(o, zeroCopy) {
  const X = expCfg();
  const fps = o.fps || 60, kbps = o.kbps || 12000, H = o.height || 1080, cur = o.cursor === false ? 0 : 1;
  let src;
  if (o.kind === 'window') src = `gfxcapture=hwnd=${o.hwnd}:max_framerate=${fps}:capture_cursor=${cur}:resize_mode=scale_aspect`;
  else if (o.hmon) src = `gfxcapture=hmonitor=${o.hmon}:max_framerate=${fps}:capture_cursor=${cur}`;
  else src = `ddagrab=output_idx=${o.monitor || 0}:framerate=${fps}:draw_mouse=${cur}`;
  let graph;
  if (X.graph) graph = X.graph.split('{src}').join(src).split('{H}').join(String(H));
  else if (zeroCopy && o.srcW && o.srcH) {
    // GPUの中だけで縮小・色変換して、そのままNVENCへ渡す (CPUへのコピーなし)
    const h = Math.min(o.srcH, H) & ~1, w = Math.round((o.srcW * h) / o.srcH / 2) * 2;
    graph = `${src},scale_d3d11=width=${w}:height=${h}:format=nv12`;
  } else graph = `${src},hwdownload,format=bgra,scale=-2:'min(ih,${H})':flags=${fps > 144 ? 'fast_bilinear' : 'bicubic'},format=nv12`;
  const buf = Math.round((kbps / fps) * 3); // 約3フレーム分。小さすぎると動きの激しい場面で画質が落ちる
  return [
    '-hide_banner', '-loglevel', 'warning', '-nostats', '-nostdin',
    ...(X.in || []),
    '-filter_complex', graph,
    '-c:v', 'h264_nvenc', '-preset', X.preset || 'p1', '-tune', 'ull', '-profile:v', 'high',
    '-rc', 'cbr', '-b:v', `${kbps}k`, '-maxrate', `${kbps}k`, '-bufsize', `${buf}k`,
    '-g', String(Math.round(fps / 2)), '-bf', '0', '-forced-idr', '1', '-zerolatency', '1', '-delay', '0', '-rc-lookahead', '0',
    '-flush_packets', '1', ...(X.out || []), '-f', 'rtp', '-pkt_size', '1200',
  ];
}

// 1回分の起動を試す。最初のフレームが届けば成功、先に終了したら失敗
function attempt(o, zeroCopy, waitMs) {
  return new Promise((resolve) => {
    let done = false, tail = '', started = false;
    const sk = dgram.createSocket('udp4');
    const finish = (r) => { if (!done) { done = true; resolve(r); } };
    const p = { sock: sk, proc: null };
    sk.on('message', (msg) => {
      if (msg.length < 13) return;
      frame.push(msg);
      count.bytes += msg.length;
      if (msg[1] & 0x80) {
        count.frames++;
        if (started && cb.onPackets) cb.onPackets(frame);
        frame = [];
        if (!started) { started = true; finish({ ok: true, h: p }); }
      }
    });
    sk.bind(0, '127.0.0.1', () => {
      try { sk.setRecvBufferSize(4 * 1024 * 1024); } catch (_) { /* ignore */ }
      const port = sk.address().port;
      const proc = spawn(exe, [...buildArgs(o, zeroCopy), `rtp://127.0.0.1:${port}`], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
      p.proc = proc;
      proc.stderr.on('data', (d) => { tail = (tail + d).slice(-3000); });
      proc.on('exit', (code) => {
        const wasStarted = started;
        finish({ ok: false, reason: reasonFrom(tail), h: p });
        if (wasStarted && current === p && !stopping && cb.onExit) { current = null; cb.onExit(code, reasonFrom(tail)); }
      });
      setTimeout(() => finish({ ok: false, reason: '映像が開始されませんでした', h: p }), waitMs);
    });
  });
}
function kill(p) {
  if (!p) return;
  try { p.proc && p.proc.kill(); } catch (_) { /* ignore */ }
  try { p.sock && p.sock.close(); } catch (_) { /* ignore */ }
}

let current = null, pipeline = '';
async function start(o) {
  stop();
  stopping = false;
  if (!info.available) return { ok: false, reason: info.reason };
  clearInterval(statTimer);
  count = { bytes: 0, frames: 0, t: Date.now() };
  // まずCPUコピーなしの経路を試し、だめなら従来の経路にもどす
  const plans = o.srcW && o.srcH && !expCfg().graph ? [[true, 3000], [false, 10000]] : [[false, 10000]];
  let last = { ok: false, reason: 'NVENCを開始できませんでした' };
  for (const [zc, wait] of plans) {
    frame = [];
    const r = await attempt(o, zc, wait);
    if (r.ok) {
      current = r.h; pipeline = zc ? 'zero-copy' : 'copy';
      statTimer = setInterval(() => {
        const dt = (Date.now() - count.t) / 1000;
        if (cb.onStats && dt > 0) cb.onStats({ fps: Math.round(count.frames / dt), mbps: (count.bytes * 8) / dt / 1e6, pipeline });
        count = { bytes: 0, frames: 0, t: Date.now() };
      }, 1000);
      return { ok: true, pipeline };
    }
    kill(r.h);
    last = r;
  }
  return { ok: false, reason: last.reason };
}

function stop() {
  stopping = true;
  clearInterval(statTimer);
  kill(current); current = null;
  frame = [];
}

module.exports = { init, probe, get, start, stop };
