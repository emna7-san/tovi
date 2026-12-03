'use strict';
// Cloudflare Quick Tunnel (アカウント不要) でシグナリング/ページだけをインターネットに公開する。
// 映像と入力は WebRTC で友達と直接つながる (トンネルは通らない)。
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const https = require('https');

const URL_DL = 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe';
let exe = null, proc = null;
let state = { status: 'idle', url: '', progress: 0, error: '' };
let listener = () => {};

function init(dir, onChange) { exe = path.join(dir, 'cloudflared.exe'); listener = onChange; }
function set(p) { state = { ...state, ...p }; listener(state); }
const installed = () => fs.existsSync(exe) && fs.statSync(exe).size > 10 * 1024 * 1024;

function download(url = URL_DL, hops = 0) {
  return new Promise((resolve, reject) => {
    if (hops > 6) return reject(new Error('redirect loop'));
    https.get(url, { headers: { 'User-Agent': 'tovi' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) { res.resume(); return resolve(download(res.headers.location, hops + 1)); }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode)); }
      const total = +res.headers['content-length'] || 0;
      const tmp = exe + '.part';
      fs.mkdirSync(path.dirname(exe), { recursive: true });
      const out = fs.createWriteStream(tmp);
      let got = 0;
      res.on('data', (c) => { got += c.length; if (total) set({ progress: got / total }); });
      res.pipe(out);
      out.on('finish', () => out.close(() => { try { fs.renameSync(tmp, exe); resolve(); } catch (e) { reject(e); } }));
      out.on('error', reject);
      res.on('error', reject);
    }).on('error', reject);
  });
}

let tries = 0, tail = '';
function reasonOf(t) {
  if (/no such host|dial tcp|lookup|i\/o timeout|network is unreachable/i.test(t)) return 'インターネットに接続できません (ファイアウォール/セキュリティソフトが cloudflared.exe を止めている可能性)';
  if (/429|Too Many Requests|rate limit/i.test(t)) return 'Cloudflare側が混み合っています。5〜10分ほど空けてから、もう一度オンにしてください';
  if (/Access is denied|not a valid Win32|virus|quarantin/i.test(t)) return 'cloudflared.exe をセキュリティソフトがブロックしています';
  return '接続できませんでした';
}
function logTail() { try { fs.writeFileSync(path.join(path.dirname(exe), '..', 'tunnel-log.txt'), tail); } catch (_) { /* ignore */ } }
async function start(port, retry = false) {
  if (proc) return;
  if (!retry) tries = 0;
  try {
    if (!installed()) { set({ status: 'downloading', progress: 0, error: '' }); await download(); }
    set({ status: 'starting', url: '', error: '' });
    tail = '';
    const me = spawn(exe, ['tunnel', '--url', `http://127.0.0.1:${port}`, '--no-autoupdate', '--protocol', 'http2'], { windowsHide: true });
    proc = me;
    me.on('error', (e) => { tail += String(e.message); });
    let found = false;
    const onData = (b) => {
      tail = (tail + b).slice(-4000);
      const m = !found && String(b).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
      if (m) { found = true; set({ status: 'on', url: m[0] }); }
    };
    me.stdout.on('data', onData); me.stderr.on('data', onData);
    me.on('exit', () => {
      if (proc !== me) return;
      proc = null;
      if (state.status === 'idle') return;
      if (state.status === 'on') { set({ status: 'idle', url: '', error: '' }); return; }
      logTail();
      const limited = /429|Too Many Requests/i.test(tail);
      if (++tries < (limited ? 5 : 3)) { set({ status: 'starting', error: limited ? '混み合っています。自動で再試行中…' : '' }); setTimeout(() => start(port, true), limited ? 20000 * tries : 2000); return; }
      set({ status: 'error', url: '', error: reasonOf(tail) });
    });
    setTimeout(() => { if (!found && proc === me) { tail += '\n(timeout)'; logTail(); stop(); set({ status: 'error', error: 'タイムアウトしました。ネットワークを確認してください' }); } }, 30000);
  } catch (e) {
    proc = null;
    try { fs.unlinkSync(exe + '.part'); } catch (_) { /* ignore */ }
    set({ status: 'error', error: 'ダウンロードに失敗しました' });
  }
}

function stop() {
  const p = proc; proc = null;
  set({ status: 'idle', url: '', progress: 0, error: '' });
  if (p) { try { p.kill(); } catch (_) { /* ignore */ } }
}

module.exports = { init, start, stop, installed, get: () => state };
