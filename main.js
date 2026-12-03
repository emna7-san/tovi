'use strict';
const { app, BrowserWindow, ipcMain, desktopCapturer, session, screen, globalShortcut, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { createServer } = require('./server');
const input = require('./input');
const tunnel = require('./tunnel');
const nvenc = require('./nvenc');
const { spawn } = require('child_process');

// 最小化・非表示でもキャプチャとエンコードが止まらないように
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');

// 名前を変えても、設定の保存先 (従来のフォルダ) は変えない
if (app.isPackaged) app.setPath('userData', path.join(app.getPath('appData'), 'pass-the-controller'));
if (!app.requestSingleInstanceLock()) { app.quit(); }
app.setAppUserModelId('com.passthecontroller.app');
// 同梱の ffmpeg / cloudflared の場所 (インストール版は resources/bin、開発時は bin)
const binDir = app.isPackaged ? path.join(process.resourcesPath, 'bin') : path.join(__dirname, 'bin');

let win = null, srv = null, port = 0;
let cfg = null, selectedSourceId = null, audioOnly = false;
const hostKey = crypto.randomBytes(16).toString('hex');
const cfgFile = () => path.join(app.getPath('userData'), 'config.json');
const newToken = () => crypto.randomBytes(9).toString('base64url');

function loadCfg() {
  try { cfg = JSON.parse(fs.readFileSync(cfgFile(), 'utf8')); } catch (_) { cfg = {}; }
  if (!cfg.token) { cfg.token = newToken(); saveCfg(); }
}
function saveCfg() { try { fs.mkdirSync(path.dirname(cfgFile()), { recursive: true }); fs.writeFileSync(cfgFile(), JSON.stringify(cfg)); } catch (_) { /* ignore */ } }

function addresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      const [o1, o2] = a.address.split('.').map(Number);
      const tail = o1 === 100 && o2 >= 64 && o2 <= 127;
      const virtual = /vethernet|vmware|virtualbox|wsl|hyper-v|docker/i.test(name);
      if (virtual) continue;
      out.push({ ip: a.address, label: tail ? 'Tailscale' : 'LAN', rank: tail ? 1 : 0 });
    }
  }
  return out.sort((a, b) => a.rank - b.rank);
}

function info() {
  return { port, token: cfg.token, hostKey, addresses: addresses(), vigem: input.vigemStatus(), injection: input.injectionAvailable() };
}

async function screenSources(thumb) {
  return desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: thumb ? { width: 320, height: 180 } : { width: 0, height: 0 }, fetchWindowIcons: !!thumb });
}
// display_id が空で返る環境があるので、その場合は screen:N の N や並び順でディスプレイを推定する
function displayFor(s, srcs) {
  const all = screen.getAllDisplays();
  const byId = all.find((x) => s.display_id && String(x.id) === String(s.display_id));
  if (byId) return byId;
  const list = (srcs || []).filter((x) => x.id.startsWith('screen'));
  const idx = list.findIndex((x) => x.id === s.id);
  if (all.length === list.length && idx >= 0) return all[idx];
  const n = Number((/^screen:(\d+):/.exec(s.id) || [])[1]);
  return all[n] || screen.getPrimaryDisplay();
}
function pickSource(srcs) {
  const prim = screen.getPrimaryDisplay();
  return srcs.find((x) => x.id === selectedSourceId) || srcs.find((x) => x.id.startsWith('screen') && displayFor(x, srcs).id === prim.id) || srcs.find((x) => x.id.startsWith('screen'));
}
// 選んだ共有対象に合わせて、入力の座標変換先 (画面 or ウィンドウ) を切り替える
function applyTarget(s, srcs) {
  const m = /^window:(\d+):/.exec(s.id);
  if (m) input.setWindowTarget(m[1]); else applyDisplayRect(displayFor(s, srcs));
}
function applyDisplayRect(d) {
  const r = screen.dipToScreenRect(null, d.bounds);
  input.setDisplayRect({ x: r.x, y: r.y, w: r.width, h: r.height });
}

// 自動更新: 起動時に GitHub のリリースを確認し、新しい版があれば裏でダウンロードして終了時に入れ替える
function setupUpdater() {
  if (!app.isPackaged) return;
  try {
    const { autoUpdater } = require('electron-updater');
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    const tell = (s) => { if (win && !win.isDestroyed()) win.webContents.send('update', s); };
    autoUpdater.on('update-available', (i) => tell({ state: 'downloading', version: i.version }));
    autoUpdater.on('update-downloaded', (i) => tell({ state: 'ready', version: i.version }));
    autoUpdater.on('error', (e) => console.error('[update]', e && e.message));
    ipcMain.on('update-install', () => { try { autoUpdater.quitAndInstall(); } catch (_) { /* ignore */ } });
    const check = () => autoUpdater.checkForUpdates().catch(() => {});
    check(); setInterval(check, 6 * 3600 * 1000);
  } catch (e) { console.error('[update] init failed', e.message); }
}

// ---------- 設定 (config.json の settings) とショートカット ----------
const SC_DEFAULT = { revokeAll: 'Control+Shift+F12', toggleShare: 'Control+Shift+F9', picker: 'Control+Shift+F10', toggleWindow: 'Control+Shift+F11' };
const DEFAULTS = { quality: 'balanced', fps: 60, enc: 'auto', maxViewers: 4, audio: true, appAudio: true, cursor: true, mode: 'turn', autoGrant: false, bitrate: 0, height: 0, approve: false, autoStart: false, hideWindow: true };
const ACCEL_RE = /^(?:(?:Control|Alt|Shift|Super)\+)*(?:[A-Z0-9]|F(?:[1-9]|1\d|2[0-4])|Up|Down|Left|Right|Space|Return|Tab|Home|End|PageUp|PageDown|Insert|Delete)$/;
function getSettings() {
  const s = (cfg && cfg.settings) || {};
  const auto = app.isPackaged ? app.getLoginItemSettings().openAtLogin : !!s.autoStart;
  return { ...DEFAULTS, ...s, autoStart: auto, shortcuts: { ...SC_DEFAULT, ...(s.shortcuts || {}) } };
}
function cleanPatch(p, cur) {
  const o = {};
  if (['light', 'balanced', 'high'].includes(p.quality)) o.quality = p.quality;
  if ([30, 60, 90, 120, 144, 165, 240].includes(p.fps)) o.fps = p.fps;
  if (['auto', 'gpu', 'cpu'].includes(p.enc)) o.enc = p.enc;
  if (['turn', 'multi'].includes(p.mode)) o.mode = p.mode;
  if (Number.isInteger(p.bitrate) && (p.bitrate === 0 || (p.bitrate >= 2 && p.bitrate <= 80))) o.bitrate = p.bitrate;
  if ([0, 720, 1080, 1440, 4320].includes(p.height)) o.height = p.height;
  if (Number.isInteger(p.maxViewers)) o.maxViewers = Math.max(1, Math.min(8, p.maxViewers));
  for (const k of ['audio', 'appAudio', 'cursor', 'autoGrant', 'approve', 'autoStart', 'hideWindow']) if (typeof p[k] === 'boolean') o[k] = p[k];
  if (p.shortcuts && typeof p.shortcuts === 'object') {
    const sc = { ...cur.shortcuts };
    for (const id of Object.keys(SC_DEFAULT)) {
      if (!(id in p.shortcuts)) continue;
      const v = p.shortcuts[id];
      if (v === '' || (typeof v === 'string' && ACCEL_RE.test(v))) sc[id] = v;
    }
    const used = Object.values(sc).filter(Boolean);
    if (new Set(used).size === used.length) o.shortcuts = sc; // 重複があれば変更しない
  }
  return o;
}
let scFailed = {};
function showWin() { if (!win || win.isDestroyed()) return; if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
function registerShortcuts() {
  globalShortcut.unregisterAll(); scFailed = {};
  const sc = getSettings().shortcuts, send = (...a) => { if (win && !win.isDestroyed()) win.webContents.send(...a); };
  const act = {
    revokeAll: () => send('revoke-all'),
    toggleShare: () => send('shortcut', 'toggleShare'),
    picker: () => { showWin(); send('shortcut', 'picker'); },
    toggleWindow: () => { if (!win || win.isDestroyed()) return; if (win.isVisible() && !win.isMinimized() && win.isFocused()) win.minimize(); else showWin(); },
  };
  for (const [id, fn] of Object.entries(act)) {
    if (!sc[id]) continue;
    let ok = false; try { ok = globalShortcut.register(sc[id], fn); } catch (_) { ok = false; }
    if (!ok) scFailed[id] = true;
  }
}

function createWindow() {
  win = new BrowserWindow({
    width: 980, height: 700, minWidth: 820, minHeight: 600,
    icon: path.join(__dirname, 'build', 'icon.png'), backgroundColor: '#0a0a0f', show: false, autoHideMenuBar: true,
    titleBarStyle: 'hidden', titleBarOverlay: { color: '#0a0a0f', symbolColor: '#8b8aa0', height: 44 },
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
  });
  win.setContentProtection(getSettings().hideWindow !== false); // 既定: このウィンドウは共有映像・録画に映らない
  win.loadFile(path.join(__dirname, 'host', 'index.html'));
  win.once('ready-to-show', () => win.show());
}

app.whenReady().then(async () => {
  loadCfg();
  input.initVigem();

  srv = createServer({ clientDir: path.join(__dirname, 'client'), getToken: () => cfg.token, hostKey });
  port = await srv.listen(8787);
  srv.setMax(getSettings().maxViewers);

  // 画面キャプチャ (+ システム音声ループバック)
  session.defaultSession.setDisplayMediaRequestHandler(async (_req, cb) => {
    try {
      const srcs = await screenSources(false);
      if (audioOnly) { // 音声だけが欲しいとき: 映像には取得しやすい自分のウィンドウを使い、受け取り側で映像を捨てる
        const own = srcs.find((x) => x.id.startsWith('window') && x.name === 'Tovi') || srcs.find((x) => x.id.startsWith('window')) || srcs[0];
        return cb({ video: own, audio: 'loopback' });
      }
      const s = pickSource(srcs);
      applyTarget(s, srcs);
      cb({ video: s, audio: 'loopback' });
    } catch (e) { console.error(e); cb({}); }
  }, { useSystemPicker: false });

  ipcMain.handle('get-info', () => info());
  // 共有対象のアプリが管理者権限で動いていて、こちらが管理者でないと、操作が届かない
  ipcMain.handle('target-warn', () => {
    try {
      if (input.selfElevated() !== false) return { warn: false };
      const m = selectedSourceId && /^window:(\d+):/.exec(selectedSourceId);
      const pid = m ? input.pidOfWindow(m[1]) : input.foregroundPid();
      if (!pid || pid === process.pid) return { warn: false };
      return { warn: input.isElevatedPid(pid) === true };
    } catch (_) { return { warn: false }; }
  });
  // 困ったときに送ってもらう診断情報
  ipcMain.handle('diag', async () => {
    const L = [];
    L.push('Tovi ' + app.getVersion() + ' (' + (app.isPackaged ? 'installed' : 'dev') + ')');
    L.push('Electron ' + process.versions.electron + ' / Windows ' + os.release() + ' / ' + os.arch());
    L.push('CPU: ' + (os.cpus()[0] || {}).model + ' x' + os.cpus().length + ' / RAM ' + Math.round(os.totalmem() / 2 ** 30) + 'GB');
    L.push('管理者で実行: ' + String(input.selfElevated()));
    L.push('NVENC: ' + JSON.stringify(nvenc.get()));
    L.push('仮想ゲームパッド: ' + input.vigemStatus() + ' / 入力注入: ' + String(input.injectionAvailable()));
    L.push('トンネル: ' + tunnel.get().status + (tunnel.get().error ? ' (' + tunnel.get().error + ')' : ''));
    for (const d of screen.getAllDisplays()) L.push('画面: ' + d.bounds.width + 'x' + d.bounds.height + ' @' + d.displayFrequency + 'Hz scale=' + d.scaleFactor + (d.id === screen.getPrimaryDisplay().id ? ' (メイン)' : ''));
    for (const f of ['ffmpeg/ffmpeg.exe', 'cloudflared.exe', 'ViGEmClient.dll', 'appaudio.exe']) L.push(f + ': ' + (fs.existsSync(path.join(binDir, f)) ? 'あり' : 'なし'));
    L.push('設定: ' + JSON.stringify(getSettings()));
    return L.join('\n');
  });
  ipcMain.handle('settings-get', () => ({ settings: getSettings(), failed: scFailed }));
  ipcMain.handle('settings-set', (_e, patch) => {
    const cur = getSettings();
    const clean = cleanPatch(patch || {}, cur);
    cfg.settings = { ...cur, ...clean };
    saveCfg();
    if ('autoStart' in clean && app.isPackaged) { try { app.setLoginItemSettings({ openAtLogin: clean.autoStart }); } catch (_) { /* ignore */ } }
    if ('hideWindow' in clean && win && !win.isDestroyed()) win.setContentProtection(clean.hideWindow);
    srv.setMax(cfg.settings.maxViewers);
    registerShortcuts();
    return { settings: getSettings(), failed: scFailed };
  });
  ipcMain.handle('list-sources', async () => {
    const srcs = await screenSources(true);
    const primary = String(screen.getPrimaryDisplay().id);
    const out = [];
    let n = 0;
    for (const s of srcs) {
      if (s.id.startsWith('screen')) {
        out.push({ id: s.id, kind: 'screen', name: `画面 ${++n}`, primary: displayFor(s, srcs).id === screen.getPrimaryDisplay().id, thumb: s.thumbnail.toDataURL() });
      } else {
        if (!s.name.trim() || s.name === 'Tovi' || s.thumbnail.isEmpty() || /^(NVIDIA GeForce Overlay|Program Manager|Microsoft Text Input Application|Windows Input Experience)/i.test(s.name)) continue;
        out.push({ id: s.id, kind: 'window', name: s.name, icon: s.appIcon && !s.appIcon.isEmpty() ? s.appIcon.toDataURL() : '', thumb: s.thumbnail.toDataURL() });
      }
    }
    return out;
  });
  ipcMain.handle('set-audio-only', (_e, v) => { audioOnly = !!v; return true; });
  ipcMain.on('focus-target', () => { try { input.focusTarget(); } catch (_) { /* ignore */ } });
  ipcMain.handle('select-source', (_e, id) => { selectedSourceId = id; return true; });
  ipcMain.handle('regen-token', () => { cfg.token = newToken(); saveCfg(); srv.kickAll(); return info(); });
  ipcMain.on('in:bin', (_e, id, buf) => { try { input.handleBin(String(id), buf instanceof Uint8Array ? buf : new Uint8Array(buf)); } catch (_) { /* ignore */ } });
  ipcMain.on('in:evt', (_e, id, msg) => { try { input.handleEvt(String(id), msg); } catch (_) { /* ignore */ } });
  ipcMain.on('in:release', (_e, id) => input.releaseAll(String(id)));
  // 仮想ゲームパッド用ドライバー(ViGEmBus)を同梱のインストーラーで入れる。管理者の確認画面が出る。入ったら自動で検出する
  input.onRumble((owner, large, small) => { if (win && !win.isDestroyed()) win.webContents.send('rumble', owner, large, small); });
  let vigemPoll = null;
  ipcMain.on('open', (_e, key) => {
    if (key !== 'vigem') return;
    const setup = path.join(binDir, 'ViGEmBus_setup.exe');
    if (!fs.existsSync(setup)) { shell.openExternal('https://github.com/nefarius/ViGEmBus/releases/latest'); return; }
    shell.openPath(setup);
    clearInterval(vigemPoll);
    let n = 0;
    vigemPoll = setInterval(() => {
      const st = input.initVigem();
      if (st === 'ready' || ++n > 90) { clearInterval(vigemPoll); if (win && !win.isDestroyed()) win.webContents.send('vigem', st); }
    }, 3000);
  });

  tunnel.init(binDir, (s) => { if (win && !win.isDestroyed()) win.webContents.send('tunnel', s); });
  ipcMain.handle('tunnel-get', () => ({ ...tunnel.get(), installed: tunnel.installed() }));
  ipcMain.handle('tunnel-start', () => tunnel.start(port));
  ipcMain.handle('tunnel-stop', () => tunnel.stop());

  nvenc.init(binDir, {
    onPackets: (pk) => { if (win && !win.isDestroyed()) win.webContents.send('nv:pkts', pk); },
    onStats: (st) => { if (win && !win.isDestroyed()) win.webContents.send('nv:stats', st); },
    onExit: (code, reason) => { if (win && !win.isDestroyed()) win.webContents.send('nv:exit', { code, reason }); },
  });
  nvenc.probe();
  ipcMain.handle('nvenc-info', async () => (nvenc.get().reason === '未確認' ? nvenc.probe() : nvenc.get()));
  ipcMain.handle('nvenc-start', async (_e, o) => {
    const srcs = await screenSources(false);
    const s = pickSource(srcs);
    applyTarget(s, srcs);
    const m = /^window:(\d+):/.exec(s.id);
    let target, hz = Math.max(0, ...screen.getAllDisplays().map((x) => Math.ceil(x.displayFrequency || 0)));
    if (m) target = { kind: 'window', hwnd: m[1] };
    else {
      const d = displayFor(s, srcs);
      const r = screen.dipToScreenRect(null, d.bounds);
      if (d.displayFrequency) hz = Math.ceil(d.displayFrequency);
      // 入力に使う矩形と同じモニターを、ハンドルで直接指定してキャプチャする (番号のずれ防止)
      const mons = input.listMonitors();
      const cx = r.x + r.width / 2, cy = r.y + r.height / 2;
      const mon = mons.find((q) => cx >= q.x && cx < q.x + q.w && cy >= q.y && cy < q.y + q.h);
      target = { kind: 'screen', monitor: Math.max(0, mons.indexOf(mon)), hmon: mons.length > 1 && mon ? mon.hmon : null, srcW: r.width, srcH: r.height };
      try { fs.writeFileSync(path.join(app.getPath('userData'), 'monitor-debug.json'), JSON.stringify({ display: d.bounds, rect: r, mons, chosen: mon || null }, null, 1)); } catch (_) { /* ignore */ }
    }
    // 画面のリフレッシュレートより上は出せない (出力が不安定になる) ので、そこで頭打ちにする
    const want = o.fps || 60, fps = hz >= 24 ? Math.min(want, hz) : want;
    const res = await nvenc.start({ ...o, ...target, fps, cursor: getSettings().cursor });
    return { ...res, fps, hz, clamped: fps < want };
  });
  ipcMain.handle('nvenc-stop', () => { nvenc.stop(); });

  // 共有したアプリだけの音声: appaudio.exe (WASAPI プロセス単位ループバック) の PCM をホスト画面へ中継する
  let aa = null;
  const aaStop = () => { const p = aa; aa = null; if (p) { try { p.kill(); } catch (_) { /* ignore */ } } };
  ipcMain.handle('appaudio-start', async () => {
    aaStop();
    const exe = path.join(binDir, 'appaudio.exe');
    const s = pickSource(await screenSources(false));
    const m = s && /^window:(\d+):/.exec(s.id);
    if (!m || !fs.existsSync(exe)) return { ok: false, reason: m ? 'appaudio.exe がありません' : '画面全体の共有です' };
    const pid = input.pidOfWindow(m[1]);
    if (!pid) return { ok: false, reason: 'アプリのプロセスを特定できません' };
    return new Promise((resolve) => {
      let done = false, err = '';
      const fin = (r) => { if (!done) { done = true; resolve(r); } };
      const p = spawn(exe, [String(pid)], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      aa = p;
      p.stdout.on('data', (b) => { if (aa === p && win && !win.isDestroyed()) win.webContents.send('aa:pcm', b); });
      p.stderr.on('data', (d) => { err += d; if (/capturing/.test(err)) fin({ ok: true, pid }); });
      p.on('exit', (code) => { if (aa === p) aa = null; fin({ ok: false, reason: err.trim() || ('終了コード ' + code) }); });
      p.on('error', (e) => fin({ ok: false, reason: e.message }));
      setTimeout(() => fin({ ok: false, reason: 'タイムアウト' }), 4000);
    });
  });
  ipcMain.handle('appaudio-stop', () => { aaStop(); });

  createWindow();

  // 緊急停止: 全員の操作権を取り戻す
  registerShortcuts();
});

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => { globalShortcut.unregisterAll(); input.shutdown(); tunnel.stop(); nvenc.stop(); if (srv) srv.close(); });
