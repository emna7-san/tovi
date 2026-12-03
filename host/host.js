'use strict';
const $ = (s) => document.querySelector(s);
const QUALITY = {
  light: { h: 720, fps: 60, kbps: 8000 },
  balanced: { h: 1080, fps: 60, kbps: 16000 },
  high: { h: 1440, fps: 60, kbps: 30000 },
};
const ICE = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }];
const COLORS = ['#9d8cff', '#5ee6d0', '#ffb86b', '#ff7aa8', '#7ad7ff', '#c4f06b'];

const S = { nv: false, nvInfo: { available: false, reason: '' }, nvStats: null, nvScale: 1, nvRestarts: 0, encPref: localStorage.getItem('ptc-enc') || 'auto', lossBad: 0, info: null, sharing: false, stream: null, ws: null, peers: new Map(), mode: 'turn', quality: 'balanced', sourceId: null, addrIdx: 0, colorN: 0, recent: new Map(), cfg: { quality: 'balanced', fps: 60, enc: 'auto', maxViewers: 4, audio: true, appAudio: true, cursor: true, mode: 'turn', autoGrant: false, bitrate: 0, height: 0, approve: false, autoStart: false }, pending: new Map(), approved: new Set() };

// ---------- SDP: 起動直後からビットレートを高くして、最初のぼやけを防ぐ ----------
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

// ---------- UI helpers ----------
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2200);
}
function setPill(on) {
  const cn = $('#curName'); if (cn) cn.textContent = S.sourceName || '';
  $('#pill').classList.toggle('on', on);
  $('#pill span').textContent = on ? ('共有中' + (S.sourceName ? ' · ' + S.sourceName : '')) : '待機中';
}
const netOn = () => S.net && S.net.status === 'on' && S.net.url;
function inviteLink() {
  if (netOn()) return `${S.net.url}/?t=${S.info.token}`;
  const a = S.info.addresses[S.addrIdx] || S.info.addresses[0];
  const host = a ? a.ip : 'localhost';
  return `http://${host}:${S.info.port}/?t=${S.info.token}`;
}
function renderLink() {
  $('#link').value = inviteLink();
  const addrs = $('#addrs');
  addrs.innerHTML = '';
  if (S.info.addresses.length > 1) {
    S.info.addresses.forEach((a, i) => {
      const b = document.createElement('button');
      b.className = 'chip' + (i === S.addrIdx ? ' on' : '');
      b.textContent = `${a.label} · ${a.ip}`;
      b.onclick = () => { S.addrIdx = i; renderLink(); };
      addrs.appendChild(b);
    });
  }
  const cur = S.info.addresses[S.addrIdx];
  if (netOn()) { addrs.innerHTML = ''; $('#addrHint').textContent = ''; return; }
  $('#addrHint').textContent = !cur ? 'ネットワークに接続されていません。'
    : cur.label === 'Tailscale' ? ''
      : '';
}
function renderFooter() {
  const v = S.info.vigem;
  const map = {
    ready: ['ok', '仮想ゲームパッド: <b>利用できます</b>'],
    'no-driver': ['warn', '仮想ゲームパッド: <b>ドライバー未導入</b><a id="getdrv">ゲームパッドを有効にする</a>'],
    'no-dll': ['warn', '仮想ゲームパッド: <b>未設定</b>（キーボード・マウスは使えます）'],
    error: ['warn', '仮想ゲームパッド: <b>初期化に失敗</b>'],
    unavailable: ['warn', '仮想ゲームパッド: <b>利用不可</b>'],
  };
  const [c, html] = map[v] || map.unavailable;
  $('#pad').innerHTML = `<span class="dot ${c}"></span>${html}`;
  const g = $('#getdrv'); if (g) g.onclick = () => ptc.openExternal('vigem');
}

// ---------- インターネット共有 (Cloudflare Quick Tunnel) ----------
S.net = { status: 'idle', installed: true };
function renderNet() {
  const n = S.net, sub = $('#netSub');
  $('#netDot').className = 'ndot ' + (n.status === 'on' ? 'on' : n.status === 'error' ? 'err' : 'wait');
  sub.className = '';
  if (n.status === 'downloading') sub.textContent = `準備しています… ${Math.round((n.progress || 0) * 100)}%（初回のみ）`;
  else if (n.status === 'starting') sub.textContent = 'つないでいます…';
  else if (n.status === 'on') { sub.textContent = ''; sub.className = 'ok'; }
  else if (n.status === 'error') { sub.textContent = n.error || '失敗しました'; sub.className = 'bad'; }
  else sub.textContent = '';
  if (S.info && !$('#live').hidden) renderLink();
}
ptc.onTunnel((s) => { S.net = { ...S.net, ...s }; renderNet(); });

// ---------- 共有対象の選択 (画面全体 / アプリ) ----------
S.tab = 'screen'; S.list = [];
function renderSources() {
  const box = $('#sources');
  const items = S.list.filter((s) => s.kind === S.tab);
  const keep = new Set(items.map((s) => s.id));
  box.querySelectorAll('.src').forEach((el) => { if (!keep.has(el.dataset.id)) el.remove(); });
  box.querySelectorAll('.nosrc').forEach((el) => el.remove());
  if (!items.length) { box.innerHTML = '<div class="nosrc">共有できるアプリが見つかりません</div>'; return; }
  for (const s of items) {
    let b = box.querySelector(`.src[data-id="${s.id}"]`);
    if (!b) {
      b = document.createElement('button');
      b.dataset.id = s.id;
      b.innerHTML = `<img class="th" alt=""><span></span>`;
      const label = b.querySelector('span');
      if (s.icon) { const i = document.createElement('img'); i.src = s.icon; i.alt = ''; label.appendChild(i); }
      const t = document.createElement('em');
      t.textContent = s.name + (s.primary ? '（メイン）' : '');
      label.appendChild(t);
      b.onclick = () => selectSource(s.id);
      box.appendChild(b);
    }
    b.className = 'src' + (s.id === S.sourceId ? ' on' : '');
    b.querySelector('img.th').src = s.thumb;
  }
}
function selectSource(id) {
  S.sourceId = id; ptc.selectSource(id);
  const s = S.list.find((x) => x.id === id);
  S.sourceName = s ? s.name : '';
  renderSources();
}
async function loadSources() {
  if (S.sharing) return;
  try { S.list = await ptc.listSources(); } catch (_) { return; }
  if (!S.list.some((s) => s.id === S.sourceId)) {
    const p = S.list.find((s) => s.kind === 'screen' && s.primary) || S.list.find((s) => s.kind === 'screen');
    if (p) selectSource(p.id);
  } else { const s = S.list.find((x) => x.id === S.sourceId); S.sourceName = s.name; }
  renderSources();
}
document.querySelectorAll('#stab button').forEach((b) => {
  b.onclick = () => {
    S.tab = b.dataset.v;
    document.querySelectorAll('#stab button').forEach((x) => x.classList.toggle('on', x === b));
    $('#sources').innerHTML = '';
    renderSources();
  };
});
setInterval(() => { if (!S.sharing && !document.hidden) loadSources(); }, 3000);

// ---------- GPU(NVENC) ----------
function nvParams() {
  const q = QUALITY[S.quality];
  const fps = S.cfg.fps || q.fps;
  const base = S.cfg.bitrate > 0 ? S.cfg.bitrate * 1000 : q.kbps * Math.pow(fps / 60, 0.7); // 手動指定があればそれを優先
  return { kbps: Math.min(90000, Math.max(2500, Math.round(base * S.nvScale))), fps, height: S.cfg.height > 0 ? S.cfg.height : q.h };
}
ptc.onNvPackets((pk) => {
  if (!S.nv) return;
  for (const p of S.peers.values()) {
    const dc = p.video;
    if (!dc || dc.readyState !== 'open' || dc.bufferedAmount > 400000) continue; // 詰まっていたらフレームごと捨てて遅延をためない
    for (const m of pk) dc.send(m);
  }
});
ptc.onNvStats((st) => { S.nvStats = st; renderEncoder(); });
ptc.onNvExit(async () => {
  if (!S.sharing || !S.nv) return;
  if (++S.nvRestarts <= 2) { toast('GPUエンコードを再起動しています…'); const r = await ptc.nvencStart(nvParams()); if (r.ok) return; }
  S.encPref = 'cpu'; localStorage.setItem('ptc-enc', 'cpu'); renderEncPref();
  toast('GPUエンコードが止まりました。CPUに切り替えたので、もう一度共有してください');
  stop();
});
function renderEncPref() {
  document.querySelectorAll('#enc button').forEach((b) => {
    b.classList.toggle('on', b.dataset.v === S.encPref);
    if (b.dataset.v === 'gpu') { b.disabled = !S.nvInfo.available; b.title = S.nvInfo.available ? 'NVIDIA GPU(NVENC)でエンコード' : (S.nvInfo.reason || '利用できません'); }
  });
}

// ---------- エンコード設定 ----------
async function applyEncoding(peer) {
  const sender = peer.pc.getSenders().find((s) => s.track && s.track.kind === 'video');
  if (!sender) return;
  const q = QUALITY[S.quality];
  const srcH = (sender.track.getSettings && sender.track.getSettings().height) || 1080;
  const p = sender.getParameters();
  if (!p.encodings || !p.encodings.length) p.encodings = [{}];
  const e = p.encodings[0];
  e.maxBitrate = q.kbps * 1000;
  e.maxFramerate = Math.min(60, S.cfg.fps || q.fps);
  e.scaleResolutionDownBy = Math.max(1, srcH / q.h);
  e.priority = 'high';
  e.networkPriority = 'high';
  p.degradationPreference = 'maintain-framerate';
  try { await sender.setParameters(p); } catch (_) { /* ignore */ }
}

// ---------- ピア ----------
function sig(id, data) { if (S.ws && S.ws.readyState === 1) S.ws.send(JSON.stringify({ t: 'sig', id, data })); }
function relSend(peer, obj) { if (peer.rel && peer.rel.readyState === 'open') peer.rel.send(JSON.stringify(obj)); }

function roster() { return [...S.peers.values()].map((p) => ({ id: p.id, name: p.name, ctl: p.control })); }
function broadcastRoster() { const r = roster(); for (const p of S.peers.values()) relSend(p, { t: 'roster', list: r }); }

function setControl(id, on) {
  const peer = S.peers.get(id);
  if (!peer || peer.control === on) return;
  if (on && S.mode === 'turn') for (const o of S.peers.values()) if (o !== peer && o.control) revoke(o);
  peer.control = on;
  if (on) ptc.focusTarget();
  if (!on) ptc.release(id);
  relSend(peer, { t: 'ctl', on });
  broadcastRoster();
  renderPlayers();
}
function onLoss(m) { // 参加者側から届くパケット欠落率。続けて悪いときだけビットレートを下げる
  if (!S.nv || !m.total) return;
  const rate = m.lost / m.total;
  S.lossBad = rate > 0.05 ? S.lossBad + 1 : 0;
  S.lossGood = rate < 0.01 ? (S.lossGood || 0) + 1 : 0;
  const now = Date.now();
  if (S.lossBad >= 3 && nvParams().kbps > 2500 && now - (S.nvChanged || 0) > 8000) {
    S.lossBad = 0; S.nvScale *= 0.7; S.nvChanged = now;
    ptc.nvencStart(nvParams());
    toast('回線が不安定なので、画質を下げました');
  } else if (S.nvScale < 1 && S.lossGood >= 25 && now - (S.nvChanged || 0) > 30000) {
    // 25秒以上安定していたら、少しずつ元の画質へ戻す
    S.lossGood = 0; S.nvScale = Math.min(1, S.nvScale * 1.25); S.nvChanged = now;
    ptc.nvencStart(nvParams());
    toast('回線が安定したので、画質を戻しました');
  }
}
function revoke(peer) { peer.control = false; ptc.release(peer.id); relSend(peer, { t: 'ctl', on: false }); }
function revokeAll() {
  let any = false;
  for (const p of S.peers.values()) if (p.control) { revoke(p); any = true; }
  if (any) { broadcastRoster(); renderPlayers(); toast('全員の操作を止めました'); }
}

const RECENT_MS = 10 * 60 * 1000;
async function createPeer(id, name, cid) {
  closePeer(id);
  const pc = new RTCPeerConnection({ iceServers: ICE, bundlePolicy: 'max-bundle', rtcpMuxPolicy: 'require' });
  const peer = { id, name, cid, pc, control: false, color: COLORS[S.colorN++ % COLORS.length], stats: {}, last: null };
  S.peers.set(id, peer);

  peer.fast = pc.createDataChannel('fast', { negotiated: true, id: 1, ordered: false, maxRetransmits: 0 });
  peer.rel = pc.createDataChannel('rel', { negotiated: true, id: 2 });
  peer.video = pc.createDataChannel('video', { negotiated: true, id: 3, ordered: true, maxRetransmits: 0 });
  peer.fast.binaryType = 'arraybuffer';
  peer.fast.onmessage = (e) => { if (peer.control) ptc.inBin(id, e.data); };
  peer.rel.onmessage = (e) => {
    let m; try { m = JSON.parse(e.data); } catch (_) { return; }
    if (m.t === 'p') return relSend(peer, m); // RTT 計測のエコー
    if (m.t === 'loss') return onLoss(m);
    if (peer.control) ptc.inEvt(id, m);
  };
  peer.rel.onopen = () => {
    relSend(peer, { t: 'mode', mode: S.nv ? 'nvenc' : 'webrtc' }); relSend(peer, { t: 'ctl', on: peer.control }); broadcastRoster();
    // 切れる前に操作権を持っていた人が戻ってきたら、権限を自動で戻す (ほかに操作中の人がいない場合)
    const t = peer.cid && S.recent.get(peer.cid);
    if (t) {
      S.recent.delete(peer.cid);
      if (Date.now() - t < RECENT_MS && !(S.mode === 'turn' && [...S.peers.values()].some((o) => o !== peer && o.control))) { setControl(id, true); toast(`${peer.name} の操作権を戻しました`); return; }
    }
    if (S.cfg.autoGrant && ![...S.peers.values()].some((o) => o !== peer && o.control)) { setControl(id, true); toast(`${peer.name} に操作権を渡しました`); }
  };

  for (const tr of S.stream.getTracks()) pc.addTrack(tr, S.stream);
  const vt = pc.getTransceivers().find((t) => t.sender.track && t.sender.track.kind === 'video');
  if (vt && vt.setCodecPreferences) {
    const codecs = RTCRtpSender.getCapabilities('video').codecs;
    const h264 = codecs.filter((c) => /h264/i.test(c.mimeType));
    vt.setCodecPreferences([...h264, ...codecs.filter((c) => !/h264/i.test(c.mimeType))]); // H.264 はHWエンコード/デコードが効く
  }

  pc.onicecandidate = (e) => { if (e.candidate) sig(id, { ice: e.candidate }); };
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'connected') applyEncoding(peer);
    if (pc.connectionState === 'failed') { toast(`${peer.name} との接続に失敗しました。つなぎ直します`); closePeer(id); if (S.ws && S.ws.readyState === 1) S.ws.send(JSON.stringify({ t: 'reset', id })); }
    renderPlayers();
  };

  const offer = await pc.createOffer();
  offer.sdp = boostSdp(offer.sdp);
  await pc.setLocalDescription(offer);
  await applyEncoding(peer);
  sig(id, { sdp: pc.localDescription });
  renderPlayers();
}

function closePeer(id) {
  const peer = S.peers.get(id);
  if (!peer) return;
  S.peers.delete(id);
  if (peer.control && peer.cid && !peer.kicked) S.recent.set(peer.cid, Date.now());
  try { peer.pc.close(); } catch (_) { /* ignore */ }
  ptc.release(id);
  if (peer.control) broadcastRoster();
  renderPlayers();
}

// ---------- プレイヤー一覧 ----------
function renderPlayers() {
  const ul = $('#plist');
  ul.innerHTML = '';
  $('#empty').hidden = S.peers.size > 0;
  for (const p of S.peers.values()) {
    const li = document.createElement('li');
    li.className = 'row' + (p.control ? ' has' : '');
    const st = p.stats;
    const connected = p.pc.connectionState === 'connected';
    let line = '接続中…', cls = '';
    if (connected && st.rtt != null) {
      cls = st.rtt < 60 ? 'ok' : st.rtt < 120 ? 'warn' : 'bad';
      const fps = S.nv ? (S.nvStats ? S.nvStats.fps : 0) : st.fps, mb = S.nv ? (S.nvStats ? S.nvStats.mbps : 0) : st.mbps;
      line = `${Math.round(st.rtt)}ms ・ ${fps || 0}fps ・ ${mb ? mb.toFixed(1) : '0.0'}Mbps`;
    } else if (connected) line = '接続しました';
    li.innerHTML = `
      <div class="av" style="background:${p.color}">${escapeHtml([...p.name][0] || '?').toUpperCase()}</div>
      <div class="who"><b>${escapeHtml(p.name)}${p.control ? '<span class="badge play">操作中</span>' : ''}</b><span class="${cls}">${line}</span></div>
      <button class="btn pass ${p.control ? '' : 'give'}" ${connected ? '' : 'disabled'}>${p.control ? '取り戻す' : '操作権を渡す'}</button>
      <button class="btn kick" title="退出させる">✕</button>`;
    li.querySelector('.pass').onclick = () => setControl(p.id, !p.control);
    li.querySelector('.kick').onclick = () => { p.kicked = true; S.ws && S.ws.send(JSON.stringify({ t: 'kick', id: p.id })); };
    ul.appendChild(li);
  }
  renderEncoder();
}
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

function renderEncoder() {
  const el = $('#encinfo');
  if (S.sharing && S.nv) {
    const st = S.nvStats;
    el.innerHTML = `<span class="dot ok"></span>エンコード: <b>GPU（NVENC）</b> ・ H264${st ? ` ・ ${st.fps}fps ・ ${st.mbps.toFixed(1)}Mbps` : ''}`;
    el.title = 'NVIDIA NVENC' + (st && st.pipeline ? (st.pipeline === 'zero-copy' ? '（GPU内だけで処理）' : '（画面取り込みはCPUを経由）') : '');
    return;
  }
  const first = [...S.peers.values()].find((p) => p.stats.encoder);
  if (!S.sharing || !first) { el.innerHTML = ''; return; }
  const st = first.stats;
  const hw = !/OpenH264|libvpx|libaom|dav1d|software/i.test(st.encoder);
  el.innerHTML = `<span class="dot ${hw ? 'ok' : 'warn'}"></span>エンコード: <b>${hw ? 'GPU（ハードウェア）' : 'CPU（ソフトウェア）'}</b> ・ ${st.codec || ''}${st.limit && st.limit !== 'none' ? ` ・ 制限: ${st.limit === 'bandwidth' ? '回線' : st.limit === 'cpu' ? 'CPU' : st.limit}` : ''}`;
  el.title = st.encoder;
}

// ---------- 統計 ----------
async function pollStats() {
  for (const p of S.peers.values()) {
    if (p.pc.connectionState !== 'connected') continue;
    let report;
    try { report = await p.pc.getStats(); } catch (_) { continue; }
    const codecs = {};
    report.forEach((r) => { if (r.type === 'codec') codecs[r.id] = r.mimeType; });
    const now = performance.now();
    report.forEach((r) => {
      if (r.type === 'outbound-rtp' && r.kind === 'video') {
        if (p.last) p.stats.mbps = ((r.bytesSent - p.last.bytes) * 8) / ((now - p.last.t) / 1000) / 1e6;
        p.last = { bytes: r.bytesSent, t: now };
        p.stats.fps = Math.round(r.framesPerSecond || 0);
        p.stats.encoder = r.encoderImplementation || '';
        p.stats.codec = (codecs[r.codecId] || '').replace('video/', '');
        p.stats.limit = r.qualityLimitationReason;
      } else if (r.type === 'candidate-pair' && r.nominated && r.state === 'succeeded' && r.currentRoundTripTime != null) {
        p.stats.rtt = r.currentRoundTripTime * 1000;
      }
    });
  }
  if (S.sharing) renderPlayers();
}

// ---------- 共有 開始/終了 ----------
function connectSignal() {
  const ws = new WebSocket(`ws://127.0.0.1:${S.info.port}/ws?host=${S.info.hostKey}`);
  S.ws = ws;
  ws.onmessage = async (e) => {
    const m = JSON.parse(e.data);
    if (m.t === 'join') {
      if (S.cfg.approve && !(m.cid && S.approved.has(m.cid))) addPending(m);
      else { toast(`${m.name} が参加しました`); createPeer(m.id, m.name, m.cid).catch(console.error); }
    }
    else if (m.t === 'leave') { removePending(m.id); const p = S.peers.get(m.id); if (p) toast(`${p.name} が退出しました`); closePeer(m.id); }
    else if (m.t === 'sig') {
      const peer = S.peers.get(m.id);
      if (!peer) return;
      try {
        if (m.data.sdp) await peer.pc.setRemoteDescription(m.data.sdp);
        else if (m.data.ice) await peer.pc.addIceCandidate(m.data.ice);
      } catch (err) { console.warn(err); }
    }
  };
  ws.onclose = () => { if (S.sharing && S.ws === ws) setTimeout(() => S.sharing && connectSignal(), 1000); };
  return new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
}

// ---- 共有したアプリだけの音声 (appaudio.exe → PCM → AudioContext → 音声トラック) ----
const AA = { ctx: null, q: [], n: 0, pcmOn: false };
function aaClose() {
  ptc.appAudioStop();
  AA.q = []; AA.n = 0;
  if (AA.ctx) { try { AA.ctx.close(); } catch (_) { /* ignore */ } AA.ctx = null; }
}
async function appAudioTrack() {
  aaClose();
  const r = await ptc.appAudioStart();
  if (!r || !r.ok) { console.warn('[appaudio]', r && r.reason); return null; }
  const ctx = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' });
  AA.ctx = ctx;
  const dest = ctx.createMediaStreamDestination();
  const node = ctx.createScriptProcessor(1024, 0, 2);
  let cur = null, pos = 0; // 取り出し中のチャンク
  node.onaudioprocess = (e) => {
    const L = e.outputBuffer.getChannelData(0), R = e.outputBuffer.getChannelData(1);
    if (AA.n > 7200) { // 150ms 以上たまったら古い分を捨てて遅れを増やさない
      while (AA.n > 2400 && AA.q.length) { AA.n -= AA.q.shift().length >> 1; cur = null; }
    }
    for (let i = 0; i < L.length; i++) {
      if (!cur || pos >= cur.length) { cur = AA.q.shift() || null; pos = 0; if (cur) AA.n -= cur.length >> 1; }
      if (!cur) { L[i] = R[i] = 0; continue; }
      L[i] = cur[pos++] / 32768; R[i] = cur[pos++] / 32768;
    }
  };
  node.connect(dest);
  if (!AA.pcmOn) {
    AA.pcmOn = true;
    ptc.onAppPcm((b) => { if (!AA.ctx) return; const c = new Int16Array(b.slice().buffer); AA.q.push(c); AA.n += c.length >> 1; });
  }
  try { await ctx.resume(); } catch (_) { /* ignore */ }
  return dest.stream.getAudioTracks()[0] || null;
}

async function getStream() {
  const fr = Math.min(60, S.cfg.fps || 60), wantAudio = S.cfg.audio !== false;
  const video = { frameRate: { ideal: fr, max: fr }, cursor: S.cfg.cursor === false ? 'never' : 'always' };
  // アプリ(ウィンドウ)を共有しているときは、そのアプリの音だけを取る。取れなければ従来どおり PC 全体の音
  let appTrack = null;
  if (wantAudio && S.cfg.appAudio !== false && /^window:/.test(S.sourceId || '')) { try { appTrack = await appAudioTrack(); } catch (e) { console.warn(e); } }
  S.appAudio = !!appTrack;
  const withApp = (st) => { if (appTrack) st.addTrack(appTrack); return st; };
  try { return withApp(await navigator.mediaDevices.getDisplayMedia({ video, audio: wantAudio && !appTrack })); }
  catch (e) {
    try { return withApp(await navigator.mediaDevices.getDisplayMedia({ video, audio: false })); } // 音声ループバック非対応でも映像は出す
    catch (e2) {
      // 管理者権限などでブラウザ側の画面取得が始まらない場合: GPU方式なら映像は ffmpeg が取るので、取得なしで続ける
      if (S.encPref !== 'cpu' && S.nvInfo && S.nvInfo.available) {
        S.noCapture = true; S.noAudio = wantAudio && !appTrack;
        if (appTrack) return new MediaStream([appTrack]);
        if (!wantAudio) return new MediaStream();
        // 映像は ffmpeg が取るので、音声だけをシステム音声(ループバック)から取る
        try {
          await ptc.setAudioOnly(true);
          const a = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
          a.getVideoTracks().forEach((t) => { t.stop(); a.removeTrack(t); });
          if (a.getAudioTracks().length) { S.noAudio = false; return a; }
        } catch (_) { /* 音声なしで続ける */ } finally { ptc.setAudioOnly(false); }
        return new MediaStream();
      }
      throw e2;
    }
  }
}

async function start() {
  const btn = $('#start');
  let step = '準備';
  btn.disabled = true; $('#err').hidden = true;
  try {
    S.info = await ptc.getInfo();
    S.nvInfo = await ptc.nvencInfo(); renderEncPref();
    S.noCapture = false; step = '画面の取得'; S.stream = await getStream();
    S.nv = false; S.nvRestarts = 0; S.lossBad = 0; S.nvScale = 1; S.nvStats = null;
    if (S.encPref === 'gpu' && !S.nvInfo.available) toast('GPUエンコードを使えません: ' + S.nvInfo.reason + ' ・ 標準方式で共有します');
    if (S.encPref !== 'cpu' && S.nvInfo.available) {
      const r = await ptc.nvencStart(nvParams());
      if (r.ok) {
        S.nv = true;
        if (r.clamped) toast('この画面は ' + r.hz + 'Hz なので、' + r.fps + 'fps で共有します');
        for (const t of S.stream.getVideoTracks()) { t.onended = null; t.stop(); S.stream.removeTrack(t); } // 映像はNVENC側で送る。ブラウザの画面取得は止めて負荷を省く
      } else if (S.noCapture) throw new Error('GPUエンコード: ' + r.reason);
      else toast('GPUエンコードを開始できませんでした: ' + r.reason + ' ・ 標準方式で共有します');
    }
    if (S.appAudio) toast('このアプリの音だけを共有します');
    if (S.noCapture && S.noAudio && S.nv) toast('この環境では音声を共有できません (映像のみ)');
    const vt = S.stream.getVideoTracks()[0];
    if (vt) { try { vt.contentHint = 'motion'; } catch (_) { /* ignore */ } vt.onended = () => stop(); }
    S.sharing = true;
    step = '接続サーバーの起動'; await connectSignal();
    renderLink(); renderFooter();
    $('#idle').hidden = true; $('#live').hidden = false;
    setPill(true); renderPlayers();
    ptc.tunnelStart(); // 離れた相手も常に招待できるように、共有開始と同時にインターネット用リンクを用意
  } catch (e) {
    console.error(e);
    S.sharing = false;
    aaClose();
    if (S.stream) S.stream.getTracks().forEach((t) => t.stop());
    $('#err').hidden = false;
    $('#err').textContent = '共有を開始できませんでした (' + step + ': ' + ((e && (e.name + ' ' + e.message)) || '不明') + ')。選んだアプリが最小化・終了していないか確認して、もう一度お試しください。';
  } finally { btn.disabled = false; }
}

function stop(opt) {
  if (!S.sharing && !S.stream) return;
  S.sharing = false;
  S.nv = false; ptc.nvencStop();
  for (const id of [...S.peers.keys()]) closePeer(id);
  if (S.ws) { try { S.ws.close(); } catch (_) { /* ignore */ } S.ws = null; }
  if (S.stream) S.stream.getTracks().forEach((t) => t.stop());
  S.stream = null;
  aaClose();
  S.pending.clear(); renderPending();
  // トンネルは共有を止めても維持する (作り直すと Cloudflare の回数制限に当たるため)。アプリ終了時に閉じる
  $('#live').hidden = true; $('#idle').hidden = false;
  setPill(false); renderEncoder();
  loadSources();
}

// ---------- イベント ----------
$('#start').onclick = start;
$('#stop').onclick = stop;
$('#revokeAll').onclick = revokeAll;
ptc.onRevokeAll(revokeAll);
ptc.onRumble((id, l, s) => { const p = S.peers.get(id); if (p) relSend(p, { t: 'rumble', l, s }); });
ptc.onVigem((st) => { if (S.info) { S.info.vigem = st; renderFooter(); } if (st === 'ready') toast('仮想ゲームパッドを使えるようになりました'); });
ptc.onUpdate((u) => { if (u.state === 'downloading') toast('新しい版 ' + u.version + ' をダウンロード中…'); else if (u.state === 'ready') { toast('新しい版 ' + u.version + ' の準備ができました。アプリを閉じると自動で更新されます'); } });
$('#copy').onclick = async () => {
  try { await navigator.clipboard.writeText($('#link').value); } catch (_) { $('#link').select(); document.execCommand('copy'); }
  const b = $('#copy'); b.textContent = 'コピーしました'; b.classList.add('done');
  setTimeout(() => { b.textContent = 'コピー'; b.classList.remove('done'); }, 1400);
};
$('#regen').onclick = async () => {
  if (!confirm('今のリンクを無効にして、新しいリンクを発行します。\n参加中の人は全員退出になります。')) return;
  S.info = await ptc.regenToken(); renderLink(); toast('新しいリンクを発行しました');
};
document.querySelectorAll('#quality button').forEach((b) => {
  b.onclick = () => {
    S.quality = b.dataset.v;
    document.querySelectorAll('#quality button').forEach((x) => x.classList.toggle('on', x === b));
    S.nvScale = 1; S.cfg.quality = S.quality; ptc.setSettings({ quality: S.quality });
    if (S.nv) ptc.nvencStart(nvParams()); else for (const p of S.peers.values()) applyEncoding(p);
  };
});
document.querySelectorAll('#mode button').forEach((b) => {
  b.onclick = () => {
    S.mode = b.dataset.v; S.cfg.mode = S.mode; ptc.setSettings({ mode: S.mode });
    document.querySelectorAll('#mode button').forEach((x) => x.classList.toggle('on', x === b));
    if (S.mode === 'turn') { // 交代モードに戻したら、最初の1人だけ残す
      const holders = [...S.peers.values()].filter((p) => p.control);
      holders.slice(1).forEach(revoke);
      if (holders.length > 1) { broadcastRoster(); renderPlayers(); }
    }
  };
});

document.querySelectorAll('#enc button').forEach((b) => {
  b.onclick = async () => {
    if (b.disabled || S.encPref === b.dataset.v) return;
    S.encPref = b.dataset.v; localStorage.setItem('ptc-enc', S.encPref); ptc.setSettings({ enc: S.encPref }); renderEncPref();
    if (S.sharing) { stop({ keepTunnel: true }); await start(); } // 共有中なら、リンクはそのままで再開
  };
});

(async () => {
  S.nvInfo = await ptc.nvencInfo(); renderEncPref();
  S.info = await ptc.getInfo();
  S.net = { ...S.net, ...(await ptc.tunnelGet()) };
  renderNet();
  renderFooter();
  loadSources();
  setInterval(pollStats, 2000);
})();
