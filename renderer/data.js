// Built-in presets and the changelog (moved from the Electron extras.js)
const GAME_PRESETS = [
  {
    name: 'Minecraft PVP',
    settings: { cps: 12, mouseButton: 'left', speedRandomization: { enabled: true, percent: 12 }, hotkey: 'F6', dutyCycle: 0 }
  },
  {
    name: 'Cookie Clicker',
    settings: { cps: 40, mouseButton: 'left', speedRandomization: { enabled: false, percent: 0 }, hotkey: 'F6', dutyCycle: 0 }
  },
  {
    name: 'Idle / AFK',
    settings: { cps: 5, mouseButton: 'left', speedRandomization: { enabled: true, percent: 25 }, hotkey: 'F6', dutyCycle: 0 }
  },
  {
    name: 'Burst 60 CPS',
    settings: { cps: 60, mouseButton: 'left', speedRandomization: { enabled: false, percent: 0 }, hotkey: 'F6', dutyCycle: 0, limits: { enabled: true, mode: 'click', clicks: 120, timeSeconds: 60 } }
  }
];

const CHANGELOG = [
  {
    v: '3.0.0',
    title: 'Rebuilt on Tauri: lighter, new settings, setup',
    items: [
      'Rebuilt on Tauri + Rust: the app process uses a few MB instead of 150–250 MB (Electron removed).',
      'First-launch setup: language, theme, accent color, start key and interface. The Windows installer also asks for theme and language.',
      'Winter theme with snow, plus Dark and Light. Seasonal snow with amount and pause when unfocused.',
      'New settings window with search: General, Behavior, Appearance, Indicator, Sounds, Keybinds, Process List, Presets, Engine, Maintenance.',
      'Appearance: accent picker, any installed font, background image or video, opacities and blurs, taskbar icon theme/color, interface scale, status bar items, fancy title.',
      'Click indicator: position, color, size, distance from edge, CPS, flash on click, click countdown, card or shadow background.',
      'Sounds for start, stop and every click, with your own files, length and volume.',
      'Master switch key, toggle keybinds for click mode, input type, double click, duty cycle, randomization, limits, zones and click points.',
      'Process list with whitelist / blacklist picked from open windows.',
      'Presets are back: save, import, apply, overwrite, rename, duplicate, delete, export.',
      'Run as administrator, administrator window notice, Stop on Alt+Tab, extended 1000 CPS limit, click point defaults.',
      'Maintenance: reset settings or usage data, open or export diagnostics.',
      'Updating from 2.x keeps your settings, presets and macros.'
    ]
  },
  {
    v: '2.1.0',
    title: 'New logo, cleaner settings',
    items: [
      'New logo: crescent + crosshair.',
      'High-CPS confirmation removed: the clicker starts right away at any speed.',
      'General tab: compact Support card (YouTube, Twitch, GitHub, Discord), version, changelog and update check on two lines.',
      '"Check for updates" now downloads the update in the app instead of opening the browser.',
      'Appearance rebuilt: Dark/Light theme, accent color swatches (+ custom), display toggles, overlay corner. Hue slider, hex field and overlay opacity removed.'
    ]
  },
  {
    v: '2.0.1',
    title: 'Clicker fixed, auto-update, compact bar, new logo',
    items: [
      'Auto-update: new GitHub releases download in the background, then "Restart and update" (Windows installer & Linux AppImage; macOS gets a download link).',
      'F-key hotkeys work again: F6 / F7 / F12 go through a keyboard hook, so they still fire when another app (another clicker, an old copy) holds the same key.',
      'Only one LuLune can run at a time (several copies were fighting over F6).',
      'Precise timing: 60 CPS really gives 60 clicks/s (Windows timers made it ~34).',
      'Engine log (engine.log in the data folder) to diagnose click problems.',
      'Presets removed and main view simplified (no hints, no platform panel).',
      'Instant start (no more countdown) — clicks never land on LuLune itself.',
      'Compact bar is the default interface, with an ON badge while clicking and the key field in keyboard mode.',
      'Tray icon (start/stop, show, quit), working "Minimize to tray" and "Run on startup"; window position is kept and checked against connected screens.',
      'Follows the system language (French/English) and warns on Wayland or when macOS Accessibility is missing.',
      'Removed: background image, opacity/blur, colors from image, active icon, footer, Minimal mode, backups (slots), tutorial and options that did nothing.',
      'Socials with logos: YouTube @lulunegmd, Twitch lulunegmd, GitHub LuLuneGMD, project page, Discord lulunegmd.',
      'The Windows installer closes running LuLune copies before installing.',
      'Clicker fixed: the "edge stop" (40 px on every screen border) was ON by default and silently stopped clicking — it is now OFF (corner stop stays ON).',
      'Hold % (duty cycle) is now really applied: the button stays pressed for that share of each interval.',
      'Start button: 2 s countdown so the clicker no longer clicks its own window (and never clicks inside the app while running).',
      'Steadier timing: clicks are scheduled from the planned time, so the real CPS matches the setting.',
      'Hotkeys already taken by another app (e.g. F6 used by another clicker) are now shown instead of failing silently.',
      'Click points / macros land on the right pixel on scaled displays (125 %, 150 %…).',
      'New compact bar (BlurAutoClicker style): title bar button or Appearance → UI mode → Compact.',
      'Real update check against GitHub releases + update banner with "Download and install".',
      'New logo (crescent moon + cursor) and a calmer, more minimal look.',
      'Builds for Windows, macOS (Intel + Apple Silicon) and Linux via GitHub Actions.'
    ]
  },
  {
    v: '1.4.1',
    title: 'UI polish, Discord Presence, opacity, and builds',
    items: [
      'Interface opacity (10% → 100%): panels, title bar, and status bar become truly translucent so your background shows through.',
      'Colors from image fixed: a gray photo tints the whole UI gray (including the Start button and borders) — no more hard-coded green sticking around.',
      'Custom color: circle / hue / hex to force an accent color that overrides the theme and image.',
      'Discord Rich Presence clarified: Client ID alone in the UI, logo asset named "logo", buttons to open the Developer Portal and logo file; the "Playing LuLuneAutoClicker" title is set in the Discord portal.',
      'Safe hotkey capture: while you choose a new key, F6 / Panic / Pause / macros are disabled (Esc cancels).',
      'Compact window only on the AutoClick view (mouse icon); other tabs return to the large layout.',
      'AutoClick icon = mouse (no more Clippy paperclip); macros = clear list icon.',
      'Hotkey hints by OS: Windows shows Ctrl, macOS shows Cmd, Linux shows Ctrl — no mixed Windows/Linux/macOS line.',
      'Usage stats realigned (label / value list) and clicks/day chart rebuilt as HTML bars (no more clipped / broken canvas tile).',
      'Maintenance / Appearance buttons restyled (no more system-white "Open folder", "Check", "Remove" buttons).',
      'Macros: 4-step tutorial + ▶ Play button; clear message when there is no hotkey.',
      'Settings sidebar: tabs no longer crush each other (correct scroll, community card removed from the column).',
      'Background placement like a Discord profile picture: round crop, drag to move, mouse wheel / Zoom slider to scale.',
      'Native installers: Windows Setup.exe, macOS DMG (Apple Silicon + Intel), Linux AppImage — plus ZIP fallbacks.'
    ]
  },
  {
    v: '1.4.0',
    title: 'Advanced engine, Discord RPC, backups, and i18n',
    items: [
      'CPS ramp: start slow then automatically climb to a target CPS over N seconds (great for PVP / idle warm-up).',
      'Burst mode: N fast clicks then a pause, looping — perfect for controlled salvos.',
      'Pixel color filter: the clicker only clicks if the color under the cursor matches (sample + tolerance).',
      'Cursor failsafe: automatic stop if the mouse stops moving for N seconds.',
      'Session timer: stop after X minutes so you do not click all night.',
      'High CPS confirmation: dialog before starting above a threshold (e.g. 100 CPS).',
      'System hotkeys Panic (F12) and Pause (F7), configurable — independent of presets.',
      'Repositionable overlay (4 corners) + opacity; hidden while paused if the option is on.',
      'Minimal UI mode: keeps the essentials (start / CPS / hotkey) for an ultra-light window.',
      'FR / EN language across the main UI labels.',
      'Discord Rich Presence: shows Idle or Clicking · CPS on your profile (requires a Discord application Client ID).',
      'Goals: daily and/or session clicks with progress bar and notification.',
      'Multiple backups (slots): several full configs saved / reloaded without overwriting the current one.',
      'Sound volume, auto-minimize window when clicking starts, overlay hidden while paused.'
    ]
  },
  {
    v: '1.3.0',
    title: 'Major update — control, style, and safety',
    items: [
      'Live CPS: real-time counter in the app and status bar so you see exact click speed.',
      'ON · CPS overlay badge: small discreet floating indicator while the clicker runs (can be disabled in Appearance).',
      'Real Hold mode: hold the hotkey to click, release to stop (via uiohook, not just a toggle).',
      'Drawable stop zones: drag a rectangle on screen, Enter to confirm, Esc to cancel — ideal in-game.',
      'Corner / edge stop better explained: adjustable sizes for each corner and each screen edge.',
      'Process list: whitelist or blacklist based on the foreground app (e.g. minecraft, chrome).',
      'Ready-to-use game presets: Minecraft PVP, Cookie Clicker, Idle/AFK, Burst 60 CPS.',
      'Import / export of presets and macros (JSON files), plus base64 macro sharing via the clipboard.',
      'Macro sequences: type several keys at once (e.g. a b enter f2) to build a combo.',
      'Green / Blue / Red / Light themes: background, orbs, and accents truly follow the chosen theme.',
      'Background image: "Choose an image…" button, preview, visibility / transparency / panel blur sliders.',
      'Colors from image: UI accents (buttons, glows, borders) automatically adapt to your background palette (Appearance option).',
      'Optional sounds when the clicker starts and stops.',
      'Light anti-detection: small interval jitter + tiny mouse offset (optional).',
      'First-launch tutorial + detailed version history in Settings → Changelog.',
      '14-day click chart and richer stats (live CPS, sessions, total time).',
      'Discord lulunegmd: button to copy the username (no Ko-fi).',
      'Check for updates: opens the project GitHub from the app.',
      'Wider window and fixed scrolling so Zones, Points, and Settings show all content.'
    ]
  },
  {
    v: '1.2.0',
    title: 'Animated UI and combos',
    items: [
      'Animated interface (orbs, transitions, community card).',
      'Multi-key hotkeys (e.g. Shift+F, Ctrl+1).',
      'Layout fix that was clipping the bottom of some views.',
      'HTML download page for Windows, macOS, and Linux.'
    ]
  },
  {
    v: '1.1.0',
    title: 'Reliable click engine',
    items: [
      'Fixed CPS capped around ~25 (nut-js / libnut delays set to zero).',
      'Correct left clicks (mouse button migration + duty cycle).',
      'F8 / Shift+F8 / F9 macros with step playback.',
      'Windows, macOS, and Linux compatibility.'
    ]
  }
];

window.LULUNE_DATA = { GAME_PRESETS, CHANGELOG };
