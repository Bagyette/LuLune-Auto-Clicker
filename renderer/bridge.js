/* LuLune ↔ Tauri bridge.
 * Gives the interface the same window.api the Electron preload exposed, and keeps the data
 * logic that used to live in main.js (settings, presets, macros, slots, import/export).
 * The click engine, hotkeys, tray and updates are native (src-tauri). */
(() => {
  const T = window.__TAURI__;
  const invoke = (cmd, args) => T.core.invoke(cmd, args);
  const on = (ev, cb) => T.event.listen(ev, (e) => cb(e.payload));
  const appWindow = T.window.getCurrentWindow();
  const { GAME_PRESETS, CHANGELOG } = window.LULUNE_DATA;
  const I18N = window.LuluneI18n;
  const GITHUB_URL = 'https://github.com/LuLuneGMD/LuLune-Auto-Clicker';
  const GITHUB_API_LATEST = 'https://api.github.com/repos/LuLuneGMD/LuLune-Auto-Clicker/releases/latest';

  const systemLang = () => (String(navigator.language || 'en').toLowerCase().startsWith('fr') ? 'fr' : 'en');
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const today = () => new Date().toLocaleDateString();

  const DEFAULT_SETTINGS = {
    cps: 60,
    rateUnit: 'second',
    rateMode: 'rate',
    intervalMs: 17,
    hotkey: 'F6',
    hotkeyMode: 'toggle',
    clickerType: 'mouse',
    keyboardKey: 'space',
    mouseButton: 'left',
    doubleClick: false,
    dutyCycle: 0,
    language: systemLang(),
    speedRandomization: { enabled: false, percent: 0 },
    limits: { enabled: false, mode: 'click', clicks: 1000, timeSeconds: 60 },
    maxCps: 500,
    cpsProfile: { enabled: false, fromCps: 10, toCps: 60, rampSeconds: 30 },
    burst: { enabled: false, clicks: 5, pauseMs: 200 },
    pixelClick: { enabled: false, r: 255, g: 255, b: 255, tolerance: 30 },
    failsafe: { enabled: false, idleSeconds: 10 },
    sessionTimer: { enabled: false, minutes: 30 },
    hotkeys: { panic: 'F12', pause: 'F7' },
    master: { key: '', mode: 'toggle' },
    toggleKeybinds: {
      clickMode: '', inputType: '', doubleClick: '', dutyCycle: '', speedRandomization: '', limits: '',
      cornerStop: '', edgeStop: '', customZones: '', clickPoints: '', stopWhenComplete: ''
    },
    discordRpc: { enabled: false, clientId: '', largeImageKey: 'logo', websiteUrl: '' },
    goals: { enabled: false, dailyClicks: 10000, sessionClicks: 0 },
    behavior: {
      alwaysOnTop: false,
      stopHitboxOverlay: true,
      stopReasonAlert: true,
      strictHotkeyModifiers: false,
      stopOnAltTab: true,
      extendedClickSpeedLimit: false,
      hideOverlayWhenPaused: true
    },
    clickPointsDefaults: { clicks: 1, radius: 0 },
    startup: { minimizeToTray: false, rememberWindowPosition: true, runOnStartup: false, runAsAdmin: false },
    notices: { adminWindow: true },
    seasonal: { snow: true, snowAmount: 100, pauseUnfocused: true },
    appearance: {
      theme: 'dark',
      customAccentEnabled: true,
      customAccent: '#8b7cf6',
      font: '',
      mode: 'global',
      backgroundImage: '',
      backgroundOpacity: 100,
      backgroundImageOpacity: 100,
      panelOpacity: 100,
      backgroundBlur: 0,
      panelBlur: 0,
      activeIcon: true,
      iconTheme: 'auto',
      iconColor: 'theme',
      scale: 100,
      statusBar: true,
      statusPreset: true,
      statusSound: true,
      statusScale: true,
      fancyTitle: false,
      showLiveCps: true,
      uiMode: 'compact',
      autoHideOnClick: false
    },
    indicator: {
      enabled: true, position: 'top-right', color: 'theme', customColor: '#ffffff', size: 32,
      offsetX: 24, offsetY: 24, flash: false, countdown: false, background: 'card', strength: 100, showCps: true
    },
    sounds: {
      volume: 100,
      muted: false,
      enable: { enabled: false, file: '', trimMs: 500, volume: 50 },
      disable: { enabled: false, file: '', trimMs: 500, volume: 50 },
      click: { enabled: false, file: '', trimMs: 60, volume: 50, allowFast: false }
    },
    keybinds: { simple: '1', advanced: '2', zones: '3', clickPoints: '4', settings: '5' },
    stopZones: {
      cornerStop: { enabled: true, sizes: [50, 50, 50, 50] },
      edgeStop: { enabled: false, sizes: [40, 40, 40, 40] },
      customZones: { enabled: false, zones: [] }
    },
    clickPoints: { enabled: false, points: [], stopWhenComplete: false },
    processList: { enabled: false, mode: 'whitelist', selected: [] },
    antiDetect: { enabled: false, jitterPx: 2 },
    setup: { done: false },
    activePreset: '',
    windowPosition: null
  };

  const NESTED = [
    'behavior', 'appearance', 'processList', 'antiDetect', 'startup', 'speedRandomization', 'limits',
    'clickPoints', 'clickPointsDefaults', 'keybinds', 'cpsProfile', 'burst', 'pixelClick', 'failsafe',
    'sessionTimer', 'hotkeys', 'discordRpc', 'goals', 'master', 'toggleKeybinds', 'notices', 'seasonal',
    'indicator', 'setup'
  ];

  function mergeSettings(raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    const m = { ...clone(DEFAULT_SETTINGS), ...raw };
    for (const k of NESTED) m[k] = { ...DEFAULT_SETTINGS[k], ...(raw[k] && typeof raw[k] === 'object' ? raw[k] : {}) };
    const sz = raw.stopZones || {};
    m.stopZones = {
      cornerStop: { ...DEFAULT_SETTINGS.stopZones.cornerStop, ...(sz.cornerStop || {}) },
      edgeStop: { ...DEFAULT_SETTINGS.stopZones.edgeStop, ...(sz.edgeStop || {}) },
      customZones: { ...DEFAULT_SETTINGS.stopZones.customZones, ...(sz.customZones || {}), zones: Array.isArray(sz.customZones?.zones) ? sz.customZones.zones : [] }
    };
    const so = raw.sounds && typeof raw.sounds === 'object' ? raw.sounds : {};
    m.sounds = { ...DEFAULT_SETTINGS.sounds, ...so };
    for (const k of ['enable', 'disable', 'click']) m.sounds[k] = { ...DEFAULT_SETTINGS.sounds[k], ...(so[k] || {}) };
    return m;
  }

  function applyPartial(partial) {
    if (!partial || typeof partial !== 'object') return;
    for (const key of Object.keys(partial)) {
      const v = partial[key];
      if (key === 'stopZones' && v && typeof v === 'object') {
        for (const z of ['cornerStop', 'edgeStop', 'customZones']) {
          if (v[z]) settings.stopZones[z] = { ...settings.stopZones[z], ...v[z] };
        }
      } else if (key === 'sounds' && v && typeof v === 'object') {
        for (const [k, sv] of Object.entries(v)) {
          settings.sounds[k] = sv && typeof sv === 'object' && !Array.isArray(sv) ? { ...(settings.sounds[k] || {}), ...sv } : sv;
        }
      } else if (NESTED.includes(key) && v && typeof v === 'object' && !Array.isArray(v)) {
        settings[key] = { ...(settings[key] || {}), ...v };
      } else {
        settings[key] = v;
      }
    }
  }

  const ENGINE_VERSION = 8;
  function migrate(s, hadFile) {
    const loaded = Number(s._engineVersion) || 0;
    if (loaded >= ENGINE_VERSION) return;
    if (loaded < 2) { s.mouseButton = 'left'; s.dutyCycle = 0; s.speedRandomization = { enabled: false, percent: 0 }; }
    s.rateMode = 'rate';
    if (s.failsafe) s.failsafe.enabled = false;
    if (loaded < 5 && s.stopZones?.edgeStop) s.stopZones.edgeStop.enabled = false;
    if (loaded < 6) {
      s.appearance.uiMode = 'compact';
      s.appearance.backgroundImage = '';
      if (s.language === 'en' && systemLang() === 'fr') s.language = 'fr';
    }
    if (loaded < 7) {
      const old = { blue: '#3b82f6', red: '#ef4444' }[s.appearance.theme];
      if (old) s.appearance.customAccent = old;
      else if (!s.appearance.customAccentEnabled) s.appearance.customAccent = '#8b7cf6';
      s.appearance.customAccentEnabled = true;
    }
    if (loaded < 8) {
      // v3 (Tauri): Dark/Light/Winter themes, new indicator and sounds, physical-pixel coordinates
      s.appearance.theme = s.appearance.theme === 'light' ? 'light' : 'dark';
      s.appearance.backgroundImage = '';
      if (s.appearance.overlayBadge === false) s.indicator.enabled = false;
      if (s.appearance.overlayPosition) s.indicator.position = s.appearance.overlayPosition;
      if (s.sounds && typeof s.sounds.enabled === 'boolean') {
        s.sounds.enable.enabled = s.sounds.disable.enabled = s.sounds.enabled;
        if (typeof s.sounds.volume === 'number') s.sounds.volume = Math.max(0, Math.min(100, s.sounds.volume * 2));
        delete s.sounds.enabled;
      }
      if (s.maxCps > 500) s.maxCps = 500;
      // Electron stored click points and zones in DIP; the native engine uses physical pixels
      const k = window.devicePixelRatio || 1;
      if (k !== 1) {
        for (const p of s.clickPoints.points || []) { p.x = Math.round(p.x * k); p.y = Math.round(p.y * k); }
        for (const z of s.stopZones.customZones.zones || []) { z.x = Math.round(z.x * k); z.y = Math.round(z.y * k); z.w = Math.round(z.w * k); z.h = Math.round(z.h * k); }
        scaleMacros = k;
      }
      if (hadFile) s.setup = { ...(s.setup || {}), done: true };
    }
    s._engineVersion = ENGINE_VERSION;
  }

  let settings = mergeSettings({});
  let presets = [];
  let macros = [];
  let slots = {};
  let scaleMacros = 0;
  let saveTimer = null;

  const persistSettings = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => invoke('write_data', { name: 'settings.json', value: settings }), 250);
  };
  const pushSettings = () => { invoke('engine_set_settings', { settings }); persistSettings(); };
  const savePresets = () => invoke('write_data', { name: 'presets.json', value: presets });
  const saveSlots = () => invoke('write_data', { name: 'settings-slots.json', value: slots });
  const saveMacros = () => { invoke('write_data', { name: 'macros.json', value: macros }); invoke('engine_set_macros', { macros }); };

  // keep the native side's changes (toggle keybinds, window moves) in the JS copy
  on('settings-changed', (s) => { if (s && typeof s === 'object') { settings = mergeSettings(s); listeners.settings.forEach((cb) => cb(settings)); } });
  on('window-moved', (p) => { settings.windowPosition = p; persistSettings(); });
  const listeners = { settings: [] };

  const pickFile = (filters) => T.dialog.open({ multiple: false, directory: false, filters });
  const saveFile = (defaultPath) => T.dialog.save({ defaultPath, filters: [{ name: 'JSON', extensions: ['json'] }] });
  const readJsonFile = async (p) => { const t = await invoke('read_text_file', { path: p }); return t ? JSON.parse(t) : null; };
  const writeJsonFile = (p, data) => invoke('write_text_file', { path: p, content: JSON.stringify(data, null, 2) });

  function versionNewer(a, b) {
    const pa = String(a).replace(/^v/, '').split('.').map(Number);
    const pb = String(b).replace(/^v/, '').split('.').map(Number);
    for (let i = 0; i < 3; i++) { if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0); }
    return false;
  }
  let appVersion = '0.0.0';
  let latestCache = null;
  async function fetchLatestRelease() {
    if (latestCache) return latestCache;
    try {
      const r = await fetch(GITHUB_API_LATEST, { headers: { Accept: 'application/vnd.github+json' } });
      const j = await r.json();
      const latest = String(j.tag_name || '').replace(/^v/, '');
      latestCache = { current: appVersion, latest, upToDate: !versionNewer(latest, appVersion), url: j.html_url || GITHUB_URL + '/releases', downloadUrl: GITHUB_URL + '/releases/latest', body: j.body || '' };
    } catch (e) {
      latestCache = { current: appVersion, latest: appVersion, upToDate: true, error: String(e), url: GITHUB_URL + '/releases' };
    }
    return latestCache;
  }

  window.api = {
    async getInit() {
      const raw = await invoke('read_data', { name: 'settings.json' });
      const hadFile = !!(raw && typeof raw === 'object' && raw.cps != null);
      settings = mergeSettings(raw);
      const setupHint = await invoke('read_data', { name: 'setup.json' }); // written by the Windows installer
      if (!hadFile && setupHint && typeof setupHint === 'object') {
        if (['dark', 'light', 'winter'].includes(setupHint.theme)) settings.appearance.theme = setupHint.theme;
        if (['fr', 'en'].includes(setupHint.language)) settings.language = setupHint.language;
      }
      migrate(settings, hadFile);
      presets = (await invoke('read_data', { name: 'presets.json' })) || [];
      if (!Array.isArray(presets) || presets.length === 0) {
        presets = GAME_PRESETS.map((p) => ({ name: p.name, settings: p.settings, date: today(), game: true }));
        savePresets();
      }
      macros = (await invoke('read_data', { name: 'macros.json' })) || [];
      if (!Array.isArray(macros)) macros = [];
      if (scaleMacros) {
        for (const m of macros) for (const st of m.steps || []) if (st.x != null) { st.x = Math.round(st.x * scaleMacros); st.y = Math.round(st.y * scaleMacros); }
        invoke('write_data', { name: 'macros.json', value: macros });
      }
      slots = (await invoke('read_data', { name: 'settings-slots.json' })) || {};
      if (!slots || typeof slots !== 'object' || Array.isArray(slots)) slots = {};
      invoke('write_data', { name: 'settings.json', value: settings });
      const info = await invoke('engine_init', { settings, macros });
      appVersion = info.version;
      return {
        platformWarning: info.platformWarning,
        settings, presets, macros,
        stats: info.stats,
        nutAvailable: true,
        platform: info.platform,
        version: info.version,
        changelog: CHANGELOG,
        latestVersion: info.version,
        discordUser: 'lulunegmd',
        language: settings.language || 'en',
        slots: Object.keys(slots),
        isAdmin: info.isAdmin,
        dataDir: info.dataDir
      };
    },
    appReady: (hidden) => invoke('app_ready', { hidden: !!hidden }),
    async updateSettings(partial) {
      applyPartial(partial);
      if (partial && partial.cps != null) {
        settings.cps = Math.max(0.001, Number(partial.cps) || 0.001);
        settings.rateMode = 'rate';
      }
      if (partial && typeof partial.dutyCycle === 'number') settings.dutyCycle = Math.max(0, Math.min(100, partial.dutyCycle));
      pushSettings();
      return settings;
    },
    getSettings: () => settings,
    onSettingsChanged: (cb) => listeners.settings.push(cb),
    toggleClicking: () => invoke('toggle_clicking'),
    startClicking: (opts) => invoke('start_clicking', { delayMs: opts?.delayMs || 0 }),
    cancelStart: () => invoke('cancel_start'),
    stopClicking: () => invoke('stop_clicking', { reason: 'Stopped manually' }),
    togglePause: () => invoke('toggle_pause'),
    panicStop: () => invoke('panic_stop'),
    samplePixelColor: () => invoke('sample_pixel_color'),
    getCursorPos: () => invoke('get_cursor_pos'),
    setHotkeyCapture: (active) => invoke('set_hotkey_capture', { active: !!active }),

    listSlots: async () => Object.keys(slots),
    async saveSlot(name) {
      const n = String(name || '').trim();
      if (!n) return { ok: false, error: 'Empty name', slots: Object.keys(slots) };
      slots[n] = clone(settings);
      saveSlots();
      return { ok: true, slots: Object.keys(slots) };
    },
    async loadSlot(name) {
      const snap = slots[String(name || '').trim()];
      if (!snap) return { ok: false, error: 'Not found', settings, slots: Object.keys(slots) };
      settings = mergeSettings(snap);
      pushSettings();
      return { ok: true, settings, slots: Object.keys(slots) };
    },
    async deleteSlot(name) {
      delete slots[String(name || '').trim()];
      saveSlots();
      return { ok: true, slots: Object.keys(slots) };
    },

    async savePreset(preset) {
      const idx = presets.findIndex((p) => p.name === preset.name);
      const data = { ...preset, date: today() };
      if (idx >= 0) presets[idx] = data; else presets.push(data);
      savePresets();
      return presets;
    },
    async deletePreset(name) { presets = presets.filter((p) => p.name !== name); savePresets(); return presets; },
    async renamePreset({ oldName, newName }) {
      const p = presets.find((x) => x.name === oldName);
      if (p && newName) p.name = newName;
      if (settings.activePreset === oldName) { settings.activePreset = newName; pushSettings(); }
      savePresets();
      return presets;
    },
    async duplicatePreset(name) {
      const p = presets.find((x) => x.name === name);
      if (p) {
        let n = p.name + ' Copy';
        while (presets.some((x) => x.name === n)) n += ' Copy';
        presets.push({ ...clone(p), name: n, date: today(), game: false });
        savePresets();
      }
      return presets;
    },
    async applyPreset(name) {
      const p = presets.find((x) => x.name === name);
      if (p && p.settings) { applyPartial(p.settings); settings.activePreset = name; pushSettings(); }
      return settings;
    },
    async seedGamePresets() {
      let added = 0;
      for (const gp of GAME_PRESETS) {
        if (presets.some((p) => p.name === gp.name)) continue;
        presets.push({ name: gp.name, settings: gp.settings, date: today(), game: true });
        added++;
      }
      savePresets();
      return { presets, added };
    },
    async exportPresets(name) {
      const list = name ? presets.filter((p) => p.name === name) : presets;
      const fname = name ? `${name.replace(/[^\w\- ]+/g, '_')}.lulune-preset.json` : 'lulune-presets.json';
      const p = await saveFile(fname);
      if (!p) return { ok: false };
      await writeJsonFile(p, { type: 'lulune-presets', version: appVersion, presets: list });
      return { ok: true, filePath: p };
    },
    async importPresets() {
      const p = await pickFile([{ name: 'JSON', extensions: ['json'] }]);
      if (!p) return { ok: false, presets };
      try {
        const data = await readJsonFile(p);
        const list = Array.isArray(data) ? data : (data?.presets || []);
        let added = 0;
        for (const it of list) {
          if (!it?.name) continue;
          const idx = presets.findIndex((x) => x.name === it.name);
          const entry = { ...it, date: it.date || today() };
          if (idx >= 0) presets[idx] = entry; else { presets.push(entry); added++; }
        }
        savePresets();
        return { ok: true, presets, added };
      } catch (e) { return { ok: false, error: String(e), presets }; }
    },

    async saveMacro(macro) {
      let steps = Array.isArray(macro.steps) ? macro.steps : (await invoke('macro_get_recording')).steps;
      const cleaned = [];
      for (const s of steps) {
        if (!s) continue;
        if (s.type === 'delay') {
          const ms = Math.min(Math.max(0, Number(s.ms) || 0), 30000);
          if (ms <= 0 || cleaned.length === 0) continue;
          cleaned.push({ type: 'delay', ms });
          continue;
        }
        cleaned.push(s);
      }
      const data = { id: macro.id || ('m_' + Date.now()), name: (macro.name || 'Macro').trim() || 'Macro', hotkey: (macro.hotkey || '').trim(), steps: cleaned };
      const idx = macros.findIndex((m) => m.id === data.id);
      if (idx >= 0) macros[idx] = data; else macros.push(data);
      saveMacros();
      const rec = await invoke('macro_get_recording');
      if (rec.recording) await invoke('macro_stop_recording');
      return macros;
    },
    async deleteMacro(id) { macros = macros.filter((m) => m.id !== id); saveMacros(); return macros; },
    runMacro: (id) => invoke('run_macro', { id }),
    macroStartRecording: () => invoke('macro_start_recording'),
    macroStopRecording: () => invoke('macro_stop_recording'),
    macroSetSteps: (steps) => invoke('macro_set_steps', { steps: Array.isArray(steps) ? steps : [] }),
    macroAddClick: (button) => invoke('macro_add_click', { button: button || 'left' }),
    macroAddKey: (key) => invoke('macro_add_key', { key: String(key || '') }),
    macroAddSequence: (seq) => invoke('macro_add_sequence', { seq: String(seq || '') }),
    macroAddDelay: (ms) => invoke('macro_add_delay', { ms: Math.max(0, Math.round(Number(ms) || 0)) }),
    macroClearSteps: () => invoke('macro_clear_steps'),
    macroGetRecording: () => invoke('macro_get_recording'),
    async macroShareEncode(id) {
      const m = macros.find((x) => x.id === id);
      if (!m) return { ok: false, error: 'Macro not found' };
      const b64 = btoa(unescape(encodeURIComponent(JSON.stringify(m))));
      await T.clipboardManager.writeText(b64);
      return { ok: true, b64 };
    },
    async macroShareDecode(text) {
      try {
        const raw = String(text || (await T.clipboardManager.readText()) || '').trim();
        const m = JSON.parse(decodeURIComponent(escape(atob(raw))));
        if (!m || !Array.isArray(m.steps)) return { ok: false, error: 'Invalid format' };
        const entry = { id: 'm_' + Date.now(), name: (m.name || 'Shared macro').trim(), hotkey: '', steps: m.steps };
        macros.push(entry);
        saveMacros();
        return { ok: true, macros, macro: entry };
      } catch (e) { return { ok: false, error: String(e) }; }
    },
    async exportMacros() {
      const p = await saveFile('lulune-macros.json');
      if (!p) return { ok: false };
      await writeJsonFile(p, { type: 'lulune-macros', version: appVersion, macros });
      return { ok: true, filePath: p };
    },
    async importMacros() {
      const p = await pickFile([{ name: 'JSON', extensions: ['json'] }]);
      if (!p) return { ok: false, macros };
      try {
        const data = await readJsonFile(p);
        const list = Array.isArray(data) ? data : (data?.macros || []);
        let added = 0;
        for (const m of list) {
          if (!m) continue;
          const entry = { id: m.id || ('m_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6)), name: m.name || 'Macro', hotkey: m.hotkey || '', steps: Array.isArray(m.steps) ? m.steps : [] };
          const idx = macros.findIndex((x) => x.id === entry.id || x.name === entry.name);
          if (idx >= 0) macros[idx] = entry; else { macros.push(entry); added++; }
        }
        saveMacros();
        return { ok: true, macros, added };
      } catch (e) { return { ok: false, error: String(e), macros }; }
    },

    async drawZone() {
      const r = await invoke('draw_zone');
      if (!r) return { ok: false, settings };
      const zones = [...(settings.stopZones.customZones.zones || [])];
      zones.push({ name: `Zone ${zones.length + 1}`, x: r.x, y: r.y, w: r.w, h: r.h, action: 'stop' });
      settings.stopZones.customZones = { enabled: true, zones };
      pushSettings();
      return { ok: true, settings, zone: zones[zones.length - 1] };
    },

    clipboardWriteJson: async (payload) => { try { await T.clipboardManager.writeText(JSON.stringify(payload)); return true; } catch (_) { return false; } },
    clipboardReadJson: async () => { try { return JSON.parse(await T.clipboardManager.readText()); } catch (_) { return null; } },
    copyText: async (text) => { try { await T.clipboardManager.writeText(String(text)); return true; } catch (_) { return false; } },
    getChangelog: async () => CHANGELOG,
    getLatestRelease: () => fetchLatestRelease(),
    async checkUpdates() {
      const r = await fetchLatestRelease();
      const u = await invoke('check_update');
      return { ...r, managed: !!u?.managed && u.state !== 'error', error: r.error || (u?.state === 'error' && !r.upToDate ? u.error : undefined) };
    },
    getUpdateStatus: () => invoke('get_update_status'),
    installUpdate: () => invoke('install_update'),
    onUpdateStatus: (cb) => on('update-status', cb),

    async pickBackgroundImage() {
      const p = await pickFile([{ name: 'Image / video', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'mp4', 'webm', 'mov'] }]);
      if (!p) return null;
      return invoke('import_media', { path: p, slot: 'background' });
    },
    async pickSound(slot) {
      const p = await pickFile([{ name: 'Audio', extensions: ['wav', 'mp3', 'ogg', 'flac', 'm4a'] }]);
      if (!p) return null;
      return invoke('import_media', { path: p, slot: 'sound-' + slot });
    },
    resolveBackgroundImage: async (raw) => (raw ? T.core.convertFileSrc(raw) : ''),
    mediaUrl: (raw) => (raw ? T.core.convertFileSrc(raw) : ''),
    async resetSettings() {
      const keep = { language: settings.language, setup: { done: true }, windowPosition: settings.windowPosition };
      settings = mergeSettings(keep);
      settings._engineVersion = ENGINE_VERSION;
      pushSettings();
      presets = GAME_PRESETS.map((p) => ({ name: p.name, settings: p.settings, date: today(), game: true }));
      savePresets();
      return settings;
    },
    resetStats: () => invoke('reset_stats'),
    getStats: () => invoke('get_stats'),
    openDiagnostics: () => invoke('open_data_dir'),
    async exportDiagnostics() {
      const p = await T.dialog.save({ defaultPath: 'lulune-diagnostics.txt', filters: [{ name: 'Text', extensions: ['txt'] }] });
      if (!p) return false;
      return invoke('export_diagnostics', { path: p });
    },
    async openExternal(url) {
      try {
        const u = new URL(String(url || ''));
        if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
        await T.opener.openUrl(u.toString());
        return true;
      } catch (_) { return false; }
    },
    revealDiscordLogo: async () => ({ ok: false }),
    listWindows: () => invoke('list_windows'),
    listFonts: () => invoke('list_fonts'),
    relaunchAsAdmin: () => invoke('relaunch_as_admin'),
    setZoom: (factor) => invoke('set_zoom', { factor }),
    setView: (view) => invoke('set_view', { view }),
    quit: () => invoke('quit_app'),

    winMinimize: () => appWindow.minimize(),
    winClose: () => appWindow.close(),
    async winPin() {
      settings.behavior.alwaysOnTop = !settings.behavior.alwaysOnTop;
      pushSettings();
      return settings.behavior.alwaysOnTop;
    },
    startDrag: () => appWindow.startDragging(),
    setWindowMode: (mode, view, height) => invoke('set_window_mode', { mode, view: view || null, height: height || null }),

    onStats: (cb) => on('stats-update', cb),
    onClickState: (cb) => on('click-state', cb),
    onMacroRan: (cb) => on('macro-ran', cb),
    onMacroRecording: (cb) => on('macro-recording-update', cb),
    onGoalReached: (cb) => on('goal-reached', cb),
    onHotkeyStatus: (cb) => on('hotkey-status', cb),
    onAdminNotice: (cb) => on('admin-notice', cb),
    onMasterState: (cb) => on('master-state', cb),
    onClickSound: (cb) => on('click-sound', cb),
    onConfirmHighCps: () => {},
    t: (lang, key, vars) => I18N.t(lang, key, vars),
    dicts: I18N.DICTS
  };
})();
