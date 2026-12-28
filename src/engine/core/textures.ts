import * as THREE from 'three';

const cache = new Map<string, unknown>();

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

interface TextureOptions {
  repeatX?: number;
  repeatY?: number;
  srgb?: boolean;
  anisotropy?: number;
}

function finalizeTexture(canvas: HTMLCanvasElement, opts: TextureOptions = {}): THREE.CanvasTexture {
  const { repeatX = 1, repeatY = 1, srgb = true, anisotropy = 4 } = opts;
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export interface TexturePair {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

export interface EmissiveTexturePair {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
}

/**
 * Warm Jaipur mustard-ochre masonry/stucco matching real AB1, AB2, AB3, Old Mess & Gate 2
 * (verified from YouTube frames step_689_shot_3, step_733_shot_1, step_637).
 */
export function getSandstoneTextures(repeatX = 4, repeatY = 2): TexturePair {
  const key = `sandstone_${repeatX}_${repeatY}`;
  if (cache.has(key)) return cache.get(key) as TexturePair;

  const w = 512;
  const h = 512;
  const col = document.createElement('canvas');
  col.width = w;
  col.height = h;
  const ctx = col.getContext('2d')!;

  const bump = document.createElement('canvas');
  bump.width = w;
  bump.height = h;
  const bctx = bump.getContext('2d')!;

  const rng = seededRandom(101);
  ctx.fillStyle = '#dda03b';
  ctx.fillRect(0, 0, w, h);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, w, h);

  const rows = 8;
  const rowH = h / rows;
  for (let r = 0; r < rows; r++) {
    const cols = 4;
    const colW = w / cols;
    const offset = (r % 2) * (colW * 0.5);
    for (let c = -1; c <= cols; c++) {
      const x = c * colW + offset;
      const y = r * rowH;
      const shade = Math.floor((rng() - 0.5) * 20);
      const red = Math.min(255, Math.max(0, 224 + shade));
      const grn = Math.min(255, Math.max(0, 165 + Math.floor(shade * 0.85)));
      const blu = Math.min(255, Math.max(0, 62 + Math.floor(shade * 0.6)));
      ctx.fillStyle = `rgb(${red},${grn},${blu})`;
      ctx.fillRect(x + 1, y + 1, colW - 2, rowH - 2);

      for (let i = 0; i < 40; i++) {
        const gx = x + 2 + rng() * (colW - 4);
        const gy = y + 2 + rng() * (rowH - 4);
        ctx.fillStyle = rng() > 0.5 ? 'rgba(255,240,195,0.1)' : 'rgba(130,82,20,0.08)';
        ctx.fillRect(gx, gy, 3, 2);
      }

      const bVal = 132 + Math.floor((rng() - 0.5) * 28);
      bctx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
      bctx.fillRect(x + 2, y + 2, colW - 4, rowH - 4);
    }
    ctx.fillStyle = '#bd8328';
    ctx.fillRect(0, r * rowH, w, 2);
    bctx.fillStyle = '#555555';
    bctx.fillRect(0, r * rowH, w, 2);
  }

  const pair: TexturePair = {
    map: finalizeTexture(col, { repeatX, repeatY, srgb: true }),
    bumpMap: finalizeTexture(bump, { repeatX, repeatY, srgb: false }),
  };
  cache.set(key, pair);
  return pair;
}

/**
 * ICONIC MUJ Dome: Bright saffron-yellow shells separated by crisp WHITE vertical ribs!
 * Verified directly from YouTube frames step_687_shot_1 & step_637.
 */
export function getDomeRibTexture(): TexturePair {
  const key = 'dome_ribs';
  if (cache.has(key)) return cache.get(key) as TexturePair;

  const w = 512;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  const bump = document.createElement('canvas');
  bump.width = w;
  bump.height = h;
  const bctx = bump.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#f8c531');
  grad.addColorStop(0.35, '#f4b41a');
  grad.addColorStop(0.8, '#e49b12');
  grad.addColorStop(1, '#c9820a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  bctx.fillStyle = '#707070';
  bctx.fillRect(0, 0, w, h);

  const ribs = 16;
  const ribW = w / ribs;
  for (let i = 0; i < ribs; i++) {
    const x = i * ribW;
    // Soft shading inside each saffron-yellow gore
    const rg = ctx.createLinearGradient(x, 0, x + ribW, 0);
    rg.addColorStop(0, 'rgba(130,80,5,0.28)');
    rg.addColorStop(0.2, 'rgba(255,235,140,0.18)');
    rg.addColorStop(0.5, 'rgba(255,220,100,0.06)');
    rg.addColorStop(0.8, 'rgba(140,85,5,0.18)');
    rg.addColorStop(1, 'rgba(110,65,4,0.3)');
    ctx.fillStyle = rg;
    ctx.fillRect(x, 0, ribW, h);

    // Crisp WHITE raised vertical rib!
    ctx.fillStyle = '#f9f7f2';
    ctx.fillRect(x, 0, 6, h);
    ctx.fillStyle = '#dcd5c7';
    ctx.fillRect(x + 6, 0, 2, h);

    bctx.fillStyle = '#f0f0f0';
    bctx.fillRect(x, 0, 7, h);
  }

  // White decorative horizontal cornice rings
  ctx.fillStyle = '#f7f4ee';
  ctx.fillRect(0, h - 18, w, 12);
  ctx.fillRect(0, 14, w, 10);

  const pair: TexturePair = {
    map: finalizeTexture(c, { repeatX: 2, repeatY: 1, srgb: true }),
    bumpMap: finalizeTexture(bump, { repeatX: 2, repeatY: 1, srgb: false }),
  };
  cache.set(key, pair);
  return pair;
}

/**
 * Crisp WHITE decorative Rajasthani geometric Jaali lattice screens
 * verified from AB2 exterior/classroom frames step_733_shot_1 & step_738_shot_1.
 */
export function getJaliTexture(repeatX = 3, repeatY = 2): THREE.CanvasTexture {
  const key = `jali_${repeatX}_${repeatY}`;
  if (cache.has(key)) return cache.get(key) as THREE.CanvasTexture;

  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#3b4958';
  ctx.fillRect(0, 0, s, s);

  const step = 64;
  for (let y = 0; y < s; y += step) {
    for (let x = 0; x < s; x += step) {
      const cx = x + step / 2;
      const cy = y + step / 2;

      ctx.strokeStyle = '#f5f2ec';
      ctx.lineWidth = 9;
      ctx.strokeRect(x + 2, y + 2, step - 4, step - 4);

      ctx.beginPath();
      ctx.moveTo(cx, y + 4);
      ctx.lineTo(x + step - 4, cy);
      ctx.lineTo(cx, y + step - 4);
      ctx.lineTo(x + 4, cy);
      ctx.closePath();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 7;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, 11, 0, Math.PI * 2);
      ctx.fillStyle = '#f2eee6';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(cx, cy, 5, 0, Math.PI * 2);
      ctx.fillStyle = '#2d3b48';
      ctx.fill();
    }
  }

  const tex = finalizeTexture(c, { repeatX, repeatY, srgb: true });
  cache.set(key, tex);
  return tex;
}

/**
 * Dome Atrium polished brown-and-cream checkerboard marble flooring (step_689_shot_1).
 */
export function getMarbleFloorTexture(repeatX = 6, repeatY = 6): THREE.CanvasTexture {
  const key = `marble_${repeatX}_${repeatY}`;
  if (cache.has(key)) return cache.get(key) as THREE.CanvasTexture;

  const s = 512;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const rng = seededRandom(202);

  const tiles = 4;
  const t = s / tiles;
  for (let r = 0; r < tiles; r++) {
    for (let col = 0; col < tiles; col++) {
      const alt = (r + col) % 2 === 0;
      ctx.fillStyle = alt ? '#f3ebdf' : '#8e735c';
      ctx.fillRect(col * t, r * t, t, t);

      ctx.strokeStyle = alt ? 'rgba(180,155,125,0.2)' : 'rgba(240,220,195,0.16)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(col * t + rng() * t, r * t);
      ctx.bezierCurveTo(
        col * t + rng() * t,
        r * t + t * 0.4,
        col * t + rng() * t,
        r * t + t * 0.6,
        col * t + rng() * t,
        r * t + t
      );
      ctx.stroke();
    }
  }

  ctx.strokeStyle = '#c4b19a';
  ctx.lineWidth = 2;
  for (let i = 0; i <= tiles; i++) {
    ctx.beginPath();
    ctx.moveTo(i * t, 0);
    ctx.lineTo(i * t, s);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i * t);
    ctx.lineTo(s, i * t);
    ctx.stroke();
  }

  const tex = finalizeTexture(c, { repeatX, repeatY, srgb: true });
  cache.set(key, tex);
  return tex;
}

export function getPaverTexture(repeatX = 10, repeatY = 10): THREE.CanvasTexture {
  const key = `paver_${repeatX}_${repeatY}`;
  if (cache.has(key)) return cache.get(key) as THREE.CanvasTexture;

  const s = 512;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const rng = seededRandom(303);

  ctx.fillStyle = '#9c9286';
  ctx.fillRect(0, 0, s, s);

  const rows = 8;
  const cols = 8;
  const rw = s / cols;
  const rh = s / rows;
  const palette = ['#ddd2c1', '#cfbfa8', '#e3d9c8', '#c6aa93', '#d6c6b1'];
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * (rw / 2);
    for (let col = -1; col <= cols; col++) {
      ctx.fillStyle = palette[Math.floor(rng() * palette.length)];
      ctx.fillRect(col * rw + off + 2, r * rh + 2, rw - 4, rh - 4);
    }
  }

  const tex = finalizeTexture(c, { repeatX, repeatY, srgb: true });
  cache.set(key, tex);
  return tex;
}

export function getGrassTexture(repeatX = 18, repeatY = 18): THREE.CanvasTexture {
  const key = `grass_${repeatX}_${repeatY}`;
  if (cache.has(key)) return cache.get(key) as THREE.CanvasTexture;

  const s = 512;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const rng = seededRandom(404);

  ctx.fillStyle = '#4e8238';
  ctx.fillRect(0, 0, s, s);

  for (let i = 0; i < 8; i++) {
    if (i % 2 === 0) {
      ctx.fillStyle = 'rgba(130,180,82,0.12)';
      ctx.fillRect(i * (s / 8), 0, s / 8, s);
    }
  }

  for (let i = 0; i < 4200; i++) {
    const x = rng() * s;
    const y = rng() * s;
    const tone = rng();
    ctx.fillStyle =
      tone < 0.33
        ? 'rgba(56,102,40,0.45)'
        : tone < 0.66
          ? 'rgba(98,148,58,0.45)'
          : 'rgba(132,168,74,0.32)';
    ctx.fillRect(x, y, 2 + rng() * 3, 2 + rng() * 3);
  }

  const tex = finalizeTexture(c, { repeatX, repeatY, srgb: true });
  cache.set(key, tex);
  return tex;
}

export function getCricketFieldTexture(): THREE.CanvasTexture {
  const key = 'cricket_field';
  if (cache.has(key)) return cache.get(key) as THREE.CanvasTexture;

  const w = 1024;
  const h = 768;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#3f7f35';
  ctx.fillRect(0, 0, w, h);
  for (let x = 0; x < w; x += 64) {
    ctx.fillStyle = x % 128 === 0 ? 'rgba(95,160,68,0.22)' : 'rgba(35,70,28,0.12)';
    ctx.fillRect(x, 0, 64, h);
  }

  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 4;
  ctx.strokeRect(56, 56, w - 112, h - 112);
  ctx.beginPath();
  ctx.moveTo(w / 2, 56);
  ctx.lineTo(w / 2, h - 56);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(w / 2, h / 2, 74, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeRect(56, h / 2 - 130, 110, 260);
  ctx.strokeRect(w - 166, h / 2 - 130, 110, 260);

  ctx.save();
  ctx.setLineDash([14, 12]);
  ctx.strokeStyle = 'rgba(255,245,215,0.5)';
  ctx.beginPath();
  ctx.ellipse(w / 2, h / 2, 230, 175, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = '#c8aa7e';
  ctx.fillRect(w / 2 - 82, h / 2 - 16, 164, 32);
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(w / 2 - 64, h / 2 - 16);
  ctx.lineTo(w / 2 - 64, h / 2 + 16);
  ctx.moveTo(w / 2 + 64, h / 2 - 16);
  ctx.lineTo(w / 2 + 64, h / 2 + 16);
  ctx.stroke();

  const tex = finalizeTexture(c, { repeatX: 1, repeatY: 1, srgb: true });
  cache.set(key, tex);
  return tex;
}

export function getAsphaltTexture(repeatX = 16, repeatY = 1): THREE.CanvasTexture {
  const key = `asphalt_${repeatX}_${repeatY}`;
  if (cache.has(key)) return cache.get(key) as THREE.CanvasTexture;

  const w = 512;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const rng = seededRandom(505);

  ctx.fillStyle = '#33363c';
  ctx.fillRect(0, 0, w, h);

  for (let i = 0; i < 3600; i++) {
    const v = 42 + Math.floor(rng() * 34);
    ctx.fillStyle = `rgb(${v},${v},${v + 2})`;
    ctx.fillRect(rng() * w, rng() * h, 2, 2);
  }

  ctx.fillStyle = '#f2b426';
  ctx.fillRect(0, 14, w, 8);
  ctx.fillRect(0, h - 22, w, 8);

  ctx.fillStyle = '#f2f0e6';
  ctx.fillRect(0, h / 2 - 6, w, 4);
  ctx.fillRect(0, h / 2 + 2, w, 4);

  ctx.fillStyle = '#e8e8e8';
  for (let x = 16; x < w; x += 96) {
    ctx.fillRect(x, h * 0.25 - 3, 52, 6);
    ctx.fillRect(x, h * 0.75 - 3, 52, 6);
  }

  const tex = finalizeTexture(c, { repeatX, repeatY, srgb: true });
  cache.set(key, tex);
  return tex;
}

export function getGlassFacadeTextures(repeatX = 3, repeatY = 2): EmissiveTexturePair {
  const key = `glass_${repeatX}_${repeatY}`;
  if (cache.has(key)) return cache.get(key) as EmissiveTexturePair;

  const w = 512;
  const h = 512;
  const col = document.createElement('canvas');
  col.width = w;
  col.height = h;
  const ctx = col.getContext('2d')!;

  const em = document.createElement('canvas');
  em.width = w;
  em.height = h;
  const ectx = em.getContext('2d')!;

  const rng = seededRandom(606);
  ctx.fillStyle = '#1b2b3a';
  ctx.fillRect(0, 0, w, h);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, w, h);

  const rows = 4;
  const cols = 6;
  const cw = w / cols;
  const ch = h / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const g = ctx.createLinearGradient(c * cw, r * ch, c * cw + cw, r * ch + ch);
      g.addColorStop(0, '#3a607f');
      g.addColorStop(0.5, '#224461');
      g.addColorStop(1, '#162b3e');
      ctx.fillStyle = g;
      ctx.fillRect(c * cw + 4, r * ch + 6, cw - 8, ch - 12);

      ctx.fillStyle = 'rgba(255,245,220,0.12)';
      ctx.fillRect(c * cw + 8, r * ch + 10, cw * 0.28, ch - 20);

      if (rng() > 0.42) {
        const warm = rng() > 0.35;
        ectx.fillStyle = warm
          ? `rgba(255, ${195 + Math.floor(rng() * 40)}, 115, ${0.55 + rng() * 0.4})`
          : `rgba(175, 225, 255, ${0.35 + rng() * 0.35})`;
        ectx.fillRect(c * cw + 6, r * ch + 8, cw - 12, ch - 16);
      }
    }
  }

  ctx.strokeStyle = '#313942';
  ctx.lineWidth = 6;
  for (let c = 0; c <= cols; c++) {
    ctx.beginPath();
    ctx.moveTo(c * cw, 0);
    ctx.lineTo(c * cw, h);
    ctx.stroke();
  }
  for (let r = 0; r <= rows; r++) {
    ctx.beginPath();
    ctx.moveTo(0, r * ch);
    ctx.lineTo(w, r * ch);
    ctx.stroke();
  }

  const pair: EmissiveTexturePair = {
    map: finalizeTexture(col, { repeatX, repeatY, srgb: true }),
    emissiveMap: finalizeTexture(em, { repeatX, repeatY, srgb: true }),
  };
  cache.set(key, pair);
  return pair;
}

/**
 * Authentic GHS Hostel Block facades verified from YouTube frames step_127_shot_3 & step_168_shot_1:
 * Mustard-yellow (#ebb038) or Coral-peach (#f0bc8d) stucco with crisp WHITE-framed louvered windows,
 * exterior security grilles, and white projecting chajjas!
 */
export function getHostelWallTextures(tint = '#ebb038'): EmissiveTexturePair {
  const key = `hostel_${tint}`;
  if (cache.has(key)) return cache.get(key) as EmissiveTexturePair;

  const w = 512;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  const em = document.createElement('canvas');
  em.width = w;
  em.height = h;
  const ectx = em.getContext('2d')!;

  const rng = seededRandom(707 + tint.charCodeAt(1) + tint.charCodeAt(2));
  ctx.fillStyle = tint;
  ctx.fillRect(0, 0, w, h);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, w, h);

  const floors = 5;
  const bays = 4;
  const fh = h / floors;
  const bw = w / bays;
  for (let r = 0; r < floors; r++) {
    // Subtle vertical tonal band variation per bay
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.fillRect(0, r * fh, w, 5);
    for (let b = 0; b < bays; b++) {
      const wx = b * bw + 24;
      const wy = r * fh + 22;
      const ww = bw - 48;
      const wh = fh - 40;

      // White projecting chajja hood over each window
      ctx.fillStyle = '#f8f5ef';
      ctx.fillRect(wx - 7, wy - 7, ww + 14, 7);

      // Dark shaded glass recess
      ctx.fillStyle = '#33404c';
      ctx.fillRect(wx, wy, ww, wh);

      // White window frame & shutter louvers
      ctx.strokeStyle = '#f7f5f0';
      ctx.lineWidth = 5;
      ctx.strokeRect(wx, wy, ww, wh);
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(wx + ww / 2, wy);
      ctx.lineTo(wx + ww / 2, wy + wh);
      ctx.stroke();

      // Horizontal security grille bars
      ctx.strokeStyle = 'rgba(242,240,235,0.65)';
      ctx.lineWidth = 2;
      for (let ly = wy + 10; ly < wy + wh; ly += 11) {
        ctx.beginPath();
        ctx.moveTo(wx + 2, ly);
        ctx.lineTo(wx + ww - 2, ly);
        ctx.stroke();
      }

      if (rng() > 0.34) {
        const hue = rng() > 0.25 ? '255,212,140' : '175,228,255';
        ectx.fillStyle = `rgba(${hue},${0.68 + rng() * 0.3})`;
        ectx.fillRect(wx + 5, wy + 5, ww - 10, wh - 10);
      }
    }
  }

  const pair: EmissiveTexturePair = {
    map: finalizeTexture(c, { repeatX: 2, repeatY: 1, srgb: true }),
    emissiveMap: finalizeTexture(em, { repeatX: 2, repeatY: 1, srgb: true }),
  };
  cache.set(key, pair);
  return pair;
}

/**
 * Real MUJ Subway ceramic walls: WHITE tiles with blue/gray Jaipur floral block-print diamond patterns
 * (verified from step_593_shot_2 & step_105_shot_1).
 */
export function getConcreteTileTexture(repeatX = 6, repeatY = 2): THREE.CanvasTexture {
  const key = `underpass_jaipur_${repeatX}_${repeatY}`;
  if (cache.has(key)) return cache.get(key) as THREE.CanvasTexture;

  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#f2f3f5';
  ctx.fillRect(0, 0, s, s);

  const step = 64;
  for (let y = 0; y < s; y += step) {
    for (let x = 0; x < s; x += step) {
      const cx = x + step / 2;
      const cy = y + step / 2;

      // Subtle diagonal blue-gray Jaipur block-print diamond grid
      ctx.strokeStyle = 'rgba(72, 108, 146, 0.36)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx, y + 2);
      ctx.lineTo(x + step - 2, cy);
      ctx.lineTo(cx, y + step - 2);
      ctx.lineTo(x + 2, cy);
      ctx.closePath();
      ctx.stroke();

      // Floral medallion motif
      ctx.fillStyle = ((x / step + y / step) % 2 === 0) ? '#3c6896' : '#7a94b0';
      for (let a = 0; a < 4; a++) {
        const ang = (a * Math.PI) / 2;
        ctx.beginPath();
        ctx.ellipse(cx + Math.cos(ang) * 9, cy + Math.sin(ang) * 9, 5, 3, ang, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#d4dde6';
      ctx.beginPath();
      ctx.arc(cx, cy, 4, 0, Math.PI * 2);
      ctx.fill();

      // Grout lines
      ctx.strokeStyle = '#d2d5da';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x, y, step, step);
    }
  }

  const tex = finalizeTexture(c, { repeatX, repeatY, srgb: true });
  cache.set(key, tex);
  return tex;
}

/**
 * AB1 Interior Jaipur Arch Fresco Mural (step_810_shot_1):
 * Tall teal, sky-blue, cream and white cusped Rajasthani arches & jharokha niches!
 */
export function createAb1MuralTexture(): THREE.CanvasTexture {
  const key = 'ab1_jaipur_mural';
  if (cache.has(key)) return cache.get(key) as THREE.CanvasTexture;

  const w = 1024;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  // Teal/sky-blue fresco wall base
  ctx.fillStyle = '#3b8c9f';
  ctx.fillRect(0, 0, w, h);

  // Cream upper frieze
  ctx.fillStyle = '#f2e8d4';
  ctx.fillRect(0, 0, w, 46);
  ctx.fillStyle = '#1e4e5c';
  ctx.fillRect(0, 46, w, 8);

  // 3 monumental lower Rajasthani cusped arches
  const bays = 3;
  const bw = w / bays;
  for (let i = 0; i < bays; i++) {
    const cx = i * bw + bw / 2;
    ctx.fillStyle = '#f5eedf';
    ctx.fillRect(i * bw + 18, 220, bw - 36, 260);
    ctx.fillStyle = '#1b5064';
    ctx.beginPath();
    ctx.moveTo(cx - 105, 480);
    ctx.lineTo(cx - 105, 315);
    ctx.quadraticCurveTo(cx - 105, 255, cx, 232);
    ctx.quadraticCurveTo(cx + 105, 255, cx + 105, 315);
    ctx.lineTo(cx + 105, 480);
    ctx.closePath();
    ctx.fill();

    // Inner painted teak doorway motif
    ctx.fillStyle = i === 1 ? '#9d532b' : '#2a778d';
    ctx.fillRect(cx - 46, 330, 92, 150);
    ctx.strokeStyle = '#f3e5c7';
    ctx.lineWidth = 4;
    ctx.strokeRect(cx - 46, 330, 92, 150);

    // Upper row jharokha niches
    for (const dx of [-88, 0, 88]) {
      const nx = cx + dx;
      ctx.fillStyle = '#f5ebd8';
      ctx.fillRect(nx - 26, 86, 52, 92);
      ctx.fillStyle = '#1b5064';
      ctx.beginPath();
      ctx.moveTo(nx - 18, 168);
      ctx.lineTo(nx - 18, 118);
      ctx.quadraticCurveTo(nx, 92, nx + 18, 118);
      ctx.lineTo(nx + 18, 168);
      ctx.closePath();
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  cache.set(key, tex);
  return tex;
}

/**
 * LHC Tiered Lecture Hall Wall (step_774_shot_4):
 * Vibrant crimson-red, mustard-yellow, and crisp white angular geometric panels!
 */
export function createLhcWallTexture(): THREE.CanvasTexture {
  const key = 'lhc_geo_wall';
  if (cache.has(key)) return cache.get(key) as THREE.CanvasTexture;

  const w = 1024;
  const h = 384;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#f7f5f2';
  ctx.fillRect(0, 0, w, h);

  const panels: { color: string; pts: [number, number][] }[] = [
    { color: '#dc921c', pts: [[16, 16], [240, 16], [190, 220], [16, 175]] },
    { color: '#981b25', pts: [[252, 16], [420, 16], [360, 160], [206, 200]] },
    { color: '#e6a828', pts: [[432, 16], [640, 16], [690, 190], [374, 155]] },
    { color: '#b5222c', pts: [[16, 190], [186, 232], [290, 368], [16, 368]] },
    { color: '#6b121b', pts: [[202, 214], [364, 174], [485, 368], [306, 368]] },
    { color: '#e2a322', pts: [[380, 172], [706, 206], [760, 368], [502, 368]] },
    { color: '#9c1c26', pts: [[656, 16], [1008, 16], [1008, 220], [708, 192]] },
    { color: '#d88b1a', pts: [[724, 212], [1008, 234], [1008, 368], [776, 368]] },
  ];
  for (const p of panels) {
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.moveTo(p.pts[0][0], p.pts[0][1]);
    for (let i = 1; i < p.pts.length; i++) ctx.lineTo(p.pts[i][0], p.pts[i][1]);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  cache.set(key, tex);
  return tex;
}

/**
 * GHS Hostel Corridor Wall (step_127_shot_1):
 * Bright white walls with TWO parallel horizontal ORANGE accent stripes + brown skirting!
 */
export function getGhsCorridorWallTexture(repeatX = 2): THREE.CanvasTexture {
  const key = `ghs_corridor_${repeatX}`;
  if (cache.has(key)) return cache.get(key) as THREE.CanvasTexture;

  const w = 512;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#f6f3ed';
  ctx.fillRect(0, 0, w, h);

  // Two crisp horizontal orange stripes
  ctx.fillStyle = '#ea6a14';
  ctx.fillRect(0, 72, w, 18);
  ctx.fillRect(0, 108, w, 18);

  // Thin dark pinstripe accents
  ctx.fillStyle = '#2d2926';
  ctx.fillRect(0, 70, w, 2);
  ctx.fillRect(0, 90, w, 2);
  ctx.fillRect(0, 106, w, 2);
  ctx.fillRect(0, 126, w, 2);

  // Brown floor skirting
  ctx.fillStyle = '#80644e';
  ctx.fillRect(0, h - 18, w, 18);

  const tex = finalizeTexture(c, { repeatX, repeatY: 1, srgb: true });
  cache.set(key, tex);
  return tex;
}

/**
 * Black-and-white striped Jaipur road curbs (step_168_shot_1, step_655_shot_2).
 */
export function getCurbStripeTexture(repeatX = 12): THREE.CanvasTexture {
  const key = `curb_stripe_${repeatX}`;
  if (cache.has(key)) return cache.get(key) as THREE.CanvasTexture;

  const w = 256;
  const h = 64;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  const seg = 64;
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#f4f4f2' : '#1f2329';
    ctx.fillRect(i * seg, 0, seg, h);
  }
  const tex = finalizeTexture(c, { repeatX, repeatY: 1, srgb: true });
  cache.set(key, tex);
  return tex;
}

export function getCourtTexture(type: 'basketball' | 'tennis' = 'basketball'): THREE.CanvasTexture {
  const key = `court_${type}`;
  if (cache.has(key)) return cache.get(key) as THREE.CanvasTexture;

  const w = 1024;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  if (type === 'basketball') {
    ctx.fillStyle = '#2c4c7a';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#b44f32';
    ctx.fillRect(64, 48, w - 128, h - 96);

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 5;
    ctx.strokeRect(64, 48, w - 128, h - 96);
    ctx.beginPath();
    ctx.moveTo(w / 2, 48);
    ctx.lineTo(w / 2, h - 48);
    ctx.stroke();

    ctx.fillStyle = '#2c4c7a';
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, 58, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillRect(64, h / 2 - 74, 150, 148);
    ctx.strokeRect(64, h / 2 - 74, 150, 148);
    ctx.fillRect(w - 214, h / 2 - 74, 150, 148);
    ctx.strokeRect(w - 214, h / 2 - 74, 150, 148);

    ctx.beginPath();
    ctx.arc(105, h / 2, 165, -Math.PI * 0.44, Math.PI * 0.44);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(w - 105, h / 2, 165, Math.PI * 0.56, Math.PI * 1.44);
    ctx.stroke();
  } else {
    ctx.fillStyle = '#336b4a';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#27598a';
    ctx.fillRect(96, 68, w - 192, h - 136);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 5;
    ctx.strokeRect(96, 68, w - 192, h - 136);
    ctx.strokeRect(96, 108, w - 192, h - 216);
    ctx.beginPath();
    ctx.moveTo(w / 2, 68);
    ctx.lineTo(w / 2, h - 68);
    ctx.moveTo(w / 2 - 190, 108);
    ctx.lineTo(w / 2 - 190, h - 108);
    ctx.moveTo(w / 2 + 190, 108);
    ctx.lineTo(w / 2 + 190, h - 108);
    ctx.moveTo(w / 2 - 190, h / 2);
    ctx.lineTo(w / 2 + 190, h / 2);
    ctx.stroke();
  }

  const tex = finalizeTexture(c, { repeatX: 1, repeatY: 1, srgb: true });
  cache.set(key, tex);
  return tex;
}

export function getPoolWaterTexture(): THREE.CanvasTexture {
  const key = 'pool_water';
  if (cache.has(key)) return cache.get(key) as THREE.CanvasTexture;

  const s = 512;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const rng = seededRandom(808);

  ctx.fillStyle = '#1599b5';
  ctx.fillRect(0, 0, s, s);
  for (let i = 0; i < 85; i++) {
    ctx.strokeStyle = 'rgba(180,248,255,0.28)';
    ctx.lineWidth = 2 + rng() * 3;
    ctx.beginPath();
    ctx.ellipse(rng() * s, rng() * s, 18 + rng() * 34, 12 + rng() * 20, rng() * Math.PI, 0, Math.PI * 2);
    ctx.stroke();
  }
  const tex = finalizeTexture(c, { repeatX: 3, repeatY: 2, srgb: true });
  cache.set(key, tex);
  return tex;
}

export interface SignTextureOptions {
  bg?: string;
  fg?: string;
  accent?: string;
  width?: number;
  height?: number;
  border?: boolean;
}

export function createSignTexture(
  title: string,
  subtitle = '',
  opts: SignTextureOptions = {}
): THREE.CanvasTexture {
  const { bg = '#231614', fg = '#ffe8c2', accent = '#e07d3f', width = 512, height = 160, border = true } = opts;
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  if (border) {
    ctx.strokeStyle = accent;
    ctx.lineWidth = 10;
    ctx.strokeRect(8, 8, width - 16, height - 16);
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const titleSize = subtitle ? Math.round(height * 0.3) : Math.round(height * 0.42);
  ctx.font = `700 ${titleSize}px "Plus Jakarta Sans", Arial, sans-serif`;
  ctx.fillStyle = fg;
  ctx.fillText(title, width / 2, subtitle ? height * 0.42 : height * 0.52, width - 48);

  if (subtitle) {
    ctx.font = `600 ${Math.round(height * 0.16)}px "Plus Jakarta Sans", Arial, sans-serif`;
    ctx.fillStyle = accent;
    ctx.fillText(subtitle, width / 2, height * 0.72, width - 48);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createMuralTexture(
  clubName: string,
  tagline: string,
  palette: [string, string, string]
): THREE.CanvasTexture {
  const [c1, c2, c3] = palette;
  const w = 512;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, c1);
  grad.addColorStop(0.6, c2);
  grad.addColorStop(1, c3);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.beginPath();
  ctx.arc(85, 65, 90, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(w - 75, h - 40, 110, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 4;
  ctx.strokeRect(14, 14, w - 28, h - 28);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 44px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText(clubName, w / 2, 118, w - 56);

  ctx.fillStyle = 'rgba(255,250,240,0.92)';
  ctx.font = '600 20px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText(tagline, w / 2, 168, w - 56);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export interface ConcertScreenHandle {
  texture: THREE.CanvasTexture;
  update: (time: number, concertMode: boolean) => void;
}

export function createConcertScreenTexture(): ConcertScreenHandle {
  const w = 1024;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;

  const draw = (time: number, concertMode: boolean) => {
    const grad = ctx.createLinearGradient(0, 0, w, h);
    if (concertMode) {
      const shift = Math.sin(time * 0.8) * 20;
      grad.addColorStop(0, `hsl(${(290 + shift + 360) % 360}, 78%, 16%)`);
      grad.addColorStop(0.5, `hsl(${(335 + shift) % 360}, 85%, 24%)`);
      grad.addColorStop(1, `hsl(${(210 + shift) % 360}, 82%, 18%)`);
    } else {
      grad.addColorStop(0, '#1d111a');
      grad.addColorStop(0.5, '#3b1c1f');
      grad.addColorStop(1, '#191426');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    const bars = 32;
    const bw = w / bars;
    for (let i = 0; i < bars; i++) {
      const wave = concertMode
        ? 0.25 + 0.65 * Math.abs(Math.sin(time * 5.2 + i * 0.45) * Math.cos(time * 2.1 - i * 0.2))
        : 0.08 + 0.1 * Math.abs(Math.sin(time * 1.4 + i * 0.35));
      const bh = wave * (h * 0.58);
      ctx.fillStyle = concertMode
        ? `hsla(${(i * 11 + time * 90) % 360}, 95%, 64%, 0.72)`
        : 'rgba(232, 164, 92, 0.28)';
      ctx.fillRect(i * bw + 4, h - bh, bw - 8, bh);
    }

    ctx.textAlign = 'center';
    ctx.fillStyle = concertMode ? '#ffffff' : '#f7cfa0';
    ctx.font = '800 84px Georgia, serif';
    ctx.shadowColor = concertMode ? '#f472b6' : '#d4653b';
    ctx.shadowBlur = concertMode ? 28 : 10;
    ctx.fillText('ONEIROS', w / 2, h * 0.4);

    ctx.shadowBlur = 0;
    ctx.font = '700 28px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillStyle = concertMode ? '#ffe4f2' : '#e8b67b';
    ctx.fillText(
      concertMode ? 'LIVE AT DR. RAMDAS PAI AMPHITHEATRE' : 'MANIPAL UNIVERSITY JAIPUR • ANNUAL FEST',
      w / 2,
      h * 0.56
    );
    tex.needsUpdate = true;
  };

  draw(0, false);
  return { texture: tex, update: draw };
}

/**
 * Deep maroon-burgundy column wrap with crisp white geometric Warli folk art
 * matching real Blue Spring Mess interior (YouTube step_145_shot_3).
 */
export function createWarliColumnTexture(): THREE.CanvasTexture {
  const key = 'warli_column';
  if (cache.has(key)) return cache.get(key) as THREE.CanvasTexture;

  const w = 512;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#6b1d22';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = 'rgba(255, 248, 240, 0.92)';
  ctx.fillStyle = 'rgba(255, 248, 240, 0.92)';
  ctx.lineWidth = 3;

  // Tribal diamond borders top, mid & bottom
  for (const by of [28, 256, 484]) {
    ctx.beginPath();
    ctx.moveTo(0, by - 10);
    ctx.lineTo(w, by - 10);
    ctx.moveTo(0, by + 10);
    ctx.lineTo(w, by + 10);
    ctx.stroke();
    for (let x = 0; x < w; x += 24) {
      ctx.beginPath();
      ctx.moveTo(x, by);
      ctx.lineTo(x + 12, by - 8);
      ctx.lineTo(x + 24, by);
      ctx.lineTo(x + 12, by + 8);
      ctx.closePath();
      ctx.stroke();
    }
  }

  // Two tiers of geometric Warli dancers & sun motifs
  const drawWarliFigure = (cx: number, cy: number, s = 1): void => {
    ctx.beginPath();
    ctx.arc(cx, cy - 22 * s, 6 * s, 0, Math.PI * 2);
    ctx.fill();
    // Upper torso triangle
    ctx.beginPath();
    ctx.moveTo(cx - 11 * s, cy - 12 * s);
    ctx.lineTo(cx + 11 * s, cy - 12 * s);
    ctx.lineTo(cx, cy + 2 * s);
    ctx.closePath();
    ctx.fill();
    // Lower skirt triangle
    ctx.beginPath();
    ctx.moveTo(cx, cy + 2 * s);
    ctx.lineTo(cx - 11 * s, cy + 16 * s);
    ctx.lineTo(cx + 11 * s, cy + 16 * s);
    ctx.closePath();
    ctx.fill();
    // Arms & legs
    ctx.lineWidth = Math.max(2, 2.5 * s);
    ctx.beginPath();
    ctx.moveTo(cx - 11 * s, cy - 11 * s);
    ctx.lineTo(cx - 20 * s, cy - 22 * s);
    ctx.moveTo(cx + 11 * s, cy - 11 * s);
    ctx.lineTo(cx + 20 * s, cy - 4 * s);
    ctx.moveTo(cx - 5 * s, cy + 16 * s);
    ctx.lineTo(cx - 9 * s, cy + 28 * s);
    ctx.moveTo(cx + 5 * s, cy + 16 * s);
    ctx.lineTo(cx + 9 * s, cy + 28 * s);
    ctx.stroke();
  };

  for (const rowY of [125, 365]) {
    // Circular Warli sun bursts
    for (let sx = 64; sx < w; sx += 128) {
      ctx.beginPath();
      ctx.arc(sx, rowY - 38, 12, 0, Math.PI * 2);
      ctx.stroke();
      for (let a = 0; a < 10; a++) {
        const ang = (a / 10) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(sx + Math.cos(ang) * 14, rowY - 38 + Math.sin(ang) * 14);
        ctx.lineTo(sx + Math.cos(ang) * 20, rowY - 38 + Math.sin(ang) * 20);
        ctx.stroke();
      }
      drawWarliFigure(sx - 28, rowY + 24, 0.95);
      drawWarliFigure(sx + 28, rowY + 24, 0.95);
    }
    // Hut triangle motif between groups
    for (let hx = 0; hx <= w; hx += 128) {
      ctx.strokeRect(hx - 14, rowY + 12, 28, 22);
      ctx.beginPath();
      ctx.moveTo(hx - 20, rowY + 12);
      ctx.lineTo(hx, rowY - 6);
      ctx.lineTo(hx + 20, rowY + 12);
      ctx.closePath();
      ctx.stroke();
    }
  }

  const tex = finalizeTexture(c, { repeatX: 2, repeatY: 1, srgb: true });
  cache.set(key, tex);
  return tex;
}

/**
 * Circular maroon-and-white Warli ceiling medallion wrapping tops of Blue Spring Mess columns.
 */
export function createWarliMedallionTexture(): THREE.CanvasTexture {
  const key = 'warli_medallion';
  if (cache.has(key)) return cache.get(key) as THREE.CanvasTexture;

  const s = 512;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const cx = s * 0.5;
  const cy = s * 0.5;

  ctx.fillStyle = '#6b1d22';
  ctx.fillRect(0, 0, s, s);
  ctx.strokeStyle = 'rgba(255, 248, 240, 0.92)';
  ctx.fillStyle = 'rgba(255, 248, 240, 0.92)';

  for (const [r, lw] of [
    [244, 6],
    [224, 3],
    [164, 4],
    [104, 3],
  ] as [number, number][]) {
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Ring of radial folk figures/petals
  const spokes = 20;
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * Math.PI * 2;
    const x1 = cx + Math.cos(a) * 172;
    const y1 = cy + Math.sin(a) * 172;
    const x2 = cx + Math.cos(a) * 218;
    const y2 = cy + Math.sin(a) * 218;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    const mx = cx + Math.cos(a + Math.PI / spokes) * 134;
    const my = cy + Math.sin(a + Math.PI / spokes) * 134;
    ctx.beginPath();
    ctx.arc(mx, my, 6, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  cache.set(key, tex);
  return tex;
}

/**
 * Warm coral-terracotta column wrap with white vertical Rajasthani floral motif stencils
 * matching real Blue Dove Mess interior (YouTube step_70.png).
 */
export function createBlueDoveColumnTexture(): THREE.CanvasTexture {
  const key = 'bluedove_column';
  if (cache.has(key)) return cache.get(key) as THREE.CanvasTexture;

  const w = 512;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#d95b43';
  ctx.fillRect(0, 0, w, h);

  // Subtle cream decorative top & bottom trim bands
  ctx.fillStyle = 'rgba(255, 245, 232, 0.85)';
  ctx.fillRect(0, 14, w, 10);
  ctx.fillRect(0, h - 24, w, 10);

  // Vertical repeating white stencil medallions
  for (const colX of [64, 192, 320, 448]) {
    for (const rowY of [96, 204, 312, 420]) {
      ctx.save();
      ctx.translate(colX, rowY);
      ctx.fillStyle = 'rgba(255, 248, 240, 0.9)';
      ctx.strokeStyle = 'rgba(255, 248, 240, 0.9)';
      ctx.lineWidth = 2.5;
      // Central lotus diamond
      ctx.beginPath();
      ctx.moveTo(0, -32);
      ctx.quadraticCurveTo(22, -6, 0, 26);
      ctx.quadraticCurveTo(-22, -6, 0, -32);
      ctx.closePath();
      ctx.fill();
      // Inner coral cut-out petal
      ctx.fillStyle = '#d95b43';
      ctx.beginPath();
      ctx.moveTo(0, -18);
      ctx.quadraticCurveTo(8, -4, 0, 12);
      ctx.quadraticCurveTo(-8, -4, 0, -18);
      ctx.closePath();
      ctx.fill();
      // Flanking white dots
      ctx.fillStyle = 'rgba(255, 248, 240, 0.9)';
      for (const ox of [-20, 20]) {
        ctx.beginPath();
        ctx.arc(ox, -2, 3.8, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  const tex = finalizeTexture(c, { repeatX: 1, repeatY: 1, srgb: true });
  cache.set(key, tex);
  return tex;
}

/**
 * Artistic Rajasthani peacock & garden landscape wall mural for Blue Dove Mess rear wall (step_70.png).
 */
export function createPeacockMuralTexture(): THREE.CanvasTexture {
  const key = 'peacock_mural';
  if (cache.has(key)) return cache.get(key) as THREE.CanvasTexture;

  const w = 1024;
  const h = 384;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  const sky = ctx.createLinearGradient(0, 0, 0, h * 0.72);
  sky.addColorStop(0, '#4da3c4');
  sky.addColorStop(0.65, '#9ed9d1');
  sky.addColorStop(1, '#e8f0cf');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // Rolling painted garden hills
  ctx.fillStyle = '#5da157';
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.quadraticCurveTo(220, 180, 520, 250);
  ctx.quadraticCurveTo(790, 310, w, 200);
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#2d7a47';
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.quadraticCurveTo(280, 290, 620, 240);
  ctx.quadraticCurveTo(850, 210, w, 285);
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();

  // Garden tree canopy bursts
  for (const [tx, ty, r, col] of [
    [130, 110, 95, '#3b8c52'],
    [220, 90, 75, '#4aa35a'],
    [820, 100, 98, '#2d7a47'],
    [920, 140, 82, '#4aa35a'],
  ] as [number, number, number, string][]) {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(tx, ty, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Stylized twin peacocks with fanned iridescent plumage
  const drawPeacock = (px: number, py: number, flip: 1 | -1): void => {
    ctx.save();
    ctx.translate(px, py);
    ctx.scale(flip, 1);

    // Fanned tail feathers behind body
    for (let i = -5; i <= 5; i++) {
      const ang = -Math.PI * 0.62 + i * 0.14;
      const fx = -35 + Math.cos(ang) * 145;
      const fy = 40 + Math.sin(ang) * 145;
      ctx.strokeStyle = '#1b6d54';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(-18, 22);
      ctx.lineTo(fx, fy);
      ctx.stroke();

      ctx.fillStyle = '#14b8a6';
      ctx.beginPath();
      ctx.ellipse(fx, fy, 13, 9, ang, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.arc(fx, fy, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1d4ed8';
      ctx.beginPath();
      ctx.arc(fx, fy, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Royal blue body & neck
    ctx.fillStyle = '#1d4ed8';
    ctx.beginPath();
    ctx.ellipse(0, 26, 36, 22, -0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(14, 16);
    ctx.quadraticCurveTo(36, -32, 22, -56);
    ctx.lineWidth = 14;
    ctx.strokeStyle = '#1e40af';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(22, -60, 12, 0, Math.PI * 2);
    ctx.fill();

    // Beak & crest
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.moveTo(32, -62);
    ctx.lineTo(44, -58);
    ctx.lineTo(32, -54);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };

  drawPeacock(360, 240, 1);
  drawPeacock(660, 250, -1);

  // Foreground pink lotus blooms
  for (const [bx, by] of [
    [160, 328],
    [490, 315],
    [540, 338],
    [840, 322],
  ] as [number, number][]) {
    ctx.fillStyle = '#ec4899';
    ctx.beginPath();
    ctx.arc(bx, by, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.arc(bx, by, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  cache.set(key, tex);
  return tex;
}

/**
 * Dark wood-slat fascia sign with glowing amber-orange "Pizza Baker's" lettering & melted pizza slice
 * matching real GHS B1 arcade signage (YouTube step_171_shot_1_ghs_pizza_bakers_1313.png).
 */
export function createPizzaBakersSignTexture(): THREE.CanvasTexture {
  const key = 'pizza_bakers_sign';
  if (cache.has(key)) return cache.get(key) as THREE.CanvasTexture;

  const w = 768;
  const h = 192;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  // Dark slatted wood backdrop
  ctx.fillStyle = '#24140d';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  for (let y = 0; y < h; y += 24) {
    ctx.fillRect(0, y, w, 3);
  }

  // Glowing melted pizza slice icon on left
  ctx.save();
  ctx.translate(92, 96);
  ctx.shadowColor = '#f97316';
  ctx.shadowBlur = 18;
  ctx.fillStyle = '#fb923c';
  ctx.beginPath();
  ctx.moveTo(0, -56);
  ctx.lineTo(54, 42);
  ctx.quadraticCurveTo(0, 62, -54, 42);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#fff3d6';
  ctx.beginPath();
  ctx.moveTo(0, -40);
  ctx.lineTo(38, 30);
  ctx.quadraticCurveTo(0, 44, -38, 30);
  ctx.closePath();
  ctx.fill();
  // Pepperoni dots
  ctx.fillStyle = '#dc2626';
  for (const [px, py] of [
    [-12, 8],
    [14, 14],
    [0, -12],
  ] as [number, number][]) {
    ctx.beginPath();
    ctx.arc(px, py, 7, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Glowing amber-orange lettering
  ctx.save();
  ctx.shadowColor = '#f97316';
  ctx.shadowBlur = 20;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = '800 84px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillStyle = '#ffedd5';
  ctx.fillText("Pizza Baker's", 174, 86, w - 200);
  ctx.shadowBlur = 0;
  ctx.font = '700 22px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillStyle = '#fb923c';
  ctx.fillText('FRESH OVEN PIZZAS  •  SHAKES  •  GARLIC BREAD', 178, 144, w - 204);
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  cache.set(key, tex);
  return tex;
}

/**
 * Warm horizontal teak/cedar wood-slat cladding with crisp dark shadow grooves
 * for the New Knowledge Centre rounded-triangle atrium balconies (step_2.png).
 */
export function createWoodSlatCladdingTexture(repeatX = 4, repeatY = 1): THREE.CanvasTexture {
  const key = `wood_slat_${repeatX}_${repeatY}`;
  if (cache.has(key)) return cache.get(key) as THREE.CanvasTexture;

  const w = 512;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const rng = seededRandom(1401);

  ctx.fillStyle = '#2a1409';
  ctx.fillRect(0, 0, w, h);

  const slats = 12;
  const step = h / slats;
  const tones = ['#8f4e27', '#7d421f', '#a15d32', '#95532a'];
  for (let i = 0; i < slats; i++) {
    const sy = i * step + 3;
    const sh = step - 5;
    ctx.fillStyle = tones[i % tones.length];
    ctx.fillRect(0, sy, w, sh);

    // Highlight edge on top of each slat + subtle shadow bottom
    ctx.fillStyle = 'rgba(255, 214, 170, 0.22)';
    ctx.fillRect(0, sy, w, 2);
    ctx.fillStyle = 'rgba(30, 12, 4, 0.28)';
    ctx.fillRect(0, sy + sh - 2, w, 2);

    // Fine horizontal wood grain streaks
    for (let g = 0; g < 18; g++) {
      ctx.fillStyle = rng() > 0.5 ? 'rgba(65, 28, 10, 0.18)' : 'rgba(220, 165, 110, 0.12)';
      ctx.fillRect(rng() * w, sy + 2 + rng() * Math.max(1, sh - 4), 40 + rng() * 140, 1.5);
    }
  }

  const tex = finalizeTexture(c, { repeatX, repeatY, srgb: true });
  cache.set(key, tex);
  return tex;
}

/**
 * Sunlit parchment ceiling mural painted with stylized world-map continents,
 * geometric constellation lines, and soaring bird silhouettes (step_2.png).
 */
export function createKnowledgeCeilingMuralTexture(): THREE.CanvasTexture {
  const key = 'kc_ceiling_mural';
  if (cache.has(key)) return cache.get(key) as THREE.CanvasTexture;

  const s = 1024;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const rng = seededRandom(1402);

  // Luminous sunlit parchment/cream base
  const bg = ctx.createRadialGradient(s * 0.5, s * 0.5, 40, s * 0.5, s * 0.5, s * 0.62);
  bg.addColorStop(0, '#fbf6e8');
  bg.addColorStop(0.65, '#f4ecd6');
  bg.addColorStop(1, '#e8dcc0');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, s, s);

  // Soft watercolor map continent washes (sky-blue, sage-teal, warm ochre)
  const blobs: Array<[number, number, number, number, string]> = [
    [260, 320, 130, 86, 'rgba(120, 184, 204, 0.55)'],
    [340, 480, 95, 115, 'rgba(138, 180, 163, 0.52)'],
    [540, 290, 165, 92, 'rgba(219, 181, 107, 0.56)'],
    [680, 420, 145, 112, 'rgba(120, 184, 204, 0.5)'],
    [520, 620, 128, 92, 'rgba(138, 180, 163, 0.48)'],
    [760, 660, 110, 74, 'rgba(219, 181, 107, 0.52)'],
    [280, 680, 115, 72, 'rgba(219, 181, 107, 0.44)'],
    [470, 440, 112, 82, 'rgba(120, 184, 204, 0.36)'],
  ];
  for (const [bx, by, rx, ry, col] of blobs) {
    ctx.save();
    ctx.translate(bx, by);
    ctx.fillStyle = col;
    ctx.beginPath();
    for (let i = 0; i <= 18; i++) {
      const ang = (i / 18) * Math.PI * 2;
      const wob = 0.78 + 0.32 * Math.sin(ang * 3 + bx * 0.02) + 0.14 * Math.cos(ang * 5);
      const px = Math.cos(ang) * rx * wob;
      const py = Math.sin(ang) * ry * wob;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Subtle decorative watercolor speckle washes
  for (let i = 0; i < 65; i++) {
    const px = rng() * s;
    const py = rng() * s;
    const rad = 8 + rng() * 28;
    ctx.fillStyle =
      i % 3 === 0
        ? 'rgba(120, 184, 204, 0.16)'
        : i % 3 === 1
          ? 'rgba(219, 181, 107, 0.18)'
          : 'rgba(138, 180, 163, 0.15)';
    ctx.beginPath();
    ctx.arc(px, py, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  // Crisp geometric constellation network lines & nodes
  const nodes: [number, number][] = [
    [185, 250], [315, 290], [440, 210], [565, 280], [720, 240],
    [230, 440], [385, 420], [510, 465], [650, 405], [790, 455],
    [255, 625], [405, 600], [535, 645], [685, 595], [785, 700],
    [350, 770], [515, 790], [640, 775],
  ];
  ctx.strokeStyle = 'rgba(64, 96, 112, 0.48)';
  ctx.lineWidth = 2.4;
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const d = Math.hypot(nodes[i][0] - nodes[j][0], nodes[i][1] - nodes[j][1]);
      if (d < 190 && (i + j) % 2 === 0) {
        ctx.beginPath();
        ctx.moveTo(nodes[i][0], nodes[i][1]);
        ctx.lineTo(nodes[j][0], nodes[j][1]);
        ctx.stroke();
      }
    }
  }
  for (const [nx, ny] of nodes) {
    ctx.fillStyle = '#3b6a7c';
    ctx.beginPath();
    ctx.arc(nx, ny, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // Faint white soaring bird silhouettes drifting across the map sky
  const drawBird = (x: number, y: number, sc: number, rot: number) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.scale(sc, sc);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.beginPath();
    ctx.moveTo(-26, -6);
    ctx.quadraticCurveTo(-8, -18, 0, 0);
    ctx.quadraticCurveTo(10, -20, 28, -4);
    ctx.quadraticCurveTo(10, -4, 0, 8);
    ctx.quadraticCurveTo(-8, -4, -26, -6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };
  drawBird(410, 340, 1.35, -0.25);
  drawBird(610, 520, 1.15, 0.18);
  drawBird(330, 560, 0.95, -0.12);
  drawBird(705, 345, 1.05, 0.28);
  drawBird(485, 710, 1.2, -0.2);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  cache.set(key, tex);
  return tex;
}

/**
 * Bright white Blue Spring Mess rear wall mural featuring "Nourish." typography,
 * colorful overhead circular food plates & minimal dining illustrations (step_145_shot_3).
 */
export function createBlueSpringNourishMuralTexture(): THREE.CanvasTexture {
  const key = 'blue_spring_nourish_mural';
  if (cache.has(key)) return cache.get(key) as THREE.CanvasTexture;

  const w = 1024;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#faf8f3';
  ctx.fillRect(0, 0, w, h);

  // Warm golden-terracotta accent bar along top & bottom edges
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(0, 0, w, 10);
  ctx.fillStyle = '#6b1d22';
  ctx.fillRect(0, h - 12, w, 12);

  // Left hero "Nourish." typography in rich dark teal
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#134e4a';
  ctx.font = '800 68px Georgia, serif';
  ctx.fillText('Nourish.', 40, 102);
  ctx.fillStyle = '#d97706';
  ctx.font = '700 18px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText('WHOLESOME  •  FRESH  •  EVERYDAY DINING', 44, 152);

  // Colorful overhead circular food plate illustrations across the wall
  const drawPlate = (
    cx: number,
    cy: number,
    r: number,
    rimColor: string,
    innerColor: string,
    items: Array<[number, number, number, string]>
  ) => {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r + 5, 0, Math.PI * 2);
    ctx.fillStyle = '#e5ded2';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = rimColor;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.78, 0, Math.PI * 2);
    ctx.fillStyle = innerColor;
    ctx.fill();
    for (const [ox, oy, ir, col] of items) {
      ctx.beginPath();
      ctx.arc(cx + ox, cy + oy, ir, 0, Math.PI * 2);
      ctx.fillStyle = col;
      ctx.fill();
    }
    ctx.restore();
  };

  // Salad bowl
  drawPlate(430, 126, 56, '#0f766e', '#fefce8', [
    [-16, -12, 18, '#4ade80'],
    [14, -10, 16, '#22c55e'],
    [-8, 16, 14, '#86efac'],
    [16, 14, 11, '#ef4444'],
    [0, -2, 10, '#facc15'],
  ]);
  // Golden Indian Thali
  drawPlate(590, 130, 62, '#d97706', '#fef3c7', [
    [-22, -20, 14, '#dc2626'],
    [22, -18, 14, '#f59e0b'],
    [-20, 20, 14, '#16a34a'],
    [20, 20, 13, '#ea580c'],
    [0, 2, 17, '#ffffff'],
  ]);
  // Vibrant fruit bowl
  drawPlate(752, 122, 54, '#be123c', '#fff1f2', [
    [-16, -10, 14, '#fb923c'],
    [14, -12, 15, '#f43f5e'],
    [0, 14, 16, '#a3e635'],
    [-14, 14, 9, '#7c3aed'],
    [18, 12, 10, '#facc15'],
  ]);
  // Curry & flatbread platter
  drawPlate(905, 130, 56, '#7f1d1d', '#fffbeb', [
    [-14, 8, 22, '#f59e0b'],
    [16, -12, 18, '#b91c1c'],
    [18, 18, 12, '#22c55e'],
    [-16, -20, 9, '#fde047'],
  ]);

  // Playful minimal teal dining line-art sprigs between plates
  ctx.strokeStyle = 'rgba(19, 78, 74, 0.34)';
  ctx.lineWidth = 3;
  for (const lx of [348, 510, 672, 828]) {
    ctx.beginPath();
    ctx.moveTo(lx, 58);
    ctx.quadraticCurveTo(lx + 10, 128, lx - 4, 198);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(lx + 6, 86, 6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(lx - 6, 168, 5, 0, Math.PI * 2);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  cache.set(key, tex);
  return tex;
}

/**
 * Bright white ceiling with delicate red scalloped Moroccan/arabesque double-ogee trelliswork
 * matching real Blue Dove Mess ceiling (YouTube step_70.png).
 */
export function createBlueDoveCeilingLatticeTexture(repeatX = 7, repeatY = 4): THREE.CanvasTexture {
  const key = `blue_dove_lattice_${repeatX}_${repeatY}`;
  if (cache.has(key)) return cache.get(key) as THREE.CanvasTexture;

  const s = 512;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#fbfaf7';
  ctx.fillRect(0, 0, s, s);

  const cells = 2;
  const step = s / cells;
  ctx.strokeStyle = '#c84232';
  ctx.lineWidth = 5;

  const drawOgeeTile = (ox: number, oy: number, sz: number) => {
    const cx = ox + sz * 0.5;
    const cy = oy + sz * 0.5;
    const r = sz * 0.48;
    // Outer scalloped Moroccan quatrefoil/ogee outline
    ctx.beginPath();
    ctx.moveTo(cx, cy - r);
    ctx.bezierCurveTo(cx + r * 0.36, cy - r * 0.9, cx + r * 0.45, cy - r * 0.45, cx + r * 0.72, cy - r * 0.36);
    ctx.quadraticCurveTo(cx + r, cy, cx + r * 0.72, cy + r * 0.36);
    ctx.bezierCurveTo(cx + r * 0.45, cy + r * 0.45, cx + r * 0.36, cy + r * 0.9, cx, cy + r);
    ctx.bezierCurveTo(cx - r * 0.36, cy + r * 0.9, cx - r * 0.45, cy + r * 0.45, cx - r * 0.72, cy + r * 0.36);
    ctx.quadraticCurveTo(cx - r, cy, cx - r * 0.72, cy - r * 0.36);
    ctx.bezierCurveTo(cx - r * 0.45, cy - r * 0.45, cx - r * 0.36, cy - r * 0.9, cx, cy - r);
    ctx.closePath();
    ctx.stroke();

    // Inner delicate double-ogee echo line
    const ri = sz * 0.41;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(cx, cy - ri);
    ctx.bezierCurveTo(cx + ri * 0.34, cy - ri * 0.88, cx + ri * 0.44, cy - ri * 0.42, cx + ri * 0.7, cy - ri * 0.34);
    ctx.quadraticCurveTo(cx + ri, cy, cx + ri * 0.7, cy + ri * 0.34);
    ctx.bezierCurveTo(cx + ri * 0.44, cy + ri * 0.42, cx + ri * 0.34, cy + ri * 0.88, cx, cy + ri);
    ctx.bezierCurveTo(cx - ri * 0.34, cy + ri * 0.88, cx - ri * 0.44, cy + ri * 0.42, cx - ri * 0.7, cy + ri * 0.34);
    ctx.quadraticCurveTo(cx - ri, cy, cx - ri * 0.7, cy - ri * 0.34);
    ctx.bezierCurveTo(cx - ri * 0.44, cy - ri * 0.42, cx - ri * 0.34, cy - ri * 0.88, cx, cy - ri);
    ctx.closePath();
    ctx.stroke();
    ctx.lineWidth = 5;
  };

  for (let row = 0; row < cells; row++) {
    for (let col = 0; col < cells; col++) {
      drawOgeeTile(col * step, row * step, step);
    }
  }
  // Offset interlocking corners to seamlessly tile across repeats
  drawOgeeTile(-step * 0.5, -step * 0.5, step);
  drawOgeeTile(step * 0.5, -step * 0.5, step);
  drawOgeeTile(-step * 0.5, step * 0.5, step);
  drawOgeeTile(step * 0.5, step * 0.5, step);
  drawOgeeTile(s - step * 0.5, -step * 0.5, step);
  drawOgeeTile(s - step * 0.5, step * 0.5, step);
  drawOgeeTile(-step * 0.5, s - step * 0.5, step);
  drawOgeeTile(step * 0.5, s - step * 0.5, step);
  drawOgeeTile(s - step * 0.5, s - step * 0.5, step);

  const tex = finalizeTexture(c, { repeatX, repeatY, srgb: true });
  cache.set(key, tex);
  return tex;
}

/**
 * Warm polished beige & tan 45-degree diagonal diamond floor tiles matching Blue Dove Mess (step_70.png).
 */
export function createBlueDoveDiamondFloorTexture(repeatX = 12, repeatY = 7): THREE.CanvasTexture {
  const key = `blue_dove_diamond_floor_${repeatX}_${repeatY}`;
  if (cache.has(key)) return cache.get(key) as THREE.CanvasTexture;

  const s = 512;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#efe5d4';
  ctx.fillRect(0, 0, s, s);

  const step = s / 4;
  ctx.strokeStyle = '#dfd3be';
  ctx.lineWidth = 4;

  // Checkerboard of 45°-rotated diamonds tiling cleanly with periodic edges
  for (let row = -1; row <= 4; row++) {
    for (let col = -1; col <= 4; col++) {
      const cx = (col + 0.5) * step;
      const cy = (row + 0.5) * step;
      const half = step * 0.5;
      ctx.beginPath();
      ctx.moveTo(cx, cy - half);
      ctx.lineTo(cx + half, cy);
      ctx.lineTo(cx, cy + half);
      ctx.lineTo(cx - half, cy);
      ctx.closePath();
      ctx.fillStyle = (row + col) % 2 === 0 ? '#efe5d4' : '#cbb392';
      ctx.fill();
      ctx.stroke();

      // Tiny recessed ivory corner accent diamond
      const rSmall = step * 0.08;
      ctx.fillStyle = (row + col) % 2 === 0 ? '#cbb392' : '#f4ebdc';
      ctx.beginPath();
      ctx.moveTo(cx, cy - half - rSmall * 0.2);
      ctx.lineTo(cx + rSmall, cy - half + rSmall);
      ctx.lineTo(cx, cy - half + rSmall * 2.1);
      ctx.lineTo(cx - rSmall, cy - half + rSmall);
      ctx.closePath();
      ctx.fill();
    }
  }

  const tex = finalizeTexture(c, { repeatX, repeatY, srgb: true });
  cache.set(key, tex);
  return tex;
}

/**
 * Multi-tone GHS hostel facades (step_180_shot_1.png): alternating vertical color-blocked bays
 * in coral-terracotta, soft peach & mustard-ochre with white window frames, grilles & chajjas.
 */
export function createGhsMultiToneHostelTexture(variant: 'boys' | 'girls'): EmissiveTexturePair {
  const key = `ghs_multitone_${variant}`;
  if (cache.has(key)) return cache.get(key) as EmissiveTexturePair;

  const w = 512;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  const em = document.createElement('canvas');
  em.width = w;
  em.height = h;
  const ectx = em.getContext('2d')!;

  const rng = seededRandom(variant === 'boys' ? 1409 : 1427);
  const bayColors =
    variant === 'boys'
      ? ['#df7654', '#f2b28b', '#eab146', '#df7654']
      : ['#f0b394', '#dc7b60', '#f0c987', '#e8a282'];

  const bays = 4;
  const floors = 5;
  const bw = w / bays;
  const fh = h / floors;

  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, w, h);

  // Vertical color-blocked bays with subtle plaster grain
  for (let b = 0; b < bays; b++) {
    ctx.fillStyle = bayColors[b];
    ctx.fillRect(b * bw, 0, bw, h);

    // Subtle crisp vertical seam divider between color bays
    ctx.fillStyle = 'rgba(255, 245, 232, 0.25)';
    ctx.fillRect(b * bw, 0, 3, h);
    ctx.fillStyle = 'rgba(110, 48, 22, 0.14)';
    ctx.fillRect(b * bw + bw - 3, 0, 3, h);

    for (let i = 0; i < 240; i++) {
      ctx.fillStyle = rng() > 0.5 ? 'rgba(255,244,230,0.08)' : 'rgba(115,48,24,0.08)';
      ctx.fillRect(b * bw + rng() * bw, rng() * h, 3 + rng() * 4, 2 + rng() * 3);
    }
  }

  for (let r = 0; r < floors; r++) {
    // Soft horizontal floor slab molding line
    ctx.fillStyle = 'rgba(255, 246, 234, 0.28)';
    ctx.fillRect(0, r * fh, w, 5);
    ctx.fillStyle = 'rgba(92, 40, 18, 0.16)';
    ctx.fillRect(0, r * fh + 5, w, 3);

    for (let b = 0; b < bays; b++) {
      const wx = b * bw + 24;
      const wy = r * fh + 22;
      const ww = bw - 48;
      const wh = fh - 40;

      // White projecting chajja hood
      ctx.fillStyle = '#faf7f2';
      ctx.fillRect(wx - 8, wy - 7, ww + 16, 7);

      // Dark shaded glass window recess
      ctx.fillStyle = '#2d3a46';
      ctx.fillRect(wx, wy, ww, wh);

      // Crisp white window frame & center mullion
      ctx.strokeStyle = '#f8f5f0';
      ctx.lineWidth = 5;
      ctx.strokeRect(wx, wy, ww, wh);
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(wx + ww * 0.5, wy);
      ctx.lineTo(wx + ww * 0.5, wy + wh);
      ctx.stroke();

      // Horizontal security grille bars
      ctx.strokeStyle = 'rgba(246, 244, 238, 0.72)';
      ctx.lineWidth = 2;
      for (let ly = wy + 10; ly < wy + wh; ly += 11) {
        ctx.beginPath();
        ctx.moveTo(wx + 2, ly);
        ctx.lineTo(wx + ww - 2, ly);
        ctx.stroke();
      }

      if (rng() > 0.36) {
        const hue = rng() > 0.25 ? '255,214,142' : '180,228,255';
        ectx.fillStyle = `rgba(${hue},${0.65 + rng() * 0.32})`;
        ectx.fillRect(wx + 5, wy + 5, ww - 10, wh - 10);
      }
    }
  }

  const pair: EmissiveTexturePair = {
    map: finalizeTexture(c, { repeatX: 2, repeatY: 1, srgb: true }),
    emissiveMap: finalizeTexture(em, { repeatX: 2, repeatY: 1, srgb: true }),
  };
  cache.set(key, pair);
  return pair;
}

/**
 * Intricate Rajasthani golden-maroon-teal mandala wall mural matching the real
 * Ashoka Pillar courtyard behind Old Mess (uploaded photo media_1798485279048).
 */
export function createCourtyardMandalaWallTexture(): THREE.CanvasTexture {
  const key = 'courtyard_mandala_wall';
  if (cache.has(key)) return cache.get(key) as THREE.CanvasTexture;

  const w = 1024;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#efe8d5';
  ctx.fillRect(0, 0, w, h);

  // Subtle decorative maroon frieze strip along top
  ctx.fillStyle = '#5a2218';
  ctx.fillRect(0, 0, w, 26);
  ctx.fillStyle = '#d99e26';
  for (let x = 0; x < w; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 26);
    ctx.lineTo(x + 16, 42);
    ctx.lineTo(x + 32, 26);
    ctx.closePath();
    ctx.fill();
  }

  const drawMandala = (cx: number, cy: number, maxR: number) => {
    const rings: Array<[number, number, string, string]> = [
      [1.0, 24, '#6b1d22', '#d49a2a'],
      [0.82, 20, '#1f5b4f', '#f4c430'],
      [0.64, 16, '#b45309', '#fef3c7'],
      [0.45, 12, '#7f1d1d', '#eab308'],
      [0.26, 10, '#14532d', '#fb923c'],
    ];
    for (const [ratio, petals, colA, colB] of rings) {
      const r = maxR * ratio;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = colA;
      ctx.fill();
      ctx.strokeStyle = colB;
      ctx.lineWidth = 3;
      ctx.stroke();

      for (let i = 0; i < petals; i++) {
        const a = (i / petals) * Math.PI * 2;
        const px = cx + Math.cos(a) * r * 0.86;
        const py = cy + Math.sin(a) * r * 0.86;
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(a);
        ctx.fillStyle = i % 2 === 0 ? colB : '#f8f2e4';
        ctx.beginPath();
        ctx.ellipse(0, 0, r * 0.14, r * 0.065, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
    ctx.beginPath();
    ctx.arc(cx, cy, maxR * 0.09, 0, Math.PI * 2);
    ctx.fillStyle = '#facc15';
    ctx.fill();
  };

  drawMandala(512, 268, 178);
  drawMandala(140, 290, 118);
  drawMandala(890, 290, 118);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  cache.set(key, tex);
  return tex;
}

export function clearTextureCache(): void {
  cache.clear();
}
