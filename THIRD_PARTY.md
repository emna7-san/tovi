# 同梱しているもの

Tovi 本体のコードは MIT です。インストーラーには、次のものが一緒に入っています。

| 名前 | ライセンス | 入手先 |
| --- | --- | --- |
| FFmpeg (GPL ビルド, n8.1 系) | GPL v3 | https://ffmpeg.org / https://github.com/BtbN/FFmpeg-Builds |
| cloudflared | Apache-2.0 | https://github.com/cloudflare/cloudflared |
| ViGEmClient | MIT | https://github.com/nefarius/ViGEmClient |
| ViGEmBus (ドライバーのインストーラー) | BSD-3-Clause | https://github.com/nefarius/ViGEmBus |
| koffi | MIT | https://github.com/Koromix/koffi |
| ws | MIT | https://github.com/websockets/ws |
| electron-updater | MIT | https://github.com/electron-userland/electron-builder |
| Electron | MIT | https://www.electronjs.org |

FFmpeg は別のプログラムとして呼び出しているだけで、Tovi 本体のコードとは混ざっていません。
FFmpeg のソースコードは上の入手先から取得できます。

`native/appaudio.cpp` は Windows の公開 API だけを使った、このリポジトリ独自のコードです。
