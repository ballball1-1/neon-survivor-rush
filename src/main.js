/* src/main.js — Standalone Web (H5) shell, title screen, localStorage, input & Gamepad API */
(function (root) {
  'use strict';

  const NR = (root.NR = root.NR || {});
  const $ = id => document.getElementById(id);

  const i18n = new NR.WebI18n();
  const t = (key, params) => i18n.t(key, params);

  const canvas = $('game');
  const renderer = new NR.GameRenderer(canvas);
  const sound = new NR.SoundEngine();
  const store = new NR.StoreBridge();

  if (store.meta.muted) {
    sound.userMuted = true;
    sound.syncGain();
  }

  // Screen state: 'title' | 'playing' | 'paused' | 'result'
  let screen = 'title';
  let selectedClass = NR.CLASSES[store.meta.lastClass] ? store.meta.lastClass : 'elementalist';
  let draftFocusIdx = 0;
  let lastHudSync = 0;

  // Gamepad edge-detection state
  const prevPadButtons = Object.create(null);

  const engine = new NR.GameEngine({
    sound,
    store,
    t,
    onDraftOpen: (options, gold, rerollCost) => renderDraft(options, gold, rerollCost),
    onRunEnd: summary => handleRunEnd(summary),
    onWaveChange: () => syncStaticHud(),
    onClassSwitch: () => renderClassBar(),
  });

  function resize() {
    renderer.resize(root.innerWidth, root.innerHeight);
  }
  resize();
  root.addEventListener('resize', resize);
  if (root.visualViewport) {
    root.visualViewport.addEventListener('resize', resize);
  }

  function persistCheckpointIfActive() {
    if (screen === 'playing' || screen === 'paused') {
      if ((engine.phase === 'play' || engine.phase === 'draft') && (engine.wave > 1 || engine.score > 0)) {
        store.saveCheckpoint(engine.exportCheckpoint());
      }
    }
  }

  function showTitle(resetDemo = true) {
    persistCheckpointIfActive();
    clearStick();
    clearKeys();
    screen = 'title';
    engine.running = true;
    engine.hideDemoHud = true;
    sound.setDemo(true);
    sound.setActive(true);

    $('ui').hidden = true;
    $('pauseOverlay').hidden = true;
    $('draftOverlay').hidden = true;
    $('resultOverlay').hidden = true;
    $('titleOverlay').hidden = false;

    if (resetDemo) {
      engine.resetRun(selectedClass, true);
    }
    renderTitleScreen();
  }

  function startNewRun(classId) {
    selectedClass = NR.CLASSES[classId] ? classId : selectedClass;
    store.meta.lastClass = selectedClass;
    store.saveMeta();
    store.clearCheckpoint();

    screen = 'playing';
    engine.running = true;
    engine.hideDemoHud = false;
    sound.setDemo(false);
    sound.setActive(true);
    sound.unlock();

    $('titleOverlay').hidden = true;
    $('pauseOverlay').hidden = true;
    $('draftOverlay').hidden = true;
    $('resultOverlay').hidden = true;
    $('ui').hidden = false;

    engine.resetRun(selectedClass, false);
    sound.playSelect();
    syncStaticHud();
  }

  function continueSavedRun() {
    const snap = store.loadCheckpoint();
    if (!snap) {
      startNewRun(selectedClass);
      return;
    }
    selectedClass = NR.CLASSES[snap.classId] ? snap.classId : selectedClass;
    screen = 'playing';
    engine.running = true;
    engine.hideDemoHud = false;
    sound.setDemo(false);
    sound.setActive(true);
    sound.unlock();

    $('titleOverlay').hidden = true;
    $('pauseOverlay').hidden = true;
    $('draftOverlay').hidden = true;
    $('resultOverlay').hidden = true;
    $('ui').hidden = false;

    engine.restoreCheckpoint(snap);
    sound.playSelect();
    syncStaticHud();
  }

  function setPaused(paused) {
    if (screen !== 'playing' && screen !== 'paused') return;
    if (engine.phase !== 'play') return;
    if (paused) {
      screen = 'paused';
      engine.running = false;
      clearStick();
      clearKeys();
      persistCheckpointIfActive();
      renderPauseScreen();
      $('pauseOverlay').hidden = false;
    } else {
      screen = 'playing';
      engine.running = true;
      lastTs = performance.now();
      $('pauseOverlay').hidden = true;
      sound.unlock();
    }
  }

  function handleRunEnd(summary) {
    screen = 'result';
    selectedClass = summary.classId || selectedClass;
    $('draftOverlay').hidden = true;
    $('pauseOverlay').hidden = true;
    $('classBar').hidden = true;
    renderResult(summary);
    $('resultOverlay').hidden = false;
  }

  function toggleMute() {
    const muted = sound.toggleUserMute();
    store.meta.muted = muted;
    store.saveMeta();
    syncAudioLabels();
  }

  function syncAudioLabels() {
    const isMuted = sound.userMuted;
    $('muteBtn').textContent = isMuted ? '🔇' : '🔊';
    $('titleMuteBtn').textContent = (isMuted ? '🔇 ' : '🔊 ') + t(isMuted ? 'sound_off' : 'sound_on');
    $('pauseMuteBtn').textContent = isMuted ? '🔇' : '🔊';
  }

  function renderTitleScreen() {
    const langBtnLabel = i18n.lang === 'zh-CN' ? 'EN' : '中文';
    $('langToggleBtn').textContent = '🌐 ' + langBtnLabel;
    $('pauseLangBtn').textContent = '🌐 ' + langBtnLabel;
    $('titleBadge').textContent = t('title_badge');
    $('gameLogo').textContent = i18n.get('_meta.title');
    $('gameTagline').textContent = t('title_subtitle');
    $('controlsHint').textContent = t('controls_hint');

    $('metaBestScore').textContent = String(store.meta.bestScore || 0);
    $('metaBestWave').textContent = `${store.meta.bestWave || 0}/${NR.WORLD.totalWaves}`;
    $('metaTotalKills').textContent = String(store.meta.totalKills || 0);
    $('metaSoulRank').textContent = `✦ ${store.meta.soulRank || 0}`;
    $('lblMetaScore').textContent = t('stat_best_score');
    $('lblMetaWave').textContent = t('stat_best_wave');
    $('lblMetaKills').textContent = t('stat_total_kills');
    $('lblMetaSoul').textContent = t('stat_soul_rank');

    $('startBtn').textContent = t('btn_start');

    const snap = store.loadCheckpoint();
    const contBtn = $('continueBtn');
    if (snap && (snap.wave > 1 || snap.score > 0)) {
      contBtn.hidden = false;
      const clsDef = NR.CLASSES[snap.classId] || NR.CLASSES.elementalist;
      contBtn.innerHTML = '';
      contBtn.append(document.createTextNode(t('btn_continue')));
      const sub = document.createElement('span');
      sub.className = 'btn-sub';
      sub.textContent = '(' + t('btn_continue_meta', { w: snap.wave, total: NR.WORLD.totalWaves, cls: t(clsDef.nameKey) }) + ')';
      contBtn.append(sub);
    } else {
      contBtn.hidden = true;
    }

    const grid = $('titleClassGrid');
    grid.replaceChildren(...NR.CLASS_ORDER.map(id => {
      const cls = NR.CLASSES[id];
      const cleared = store.meta.clearedClasses.includes(id);
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'hero-card' + (selectedClass === id ? ' selected' : '');
      card.dataset.classId = id;
      card.style.setProperty('--cls-color', cls.color);
      card.style.setProperty('--cls-glow', cls.glow);

      const top = document.createElement('div');
      top.className = 'hero-card-top';

      const portraitWrap = document.createElement('div');
      portraitWrap.className = 'hero-portrait-wrap';
      const img = document.createElement('img');
      img.className = 'hero-portrait';
      img.src = 'assets/hero-' + id + '.webp';
      img.alt = t(cls.nameKey);
      img.draggable = false;
      portraitWrap.append(img);

      const head = document.createElement('div');
      head.className = 'hero-head-text';
      const nameRow = document.createElement('div');
      nameRow.className = 'hero-name-row';
      const nameEl = document.createElement('span');
      nameEl.className = 'hero-name';
      nameEl.textContent = `${cls.icon} ${t(cls.nameKey)}`;
      nameRow.append(nameEl);
      if (cleared) {
        const badge = document.createElement('span');
        badge.className = 'hero-cleared';
        badge.textContent = t('cleared_badge');
        nameRow.append(badge);
      }
      const tagEl = document.createElement('div');
      tagEl.className = 'hero-tag';
      tagEl.textContent = t(cls.tagKey);
      head.append(nameRow, tagEl);

      top.append(portraitWrap, head);

      const desc = document.createElement('div');
      desc.className = 'hero-desc';
      desc.textContent = t(cls.descKey);

      const passive = document.createElement('div');
      passive.className = 'hero-passive';
      passive.textContent = '✦ ' + t(cls.passiveKey);

      card.append(top, desc, passive);
      card.onclick = () => {
        if (selectedClass !== id) {
          selectedClass = id;
          store.meta.lastClass = id;
          store.saveMeta();
          engine.resetRun(selectedClass, true);
          sound.unlock();
          sound.playSelect();
          renderTitleScreen();
        }
      };
      return card;
    }));

    syncAudioLabels();
  }

  function renderPauseScreen() {
    $('pauseTitle').textContent = t('pause_title');
    $('pauseSub').textContent = t('pause_sub');
    $('pauseWave').textContent = `${engine.wave}/${NR.WORLD.totalWaves}`;
    $('pauseKills').textContent = String(engine.kills);
    $('pauseScore').textContent = String(engine.score);
    $('pauseLblWave').textContent = t('lbl_wave');
    $('pauseLblKills').textContent = t('lbl_kills');
    $('pauseLblScore').textContent = t('lbl_score');
    $('resumeBtn').textContent = t('btn_resume');
    $('pauseRestartBtn').textContent = t('btn_restart');
    $('pauseHomeBtn').textContent = t('btn_home');
    $('pauseLangBtn').textContent = '🌐 ' + (i18n.lang === 'zh-CN' ? 'EN' : '中文');
    syncAudioLabels();
  }

  function renderClassBar() {
    const bar = $('classBar');
    if (screen !== 'playing' || !engine.classWindowOpen || engine.phase !== 'play') {
      bar.hidden = true;
      return;
    }
    bar.hidden = false;
    bar.replaceChildren(...NR.CLASS_ORDER.map(id => {
      const cls = NR.CLASSES[id];
      const btn = document.createElement('button');
      btn.className = 'cls-btn' + (engine.player.classId === id ? ' active' : '');
      btn.style.setProperty('--cls-color', cls.color);
      btn.style.setProperty('--cls-glow', cls.glow);
      btn.type = 'button';
      const ava = document.createElement('img');
      ava.className = 'cls-ava';
      ava.src = 'assets/hero-' + id + '.webp';
      ava.alt = '';
      ava.draggable = false;
      const info = document.createElement('div');
      info.className = 'cls-info';
      const title = document.createElement('span');
      title.className = 'cls-title';
      title.textContent = t(cls.nameKey);
      const sub = document.createElement('span');
      sub.className = 'cls-sub';
      sub.textContent = t(cls.tagKey);
      info.append(title, sub);
      btn.append(ava, info);
      btn.addEventListener('pointerdown', e => { e.stopPropagation(); });
      btn.onclick = e => {
        e.stopPropagation();
        selectedClass = id;
        engine.switchClassInstant(id);
      };
      return btn;
    }));
  }

  function renderDraft(options, gold, rerollCost) {
    draftFocusIdx = 0;
    $('classBar').hidden = true;
    $('draftTitle').textContent = t('draft_title', { w: engine.wave });
    $('draftSub').textContent = t('draft_sub');
    $('draftGold').textContent = t('gold_pill', { n: gold });
    const rr = $('rerollBtn');
    rr.textContent = t('reroll_btn', { cost: rerollCost });
    rr.disabled = gold < rerollCost;

    const wrap = $('draftCards');
    wrap.replaceChildren(...options.map((opt, idx) => {
      const rar = NR.RARITIES[opt.rarity] || NR.RARITIES.common;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'card' + (idx === draftFocusIdx ? ' focus' : '');
      btn.style.setProperty('--r-color', rar.color);
      btn.style.setProperty('--r-bg', rar.bg);

      const top = document.createElement('div');
      top.className = 'card-top';
      const name = document.createElement('span');
      name.className = 'card-name';
      name.textContent = `${opt.icon} ${t(opt.nameKey)}` + (opt.type === 'skill' ? ` ${t('skill_lv', { n: opt.nextLv })}` : '');
      const badge = document.createElement('span');
      badge.className = 'card-badge';
      badge.textContent = t(rar.labelKey);
      top.append(name, badge);

      const desc = document.createElement('div');
      desc.className = 'card-desc';
      desc.textContent = t(opt.descKey);
      btn.append(top, desc);

      btn.onclick = () => {
        $('draftOverlay').hidden = true;
        engine.pickDraftOption(idx);
      };
      return btn;
    }));
    $('draftOverlay').hidden = false;
  }

  function updateDraftFocus(nextIdx) {
    const cards = $('draftCards').children;
    if (!cards.length) return;
    draftFocusIdx = (nextIdx + cards.length) % cards.length;
    for (let i = 0; i < cards.length; i++) {
      cards[i].classList.toggle('focus', i === draftFocusIdx);
    }
  }

  function renderResult(summary) {
    $('resTitle').textContent = summary.victory ? t('res_victory') : t('res_gameover');
    $('resSub').textContent = t('res_best', { score: store.meta.bestScore, wave: store.meta.bestWave });
    $('resSoul').textContent = t('res_soul', { rank: store.meta.soulRank });
    $('resWave').textContent = `${summary.wave}/${NR.WORLD.totalWaves}`;
    $('resKills').textContent = String(summary.kills);
    $('resScore').textContent = String(summary.score);
    $('lblWave').textContent = t('lbl_wave');
    $('lblKills').textContent = t('lbl_kills');
    $('lblScore').textContent = t('lbl_score');
    $('retryBtn').textContent = t('btn_retry');
    $('resHomeBtn').textContent = t('btn_home');

    const picker = $('resClassPicker');
    picker.replaceChildren(...NR.CLASS_ORDER.map(id => {
      const cls = NR.CLASSES[id];
      const cleared = store.meta.clearedClasses.includes(id);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn';
      btn.style.borderColor = selectedClass === id ? cls.color : 'rgba(226,184,102,0.34)';
      btn.style.boxShadow = selectedClass === id ? `0 0 12px ${cls.glow}` : 'none';
      btn.textContent = `${cls.icon} ${t(cls.nameKey)}${cleared ? ' ★' : ''}`;
      btn.onclick = () => {
        selectedClass = id;
        renderResult(summary);
      };
      return btn;
    }));
  }

  function syncStaticHud() {
    if (screen !== 'playing') return;
    $('skillStrip').dataset.sig = '';
    syncAudioLabels();
    renderClassBar();
    syncDynamicHud();
  }

  function syncDynamicHud() {
    if (screen !== 'playing') return;
    const p = engine.player;
    const left = Math.max(0, Math.ceil(engine.waveDuration - engine.waveElapsed));
    $('wavePill').textContent = t('wave_pill', { w: engine.wave, total: NR.WORLD.totalWaves, s: left });
    $('goldPill').textContent = '🪙 ' + engine.gold;
    $('scorePill').textContent = t('score_pill', { n: engine.score });

    const hpPct = Math.max(0, Math.min(100, (p.hp / Math.max(1, p.stats.maxHp)) * 100));
    $('hpFill').style.width = hpPct + '%';
    $('hpText').textContent = `${Math.ceil(p.hp)}/${Math.round(p.stats.maxHp)}`;
    const xpPct = Math.max(0, Math.min(100, (p.xp / Math.max(1, p.xpNeed)) * 100));
    $('xpFill').style.width = xpPct + '%';
    $('lvText').textContent = t('lv_pill', { n: p.level });

    const boss = engine.enemies.find(e => e.isBoss && !e.dead);
    const bossBar = $('bossBar');
    if (boss) {
      bossBar.hidden = false;
      const bDef = NR.ENEMIES[boss.type];
      $('bossName').textContent = t('boss_bar_title', { name: t(bDef.nameKey) });
      const bp = Math.max(0, Math.round((boss.hp / Math.max(1, boss.maxHp)) * 100));
      $('bossHpText').textContent = bp + '%';
      $('bossFill').style.width = bp + '%';
    } else {
      bossBar.hidden = true;
    }

    const strip = $('skillStrip');
    const keys = Object.keys(p.skills);
    const sig = i18n.lang + '|' + keys.map(k => k + p.skills[k]).join(',');
    if (strip.dataset.sig !== sig) {
      strip.dataset.sig = sig;
      strip.replaceChildren(...keys.map(id => {
        const sk = NR.SKILLS[id];
        const chip = document.createElement('span');
        chip.className = 'sk-chip';
        chip.textContent = `${sk.icon} ${t('skill_lv', { n: p.skills[id] })}`;
        return chip;
      }));
    }
  }

  // Pointer / Touch Dynamic Virtual Joystick
  canvas.addEventListener('pointerdown', e => {
    if (screen !== 'playing' || engine.phase !== 'play') return;
    e.preventDefault();
    canvas.setPointerCapture?.(e.pointerId);
    engine.stick.active = true;
    engine.stick.id = e.pointerId;
    engine.stick.ox = e.clientX;
    engine.stick.oy = e.clientY;
    engine.stick.cx = e.clientX;
    engine.stick.cy = e.clientY;
    engine.stick.dx = 0;
    engine.stick.dy = 0;
    sound.unlock();
  });

  canvas.addEventListener('pointermove', e => {
    if (!engine.stick.active || e.pointerId !== engine.stick.id) return;
    const dx = e.clientX - engine.stick.ox;
    const dy = e.clientY - engine.stick.oy;
    const maxR = 44;
    const d = Math.hypot(dx, dy);
    if (d > maxR) {
      engine.stick.cx = engine.stick.ox + (dx / d) * maxR;
      engine.stick.cy = engine.stick.oy + (dy / d) * maxR;
      engine.stick.dx = dx / d;
      engine.stick.dy = dy / d;
    } else {
      engine.stick.cx = e.clientX;
      engine.stick.cy = e.clientY;
      engine.stick.dx = d > 4 ? dx / maxR : 0;
      engine.stick.dy = d > 4 ? dy / maxR : 0;
    }
  });

  function clearStick(e) {
    if (!engine.stick.active) return;
    if (e && e.pointerId !== undefined && e.pointerId !== engine.stick.id) return;
    engine.stick.active = false;
    engine.stick.dx = 0;
    engine.stick.dy = 0;
    engine.stick.id = null;
  }
  function clearKeys() {
    for (const k in engine.keys) engine.keys[k] = false;
  }
  canvas.addEventListener('pointerup', clearStick);
  canvas.addEventListener('pointercancel', clearStick);

  // Prevent gesture pinch-zoom on iOS Safari
  document.addEventListener('gesturestart', e => e.preventDefault(), { passive: false });
  document.addEventListener('gesturechange', e => e.preventDefault(), { passive: false });

  // Keyboard controls
  root.addEventListener('keydown', e => {
    sound.unlock();
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      if (screen !== 'title' || e.code === 'Space') e.preventDefault();
    }
    engine.keys[e.code] = true;

    if (e.code === 'KeyM' && !e.repeat) {
      toggleMute();
      return;
    }

    if (screen === 'title' && !e.repeat) {
      if (e.code === 'Digit1') { selectedClass = 'elementalist'; engine.resetRun(selectedClass, true); renderTitleScreen(); }
      else if (e.code === 'Digit2') { selectedClass = 'summoner'; engine.resetRun(selectedClass, true); renderTitleScreen(); }
      else if (e.code === 'Digit3') { selectedClass = 'berserker'; engine.resetRun(selectedClass, true); renderTitleScreen(); }
      else if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
        const idx = (NR.CLASS_ORDER.indexOf(selectedClass) + 2) % 3;
        selectedClass = NR.CLASS_ORDER[idx];
        engine.resetRun(selectedClass, true);
        renderTitleScreen();
      } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
        const idx = (NR.CLASS_ORDER.indexOf(selectedClass) + 1) % 3;
        selectedClass = NR.CLASS_ORDER[idx];
        engine.resetRun(selectedClass, true);
        renderTitleScreen();
      } else if (e.code === 'Enter' || e.code === 'Space') {
        startNewRun(selectedClass);
      }
      return;
    }

    if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat) {
      if (screen === 'playing' && engine.phase === 'play') setPaused(true);
      else if (screen === 'paused') setPaused(false);
      return;
    }

    if (screen === 'playing') {
      if (engine.phase === 'play' && engine.classWindowOpen) {
        if (e.code === 'Digit1') { selectedClass = 'elementalist'; engine.switchClassInstant('elementalist'); }
        else if (e.code === 'Digit2') { selectedClass = 'summoner'; engine.switchClassInstant('summoner'); }
        else if (e.code === 'Digit3') { selectedClass = 'berserker'; engine.switchClassInstant('berserker'); }
      } else if (engine.phase === 'draft' && !e.repeat) {
        if (e.code === 'Digit1') { $('draftOverlay').hidden = true; engine.pickDraftOption(0); }
        else if (e.code === 'Digit2') { $('draftOverlay').hidden = true; engine.pickDraftOption(1); }
        else if (e.code === 'Digit3') { $('draftOverlay').hidden = true; engine.pickDraftOption(2); }
        else if (e.code === 'ArrowLeft' || e.code === 'KeyA') updateDraftFocus(draftFocusIdx - 1);
        else if (e.code === 'ArrowRight' || e.code === 'KeyD') updateDraftFocus(draftFocusIdx + 1);
        else if (e.code === 'Space' || e.code === 'Enter') { $('draftOverlay').hidden = true; engine.pickDraftOption(draftFocusIdx); }
        else if (e.code === 'KeyR') engine.rerollDraft();
      }
    } else if (screen === 'result' && !e.repeat) {
      if (e.code === 'Space' || e.code === 'Enter') startNewRun(selectedClass);
    }
  });

  root.addEventListener('keyup', e => { engine.keys[e.code] = false; });
  root.addEventListener('blur', () => {
    clearKeys();
    clearStick();
  });
  root.addEventListener('beforeunload', () => persistCheckpointIfActive());

  document.addEventListener('visibilitychange', () => {
    const vis = !document.hidden;
    sound.setActive(vis);
    if (!vis) {
      clearStick();
      clearKeys();
      persistCheckpointIfActive();
    }
  });

  // UI Button Bindings
  $('startBtn').onclick = () => startNewRun(selectedClass);
  $('continueBtn').onclick = () => continueSavedRun();
  $('langToggleBtn').onclick = () => i18n.toggle();
  $('pauseLangBtn').onclick = () => i18n.toggle();
  $('titleMuteBtn').onclick = () => toggleMute();
  $('muteBtn').onclick = () => toggleMute();
  $('pauseMuteBtn').onclick = () => toggleMute();
  $('pauseBtn').onclick = () => setPaused(true);
  $('restartBtn').onclick = () => startNewRun(selectedClass);
  $('resumeBtn').onclick = () => setPaused(false);
  $('pauseRestartBtn').onclick = () => startNewRun(selectedClass);
  $('pauseHomeBtn').onclick = () => showTitle(true);
  $('rerollBtn').onclick = () => engine.rerollDraft();
  $('retryBtn').onclick = () => startNewRun(selectedClass);
  $('resHomeBtn').onclick = () => showTitle(true);

  // Native HTML5 Gamepad API polling
  function pollGamepad() {
    if (!root.navigator || !root.navigator.getGamepads) {
      engine.padVec.x = 0;
      engine.padVec.y = 0;
      return;
    }
    const pads = root.navigator.getGamepads();
    let pad = null;
    for (let i = 0; i < pads.length; i++) {
      if (pads[i] && pads[i].connected) { pad = pads[i]; break; }
    }
    if (!pad) {
      engine.padVec.x = 0;
      engine.padVec.y = 0;
      return;
    }

    const pressed = idx => !!(pad.buttons[idx] && pad.buttons[idx].pressed);
    const justPressed = idx => {
      const now = pressed(idx);
      const prev = !!prevPadButtons[idx];
      prevPadButtons[idx] = now;
      return now && !prev;
    };

    const ax = pad.axes[0] || 0;
    const ay = pad.axes[1] || 0;
    const dLeft = pressed(14) ? -1 : 0;
    const dRight = pressed(15) ? 1 : 0;
    const dUp = pressed(12) ? -1 : 0;
    const dDown = pressed(13) ? 1 : 0;

    const lx = Math.abs(ax) > 0.16 ? ax : (dLeft + dRight);
    const ly = Math.abs(ay) > 0.16 ? ay : (dUp + dDown);

    if (screen === 'playing' && engine.phase === 'play') {
      engine.padVec.x = lx;
      engine.padVec.y = ly;
    } else {
      engine.padVec.x = 0;
      engine.padVec.y = 0;
    }

    const btnA = justPressed(0);
    const btnX = justPressed(2);
    const btnStart = justPressed(9);
    const leftEdge = justPressed(14);
    const rightEdge = justPressed(15);

    if (btnStart) {
      if (screen === 'playing' && engine.phase === 'play') setPaused(true);
      else if (screen === 'paused') setPaused(false);
    }
    if (screen === 'title') {
      if (leftEdge) {
        const idx = (NR.CLASS_ORDER.indexOf(selectedClass) + 2) % 3;
        selectedClass = NR.CLASS_ORDER[idx];
        engine.resetRun(selectedClass, true);
        renderTitleScreen();
      } else if (rightEdge) {
        const idx = (NR.CLASS_ORDER.indexOf(selectedClass) + 1) % 3;
        selectedClass = NR.CLASS_ORDER[idx];
        engine.resetRun(selectedClass, true);
        renderTitleScreen();
      } else if (btnA) {
        startNewRun(selectedClass);
      }
    } else if (screen === 'playing' && engine.phase === 'draft') {
      if (leftEdge) updateDraftFocus(draftFocusIdx - 1);
      else if (rightEdge) updateDraftFocus(draftFocusIdx + 1);
      else if (btnA) { $('draftOverlay').hidden = true; engine.pickDraftOption(draftFocusIdx); }
      else if (btnX) engine.rerollDraft();
    } else if (screen === 'result' && btnA) {
      startNewRun(selectedClass);
    } else if (screen === 'paused' && btnA) {
      setPaused(false);
    }
  }

  // Locale change handler
  i18n.onChange(() => {
    document.title = i18n.get('_meta.title') + ' · Neon Survivor Rush';
    if (screen === 'title') renderTitleScreen();
    else if (screen === 'paused') renderPauseScreen();
    else if (screen === 'playing') {
      syncStaticHud();
      if (engine.phase === 'draft') renderDraft(engine.draftOptions, engine.gold, engine.rerollCost);
    } else if (screen === 'result') {
      renderResult({
        victory: engine.phase === 'victory',
        wave: engine.wave,
        kills: engine.kills,
        score: engine.score,
        classId: selectedClass,
      });
    }
  });

  // Main animation loop
  let lastTs = performance.now();
  function frame(ts) {
    const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
    lastTs = ts;
    pollGamepad();

    if (engine.running) {
      engine.step(dt);
      const t0 = performance.now();
      renderer.render(engine);
      renderer.adaptQuality(performance.now() - t0);
      if (screen === 'playing' && ts - lastHudSync > 110) {
        lastHudSync = ts;
        syncDynamicHud();
      }
    } else {
      renderer.render(engine);
    }
    requestAnimationFrame(frame);
  }

  // Boot into animated dark-dungeon title screen
  engine.hideDemoHud = true;
  showTitle(true);
  renderer.render(engine);
  requestAnimationFrame(frame);

  i18n.ready.then(() => {
    document.title = i18n.get('_meta.title') + ' · Neon Survivor Rush';
    renderTitleScreen();
  });
})(window);
