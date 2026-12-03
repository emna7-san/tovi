# Tovi

自分のPCの画面を共有して、相手にキーボード・マウス・ゲームパッドを使わせるためのWindowsアプリです。相手側はブラウザでリンクを開くだけで、何もインストールしません。

Discord の「Pass the Controller」が出るまでの間に作りました。出たあとも、画質やfpsの上限、ゲームパッドの割り当てなどで使い分けられるようにしたいと思っています。

English: a Windows app that lets you share your screen and hand keyboard, mouse and gamepad control to someone else. They only need a browser. Low latency (NVENC → WebCodecs), no account.

## 使い方

1. [Releases](../../releases) からインストーラーをダウンロードして実行します。
2. 画面全体かアプリを選んで「共有を始める」を押します。
3. 出てきた招待リンクを相手に送ります。
4. 相手が名前を入れて参加したら、「操作権を渡す」を押します。

止めたいときは `Ctrl+Shift+F12` で、全員の操作を止められます。ショートカットは設定で変えられます。

## できること

- 画面全体、または1つのアプリを共有。共有中に切り替えることもできます
- アプリを共有したときは、そのアプリの音だけを送れます (Discord の通話の声が混ざりません)
- キーボード、マウス、ゲームパッド (仮想Xbox 360) の操作
- ゲームの振動を、参加者のコントローラーに返す
- 1人ずつ交代 / 全員同時
- 参加を承認制にする、人数の上限、操作権の自動付与
- 別のネットワークの相手も参加できる (Cloudflare のトンネルを使います)
- 日本語・English・简体中文・한국어・Español

## 動作環境

- Windows 10 / 11 (64bit)
- GPU で映像を送るには NVIDIA のGPUが必要です。ない場合は CPU で処理します (画質と遅延は落ちます)
- 参加する側: 最新の Chrome / Edge / Safari

## 気をつけてほしいこと

- **リンクを知っている人は、あなたのPCの画面を見られます。操作権を渡した人は、あなたのPCを操作できます。** 信頼できる人にだけ送ってください。迷ったら「参加を承認制にする」を使ってください。
- 管理者権限で動いているゲームには、操作が届かないことがあります。その場合は Tovi も管理者として起動してください。
- ゲームによっては、画面の取り込みが黒くなることがあります。そのときは「画面全体」を共有してください。
- 他の人にゲームを操作させる使い方が、ゲームの規約やアンチチートに触れることがあります。自己責任でお願いします。
- 実機で確認できているのは、キーボードとマウスの入力、映像と音声、共有先の切り替えです。ゲームパッドと振動は、ドライバー (ViGEmBus) を入れた環境での動作報告を待っています。
- Windows の警告 (SmartScreen) が出ます。コード署名をしていないためです。

## ソースからビルドする

Node.js が必要です。

```powershell
npm install
npm run fetch-bin   # ffmpeg / cloudflared / ViGEmBus を bin/ に取得します
npm start           # 開発版を起動
npm run dist        # インストーラーを dist/ に作成
```

`bin/appaudio.exe` は `native/appaudio.cpp` から作っています (Visual Studio の C++ ツールが必要です。`native/build.ps1` を参照)。ビルド済みのものもリポジトリに入れてあります。

## しくみ

- ホスト: Electron。ローカルにHTTPとWebSocketのサーバーを立てて、参加者のブラウザとWebRTCでつなぎます
- 映像: ffmpeg の h264_nvenc で作って、DataChannel で送り、参加者のブラウザが WebCodecs で表示します
- 入力: DataChannel で届いた操作を、SendInput (キーボード・マウス) と ViGEm (ゲームパッド) でPCに入れます
- アプリ単位の音声: WASAPI のプロセス単位ループバック (`native/appaudio.cpp`)

## ライセンス

Tovi 本体は MIT です。同梱しているものは [THIRD_PARTY.md](THIRD_PARTY.md) にまとめています。ffmpeg は GPL のビルドです。
