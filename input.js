'use strict';
// Windows 入力注入: キーボード/マウスは SendInput、ゲームパッドは ViGEm (仮想Xbox360) 経由。
const path = require('path');
const fs = require('fs');

let koffi = null;
try { koffi = require('koffi'); } catch (_) { /* optional */ }

// ---- スキャンコード (Set1)。games は VK でなく scancode を見ることが多い ----
const SC = {};
const add = (codes, start) => codes.split(' ').forEach((c, i) => { SC[c] = { sc: start + i, ext: false }; });
add('Escape Digit1 Digit2 Digit3 Digit4 Digit5 Digit6 Digit7 Digit8 Digit9 Digit0 Minus Equal Backspace Tab', 0x01);
add('KeyQ KeyW KeyE KeyR KeyT KeyY KeyU KeyI KeyO KeyP BracketLeft BracketRight Enter ControlLeft', 0x10);
add('KeyA KeyS KeyD KeyF KeyG KeyH KeyJ KeyK KeyL Semicolon Quote Backquote ShiftLeft Backslash', 0x1e);
add('KeyZ KeyX KeyC KeyV KeyB KeyN KeyM Comma Period Slash ShiftRight NumpadMultiply AltLeft Space CapsLock', 0x2c);
add('F1 F2 F3 F4 F5 F6 F7 F8 F9 F10 NumLock ScrollLock', 0x3b);
add('Numpad7 Numpad8 Numpad9 NumpadSubtract Numpad4 Numpad5 Numpad6 NumpadAdd Numpad1 Numpad2 Numpad3 Numpad0 NumpadDecimal', 0x47);
Object.assign(SC, {
  IntlBackslash: { sc: 0x56 }, F11: { sc: 0x57 }, F12: { sc: 0x58 },
  KanaMode: { sc: 0x70 }, IntlRo: { sc: 0x73 }, IntlYen: { sc: 0x7d }, Convert: { sc: 0x79 }, NonConvert: { sc: 0x7b },
  NumpadEnter: { sc: 0x1c, ext: true }, ControlRight: { sc: 0x1d, ext: true }, NumpadDivide: { sc: 0x35, ext: true },
  PrintScreen: { sc: 0x37, ext: true }, AltRight: { sc: 0x38, ext: true }, Home: { sc: 0x47, ext: true },
  ArrowUp: { sc: 0x48, ext: true }, PageUp: { sc: 0x49, ext: true }, ArrowLeft: { sc: 0x4b, ext: true },
  ArrowRight: { sc: 0x4d, ext: true }, End: { sc: 0x4f, ext: true }, ArrowDown: { sc: 0x50, ext: true },
  PageDown: { sc: 0x51, ext: true }, Insert: { sc: 0x52, ext: true }, Delete: { sc: 0x53, ext: true },
});
// ホストPCを不意に乗っ取られないよう、Winキー等は通さない
const BLOCKED = new Set(['MetaLeft', 'MetaRight', 'ContextMenu']);

const IS_WIN = process.platform === 'win32';
let SendInput = null, GetSystemMetrics = null, INPUT_SIZE = 40;
let listMonitors = () => [];
let pidOfWindow = () => 0, selfElevatedFn = () => null, elevatedPidFn = () => null, foregroundPidFn = () => 0;
let DwmGetWindowAttribute = null, IsWindow = null, IsIconic = null, ShowWindow = null, SetForegroundWindow = null, RECT = null;

if (IS_WIN && koffi) {
  try {
    const user32 = koffi.load('user32.dll');
    const MOUSEINPUT = koffi.struct('MOUSEINPUT', { dx: 'int32', dy: 'int32', mouseData: 'uint32', dwFlags: 'uint32', time: 'uint32', dwExtraInfo: 'uintptr_t' });
    const KEYBDINPUT = koffi.struct('KEYBDINPUT', { wVk: 'uint16', wScan: 'uint16', dwFlags: 'uint32', time: 'uint32', dwExtraInfo: 'uintptr_t' });
    const INPUT = koffi.struct('INPUT', { type: 'uint32', u: koffi.union('INPUT_U', { mi: MOUSEINPUT, ki: KEYBDINPUT }) });
    INPUT_SIZE = koffi.sizeof(INPUT);
    SendInput = user32.func('uint32 SendInput(uint32 cInputs, INPUT *pInputs, int cbSize)');
    GetSystemMetrics = user32.func('int GetSystemMetrics(int nIndex)');
    IsWindow = user32.func('bool IsWindow(uintptr_t hwnd)');
    const GetWindowThreadProcessId = user32.func('uint32 GetWindowThreadProcessId(uintptr_t hwnd, _Out_ uint32 *pid)');
    pidOfWindow = (hwnd) => { const o = [0]; GetWindowThreadProcessId(Number(hwnd), o); return o[0] >>> 0; };
    // 管理者権限のアプリには、管理者でないアプリからの入力が届かない (UIPI)。その判定用
    const kernel = koffi.load('kernel32.dll'), advapi = koffi.load('advapi32.dll');
    const OpenProcess = kernel.func('uintptr_t OpenProcess(uint32 access, bool inherit, uint32 pid)');
    const CloseHandle = kernel.func('bool CloseHandle(uintptr_t h)');
    const GetCurrentProcess = kernel.func('uintptr_t GetCurrentProcess()');
    const OpenProcessToken = advapi.func('bool OpenProcessToken(uintptr_t proc, uint32 access, _Out_ uintptr_t *tok)');
    const GetTokenInformation = advapi.func('bool GetTokenInformation(uintptr_t tok, int cls, _Out_ uint32 *info, uint32 len, _Out_ uint32 *ret)');
    const GetForegroundWindow = user32.func('uintptr_t GetForegroundWindow()');
    const tokenElevated = (proc) => {
      const t = [0]; if (!OpenProcessToken(proc, 0x8, t)) return null;
      const e = [0], r = [0]; const ok = GetTokenInformation(t[0], 20, e, 4, r); CloseHandle(t[0]);
      return ok ? e[0] !== 0 : null;
    };
    selfElevatedFn = () => tokenElevated(GetCurrentProcess());
    elevatedPidFn = (pid) => { const h = OpenProcess(0x1000, false, pid); if (!h) return true; /* 開けない = 権限が上か保護されたアプリ */ const v = tokenElevated(h); CloseHandle(h); return v === null ? true : v; };
    foregroundPidFn = () => { const hw = Number(GetForegroundWindow()); return hw ? pidOfWindow(hw) : 0; };
    IsIconic = user32.func('bool IsIconic(uintptr_t hwnd)');
    ShowWindow = user32.func('bool ShowWindow(uintptr_t hwnd, int cmd)');
    SetForegroundWindow = user32.func('bool SetForegroundWindow(uintptr_t hwnd)');
    RECT = koffi.struct('RECT', { left: 'int32', top: 'int32', right: 'int32', bottom: 'int32' });
    const MonProc = koffi.proto('bool MonitorEnumProc(uintptr_t hMon, uintptr_t hdc, RECT *rc, intptr_t lp)');
    const EnumDisplayMonitors = user32.func('bool EnumDisplayMonitors(uintptr_t hdc, void *clip, MonitorEnumProc *cb, intptr_t lp)');
    listMonitors = () => { // 列挙順 (= DXGI の出力順に近い) で物理ピクセルの矩形を返す
      const out = [];
      const fn = koffi.register((_h, _dc, rc) => { const r = koffi.decode(rc, RECT); out.push({ x: r.left, y: r.top, w: r.right - r.left, h: r.bottom - r.top, hmon: String(_h) }); return true; }, koffi.pointer(MonProc));
      try { EnumDisplayMonitors(0, null, fn, 0); } finally { koffi.unregister(fn); }
      return out;
    };
    DwmGetWindowAttribute = koffi.load('dwmapi.dll').func('int32 DwmGetWindowAttribute(uintptr_t hwnd, uint32 attr, _Out_ RECT *out, uint32 size)');
  } catch (e) { console.error('[input] SendInput init failed:', e.message); }
}

const send = (inp) => { if (SendInput) SendInput(1, [inp], INPUT_SIZE); };

const KEYEVENTF_EXT = 0x1, KEYEVENTF_UP = 0x2, KEYEVENTF_SCAN = 0x8;
function keyRaw(code, down) {
  const k = SC[code];
  if (!k) return false;
  send({ type: 1, u: { ki: { wVk: 0, wScan: k.sc, dwFlags: KEYEVENTF_SCAN | (k.ext ? KEYEVENTF_EXT : 0) | (down ? 0 : KEYEVENTF_UP), time: 0, dwExtraInfo: 0 } } });
  return true;
}
function mouseRaw(flags, dx = 0, dy = 0, data = 0) {
  send({ type: 0, u: { mi: { dx, dy, mouseData: data >>> 0, dwFlags: flags, time: 0, dwExtraInfo: 0 } } });
}
const MOVE = 0x1, ABS = 0x8000, VDESK = 0x4000;
const BTN = { 0: [0x2, 0x4, 0], 2: [0x8, 0x10, 0], 1: [0x20, 0x40, 0], 3: [0x80, 0x100, 1], 4: [0x80, 0x100, 2] };

// ---- キャプチャ対象ディスプレイ (物理ピクセル) ----
let rect = null; // {x,y,w,h}
let hwnd = null; // ウィンドウ共有時の対象 (BigInt)
function setDisplayRect(r) { rect = r; hwnd = null; }
function setWindowTarget(h) { hwnd = BigInt(h); rect = null; }
function windowRect() { // DWM の可視フレーム範囲 (影を除く) = キャプチャされる映像の範囲
  if (!hwnd || !DwmGetWindowAttribute) return null;
  const r = {};
  if (DwmGetWindowAttribute(hwnd, 9, r, 16) !== 0) return null;
  const w = r.right - r.left, h = r.bottom - r.top;
  return w > 0 && h > 0 ? { x: r.left, y: r.top, w, h } : null;
}
function targetAlive() { return !hwnd || (IsWindow ? IsWindow(hwnd) : true); }
// 共有対象のウィンドウを前面に出す (操作が確実にそのアプリへ届くように)
function focusTarget() {
  if (!hwnd || !SetForegroundWindow || !IsWindow(hwnd)) return;
  if (IsIconic(hwnd)) ShowWindow(hwnd, 9);
  keyRaw('AltLeft', true); keyRaw('AltLeft', false); // 前面化の制限を回避するためのキー入力
  SetForegroundWindow(hwnd);
}
function mouseAbs(nx, ny) {
  const r = hwnd ? windowRect() : rect;
  if (!r || !GetSystemMetrics) return;
  const vx = GetSystemMetrics(76), vy = GetSystemMetrics(77), vw = GetSystemMetrics(78), vh = GetSystemMetrics(79);
  const px = r.x + nx * (r.w - 1), py = r.y + ny * (r.h - 1);
  const ax = Math.round(((px - vx) * 65535) / Math.max(1, vw - 1));
  const ay = Math.round(((py - vy) * 65535) / Math.max(1, vh - 1));
  mouseRaw(MOVE | ABS | VDESK, ax, ay);
}

// ---- ViGEm (仮想ゲームパッド) ----
const vigem = { status: 'unavailable', lib: null, client: null, fn: {} };
function dllCandidates() {
  const list = [path.join(__dirname, 'bin', 'ViGEmClient.dll')];
  if (process.resourcesPath) list.push(path.join(process.resourcesPath, 'bin', 'ViGEmClient.dll'), path.join(process.resourcesPath, 'ViGEmClient.dll'));
  return list;
}
function initVigem() {
  if (!IS_WIN || !koffi) { vigem.status = 'unavailable'; return vigem.status; }
  const dll = dllCandidates().find((p) => fs.existsSync(p));
  if (!dll) { vigem.status = 'no-dll'; return vigem.status; }
  try {
    const lib = koffi.load(dll);
    const REPORT = koffi.struct('XUSB_REPORT', { wButtons: 'uint16', bLeftTrigger: 'uint8', bRightTrigger: 'uint8', sThumbLX: 'int16', sThumbLY: 'int16', sThumbRX: 'int16', sThumbRY: 'int16' });
    vigem.fn = {
      alloc: lib.func('void *vigem_alloc()'),
      connect: lib.func('uint32 vigem_connect(void *client)'),
      targetAlloc: lib.func('void *vigem_target_x360_alloc()'),
      targetAdd: lib.func('uint32 vigem_target_add(void *client, void *target)'),
      targetRemove: lib.func('uint32 vigem_target_remove(void *client, void *target)'),
      targetFree: lib.func('void vigem_target_free(void *target)'),
      update: lib.func('uint32 vigem_target_x360_update(void *client, void *target, XUSB_REPORT report)'),
    };
    try { // 振動 (ゲーム→仮想パッド) の通知を受け取る
      const NOTIF = koffi.proto('void PtcX360Notif(void *client, void *target, uint8 large, uint8 small, uint8 led, void *user)');
      vigem.NOTIF = NOTIF; vigem.koffi = koffi;
      vigem.fn.regNotif = lib.func('uint32 vigem_target_x360_register_notification(void *client, void *target, PtcX360Notif *cb, void *user)');
      vigem.fn.unregNotif = lib.func('void vigem_target_x360_unregister_notification(void *target)');
    } catch (e) { console.error('[vigem] rumble unavailable:', e.message); }
    vigem.client = vigem.fn.alloc();
    const err = vigem.fn.connect(vigem.client);
    vigem.status = err === 0x20000000 ? 'ready' : 'no-driver';
  } catch (e) {
    console.error('[vigem] init failed:', e.message);
    vigem.status = 'error';
  }
  return vigem.status;
}

let rumbleHandler = null;
const MAX_PADS = 4;
const pads = new Array(MAX_PADS).fill(null); // {target, owner}
function padFor(owner) {
  let i = pads.findIndex((p) => p && p.owner === owner);
  if (i >= 0) return pads[i];
  if (vigem.status !== 'ready') return null;
  i = pads.findIndex((p) => !p);
  if (i < 0) return null;
  const target = vigem.fn.targetAlloc();
  if (vigem.fn.targetAdd(vigem.client, target) !== 0x20000000) { vigem.fn.targetFree(target); return null; }
  const pad = (pads[i] = { target, owner, cb: null });
  if (vigem.fn.regNotif) {
    try {
      pad.cb = koffi.register((c, t, large, small) => { try { if (rumbleHandler) rumbleHandler(owner, large, small); } catch (_) { /* ignore */ } }, koffi.pointer(vigem.NOTIF));
      vigem.fn.regNotif(vigem.client, target, pad.cb, null);
    } catch (e) { console.error('[vigem] rumble register failed:', e.message); pad.cb = null; }
  }
  return pad;
}
function removePad(owner) {
  const i = pads.findIndex((p) => p && p.owner === owner);
  if (i < 0) return;
  try { if (pads[i].cb) { vigem.fn.unregNotif(pads[i].target); koffi.unregister(pads[i].cb); } } catch (_) { /* ignore */ }
  try { vigem.fn.targetRemove(vigem.client, pads[i].target); vigem.fn.targetFree(pads[i].target); } catch (_) { /* ignore */ }
  pads[i] = null;
}

// ---- ピアごとの押下状態 (切断時に確実に離すため) ----
const held = new Map(); // id -> {keys:Set, btns:Set}
const stateOf = (id) => { let s = held.get(id); if (!s) held.set(id, (s = { keys: new Set(), btns: new Set() })); return s; };

function handleBin(id, u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const type = dv.getUint8(0);
  if (type === 1 && u8.byteLength >= 13) { // pad: type,buttons u16,lt,rt,lx,ly,rx,ry
    const p = padFor(id);
    if (!p) return;
    vigem.fn.update(vigem.client, p.target, {
      wButtons: dv.getUint16(1, true), bLeftTrigger: dv.getUint8(3), bRightTrigger: dv.getUint8(4),
      sThumbLX: dv.getInt16(5, true), sThumbLY: dv.getInt16(7, true), sThumbRX: dv.getInt16(9, true), sThumbRY: dv.getInt16(11, true),
    });
  } else if (type === 2 && u8.byteLength >= 5) { // relative move
    const dx = dv.getInt16(1, true), dy = dv.getInt16(3, true);
    if (dx || dy) mouseRaw(MOVE, dx, dy);
  } else if (type === 3 && u8.byteLength >= 5) { // absolute move (0..65535)
    mouseAbs(dv.getUint16(1, true) / 65535, dv.getUint16(3, true) / 65535);
  }
}

function handleEvt(id, m) {
  const s = stateOf(id);
  switch (m.t) {
    case 'k': {
      const c = String(m.c);
      if (BLOCKED.has(c)) return;
      if (c === 'F4' && (s.keys.has('AltLeft') || s.keys.has('AltRight'))) return; // Alt+F4 は通さない
      if (keyRaw(c, !!m.d)) { if (m.d) s.keys.add(c); else s.keys.delete(c); }
      break;
    }
    case 'mb': {
      const b = BTN[m.b];
      if (!b) return;
      if (m.d) { s.btns.add(m.b); mouseRaw(b[0], 0, 0, b[2]); } else { s.btns.delete(m.b); mouseRaw(b[1], 0, 0, b[2]); }
      break;
    }
    case 'w': {
      const dy = Math.max(-10, Math.min(10, m.dy | 0)), dx = Math.max(-10, Math.min(10, m.dx | 0));
      if (dy) mouseRaw(0x800, 0, 0, -dy * 120);
      if (dx) mouseRaw(0x1000, 0, 0, dx * 120);
      break;
    }
    case 'ra': releaseInputs(id); break;
    default: break;
  }
}

function releaseInputs(id) {
  const s = held.get(id);
  if (!s) return;
  for (const c of s.keys) keyRaw(c, false);
  for (const b of s.btns) mouseRaw(BTN[b][1], 0, 0, BTN[b][2]);
  s.keys.clear(); s.btns.clear();
}
function releaseAll(id) { releaseInputs(id); removePad(id); }
function shutdown() {
  for (const id of held.keys()) releaseAll(id);
  for (let i = 0; i < MAX_PADS; i++) if (pads[i]) removePad(pads[i].owner);
}

module.exports = {
  selfElevated: () => selfElevatedFn(), isElevatedPid: (p) => elevatedPidFn(p), foregroundPid: () => foregroundPidFn(),
  pidOfWindow: (h) => pidOfWindow(h),
  listMonitors: () => listMonitors(),
  monitorIndexFor: (r) => Math.max(0, listMonitors().findIndex((m) => m.x === r.x && m.y === r.y && m.w === r.w && m.h === r.h)),
  initVigem, setDisplayRect, setWindowTarget, focusTarget, targetAlive, handleBin, handleEvt, releaseAll, shutdown,
  vigemStatus: () => vigem.status,
  onRumble: (fn) => { rumbleHandler = fn; },
  injectionAvailable: () => !!SendInput,
};
