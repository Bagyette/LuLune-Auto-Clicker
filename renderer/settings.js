/* Settings view (Blur-style): every control with data-set="path" is bound to that settings path. */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const api = () => window.api;
  const S = () => api().getSettings();
  const get = (path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), S());
  const fr = () => S()?.language === 'fr';
  const L = (en, frs) => (fr() ? frs : en);
  let state = null;

  function partialFor(path, val) {
    const parts = path.split('.');
    const out = {};
    let cur = out;
    parts.forEach((p, i) => { if (i === parts.length - 1) cur[p] = val; else cur = cur[p] = {}; });
    // nested objects deeper than one level (sounds.enable.volume, stopZones.x.enabled) need their siblings
    if (parts.length > 2) {
      const top = parts[0];
      out[top] = deepMerge(JSON.parse(JSON.stringify(S()[top] || {})), out[top]);
    }
    return out;
  }
  function deepMerge(a, b) {
    for (const [k, v] of Object.entries(b)) a[k] = v && typeof v === 'object' && !Array.isArray(v) ? deepMerge(a[k] || {}, v) : v;
    return a;
  }

  async function set(path, val) {
    await api().updateSettings(partialFor(path, val));
    afterChange(path);
  }
  window.LuluneSet = set;

  function afterChange(path) {
    if (path === 'language') { applyLanguage(); window.applyLanguage?.(); }
    if (path.startsWith('appearance') || path.startsWith('seasonal')) applyLook();
    if (path === 'appearance.uiMode') window.applyUiMode?.(get('appearance.uiMode'));
    if (path.startsWith('processList')) renderProcessWarn();
    if (path === 'startup.runAsAdmin' && get(path) && !state.isAdmin) {
      api().relaunchAsAdmin().then((ok) => { if (!ok) toast(L('Administrator restart was cancelled.', 'Redémarrage en administrateur annulé.')); });
    }
    if (path.startsWith('sounds')) renderSounds();
    if (path.startsWith('appearance.status') || path === 'activePreset') renderStatusBar();
    try { window.applySettingsToUI?.(); } catch (_) {}
    refresh();
  }

  // ---------------------------------------------------------------- binding
  function fmtOut(el, v) {
    const unit = el.dataset.unit ?? '%';
    el.textContent = `${v}${unit}`;
  }
  function refresh() {
    for (const el of $$('[data-set]')) {
      const v = get(el.dataset.set);
      if (el.classList.contains('seg')) {
        $$('button', el).forEach((b) => b.classList.toggle('active', String(b.dataset.val) === String(v)));
      } else if (el.type === 'checkbox') el.checked = !!v;
      else if (el.type === 'color') el.value = /^#[0-9a-f]{6}$/i.test(v || '') ? v : '#8b7cf6';
      else if (document.activeElement !== el) el.value = v ?? '';
      if (el.type === 'range') { const o = $(`output[data-out="${el.dataset.set}"]`); if (o) fmtOut(o, el.value); }
    }
    for (const b of $$('[data-hotkey]')) {
      const v = get(b.dataset.hotkey);
      if (b.classList.contains('capturing')) continue;
      b.textContent = v ? String(v).replace(/^digit/i, '') : L('Select key', 'Choisir une touche');
      b.classList.toggle('empty', !v);
    }
    const acc = get('appearance.customAccent') || '#8b7cf6';
    if ($('#accent-hex')) $('#accent-hex').textContent = acc.toUpperCase();
    if ($('#scale-val')) $('#scale-val').textContent = `${get('appearance.scale') || 100}%`;
    if ($('#ind-custom-chip')) $('#ind-custom-chip').hidden = get('indicator.color') !== 'custom';
    if ($('#bg-path')) $('#bg-path').value = get('appearance.backgroundImage') || '';
    const pc = S().pixelClick || {};
    if ($('#px-swatch')) $('#px-swatch').style.background = `rgb(${pc.r || 0},${pc.g || 0},${pc.b || 0})`;
    renderProcessWarn();
    renderSounds();
  }

  function bind() {
    for (const el of $$('[data-set]')) {
      const path = el.dataset.set;
      if (el.classList.contains('seg')) {
        el.addEventListener('click', (e) => {
          const b = e.target.closest('button[data-val]');
          if (b) set(path, b.dataset.val);
        });
      } else if (el.type === 'checkbox') {
        el.addEventListener('change', () => set(path, el.checked));
      } else if (el.type === 'range') {
        el.addEventListener('input', () => {
          const o = $(`output[data-out="${path}"]`);
          if (o) fmtOut(o, el.value);
          if (path.startsWith('appearance') || path.startsWith('seasonal')) { S() && previewLook(path, Number(el.value)); }
        });
        el.addEventListener('change', () => set(path, Number(el.value)));
      } else if (el.type === 'number') {
        el.addEventListener('change', () => {
          const mn = Number(el.min), mx = Number(el.max);
          let v = Number(el.value);
          if (!Number.isFinite(v)) v = mn || 0;
          v = Math.max(Number.isFinite(mn) ? mn : -Infinity, Math.min(Number.isFinite(mx) ? mx : Infinity, v));
          el.value = v;
          set(path, v);
        });
      } else if (el.type === 'color') {
        el.addEventListener('input', () => { if (path === 'appearance.customAccent') previewAccent(el.value); });
        el.addEventListener('change', () => set(path, el.value));
      } else {
        el.addEventListener('change', () => set(path, el.value));
      }
    }

    // hotkey capture
    for (const b of $$('[data-hotkey]')) b.addEventListener('click', () => captureHotkey(b));
    for (const x of $$('[data-clear]')) x.addEventListener('click', () => set(x.dataset.clear, ''));

    // tabs + search
    for (const tab of $$('.st-tab')) tab.addEventListener('click', () => openTab(tab.dataset.tab));
    $('#st-search')?.addEventListener('input', (e) => search(e.target.value));

    $('#accent-reset')?.addEventListener('click', () => set('appearance.customAccent', '#8b7cf6'));
    for (const b of $$('[data-scale]')) b.addEventListener('click', (e) => bumpScale(Number(b.dataset.scale), e));
    $('#scale-val')?.addEventListener('click', () => set('appearance.scale', 100));

    $('#bg-browse')?.addEventListener('click', async () => {
      const p = await api().pickBackgroundImage();
      if (p) set('appearance.backgroundImage', p);
    });
    $('#bg-remove')?.addEventListener('click', () => set('appearance.backgroundImage', ''));

    $('#show-changes-btn')?.addEventListener('click', toggleChanges);
    $('#check-updates-btn')?.addEventListener('click', checkUpdates);
    const copyDiscord = async () => { await api().copyText('lulunegmd'); toast(L('Discord copied: lulunegmd', 'Discord copié : lulunegmd')); };
    $('#discord-copy-btn')?.addEventListener('click', copyDiscord);
    $('#discord-copy-2')?.addEventListener('click', copyDiscord);
    for (const b of $$('.support-link[data-url]')) b.addEventListener('click', () => api().openExternal(b.dataset.url));

    confirmButton('#reset-settings-btn', async () => { await api().resetSettings(); applyLook(); applyLanguage(); afterChange('reset'); toast(L('Settings reset', 'Réglages réinitialisés')); });
    confirmButton('#reset-stats-btn', async () => { state.stats = await api().resetStats(); renderUsage(state.stats); toast(L('Usage data reset', 'Statistiques réinitialisées')); });
    $('#rerun-setup-btn')?.addEventListener('click', () => window.LuluneSetup?.open(true));
    $('#open-diag-btn')?.addEventListener('click', () => api().openDiagnostics());
    $('#export-diag-btn')?.addEventListener('click', async () => { if (await api().exportDiagnostics()) toast(L('Diagnostics exported', 'Diagnostics exportés')); });

    $('#px-capture')?.addEventListener('click', capturePixel);

    // process list
    $('#pl-refresh')?.addEventListener('click', loadWindows);
    $('#pl-search')?.addEventListener('input', renderProcessList);

    // presets
    $('#pr-save')?.addEventListener('click', savePresetFromInput);
    $('#pr-name')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') savePresetFromInput(); });
    $('#pr-import')?.addEventListener('click', async () => {
      const r = await api().importPresets();
      if (r?.presets) { state.presets = r.presets; renderPresets(); }
    });

    // sounds
    for (const b of $$('[data-sound-pick]')) b.addEventListener('click', async () => {
      const key = b.dataset.soundPick;
      const p = await api().pickSound(key);
      if (p) set(`sounds.${key}.file`, p);
    });
    for (const b of $$('[data-sound-reset]')) b.addEventListener('click', () => set(`sounds.${b.dataset.soundReset}.file`, ''));
    for (const b of $$('[data-sound-play]')) b.addEventListener('click', () => Sounds.play(b.dataset.soundPlay, true));

    window.addEventListener('focus', () => Snow.focus(true));
    window.addEventListener('blur', () => Snow.focus(false));
    document.addEventListener('visibilitychange', () => Snow.focus(!document.hidden));
  }

  function confirmButton(sel, fn) {
    const b = $(sel);
    if (!b) return;
    let armed = null;
    b.addEventListener('click', async () => {
      if (!armed) {
        const label = b.textContent;
        b.textContent = L('Confirm?', 'Confirmer ?');
        b.classList.add('armed');
        armed = setTimeout(() => { b.textContent = label; b.classList.remove('armed'); armed = null; }, 3000);
        return;
      }
      clearTimeout(armed);
      armed = null;
      b.classList.remove('armed');
      applyLanguage();
      await fn();
    });
  }

  function openTab(name) {
    $('#st-search').value = '';
    search('');
    $$('.st-tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === name));
    $$('.st-pane').forEach((p) => p.classList.toggle('active', p.dataset.pane === name));
    $('#st-content').scrollTop = 0;
    if (name === 'processlist') loadWindows();
    if (name === 'presets') renderPresets();
    if (name === 'general') renderUsage(state.stats);
  }

  function search(q) {
    q = q.trim().toLowerCase();
    const content = $('#st-content');
    content.classList.toggle('searching', !!q);
    let any = false;
    for (const pane of $$('.st-pane')) {
      let paneHit = false;
      for (const card of $$('.st-card', pane)) {
        let cardHit = false;
        const title = (card.querySelector('.st-card-title')?.textContent || '').toLowerCase();
        for (const row of $$('.st-row', card)) {
          const hit = !q || row.textContent.toLowerCase().includes(q) || title.includes(q);
          row.classList.toggle('search-hide', !hit);
          cardHit = cardHit || hit;
        }
        if (!$$('.st-row', card).length) cardHit = !q || card.textContent.toLowerCase().includes(q);
        card.classList.toggle('search-hide', !cardHit);
        paneHit = paneHit || cardHit;
      }
      pane.classList.toggle('search-show', !!q && paneHit);
      any = any || paneHit;
    }
    $('#st-noresult').hidden = !q || any;
  }

  // ---------------------------------------------------------------- language
  function applyLanguage() {
    const isFr = fr();
    for (const el of $$('[data-fr]')) {
      if (el.dataset.en == null) el.dataset.en = el.textContent;
      el.textContent = isFr ? el.dataset.fr : el.dataset.en;
    }
    for (const el of $$('[data-fr-ph]')) {
      if (el.dataset.enPh == null) el.dataset.enPh = el.placeholder;
      el.placeholder = isFr ? el.dataset.frPh : el.dataset.enPh;
    }
    refresh();
  }

  // ---------------------------------------------------------------- hotkeys
  function comboFromEvent(e) {
    const mods = [];
    if (e.ctrlKey) mods.push('Ctrl');
    if (e.altKey) mods.push('Alt');
    if (e.shiftKey) mods.push('Shift');
    if (e.metaKey) mods.push('Meta');
    let k = e.key;
    if (['Control', 'Alt', 'Shift', 'Meta'].includes(k)) return null;
    if (/^Digit\d$/.test(e.code)) k = e.code.slice(5);
    else if (/^Numpad\d$/.test(e.code)) k = 'Numpad' + e.code.slice(6);
    else if (/^Key[A-Z]$/.test(e.code)) k = e.code.slice(3);
    else if (k === ' ') k = 'Space';
    else if (k.length === 1) k = k.toUpperCase();
    return [...mods, k].join('+');
  }
  function captureHotkey(btn, cb) {
    const path = btn.dataset.hotkey;
    btn.classList.add('capturing');
    btn.textContent = L('Press a key…', 'Appuie sur une touche…');
    api().setHotkeyCapture(true);
    const done = (val) => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('mousedown', onMouse, true);
      btn.classList.remove('capturing');
      api().setHotkeyCapture(false);
      const p = val !== undefined ? set(path, val) : Promise.resolve(refresh());
      if (cb) p.then(cb);
    };
    const onKey = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') return done(undefined);
      if ((e.key === 'Backspace' || e.key === 'Delete') && path !== 'hotkey') return done('');
      const c = comboFromEvent(e);
      if (c) done(c);
    };
    const onMouse = (e) => {
      if (e.button === 3 || e.button === 4 || (e.button === 1 && e.target !== btn)) {
        e.preventDefault();
        done(e.button === 1 ? 'Mouse3' : e.button === 3 ? 'Mouse4' : 'Mouse5');
      } else if (e.target !== btn) done(undefined);
    };
    setTimeout(() => {
      window.addEventListener('keydown', onKey, true);
      window.addEventListener('mousedown', onMouse, true);
    }, 0);
  }

  // ---------------------------------------------------------------- look (theme, accent, font, page style, snow)
  function hexToRgb(h) {
    const m = /^#?([0-9a-f]{6})$/i.exec(h || '');
    if (!m) return null;
    const n = parseInt(m[1], 16);
    return { r: n >> 16, g: (n >> 8) & 255, b: n & 255 };
  }
  function previewAccent(hex) {
    const c = hexToRgb(hex);
    if (!c) return;
    const root = document.body.style;
    root.setProperty('--accent', hex);
    root.setProperty('--accent-rgb', `${c.r}, ${c.g}, ${c.b}`);
    root.setProperty('--accent-fg', (0.299 * c.r + 0.587 * c.g + 0.114 * c.b) > 170 ? '#0b0d12' : '#ffffff');
    // text/icon variant that stays readable on the current theme (fills keep the exact accent)
    const lum = 0.299 * c.r + 0.587 * c.g + 0.114 * c.b;
    const light = document.body.dataset.theme === 'light';
    let ink = c;
    if (!light && lum < 120) { const t = (140 - lum) / (255 - lum); ink = { r: c.r + (255 - c.r) * t, g: c.g + (255 - c.g) * t, b: c.b + (255 - c.b) * t }; }
    if (light && lum > 160) { const t = (lum - 110) / lum; ink = { r: c.r * (1 - t), g: c.g * (1 - t), b: c.b * (1 - t) }; }
    const inkCss = `rgb(${Math.round(ink.r)}, ${Math.round(ink.g)}, ${Math.round(ink.b)})`;
    root.setProperty('--accent-ink', inkCss);
    root.setProperty('--green', hex);
    root.setProperty('--green-soft', inkCss);
    root.setProperty('--green-bright', inkCss);
    root.setProperty('--green-dim', `rgba(${c.r}, ${c.g}, ${c.b}, 0.16)`);
    root.setProperty('--hover-accent', `rgba(${c.r}, ${c.g}, ${c.b}, 0.22)`);
  }
  function previewLook(path, v) {
    const map = {
      'appearance.backgroundOpacity': ['--lu-bg-alpha', v / 100],
      'appearance.backgroundImageOpacity': ['--lu-media-opacity', v / 100],
      'appearance.panelOpacity': ['--lu-panel-alpha', v / 100],
      'appearance.backgroundBlur': ['--lu-bg-blur', v + 'px'],
      'appearance.panelBlur': ['--lu-panel-blur', v + 'px']
    };
    if (map[path]) document.body.style.setProperty(map[path][0], String(map[path][1]));
    if (path === 'seasonal.snowAmount') Snow.setAmount(v);
  }
  function applyLook() {
    const a = S().appearance || {};
    const theme = ['light', 'winter'].includes(a.theme) ? a.theme : 'dark';
    document.body.dataset.theme = theme;
    previewAccent(a.customAccent || '#8b7cf6');
    document.body.style.fontFamily = a.font ? `"${a.font}", "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif` : '';
    document.body.classList.toggle('fancy-title', !!a.fancyTitle);
    document.body.classList.toggle('no-statusbar', a.statusBar === false);
    previewLook('appearance.backgroundOpacity', a.backgroundOpacity ?? 100);
    previewLook('appearance.backgroundImageOpacity', a.backgroundImageOpacity ?? 100);
    previewLook('appearance.panelOpacity', a.panelOpacity ?? 100);
    previewLook('appearance.backgroundBlur', a.backgroundBlur ?? 0);
    previewLook('appearance.panelBlur', a.panelBlur ?? 0);
    applyMedia(a.backgroundImage || '');
    const sea = S().seasonal || {};
    const m = new Date().getMonth();
    Snow.setAmount(sea.snowAmount ?? 100);
    Snow.pauseUnfocused = sea.pauseUnfocused !== false;
    Snow.enable(sea.snow !== false && (theme === 'winter' || m === 11 || m === 0));
  }
  let mediaSrc = null;
  function applyMedia(path) {
    if (path === mediaSrc) return;
    mediaSrc = path;
    $('#bg-media')?.remove();
    document.body.classList.toggle('has-media', !!path);
    if (!path) return;
    const url = api().mediaUrl(path) + '?t=' + Date.now();
    const video = /\.(mp4|webm|mov)$/i.test(path);
    const el = document.createElement(video ? 'video' : 'img');
    el.id = 'bg-media';
    el.src = url;
    if (video) Object.assign(el, { autoplay: true, loop: true, muted: true, playsInline: true });
    $('#app').prepend(el);
  }

  function bumpScale(step, e) {
    const k = e?.ctrlKey && e?.shiftKey ? 5 : e?.shiftKey ? 2.5 : 1;
    const v = Math.max(50, Math.min(200, Math.round((get('appearance.scale') || 100) + step * k)));
    set('appearance.scale', v);
  }

  // ---------------------------------------------------------------- snow
  const Snow = {
    canvas: null, ctx: null, flakes: [], on: false, focused: true, pauseUnfocused: true, amount: 100, raf: 0, last: 0,
    init() {
      this.canvas = $('#snow');
      if (!this.canvas) return;
      $('#app').prepend(this.canvas);
      this.ctx = this.canvas.getContext('2d');
      new ResizeObserver(() => this.resize()).observe($('#app'));
    },
    resize() {
      if (!this.canvas) return;
      const r = $('#app').getBoundingClientRect();
      const d = window.devicePixelRatio || 1;
      this.canvas.width = Math.round(r.width * d);
      this.canvas.height = Math.round(r.height * d);
      this.seed();
    },
    seed() {
      const w = this.canvas.width, h = this.canvas.height;
      const n = Math.round((this.amount / 100) * (w * h) / 9000);
      this.flakes = Array.from({ length: Math.min(n, 900) }, () => this.flake(w, h, true));
    },
    flake(w, h, anyY) {
      const d = window.devicePixelRatio || 1;
      const r = (Math.random() * 1.8 + 0.6) * d;
      return { x: Math.random() * w, y: anyY ? Math.random() * h : -5, r, vy: (0.25 + r / d * 0.3) * d, vx: (Math.random() - 0.5) * 0.3 * d, ph: Math.random() * 6.28 };
    },
    setAmount(v) { this.amount = Math.max(0, Number(v) || 0); if (this.canvas?.width) this.seed(); },
    enable(on) {
      this.on = on;
      if (this.canvas) this.canvas.hidden = !on;
      if (on && !this.canvas?.width) this.resize();
      this.loop();
    },
    focus(f) { this.focused = f; this.loop(); },
    loop() {
      cancelAnimationFrame(this.raf);
      if (!this.on || !this.ctx || (this.pauseUnfocused && !this.focused)) return;
      const step = (t) => {
        const dt = Math.min(3, (t - (this.last || t)) / 16.7);
        this.last = t;
        const { ctx, canvas } = this;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = document.body.dataset.theme === 'light' ? 'rgba(110,140,185,0.55)' : 'rgba(255,255,255,0.75)';
        ctx.beginPath();
        for (const f of this.flakes) {
          f.ph += 0.02 * dt;
          f.y += f.vy * dt;
          f.x += (f.vx + Math.sin(f.ph) * 0.25) * dt;
          if (f.y > canvas.height + 5) Object.assign(f, this.flake(canvas.width, canvas.height, false));
          if (f.x < -5) f.x = canvas.width + 5; else if (f.x > canvas.width + 5) f.x = -5;
          ctx.moveTo(f.x + f.r, f.y);
          ctx.arc(f.x, f.y, f.r, 0, 6.283);
        }
        ctx.fill();
        this.raf = requestAnimationFrame(step);
      };
      this.raf = requestAnimationFrame(step);
    }
  };

  // ---------------------------------------------------------------- sounds
  const Sounds = {
    ctx: null,
    tone(freqs, dur, vol) {
      this.ctx = this.ctx || new AudioContext();
      const c = this.ctx;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, c.currentTime);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol * 0.25), c.currentTime + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + dur);
      g.connect(c.destination);
      freqs.forEach((f, i) => {
        const o = c.createOscillator();
        o.type = 'sine';
        o.frequency.setValueAtTime(f, c.currentTime + i * dur / freqs.length);
        o.connect(g);
        o.start(c.currentTime + i * dur / freqs.length);
        o.stop(c.currentTime + (i + 1) * dur / freqs.length);
      });
    },
    play(key, preview) {
      const s = S().sounds || {};
      const cfg = s[key] || {};
      if (!preview && (s.muted || !cfg.enabled)) return;
      const vol = Math.max(0, Math.min(1, ((s.volume ?? 100) / 100) * ((cfg.volume ?? 50) / 100)));
      if (vol <= 0) return;
      const trim = Math.max(10, Number(cfg.trimMs) || 500);
      if (cfg.file) {
        const a = new Audio(api().mediaUrl(cfg.file));
        a.volume = vol;
        a.play().catch(() => {});
        setTimeout(() => a.pause(), trim);
        return;
      }
      const dur = Math.min(trim, key === 'click' ? 40 : 160) / 1000;
      if (key === 'enable') this.tone([660, 990], dur, vol);
      else if (key === 'disable') this.tone([880, 520], dur, vol);
      else this.tone([1400], dur, vol * 0.6);
    }
  };
  window.LuluneSounds = Sounds;

  function soundName(p) { return p ? String(p).split(/[\\/]/).pop() : L('default', 'par défaut'); }
  function renderSounds() {
    const s = S().sounds || {};
    for (const key of ['enable', 'disable', 'click']) {
      const cfg = s[key] || {};
      const n = $(`[data-sound-name="${key}"]`);
      if (n) n.textContent = soundName(cfg.file).replace(/^sound-\w+\./, (m) => m);
      const meta = $(`[data-sound-meta="${key}"]`);
      if (meta) meta.textContent = `◷ ${cfg.trimMs ?? 500}ms   🔊 ${cfg.volume ?? 50}%`;
    }
  }

  // ---------------------------------------------------------------- status bar
  function renderStatusBar() {
    const a = S().appearance || {};
    const left = $('#statusbar-left');
    if (left) left.textContent = a.statusPreset !== false && S().activePreset ? `● ${S().activePreset}` : (a.statusPreset !== false ? L('No preset active', 'Aucun préréglage') : '');
    let right = $('#statusbar-tools');
    if (!right) {
      right = document.createElement('span');
      right.id = 'statusbar-tools';
      right.innerHTML = '<button type="button" id="sb-sound" class="sb-btn" title="Sound">🔊</button><span id="sb-scale"><button type="button" class="sb-btn" data-sb-scale="-10">−</button><button type="button" class="sb-btn" id="sb-scale-val">100%</button><button type="button" class="sb-btn" data-sb-scale="10">+</button></span>';
      $('#statusbar-right')?.before(right);
      $('#sb-sound').addEventListener('click', () => set('sounds.muted', !get('sounds.muted')));
      right.querySelectorAll('[data-sb-scale]').forEach((b) => b.addEventListener('click', (e) => bumpScale(Number(b.dataset.sbScale), e)));
      $('#sb-scale-val').addEventListener('click', () => set('appearance.scale', 100));
    }
    const snd = S().sounds || {};
    const anySound = ['enable', 'disable', 'click'].some((k) => snd[k]?.enabled);
    $('#sb-sound').hidden = a.statusSound === false || !anySound;
    $('#sb-sound').textContent = snd.muted ? '🔇' : '🔊';
    $('#sb-scale').hidden = a.statusScale === false;
    $('#sb-scale-val').textContent = `${a.scale || 100}%`;
  }

  // ---------------------------------------------------------------- general: changes, usage, updates
  function toggleChanges() {
    const box = $('#changes-inline');
    const btn = $('#show-changes-btn');
    box.hidden = !box.hidden;
    btn.classList.toggle('open', !box.hidden);
    btn.querySelector('[data-fr]').textContent = box.hidden ? L('Show Changes', 'Voir les changements') : L('Hide Changes', 'Masquer les changements');
    if (!box.hidden) renderChanges(false);
  }
  function renderChanges(all) {
    const list = state.changelog || [];
    const box = $('#changes-inline');
    const items = all ? list : list.slice(0, 1);
    box.innerHTML = items.map((c) => `<div class="cl-ver"><b>v${c.v}</b><span>${escapeHtml(c.title || '')}</span><ul>${(c.items || []).map((i) => `<li>${escapeHtml(i)}</li>`).join('')}</ul></div>`).join('');
    if (!all && list.length > 1) {
      const more = document.createElement('button');
      more.type = 'button';
      more.className = 'btn wide';
      more.textContent = L(`Show all (${list.length - 1} more versions) ›`, `Tout afficher (${list.length - 1} versions de plus) ›`);
      more.addEventListener('click', () => renderChanges(true));
      box.appendChild(more);
    }
  }
  async function checkUpdates() {
    const btn = $('#check-updates-btn');
    const label = btn.textContent;
    btn.disabled = true;
    btn.textContent = L('Checking…', 'Vérification…');
    const r = await api().checkUpdates();
    btn.textContent = r?.error && r.upToDate ? L('Offline', 'Hors ligne') : r?.upToDate ? L('Up to date ✓', 'À jour ✓') : (r?.managed ? L('Downloading…', 'Téléchargement…') : `v${r?.latest}`);
    if (r && !r.upToDate && !r.managed) api().openExternal(r.downloadUrl || r.url);
    setTimeout(() => { btn.textContent = label; btn.disabled = false; }, 2500);
  }
  function fmtTime(ms) {
    const s = Math.floor((ms || 0) / 1000);
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    return h ? `${h}h ${m}m` : m ? `${m}m ${sec}s` : `${sec}s`;
  }
  function renderUsage(st) {
    if (!st) return;
    const n = (x) => Number(x || 0).toLocaleString(fr() ? 'fr-FR' : 'en-US');
    $('#u-total').textContent = n(st.totalClicks);
    $('#u-time').textContent = fmtTime(st.totalClickingTimeMs);
    $('#u-sessions').textContent = n(st.clickingSessions);
    const secs = (st.totalClickingTimeMs || 0) / 1000;
    $('#u-avg').textContent = secs > 0 ? (st.totalClicks / secs).toFixed(1) : '0';
    const days = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(Date.now() - i * 864e5);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const e = (st.dailyClicks || []).find((x) => x.day === key);
      days.push({ key, label: d.toLocaleDateString(fr() ? 'fr-FR' : 'en-US', { weekday: 'narrow' }), clicks: e?.clicks || 0 });
    }
    const max = Math.max(1, ...days.map((d) => d.clicks));
    const has = days.some((d) => d.clicks > 0);
    $('#u-empty').hidden = has;
    $('#u-chart').hidden = !has;
    $('#u-chart').innerHTML = days.map((d) => `<div class="u-bar" title="${d.key}: ${n(d.clicks)}"><i style="height:${Math.max(2, (d.clicks / max) * 100)}%"></i><span>${d.label}</span></div>`).join('');
  }

  // ---------------------------------------------------------------- engine: pixel capture
  async function capturePixel() {
    const b = $('#px-capture');
    for (let i = 3; i > 0; i--) { b.textContent = `${i}…`; await new Promise((r) => setTimeout(r, 1000)); }
    const c = await api().samplePixelColor();
    applyLanguage();
    if (c) await api().updateSettings({ pixelClick: { r: c.r, g: c.g, b: c.b } });
    else toast(L('Color capture is only available on Windows for now.', 'La capture de couleur n’est disponible que sur Windows pour l’instant.'));
    refresh();
  }

  // ---------------------------------------------------------------- process list
  let windows = [];
  async function loadWindows() {
    try { windows = await api().listWindows(); } catch (_) { windows = []; }
    renderProcessList();
  }
  function renderProcessWarn() {
    const pl = S().processList || {};
    const w = $('#pl-warn');
    if (w) w.hidden = !(pl.enabled && pl.mode !== 'blacklist' && !(pl.selected || []).length);
  }
  function renderProcessList() {
    const box = $('#pl-list');
    if (!box) return;
    const q = ($('#pl-search')?.value || '').trim().toLowerCase();
    const sel = (S().processList?.selected || []).map((s) => String(s).toLowerCase());
    const byName = new Map();
    for (const w of windows) if (!byName.has(w.name)) byName.set(w.name, w);
    for (const s of sel) if (!byName.has(s)) byName.set(s, { name: s, title: s, missing: true });
    let list = [...byName.values()];
    list.sort((a, b) => (sel.includes(b.name) - sel.includes(a.name)) || a.title.localeCompare(b.title));
    if (q) list = list.filter((w) => w.title.toLowerCase().includes(q) || w.name.includes(q));
    const ph = $('#pl-search');
    if (ph) ph.placeholder = L(`Search ${byName.size} applications`, `Rechercher parmi ${byName.size} applications`);
    box.innerHTML = list.map((w) => `<label class="pl-item${w.missing ? ' missing' : ''}"><input type="checkbox" data-proc="${escapeHtml(w.name)}"${sel.includes(w.name) ? ' checked' : ''}><span class="pl-ava">${escapeHtml((w.title || w.name).trim().charAt(0).toUpperCase())}</span><span class="pl-title">${escapeHtml(w.title)}</span><span class="pl-exe">${escapeHtml(w.name)}${navigator.userAgent.includes('Windows') ? '.exe' : ''}</span></label>`).join('')
      || `<p class="st-empty">${L('No application found.', 'Aucune application trouvée.')}</p>`;
    for (const cb of $$('input[data-proc]', box)) {
      cb.addEventListener('change', () => {
        const cur = new Set((S().processList?.selected || []).map((s) => String(s).toLowerCase()));
        if (cb.checked) cur.add(cb.dataset.proc); else cur.delete(cb.dataset.proc);
        set('processList.selected', [...cur]);
      });
    }
  }

  // ---------------------------------------------------------------- presets
  const PRESET_KEYS = ['cps', 'rateUnit', 'rateMode', 'intervalMs', 'hotkey', 'hotkeyMode', 'clickerType', 'keyboardKey', 'mouseButton', 'doubleClick', 'dutyCycle', 'speedRandomization', 'limits', 'cpsProfile', 'burst', 'stopZones', 'clickPoints', 'pixelClick', 'antiDetect'];
  function snapshot() {
    const s = S();
    const o = {};
    for (const k of PRESET_KEYS) o[k] = JSON.parse(JSON.stringify(s[k]));
    return o;
  }
  async function savePresetFromInput() {
    const inp = $('#pr-name');
    const name = inp.value.trim();
    if (!name) { inp.focus(); return; }
    state.presets = await api().savePreset({ name, settings: snapshot() });
    await api().updateSettings({ activePreset: name });
    inp.value = '';
    renderPresets();
    renderStatusBar();
  }
  function presetSummary(p) {
    const s = p.settings || {};
    const unit = { second: 's', minute: 'min', hour: 'h', day: 'd' }[s.rateUnit || 'second'] || 's';
    const btn = s.clickerType === 'keyboard' ? (s.keyboardKey || 'key') : (s.mouseButton || 'left');
    const parts = [`${s.cps ?? '?'}/${unit} ${btn.charAt(0).toUpperCase() + btn.slice(1)}`];
    if (s.limits?.enabled) parts.push(s.limits.mode === 'time' ? `Limit: ${s.limits.timeSeconds}s` : `Limit: ${s.limits.clicks}`);
    if (s.hotkey) parts.push(String(s.hotkey).toUpperCase());
    return parts.join(' | ');
  }
  function renderPresets() {
    const box = $('#pr-list');
    if (!box) return;
    const list = state.presets || [];
    $('#pr-count').textContent = L(`${list.length} presets`, `${list.length} préréglages`);
    const active = S().activePreset;
    box.innerHTML = list.map((p, i) => `<div class="pr-item${p.name === active ? ' active' : ''}" data-i="${i}">
      <div class="pr-head"><b class="pr-name">${escapeHtml(p.name)}</b>${p.name === active ? `<span class="pill accent">${L('Active', 'Actif')}</span>` : ''}</div>
      <span class="pill">${escapeHtml(p.date || '')}</span>
      <div class="pr-sum">${escapeHtml(presetSummary(p))}</div>
      <div class="pr-actions">
        <button type="button" class="btn accent" data-act="apply">${L('Apply', 'Appliquer')}</button>
        <button type="button" class="btn" data-act="overwrite">${L('Overwrite', 'Écraser')}</button>
        <button type="button" class="btn" data-act="rename">${L('Rename', 'Renommer')}</button>
        <button type="button" class="btn" data-act="duplicate">${L('Duplicate', 'Dupliquer')}</button>
        <button type="button" class="btn danger" data-act="delete">${L('Delete', 'Supprimer')}</button>
        <button type="button" class="btn ghost" data-act="export" title="${L('Export', 'Exporter')}">⤓</button>
      </div></div>`).join('') || `<p class="st-empty">${L('No presets yet.', 'Aucun préréglage.')}</p>`;
    for (const item of $$('.pr-item', box)) {
      const p = list[Number(item.dataset.i)];
      item.addEventListener('click', async (e) => {
        const act = e.target.closest('[data-act]')?.dataset.act;
        if (!act) return;
        if (act === 'apply') {
          await api().applyPreset(p.name);
          afterChange('activePreset');
          toast(L(`Preset applied: ${p.name}`, `Préréglage appliqué : ${p.name}`));
        } else if (act === 'overwrite') {
          state.presets = await api().savePreset({ ...p, settings: snapshot() });
        } else if (act === 'duplicate') {
          state.presets = await api().duplicatePreset(p.name);
        } else if (act === 'delete') {
          if (!e.target.classList.contains('armed')) {
            e.target.classList.add('armed');
            e.target.textContent = L('Confirm?', 'Confirmer ?');
            setTimeout(() => renderPresets(), 3000);
            return;
          }
          state.presets = await api().deletePreset(p.name);
          if (S().activePreset === p.name) await api().updateSettings({ activePreset: '' });
        } else if (act === 'export') {
          await api().exportPresets(p.name);
          return;
        } else if (act === 'rename') {
          const nameEl = item.querySelector('.pr-name');
          const inp = document.createElement('input');
          inp.className = 'txt';
          inp.value = p.name;
          nameEl.replaceWith(inp);
          inp.focus();
          inp.select();
          const commit = async () => {
            const nn = inp.value.trim();
            if (nn && nn !== p.name) state.presets = await api().renamePreset({ oldName: p.name, newName: nn });
            renderPresets();
            renderStatusBar();
          };
          inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') commit(); if (ev.key === 'Escape') renderPresets(); });
          inp.addEventListener('blur', commit);
          return;
        }
        renderPresets();
        renderStatusBar();
      });
    }
  }

  // ---------------------------------------------------------------- toast
  let toastTimer = null;
  function toast(msg, action) {
    const t = $('#toast');
    if (!t) return;
    t.innerHTML = '';
    const span = document.createElement('span');
    span.textContent = msg;
    t.appendChild(span);
    if (action) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn accent';
      b.textContent = action.label;
      b.addEventListener('click', () => { t.hidden = true; action.onClick(); });
      t.appendChild(b);
    }
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, action ? 9000 : 3200);
  }
  window.LuluneToast = toast;

  function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  async function loadFonts() {
    const sel = $('#font-select');
    if (!sel) return;
    try {
      const fonts = await api().listFonts();
      const cur = get('appearance.font');
      sel.insertAdjacentHTML('beforeend', fonts.map((f) => `<option value="${escapeHtml(f)}">${escapeHtml(f)}</option>`).join(''));
      sel.value = cur || '';
    } catch (_) {}
  }

  window.LuluneSettings = {
    init(st) {
      state = st;
      for (const el of $$('[data-only]')) if (el.dataset.only !== st.platform) el.remove();
      const adminRow = $('#row-admin .st-desc');
      if (adminRow && !st.isAdmin) adminRow.insertAdjacentHTML('beforeend', `<br><em>${L('Not running as administrator.', 'LuLune ne tourne pas en administrateur.')}</em>`);
      if ($('#app-version-label')) $('#app-version-label').textContent = 'v' + st.version;
      Snow.init();
      bind();
      applyLook();
      applyLanguage();
      renderStatusBar();
      renderUsage(st.stats);
      loadFonts();
      api().onStats((d) => { state.stats = d; if ($('.st-pane[data-pane="general"].active')) renderUsage(d); });
      api().onSettingsChanged(() => { refresh(); applyLook(); renderStatusBar(); });
      api().onClickSound(() => Sounds.play('click'));
      api().onAdminNotice((d) => toast(L(`${d.app || 'This window'} runs as administrator: clicks are blocked.`, `${d.app || 'Cette fenêtre'} tourne en administrateur : les clics sont bloqués.`),
        { label: L('Restart as admin', 'Relancer en admin'), onClick: () => api().relaunchAsAdmin() }));
      api().onMasterState((d) => toast(d.armed ? L('Master switch: ON', 'Interrupteur général : ON') : L('Master switch: OFF', 'Interrupteur général : OFF')));
      api().onClickState((d) => {
        if (d.clicking && !d.paused && !d.reason) Sounds.play('enable');
        if (!d.clicking && d.reason) {
          Sounds.play('disable');
          const manual = /manual|hotkey|released|tray/i.test(d.reason);
          if (!manual && S().behavior?.stopReasonAlert !== false) toast(L(`Stopped: ${d.reason}`, `Arrêt : ${d.reason}`));
        }
      });
    },
    refresh,
    captureHotkey,
    applyLook,
    applyLanguage,
    openTab,
    renderPresets,
    toast
  };
})();
