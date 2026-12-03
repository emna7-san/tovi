// bin/ に必要な実行ファイルをダウンロードする。 使い方: node scripts/fetch-bin.js
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const bin = path.join(__dirname, '..', 'bin');
const FILES = [
  { out: 'cloudflared.exe', url: 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe' },
  { out: 'ViGEmBus_setup.exe', url: 'https://github.com/nefarius/ViGEmBus/releases/download/v1.22.0/ViGEmBus_1.22.0_x64_x86_arm64.exe' },
];
const FFMPEG_ZIP = 'https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-n8.1-latest-win64-gpl-8.1.zip';

async function get(url, dest) {
  console.log('download', url);
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(url + ' -> ' + res.status);
  fs.writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
}

(async () => {
  fs.mkdirSync(path.join(bin, 'ffmpeg'), { recursive: true });
  for (const f of FILES) {
    const dest = path.join(bin, f.out);
    if (fs.existsSync(dest)) { console.log('skip', f.out); continue; }
    await get(f.url, dest);
  }
  const ff = path.join(bin, 'ffmpeg', 'ffmpeg.exe');
  if (fs.existsSync(ff)) { console.log('skip ffmpeg.exe'); return; }
  const zip = path.join(bin, 'ffmpeg.zip'), tmp = path.join(bin, 'ffmpeg-tmp');
  await get(FFMPEG_ZIP, zip);
  execFileSync('powershell', ['-NoProfile', '-Command', `Expand-Archive -Force '${zip}' '${tmp}'`], { stdio: 'inherit' });
  const found = fs.readdirSync(tmp).map((d) => path.join(tmp, d, 'bin', 'ffmpeg.exe')).find((p) => fs.existsSync(p));
  if (!found) throw new Error('ffmpeg.exe が zip の中に見つかりません');
  fs.copyFileSync(found, ff);
  fs.rmSync(zip, { force: true }); fs.rmSync(tmp, { recursive: true, force: true });
  console.log('done');
})().catch((e) => { console.error(e.message); process.exit(1); });
