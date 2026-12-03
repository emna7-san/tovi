'use strict';
const $ = (s) => document.querySelector(s);
const ICE = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }];
const token = new URLSearchParams(location.search).get('t') || '';
let cid = ''; try { cid = localStorage.getItem('ptc-cid') || ''; if (!cid) { cid = Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem('ptc-cid', cid); } } catch (_) { cid = Math.random().toString(36).slice(2); }
const video = $('#v');
const canvas = $('#c');
const surface = $('#surface');

const S = { nv: false, vw: 16, vh: 9, ws: null, pc: null, fast: null, rel: null, controlling: false, locked: false, roster: [], rtt: null, name: '', closed: false, retry: 0 };

// ---------- 名前 ----------
const nameInput = $('#name');
nameInput.value = localStorage.getItem('ptc-name') || '';
nameInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#go').click(); });
$('#go').onclick = () => {
  S.name = (nameInput.value.trim() || 'Guest' + Math.floor(Math.random() * 90 + 10)).slice(0, 16);
  localStorage.setItem('ptc-name', S.name);
  $('#join').hidden = true; $('#stage').hidden = false;
  video.volume = parseFloat($('#volr').value);
  connect();
  pollGamepad();
};

// ---------- SDP ブースト (受信側 answer でも送信ビットレート初期値を引き上げる) ----------
const EXTRA = 'x-google-start-bitrate=6000;x-google-min-bitrate=3000;x-google-max-bitrate=40000';
function boostSdp(sdp) {
  const L = sdp.split('\r\n'), codecs = {};
  let sec = '';
  for (const l of L) {
    if (l.startsWith('m=')) sec = l.slice(2, 7);
    if (sec !== 'video') continue;
    let m = l.match(/^a=rtpmap:(\d+) ([\w-]+)\//);
    if (m) codecs[m[1]] = { n: m[2].toUpperCase(), f: false };
    m = l.match(/^a=fmtp:(\d+) /);
    if (m && codecs[m[1]]) codecs[m[1]].f = true;
  }
  const ok = (pt) => codecs[pt] && /^(VP8|VP9|H264|AV1)$/.test(codecs[pt].n);
  const out = [];
  sec = '';
  for (const l of L) {
    if (l.startsWith('m=')) sec = l.slice(2, 7);
    const f = l.match(/^a=fmtp:(\d+) /);
    out.push(sec === 'video' && f && ok(f[1]) ? `${l};${EXTRA}` : l);
    const r = l.match(/^a=rtpmap:(\d+) /);
    if (sec === 'video' && r && ok(r[1]) && !codecs[r[1]].f) out.push(`a=fmtp:${r[1]} ${EXTRA}`);
  }
  return out.join('\r\n');
}

// ---------- シグナリング ----------
function showWait(title, sub) { $('#wait').hidden = false; $('#waitTitle').textContent = title; $('#waitSub').textContent = sub; }
function sendSig(data) { if (S.ws && S.ws.readyState === 1) S.ws.send(JSON.stringify({ t: 'sig', data })); }

function connect() {
  showWait('接続しています…', '');
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${proto}://${location.host}/ws?t=${encodeURIComponent(token)}&name=${encodeURIComponent(S.name)}&cid=${encodeURIComponent(cid)}`);
  S.ws = ws;
  let opened = false;
  ws.onopen = () => { opened = true; S.retry = 0; };
  ws.onmessage = async (e) => {
    const m = JSON.parse(e.data);
    if (m.t === 'wait') { teardownPeer(); showWait('ホストを待っています…', '共有が始まると自動で映ります'); }
    else if (m.t === 'ready') showWait('接続しています…', '');
    else if (m.t === 'hold') showWait('ホストの許可を待っています…', '許可されると映像が表示されます');
    else if (m.t === 'full') { S.closed = true; showWait('満員です', '参加人数の上限です'); }
    else if (m.t === 'kicked') { S.closed = true; teardownPeer(); showWait('退出しました', 'ホストにより退出しました'); }
    else if (m.t === 'sig') onSignal(m.data);
  };
  ws.onclose = () => {
    teardownPeer();
    if (S.closed) return;
    if (!opened && S.retry === 0 && !navigator.onLine) { showWait('ネットワークに接続できません', ''); }
    else showWait(opened ? '再接続しています…' : 'ホストに接続できません', opened ? '' : 'リンクが正しいか確認してください');
    setTimeout(connect, Math.min(1000 * 2 ** S.retry++, 5000));
  };
}

function teardownPeer() {
  if (S.pc) { try { S.pc.close(); } catch (_) { /* ignore */ } }
  S.pc = S.fast = S.rel = S.vdc = null;
  nvReset(true);
  setControl(false);
  video.srcObject = null;
  chip('接続中', '');
}

async function onSignal(d) {
  if (d.sdp && d.sdp.type === 'offer') {
    teardownPeer();
    const pc = new RTCPeerConnection({ iceServers: ICE, bundlePolicy: 'max-bundle', rtcpMuxPolicy: 'require' });
    S.pc = pc;
    S.fast = pc.createDataChannel('fast', { negotiated: true, id: 1, ordered: false, maxRetransmits: 0 });
    S.rel = pc.createDataChannel('rel', { negotiated: true, id: 2 });
    S.vdc = pc.createDataChannel('video', { negotiated: true, id: 3, ordered: true, maxRetransmits: 0 });
    S.vdc.binaryType = 'arraybuffer';
    S.vdc.onmessage = (e) => nvPacket(new Uint8Array(e.data));
    S.rel.onmessage = onRel;
    S.rel.onopen = () => { S.rel.send(JSON.stringify({ t: 'p', ts: performance.now() })); };
    pc.onicecandidate = (e) => { if (e.candidate) sendSig({ ice: e.candidate }); };
    pc.ontrack = (e) => {
      // 低遅延: ジッターバッファを最小に
      try { e.receiver.jitterBufferTarget = 0; } catch (_) { /* ignore */ }
      try { e.receiver.playoutDelayHint = 0; } catch (_) { /* ignore */ }
      if (!video.srcObject) video.srcObject = e.streams[0] || new MediaStream();
      if (e.track.kind === 'video') $('#wait').hidden = true;
      video.play().catch(() => {});
    };
    let dcTimer = 0;
    pc.onconnectionstatechange = () => {
      clearTimeout(dcTimer);
      const st = pc.connectionState;
      if (st === 'failed') { showWait('接続に失敗しました', '再接続しています…'); if (S.ws) try { S.ws.close(); } catch (_) { /* ignore */ } } // 切って自動で再接続 (操作権はホスト側で復元される)
      else if (st === 'disconnected') dcTimer = setTimeout(() => { if (S.pc === pc && pc.connectionState !== 'connected' && S.ws) try { S.ws.close(); } catch (_) { /* ignore */ } }, 6000);
    };
    await pc.setRemoteDescription(d.sdp);
    const ans = await pc.createAnswer();
    ans.sdp = boostSdp(ans.sdp);
    await pc.setLocalDescription(ans);
    sendSig({ sdp: pc.localDescription });
  } else if (d.ice && S.pc) {
    try { await S.pc.addIceCandidate(d.ice); } catch (_) { /* ignore */ }
  }
}

function onRel(e) {
  let m; try { m = JSON.parse(e.data); } catch (_) { return; }
  if (m.t === 'mode') setMode(m.mode === 'nvenc');
  else if (m.t === 'ctl') setControl(m.on, true);
  else if (m.t === 'roster') { S.roster = m.list; renderRoster(); }
  else if (m.t === 'p') { S.rtt = performance.now() - m.ts; }
  else if (m.t === 'rumble') rumble(m.l, m.s);
}
// ホストのゲームからの振動を、手元のコントローラーに伝える
function rumble(l, s) {
  const gp = [...(navigator.getGamepads ? navigator.getGamepads() : [])].find((g) => g && g.connected);
  const act = gp && (gp.vibrationActuator || (gp.hapticActuators && gp.hapticActuators[0]));
  if (!act) return;
  clearTimeout(rumble.t);
  if (!l && !s) { try { act.reset ? act.reset() : act.playEffect('dual-rumble', { duration: 1, strongMagnitude: 0, weakMagnitude: 0 }); } catch (_) { /* ignore */ } return; }
  try { act.playEffect('dual-rumble', { startDelay: 0, duration: 5000, strongMagnitude: l / 255, weakMagnitude: s / 255 }); } catch (_) { /* ignore */ }
  rumble.t = setTimeout(() => rumble(l, s), 4000); // 止める通知が来るまで続ける
}

// ---------- 操作権 ----------
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2400); }
function setControl(on, announce) {
  if (S.controlling === on) return;
  S.controlling = on;
  if (!on) rumble(0, 0);
  if (!on) { exitLock(); releaseKeys(); lastPad = null; }
  const b = $('#ctlbadge');
  b.hidden = false; b.style.opacity = 1;
  b.className = 'ctlbadge' + (on ? ' play' : '');
  b.textContent = on ? '🎮 操作中' : '👀 見ているだけ';
  clearTimeout(setControl.t); setControl.t = setTimeout(() => { b.style.opacity = 0; }, 3000);
  if (announce) toast(on ? '🎮 操作できます' : '操作権が戻りました');
  renderRoster();
}
function renderRoster() {
  $('#who').innerHTML = S.roster.map((p) => `<span class="${p.ctl ? 'on' : ''}">${p.ctl ? '🎮 ' : ''}${esc(p.name)}</span>`).join('');
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- 送信 ----------
const relSend = (o) => { if (S.rel && S.rel.readyState === 'open') S.rel.send(JSON.stringify(o)); };
const fastSend = (b) => { if (S.fast && S.fast.readyState === 'open') S.fast.send(b); };

// キーボード (scancode 基準の event.code)
const pressed = new Set();
function releaseKeys() { if (pressed.size) { pressed.clear(); relSend({ t: 'ra' }); } }
const PASS = new Set(['F11', 'F12']);
window.addEventListener('keydown', (e) => {
  if (!S.controlling || $('#stage').hidden || PASS.has(e.code) || e.target === $('#volr')) return;
  e.preventDefault();
  pressed.add(e.code);
  relSend({ t: 'k', c: e.code, d: 1 });
}, true);
window.addEventListener('keyup', (e) => {
  if (!S.controlling || $('#stage').hidden || PASS.has(e.code)) return;
  e.preventDefault();
  pressed.delete(e.code);
  relSend({ t: 'k', c: e.code, d: 0 });
}, true);
window.addEventListener('blur', () => { releaseKeys(); for (const b of btnsDown) relSend({ t: 'mb', b, d: 0 }); btnsDown.clear(); });

// マウス
const btnsDown = new Set();
function norm(e) { // 映像の実表示領域(レターボックス除く)に対する 0..1
  const r = surface.getBoundingClientRect(), vw = S.nv ? S.vw : (video.videoWidth || 16), vh = S.nv ? S.vh : (video.videoHeight || 9);
  const sc = Math.min(r.width / vw, r.height / vh), w = vw * sc, h = vh * sc;
  const x = (e.clientX - (r.left + (r.width - w) / 2)) / w, y = (e.clientY - (r.top + (r.height - h) / 2)) / h;
  return [Math.min(1, Math.max(0, x)), Math.min(1, Math.max(0, y))];
}
const mvBuf = new DataView(new ArrayBuffer(5));
surface.addEventListener('mousemove', (e) => {
  if (!S.controlling) return;
  if (S.locked) {
    const dx = Math.max(-32768, Math.min(32767, Math.round(e.movementX))), dy = Math.max(-32768, Math.min(32767, Math.round(e.movementY)));
    if (!dx && !dy) return;
    mvBuf.setUint8(0, 2); mvBuf.setInt16(1, dx, true); mvBuf.setInt16(3, dy, true);
  } else {
    const [x, y] = norm(e);
    mvBuf.setUint8(0, 3); mvBuf.setUint16(1, Math.round(x * 65535), true); mvBuf.setUint16(3, Math.round(y * 65535), true);
  }
  fastSend(mvBuf.buffer.slice(0));
});
surface.addEventListener('mousedown', (e) => {
  if (!S.controlling) return;
  e.preventDefault();
  if (!S.locked) { const [x, y] = norm(e); mvBuf.setUint8(0, 3); mvBuf.setUint16(1, Math.round(x * 65535), true); mvBuf.setUint16(3, Math.round(y * 65535), true); fastSend(mvBuf.buffer.slice(0)); }
  btnsDown.add(e.button);
  relSend({ t: 'mb', b: e.button, d: 1 });
});
window.addEventListener('mouseup', (e) => {
  if (!btnsDown.has(e.button)) return;
  btnsDown.delete(e.button);
  relSend({ t: 'mb', b: e.button, d: 0 });
});
surface.addEventListener('wheel', (e) => {
  if (!S.controlling) return;
  e.preventDefault();
  const step = (v) => (v ? Math.sign(v) * Math.max(1, Math.round(Math.abs(v) / (e.deltaMode ? 1 : 100))) : 0);
  relSend({ t: 'w', dy: step(e.deltaY), dx: step(e.deltaX) });
}, { passive: false });
surface.addEventListener('contextmenu', (e) => e.preventDefault());
surface.addEventListener('dragstart', (e) => e.preventDefault());

// マウス固定 (FPS など相対移動のゲーム用)
function enterLock() { if (!S.controlling) return toast('操作権をもらうとマウスを使えます'); try { const p = surface.requestPointerLock({ unadjustedMovement: true }); if (p && p.catch) p.catch(() => surface.requestPointerLock()); } catch (_) { surface.requestPointerLock(); } }
function exitLock() { if (document.pointerLockElement) document.exitPointerLock(); }
$('#lock').onclick = () => (S.locked ? exitLock() : enterLock());
document.addEventListener('pointerlockchange', () => {
  S.locked = document.pointerLockElement === surface;
  document.body.classList.toggle('locked', S.locked);
  $('#lock').classList.toggle('on', S.locked);
  if (S.locked) toast('マウス固定中 ― Esc で解除');
});

// ゲームパッド: 変化時 + 100ms ごとに全状態を送る (UDP的な欠落があっても必ず収束)
const padBuf = new DataView(new ArrayBuffer(13));
let lastPad = null, lastPadAt = 0;
const i16 = (v) => Math.round(Math.max(-1, Math.min(1, v)) * 32767);
function pollGamepad() {
  const gp = [...(navigator.getGamepads ? navigator.getGamepads() : [])].find((g) => g && g.connected);
  if (gp && S.controlling) {
    const b = gp.buttons, pr = (i) => b[i] && b[i].pressed;
    let m = 0;
    if (pr(0)) m |= 0x1000; if (pr(1)) m |= 0x2000; if (pr(2)) m |= 0x4000; if (pr(3)) m |= 0x8000;
    if (pr(4)) m |= 0x0100; if (pr(5)) m |= 0x0200; if (pr(8)) m |= 0x0020; if (pr(9)) m |= 0x0010;
    if (pr(10)) m |= 0x0040; if (pr(11)) m |= 0x0080;
    if (pr(12)) m |= 0x0001; if (pr(13)) m |= 0x0002; if (pr(14)) m |= 0x0004; if (pr(15)) m |= 0x0008;
    const lt = Math.round(((b[6] && b[6].value) || 0) * 255), rt = Math.round(((b[7] && b[7].value) || 0) * 255);
    const a = gp.axes;
    padBuf.setUint8(0, 1); padBuf.setUint16(1, m, true); padBuf.setUint8(3, lt); padBuf.setUint8(4, rt);
    padBuf.setInt16(5, i16(a[0] || 0), true); padBuf.setInt16(7, i16(-(a[1] || 0)), true);
    padBuf.setInt16(9, i16(a[2] || 0), true); padBuf.setInt16(11, i16(-(a[3] || 0)), true);
    const sig = new Uint8Array(padBuf.buffer).join(',');
    const now = performance.now();
    if (sig !== lastPad || now - lastPadAt > 100) { lastPad = sig; lastPadAt = now; fastSend(padBuf.buffer.slice(0)); }
  }
  setTimeout(pollGamepad, 4);
}
window.addEventListener('gamepadconnected', (e) => toast('🎮 コントローラーを認識しました'));

// ---------- GPU(NVENC)方式: RTP/H.264 を受け取り、WebCodecs で復号して canvas に描く ----------
const NV = { dec: null, cfg: '', expSeq: -1, needKey: true, parts: [], fu: null, drawn: 0, lost: 0, total: 0, bytes: 0, decErr: 0, dropped: 0, ctx: null };
function setMode(nv) {
  if (S.nv === nv) return;
  S.nv = nv;
  document.body.classList.toggle('nv', nv);
  canvas.hidden = !nv;
  if (nv && !('VideoDecoder' in window)) showWait('このブラウザは対応していません', 'Chrome / Edge / Safari の最新版で開いてください');
  nvReset(true);
}
function nvReset(full) {
  NV.expSeq = -1; NV.needKey = true; NV.parts = []; NV.fu = null;
  if (full) {
    try { if (NV.dec && NV.dec.state !== 'closed') NV.dec.close(); } catch (_) { /* ignore */ }
    NV.dec = null; NV.cfg = '';
  }
}
const START = new Uint8Array([0, 0, 0, 1]);
function nvPacket(u8) {
  if (!S.nv || u8.length < 14) return;
  const seq = (u8[2] << 8) | u8[3], marker = u8[1] >> 7;
  NV.total++; NV.bytes += u8.length;
  if (NV.expSeq >= 0 && seq !== NV.expSeq) { NV.lost += (seq - NV.expSeq) & 0xffff; NV.needKey = true; NV.parts = []; NV.fu = null; } // 欠落 → 次のキーフレームまで待つ
  NV.expSeq = (seq + 1) & 0xffff;
  let off = 12 + (u8[0] & 0x0f) * 4;
  if (u8[0] & 0x10) off += 4 + ((u8[off + 2] << 8) | u8[off + 3]) * 4;
  const pl = u8.subarray(off), type = pl[0] & 0x1f;
  const push = (nal) => { const t = nal[0] & 0x1f; if (t === 6 || t === 12) return; NV.parts.push(START, nal); }; // SEI/フィラーは捨てる
  if (type >= 1 && type <= 23) push(pl);
  else if (type === 24) { let p = 1; while (p + 2 <= pl.length) { const len = (pl[p] << 8) | pl[p + 1]; push(pl.subarray(p + 2, p + 2 + len)); p += 2 + len; } }
  else if (type === 28) {
    const hdr = pl[1];
    if (hdr & 0x80) NV.fu = [new Uint8Array([(pl[0] & 0xe0) | (hdr & 0x1f)]), pl.subarray(2)];
    else if (NV.fu) NV.fu.push(pl.subarray(2));
    if ((hdr & 0x40) && NV.fu) { const nal = concat(NV.fu); NV.fu = null; push(nal); }
  }
  if (marker) { const parts = NV.parts; NV.parts = []; if (parts.length) nvFrame(concat(parts)); }
}
function concat(list) { let n = 0; for (const a of list) n += a.length; const o = new Uint8Array(n); let p = 0; for (const a of list) { o.set(a, p); p += a.length; } return o; }
function nvFrame(au) {
  if (!('VideoDecoder' in window)) return;
  let key = false, sps = -1;
  for (let i = 0; i + 4 < au.length; i++) {
    if (au[i] === 0 && au[i + 1] === 0 && au[i + 2] === 0 && au[i + 3] === 1) { const t = au[i + 4] & 0x1f; if (t === 5) key = true; else if (t === 7) sps = i + 4; }
  }
  if (NV.needKey && !key) return;
  if (key && sps >= 0) {
    const cfg = 'avc1.' + [au[sps + 1], au[sps + 2], au[sps + 3]].map((b) => b.toString(16).padStart(2, '0')).join('');
    if (cfg !== NV.cfg || !NV.dec || NV.dec.state === 'closed') {
      try { if (NV.dec && NV.dec.state !== 'closed') NV.dec.close(); } catch (_) { /* ignore */ }
      NV.dec = new VideoDecoder({ output: nvOut, error: () => { NV.decErr++; NV.needKey = true; NV.cfg = ''; } });
      try { NV.dec.configure({ codec: cfg, optimizeForLatency: true, hardwareAcceleration: 'prefer-hardware', avc: { format: 'annexb' } }); NV.cfg = cfg; } catch (_) { NV.dec = null; return; }
    }
  }
  if (!NV.dec || NV.dec.state !== 'configured') return;
  if (NV.dec.decodeQueueSize > 4) { NV.dropped++; NV.needKey = true; return; } // 復号が追いつかないときは古いフレームを諦めて追いつく
  if (key) NV.needKey = false;
  try { NV.dec.decode(new EncodedVideoChunk({ type: key ? 'key' : 'delta', timestamp: Math.round(performance.now() * 1000), data: au })); } catch (_) { NV.needKey = true; }
}
function nvOut(frame) { // 復号できた瞬間に描く (rAF 待ちの遅延と、背面タブでの停止を避ける)
  const dl = performance.now() - frame.timestamp / 1000;
  NV.decMs = NV.decMs == null ? dl : NV.decMs * 0.9 + dl * 0.1; // 復号に入れてから出てくるまでの遅延
  try {
    if (S.nv) {
      if (!NV.ctx) NV.ctx = canvas.getContext('2d', { desynchronized: true, alpha: false });
      const w = frame.displayWidth, h = frame.displayHeight;
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; S.vw = w; S.vh = h; }
      NV.ctx.drawImage(frame, 0, 0);
      NV.drawn++;
      if ($('#wait').hidden === false) $('#wait').hidden = true;
    }
  } finally { frame.close(); }
}
// 欠落率をホストへ知らせる (ホストは続けて悪いときだけビットレートを下げる)
setInterval(() => {
  if (!S.nv) return;
  if (NV.total) relSend({ t: 'loss', lost: NV.lost, total: NV.lost + NV.total });
  NV.lost = 0; NV.total = 0;
}, 1000);

// ---------- HUD ----------
let hudT;
function showHud() { $('#hud').classList.remove('hide'); clearTimeout(hudT); hudT = setTimeout(() => { if (!$('#detail').matches(':hover')) $('#hud').classList.add('hide'); }, 2800); }
window.addEventListener('mousemove', (e) => { if (!S.locked && e.clientY < 120) showHud(); });
$('#stage').addEventListener('mouseleave', () => $('#hud').classList.add('hide'));
showHud();

$('#fs').onclick = async () => {
  if (document.fullscreenElement) { document.exitFullscreen(); return; }
  await $('#stage').requestFullscreen().catch(() => {});
  if (navigator.keyboard && navigator.keyboard.lock) navigator.keyboard.lock().catch(() => {}); // Esc/Alt+Tab 等を横取りしない範囲でゲームへ
};
$('#vol').onclick = () => { video.muted = !video.muted; $('#vol').style.opacity = video.muted ? .5 : 1; };
$('#volr').oninput = (e) => { video.volume = parseFloat(e.target.value); video.muted = false; };
$('#chip').onclick = () => { const d = $('#detail'); d.hidden = !d.hidden; };
function chip(text, cls) { const c = $('#chip'); c.className = 'chip ' + cls; c.querySelector('span').textContent = text; }

// ---------- 統計 / 入力遅延の計測 ----------
let prev = null;
setInterval(async () => {
  if (S.rel && S.rel.readyState === 'open') S.rel.send(JSON.stringify({ t: 'p', ts: performance.now() }));
  if (S.nv) {
    const now = performance.now(), dt = prev && prev.nv ? (now - prev.t) / 1000 : 0;
    if (dt > 0) {
      const dfps = Math.round(((NV.out || 0) - prev.out) / dt), fps = Math.round((NV.drawn - prev.drawn) / dt), mbps = ((NV.bytes - prev.bytes) * 8) / dt / 1e6, rtt = S.rtt;
      chip(`${rtt != null ? Math.round(rtt) + 'ms' : '--'} ・ ${fps}fps`, rtt == null ? '' : rtt < 60 ? 'ok' : rtt < 120 ? '' : 'bad');
      $('#detail').textContent = `方式        GPU(NVENC) + WebCodecs\n入力往復    ${rtt != null ? rtt.toFixed(0) : '--'} ms\n解像度      ${S.vw}x${S.vh} @ ${fps}fps\nビットレート ${mbps.toFixed(1)} Mbps\n復号遅延    ${(NV.decMs || 0).toFixed(1)} ms
復号待ち    ${NV.dec ? NV.dec.decodeQueueSize : 0}\n破棄フレーム ${NV.dropped}\n復号エラー  ${NV.decErr}`;
    }
    prev = { nv: true, t: now, drawn: NV.drawn, bytes: NV.bytes, out: NV.out || 0 };
    return;
  }
  if (!S.pc || S.pc.connectionState !== 'connected') return;
  let rep; try { rep = await S.pc.getStats(); } catch (_) { return; }
  let inb = null; const codecs = {};
  rep.forEach((r) => { if (r.type === 'inbound-rtp' && r.kind === 'video') inb = r; if (r.type === 'codec') codecs[r.id] = r.mimeType; });
  if (!inb) return;
  const now = performance.now();
  const kbps = prev ? ((inb.bytesReceived - prev.bytes) * 8) / (now - prev.t) : 0;
  const jb = inb.jitterBufferEmittedCount ? (inb.jitterBufferDelay / inb.jitterBufferEmittedCount) * 1000 : 0;
  const dec = inb.framesDecoded ? (inb.totalDecodeTime / inb.framesDecoded) * 1000 : 0;
  prev = { bytes: inb.bytesReceived, t: now };
  const rtt = S.rtt;
  const fps = Math.round(inb.framesPerSecond || 0);
  chip(`${rtt != null ? Math.round(rtt) + 'ms' : '--'} ・ ${fps}fps`, rtt == null ? '' : rtt < 60 ? 'ok' : rtt < 120 ? '' : 'bad');
  $('#detail').textContent =
    `入力往復    ${rtt != null ? rtt.toFixed(0) : '--'} ms\n` +
    `バッファ    ${jb.toFixed(0)} ms\n` +
    `デコード    ${dec.toFixed(1)} ms/frame (${inb.decoderImplementation || '?'})\n` +
    `解像度      ${inb.frameWidth || 0}x${inb.frameHeight || 0} @ ${fps}fps\n` +
    `ビットレート ${(kbps / 1000).toFixed(1)} Mbps\n` +
    `コーデック   ${(codecs[inb.codecId] || '').replace('video/', '')}\n` +
    `パケット損失 ${inb.packetsLost || 0}`;
}, 1000);
