'use strict';
// 静的配信 (友達用ページ) + シグナリング (WebSocket)。映像・入力は WebRTC で直接やり取りする。
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
let MAX_VIEWERS = 4;

function createServer({ clientDir, getToken, hostKey }) {
  const viewers = new Map(); // id -> ws
  let host = null;
  let nextId = 1;

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    let rel = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
    const file = path.normalize(path.join(clientDir, rel));
    if (!file.startsWith(clientDir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  });

  const wss = new WebSocketServer({ noServer: true, perMessageDeflate: false });
  const sendJson = (ws, o) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };
  const loopback = (a) => a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname !== '/ws') return socket.destroy();
    const asHost = url.searchParams.get('host');
    if (asHost) {
      if (asHost !== hostKey || !loopback(req.socket.remoteAddress)) return socket.destroy();
    } else if (url.searchParams.get('t') !== getToken()) {
      return socket.destroy();
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, { asHost: !!asHost, name: (url.searchParams.get('name') || 'Guest').slice(0, 16), cid: (url.searchParams.get('cid') || '').slice(0, 40) }));
  });

  wss.on('connection', (ws, meta) => {
    ws.on('error', () => {});
    ws.alive = true; ws.on('pong', () => { ws.alive = true; });
    if (meta.asHost) {
      if (host) { try { host.close(); } catch (_) { /* ignore */ } }
      host = ws;
      for (const [id, v] of viewers) { sendJson(v, { t: 'ready' }); sendJson(host, { t: 'join', id, name: v.name, cid: v.cid }); }
      ws.on('message', (raw) => {
        let m; try { m = JSON.parse(raw); } catch (_) { return; }
        const v = viewers.get(m.id);
        if (!v) return;
        if (m.t === 'sig') sendJson(v, { t: 'sig', data: m.data });
        else if (m.t === 'kick') { sendJson(v, { t: 'kicked' }); v.close(); }
        else if (m.t === 'hold') sendJson(v, { t: 'hold' });
        else if (m.t === 'reset') { try { v.close(4000); } catch (_) { /* ignore */ } } // つなぎ直し (参加者側は自動で再接続する)
      });
      ws.on('close', () => {
        if (host !== ws) return;
        host = null;
        for (const v of viewers.values()) sendJson(v, { t: 'wait' });
      });
      return;
    }
    // viewer: 同じ人 (cid) の古い接続が残っていたら先に切る
    if (meta.cid) for (const [oid, ov] of viewers) if (ov.cid === meta.cid) { viewers.delete(oid); sendJson(host, { t: 'leave', id: oid }); try { ov.terminate(); } catch (_) { /* ignore */ } }
    if (viewers.size >= MAX_VIEWERS) { sendJson(ws, { t: 'full' }); return ws.close(); }
    const id = String(nextId++);
    ws.name = meta.name; ws.cid = meta.cid;
    viewers.set(id, ws);
    sendJson(ws, { t: 'hello', id });
    if (host) { sendJson(ws, { t: 'ready' }); sendJson(host, { t: 'join', id, name: ws.name, cid: ws.cid }); } else sendJson(ws, { t: 'wait' });
    ws.on('message', (raw) => {
      let m; try { m = JSON.parse(raw); } catch (_) { return; }
      if (m.t === 'sig' && host) sendJson(host, { t: 'sig', id, data: m.data });
    });
    ws.on('close', () => { if (viewers.get(id) !== ws) return; viewers.delete(id); sendJson(host, { t: 'leave', id }); });
  });

  // 無通信で切られないよう定期的に ping (トンネル経由の無通信切断対策)。応答がない接続は切る
  const hb = setInterval(() => {
    for (const ws of wss.clients) {
      if (ws.alive === false) { try { ws.terminate(); } catch (_) { /* ignore */ } continue; }
      ws.alive = false; try { ws.ping(); } catch (_) { /* ignore */ }
    }
  }, 20000);

  return {
    listen(startPort) {
      return new Promise((resolve, reject) => {
        let port = startPort;
        const tryListen = () => {
          server.once('error', (e) => { if (e.code === 'EADDRINUSE' && port < startPort + 20) { port++; tryListen(); } else reject(e); });
          server.listen(port, '0.0.0.0', () => resolve(port));
        };
        tryListen();
      });
    },
    setMax(n) { MAX_VIEWERS = Math.max(1, Math.min(8, n | 0)); },
    kickAll() { for (const v of viewers.values()) { sendJson(v, { t: 'kicked' }); v.close(); } },
    close() { clearInterval(hb); try { wss.close(); server.close(); } catch (_) { /* ignore */ } },
  };
}

module.exports = { createServer };
