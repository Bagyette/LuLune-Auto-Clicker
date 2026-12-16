let state = { settings: {}, presets: [], macros: [], stats: {}, changelog: [], version: '2.1.0', discordUser: 'lulunegmd' };
let recording = false;
let recordedSteps = [];
let editingMacroId = null;
let audioCtx = null;

// Removed settings (background image, slots, tutorial…) leave old handlers behind:
// return a detached dummy element instead of null so they stay harmless.
function $(sel) { return document.querySelector(sel) || document.createElement('div'); }
function $$(sel) { return Array.from(document.querySelectorAll(sel)); }

async function init() {
  state = await window.api.getInit();
  state.slots = state.slots || [];
  window.LuluneSettings.init(state);
  applyUiMode(state.settings?.appearance?.uiMode || 'compact');
  applySettingsToUI();
  applyLanguage();
  renderPresets();
  renderMacros();
  renderCustomZones();
  updateStatsUI();
  bindNav();
  bindTitlebar();
  bindSimple();
  bindAdvanced();
  bindZones();
  bindPoints();
  bindMacrosUI();
  bindCpsTest();
  updatePlatformBadge(state.platform);
  if (state.version) {
    const v = 'v' + state.version;
    const vl = $('#app-version-label');
    if (vl) vl.textContent = v;
    const sr = $('#statusbar-right');
    if (sr) sr.textContent = v;
  }

  window.api.onSettingsChanged((s) => { state.settings = s; applySettingsToUI(); });
  window.api.onStats((d) => {
    state.stats = d;
    updateStatsUI();
    updateStartStopUI(d.clicking, d.paused);
    updateCpsSourceBadge();
    if (!cpsTest.active) syncCpsTestScoresFromStats();
  });
  window.api.onHotkeyStatus?.((d) => {
    state.hotkeyFailed = (d && d.failed) || [];
    updateStartStopUI(state.stats?.clicking, state.stats?.paused);
    if (state.hotkeyFailed.length) {
      const mid = $('#statusbar-mid');
      if (mid) mid.textContent = L(`⚠ ${state.hotkeyFailed.join(', ')} already used by another app — pick another hotkey`,
        `⚠ ${state.hotkeyFailed.join(', ')} déjà utilisé par une autre app — choisis un autre raccourci`);
    }
  });
  checkForUpdateBanner();
  showPlatformWarning(state.platformWarning);
  window.api.onClickState((d) => {
    if (d.clicking && startCountdown) { clearInterval(startCountdown); startCountdown = null; }
    updateStartStopUI(d.clicking, d.paused);
    if (d.reason) {
      const mid = $('#statusbar-mid');
      if (mid) {
        const showCps = state.settings?.appearance?.showLiveCps !== false;
        const cpsPart = showCps
          ? ` <span id="statusbar-cps-wrap">• <span id="statusbar-livecps">${state.stats?.liveCps || 0}</span> CPS</span>`
          : '';
        mid.innerHTML = `${d.reason} • ${d.sessionClicks || 0} ${L('clicks', 'clics')}${cpsPart}`;
      }
    }
    applyHudVisibility();
  });
  window.api.onGoalReached?.((d) => {
    const lang = state.settings?.language || 'en';
    const msg = window.i18n?.t(lang, 'goals.reached') || 'Daily goal reached!';
    const mid = $('#statusbar-mid');
    if (mid) mid.textContent = `${msg} (${d?.clicks || 0})`;
  });
  window.api.onMacroRecording((d) => {
    recording = !!d.recording;
    recordedSteps = d.steps || [];
    updateMacroRecordingUI();
    updateMacroPreview();
  });
  window.api.onMacroRan((d) => {
    if (d && d.ok === false) {
      $('#statusbar-mid').textContent = `Macro failed: ${d.error || 'error'}`;
    } else if (d && d.ok) {
      $('#statusbar-mid').textContent = 'Macro executed';
    }
  });
  enhanceNumberInputs();
  if (!state.settings?.setup?.done && window.LuluneSetup) window.LuluneSetup.open(false);
  requestAnimationFrame(() => window.api.appReady());
}

function lang() { return state.settings?.language === 'fr' ? 'fr' : 'en'; }

function tr(key, vars) {
  return window.i18n?.t(lang(), key, vars) || key;
}

function applyLanguage() {
  document.documentElement.lang = lang();
  $$('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    if (!key) return;
    el.textContent = tr(key);
  });
  $$('[data-i18n-title]').forEach((el) => {
    const key = el.getAttribute('data-i18n-title');
    if (key) el.title = tr(key);
  });
  $$('[data-i18n-placeholder]').forEach((el) => {
    const key = el.getAttribute('data-i18n-placeholder');
    if (key) el.placeholder = tr(key);
  });
  updateStartStopUI(!!state.stats?.clicking, !!state.stats?.paused);
}

function L(en, fr) { return (state.settings?.language || 'en') === 'fr' ? fr : en; }

let currentView = 'advanced';
function applyUiMode(mode) {
  if (mode === 'minimal') mode = 'compact';
  const wasCompact = document.body.classList.contains('ui-compact');
  document.body.classList.toggle('ui-minimal', mode === 'minimal');
  document.body.classList.toggle('ui-compact', mode === 'compact');
  $('#compact-btn')?.classList.toggle('active-nav', mode === 'compact');
  if (mode === 'compact') {
    if (currentView === 'advanced' || currentView === 'simple') switchView('simple');
  } else if (wasCompact && currentView === 'simple') {
    switchView('advanced');
  }
}

/** Height of the compact bar = titlebar + its 2 rows + banner + statusbar. */
function miniHeight() {
  const parts = ['#titlebar', '#statusbar'];
  let h = 0;
  parts.forEach((s) => { const el = $(s); if (el) h += el.getBoundingClientRect().height; });
  ['#update-banner', '#platform-warning'].forEach((sel) => {
    const el = document.querySelector(sel);
    if (el && !el.classList.contains('hidden')) h += el.getBoundingClientRect().height;
  });
  $$('#view-simple .row-panel').forEach((p) => { h += p.getBoundingClientRect().height + 8; });
  return Math.ceil(h + 14);
}

function applyTheme() { window.LuluneSettings?.applyLook(); }

function toCssBackgroundUrl(raw) {
  const url = String(raw || '').trim();
  if (!url) return '';
  if (/^(https?:|file:|data:)/i.test(url)) return url;
  // Windows path → file URL
  if (/^[a-zA-Z]:[\\/]/.test(url) || url.startsWith('\\\\')) {
    const normalized = url.replace(/\\/g, '/');
    return 'file:///' + encodeURI(normalized).replace(/#/g, '%23');
  }
  return url;
}

function clampPct(n, fallback = 50) {
  const v = Number(n);
  return Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : fallback;
}

function parseBgPos(a) {
  if (a && a.backgroundPosX != null && a.backgroundPosY != null) {
    return { x: clampPct(a.backgroundPosX), y: clampPct(a.backgroundPosY) };
  }
  const s = String(a?.backgroundPosition || '50% 50%').trim();
  const m = s.match(/^(\d+(?:\.\d+)?)%\s+(\d+(?:\.\d+)?)%$/);
  if (m) return { x: clampPct(m[1]), y: clampPct(m[2]) };
  if (s === 'top') return { x: 50, y: 0 };
  if (s === 'bottom') return { x: 50, y: 100 };
  if (s === 'left') return { x: 0, y: 50 };
  if (s === 'right') return { x: 100, y: 50 };
  return { x: 50, y: 50 };
}

function bgSizeCss(zoom) {
  const z = Math.max(100, Math.min(250, Number(zoom) || 100));
  return z <= 100 ? 'cover' : z + '%';
}

let appearanceApplyToken = 0;
let lastTintUrl = '';
let lastTintPalette = null;

const ACCENT_CSS_VARS = [
  '--green', '--green-soft', '--green-bright', '--green-dim',
  '--glow-a', '--glow-b', '--glow-c',
  '--orb-a', '--orb-b', '--orb-c',
  '--hover-accent', '--app-top', '--app-bottom'
];

function rgbStr(c) {
  return `rgb(${c.r}, ${c.g}, ${c.b})`;
}
function rgbaStr(c, a) {
  return `rgba(${c.r}, ${c.g}, ${c.b}, ${a})`;
}
function mixToward(c, target, t) {
  return {
    r: Math.round(c.r + (target - c.r) * t),
    g: Math.round(c.g + (target - c.g) * t),
    b: Math.round(c.b + (target - c.b) * t)
  };
}
function hexToRgb(hex) {
  const m = String(hex || '').trim().match(/^#?([0-9a-f]{6})$/i);
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}
function rgbToHex(c) {
  const h = (n) => Math.max(0, Math.min(255, n | 0)).toString(16).padStart(2, '0');
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
}
function saturationOf(c) {
  const max = Math.max(c.r, c.g, c.b);
  const min = Math.min(c.r, c.g, c.b);
  return max === 0 ? 0 : (max - min) / max;
}
function boostAccent(c) {
  const sat = saturationOf(c);
  // Grayscale / near-gray: keep neutral tones (silver UI), don't invent a hue
  if (sat < 0.14) {
    let lum = Math.round((c.r + c.g + c.b) / 3);
    if (lum < 90) lum = 130;
    if (lum > 200) lum = 170;
    return { r: lum, g: lum, b: lum };
  }
  const max = Math.max(c.r, c.g, c.b) || 1;
  const scale = 210 / max;
  let out = {
    r: Math.min(255, Math.round(c.r * scale)),
    g: Math.min(255, Math.round(c.g * scale)),
    b: Math.min(255, Math.round(c.b * scale))
  };
  const lum = (out.r + out.g + out.b) / 3;
  if (lum < 90) out = mixToward(out, 255, 0.25);
  if (lum > 200) out = mixToward(out, 0, 0.2);
  return out;
}

function applyAppearance() { window.LuluneSettings?.applyLook(); }

function rgbToHsv({ r, g, b }) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const s = max === 0 ? 0 : d / max;
  return { h, s, v: max };
}
function hsvToRgb(h, s, v) {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let rp = 0, gp = 0, bp = 0;
  if (h < 60) { rp = c; gp = x; }
  else if (h < 120) { rp = x; gp = c; }
  else if (h < 180) { gp = c; bp = x; }
  else if (h < 240) { gp = x; bp = c; }
  else if (h < 300) { rp = x; bp = c; }
  else { rp = c; bp = x; }
  return {
    r: Math.round((rp + m) * 255),
    g: Math.round((gp + m) * 255),
    b: Math.round((bp + m) * 255)
  };
}

function updatePlatformBadge(platform) {
  const map = { win32: 'Windows', darwin: 'macOS', linux: 'Linux' };
  const label = map[platform] || platform || 'Unknown';
  ['#platform-badge', '#platform-badge-adv'].forEach((sel) => {
    const el = $(sel);
    if (el) el.textContent = label;
  });
  const hint = $('#platform-hint');
  if (hint) {
    if (platform === 'darwin') hint.textContent = 'macOS: allow Accessibility in Settings → Privacy.';
    else if (platform === 'linux') hint.textContent = 'Linux: X11 session recommended (Wayland may block clicks).';
    else hint.textContent = 'Windows: launch via Launch-Windows.bat if SmartScreen appears.';
  }
  const hkHint = $('#hotkey-platform-hint');
  if (hkHint) {
    if (platform === 'darwin') hkHint.textContent = 'macOS: Cmd+… (e.g. Cmd+1, Shift+F)';
    else if (platform === 'linux') hkHint.textContent = 'Linux: Ctrl+… (e.g. Ctrl+1, Shift+F)';
    else hkHint.textContent = 'Windows: Ctrl+… (e.g. Ctrl+1, Shift+F)';
  }
  const navHk = $('#nav-hotkey-platform-hint');
  if (navHk) {
    if (platform === 'darwin') navHk.textContent = 'Click a field then press a key or combo (e.g. Shift+F, Cmd+1).';
    else if (platform === 'linux') navHk.textContent = 'Click a field then press a key or combo (e.g. Shift+F, Ctrl+1).';
    else navHk.textContent = 'Click a field then press a key or combo (e.g. Shift+F, Ctrl+1).';
  }
}

function updateStartStopUI(clicking, paused) {
  const isOn = !!clicking;
  const isPaused = !!(paused || state.stats?.paused);
  const label = isOn ? tr('common.stop') : tr('common.start');
  let statusText;
  if (isOn && isPaused) statusText = tr('status.paused');
  else if (isOn) statusText = tr('status.clicking');
  else statusText = `${tr('status.ready')} — <b id="hotkey-display">${(state.settings.hotkey || 'F6').toUpperCase()}</b>`;
  const mainHkTaken = !isOn && (state.hotkeyFailed || []).some((k) => k.toLowerCase() === String(state.settings.hotkey || 'F6').toLowerCase());
  if (mainHkTaken) statusText = L(`<span class="warn">⚠ ${(state.settings.hotkey || 'F6').toUpperCase()} is used by another app — change the hotkey or use the button</span>`,
    `<span class="warn">⚠ ${(state.settings.hotkey || 'F6').toUpperCase()} est pris par une autre app — change le raccourci ou utilise le bouton</span>`);
  ['#start-stop-btn', '#start-stop-btn-adv'].forEach((sel) => {
    const btn = $(sel);
    if (!btn) return;
    btn.textContent = label;
    btn.classList.toggle('stop', isOn);
  });
  $$('.status-panel').forEach((p) => {
    p.classList.toggle('is-running', isOn && !isPaused);
    p.classList.toggle('is-paused', isOn && isPaused);
  });
  $('#app')?.classList.toggle('is-running', isOn && !isPaused);
  const big = $('#big-status');
  if (big) big.innerHTML = statusText;
  const bigAdv = $('#big-status-adv');
  if (bigAdv && mainHkTaken) bigAdv.innerHTML = statusText;
  else if (bigAdv) {
    bigAdv.innerHTML = (isOn && isPaused)
      ? tr('status.paused')
      : (isOn
        ? tr('status.clicking')
        : `${tr('status.ready')} — <b id="hotkey-display-adv">${(state.settings.hotkey || 'F6').toUpperCase()}</b>`);
  }
  updateActiveMouseLabel();
  updateCpsSourceBadge();
}

function updateActiveMouseLabel() {
  const map = { left: 'Left', middle: 'Middle', right: 'Right' };
  const btn = state.settings?.mouseButton || 'left';
  const el = $('#active-mouse-label');
  if (el) el.textContent = map[btn] || 'Left';
}

function syncSegment(containerId, value) {
  const c = $('#' + containerId);
  if (!c) return;
  c.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.val === String(value)));
}

function renderStatsChart() {
  const wrap = $('#stats-chart-wrap');
  const barsEl = $('#stats-chart-bars');
  const metaEl = $('#stats-chart-meta');
  if (!barsEl) return;
  const days = state.stats?.dailyClicks || [];
  if (!days.length || !days.some((d) => (d.clicks || 0) > 0)) {
    if (wrap) wrap.hidden = true;
    barsEl.innerHTML = '';
    if (metaEl) metaEl.textContent = '';
    return;
  }
  if (wrap) wrap.hidden = false;
  const max = Math.max(...days.map((d) => Number(d.clicks) || 0), 1);
  const last = days[days.length - 1];
  if (metaEl) {
    metaEl.textContent = last
      ? `${last.day} · ${(Number(last.clicks) || 0).toLocaleString()} clicks`
      : '';
  }
  barsEl.innerHTML = days.map((d) => {
    const clicks = Number(d.clicks) || 0;
    const pct = Math.max(4, Math.round((clicks / max) * 100));
    const title = `${d.day}: ${clicks}`;
    return `<div class="stats-bar" title="${title}" style="--h:${pct}%"></div>`;
  }).join('');
}

function applyHudVisibility() {
  const showCps = state.settings?.appearance?.showLiveCps !== false;
  $$('.live-cps-row, .live-cps-stat, #statusbar-cps-wrap').forEach((el) => {
    el.style.display = showCps ? '' : 'none';
  });
  document.body.classList.toggle('hide-live-cps', !showCps);
}

function updateStatsUI() {
  const s = state.stats || {};
  const clickEl = $('#stat-total-clicks');
  const prev = clickEl?.textContent;
  const next = (s.totalClicks || 0).toLocaleString();
  if (clickEl) {
    clickEl.textContent = next;
    if (prev && prev !== next) {
      clickEl.classList.remove('bump');
      void clickEl.offsetWidth;
      clickEl.classList.add('bump');
    }
  }
  const secs = Math.floor((s.totalClickingTimeMs || 0) / 1000);
  const timeEl = $('#stat-total-time');
  if (timeEl) timeEl.textContent = secs >= 60 ? `${Math.floor(secs / 60)}m ${secs % 60}s` : `${secs}s`;
  const sess = $('#stat-sessions');
  if (sess) sess.textContent = s.clickingSessions || 0;
  const live = Math.round(s.liveCps || 0);
  ['#live-cps', '#live-cps-adv', '#stat-live-cps', '#statusbar-livecps'].forEach((sel) => {
    const el = $(sel);
    if (el) el.textContent = String(live);
  });
  const clicksBar = $('#statusbar-clicks');
  if (clicksBar) clicksBar.textContent = s.totalClicks || 0;
  updateGoalsUI();
  applyHudVisibility();
  renderStatsChart();
}

const CPS_TEST_WINDOWS = [1, 5, 10, 15, 30, 60];
const cpsTest = {
  duration: 10,
  active: false,
  done: false,
  startAt: 0,
  clicks: 0,
  timestamps: [],
  raf: 0,
  endTimer: 0,
  source: 'idle' // idle | manual | auto
};

function fmtCps(n) {
  return (Math.round((Number(n) || 0) * 10) / 10).toFixed(1);
}

function cpsWindowLabel(sec) {
  return sec >= 60 ? '1 min' : `${sec} s`;
}

function countLocalClicksInWindow(seconds, now = Date.now()) {
  const cutoff = now - Math.max(1, seconds) * 1000;
  let n = 0;
  for (let i = cpsTest.timestamps.length - 1; i >= 0; i--) {
    if (cpsTest.timestamps[i] < cutoff) break;
    n++;
  }
  return n;
}

function renderCpsTestScores(map) {
  for (const s of CPS_TEST_WINDOWS) {
    const el = $(`#cps-test-${s}`);
    if (el) el.textContent = fmtCps(map?.[String(s)] ?? 0);
  }
}

function syncCpsTestScoresFromStats() {
  renderCpsTestScores(state.stats?.cpsWindows || {});
}

function updateCpsSourceBadge() {
  const badge = $('#cps-source-badge');
  const retry = $('#cps-test-retry');
  if (retry) retry.hidden = !cpsTest.done || cpsTest.active;

  let source = 'idle';
  let label = 'Source: —';
  if (cpsTest.active || cpsTest.done) {
    source = 'manual';
    label = cpsTest.active
      ? 'Source: manual clicks (test in progress)'
      : 'Source: manual clicks (last test)';
  } else if (state.stats?.clicking && !state.stats?.paused) {
    source = 'auto';
    label = 'Source: Autoclicker ON';
  } else if (state.stats?.clicking && state.stats?.paused) {
    source = 'auto';
    label = 'Source: Autoclicker paused';
  } else {
    source = 'idle';
    label = 'Source: Autoclicker OFF';
  }
  cpsTest.source = source;
  if (badge) {
    badge.dataset.source = source;
    badge.textContent = label;
  }
}

function updateCpsTestPadUI(now = Date.now()) {
  const title = $('#cps-test-pad-title');
  const meta = $('#cps-test-pad-meta');
  const score = $('#cps-test-pad-score');
  const pad = $('#cps-test-pad');
  if (!pad) return;
  pad.classList.toggle('is-running', cpsTest.active);
  pad.classList.toggle('is-done', cpsTest.done && !cpsTest.active);

  if (cpsTest.active) {
    const elapsed = Math.max(0, (now - cpsTest.startAt) / 1000);
    const left = Math.max(0, cpsTest.duration - elapsed);
    const cps = elapsed > 0 ? cpsTest.clicks / elapsed : 0;
    if (title) title.textContent = 'Test in progress…';
    if (meta) meta.textContent = `${left.toFixed(1)} s left · ${cpsTest.clicks} clicks`;
    if (score) score.textContent = `${fmtCps(cps)} CPS`;
  } else if (cpsTest.done) {
    const cps = cpsTest.duration > 0 ? cpsTest.clicks / cpsTest.duration : 0;
    if (title) title.textContent = 'Done';
    if (meta) meta.textContent = `${cpsTest.clicks} clicks in ${cpsWindowLabel(cpsTest.duration)}`;
    if (score) score.textContent = `${fmtCps(cps)} CPS`;
  } else {
    if (title) title.textContent = 'Click here';
    if (meta) meta.textContent = `Duration: ${cpsWindowLabel(cpsTest.duration)} · ready`;
    if (score) score.textContent = '0.0 CPS';
  }
  updateCpsSourceBadge();
}

function finishCpsTest() {
  if (!cpsTest.active) return;
  cpsTest.active = false;
  cpsTest.done = true;
  if (cpsTest.endTimer) { clearTimeout(cpsTest.endTimer); cpsTest.endTimer = 0; }
  if (cpsTest.raf) { cancelAnimationFrame(cpsTest.raf); cpsTest.raf = 0; }
  const map = {};
  for (const s of CPS_TEST_WINDOWS) {
    map[String(s)] = Math.round((countLocalClicksInWindow(s) / s) * 10) / 10;
  }
  renderCpsTestScores(map);
  updateCpsTestPadUI();
}

function tickCpsTest() {
  if (!cpsTest.active) return;
  const now = Date.now();
  const map = {};
  for (const s of CPS_TEST_WINDOWS) {
    map[String(s)] = Math.round((countLocalClicksInWindow(s, now) / s) * 10) / 10;
  }
  renderCpsTestScores(map);
  updateCpsTestPadUI(now);
  cpsTest.raf = requestAnimationFrame(tickCpsTest);
}

function startCpsTest(now = Date.now()) {
  cpsTest.active = true;
  cpsTest.done = false;
  cpsTest.startAt = now;
  cpsTest.clicks = 0;
  cpsTest.timestamps = [];
  if (cpsTest.endTimer) clearTimeout(cpsTest.endTimer);
  cpsTest.endTimer = setTimeout(finishCpsTest, cpsTest.duration * 1000);
  if (cpsTest.raf) cancelAnimationFrame(cpsTest.raf);
  cpsTest.raf = requestAnimationFrame(tickCpsTest);
  updateCpsTestPadUI(now);
}

function resetCpsTest() {
  if (cpsTest.endTimer) clearTimeout(cpsTest.endTimer);
  if (cpsTest.raf) cancelAnimationFrame(cpsTest.raf);
  cpsTest.active = false;
  cpsTest.done = false;
  cpsTest.startAt = 0;
  cpsTest.clicks = 0;
  cpsTest.timestamps = [];
  cpsTest.endTimer = 0;
  cpsTest.raf = 0;
  updateCpsTestPadUI();
  syncCpsTestScoresFromStats();
  updateCpsSourceBadge();
}

function retryCpsTest() {
  resetCpsTest();
  // Leave pad ready — next click starts; or auto-start empty ready state
  updateCpsTestPadUI();
}

function bindCpsTest() {
  const dur = $('#cps-test-duration');
  dur?.querySelectorAll('button[data-sec]').forEach((btn) => {
    btn.addEventListener('click', () => {
      cpsTest.duration = Number(btn.getAttribute('data-sec')) || 10;
      dur.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === btn));
      if (!cpsTest.active) {
        if (cpsTest.done) resetCpsTest();
        else updateCpsTestPadUI();
      }
    });
  });

  const pad = $('#cps-test-pad');
  pad?.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const now = Date.now();
    if (!cpsTest.active) startCpsTest(now);
    if (!cpsTest.active) return;
    cpsTest.clicks += 1;
    cpsTest.timestamps.push(now);
    const cutoff = now - 60000;
    while (cpsTest.timestamps.length && cpsTest.timestamps[0] < cutoff) cpsTest.timestamps.shift();
    pad.classList.remove('is-hit');
    void pad.offsetWidth;
    pad.classList.add('is-hit');
    updateCpsTestPadUI(now);
  });

  $('#cps-test-retry')?.addEventListener('click', () => retryCpsTest());
  $('#cps-test-reset')?.addEventListener('click', () => resetCpsTest());
  updateCpsTestPadUI();
  syncCpsTestScoresFromStats();
  updateCpsSourceBadge();
}

function updateGoalsUI() {
  const g = state.settings?.goals || {};
  const today = state.stats?.todayClicks ?? 0;
  const target = Math.max(1, Number(g.dailyClicks) || 10000);
  const pct = Math.min(100, Math.round((today / target) * 100));
  const bar = $('#goal-daily-bar');
  if (bar) bar.style.width = pct + '%';
  const label = $('#goal-daily-label');
  if (label) label.textContent = `${today} / ${target}`;
}

let confirmCpsResolver = null;
let startCountdown = null;
function cancelStartCountdown() {
  if (!startCountdown) return false;
  clearInterval(startCountdown);
  startCountdown = null;
  window.api.cancelStart?.();
  updateStartStopUI(false, false);
  return true;
}
async function startWithCountdown() {
  const DELAY = 0; // instant start (the engine never clicks on LuLune's own window)
  const r = await window.api.startClicking({ confirmed: true, delayMs: DELAY });
  if (!r || !r.countdownMs) { updateStartStopUI(r?.clicking, r?.paused); return; }
  const end = Date.now() + r.countdownMs;
  const tick = () => {
    const left = Math.max(0, Math.ceil((end - Date.now()) / 1000));
    const txt = L(`Starting in ${left}s — move your mouse to the target`, `Démarrage dans ${left}s — place ta souris sur la cible`);
    ['#big-status', '#big-status-adv'].forEach((s) => { const el = $(s); if (el) el.textContent = txt; });
    const mid = $('#statusbar-mid'); if (mid) mid.textContent = txt;
    ['#start-stop-btn', '#start-stop-btn-adv'].forEach((s) => { const b = $(s); if (b) { b.textContent = L('Cancel', 'Annuler'); b.classList.add('stop'); } });
    if (Date.now() >= end) { clearInterval(startCountdown); startCountdown = null; }
  };
  startCountdown = setInterval(tick, 200);
  tick();
}

async function requestStartOrToggle() {
  if (cancelStartCountdown()) return;
  const clicking = !!state.stats?.clicking;
  if (clicking) {
    const r = await window.api.toggleClicking();
    updateStartStopUI(r.clicking, r.paused);
    return;
  }
  await startWithCountdown();
}

function showPlatformWarning(w) {
  if (!w) return;
  const msg = {
    engine: L('Click engine could not load — reinstall LuLune (details in engine.log).', 'Le moteur de clic n\'a pas pu se charger — réinstalle LuLune (détails dans engine.log).'),
    wayland: L('Wayland session: clicks and global hotkeys need an X11 session (log out → "on Xorg").', 'Session Wayland : les clics et raccourcis globaux demandent une session X11 (déconnexion → « sur Xorg »).'),
    xwayland: L('Wayland session: clicks only work over X11/XWayland apps. Use an Xorg session for full support.', 'Session Wayland : les clics ne marchent que sur les apps X11/XWayland. Utilise une session Xorg pour tout faire marcher.'),
    'mac-accessibility': L('macOS: allow LuLune in System Settings → Privacy & Security → Accessibility, then restart it.', 'macOS : autorise LuLune dans Réglages Système → Confidentialité et sécurité → Accessibilité, puis relance-la.')
  }[w];
  if (!msg) return;
  const el = $('#platform-warning');
  el.textContent = '⚠ ' + msg;
  el.classList.remove('hidden');
  if (currentView === 'simple' && document.body.classList.contains('ui-compact')) switchView('simple');
}

// ---------- UPDATE BANNER (BlurAutoClicker style) ----------
function showBanner(html, primary, secondary) {
  const banner = $('#update-banner');
  if (!banner) return;
  $('#update-banner-text').innerHTML = html;
  const p = $('#update-download-btn'), c = $('#update-changes-btn');
  p.style.display = primary ? '' : 'none';
  c.style.display = secondary ? '' : 'none';
  if (primary) { p.textContent = primary.label; p.onclick = primary.onClick; p.disabled = !!primary.disabled; }
  if (secondary) { c.textContent = secondary.label; c.onclick = secondary.onClick; }
  $('#update-close-btn').onclick = () => { banner.classList.add('hidden'); if (currentView === 'simple') switchView('simple'); };
  const wasHidden = banner.classList.contains('hidden');
  banner.classList.remove('hidden');
  if (wasHidden && currentView === 'simple' && document.body.classList.contains('ui-compact')) switchView('simple');
}

let latestRelease = null;
function renderUpdateStatus(u) {
  const cur = state.version || '';
  if (!u) return;
  if (u.state === 'downloading') {
    showBanner(`<b>v${cur}</b> → <b class="accent-text">v${u.version || latestRelease?.latest || ''}</b> · ${L('downloading', 'téléchargement')} ${u.percent || 0}%`, null, null);
  } else if (u.state === 'ready') {
    showBanner(`<b class="accent-text">v${u.version}</b> ${L('is ready', 'est prête')}`,
      { label: L('Restart and update', 'Redémarrer et mettre à jour'), onClick: () => window.api.installUpdate() },
      latestRelease ? { label: L('Preview changes', 'Voir les changements'), onClick: () => window.api.openExternal(latestRelease.url) } : null);
  } else if (u.state === 'error' && latestRelease && !latestRelease.upToDate) {
    // self-update not possible here (portable zip, unsigned macOS…): manual download
    showBanner(`<b>v${latestRelease.current}</b> → <b class="accent-text">v${latestRelease.latest}</b>`,
      { label: L('Download', 'Télécharger'), onClick: () => window.api.openExternal(latestRelease.downloadUrl || latestRelease.url) },
      { label: L('Preview changes', 'Voir les changements'), onClick: () => window.api.openExternal(latestRelease.url) });
  }
}

async function checkForUpdateBanner() {
  window.api.onUpdateStatus?.((u) => renderUpdateStatus(u));
  latestRelease = await window.api.getLatestRelease?.();
  const u = await window.api.getUpdateStatus?.();
  if (u && u.state !== 'idle' && u.state !== 'none') { renderUpdateStatus(u); return; }
  // dev / unsupported builds: plain download banner
  if (latestRelease && !latestRelease.error && !latestRelease.upToDate && !(u && u.managed)) {
    renderUpdateStatus({ state: 'error' });
  }
}

// ---------- NAV ----------
function bindNav() {
  const map = {
    'nav-settings': 'settings',
    'nav-macros': 'macros',
    'nav-advanced': 'advanced',
    'nav-zones': 'zones',
    'nav-points': 'points',
    'nav-cpstest': 'cpstest'
  };
  Object.entries(map).forEach(([btnId, view]) => {
    $('#' + btnId)?.addEventListener('click', () => {
      const compact = document.body.classList.contains('ui-compact');
      switchView(view === 'advanced' && compact ? 'simple' : view);
    });
  });
  switchView(document.body.classList.contains('ui-compact') ? 'simple' : 'advanced');
  document.addEventListener('keydown', (e) => {
    const kb = state.settings.keybinds;
    if (!kb) return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (document.querySelector('.capturing')) return;
    if (eventMatchesBinding(e, kb.simple)) { e.preventDefault(); switchView('simple'); }
    else if (eventMatchesBinding(e, kb.advanced)) { e.preventDefault(); switchView('advanced'); }
    else if (eventMatchesBinding(e, kb.zones)) { e.preventDefault(); switchView('zones'); }
    else if (eventMatchesBinding(e, kb.clickPoints)) { e.preventDefault(); switchView('points'); }
    else if (eventMatchesBinding(e, kb.settings)) { e.preventDefault(); switchView('settings'); }
  });
}
function switchView(view) {
  $$('.view').forEach(v => v.classList.remove('active'));
  const el = document.getElementById('view-' + view);
  if (el) {
    el.classList.remove('active');
    void el.offsetWidth;
    el.classList.add('active');
  }
  $$('#titlebar-left .icon-btn').forEach(b => b.classList.remove('active-nav'));
  const navMap = {
    settings: 'nav-settings',
    macros: 'nav-macros',
    advanced: 'nav-advanced',
    zones: 'nav-zones',
    points: 'nav-points',
    cpstest: 'nav-cpstest'
  };
  if (view === 'simple') $('#nav-advanced')?.classList.add('active-nav');
  if (navMap[view]) $('#' + navMap[view])?.classList.add('active-nav');
  currentView = view;
  if (document.body.classList.contains('ui-compact') && view === 'simple') {
    // BlurAutoClicker-style compact bar
    requestAnimationFrame(() => window.api.setWindowMode?.('mini', view, miniHeight()));
    return;
  }
  // AutoClick (souris) = fenêtre compacte ; le reste = plus large
  const compact = view === 'advanced' || view === 'simple';
  window.api.setWindowMode?.(compact ? 'compact' : 'full', view);
}

function bindTitlebar() {
  $('#min-btn').addEventListener('click', () => window.api.winMinimize());
  $('#close-btn').addEventListener('click', () => window.api.winClose());
  $('#compact-btn')?.addEventListener('click', () => {
    const next = document.body.classList.contains('ui-compact') ? 'normal' : 'compact';
    applyUiMode(next);
      pushSettings({ appearance: { ...state.settings.appearance, uiMode: next } });
  });
  let pinned = false;
  $('#pin-btn').addEventListener('click', () => { pinned = !pinned; window.api.winPin(pinned); $('#pin-btn').classList.toggle('active-nav', pinned); });
}

function bindDropdown(btnId, menuId, onSelect) {
  const btn = $('#' + btnId), menu = $('#' + menuId);
  btn.addEventListener('click', (e) => { e.stopPropagation(); $$('.dropdown-menu').forEach(m => m !== menu && m.classList.remove('show')); menu.classList.toggle('show'); });
  menu.querySelectorAll('div').forEach(item => {
    item.addEventListener('click', () => {
      const val = item.dataset.val;
      btn.textContent = item.textContent + ' ▾';
      menu.classList.remove('show');
      onSelect(val);
    });
  });
  document.addEventListener('click', () => menu.classList.remove('show'));
}

function bindSegmented(containerId, onSelect) {
  const c = $('#' + containerId);
  if (!c) return;
  c.querySelectorAll('button').forEach(btn => {
    btn.addEventListener('click', () => {
      c.querySelectorAll('button').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      onSelect(btn.dataset.val);
    });
  });
}

function pushCps(val) {
  const cps = Math.max(1, Number(val) || 1);
  return pushSettings({ cps, rateMode: 'rate' });
}

async function pushSettings(partial) {
  state.settings = await window.api.updateSettings(partial);
  updateStartStopUI(state.stats.clicking, state.stats.paused);
  if (partial.hotkey != null) {
    const hk = (state.settings.hotkey || '').toUpperCase();
    if ($('#hotkey-input')) $('#hotkey-input').value = state.settings.hotkey;
    if ($('#adv-hotkey-input')) $('#adv-hotkey-input').value = state.settings.hotkey;
    if ($('#hotkey-display')) $('#hotkey-display').textContent = hk;
    if ($('#hotkey-display-adv')) $('#hotkey-display-adv').textContent = hk;
  }
  if (partial.appearance) {
    if (partial.appearance.theme) applyTheme(state.settings.appearance.theme);
    if (partial.appearance.uiMode) applyUiMode(state.settings.appearance.uiMode);
    applyAppearance();
  }
  if (partial.language != null) {
    applyLanguage();
    updateStartStopUI(state.stats?.clicking, state.stats?.paused);
  }
  if (partial.goals) updateGoalsUI();
}

// ---------- SIMPLE ----------
function bindSimple() {
  $('#cps-input').addEventListener('input', (e) => pushCps(e.target.value));
  $('#cps-input').addEventListener('change', (e) => pushCps(e.target.value));
  $('#hotkey-input').addEventListener('change', (e) => pushSettings({ hotkey: e.target.value }));
  $('#hotkey-capture-btn')?.addEventListener('click', () => {
    captureNextKey('#hotkey-input', (combo) => pushSettings({ hotkey: combo }));
  });
  bindDropdown('rate-unit-btn', 'rate-unit-menu', (v) => pushSettings({ rateUnit: v }));
  bindDropdown('rate-mode-btn', 'rate-mode-menu', (v) => pushSettings({ rateMode: v }));
  bindDropdown('hotkey-mode-btn', 'hotkey-mode-menu', (v) => pushSettings({ hotkeyMode: v }));
  bindSegmented('mouse-btn-segment', async (v) => {
    await pushSettings({ mouseButton: v });
    syncSegment('adv-mouse-segment', v);
    updateActiveMouseLabel();
  });
  bindSegmented('max-cps-segment', (v) => pushSettings({ maxCps: Number(v) }));
  $('#duty-cycle-input').addEventListener('change', (e) => pushSettings({ dutyCycle: Number(e.target.value) }));
  $('#speed-random-input').addEventListener('change', (e) => pushSettings({ speedRandomization: { ...state.settings.speedRandomization, percent: Number(e.target.value), enabled: Number(e.target.value) > 0 } }));
  $('#clicker-type-btn').addEventListener('click', () => { $('#clicker-type-btn').classList.add('active'); $('#clicker-type-kb-btn').classList.remove('active'); document.body.classList.remove('kb-mode'); pushSettings({ clickerType: 'mouse' }); });
  $('#clicker-type-kb-btn').addEventListener('click', () => { $('#clicker-type-kb-btn').classList.add('active'); $('#clicker-type-btn').classList.remove('active'); document.body.classList.add('kb-mode'); pushSettings({ clickerType: 'keyboard' }); });
  // key to spam in keyboard mode (no modifiers: a single key)
  $('#kb-key-input').addEventListener('click', () => {
    captureNextKey('#kb-key-input', (combo) => {
      const key = String(combo).split('+').pop().trim().toLowerCase();
      $('#kb-key-input').value = key;
      pushSettings({ keyboardKey: key });
    });
  });
  $('#start-stop-btn').addEventListener('click', () => requestStartOrToggle());
  $('#start-stop-btn-adv')?.addEventListener('click', () => requestStartOrToggle());
}

// ---------- ADVANCED ----------
function bindAdvanced() {
  $('#adv-cps-input').addEventListener('input', (e) => { pushCps(e.target.value); syncAdvIntervalDisplay(); });
  $('#adv-cps-input').addEventListener('change', (e) => { pushCps(e.target.value); syncAdvIntervalDisplay(); });
  bindSegmented('adv-limits-toggle', (v) => pushSettings({ limits: { ...state.settings.limits, enabled: v === 'on' } }));
  bindSegmented('adv-limits-mode', (v) => pushSettings({ limits: { ...state.settings.limits, mode: v } }));
  $('#adv-limits-value').addEventListener('change', (e) => {
    const mode = state.settings.limits.mode;
    pushSettings({ limits: { ...state.settings.limits, [mode === 'click' ? 'clicks' : 'timeSeconds']: Number(e.target.value) } });
  });
  bindSegmented('adv-duty-mode', () => {});
  $('#adv-duty-input').addEventListener('change', (e) => pushSettings({ dutyCycle: Number(e.target.value) }));
  bindSegmented('adv-randspeed-toggle', (v) => pushSettings({ speedRandomization: { ...state.settings.speedRandomization, enabled: v === 'on' } }));
  $('#adv-randspeed-input').addEventListener('change', (e) => pushSettings({ speedRandomization: { ...state.settings.speedRandomization, percent: Number(e.target.value) } }));
  bindSegmented('adv-dblclick', (v) => pushSettings({ doubleClick: v === 'on' }));
  bindSegmented('adv-mouse-segment', async (v) => {
    await pushSettings({ mouseButton: v });
    syncSegment('mouse-btn-segment', v);
    updateActiveMouseLabel();
  });
  $('#adv-hotkey-input').addEventListener('change', (e) => pushSettings({ hotkey: e.target.value }));
  $('#adv-edit-hotkey').addEventListener('click', () => {
    captureNextKey('#adv-hotkey-input', (combo) => pushSettings({ hotkey: combo }));
  });
  $('#adv-hkmode-toggle')?.addEventListener('click', () => {
    $('#adv-hkmode-toggle').classList.add('active');
    $('#adv-hkmode-hold')?.classList.remove('active');
    pushSettings({ hotkeyMode: 'toggle' });
  });
  $('#adv-hkmode-hold')?.addEventListener('click', () => {
    $('#adv-hkmode-hold').classList.add('active');
    $('#adv-hkmode-toggle')?.classList.remove('active');
    pushSettings({ hotkeyMode: 'hold' });
  });
}
function syncAdvIntervalDisplay() {
  const cps = state.settings.cps || 60;
  const el = $('#adv-interval-display');
  if (el) el.textContent = `${Math.round(1000 / cps)}ms interval`;
}

function keyTokenFromEvent(e) {
  const code = e.code || '';
  if (code.startsWith('Key') && code.length === 4) return code.slice(3).toLowerCase();
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad') && code.length > 6) {
    const n = code.slice(6).toLowerCase();
    if (/^\d$/.test(n)) return n;
  }
  if (/^F([1-9]|1[0-2])$/i.test(e.key)) return e.key.toUpperCase();
  const special = {
    ' ': 'space', Space: 'space',
    Escape: 'escape', Esc: 'escape',
    Tab: 'tab', Enter: 'enter',
    Backspace: 'backspace', Delete: 'delete',
    ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
    Home: 'home', End: 'end', PageUp: 'pageup', PageDown: 'pagedown', Insert: 'insert'
  };
  if (special[e.key]) return special[e.key];
  if (e.key && e.key.length === 1) return e.key.toLowerCase();
  return null;
}

function formatHotkeyFromEvent(e) {
  const key = keyTokenFromEvent(e);
  if (!key) return null;
  const parts = [];
  if (e.ctrlKey) parts.push('Ctrl');
  if (e.metaKey) parts.push('Cmd');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  const displayKey = /^f\d{1,2}$/i.test(key) ? key.toUpperCase() : (key.length === 1 ? key.toUpperCase() : key);
  parts.push(displayKey);
  return parts.join('+');
}

function parseBinding(str) {
  const parts = String(str || '').toLowerCase().split(/[+\-]/).map(s => s.trim()).filter(Boolean);
  const mods = new Set(parts.filter(p => ['ctrl', 'control', 'alt', 'option', 'shift', 'cmd', 'meta', 'command', 'super'].includes(p)));
  const key = parts.find(p => !mods.has(p)) || null;
  return {
    ctrl: mods.has('ctrl') || mods.has('control'),
    alt: mods.has('alt') || mods.has('option'),
    shift: mods.has('shift'),
    meta: mods.has('cmd') || mods.has('meta') || mods.has('command') || mods.has('super'),
    key
  };
}

function eventMatchesBinding(e, bindingStr) {
  const b = parseBinding(bindingStr);
  if (!b.key) return false;
  if (!!b.ctrl !== !!e.ctrlKey) return false;
  if (!!b.alt !== !!e.altKey) return false;
  if (!!b.shift !== !!e.shiftKey) return false;
  if (!!b.meta !== !!e.metaKey) return false;
  const ek = keyTokenFromEvent(e);
  if (!ek) return false;
  return ek.toLowerCase() === b.key.toLowerCase();
}

function captureNextKey(inputSel, onDone) {
  const input = typeof inputSel === 'string' ? $(inputSel) : inputSel;
  if (!input) return;
  const prev = input.value;
  input.value = 'Press a key…';
  input.classList.add('capturing');
  // Coupe F6 / panic / pause / macros le temps de choisir la nouvelle touche
  window.api.setHotkeyCapture?.(true);
  const finish = (combo) => {
    input.classList.remove('capturing');
    document.removeEventListener('keydown', handler, true);
    window.api.setHotkeyCapture?.(false);
    if (combo) {
      input.value = combo;
      if (typeof onDone === 'function') onDone(combo);
      else input.dispatchEvent(new Event('change'));
    } else {
      input.value = prev || '';
    }
  };
  const handler = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      finish(null);
      return;
    }
    if (['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    const combo = formatHotkeyFromEvent(e);
    if (!combo) return;
    finish(combo);
  };
  document.addEventListener('keydown', handler, true);
}

// ---------- ZONES ----------
function bindZones() {
  bindSegmented('corner-stop-toggle', (v) => pushSettings({ stopZones: { cornerStop: { ...state.settings.stopZones.cornerStop, enabled: v === 'on' } } }));
  bindSegmented('edge-stop-toggle', (v) => pushSettings({ stopZones: { edgeStop: { ...state.settings.stopZones.edgeStop, enabled: v === 'on' } } }));
  bindSegmented('custom-zones-toggle', (v) => pushSettings({ stopZones: { customZones: { ...state.settings.stopZones.customZones, enabled: v === 'on' } } }));
  $$('.corner-input').forEach(inp => inp.addEventListener('change', saveCornerSizes));
  $$('.edge-input').forEach(inp => inp.addEventListener('change', saveEdgeSizes));
  $('#add-zone-btn')?.addEventListener('click', async () => {
    const r = await window.api.drawZone();
    if (r?.ok) {
      state.settings = r.settings;
      renderCustomZones();
      syncSegment('custom-zones-toggle', 'on');
      $('#statusbar-mid').textContent = 'Custom zone added';
    }
  });
}
function saveCornerSizes() {
  const sizes = $$('.corner-input').map(i => Number(i.value));
  pushSettings({ stopZones: { cornerStop: { ...state.settings.stopZones.cornerStop, sizes } } });
}
function saveEdgeSizes() {
  const sizes = $$('.edge-input').map(i => Number(i.value));
  pushSettings({ stopZones: { edgeStop: { ...state.settings.stopZones.edgeStop, sizes } } });
}
function renderCustomZones() {
  const list = $('#custom-zones-list');
  const empty = $('#zones-empty-hint');
  const zones = state.settings?.stopZones?.customZones?.zones || [];
  if (!list) return;
  if (!zones.length) {
    list.innerHTML = '';
    if (empty) empty.style.display = '';
    return;
  }
  if (empty) empty.style.display = 'none';
  list.innerHTML = zones.map((z, i) => `
    <div class="zone-item">
      <span>${z.name || 'Zone'} · ${z.w}×${z.h} @ ${z.x},${z.y}</span>
      <button type="button" data-i="${i}">✕</button>
    </div>`).join('');
  list.querySelectorAll('button').forEach((b) => b.addEventListener('click', async () => {
    const next = zones.filter((_, idx) => idx !== Number(b.dataset.i));
    await pushSettings({ stopZones: { customZones: { ...state.settings.stopZones.customZones, zones: next, enabled: next.length > 0 } } });
    renderCustomZones();
  }));
}

// ---------- CLICK POINTS ----------
let picking = false;
function bindPoints() {
  bindSegmented('click-points-toggle', (v) => pushSettings({ clickPoints: { ...state.settings.clickPoints, enabled: v === 'on' } }));
  bindSegmented('points-stop-complete', (v) => pushSettings({ clickPoints: { ...state.settings.clickPoints, stopWhenComplete: v === 'on' } }));
  $('#start-picking-btn').addEventListener('click', async () => {
    picking = !picking;
    $('#start-picking-btn').textContent = picking ? 'Right-click to add (Esc to stop)' : 'Start picking';
    if (picking) armPicking();
  });
}
async function armPicking() {
  const onContext = async (e) => {
    if (!picking) { document.removeEventListener('contextmenu', onContext); return; }
    e.preventDefault();
    const pos = await window.api.getCursorPos();
    const points = [...state.settings.clickPoints.points, { x: pos.x, y: pos.y, clicks: state.settings.clickPointsDefaults.clicks, radius: state.settings.clickPointsDefaults.radius }];
    await pushSettings({ clickPoints: { ...state.settings.clickPoints, points } });
    renderPoints();
  };
  document.addEventListener('contextmenu', onContext);
  document.addEventListener('keydown', function esc(e) {
    if (e.key === 'Escape') { picking = false; $('#start-picking-btn').textContent = 'Start picking'; document.removeEventListener('keydown', esc); }
  });
}
function renderPoints() {
  const list = $('#points-list');
  const pts = state.settings.clickPoints?.points || [];
  if (!list) return;
  if (!pts.length) { list.innerHTML = '<div class="empty-hint">No click points yet.</div>'; return; }
  list.innerHTML = pts.map((p, i) => `<div class="point-item"><span>Point ${i + 1}: (${p.x}, ${p.y})</span><button data-i="${i}">✕</button></div>`).join('');
  list.querySelectorAll('button').forEach(b => b.addEventListener('click', async () => {
    const points = state.settings.clickPoints.points.filter((_, idx) => idx !== Number(b.dataset.i));
    await pushSettings({ clickPoints: { ...state.settings.clickPoints, points } });
    renderPoints();
  }));
}

// ---------- MACROS ----------
function bindMacrosUI() {
  $('#record-macro-btn')?.addEventListener('click', toggleRecording);
  $('#save-macro-btn')?.addEventListener('click', saveMacro);
  $('#macro-new-btn')?.addEventListener('click', async () => {
    if (recording) await window.api.macroStopRecording();
    recording = false;
    editingMacroId = null;
    recordedSteps = [];
    await window.api.macroClearSteps();
    $('#macro-name-input').value = '';
    $('#macro-hotkey-input').value = '';
    updateMacroRecordingUI();
    updateMacroPreview();
    $('#statusbar-mid').textContent = 'New macro';
  });
  $('#macro-edit-hotkey')?.addEventListener('click', () => {
    captureNextKey('#macro-hotkey-input', (combo) => { $('#macro-hotkey-input').value = combo; });
  });
  const syncFromApi = (r) => {
    recordedSteps = r?.steps || [];
    recording = !!r?.recording;
    updateMacroRecordingUI();
    updateMacroPreview();
  };
  $('#macro-add-click-btn')?.addEventListener('click', async () => {
    syncFromApi(await window.api.macroAddClick('left'));
  });
  $('#macro-add-right-btn')?.addEventListener('click', async () => {
    syncFromApi(await window.api.macroAddClick('right'));
  });
  $('#macro-add-delay-btn')?.addEventListener('click', async () => {
    syncFromApi(await window.api.macroAddDelay(200));
  });
  $('#macro-clear-btn')?.addEventListener('click', async () => {
    syncFromApi(await window.api.macroClearSteps());
  });
  $('#macro-add-key-btn')?.addEventListener('click', async () => {
    const key = $('#macro-key-input').value.trim();
    if (!key) {
      $('#statusbar-mid').textContent = 'Type a key (e.g. a or enter)';
      return;
    }
    syncFromApi(await window.api.macroAddKey(key));
    $('#macro-key-input').value = '';
  });
  $('#macro-key-input')?.addEventListener('keydown', async (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    $('#macro-add-key-btn')?.click();
  });
  $('#macro-add-sequence-btn')?.addEventListener('click', async () => {
    const seq = $('#macro-sequence-input')?.value.trim();
    if (!seq) {
      $('#statusbar-mid').textContent = 'E.g. a b enter  (several keys)';
      return;
    }
    syncFromApi(await window.api.macroAddSequence(seq));
    $('#macro-sequence-input').value = '';
  });
  $('#macro-sequence-input')?.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    $('#macro-add-sequence-btn')?.click();
  });
  $('#macro-import-share-btn')?.addEventListener('click', async () => {
    const r = await window.api.macroShareDecode();
    if (r?.ok) {
      state.macros = r.macros;
      renderMacros();
      $('#statusbar-mid').textContent = `Macro imported: ${r.macro?.name || ''}`;
    } else {
      $('#statusbar-mid').textContent = `Base64 import failed: ${r?.error || 'error'}`;
    }
  });
  $('#export-macros-btn')?.addEventListener('click', async () => {
    const r = await window.api.exportMacros();
    if (r?.ok) $('#statusbar-mid').textContent = 'Macros exported';
  });
  $('#import-macros-btn')?.addEventListener('click', async () => {
    const r = await window.api.importMacros();
    if (r?.ok) {
      state.macros = r.macros;
      renderMacros();
      $('#statusbar-mid').textContent = `Macros imported (+${r.added || 0})`;
    }
  });
}

async function toggleRecording() {
  if (!recording) {
    editingMacroId = null;
    const r = await window.api.macroStartRecording();
    recording = true;
    recordedSteps = r.steps || [];
  } else {
    const r = await window.api.macroStopRecording();
    recording = false;
    recordedSteps = r.steps || [];
  }
  updateMacroRecordingUI();
  updateMacroPreview();
}

function updateMacroRecordingUI() {
  const btn = $('#record-macro-btn');
  if (!btn) return;
  if (recording) {
    btn.textContent = '■ Stop Rec (F9)';
    btn.classList.add('recording');
  } else {
    btn.textContent = '● Rec (F8)';
    btn.classList.remove('recording');
  }
}

function updateMacroPreview() {
  const steps = recordedSteps || [];
  const actions = steps.filter(s => s.type !== 'delay');
  const preview = $('#macro-steps-preview');
  if (preview) {
    preview.textContent = actions.length
      ? `${actions.length} step(s) ready — Save to keep them`
      : 'No steps — + Click, + Key, or + Keys (e.g. a b enter).';
  }
  const list = $('#macro-steps-list');
  if (!list) return;
  if (!steps.length) { list.innerHTML = ''; return; }
  list.innerHTML = steps.slice(0, 40).map((s) => {
    if (s.type === 'delay') return `<div class="macro-step-item"><span>Delay</span><b>${s.ms}ms</b></div>`;
    if (s.type === 'click') return `<div class="macro-step-item"><span>Click ${s.button || 'left'}</span><b>${s.x}, ${s.y}</b></div>`;
    if (s.type === 'key') return `<div class="macro-step-item"><span>Key</span><b>${s.key}</b></div>`;
    if (s.type === 'sequence') return `<div class="macro-step-item"><span>Keys</span><b>${(s.keys || []).join(' → ')}</b></div>`;
    return `<div class="macro-step-item"><span>${s.type}</span><b>…</b></div>`;
  }).join('');
}

async function saveMacro() {
  if (recording) {
    const r = await window.api.macroStopRecording();
    recording = false;
    recordedSteps = r.steps || recordedSteps;
    updateMacroRecordingUI();
  }
  // Sync draft to main in case we edited without recording mode
  await window.api.macroSetSteps?.(recordedSteps);
  const name = $('#macro-name-input').value.trim() || `Macro ${state.macros.length + 1}`;
  const hotkey = $('#macro-hotkey-input').value.trim();
  if (!recordedSteps.length) {
    $('#macro-steps-preview').textContent = 'Add at least one step (+ Click or + Keys) before saving.';
    return;
  }
  if (!hotkey) {
    $('#statusbar-mid').textContent = 'Tip: capture a hotkey, or use ▶ in the list';
  }
  const macro = { id: editingMacroId || ('m_' + Date.now()), name, hotkey, steps: recordedSteps };
  state.macros = await window.api.saveMacro(macro);
  editingMacroId = null;
  renderMacros();
  $('#macro-name-input').value = '';
  $('#macro-hotkey-input').value = '';
  recordedSteps = [];
  await window.api.macroClearSteps();
  updateMacroPreview();
  $('#statusbar-mid').textContent = `Macro saved: ${name}${hotkey ? ' · ' + hotkey : ''}`;
}

function renderMacros() {
  const list = $('#macros-list');
  if (!list) return;
  if (!state.macros.length) { list.innerHTML = '<div class="empty-hint">No saved macros.</div>'; return; }
  list.innerHTML = state.macros.map(m => `
    <div class="preset-card">
      <div class="preset-top"><b>${m.name}</b><span class="preset-date">${m.hotkey || 'no hotkey'}</span></div>
      <div class="hint">${(m.steps || []).filter(s => s.type !== 'delay').length} step(s)</div>
      <div class="preset-actions">
        <button class="apply" data-act="run" data-id="${m.id}">▶ Play</button>
        <button data-act="edit" data-id="${m.id}">Edit</button>
        <button data-act="share" data-id="${m.id}">Share</button>
        <button class="delete" data-act="del" data-id="${m.id}">Delete</button>
      </div>
    </div>`).join('');
  list.querySelectorAll('button').forEach(b => b.addEventListener('click', async () => {
    const id = b.dataset.id, act = b.dataset.act;
    if (act === 'run') {
      const macro = state.macros.find((x) => x.id === id);
      $('#statusbar-mid').textContent = 'Running macro…';
      const ok = await window.api.runMacro(id);
      $('#statusbar-mid').textContent = ok ? `Macro played: ${macro?.name || ''}` : 'Macro failed — check steps / engine';
    }
    if (act === 'del') { state.macros = await window.api.deleteMacro(id); renderMacros(); }
    if (act === 'share') {
      const r = await window.api.macroShareEncode(id);
      $('#statusbar-mid').textContent = r?.ok ? 'Macro copied (base64)' : (r?.error || 'Share failed');
    }
    if (act === 'edit') {
      const m = state.macros.find(x => x.id === id);
      if (!m) return;
      if (recording) {
        await window.api.macroStopRecording();
        recording = false;
        updateMacroRecordingUI();
      }
      $('#macro-name-input').value = m.name;
      $('#macro-hotkey-input').value = m.hotkey || '';
      recordedSteps = [...(m.steps || [])];
      editingMacroId = id;
      await window.api.macroSetSteps?.(recordedSteps);
      updateMacroPreview();
      $('#statusbar-mid').textContent = `Editing: ${m.name}`;
    }
  }));
}

function enhanceNumberInputs() {
  $$('input[type="number"]').forEach((input) => {
    if (input.closest('.num-stepper') || input.dataset.enhanced === '1') return;
    input.dataset.enhanced = '1';
  });
}

// ---------- SETTINGS TABS ----------
// ---------- BEHAVIOR / APPEARANCE / KEYBINDS ----------
// ---------- ENGINE / SLOTS ----------
// ---------- MAINTENANCE ----------
// ---------- PRESETS ----------
function renderPresets() { window.LuluneSettings?.renderPresets(); }

// ---------- APPLY SETTINGS TO UI ----------
function applySettingsToUI() {
  const s = state.settings;
  if (!s) return;
  if ($('#cps-input')) $('#cps-input').value = s.cps;
  if ($('#adv-cps-input')) $('#adv-cps-input').value = s.cps;
  if ($('#hotkey-input')) $('#hotkey-input').value = s.hotkey;
  if ($('#adv-hotkey-input')) $('#adv-hotkey-input').value = s.hotkey;
  if ($('#hotkey-display')) $('#hotkey-display').textContent = (s.hotkey || 'F6').toUpperCase();
  if ($('#duty-cycle-input')) $('#duty-cycle-input').value = s.dutyCycle;
  if ($('#adv-duty-input')) $('#adv-duty-input').value = s.dutyCycle;
  if ($('#speed-random-input')) $('#speed-random-input').value = s.speedRandomization?.percent || 0;
  if ($('#adv-randspeed-input')) $('#adv-randspeed-input').value = s.speedRandomization?.percent || 0;
  syncAdvIntervalDisplay();
  applyHudVisibility();
  renderPoints();
  renderCustomZones();
  updateStatsUI();
  applyUiMode(s.appearance?.uiMode || 'compact');
  document.body.classList.toggle('kb-mode', s.clickerType === 'keyboard');
  if (document.querySelector('#kb-key-input')) $('#kb-key-input').value = s.keyboardKey || 'space';

  syncSegment('max-cps-segment', s.maxCps);
  syncSegment('mouse-btn-segment', s.mouseButton || 'left');
  syncSegment('adv-mouse-segment', s.mouseButton || 'left');
  syncSegment('adv-dblclick', s.doubleClick ? 'on' : 'off');
  syncSegment('adv-randspeed-toggle', s.speedRandomization?.enabled ? 'on' : 'off');
  syncSegment('custom-zones-toggle', s.stopZones?.customZones?.enabled ? 'on' : 'off');
  syncSegment('corner-stop-toggle', s.stopZones?.cornerStop?.enabled ? 'on' : 'off');
  syncSegment('edge-stop-toggle', s.stopZones?.edgeStop?.enabled ? 'on' : 'off');

  if (s.hotkeyMode === 'hold') {
    $('#adv-hkmode-hold')?.classList.add('active');
    $('#adv-hkmode-toggle')?.classList.remove('active');
  } else {
    $('#adv-hkmode-toggle')?.classList.add('active');
    $('#adv-hkmode-hold')?.classList.remove('active');
  }

  updateActiveMouseLabel();
  updateStartStopUI(!!state.stats?.clicking, !!state.stats?.paused);
  applyLanguage();
  window.LuluneSettings?.refresh();
}

init();
