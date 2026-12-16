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

The first launch walks you through a short setup (language, theme, accent color, start key, compact bar or full window). The **compact bar** shows speed, hotkey, button and a few options on two lines; the **═** button switches to the full interface (zones, click points, macros, CPS test, settings).

Since v3 it runs on [Tauri](https://tauri.app/) and Rust instead of Electron, so the app process uses a few MB of RAM instead of 150–250 MB. The interface is drawn by the system web view (WebView2 on Windows, WebKit on macOS/Linux).

## Download

| System | File | First launch |
|---|---|---|
| **Windows 10 / 11** | [**LuLuneAutoClicker-Setup.exe**](https://github.com/LuLuneGMD/LuLune-Auto-Clicker/releases/latest/download/LuLuneAutoClicker-Setup.exe) | SmartScreen → *More info* → *Run anyway* (the app isn't signed) |
| **macOS, Apple Silicon** | [LuLuneAutoClicker-macOS-arm64.dmg](https://github.com/LuLuneGMD/LuLune-Auto-Clicker/releases/latest/download/LuLuneAutoClicker-macOS-arm64.dmg) | Right-click → *Open*, then allow **Accessibility** |
| **macOS, Intel** | [LuLuneAutoClicker-macOS-x64.dmg](https://github.com/LuLuneGMD/LuLune-Auto-Clicker/releases/latest/download/LuLuneAutoClicker-macOS-x64.dmg) | Same as above |
| **Linux** | [LuLuneAutoClicker-Linux.AppImage](https://github.com/LuLuneGMD/LuLune-Auto-Clicker/releases/latest/download/LuLuneAutoClicker-Linux.AppImage) | `chmod +x`, then run it. Needs an **X11** session (and `libfuse2`) |

Every older version is on the [Releases](https://github.com/LuLuneGMD/LuLune-Auto-Clicker/releases) page.

**Updates:** LuLune checks GitHub in the background and installs signed updates on Windows, macOS and Linux. Installs of 2.x update to 3.x by themselves and keep their settings, presets and macros.

## How it works

| Piece | Role |
|---|---|
| **Click engine** | Rust, with [`enigo`](https://github.com/enigo-rs/enigo) for OS-level input (SendInput on Windows, CGEvent on macOS, XTest on Linux) |
| **Hotkeys** | [`rdev`](https://github.com/Narsil/rdev), a low-level keyboard and mouse hook, so F6 still works when another app has registered it |
| **Timing** | Each click is scheduled from the planned time, not from "now", with a 1 ms system timer and a fine wait at the end, so 60 CPS really gives about 60 clicks per second |
| **Safety** | Moving the mouse into a screen corner stops it. It never clicks on LuLune's own window. Panic key **F12**, pause key **F7**, optional master switch key |
| **App** | [Tauri 2](https://tauri.app/). Settings are stored locally as JSON, and there's no account, telemetry or network access except the GitHub update check |

## Features

- **Speed:** clicks per second, minute, hour or day; a fixed interval; up to 1000 CPS.
- **Input:** left, middle or right button, double click, or a keyboard key.
- **Hold %** (how long each click stays pressed) and random speed variation.
- **Toggle or Hold:** press the hotkey to switch on and off, or click only while the key is held.
- **Limits:** stop after N clicks or a set time, plus a session timer.
- **Stop zones:** screen corners, or rectangles you draw on screen.
- **Click points:** a list of positions clicked in a loop.
- **Macros:** record clicks and keys, give them a hotkey, share them as base64.
- **Process list:** only click in (or never in) specific apps, picked from open windows.
- **Presets:** save, import, apply, rename, duplicate and export setups.
- **Keybinds:** page shortcuts, a master switch key, and keys that flip settings (click mode, double click, limits, zones…) from anywhere.
- **Click indicator** in a screen corner, with CPS, flash on click and countdown.
- **Sounds** for start, stop and every click, with your own files.
- **Look:** Dark, Light and Winter themes, seasonal snow, accent color, any installed font, background image or video, opacity, blur, interface scale.
- **CPS test**, a tray icon, run on startup, run as administrator, French and English.

## Platform notes

- **Windows:** works out of the box. If F6 does nothing, another program probably intercepts the key before it reaches LuLune; choose a different hotkey.
- **macOS:** unsigned build. Open it with right-click → *Open*, then turn LuLune on in *System Settings → Privacy & Security → Accessibility*. Without that permission, clicks are blocked by the system.
- **Linux:** needs X11 (or apps running through XWayland). Under a pure Wayland session, global clicks and hotkeys are blocked by design; LuLune shows a warning.

## Build it yourself

Needs [Rust](https://rustup.rs/), Node.js 20+ and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your system.

```bash
git clone https://github.com/LuLuneGMD/LuLune-Auto-Clicker.git
cd LuLune-Auto-Clicker
npm install
npm run dev      # run from source
npm run build    # installer for the current system (NSIS / dmg / AppImage)
```

Releases are built by [GitHub Actions](.github/workflows/build-release.yml) on Windows, macOS and Linux runners whenever a `v*` tag is pushed.

Useful files: `src-tauri/src/` (engine, hook, overlay, tray, updates), `renderer/` (interface), `src-tauri/installer/installer.nsi` (Windows installer with the theme page). User data lives in `%APPDATA%\lulune-autoclicker` (Windows), `~/Library/Application Support/lulune-autoclicker` (macOS) or `~/.config/lulune-autoclicker` (Linux). If clicks don't happen, `engine.log` in that folder records what the engine did.

## Links

<p>
  <a href="https://www.youtube.com/@lulunegmd"><img src="assets/youtube-logo.png" width="18" alt="" /> YouTube</a> ·
  <a href="https://www.twitch.tv/lulunegmd"><img src="assets/twitch-logo.png" width="18" alt="" /> Twitch</a> ·
  <a href="https://github.com/LuLuneGMD">GitHub</a> ·
  Discord: <b>lulunegmd</b>
</p>

## License

[MIT](LICENSE). Do whatever you want with it, without any warranty.
