/* First-launch setup: language → theme → accent → hotkey → interface. */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const api = () => window.api;
  const S = () => api().getSettings();
  const L = (en, fr) => (S()?.language === 'fr' ? fr : en);
  const set = (p, v) => window.LuluneSet(p, v);

  const ACCENTS = ['#8b7cf6', '#3b82f6', '#7cc4ff', '#22c55e', '#f59e0b', '#ef4444', '#ec4899', '#e5e7eb'];
  const THEME_ACCENT = { dark: '#8b7cf6', light: '#6d5ef0', winter: '#7cc4ff' };
  let step = 0;
  let accentTouched = false;
  let shown = -1;
  const STEPS = ['welcome', 'language', 'theme', 'accent', 'hotkey', 'mode', 'done'];

  function choice(val, label, on, inner = '') {
    return `<button type="button" class="su-choice${on ? ' on' : ''}" data-val="${val}">${inner}<span>${label}</span></button>`;
  }

  function render() {
    const root = $('#setup');
    const s = S();
    const a = s.appearance || {};
    const name = STEPS[step];
    let body = '';
    if (name === 'welcome') {
      body = `<img class="su-logo" src="assets/logo.svg" alt="">
        <h1>${L('Welcome to LuLune', 'Bienvenue sur LuLune')}</h1>
        <p>${L('A few choices and you are ready.', 'Quelques choix et c’est prêt.')}</p>`;
    } else if (name === 'language') {
      body = `<h1>${L('Language', 'Langue')}</h1>
        <div class="su-choices" data-pick="language">${choice('fr', 'Français', s.language === 'fr')}${choice('en', 'English', s.language !== 'fr')}</div>`;
    } else if (name === 'theme') {
      body = `<h1>${L('Choose a theme', 'Choisis un thème')}</h1>
        <div class="su-choices" data-pick="appearance.theme">
          ${choice('dark', L('Dark', 'Sombre'), a.theme === 'dark', '<div class="su-prev dark"><i></i><i></i><i></i></div>')}
          ${choice('light', L('Light', 'Clair'), a.theme === 'light', '<div class="su-prev light"><i></i><i></i><i></i></div>')}
          ${choice('winter', L('Winter', 'Hiver'), a.theme === 'winter', '<div class="su-prev winter"><i></i><i></i><i></i></div>')}
        </div>`;
    } else if (name === 'accent') {
      const cur = (a.customAccent || '').toLowerCase();
      body = `<h1>${L('Accent color', 'Couleur d’accent')}</h1>
        <div class="su-swatches">${ACCENTS.map((c) => `<button type="button" class="su-swatch${c === cur ? ' on' : ''}" data-color="${c}" style="background:${c}" title="${c}"></button>`).join('')}
          <label class="color-chip su-swatch" title="${L('Custom', 'Perso')}" style="background:conic-gradient(red,yellow,lime,cyan,blue,magenta,red)"><input type="color" id="su-color" value="${/^#[0-9a-f]{6}$/i.test(cur) ? cur : '#8b7cf6'}"></label></div>`;
    } else if (name === 'hotkey') {
      body = `<h1>${L('Start / Stop key', 'Touche Démarrer / Arrêter')}</h1>
        <p>${L('Works in every app.', 'Marche dans toutes les applis.')}</p>
        <button type="button" class="keycap su-key" data-hotkey="hotkey">${s.hotkey || 'F6'}</button>`;
    } else if (name === 'mode') {
      const m = a.uiMode === 'normal' ? 'normal' : 'compact';
      body = `<h1>${L('Interface', 'Interface')}</h1>
        <div class="su-choices su-modes" data-pick="appearance.uiMode">
          ${choice('compact', L('Compact bar', 'Barre compacte'), m === 'compact', '<div class="su-mode-ico compact"></div>')}
          ${choice('normal', L('Full window', 'Fenêtre complète'), m === 'normal', '<div class="su-mode-ico normal"></div>')}
        </div>`;
    } else {
      body = `<img class="su-logo" src="assets/logo.svg" alt="">
        <h1>${L('All set', 'C’est prêt')}</h1>
        <p>${L(`Press ${s.hotkey || 'F6'} to start clicking.`, `Appuie sur ${s.hotkey || 'F6'} pour cliquer.`)}</p>`;
    }
    const last = step === STEPS.length - 1;
    root.innerHTML = `<div class="su-top" data-tauri-drag-region>
        <div class="su-dots">${STEPS.map((_, i) => `<i class="${i === step ? 'on' : ''}"></i>`).join('')}</div>
        <button type="button" class="icon-btn" id="su-close" title="${L('Close', 'Fermer')}">✕</button>
      </div>
      <div class="su-stage" data-tauri-drag-region><div class="su-step${shown !== step ? ' anim' : ''}">${body}</div></div>
      <div class="su-foot">
        <button type="button" class="btn ghost" id="su-back"${step === 0 ? ' hidden' : ''}>${L('Back', 'Retour')}</button>
        <button type="button" class="btn accent" id="su-next">${step === 0 ? L('Start', 'Commencer') : last ? L('Finish', 'Terminer') : L('Next', 'Suivant')}</button>
      </div>`;
    shown = step;
    wire(root);
  }

  function wire(root) {
    $('#su-next', root).addEventListener('click', () => (step === STEPS.length - 1 ? finish() : go(1)));
    $('#su-back', root).addEventListener('click', () => go(-1));
    $('#su-close', root).addEventListener('click', () => (S().setup?.done ? finish() : api().winClose()));
    const pick = $('[data-pick]', root);
    if (pick) {
      pick.addEventListener('click', async (e) => {
        const b = e.target.closest('.su-choice');
        if (!b) return;
        const path = pick.dataset.pick;
        await set(path, b.dataset.val);
        if (path === 'appearance.theme' && !accentTouched) await set('appearance.customAccent', THEME_ACCENT[b.dataset.val]);
        if (path === 'appearance.theme' && b.dataset.val === 'winter') await set('seasonal.snow', true);
        render();
      });
    }
    root.querySelectorAll('[data-color]').forEach((b) => b.addEventListener('click', async () => {
      accentTouched = true;
      await set('appearance.customAccent', b.dataset.color);
      render();
    }));
    $('#su-color', root)?.addEventListener('change', async (e) => {
      accentTouched = true;
      await set('appearance.customAccent', e.target.value);
      render();
    });
    const key = $('[data-hotkey]', root);
    if (key) key.addEventListener('click', () => window.LuluneSettings.captureHotkey(key, () => render()));
  }

  function go(d) {
    step = Math.max(0, Math.min(STEPS.length - 1, step + d));
    render();
  }

  async function finish() {
    await set('setup.done', true);
    const root = $('#setup');
    root.hidden = true;
    root.innerHTML = '';
    document.body.classList.remove('setup-open');
    const compact = (S().appearance?.uiMode || 'compact') === 'compact';
    window.applyUiMode?.(compact ? 'compact' : 'normal');
    window.switchView?.(compact ? 'simple' : 'advanced');
  }

  function onKey(e) {
    if ($('#setup').hidden || document.querySelector('.keycap.capturing')) return;
    if (e.key === 'Enter') { e.preventDefault(); $('#su-next')?.click(); }
    else if (e.key === 'ArrowRight' && step < STEPS.length - 1) go(1);
    else if (e.key === 'ArrowLeft' && step > 0) go(-1);
  }

  window.LuluneSetup = {
    open(rerun) {
      step = rerun ? 1 : 0;
      shown = -1;
      accentTouched = false;
      const root = $('#setup');
      root.hidden = false;
      document.body.classList.add('setup-open');
      api().setWindowMode('setup');
      render();
    }
  };
  window.addEventListener('keydown', onKey);
})();
