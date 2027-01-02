// Pantallas, entrada táctil, deshacer, guardado y galería.
(function () {
  'use strict';
  const { U, W, H, X, M, K, makeCanvas, Scene, lineSVG, colorSVG } = ENGINE;
  const UNDO_STEPS = 8;
  const THUMB = 256;
  const THUMB_H = Math.round(THUMB * H / W);
  const SAVE_DELAY = 2500;
  const APP_VERSION = '16';
  const $ = (s) => document.querySelector(s);

  // ---------- Ajustes ----------
  const readJSON = (k) => { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch (_) { return {}; } };
  const writeJSON = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) { /* sin almacenamiento */ } };
  const configurableToolIds = ['bucket', 'pencil', 'sticker', 'rainbow', 'roller', 'glow'].filter((id) => TOOLS.brushes[id]);
  const alwaysAvailableToolIds = ['eraser'].filter((id) => TOOLS.brushes[id]);
  const visibleToolIds = [...configurableToolIds, ...alwaysAvailableToolIds];
  const savedSettings = readJSON('colorines.settings');
  const settings = Object.assign({ paintArea: 'drawing', enabledTools: configurableToolIds.slice(), sound: true, voice: true }, savedSettings);
  if (!Array.isArray(savedSettings.enabledTools)) settings.enabledTools = configurableToolIds.slice();
  settings.enabledTools = configurableToolIds.filter((id) => settings.enabledTools.includes(id));
  if (!settings.enabledTools.length) settings.enabledTools = ['pencil'];
  if (savedSettings.paintArea !== 'drawing' && savedSettings.paintArea !== 'frame') {
    settings.paintArea = savedSettings.clip === false ? 'frame' : 'drawing';
  }
  delete settings.clip;
  delete settings.left;
  const ui = Object.assign({ cat: ART.categories[0].id }, readJSON('colorines.ui'));
  if (!ART.categories.some((c) => c.id === ui.cat)) ui.cat = ART.categories[0].id;

  const state = { tool: 'pencil', color: TOOLS.colors[0], sizeIdx: 0, sticker: TOOLS.stickers[0], rollerDesign: TOOLS.rollerDesigns[0], hue: 0 };
  let swatchMode = null;

  const stage = $('#stage');
  const paint = stage.querySelector('.paint');
  const stick = stage.querySelector('.stickers');
  const lines = stage.querySelector('.lines');
  const flash = stage.querySelector('.flash');
  const fx = stage.querySelector('.fx');
  const FX_W = 512;
  const FX_H = 288;
  paint.width = stick.width = W;
  paint.height = stick.height = H;
  fx.width = FX_W;
  fx.height = FX_H;
  const fctx = fx.getContext('2d');
  const pctx = paint.getContext('2d');
  const sctx = stick.getContext('2d');
  const seg = makeCanvas(W, H);
  const gctx = seg.getContext('2d');
  const maskStage = makeCanvas(W, H);
  const maskStageCtx = maskStage.getContext('2d');

  function maskOnStage(mask) {
    maskStageCtx.clearRect(0, 0, W, H);
    maskStageCtx.drawImage(mask, 0, 0, M, M, X, 0, H, H);
    return maskStage;
  }

  let scene = null;          // dibujo abierto
  let ready = false;         // progreso cargado; hasta entonces se ignora el dedo
  let stickersUsed = false;
  let dirty = false;
  let saveTimer = 0;
  let openToken = 0;
  const thumbs = new Map();  // id → URL de la miniatura del progreso

  const toBlob = (c, type = 'image/png', q) => new Promise((res) => c.toBlob(res, type, q));

  function svgImage(markup, width, height = Math.round(width * H / W)) {
    return new Promise((resolve, reject) => {
      const svg = markup.replace('<svg ', `<svg width="${width}" height="${height}" `);
      const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = (e) => { URL.revokeObjectURL(url); reject(e); };
      img.src = url;
    });
  }

  function button(cls, html, label) {
    const b = document.createElement('button');
    b.className = cls;
    b.innerHTML = html;
    if (label) b.setAttribute('aria-label', label);
    return b;
  }

  // ---------- Pantallas ----------
  function show(id) {
    document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
    if (id === 'play') requestAnimationFrame(positionSelectedSwatch);
  }

  function route() {
    const h = decodeURIComponent(location.hash.slice(1));
    if (scene && h !== scene.drawing.id) {
      saveProgress();
      scene = null;
    }
    if (ART.byId[h]) {
      if (!scene) openDrawing(ART.byId[h]);
    } else if (h === 'galeria') {
      openGallery();
    } else {
      renderCards();
      show('home');
    }
  }

  // ---------- Inicio ----------
  function buildTabs() {
    const tabs = $('#tabs');
    for (const c of ART.categories) {
      const b = button('tab', `${c.icon}<span>${c.name}</span>`, c.name);
      b.dataset.cat = c.id;
      b.onclick = () => { ui.cat = c.id; writeJSON('colorines.ui', ui); renderCards(); };
      tabs.appendChild(b);
    }
  }

  function renderCards() {
    document.querySelectorAll('#tabs .tab').forEach((b) => b.classList.toggle('on', b.dataset.cat === ui.cat));
    const on = $('#tabs .tab.on');
    if (on) on.scrollIntoView({ block: 'nearest', inline: 'center' });
    const cat = ART.categories.find((c) => c.id === ui.cat);
    const cards = $('#cards');
    cards.innerHTML = '';
    for (const d of cat.drawings) {
      const html = thumbs.has(d.id) ? `<img src="${thumbs.get(d.id)}" alt="">` : colorSVG(d);
      const b = button('card', html, d.name);
      b.onclick = () => { location.hash = d.id; };
      cards.appendChild(b);
    }
  }

  function setThumb(id, blob) {
    if (thumbs.has(id)) URL.revokeObjectURL(thumbs.get(id));
    thumbs.set(id, URL.createObjectURL(blob));
  }

  function selectRandomDrawing(excludeId = null) {
    const candidates = ART.all().filter((drawing) => drawing.id !== excludeId);
    if (!candidates.length) return;
    location.hash = candidates[Math.floor(Math.random() * candidates.length)].id;
  }
  $('#random').onclick = () => selectRandomDrawing();
  $('#random-drawing').onclick = () => selectRandomDrawing(scene?.drawing.id);
  $('#gallery-btn').onclick = () => { location.hash = 'galeria'; };
  $('#gallery-back').onclick = () => { location.hash = ''; };

  // ---------- Abrir y guardar un dibujo ----------
  async function openDrawing(d) {
    const token = ++openToken;
    const sc = (scene = new Scene(d));
    ready = false;
    lines.innerHTML = lineSVG(d);
    pctx.fillStyle = '#fff';
    pctx.fillRect(0, 0, W, H);
    sctx.clearRect(0, 0, W, H);
    stickersUsed = false;
    dirty = false;
    clearUndo();
    show('play');
    AUDIO.say(d.name);

    svgImage(lineSVG(d), W, H).then((img) => { sc.lineImg = img; }).catch(() => {});
    try {
      const rec = await STORE.getProgress(d.id);
      if (rec && token === openToken) {
        await drawBlob(pctx, rec.paint, token);
        if (rec.stickers) {
          await drawBlob(sctx, rec.stickers, token);
          stickersUsed = true;
        }
      }
    } catch (_) { /* sin progreso guardado */ }
    if (token === openToken) ready = true;
  }

  async function drawBlob(g, blob, token) {
    const bmp = await createImageBitmap(blob);
    if (token === openToken) {
      const scale = Math.min(W / bmp.width, H / bmp.height);
      const width = bmp.width * scale, height = bmp.height * scale;
      g.drawImage(bmp, (W - width) / 2, (H - height) / 2, width, height);
    }
    bmp.close();
  }

  // Pintura + contorno + pegatinas en un solo lienzo.
  function composite(width, height = Math.round(width * H / W)) {
    const c = makeCanvas(width, height);
    const g = c.getContext('2d');
    g.drawImage(paint, 0, 0, width, height);
    if (scene.lineImg) g.drawImage(scene.lineImg, 0, 0, width, height);
    g.drawImage(stick, 0, 0, width, height);
    return c;
  }

  function markDirty() {
    dirty = true;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveProgress, SAVE_DELAY);
  }

  // Las copias de los lienzos se toman al momento; codificar y guardar sigue en segundo plano.
  function saveProgress() {
    clearTimeout(saveTimer);
    if (!scene || !dirty) return Promise.resolve();
    finishSticker();
    dirty = false;
    const id = scene.drawing.id;
    return Promise.all([
      toBlob(paint),
      stickersUsed ? toBlob(stick) : null,
      toBlob(composite(THUMB, THUMB_H), 'image/webp', 0.85),
    ])
      .then(([p, s, t]) => STORE.putProgress(id, { paint: p, stickers: s, thumb: t, updated: Date.now() })
        .then(() => {
          setThumb(id, t);
          if ($('#home').classList.contains('active')) renderCards();
        }))
      .catch(() => { /* sin almacenamiento: se pierde al cerrar */ });
  }

  document.addEventListener('visibilitychange', () => { if (document.hidden) saveProgress(); });
  window.addEventListener('pagehide', () => saveProgress());

  let saveMessageTimer = 0;
  let saveSpeechTimer = 0;

  function celebrateSavedDrawing(name) {
    const drawingName = (name || 'dibujo').toLowerCase();
    const messages = [
      '¡Lo has logrado!',
      `¡Qué bien te quedó tu dibujo de ${drawingName}!`,
      `¡Tu dibujo de ${drawingName} quedó genial!`,
    ];
    const message = messages[Math.floor(Math.random() * messages.length)];
    const output = $('#save-message');
    clearTimeout(saveMessageTimer);
    clearTimeout(saveSpeechTimer);
    output.textContent = message;
    output.hidden = false;
    saveSpeechTimer = setTimeout(() => AUDIO.say(message), 900);
    saveMessageTimer = setTimeout(() => { output.hidden = true; }, 3800);
  }

  async function takePhoto() {
    if (!scene || !ready) return;
    finishSticker();
    const drawingId = scene.drawing.id;
    const drawingName = scene.drawing.name || drawingId;
    flash.classList.remove('go');
    void flash.offsetWidth;
    flash.classList.add('go');
    AUDIO.shutter();
    setTimeout(AUDIO.cheer, 250);
    confetti();
    const blob = await toBlob(composite(W, H));
    try { await STORE.addArt({ drawing: drawingId, image: blob, created: Date.now() }); } catch (_) { /* sin almacenamiento */ }
    celebrateSavedDrawing(drawingName);
  }
  $('#photo').onclick = takePhoto;

  // Confeti sobre el dibujo al guardarlo.
  let confettiRaf = 0;
  function confetti() {
    const colors = TOOLS.colors.slice(0, 9);
    const parts = Array.from({ length: 90 }, () => ({
      x: FX_W / 2, y: FX_H * 0.45,
      vx: (Math.random() - 0.5) * 14, vy: -Math.random() * 13 - 4,
      r: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.4,
      w: 8 + Math.random() * 8, h: 5 + Math.random() * 5,
      c: colors[Math.floor(Math.random() * colors.length)],
    }));
    const t0 = performance.now();
    cancelAnimationFrame(confettiRaf);
    const frame = (now) => {
      fctx.clearRect(0, 0, FX_W, FX_H);
      if (now - t0 > 1800) return;
      for (const p of parts) {
        p.vy += 0.35; p.x += p.vx; p.y += p.vy; p.r += p.vr;
        fctx.save();
        fctx.translate(p.x, p.y);
        fctx.rotate(p.r);
        fctx.fillStyle = p.c;
        fctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        fctx.restore();
      }
      confettiRaf = requestAnimationFrame(frame);
    };
    confettiRaf = requestAnimationFrame(frame);
  }

  // ---------- Deshacer ----------
  const undo = [];
  const pool = [];
  const take = () => pool.pop() || makeCanvas(W, H);
  function copy(src) {
    const c = take();
    const g = c.getContext('2d');
    g.clearRect(0, 0, W, H);
    g.drawImage(src, 0, 0);
    return c;
  }
  function release(u) { pool.push(u.p); if (u.s) pool.push(u.s); }

  function pushUndo(includeStickers = false) {
    undo.push({ p: copy(paint), s: includeStickers && stickersUsed ? copy(stick) : null });
    if (undo.length > UNDO_STEPS) release(undo.shift());
    $('#undo').disabled = false;
  }
  function popUndo() {
    finishSticker();
    const u = undo.pop();
    if (!u) return;
    AUDIO.undo();
    pctx.drawImage(u.p, 0, 0);
    if (u.s) {
      sctx.clearRect(0, 0, W, H);
      sctx.drawImage(u.s, 0, 0);
    }
    release(u);
    $('#undo').disabled = undo.length === 0;
    markDirty();
  }
  function clearUndo() {
    while (undo.length) release(undo.pop());
    $('#undo').disabled = true;
  }

  // ---------- Pintar ----------
  let active = null;
  let rect = null;
  const toArt = (e) => {
    const x = ((e.clientX - rect.left) / rect.width) * W;
    const y = ((e.clientY - rect.top) / rect.height) * H;
    return { x: ((x - X) / H) * U, y: (y / H) * U };
  };

  stage.addEventListener('pointerdown', (e) => {
    if (active || !scene || !ready) return; // un solo dedo; se ignora la palma
    e.preventDefault();
    finishSticker();
    rect = stage.getBoundingClientRect();
    const p = toArt(e);
    if (state.tool === 'sticker') {
      stickersUsed = true;
      pushUndo(true);
      placeSticker(p);
      AUDIO.pop();
      markDirty();
      return;
    }
    if (state.tool === 'bucket') {
      const region = scene.regionAt(p.x, p.y);
      if (region >= 0 || settings.paintArea === 'frame') {
        pushUndo();
        fillRegion(region);
        AUDIO.tap();
        markDirty();
      }
      return;
    }
    pushUndo(Boolean(TOOLS.brushes[state.tool].erasesStickers));
    AUDIO.scribbleStart();
    try { stage.setPointerCapture(e.pointerId); } catch (_) { /* puntero ya liberado */ }
    active = {
      id: e.pointerId,
      last: p,
      pts: [{ x: p.x * K + X, y: p.y * K }],
      base: undo[undo.length - 1].p,
      brush: TOOLS.brushes[state.tool],
      mask: settings.paintArea === 'drawing' ? scene.drawingMask() : null,
      clip: null,
    };
    if (active.mask) active.clip = maskOnStage(active.mask);
    if (active.brush.whole) renderWhole();
    else drawSeg(p, p);
  });

  stage.addEventListener('pointermove', (e) => {
    if (!active || e.pointerId !== active.id) return;
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
    let moved = 0;
    for (const ev of evs.length ? evs : [e]) {
      const p = toArt(ev);
      const dx = p.x - active.last.x, dy = p.y - active.last.y;
      if (dx * dx + dy * dy < 0.5) continue;
      moved += Math.hypot(dx, dy);
      if (active.brush.whole) active.pts.push({ x: p.x * K + X, y: p.y * K });
      else drawSeg(active.last, p);
      active.last = p;
    }
    if (active.brush.whole && !wholeRaf) wholeRaf = requestAnimationFrame(renderWhole);
    AUDIO.scribbleSpeed(moved);
  });

  const endStroke = (e) => {
    if (!active || e.pointerId !== active.id) return;
    if (active.brush.whole) renderWhole();
    AUDIO.scribbleStop();
    active = null;
    markDirty();
  };
  stage.addEventListener('pointerup', endStroke);
  stage.addEventListener('pointercancel', endStroke);

  function fillRegion(index) {
    gctx.save();
    gctx.globalCompositeOperation = 'source-over';
    gctx.clearRect(0, 0, W, H);
    gctx.fillStyle = state.color;
    gctx.fillRect(0, 0, W, H);
    if (index >= 0) {
      gctx.globalCompositeOperation = 'destination-in';
      gctx.drawImage(maskOnStage(scene.mask(index)), 0, 0, W, H);
    }
    gctx.restore();
    pctx.drawImage(seg, 0, 0);
    gctx.clearRect(0, 0, W, H);
  }

  function drawSeg(a, b) {
    const br = active.brush;
    const w = TOOLS.sizes[state.sizeIdx] * K * (br.scale || 1);
    const A = { x: a.x * K + X, y: a.y * K };
    const B = { x: b.x * K + X, y: b.y * K };
    const pad = w / 2 + 2;
    const x0 = Math.max(0, Math.floor(Math.min(A.x, B.x) - pad));
    const y0 = Math.max(0, Math.floor(Math.min(A.y, B.y) - pad));
    const x1 = Math.min(W, Math.ceil(Math.max(A.x, B.x) + pad));
    const y1 = Math.min(H, Math.ceil(Math.max(A.y, B.y) + pad));
    const bw = x1 - x0, bh = y1 - y0;
    if (bw <= 0 || bh <= 0) return;

    if (active.mask) {
      // El trazo se dibuja aparte y se recorta con la máscara de la zona inicial.
      gctx.clearRect(x0, y0, bw, bh);
      br.seg(gctx, A, B, w, state);
      gctx.globalCompositeOperation = 'destination-in';
      gctx.drawImage(active.clip, x0, y0, bw, bh, x0, y0, bw, bh);
      gctx.globalCompositeOperation = 'source-over';
      pctx.drawImage(seg, x0, y0, bw, bh, x0, y0, bw, bh);
      gctx.clearRect(x0, y0, bw, bh);
    } else {
      br.seg(pctx, A, B, w, state);
    }

    if (br.erasesStickers && stickersUsed) {
      sctx.globalCompositeOperation = 'destination-out';
      TOOLS.line(sctx, A, B, w, '#000');
      sctx.globalCompositeOperation = 'source-over';
    }
  }

  // Pinceles de trazo completo: se repinta desde la copia previa al trazo.
  let wholeRaf = 0;
  function renderWhole() {
    if (wholeRaf) cancelAnimationFrame(wholeRaf);
    wholeRaf = 0;
    if (!active) return;
    const w = TOOLS.sizes[state.sizeIdx] * K;
    pctx.drawImage(active.base, 0, 0);
    if (active.mask) {
      gctx.clearRect(0, 0, W, H);
      active.brush.stroke(gctx, active.pts, w, state);
      gctx.globalCompositeOperation = 'destination-in';
      gctx.drawImage(active.clip, 0, 0, W, H);
      gctx.globalCompositeOperation = 'source-over';
      pctx.drawImage(seg, 0, 0);
      gctx.clearRect(0, 0, W, H);
    } else {
      active.brush.stroke(pctx, active.pts, w, state);
    }
  }

  // ---------- Pegatinas ----------
  let stickerAnim = null;
  const easeOutBack = (t) => 1 + 2.7 * Math.pow(t - 1, 3) + 1.7 * Math.pow(t - 1, 2);

  function drawEmoji(g, emoji, x, y, size) {
    g.font = `${size}px "Noto Color Emoji", "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(emoji, x, y);
  }

  function placeSticker(p) {
    const base = undo[undo.length - 1].s;
    const emoji = state.sticker;
    const size = TOOLS.stickerSizes[state.sizeIdx] * K;
    const t0 = performance.now();
    const render = (s) => {
      sctx.clearRect(0, 0, W, H);
      sctx.drawImage(base, 0, 0);
      drawEmoji(sctx, emoji, p.x * K + X, p.y * K, size * s);
    };
    stickerAnim = { done: () => render(1) };
    const frame = (now) => {
      if (!stickerAnim) return;
      const t = Math.min(1, (now - t0) / 240);
      render(easeOutBack(t));
      if (t < 1) requestAnimationFrame(frame);
      else stickerAnim = null;
    };
    requestAnimationFrame(frame);
  }

  function finishSticker() {
    if (!stickerAnim) return;
    const a = stickerAnim;
    stickerAnim = null;
    a.done();
  }

  // ---------- Panel ----------
  function buildPanel() {
    const tools = $('#tools');
    for (const id of visibleToolIds) {
      const br = TOOLS.brushes[id];
      const b = button('btn', br.icon, br.label || id);
      b.dataset.tool = id;
      b.onclick = () => {
        state.tool = id;
        AUDIO.tap();
        refresh();
        if (typeof b.animate === 'function') {
          b.animate(
            [{ transform: 'scale(1)' }, { transform: 'scale(1.15)' }, { transform: 'scale(1)' }],
            { duration: 250, easing: 'ease-out' },
          );
        }
      };
      tools.appendChild(b);
    }
    $('#size-toggle').onclick = () => {
      if (TOOLS.brushes[state.tool].fixedSize) return;
      state.sizeIdx = state.sizeIdx === 0 ? 1 : 0;
      AUDIO.tap();
      refresh();
    };
    $('#swatches').addEventListener('scroll', handleSwatchScroll, { passive: true });
    window.addEventListener('resize', () => requestAnimationFrame(positionSelectedSwatch), { passive: true });
    refresh();
  }

  function updateSwatchSelection() {
    const sw = $('#swatches');
    const active = swatchMode === 'stickers' ? state.sticker : swatchMode === 'roller' ? state.rollerDesign.id : state.color;
    sw.querySelectorAll('.swatch').forEach((b) => {
      const selected = b.dataset.swatch === active;
      b.classList.toggle('on', selected);
      b.setAttribute('aria-pressed', String(selected));
    });
  }

  function renderSwatches() {
    const sw = $('#swatches');
    const mode = state.tool === 'sticker' ? 'stickers' : state.tool === 'roller' ? 'roller' : 'colors';
    if (swatchMode !== mode) {
      swatchMode = mode;
      sw.innerHTML = '';
      sw.dataset.kind = mode;
      sw.setAttribute('role', 'group');
      sw.setAttribute('aria-label', mode === 'stickers' ? 'Selector de pegatinas' : mode === 'roller' ? 'Diseños del rodillo' : 'Selector de colores');
      const values = mode === 'stickers' ? TOOLS.stickers : mode === 'roller' ? TOOLS.rollerDesigns : TOOLS.colors;
      for (let copy = 0; copy < 3; copy++) {
        const cycle = document.createElement('div');
        cycle.className = 'swatch-cycle';
        if (copy !== 1) cycle.setAttribute('aria-hidden', 'true');
        values.forEach((item, index) => {
          const value = mode === 'roller' ? item.id : item;
          const label = mode === 'stickers' ? `Pegatina ${item}` : mode === 'roller' ? item.label : (TOOLS.colorNames[item] || item);
          const motifs = mode === 'roller' ? Array.from({ length: 4 }, () => `<span class="roller-motif">${item.icon}</span>`).join('') : '';
          const preview = mode === 'stickers' ? item : mode === 'roller' ? `<span class="roller-preview" aria-hidden="true">${motifs}</span>` : '';
          const className = `swatch${mode === 'stickers' ? ' emoji' : ''}${mode === 'roller' ? ' roller-design' : ''}`;
          const b = button(className, preview, label);
          b.type = 'button';
          b.dataset.swatch = value;
          b.dataset.index = String(index);
          if (mode === 'colors') b.style.background = item;
          if (mode === 'roller') b.style.background = item.background;
          if (copy !== 1) b.tabIndex = -1;
          b.onclick = () => {
            if (mode === 'stickers') {
              state.sticker = item;
            } else if (mode === 'roller') {
              state.rollerDesign = item;
            } else {
              state.color = item;
              AUDIO.say(TOOLS.colorNames[item]);
              if (state.tool === 'eraser') state.tool = 'pencil';
            }
            AUDIO.tap();
            refresh();
          };
          cycle.appendChild(b);
        });
        sw.appendChild(cycle);
      }
      requestAnimationFrame(positionSelectedSwatch);
    }
    updateSwatchSelection();
  }

  function positionSelectedSwatch() {
    const sw = $('#swatches');
    if (!sw || !sw.children.length || !sw.clientHeight) return;
    const middle = sw.children[1];
    const active = middle.querySelector('.swatch.on');
    if (!active) return;
    const rect = sw.getBoundingClientRect();
    const itemRect = active.getBoundingClientRect();
    const middleTop = middle.getBoundingClientRect().top - rect.top + sw.scrollTop;
    const cycleHeight = middle.getBoundingClientRect().height;
    const preferred = itemRect.top - rect.top + sw.scrollTop + itemRect.height / 2 - sw.clientHeight / 2;
    const maxTop = Math.max(middleTop, middleTop + cycleHeight - sw.clientHeight);
    sw.scrollTop = Math.min(maxTop, Math.max(middleTop, preferred));
  }

  function handleSwatchScroll() {
    const sw = $('#swatches');
    if (!sw || sw.children.length < 3) return;
    const first = sw.children[0];
    const middle = sw.children[1];
    const step = middle.offsetTop - first.offsetTop;
    if (!step) return;
    const middleTop = middle.offsetTop;
    if (sw.scrollTop < middleTop) sw.scrollTop += step;
    else if (sw.scrollTop >= middleTop + step) sw.scrollTop -= step;
  }

  function refresh() {
    if (!alwaysAvailableToolIds.includes(state.tool) && !settings.enabledTools.includes(state.tool)) state.tool = settings.enabledTools[0] || 'pencil';
    document.querySelectorAll('#tools .btn').forEach((b) => {
      b.hidden = !alwaysAvailableToolIds.includes(b.dataset.tool) && !settings.enabledTools.includes(b.dataset.tool);
    });
    document.querySelectorAll('#tools .btn').forEach((b) => b.classList.toggle('on', b.dataset.tool === state.tool));
    const fixedSize = Boolean(TOOLS.brushes[state.tool].fixedSize);
    const sizeToggle = $('#size-toggle');
    const currentSize = state.sizeIdx === 0 ? 'mediano' : 'grande';
    const nextSize = state.sizeIdx === 0 ? 'grande' : 'mediano';
    sizeToggle.disabled = fixedSize;
    sizeToggle.dataset.size = String(state.sizeIdx);
    sizeToggle.setAttribute('aria-disabled', String(fixedSize));
    sizeToggle.setAttribute('aria-pressed', String(state.sizeIdx === 1));
    sizeToggle.setAttribute('aria-label', `Tamaño ${currentSize}; toca para cambiar a ${nextSize}`);
    sizeToggle.querySelector('.size-dot').style.backgroundColor = state.color;
    renderSwatches();
  }

  // Mantener pulsado (evita que el niño salga o abra ajustes sin querer).
  function holdButton(btn, ms, fn) {
    let t0 = 0, raf = 0;
    const stop = () => { cancelAnimationFrame(raf); raf = 0; btn.style.setProperty('--p', 0); };
    const tick = (now) => {
      const p = Math.min(1, (now - t0) / ms);
      btn.style.setProperty('--p', (p * 100).toFixed(1));
      if (p >= 1) { stop(); fn(); } else raf = requestAnimationFrame(tick);
    };
    btn.addEventListener('pointerdown', () => { t0 = performance.now(); raf = requestAnimationFrame(tick); });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => btn.addEventListener(ev, () => { if (raf) stop(); }));
  }

  // Doble toque para acciones que borran.
  function doubleTap(btn, fn) {
    let timer = 0;
    btn.addEventListener('click', () => {
      if (btn.classList.contains('armed')) {
        clearTimeout(timer);
        btn.classList.remove('armed');
        fn();
      } else {
        btn.classList.add('armed');
        timer = setTimeout(() => btn.classList.remove('armed'), 1500);
      }
    });
  }

  holdButton($('#back'), 700, () => { location.hash = ''; });
  $('#undo').onclick = popUndo;
  doubleTap($('#clear'), () => {
    finishSticker();
    pushUndo(true);
    AUDIO.whoosh();
    pctx.fillStyle = '#fff';
    pctx.fillRect(0, 0, W, H);
    sctx.clearRect(0, 0, W, H);
    markDirty();
  });

  // ---------- Galería ----------
  let galleryUrls = [];
  let viewing = null;

  async function openGallery() {
    show('gallery');
    galleryUrls.forEach((u) => URL.revokeObjectURL(u));
    galleryUrls = [];
    const grid = $('#gallery-grid');
    grid.innerHTML = '';
    let items = [];
    try { items = await STORE.listArt(); } catch (_) { /* sin almacenamiento */ }
    items.sort((a, b) => b.created - a.created);
    $('#gallery-empty').hidden = items.length > 0;
    for (const it of items) {
      const url = URL.createObjectURL(it.image);
      galleryUrls.push(url);
      const b = button('card', `<img src="${url}" alt="">`, 'Dibujo guardado');
      b.onclick = () => openViewer(it, url);
      grid.appendChild(b);
    }
  }

  const fileOf = (it) => new File([it.image], `colorines-${it.drawing}-${it.id}.png`, { type: 'image/png' });
  function canShareFiles() {
    try { return !!navigator.canShare && navigator.canShare({ files: [new File([''], 'x.png', { type: 'image/png' })] }); }
    catch (_) { return false; }
  }

  function openViewer(it, url) {
    viewing = it;
    $('#viewer-pic').innerHTML = `<img src="${url}" alt="Dibujo guardado">`;
    $('#share').hidden = !canShareFiles();
    $('#viewer').hidden = false;
  }
  function closeViewer() {
    $('#viewer').hidden = true;
    viewing = null;
  }

  $('#close-viewer').onclick = closeViewer;
  $('#share').onclick = async () => {
    if (!viewing) return;
    try { await navigator.share({ files: [fileOf(viewing)], title: 'Mi dibujo' }); } catch (_) { /* cancelado */ }
  };
  $('#download').onclick = () => {
    if (!viewing) return;
    const a = document.createElement('a');
    const url = URL.createObjectURL(viewing.image);
    a.href = url;
    a.download = fileOf(viewing).name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  doubleTap($('#delete-art'), async () => {
    if (!viewing) return;
    try { await STORE.deleteArt(viewing.id); } catch (_) { /* sin almacenamiento */ }
    closeViewer();
    openGallery();
  });

  // ---------- Ajustes de adulto ----------
  function applySettings() {
    document.querySelectorAll('#paint-area-options input').forEach((input) => { input.checked = input.value === settings.paintArea; });
    document.querySelectorAll('[data-enabled-tool]').forEach((input) => { input.checked = settings.enabledTools.includes(input.dataset.enabledTool); });
    $('#opt-sound b').textContent = settings.sound ? 'Sí' : 'No';
    $('#opt-voice b').textContent = settings.voice ? 'Sí' : 'No';
    AUDIO.enabled = settings.sound;
    AUDIO.voice = settings.voice;
  }
  function toggleSetting(key) {
    settings[key] = !settings[key];
    writeJSON('colorines.settings', settings);
    applySettings();
  }

  holdButton($('#settings-btn'), 2000, () => { $('#settings').hidden = false; });
  $('#close-settings').onclick = () => { $('#settings').hidden = true; };
  $('#paint-area-options').addEventListener('change', (e) => {
    if (!e.target.matches('input[name="paint-area"]')) return;
    settings.paintArea = e.target.value === 'frame' ? 'frame' : 'drawing';
    writeJSON('colorines.settings', settings);
    applySettings();
  });
  document.querySelectorAll('[data-enabled-tool]').forEach((input) => input.addEventListener('change', () => {
    const selected = [...document.querySelectorAll('[data-enabled-tool]:checked')].map((check) => check.dataset.enabledTool);
    if (!selected.length) { input.checked = true; return; }
    settings.enabledTools = configurableToolIds.filter((id) => selected.includes(id));
    writeJSON('colorines.settings', settings);
    applySettings();
    refresh();
  }));
  $('#opt-sound').onclick = () => toggleSetting('sound');
  $('#opt-voice').onclick = () => toggleSetting('voice');
  $('#about-version').textContent = `Versión ${APP_VERSION}`;
  $('#open-about').onclick = () => { $('#about').hidden = false; };
  $('#close-about').onclick = () => { $('#about').hidden = true; };
  doubleTap($('#opt-wipe'), async () => {
    try { await STORE.clearProgress(); } catch (_) { /* sin almacenamiento */ }
    thumbs.forEach((u) => URL.revokeObjectURL(u));
    thumbs.clear();
    renderCards();
  });

  // ---------- Inicio de la app ----------
  document.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('pointerdown', AUDIO.unlock, true);
  // Evitar que un pellizco amplíe la pantalla mientras se está pintando.
  const playScreen = $('#play');
  const preventPinchZoom = (e) => {
    if (e.touches && e.touches.length > 1) e.preventDefault();
  };
  ['touchstart', 'touchmove'].forEach((ev) => {
    playScreen.addEventListener(ev, preventPinchZoom, { passive: false });
  });
  ['gesturestart', 'gesturechange'].forEach((ev) => {
    playScreen.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
  });
  window.addEventListener('hashchange', route);

  // Funcionar sin internet (solo en https o localhost).
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    navigator.serviceWorker.register('sw.js').catch(() => { /* sin modo offline */ });
  }

  buildTabs();
  buildPanel();
  applySettings();
  route();
  STORE.allThumbs()
    .then((m) => {
      m.forEach((blob, id) => setThumb(id, blob));
      if (!scene) renderCards();
    })
    .catch(() => { /* sin almacenamiento */ });
})();
