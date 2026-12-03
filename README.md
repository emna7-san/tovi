# Tovi

English | [日本語](README.ja.md)

A Windows app that shares your screen and lets someone else play with their own keyboard, mouse or gamepad. The other person only opens a link in a browser. They install nothing and need no account.

I started it because Discord is reportedly working on "Pass the Controller", and I did not want to wait. It should still be useful after that: no cap on quality or fps, one gamepad per player, and it works with any voice app.

[Demo video](docs/demo.mp4)

## Quick start

1. [Download the latest installer](https://github.com/emna7-san/tovi/releases/latest) (`Tovi.Setup.x.x.x.exe`) and run it. If Windows shows a warning, click "More info", then "Run anyway". The installer is not code-signed.
2. Pick your whole screen or one app and press "Start sharing".
3. Send the invite link to the other person.
4. When they have joined, press the button to give them control.

`Ctrl+Shift+F12` takes control away from everyone at once. You can change the shortcut in the settings.

## What it does

- Shares your whole screen or a single app, and you can switch while sharing
- Sends only the audio of the shared app (a Discord call will not leak into it)
- Keyboard, mouse and gamepad input (a virtual Xbox 360 pad)
- Passes the game's rumble back to the other person's controller
- One player at a time, or everyone together
- Optional approval before someone joins, a player limit, automatic control for the first person
- Works across different networks (through a Cloudflare tunnel)
- Japanese, English, Chinese, Korean and Spanish. The language is in the settings.

## Requirements

- Windows 10 or 11, 64-bit
- An NVIDIA GPU for hardware encoding. Without one it falls back to the CPU, with worse quality and more delay
- The other person needs a recent Chrome, Edge or Safari

## Things to know

- **Anyone with the link can see your screen, and anyone you give control to can use your PC.** Only send it to people you trust. Turn on "Require approval to join" if you are unsure.
- Games running as administrator may ignore input. Start Tovi as administrator too.
- Some games show a black picture when you share just the app. Share the whole screen instead.
- Letting someone else play can go against a game's terms or anti-cheat. Use it at your own risk.
- What I have tested on real hardware: keyboard and mouse input, video and audio, switching the shared source. The gamepad and rumble code is written but not yet tested with the ViGEmBus driver installed. Reports are welcome.
- Windows SmartScreen will warn you, because the installer is not signed.

## Build from source

You need Node.js.

```powershell
npm install
npm run fetch-bin   # downloads ffmpeg, cloudflared and ViGEmBus into bin/
npm start           # run the development build
npm run dist        # build the installer into dist/
```

`bin/appaudio.exe` is built from `native/appaudio.cpp` (needs the Visual Studio C++ tools, see `native/build.ps1`). A prebuilt copy is in the repository.

## How it works

- Host: Electron. It runs a local HTTP and WebSocket server and connects to the browser over WebRTC.
- Video: ffmpeg's h264_nvenc encodes it, it is sent over a DataChannel, and the browser decodes it with WebCodecs.
- Input: what arrives on the DataChannel is injected with SendInput (keyboard, mouse) and ViGEm (gamepad).
- Per-app audio: WASAPI process loopback (`native/appaudio.cpp`).

## License

Tovi itself is MIT. The bundled components are listed in [THIRD_PARTY.md](THIRD_PARTY.md). The ffmpeg build is GPL.
