<p align="center">
  <img src="assets/icon-256.png" width="96" alt="LuLune AutoClicker logo" />
</p>

<h1 align="center">LuLune AutoClicker</h1>

<p align="center">
  An <b>experimental</b>, open-source autoclicker for <b>Windows · macOS · Linux</b>.<br/>
  A small bar, one hotkey, real clicks, nothing else in the way.
</p>

<p align="center">
  <a href="https://github.com/LuLuneGMD/LuLune-Auto-Clicker/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/LuLuneGMD/LuLune-Auto-Clicker?label=release&color=8b7cf6"></a>
  <img alt="Status: experimental" src="https://img.shields.io/badge/status-experimental-f5b942">
  <img alt="Platforms" src="https://img.shields.io/badge/platforms-Windows%20%7C%20macOS%20%7C%20Linux-16141f">
  <img alt="License MIT" src="https://img.shields.io/badge/license-MIT-16141f">
</p>

---

> [!WARNING]
> **Experimental project.** LuLune is a side project that changes fast. Things can break between versions, settings can move, and some systems (Wayland, macOS without Accessibility) are only partly supported. Use it at your own risk, and check a game's rules before using an autoclicker in it.

## What it is

LuLune sends real mouse clicks (or key presses) at the speed you choose, started and stopped with a global hotkey, by default **F6**.

By default it opens as a **compact bar**: speed, hotkey, button and a few options on two lines. The **═** button in the title bar switches to the full interface (zones, click points, macros, CPS test, settings).

## Download

| System | File | First launch |
|---|---|---|
| **Windows 10 / 11** | [**LuLuneAutoClicker-Setup.exe**](https://github.com/LuLuneGMD/LuLune-Auto-Clicker/releases/latest/download/LuLuneAutoClicker-Setup.exe) | SmartScreen → *More info* → *Run anyway* (the app isn't signed) |
| **macOS, Apple Silicon** | [LuLuneAutoClicker-macOS-arm64.dmg](https://github.com/LuLuneGMD/LuLune-Auto-Clicker/releases/latest/download/LuLuneAutoClicker-macOS-arm64.dmg) | Right-click → *Open*, then allow **Accessibility** |
| **macOS, Intel** | [LuLuneAutoClicker-macOS-x64.dmg](https://github.com/LuLuneGMD/LuLune-Auto-Clicker/releases/latest/download/LuLuneAutoClicker-macOS-x64.dmg) | Same as above |
| **Linux** | [LuLuneAutoClicker-Linux.AppImage](https://github.com/LuLuneGMD/LuLune-Auto-Clicker/releases/latest/download/LuLuneAutoClicker-Linux.AppImage) | `chmod +x`, then run it. Needs an **X11** session (and `libfuse2`) |

Portable ZIPs and every older version are on the [Releases](https://github.com/LuLuneGMD/LuLune-Auto-Clicker/releases) page.

**Updates:** the Windows installer and the Linux AppImage update themselves. When a new release comes out, LuLune downloads it in the background and shows *Restart and update*. On macOS, a banner links to the new download.

## How it works

| Piece | Role |
|---|---|
| **Click engine** | [`libnut`](https://github.com/nut-tree/libnut) sends OS-level input (SendInput on Windows, CGEvent on macOS, XTest on Linux) |
| **Hotkeys** | [`uiohook-napi`](https://github.com/SnosMe/uiohook-napi), a low-level keyboard hook, so F6 still works when another app has registered it. Falls back to Electron's `globalShortcut` |
| **Timing** | Each click is scheduled from the planned time, not from "now", with a fine wait at the end, so 60 CPS really gives about 60 clicks per second |
| **Safety** | Moving the mouse into a screen corner stops it. It never clicks on LuLune's own window. Panic key **F12**, pause key **F7** |
| **App** | [Electron](https://www.electronjs.org/). Settings are stored locally as JSON, and there's no account, telemetry or network access except the GitHub update check |

## Features

- **Speed:** clicks per second, minute, hour or day; a fixed interval; up to 1000 CPS.
- **Input:** left, middle or right button, double click, or a keyboard key.
- **Hold %** (how long each click stays pressed) and random speed variation.
- **Toggle or Hold:** press the hotkey to switch on and off, or click only while the key is held.
- **Limits:** stop after N clicks or a set time, plus a session timer.
- **Stop zones:** screen corners, or rectangles you draw on screen.
- **Click points:** a list of positions clicked in a loop.
- **Macros:** record clicks and keys, give them a hotkey, share them as base64.
- **Process list:** only click in (or never in) specific apps.
- **CPS test**, a live CPS badge, a tray icon, themes, French and English.

## Platform notes

- **Windows:** works out of the box. If F6 does nothing, another program probably intercepts the key before it reaches LuLune; choose a different hotkey.
- **macOS:** unsigned build. Open it with right-click → *Open*, then turn LuLune on in *System Settings → Privacy & Security → Accessibility*. Without that permission, clicks are blocked by the system.
- **Linux:** needs X11 (or apps running through XWayland). Under a pure Wayland session, global clicks and hotkeys are blocked by design; LuLune shows a warning.

## Build it yourself

```bash
git clone https://github.com/LuLuneGMD/LuLune-Auto-Clicker.git
cd LuLune-Auto-Clicker
npm install
npm start            # run from source
npm run dist:win     # Windows installer + zip
npm run dist:mac     # macOS dmg + zip   (on a Mac)
npm run dist:linux   # Linux AppImage + zip (on Linux)
```

The native modules (`libnut`, `uiohook-napi`) have to be built on the target system, so don't cross-compile. Releases are built by [GitHub Actions](.github/workflows/build-release.yml) on Windows, macOS and Linux runners whenever a `v*` tag is pushed.

Useful files: `main.js` (engine, hotkeys, updates), `extras.js` (hook, zones, overlay), `renderer/` (interface). User data lives in `%APPDATA%\lulune-autoclicker` (Windows), `~/Library/Application Support/lulune-autoclicker` (macOS) or `~/.config/lulune-autoclicker` (Linux). If clicks don't happen, `engine.log` in that folder records what the engine did.

## Links

<p>
  <a href="https://www.youtube.com/@lulunegmd"><img src="assets/youtube-logo.png" width="18" alt="" /> YouTube</a> ·
  <a href="https://www.twitch.tv/lulunegmd"><img src="assets/twitch-logo.png" width="18" alt="" /> Twitch</a> ·
  <a href="https://github.com/LuLuneGMD">GitHub</a> ·
  Discord: <b>lulunegmd</b>
</p>

## License

[MIT](LICENSE). Do whatever you want with it, without any warranty.
