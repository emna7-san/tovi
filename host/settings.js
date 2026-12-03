'use strict';
// 共有中の共有先の切り替え + 設定画面 (ショートカット編集ほか)。host.js の S / ptc / start / stop などを使う。

const SC_LABEL = { revokeAll: '全員の操作を止める', toggleShare: '共有の開始 / 終了', picker: '共有先を切り替える', toggleWindow: 'このアプリを表示 / 最小化' };
const SC_DEF = { revokeAll: 'Control+Shift+F12', toggleShare: 'Control+Shift+F9', picker: 'Control+Shift+F10', toggleWindow: 'Control+Shift+F11' };
const accParts = (a) => (a ? a.split('+').map((p) => (p === 'Control' ? 'Ctrl' : p === 'Super' ? 'Win' : p)) : []);
const accLabel = (a) => (a ? accParts(a).join(' + ') : '未設定');
S.scFailed = {};

function syncCfg(r) {
  S.cfg = r.settings; S.scFailed = r.failed || {};
  const k = $('#revKeys');
  if (k) { k.innerHTML = ''; accParts(S.cfg.shortcuts.revokeAll).forEach((p) => { const e = document.createElement('kbd'); e.textContent = p; k.appendChild(e); }); }
}
function applyCfg(r) {
  syncCfg(r);
  const c = r.settings;
  S.quality = c.quality;
  document.querySelectorAll('#quality button').forEach((x) => x.classList.toggle('on', x.dataset.v === c.quality));
  S.mode = c.mode;
  document.querySelectorAll('#mode button').forEach((x) => x.classList.toggle('on', x.dataset.v === c.mode));
  S.encPref = c.enc; localStorage.setItem('ptc-enc', c.enc); renderEncPref();
}
async function save(patch) {
  const r = await ptc.setSettings(patch);
  syncCfg(r);
  return r;
}

// ---------- 共有先の切り替え ----------
const PK = { tab: 'screen', list: [], t: 0 };
function pkRender() {
  const box = $('#sources2');
  const items = PK.list.filter((s) => s.kind === PK.tab);
  const keep = new Set(items.map((s) => s.id));
  box.querySelectorAll('.src').forEach((el) => { if (!keep.has(el.dataset.id)) el.remove(); });
  box.querySelectorAll('.nosrc').forEach((el) => el.remove());
  if (!items.length) { box.innerHTML = '<div class="nosrc">共有できるアプリが見つかりません</div>'; return; }
  for (const s of items) {
    let b = box.querySelector(`.src[data-id="${s.id}"]`);
    if (!b) {
      b = document.createElement('button');
      b.dataset.id = s.id;
      b.innerHTML = '<img class="th" alt=""><span></span>';
      const label = b.querySelector('span');
      if (s.icon) { const i = document.createElement('img'); i.src = s.icon; i.alt = ''; label.appendChild(i); }
      const t = document.createElement('em');
      t.textContent = s.name + (s.primary ? '（メイン）' : '');
      label.appendChild(t);
      b.onclick = () => { closePicker(); switchSource(s.id); };
      box.appendChild(b);
    }
    b.className = 'src' + (s.id === S.sourceId ? ' on' : '');
    b.querySelector('img.th').src = s.thumb;
  }
}
async function pkLoad() { try { PK.list = await ptc.listSources(); } catch (_) { return; } pkRender(); }
function openPicker() {
  if (!S.sharing) { toast('共有を開始すると、切り替えられます'); return; }
  PK.tab = (S.sourceId || '').startsWith('window') ? 'window' : 'screen';
  document.querySelectorAll('#stab2 button').forEach((x) => x.classList.toggle('on', x.dataset.v === PK.tab));
  $('#sources2').innerHTML = '';
  $('#picker').hidden = false;
  pkLoad(); clearInterval(PK.t); PK.t = setInterval(pkLoad, 2500);
}
function closePicker() { $('#picker').hidden = true; clearInterval(PK.t); }
document.querySelectorAll('#stab2 button').forEach((b) => {
  b.onclick = () => { PK.tab = b.dataset.v; document.querySelectorAll('#stab2 button').forEach((x) => x.classList.toggle('on', x === b)); $('#sources2').innerHTML = ''; pkRender(); };
});
$('#switch').onclick = openPicker;
$('#pkClose').onclick = closePicker;

function curName() { const el = $('#curName'); if (el) el.textContent = S.sourceName || ''; setPill(S.sharing); }

// 友達の接続は切らずに、映像と音声だけを差し替える
async function switchSource(id) {
  if (!S.sharing || S.switching || id === S.sourceId) return;
  S.switching = true;
  const prevId = S.sourceId, prevName = S.sourceName;
  try {
    const item = PK.list.find((x) => x.id === id) || S.list.find((x) => x.id === id);
    S.sourceId = id; S.sourceName = item ? item.name : '';
    await ptc.selectSource(id);
    if (S.nv) {
      const r = await ptc.nvencStart(nvParams());
      if (!r.ok) throw new Error('GPUエンコード: ' + r.reason);
    }
    const old = S.stream;
    const ns = await getStream();
    if (S.nv) for (const t of ns.getVideoTracks()) { t.onended = null; t.stop(); ns.removeTrack(t); } // 映像は NVENC 側で送る
    const swap = async (kind) => {
      const tr = ns.getTracks().find((t) => t.kind === kind) || null;
      for (const p of S.peers.values()) {
        const tc = p.pc.getTransceivers().find((x) => x.receiver && x.receiver.track && x.receiver.track.kind === kind && x.sender);
        if (tc) { try { await tc.sender.replaceTrack(tr); } catch (e) { console.warn(e); } }
      }
    };
    await swap('audio');
    if (!S.nv) { await swap('video'); for (const p of S.peers.values()) applyEncoding(p); }
    S.stream = ns;
    if (old) old.getTracks().forEach((t) => { t.onended = null; t.stop(); });
    const vt = ns.getVideoTracks()[0];
    if (vt) { try { vt.contentHint = 'motion'; } catch (_) { /* ignore */ } vt.onended = () => stop(); }
    curName();
    toast('共有先を「' + (S.sourceName || '') + '」に切り替えました' + (S.appAudio ? '（アプリの音のみ）' : ''));
  } catch (e) {
    console.error(e);
    S.sourceId = prevId; S.sourceName = prevName; ptc.selectSource(prevId); curName();
    toast('切り替えに失敗しました: ' + ((e && e.message) || e));
  } finally { S.switching = false; }
}

// ---------- 参加の承認 ----------
function addPending(m) {
  S.pending.set(m.id, { id: m.id, name: m.name, cid: m.cid });
  if (S.ws && S.ws.readyState === 1) S.ws.send(JSON.stringify({ t: 'hold', id: m.id }));
  toast(m.name + ' が参加を希望しています');
  renderPending();
}
function removePending(id) { if (S.pending.delete(id)) renderPending(); }
function renderPending() {
  const ul = $('#pending'); if (!ul) return;
  ul.innerHTML = '';
  for (const p of S.pending.values()) {
    const li = document.createElement('li'); li.className = 'row';
    li.innerHTML = '<div class="av" style="background:#fbbf24"></div><div class="who"><b></b><span>参加の許可を待っています</span></div><button class="btn primary">許可</button><button class="btn">拒否</button>';
    li.querySelector('.av').textContent = (p.name || '?').slice(0, 1);
    li.querySelector('b').textContent = p.name;
    const [ok, no] = li.querySelectorAll('button');
    ok.onclick = () => { S.pending.delete(p.id); if (p.cid) S.approved.add(p.cid); renderPending(); createPeer(p.id, p.name, p.cid).catch(console.error); };
    no.onclick = () => { S.pending.delete(p.id); if (S.ws) S.ws.send(JSON.stringify({ t: 'kick', id: p.id })); renderPending(); };
    ul.appendChild(li);
  }
}

// ---------- 管理者権限の警告 ----------
setInterval(async () => {
  if (!S.sharing) { $('#warn').hidden = true; return; }
  try { const r = await ptc.targetWarn(); $('#warn').hidden = !r.warn; } catch (_) { /* ignore */ }
}, 3000);

// ---------- 設定画面 ----------
let recording = null; // { id, btn }
function accelFromEvent(e) {
  const k = e.code; let key = null;
  if (/^Key[A-Z]$/.test(k)) key = k.slice(3);
  else if (/^Digit\d$/.test(k)) key = k.slice(5);
  else if (/^F([1-9]|1\d|2[0-4])$/.test(k)) key = k;
  else key = { ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Space: 'Space', Enter: 'Return', Tab: 'Tab', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', Insert: 'Insert', Delete: 'Delete' }[k] || null;
  if (!key) return null;
  const mods = [];
  if (e.ctrlKey) mods.push('Control'); if (e.altKey) mods.push('Alt'); if (e.shiftKey) mods.push('Shift'); if (e.metaKey) mods.push('Super');
  if (!mods.length && !/^F\d/.test(key)) return 'need-mod';
  return [...mods, key].join('+');
}
window.addEventListener('keydown', async (e) => {
  if (e.key === 'Escape' && !recording) { if (!$('#settings').hidden) closeSettings(); else if (!$('#picker').hidden) closePicker(); return; }
  if (!recording) return;
  e.preventDefault(); e.stopPropagation();
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return; // 修飾キーだけのときは待つ
  const { id } = recording;
  if (e.key === 'Escape') { recording = null; renderSettings(); return; }
  let acc;
  if (e.key === 'Backspace') acc = '';
  else { acc = accelFromEvent(e); if (acc === null) { toast('このキーは使えません'); return; } if (acc === 'need-mod') { toast('Ctrl・Alt・Shift のどれかと一緒に押してください'); return; } }
  recording = null;
  const dup = acc && Object.entries(S.cfg.shortcuts).find(([k, v]) => k !== id && v === acc);
  if (dup) { toast('「' + SC_LABEL[dup[0]] + '」と同じです。別のキーにしてください'); renderSettings(); return; }
  await save({ shortcuts: { [id]: acc } });
  renderSettings();
}, true);

function swEl(on, onChange) {
  const b = document.createElement('button');
  b.className = 'sw'; b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', String(!!on)); b.innerHTML = '<i></i>';
  b.onclick = () => { const v = b.getAttribute('aria-checked') !== 'true'; b.setAttribute('aria-checked', String(v)); onChange(v); };
  return b;
}
function row(title, desc, control) {
  const r = document.createElement('div'); r.className = 'strow';
  const t = document.createElement('div'); t.className = 'stt';
  t.innerHTML = '<b></b><span></span>'; t.querySelector('b').textContent = title; t.querySelector('span').remove();
  r.appendChild(t); r.appendChild(control); return r;
}
function renderSettings() {
  const body = $('#stBody'); body.innerHTML = '';
  const c = S.cfg;

  const h1 = document.createElement('h3'); h1.textContent = 'ショートカットキー'; body.appendChild(h1);
  for (const id of Object.keys(SC_LABEL)) {
    const wrap = document.createElement('div'); wrap.className = 'kwrap';
    const kb = document.createElement('button'); kb.className = 'btn keybtn' + (recording && recording.id === id ? ' rec' : '');
    kb.textContent = recording && recording.id === id ? 'キーを押してください…' : accLabel(c.shortcuts[id]);
    kb.onclick = () => { recording = { id }; renderSettings(); };
    const rs = document.createElement('button'); rs.className = 'link'; rs.textContent = '初期値'; rs.title = SC_DEF[id] ? accLabel(SC_DEF[id]) : '';
    rs.onclick = async () => { recording = null; await save({ shortcuts: { [id]: SC_DEF[id] } }); renderSettings(); };
    wrap.appendChild(kb); wrap.appendChild(rs);
    const r = row(SC_LABEL[id], S.scFailed[id] ? '⚠ 他のアプリが使っているため登録できませんでした' : (recording && recording.id === id ? 'Esc でキャンセル / Backspace で解除' : ''), wrap);
    if (S.scFailed[id]) r.classList.add('warnrow');
    body.appendChild(r);
  }

  const h2 = document.createElement('h3'); h2.textContent = '映像と音声'; body.appendChild(h2);
  const fps = document.createElement('div'); fps.className = 'seg small';
  [30, 60, 90, 120, 144, 165, 240].forEach((n) => { const b = document.createElement('button'); b.textContent = String(n); b.className = c.fps === n ? 'on' : ''; b.onclick = async () => { await save({ fps: n }); if (S.sharing) { if (S.nv) ptc.nvencStart(nvParams()); else for (const p of S.peers.values()) applyEncoding(p); } renderSettings(); }; fps.appendChild(b); });
  body.appendChild(row('フレームレート上限 (fps)', '61以上は GPU(NVENC) のときだけ有効です。上限は共有する画面のリフレッシュレートで、ビットレートも自動で増えます。CPU方式は60まで', fps));
  const hs = document.createElement('div'); hs.className = 'seg small';
  [[0, 'プリセット'], [720, '720p'], [1080, '1080p'], [1440, '1440p'], [4320, '元のサイズ']].forEach(([n, t]) => { const b = document.createElement('button'); b.textContent = t; b.className = c.height === n ? 'on' : ''; b.onclick = async () => { await save({ height: n }); if (S.sharing && S.nv) ptc.nvencStart(nvParams()); renderSettings(); }; hs.appendChild(b); });
  body.appendChild(row('解像度', 'GPU(NVENC)のときの映像サイズです。「プリセット」はメイン画面の画質に合わせます', hs));
  const br = document.createElement('div'); br.className = 'stepper';
  const brn = document.createElement('b'); brn.textContent = c.bitrate > 0 ? c.bitrate + ' Mbps' : '自動'; brn.style.minWidth = '72px';
  const mkb = (t, d) => { const b = document.createElement('button'); b.className = 'btn'; b.textContent = t; b.onclick = async () => { const cur = c.bitrate > 0 ? c.bitrate : 0; let next = cur === 0 ? (d > 0 ? 16 : 0) : cur + d * 2; if (next < 2) next = 0; if (next > 80) next = 80; await save({ bitrate: next }); if (S.sharing && S.nv) ptc.nvencStart(nvParams()); renderSettings(); }; return b; };
  br.appendChild(mkb('−', -1)); br.appendChild(brn); br.appendChild(mkb('＋', 1));
  body.appendChild(row('ビットレート', '高いほどきれいですが、相手の回線に余裕が必要です。「自動」は画質とフレームレートに合わせます。回線が悪いときは自動で一時的に下げます', br));
  body.appendChild(row('音声を共有する', '共有中に変えたときは、次の共有から反映されます', swEl(c.audio, (v) => save({ audio: v }))));
  body.appendChild(row('アプリの音だけを共有する', 'オフにするとパソコン全体の音になります（Discord の声も入ります）', swEl(c.appAudio, (v) => save({ appAudio: v }))));
  body.appendChild(row('マウスカーソルを映像に映す', 'ゲーム側でカーソルを描いているときはオフにします', swEl(c.cursor, (v) => save({ cursor: v }))));

  const h3 = document.createElement('h3'); h3.textContent = '参加と操作'; body.appendChild(h3);
  const st = document.createElement('div'); st.className = 'stepper';
  const num = document.createElement('b'); num.textContent = c.maxViewers + ' 人';
  const mk = (t, d) => { const b = document.createElement('button'); b.className = 'btn'; b.textContent = t; b.onclick = async () => { await save({ maxViewers: Math.max(1, Math.min(8, c.maxViewers + d)) }); renderSettings(); }; return b; };
  st.appendChild(mk('−', -1)); st.appendChild(num); st.appendChild(mk('＋', 1));
  body.appendChild(row('最大参加人数', '多いほど、あなたのPCと回線に負荷がかかります', st));
  body.appendChild(row('参加を承認制にする', '参加のたびに、許可するか選べます。一度許可した人は、再接続のときは聞きません', swEl(c.approve, (v) => save({ approve: v }))));
  body.appendChild(row('最初に入った人に操作権を渡す', 'ほかに操作中の人がいないときだけ自動で渡します', swEl(c.autoGrant, (v) => save({ autoGrant: v }))));

  const h4 = document.createElement('h3'); h4.textContent = 'アプリ'; body.appendChild(h4);
  body.appendChild(row('Windows の起動時に自動で開く', 'インストール版のみ有効です', swEl(c.autoStart, (v) => save({ autoStart: v }))));
  body.appendChild(row('このウィンドウを録画・配信に映さない', '', swEl(c.hideWindow !== false, (v) => save({ hideWindow: v }))));
  const sel = document.createElement('select'); sel.className = 'btn langsel';
  const mkOpt = (v, t) => { const o = document.createElement('option'); o.value = v; o.textContent = t; if (I18N.pref() === v) o.selected = true; sel.appendChild(o); };
  mkOpt('auto', 'システムの設定に合わせる'); Object.entries(I18N.LANGS).forEach(([k, n]) => mkOpt(k, n));
  sel.onchange = () => { I18N.set(sel.value, true); renderSettings(); };
  body.appendChild(row('言語', '', sel));
  const dg = document.createElement('button'); dg.className = 'btn'; dg.textContent = 'コピー';
  dg.onclick = async () => { try { const t = await ptc.diag(); await navigator.clipboard.writeText(t); dg.textContent = 'コピーしました'; setTimeout(() => { dg.textContent = 'コピー'; }, 1500); } catch (_) { toast('コピーできませんでした'); } };
  body.appendChild(row('診断情報をコピー', 'うまく動かないときに、開発者へ送ってください（リンクのトークンは含まれません）', dg));

}
function openSettings() { recording = null; renderSettings(); $('#settings').hidden = false; }
function closeSettings() { recording = null; $('#settings').hidden = true; }
$('#gear').onclick = openSettings;
$('#stClose').onclick = closeSettings;
document.querySelectorAll('.modal').forEach((m) => { m.addEventListener('mousedown', (e) => { if (e.target === m) { if (m.id === 'settings') closeSettings(); else closePicker(); } }); });

ptc.onShortcut((n) => {
  if (n === 'toggleShare') { if (S.sharing) stop(); else start(); }
  else if (n === 'picker') openPicker();
});

(async () => {
  try { applyCfg(await ptc.getSettings()); } catch (e) { console.warn(e); }
})();
