// Colores, tamaños, pinceles y pegatinas.
(function () {
  'use strict';
  const { K } = ENGINE;

  function line(g, a, b, w, color) {
    g.strokeStyle = color;
    g.lineWidth = w;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(a.x, a.y);
    g.lineTo(b.x, b.y);
    g.stroke();
  }

  const rollerTiles = new WeakMap();

  function rollerTile(design, width) {
    const size = Math.max(32, Math.round(width * 1.45));
    let cache = rollerTiles.get(design);
    if (!cache) { cache = new Map(); rollerTiles.set(design, cache); }
    if (cache.has(size)) return cache.get(size);

    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = design.background;
    ctx.fillRect(0, 0, size, size);
    ctx.font = `${Math.round(size * 0.68)}px "Noto Color Emoji", "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(design.icon, size / 2, size / 2);
    cache.set(size, canvas);
    return canvas;
  }

  const rollerDesigns = [
    { id: 'hearts', icon: '❤️', label: 'Corazones rojos sobre rosa', background: '#ffb3d9' },
    { id: 'stars', icon: '⭐', label: 'Estrellas amarillas sobre azul', background: '#345e9f' },
    { id: 'flowers', icon: '🌼', label: 'Flores sobre verde', background: '#8bd346' },
    { id: 'rainbow', icon: '🌈', label: 'Arcoíris sobre celeste', background: '#b9e7fa' },
    { id: 'fish', icon: '🐠', label: 'Peces sobre turquesa', background: '#8de0d6' },
    { id: 'clouds', icon: '☁️', label: 'Nubes blancas sobre violeta', background: '#a05cf0' },
  ];

  const rollerIcon = '<svg class="roller-icon" viewBox="0 0 64 64" aria-hidden="true"><rect x="7" y="8" width="36" height="18" rx="4" fill="#ff8c42" stroke="#2b2d42" stroke-width="4"/><path d="M43 17h7a5 5 0 0 1 5 5v10a7 7 0 0 1-7 7H30v13" fill="none" stroke="#2b2d42" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/><path d="M25 55h10" fill="none" stroke="#2b2d42" stroke-width="5" stroke-linecap="round"/></svg>';

  window.TOOLS = {
    line,

    colors: [
      '#ff3b30', '#ff9500', '#ffd60a',
      '#8bd346', '#20b25a', '#5ac8fa',
      '#0a6cff', '#a05cf0', '#ff6fb5',
      '#a2694b', '#2b2d42', '#ffffff',
      '#d4a017', '#18b7b0', '#8e939b',
    ],

    // Lo que dice la voz al elegir cada color.
    colorNames: {
      '#ff3b30': 'Rojo', '#ff9500': 'Naranja', '#ffd60a': 'Amarillo',
      '#8bd346': 'Verde claro', '#20b25a': 'Verde', '#5ac8fa': 'Celeste',
      '#0a6cff': 'Azul', '#a05cf0': 'Morado', '#ff6fb5': 'Rosa',
      '#a2694b': 'Marrón', '#2b2d42': 'Negro', '#ffffff': 'Blanco',
      '#d4a017': 'Dorado', '#18b7b0': 'Turquesa', '#8e939b': 'Gris',
    },

    stickers: ['⭐', '❤️', '🌸', '🦋', '🐞', '🌈', '☀️', '🎈', '🐟', '🍎', '🚗', '🐶'],
    rollerDesigns,

    // Grosor del trazo y tamaño de las pegatinas, en unidades del dibujo.
    sizes: [26, 44],
    stickerSizes: [80, 115],

    brushes: {
      pencil: {
        icon: '✏️',
        seg(g, a, b, w, st) { line(g, a, b, w, st.color); },
      },
      // Se dibuja el trazo completo de una vez para que el centro blanco no quede cortado.
      glow: {
        icon: '✨',
        whole: true,
        stroke(g, pts, w, st) {
          g.save();
          g.lineCap = 'round';
          g.lineJoin = 'round';
          g.beginPath();
          g.moveTo(pts[0].x, pts[0].y);
          for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
          if (pts.length === 1) g.lineTo(pts[0].x + 0.1, pts[0].y);
          g.shadowColor = st.color;
          g.shadowBlur = 14 * K;
          g.strokeStyle = st.color;
          g.lineWidth = w * 0.8;
          g.stroke();
          g.shadowBlur = 0;
          g.strokeStyle = 'rgba(255,255,255,0.9)';
          g.lineWidth = w * 0.3;
          g.stroke();
          g.restore();
        },
      },
      rainbow: {
        icon: '🌈',
        seg(g, a, b, w, st) {
          st.hue = (st.hue + Math.hypot(b.x - a.x, b.y - a.y) * 0.25) % 360;
          line(g, a, b, w, `hsl(${st.hue.toFixed(0)} 90% 58%)`);
        },
      },
      roller: {
        icon: rollerIcon,
        label: 'Rodillo con diseños',
        whole: true,
        stroke(g, pts, w, st) {
          const design = st.rollerDesign || rollerDesigns[0];
          const pattern = g.createPattern(rollerTile(design, w), 'repeat');
          g.save();
          g.lineCap = 'round';
          g.lineJoin = 'round';
          g.lineWidth = w;
          g.strokeStyle = pattern || design.background;
          g.beginPath();
          g.moveTo(pts[0].x, pts[0].y);
          for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
          if (pts.length === 1) g.lineTo(pts[0].x + 0.1, pts[0].y);
          g.stroke();
          g.restore();
        },
      },
      sticker: { icon: '⭐', tap: true },
      eraser: {
        icon: '<svg class="eraser-icon" viewBox="0 0 64 64" aria-hidden="true"><g transform="rotate(-35 32 32)"><rect x="10" y="18" width="44" height="28" rx="6" fill="#f178a8" stroke="#2b2d42" stroke-width="4"/><path d="M38 18v28" stroke="#fff" stroke-width="8"/><path d="M44 19v26" stroke="#5ac8fa" stroke-width="8"/></g></svg>',
        label: 'Borrador',
        fixedSize: true,
        scale: 1.3,
        erasesStickers: true,
        seg(g, a, b, w) { line(g, a, b, w, '#ffffff'); },
      },
      bucket: {
        icon: '🪣',
        label: 'Balde de relleno',
        fixedSize: true,
        tap: true,
      },
    },
  };
})();
