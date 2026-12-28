import * as THREE from 'three';
import type { InteractableItem } from '@/types/campus';
import { getMaterials } from '@/engine/core/materials';
import {
  createGhsMultiToneHostelTexture,
  createPizzaBakersSignTexture,
  createSignTexture,
} from '@/engine/core/textures';
import { addBoxCollider, addSolidPolygon, addWallSegment } from '@/engine/core/terrain';
import { REAL_BUILDINGS, type OsmBuilding, type OsmBuildingCategory } from '@/engine/data/mujRealMap';
import {
  createExtrudedPolygonMesh,
  polygonBounds,
  pointInPolygon,
} from '@/engine/data/geometryHelpers';

export interface GhsHostelsHandle {
  interactables: InteractableItem[];
}

const GHS_CATEGORIES: ReadonlySet<OsmBuildingCategory> = new Set([
  'hostel_boys',
  'hostel_girls',
  'mess_ghs',
  'pool_house',
  'faculty',
  'utility',
]);

function makeSignMesh(
  title: string,
  subtitle: string,
  width: number,
  height: number,
  opts: { bg: string; fg: string; accent: string; emissiveIntensity?: number; doubleSide?: boolean }
): THREE.Mesh {
  const tex = createSignTexture(title, subtitle, {
    bg: opts.bg,
    fg: opts.fg,
    accent: opts.accent,
    width: 640,
    height: Math.max(128, Math.round(640 * (height / width))),
    border: true,
  });
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: tex,
    emissiveIntensity: opts.emissiveIntensity ?? 0.78,
    roughness: 0.35,
    metalness: 0.05,
    side: opts.doubleSide ? THREE.DoubleSide : THREE.FrontSide,
  });
  return new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat);
}

function createTempLedTexture(tempText: string): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#09090b';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#3f3f46';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, w - 8, h - 8);

  // Subtle LED dot-matrix look
  ctx.fillStyle = '#ff2a2a';
  ctx.font = 'bold 72px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(tempText, w / 2, h / 2 + 4);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Finds up to `count` points guaranteed strictly inside an OSM polygon (avoids courtyard cutouts). */
function sampleInteriorPoints(poly: readonly [number, number][], count: number): [number, number][] {
  const b = polygonBounds(poly);
  const found: [number, number][] = [];

  if (pointInPolygon(b.cx, b.cz, poly)) {
    found.push([b.cx, b.cz]);
  }
  if (found.length >= count) return found;

  const grid = 6;
  for (let gx = 1; gx < grid; gx++) {
    for (let gz = 1; gz < grid; gz++) {
      const px = b.minX + (b.width * gx) / grid;
      const pz = b.minZ + (b.depth * gz) / grid;
      if (pointInPolygon(px, pz, poly)) {
        const farEnough = found.every(([fx, fz]) => Math.hypot(px - fx, pz - fz) > 6.5);
        if (farEnough) {
          found.push([px, pz]);
          if (found.length >= count) return found;
        }
      }
    }
  }

  if (found.length === 0 && poly.length >= 3) {
    found.push([
      (poly[0][0] + poly[1][0] + poly[2][0]) / 3,
      (poly[0][1] + poly[1][1] + poly[2][1]) / 3,
    ]);
  }
  return found;
}

function shortBlockCode(name: string): string {
  const m = name.match(/^(B\d+|G\d+)/i);
  return m ? m[1].toUpperCase() : name;
}

function buildChhatri(
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  scale = 1
): void {
  const m = getMaterials();
  const group = new THREE.Group();
  group.position.set(x, y, z);
  group.scale.setScalar(scale);

  const base = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.3, 2.4), m.sandstoneLight);
  base.position.y = 0.15;
  group.add(base);

  const colGeo = new THREE.CylinderGeometry(0.1, 0.12, 1.75, 8);
  for (const ox of [-0.78, 0.78]) {
    for (const oz of [-0.78, 0.78]) {
      const col = new THREE.Mesh(colGeo, m.sandstoneLight);
      col.position.set(ox, 1.15, oz);
      group.add(col);
    }
  }

  const eaves = new THREE.Mesh(new THREE.BoxGeometry(2.75, 0.18, 2.75), m.sandstoneDark);
  eaves.position.y = 2.1;
  group.add(eaves);

  const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.88, 0.96, 0.3, 12), m.sandstoneLight);
  drum.position.y = 2.34;
  group.add(drum);

  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(0.9, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56),
    m.dome
  );
  dome.position.y = 2.44;
  group.add(dome);

  const orb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), m.gold);
  orb.position.y = 3.32;
  group.add(orb);
  const finial = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.65, 8), m.gold);
  finial.position.y = 3.6;
  group.add(finial);

  parent.add(group);
}

function addStringLightCatenary(
  parent: THREE.Object3D,
  p0: THREE.Vector3,
  p1: THREE.Vector3,
  sag: number,
  bulbMatrices: THREE.Matrix4[],
  bulbCount: number
): void {
  const m = getMaterials();
  const points: THREE.Vector3[] = [];
  const segs = 8;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const p = new THREE.Vector3().lerpVectors(p0, p1, t);
    p.y -= 4 * sag * t * (1 - t);
    points.push(p);
  }
  const curve = new THREE.CatmullRomCurve3(points);
  const wire = new THREE.Mesh(new THREE.TubeGeometry(curve, 10, 0.024, 4, false), m.darkMetal);
  parent.add(wire);

  const tmp = new THREE.Object3D();
  for (let i = 1; i < bulbCount; i++) {
    const pt = curve.getPoint(i / bulbCount);
    tmp.position.set(pt.x, pt.y - 0.12, pt.z);
    tmp.scale.set(1, 1.12, 1);
    tmp.updateMatrix();
    bulbMatrices.push(tmp.matrix.clone());
  }
}

function addRooftopWaterTanks(
  parent: THREE.Object3D,
  pts: [number, number][],
  roofY: number,
  tankMat: THREE.Material
): void {
  const m = getMaterials();
  const tankGeo = new THREE.CylinderGeometry(0.9, 0.9, 1.7, 10);
  const standGeo = new THREE.BoxGeometry(2.3, 0.45, 2.3);
  for (const [px, pz] of pts) {
    const stand = new THREE.Mesh(standGeo, m.concrete);
    stand.position.set(px, roofY + 0.22, pz);
    parent.add(stand);
    const tank = new THREE.Mesh(tankGeo, tankMat);
    tank.position.set(px, roofY + 1.28, pz);
    parent.add(tank);
  }
}

function addFacadeAcUnits(
  parent: THREE.Object3D,
  b: OsmBuilding,
  acMat: THREE.Material
): void {
  const poly = b.polygon;
  if (poly.length < 2) return;
  const acGeo = new THREE.BoxGeometry(0.85, 0.56, 0.42);
  let placed = 0;
  for (let i = 0; i < poly.length && placed < 6; i++) {
    const a = poly[i];
    const c = poly[(i + 1) % poly.length];
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
    if (len < 12) continue;
    const mx = (a[0] + c[0]) * 0.5;
    const mz = (a[1] + c[1]) * 0.5;
    const angle = Math.atan2(c[0] - a[0], c[1] - a[1]);
    const nx = (c[1] - a[1]) / len;
    const nz = -(c[0] - a[0]) / len;
    const floorStep = Math.max(2, Math.floor(b.levels / 2));
    for (let f = 1; f <= b.levels; f += floorStep) {
      const box = new THREE.Mesh(acGeo, acMat);
      box.position.set(mx + nx * 0.24, Math.min(b.height - 1.5, f * 3.4 - 1.1), mz + nz * 0.24);
      box.rotation.y = angle + Math.PI / 2;
      parent.add(box);
      placed++;
      if (placed >= 6) break;
    }
  }
}

function createYellowBlackCurbTexture(repeatX = 6): THREE.CanvasTexture {
  const w = 256;
  const h = 64;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const seg = 64;
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#facc15' : '#18181b';
    ctx.fillRect(i * seg, 0, seg, h);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createPlainAsphaltTexture(): THREE.CanvasTexture {
  const s = 512;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#2d3138';
  ctx.fillRect(0, 0, s, s);
  let seed = 919;
  const rng = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 4200; i++) {
    const v = 38 + Math.floor(rng() * 28);
    ctx.fillStyle = `rgb(${v},${v},${v + 3})`;
    ctx.fillRect(rng() * s, rng() * s, 2.5, 2.5);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createTedxChowkRoadTexture(): THREE.CanvasTexture {
  const s = 512;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const cx = s * 0.5;
  const cy = s * 0.5;

  // Transparent asphalt outer so ring blends seamlessly onto intersection
  ctx.clearRect(0, 0, s, s);

  // Subtle muted teal outer ring painted flush on the road (step_180_shot_1)
  ctx.strokeStyle = 'rgba(22, 108, 114, 0.78)';
  ctx.lineWidth = 34;
  ctx.beginPath();
  ctx.arc(cx, cy, 224, 0, Math.PI * 2);
  ctx.stroke();

  // Warm muted gold concentric trim rings
  ctx.strokeStyle = 'rgba(212, 162, 56, 0.85)';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(cx, cy, 198, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(245, 240, 228, 0.65)';
  ctx.lineWidth = 4;
  ctx.setLineDash([20, 14]);
  ctx.beginPath();
  ctx.arc(cx, cy, 248, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Inner soft charcoal/teal medallion
  ctx.fillStyle = 'rgba(24, 52, 58, 0.72)';
  ctx.beginPath();
  ctx.arc(cx, cy, 186, 0, Math.PI * 2);
  ctx.fill();

  // Geometric radial diamond compass spokes
  ctx.strokeStyle = 'rgba(212, 162, 56, 0.52)';
  ctx.lineWidth = 5;
  for (let i = 0; i < 8; i++) {
    const ang = (i * Math.PI) / 4;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ang) * 78, cy + Math.sin(ang) * 78);
    ctx.lineTo(cx + Math.cos(ang) * 174, cy + Math.sin(ang) * 174);
    ctx.stroke();
  }

  // Subtle center diamond ring & crisp muted TEDx emblem
  ctx.strokeStyle = 'rgba(22, 130, 136, 0.82)';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(cx, cy, 74, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = 'rgba(244, 238, 224, 0.88)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 54px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText('TEDx', cx, cy - 12);
  ctx.fillStyle = 'rgba(212, 162, 56, 0.9)';
  ctx.font = '700 22px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText('CHOWK', cx, cy + 32);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createPizzaSliceBladeTexture(): THREE.CanvasTexture {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const cx = s * 0.5;
  const cy = s * 0.5;

  ctx.fillStyle = '#0d0d10';
  ctx.fillRect(0, 0, s, s);

  // Outer glowing amber backlit halo ring
  ctx.strokeStyle = '#fb923c';
  ctx.lineWidth = 12;
  ctx.beginPath();
  ctx.arc(cx, cy, 114, 0, Math.PI * 2);
  ctx.stroke();

  // Melted glowing pizza slice centered inside disc
  ctx.save();
  ctx.translate(cx, cy - 6);
  ctx.shadowColor = '#f97316';
  ctx.shadowBlur = 18;
  // Golden crust arc at top-right/bottom
  ctx.fillStyle = '#f59e0b';
  ctx.beginPath();
  ctx.moveTo(0, -68);
  ctx.lineTo(62, 42);
  ctx.quadraticCurveTo(0, 68, -62, 42);
  ctx.closePath();
  ctx.fill();

  // Melted cheese triangle with subtle drips
  ctx.fillStyle = '#fef3c7';
  ctx.beginPath();
  ctx.moveTo(0, -50);
  ctx.lineTo(44, 28);
  ctx.quadraticCurveTo(18, 42, 8, 52);
  ctx.quadraticCurveTo(0, 44, -12, 56);
  ctx.quadraticCurveTo(-22, 40, -44, 28);
  ctx.closePath();
  ctx.fill();

  // Pepperoni discs
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#dc2626';
  for (const [px, py, r] of [
    [-16, 12, 9],
    [18, 16, 9],
    [2, -16, 8],
    [-4, 28, 6],
  ] as [number, number, number][]) {
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffedd5';
  ctx.font = '800 22px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText("PIZZA BAKER'S", cx, cy + 72);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function addVintageLampPost(
  parent: THREE.Object3D,
  x: number,
  z: number,
  darkMat: THREE.Material,
  bulbMat: THREE.Material,
  facingAngle: number
): void {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = facingAngle;

  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 0.48, 10), darkMat);
  plinth.position.y = 0.24;
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.11, 3.85, 10), darkMat);
  shaft.position.y = 2.38;
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.14, 10), darkMat);
  collar.position.y = 3.9;

  // Graceful curved swan-neck arm extending forward along +Z
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 4.18, 0),
    new THREE.Vector3(0, 4.68, 0.22),
    new THREE.Vector3(0, 4.74, 0.62),
    new THREE.Vector3(0, 4.48, 0.86),
  ]);
  const arm = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.04, 8, false), darkMat);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.18, 10), darkMat);
  cap.position.set(0, 4.44, 0.86);
  const globe = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 10), bulbMat);
  globe.position.set(0, 4.22, 0.86);

  g.add(plinth, shaft, collar, arm, cap, globe);
  parent.add(g);
}

function createPatternedDadoTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#84cc16';
  ctx.fillRect(0, 0, w, h);

  // Crisp diagonal bright-yellow & deep-lime geometric corner stripes (step_61 bottom-left)
  ctx.fillStyle = '#f4c430';
  for (let x = -128; x < w + 128; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 22, 0);
    ctx.lineTo(x - 10, h);
    ctx.lineTo(x - 32, h);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = '#4d7c0f';
  ctx.fillRect(0, h - 18, w, 18);
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, w, 8);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createTerracottaArcadeTexture(): THREE.CanvasTexture {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#b84a32';
  ctx.fillRect(0, 0, s, s);
  let seed = 421;
  const rng = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 1600; i++) {
    ctx.fillStyle = rng() > 0.5 ? 'rgba(255,212,188,0.09)' : 'rgba(84,22,12,0.12)';
    ctx.fillRect(rng() * s, rng() * s, 4 + rng() * 5, 3 + rng() * 4);
  }
  ctx.fillStyle = 'rgba(72,20,10,0.16)';
  for (let y = 32; y < s; y += 32) {
    ctx.fillRect(0, y, s, 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createRedBrickTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ede7df';
  ctx.fillRect(0, 0, w, h);
  const rows = 10;
  const cols = 4;
  const rh = h / rows;
  const cw = w / cols;
  const tones = ['#9d3b2d', '#b04535', '#8c3226', '#a84132'];
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * (cw * 0.5);
    for (let col = -1; col <= cols; col++) {
      ctx.fillStyle = tones[(r * 3 + col + 4) % tones.length];
      ctx.fillRect(col * cw + off + 2, r * rh + 2, cw - 4, rh - 4);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createGhsBillboardTexture(
  kicker: string,
  title: string,
  subtitle: string,
  primaryHex: string,
  accentHex: string
): THREE.CanvasTexture {
  const w = 768;
  const h = 384;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, primaryHex);
  grad.addColorStop(1, '#0f172a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Decorative diagonal accent stripes
  ctx.fillStyle = accentHex;
  ctx.globalAlpha = 0.22;
  ctx.beginPath();
  ctx.moveTo(w - 220, 0);
  ctx.lineTo(w, 0);
  ctx.lineTo(w, h);
  ctx.lineTo(w - 340, h);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;

  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 10;
  ctx.strokeRect(12, 12, w - 24, h - 24);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = accentHex;
  ctx.font = '800 28px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText(kicker, 48, 86, w - 96);

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 66px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText(title, 48, 184, w - 96);

  ctx.fillStyle = '#e2e8f0';
  ctx.font = '600 28px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText(subtitle, 48, 272, w - 96);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createArchSpandrelMesh(
  clearW: number,
  botY: number,
  crownY: number,
  topY: number,
  depth: number,
  wallMat: THREE.Material,
  trimMat?: THREE.Material
): THREE.Group {
  const grp = new THREE.Group();
  const halfW = clearW * 0.5;
  const segs = 16;

  const shape = new THREE.Shape();
  shape.moveTo(-halfW, topY);
  shape.lineTo(-halfW, botY);
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const x = -halfW * Math.cos(Math.PI * t);
    const y = botY + (crownY - botY) * Math.sin(Math.PI * t);
    shape.lineTo(x, y);
  }
  shape.lineTo(halfW, topY);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  geo.translate(0, 0, -depth * 0.5);
  const mesh = new THREE.Mesh(geo, wallMat);
  mesh.receiveShadow = true;
  grp.add(mesh);

  if (trimMat) {
    const tBand = 0.14;
    const trimShape = new THREE.Shape();
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const x = -(halfW - 0.02) * Math.cos(Math.PI * t);
      const y = botY + (crownY - botY) * Math.sin(Math.PI * t);
      if (i === 0) trimShape.moveTo(x, y);
      else trimShape.lineTo(x, y);
    }
    for (let i = segs; i >= 0; i--) {
      const t = i / segs;
      const x = -(halfW + 0.02) * Math.cos(Math.PI * t);
      const y = botY + (crownY - botY + tBand) * Math.sin(Math.PI * t);
      trimShape.lineTo(x, y);
    }
    trimShape.closePath();
    const trimGeo = new THREE.ExtrudeGeometry(trimShape, {
      depth: depth + 0.08,
      bevelEnabled: false,
    });
    trimGeo.translate(0, 0, -(depth + 0.08) * 0.5);
    grp.add(new THREE.Mesh(trimGeo, trimMat));
  }

  return grp;
}

function addRooftopVentBand(
  parent: THREE.Object3D,
  poly: readonly [number, number][],
  roofY: number,
  whiteMat: THREE.Material,
  ventMat: THREE.Material
): void {
  const n = poly.length;
  if (n < 3) return;
  const bandPositions: number[] = [];
  const ventMatrices: THREE.Matrix4[] = [];
  const tmp = new THREE.Object3D();

  // Compute signed area so outward normals match createExtrudedPolygonMesh
  let area = 0;
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    area += a[0] * b[1] - b[0] * a[1];
  }
  const ordered = area < 0 ? [...poly].reverse() : poly;

  const y0 = roofY - 0.58;
  const y1 = roofY - 0.02;
  const out = 0.24;

  for (let i = 0; i < n; i++) {
    const a = ordered[i];
    const b = ordered[(i + 1) % n];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len < 0.8) continue;
    const nx = dz / len;
    const nz = -dx / len;
    const ax = a[0] + nx * out;
    const az = a[1] + nz * out;
    const bx = b[0] + nx * out;
    const bz = b[1] + nz * out;

    bandPositions.push(ax, y0, az, bx, y0, bz, bx, y1, bz);
    bandPositions.push(ax, y0, az, bx, y1, bz, ax, y1, az);
    bandPositions.push(a[0], y1, a[1], b[0], y1, b[1], bx, y1, bz);
    bandPositions.push(a[0], y1, a[1], bx, y1, bz, ax, y1, az);

    if (len >= 9) {
      const yaw = Math.atan2(nx, nz);
      const count = Math.max(2, Math.floor(len / 4.2));
      for (let k = 0; k < count; k++) {
        const t = (k + 0.5) / count;
        tmp.position.set(
          a[0] + dx * t + nx * (out + 0.03),
          (y0 + y1) * 0.5,
          a[1] + dz * t + nz * (out + 0.03)
        );
        tmp.rotation.set(0, yaw, 0);
        tmp.scale.set(1.25, 0.26, 0.06);
        tmp.updateMatrix();
        ventMatrices.push(tmp.matrix.clone());
      }
    }
  }

  if (bandPositions.length > 0) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(bandPositions, 3));
    geo.computeVertexNormals();
    parent.add(new THREE.Mesh(geo, whiteMat));
  }
  if (ventMatrices.length > 0) {
    const inst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), ventMat, ventMatrices.length);
    ventMatrices.forEach((mat, idx) => inst.setMatrixAt(idx, mat));
    inst.instanceMatrix.needsUpdate = true;
    parent.add(inst);
  }
}

function addBlueWasteBin(
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  blueMat: THREE.Material,
  darkMat: THREE.Material
): void {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.2, 0.72, 12), blueMat);
  body.position.y = 0.36;
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.25, 0.08, 12), darkMat);
  collar.position.y = 0.72;
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(0.24, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.48),
    blueMat
  );
  dome.position.y = 0.76;
  g.add(body, collar, dome);
  parent.add(g);
}

function addShadeTree(
  parent: THREE.Object3D,
  x: number,
  z: number,
  scale = 1
): void {
  const m = getMaterials();
  const t = new THREE.Group();
  t.position.set(x, 0, z);
  t.scale.setScalar(scale);

  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, 3.2, 8), m.trunk);
  trunk.position.y = 1.6;
  t.add(trunk);

  const lobes: [number, number, number, number, THREE.Material][] = [
    [0, 4.1, 0, 1.85, m.foliage],
    [-1.05, 3.65, 0.55, 1.25, m.foliageLight],
    [1.0, 3.7, -0.5, 1.28, m.foliageLight],
    [0.25, 4.75, 0.35, 1.2, m.foliage],
  ];
  for (const [lx, ly, lz, r, mat] of lobes) {
    const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), mat);
    crown.position.set(lx, ly, lz);
    crown.scale.set(1.12, 0.84, 1.05);
    t.add(crown);
  }
  parent.add(t);
}

function addParkBench(
  parent: THREE.Object3D,
  x: number,
  z: number,
  rotY: number,
  woodMat: THREE.Material,
  darkMat: THREE.Material
): void {
  const b = new THREE.Group();
  b.position.set(x, 0, z);
  b.rotation.y = rotY;
  for (const lx of [-0.78, 0.78]) {
    const legF = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.44, 0.08), darkMat);
    legF.position.set(lx, 0.22, 0.2);
    const legB = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.86, 0.08), darkMat);
    legB.position.set(lx, 0.43, -0.2);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.48), darkMat);
    arm.position.set(lx, 0.62, 0);
    b.add(legF, legB, arm);
  }
  for (const oz of [-0.14, 0.02, 0.18]) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.05, 0.12), woodMat);
    slat.position.set(0, 0.46, oz);
    b.add(slat);
  }
  for (const oy of [0.64, 0.8]) {
    const bSlat = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.1, 0.05), woodMat);
    bSlat.position.set(0, oy, -0.21);
    bSlat.rotation.x = -0.14;
    b.add(bSlat);
  }
  parent.add(b);
}

function buildRealBuildings(
  parent: THREE.Group,
  _interactables: InteractableItem[]
): void {
  const m = getMaterials();

  // Multi-tone Rajasthani GHS Hostel materials (step_180_shot_1.png)
  const boysHostelTex = createGhsMultiToneHostelTexture('boys');
  const boysHostelMat = new THREE.MeshStandardMaterial({
    map: boysHostelTex.map,
    emissive: new THREE.Color(0xffd699),
    emissiveMap: boysHostelTex.emissiveMap,
    emissiveIntensity: 0.05,
    roughness: 0.8,
    metalness: 0.03,
    side: THREE.DoubleSide,
  });
  const girlsHostelTex = createGhsMultiToneHostelTexture('girls');
  const girlsHostelMat = new THREE.MeshStandardMaterial({
    map: girlsHostelTex.map,
    emissive: new THREE.Color(0xffe4c4),
    emissiveMap: girlsHostelTex.emissiveMap,
    emissiveIntensity: 0.05,
    roughness: 0.8,
    metalness: 0.03,
    side: THREE.DoubleSide,
  });
  const crenelParapetMat = new THREE.MeshStandardMaterial({
    color: 0xdf7654,
    roughness: 0.78,
    side: THREE.DoubleSide,
  });
  const roofVentMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.82,
    metalness: 0.12,
  });
  const ghsBlueBinMat = new THREE.MeshStandardMaterial({
    color: 0x1d6fe8,
    roughness: 0.36,
    metalness: 0.08,
  });

  const roofTerracottaMat = new THREE.MeshStandardMaterial({
    color: 0xc9b5a0,
    roughness: 0.9,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  const roofCoolMat = new THREE.MeshStandardMaterial({
    color: 0xc4beb6,
    roughness: 0.9,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  const roofBlueMat = new THREE.MeshStandardMaterial({
    color: 0x1e3a8a,
    roughness: 0.65,
    metalness: 0.16,
    side: THREE.DoubleSide,
  });
  const utilityWallMat = new THREE.MeshStandardMaterial({
    color: 0xcfc4b8,
    roughness: 0.85,
    side: THREE.DoubleSide,
  });
  const blueTankMat = new THREE.MeshStandardMaterial({
    color: 0x1d4ed8,
    roughness: 0.42,
    metalness: 0.08,
  });
  const acUnitMat = new THREE.MeshStandardMaterial({
    color: 0xe5e7eb,
    roughness: 0.5,
    metalness: 0.25,
  });

  const buildings = REAL_BUILDINGS.filter((b) => GHS_CATEGORIES.has(b.category));

  for (const b of buildings) {
    const bounds = polygonBounds(b.polygon);
    const roofPts = sampleInteriorPoints(b.polygon, 3);

    if (b.category === 'hostel_boys' || b.category === 'hostel_girls') {
      const isBoys = b.category === 'hostel_boys';
      // Multi-tone Rajasthani GHS hostels (step_180_shot_1.png): terracotta/peach/mustard bays
      // with terracotta crenellated parapet, sandstone plinth & crisp white rooftop vent band!
      const wallMat = isBoys ? boysHostelMat : girlsHostelMat;
      const roofMat = isBoys ? roofTerracottaMat : roofCoolMat;
      const uvScaleV = b.height * (5 / Math.max(1, b.levels));
      const isCloseHero = b.name === 'B1 Block' || b.name === 'B2 Block' || b.name === 'G2 Block';

      const mesh = createExtrudedPolygonMesh(b.polygon, b.height, wallMat, roofMat, {
        chajjaMat: m.whitePlaster,
        parapetMat: crenelParapetMat,
        plinthMat: m.sandstoneDark,
        plinthHeight: 0.78,
        floorCount: b.levels,
        chajjaOverhang: 0.62,
        castShadow: isCloseHero,
        receiveShadow: true,
        uvScaleU: 15,
        uvScaleV,
      });
      parent.add(mesh);

      // Crisp white upper vent band detail along rooftops (step_180_shot_1.png)
      addRooftopVentBand(parent, b.polygon, b.height, m.whitePlaster, roofVentMat);

      // Rooftop blue overhead water tanks strictly inside footprint
      addRooftopWaterTanks(parent, roofPts, b.height, blueTankMat);
      addFacadeAcUnits(parent, b, acUnitMat);

      // Crisp block sign facing GHS Central Street
      const code = shortBlockCode(b.name);
      const signX = roofPts[0]?.[0] ?? bounds.cx;
      const signZ = roofPts[0]?.[1] ?? bounds.cz;
      const sign = makeSignMesh(code, isBoys ? 'BOYS HOSTEL' : 'GIRLS HOSTEL', 8.2, 3.6, {
        bg: '#1d4ed8',
        fg: '#ffffff',
        accent: '#facc15',
        emissiveIntensity: 0.85,
        doubleSide: true,
      });
      sign.position.set(signX, b.height + 2.75, signZ);
      sign.rotation.y = Math.atan2(-260 - signX, 228 - signZ);
      parent.add(sign);

      for (const side of [-2.4, 2.4]) {
        const pole = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.8, 0.24), m.darkMetal);
        const rx = Math.cos(sign.rotation.y) * side;
        const rz = -Math.sin(sign.rotation.y) * side;
        pole.position.set(signX + rx, b.height + 0.9, signZ + rz);
        parent.add(pole);
      }

      // 100% solid impenetrable polygon collider — zero pass-through!
      addSolidPolygon(b.polygon, 0, b.height + 1.0, b.name);
    } else if (b.category === 'mess_ghs') {
      if (b.id === 1141643445) {
        // Blue Spring Mess & Gym (step_61_shot_2)
        // Monumental 3-bay terracotta-orange & bright-yellow structural frame facade along edge 2 (length ≈ 41.7m)
        const terracottaMat = new THREE.MeshStandardMaterial({
          color: 0xd96236,
          roughness: 0.78,
          metalness: 0.04,
          side: THREE.DoubleSide,
        });
        const brightYellowMat = new THREE.MeshStandardMaterial({
          color: 0xf4c430,
          roughness: 0.44,
          metalness: 0.06,
          side: THREE.DoubleSide,
        });
        const bsSteelMat = new THREE.MeshStandardMaterial({
          color: 0xd4d8de,
          roughness: 0.24,
          metalness: 0.88,
        });
        const bsBalustradeGlassMat = new THREE.MeshStandardMaterial({
          color: 0xdff2fb,
          roughness: 0.1,
          metalness: 0.18,
          transparent: true,
          opacity: 0.28,
          depthWrite: false,
          side: THREE.DoubleSide,
        });
        const addBsBalustrade = (
          target: THREE.Object3D,
          ax: number,
          az: number,
          bx: number,
          bz: number,
          baseY: number,
          height: number
        ): void => {
          const dx = bx - ax;
          const dz = bz - az;
          const len = Math.hypot(dx, dz);
          if (len < 0.2) return;
          const yaw = -Math.atan2(dz, dx);
          const mx = (ax + bx) * 0.5;
          const mz = (az + bz) * 0.5;

          const shoe = new THREE.Mesh(new THREE.BoxGeometry(len, 0.08, 0.09), bsSteelMat);
          shoe.position.set(mx, baseY + 0.04, mz);
          shoe.rotation.y = yaw;
          const glass = new THREE.Mesh(
            new THREE.BoxGeometry(len - 0.08, height - 0.14, 0.045),
            bsBalustradeGlassMat
          );
          glass.position.set(mx, baseY + 0.08 + (height - 0.14) * 0.5, mz);
          glass.rotation.y = yaw;
          const topRail = new THREE.Mesh(new THREE.BoxGeometry(len + 0.06, 0.065, 0.085), bsSteelMat);
          topRail.position.set(mx, baseY + height - 0.03, mz);
          topRail.rotation.y = yaw;
          target.add(shoe, glass, topRail);

          const postCount = Math.max(2, Math.ceil(len / 2.6) + 1);
          const postGeo = new THREE.BoxGeometry(0.06, height, 0.06);
          for (let p = 0; p < postCount; p++) {
            const t = postCount === 1 ? 0.5 : p / (postCount - 1);
            const post = new THREE.Mesh(postGeo, bsSteelMat);
            post.position.set(ax + dx * t, baseY + height * 0.5, az + dz * t);
            post.rotation.y = yaw;
            target.add(post);
          }
        };
        const cornerDadoMat = new THREE.MeshStandardMaterial({
          map: createPatternedDadoTexture(),
          roughness: 0.65,
          metalness: 0.04,
        });
        const ybCurbMat = new THREE.MeshStandardMaterial({
          map: createYellowBlackCurbTexture(8),
          roughness: 0.82,
          metalness: 0.02,
        });
        const hedgeMat = new THREE.MeshStandardMaterial({
          color: 0x2d5a27,
          roughness: 0.92,
          metalness: 0.0,
        });

        // Ground Floor open colonnade (skip edges 1, 2, 3) + solid rear buffet wall (edge 0)
        // skipRoof so the 4-part walkable tile slab & open stairwell cutout in interiors.ts show cleanly
        const groundMesh = createExtrudedPolygonMesh(b.polygon, 5.4, terracottaMat, roofTerracottaMat, {
          skipWallIndices: new Set([1, 2, 3]),
          skipRoof: true,
          plinthMat: m.sandstoneDark,
          plinthHeight: 0.25,
          floorCount: 1,
          castShadow: false,
          receiveShadow: true,
        });
        parent.add(groundMesh);

        // Open-air 1st-floor Fitness Studio & Terrace (baseY = 5.4, height = 4.8m — NO enclosing side/front walls!)
        const upperH = 4.8;
        const gymTopY = 5.4 + upperH;
        const upperMesh = createExtrudedPolygonMesh(b.polygon, upperH, terracottaMat, roofTerracottaMat, {
          baseY: 5.4,
          skipWallIndices: new Set([1, 2, 3]),
          chajjaMat: m.whitePlaster,
          parapetMat: terracottaMat,
          floorCount: 1,
          chajjaOverhang: 0.48,
          castShadow: true,
          receiveShadow: true,
        });
        parent.add(upperMesh);

        for (const rp of roofPts.slice(0, 2)) {
          buildChhatri(parent, rp[0], gymTopY, rp[1], 0.8);
        }

        // Front edge 2 frame facing TEDx Chowk (length ≈ 41.69m)
        const v2 = b.polygon[2];
        const v3 = b.polygon[3];
        const frame = buildOrientedFrame(v2, v3, 0, 1, [0.341, 0.94]);
        const halfLen = frame.length * 0.5;

        const front = new THREE.Group();
        front.name = 'BlueSpringMessFront';
        front.position.set(frame.originX, 0, frame.originZ);
        front.rotation.y = frame.yaw;

        // 4 monumental terracotta-orange rectangular piers dividing front into 3 grand ~12m open bays
        const pierXs = [-halfLen + 1.05, -halfLen / 3, halfLen / 3, halfLen - 1.05];
        for (const px of pierXs) {
          const pier = new THREE.Mesh(new THREE.BoxGeometry(2.1, 10.35, 1.15), terracottaMat);
          pier.position.set(px, 5.175, 0.08);
          pier.castShadow = true;
          pier.receiveShadow = true;
          front.add(pier);

          const [pwx, pwz] = frame.toWorld(px, 0.08);
          addBoxCollider(pwx, 5.175, pwz, 1.9, 10.35, 1.2, 'Blue Spring Front Pier');
        }

        // Bright-yellow horizontal structural spandrel beams running cleanly across full length
        const colonnadeLintel = new THREE.Mesh(
          new THREE.BoxGeometry(frame.length + 0.14, 0.42, 0.86),
          brightYellowMat
        );
        colonnadeLintel.position.set(0, 4.15, 0.12);
        const floorFascia = new THREE.Mesh(
          new THREE.BoxGeometry(frame.length + 0.2, 0.58, 1.08),
          brightYellowMat
        );
        floorFascia.position.set(0, 5.5, 0.16);
        const topBand = new THREE.Mesh(
          new THREE.BoxGeometry(frame.length + 0.16, 0.42, 0.94),
          brightYellowMat
        );
        topBand.position.set(0, 9.95, 0.14);
        // Overhanging crisp white roof cornice
        const whiteCornice = new THREE.Mesh(
          new THREE.BoxGeometry(frame.length + 0.72, 0.28, 1.45),
          m.whitePlaster
        );
        whiteCornice.position.set(0, 10.38, 0.26);
        front.add(colonnadeLintel, floorFascia, topBand, whiteCornice);

        // Subtle lime-green/yellow patterned lower dado accent blocks ONLY on the outer corners (step_61!)
        for (const side of [-1, 1] as const) {
          const dado = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.1, 0.62), cornerDadoMat);
          dado.position.set(side * (halfLen - 2.6), 0.55, 0.24);
          dado.receiveShadow = true;
          front.add(dado);
        }

        // Open-air 1st-floor bays with waist-high brushed-steel & clear-glass balustrades (y = 5.4..6.5)
        for (let bIdx = 0; bIdx < 3; bIdx++) {
          const bayL = pierXs[bIdx] + 1.05;
          const bayR = pierXs[bIdx + 1] - 1.05;
          const bayCX = (bayL + bayR) * 0.5;

          addBsBalustrade(front, bayL, 0.12, bayR, 0.12, 5.4, 1.1);

          // Integrated terracotta-framed "FITNESS STUDIO" plaque suspended under top yellow spandrel of middle bay
          if (bIdx === 1) {
            for (const hx of [bayCX - 2.2, bayCX + 2.2]) {
              const hanger = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.52, 8), bsSteelMat);
              hanger.position.set(hx, 9.72, 0.54);
              front.add(hanger);
            }
            const plaqueFrame = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.96, 0.16), terracottaMat);
            plaqueFrame.position.set(bayCX, 9.24, 0.58);
            const plaque = makeSignMesh('FITNESS STUDIO', 'CARDIO • WEIGHTS • FUNCTIONAL ZONE', 5.42, 0.72, {
              bg: '#1c1917',
              fg: '#fef08a',
              accent: '#f4c430',
              emissiveIntensity: 0.92,
              doubleSide: false,
            });
            plaque.position.set(bayCX, 9.24, 0.67);
            front.add(plaqueFrame, plaque);
          }
        }

        // Clean integrated "BLUE SPRING MESS & GYM" fascia sign proud of central yellow belt (front face z = 0.70!)
        const fasciaBack = new THREE.Mesh(new THREE.BoxGeometry(11.0, 1.04, 0.1), m.darkMetal);
        fasciaBack.position.set(0, 5.55, 0.76);
        const fasciaSign = makeSignMesh('BLUE SPRING MESS & GYM', 'WARLI DINING HALL • FITNESS STUDIO', 10.6, 0.9, {
          bg: '#7f1d1d',
          fg: '#fef3c7',
          accent: '#f4c430',
          emissiveIntensity: 0.95,
          doubleSide: false,
        });
        fasciaSign.position.set(0, 5.55, 0.82);
        front.add(fasciaBack, fasciaSign);

        // Roof-level landmark sign facing TEDx Chowk
        const roofMarquee = makeSignMesh('BLUE SPRING MESS', 'GOOD HOST SPACES • DINING & GYM', 13.8, 2.5, {
          bg: '#7f1d1d',
          fg: '#fef3c7',
          accent: '#f4c430',
          emissiveIntensity: 0.88,
          doubleSide: true,
        });
        roofMarquee.position.set(0, gymTopY + 1.95, -1.2);
        front.add(roofMarquee);

        // Wide open paved entrance walk across front (central 9.0m+ unobstructed!)
        const apron = new THREE.Mesh(new THREE.BoxGeometry(frame.length + 1.2, 0.06, 5.4), m.paver);
        apron.position.set(0, 0.03, 2.4);
        apron.receiveShadow = true;
        front.add(apron);

        // Front Streetscape flanking the central 9.0m clear walk (|lx| >= 6.5m)
        const hedgeSpans: [number, number][] = [
          [-halfLen, -6.5],
          [6.5, halfLen],
        ];
        for (const [hx0, hx1] of hedgeSpans) {
          const hLen = hx1 - hx0;
          const hMid = (hx0 + hx1) * 0.5;
          // Yellow-and-black striped curbs edging the hedge bed
          const curbFront = new THREE.Mesh(new THREE.BoxGeometry(hLen + 0.16, 0.22, 0.22), ybCurbMat);
          curbFront.position.set(hMid, 0.11, 4.55);
          const curbBack = curbFront.clone();
          curbBack.position.z = 3.05;
          const curbInner = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 1.72), ybCurbMat);
          curbInner.position.set(hx0 > 0 ? hx0 : hx1, 0.11, 3.8);
          front.add(curbFront, curbBack, curbInner);

          // Trimmed rounded dark-green hedge (0.95m tall)
          const hedgeCore = new THREE.Mesh(new THREE.BoxGeometry(hLen - 0.3, 0.72, 1.18), hedgeMat);
          hedgeCore.position.set(hMid, 0.44, 3.8);
          front.add(hedgeCore);
          const crownCount = Math.max(4, Math.floor(hLen / 1.4));
          for (let cIdx = 0; cIdx < crownCount; cIdx++) {
            const cx = hx0 + 0.5 + (cIdx + 0.5) * ((hLen - 1.0) / crownCount);
            const lump = new THREE.Mesh(new THREE.SphereGeometry(0.66, 8, 6), hedgeMat);
            lump.scale.set(1.22, 0.62, 0.92);
            lump.position.set(cx, 0.56, 3.8);
            front.add(lump);
          }
        }

        // 2 shade trees (lx = ±13.5, lz = 4.4), 2 wooden slat park benches (lx = ±8.2, lz = 2.6),
        // and 2 bright blue cylindrical waste bins (lx = ±10.2, lz = 2.8)
        for (const side of [-1, 1] as const) {
          addShadeTree(front, side * 13.5, 4.4, 0.92);
          addParkBench(front, side * 8.2, 2.6, 0, m.wood, m.darkMetal);
          addBlueWasteBin(front, side * 10.2, 0.06, 2.8, ghsBlueBinMat, m.darkMetal);
        }

        parent.add(front);

        // Full-height corner piers (0..10.2) anchoring rear & side edges of the open-air 1st floor
        for (const pt of [b.polygon[0], b.polygon[1]]) {
          const pier = new THREE.Mesh(new THREE.BoxGeometry(0.95, 10.2, 0.95), terracottaMat);
          pier.position.set(pt[0], 5.1, pt[1]);
          pier.castShadow = true;
          pier.receiveShadow = true;
          parent.add(pier);
          addBoxCollider(pt[0], 5.1, pt[1], 1.0, 10.2, 1.0, 'Blue Spring Corner Pier');
        }
        // Open-air upper West & East edge beams + waist-high brushed-steel & clear-glass balustrades (y = 5.4..6.5)
        for (const edgeIdx of [1, 3]) {
          const ea = b.polygon[edgeIdx];
          const eb = b.polygon[(edgeIdx + 1) % b.polygon.length];
          const eLen = Math.hypot(eb[0] - ea[0], eb[1] - ea[1]);
          const eYaw = -Math.atan2(eb[1] - ea[1], eb[0] - ea[0]);
          const emx = (ea[0] + eb[0]) * 0.5;
          const emz = (ea[1] + eb[1]) * 0.5;
          const sideFascia = new THREE.Mesh(new THREE.BoxGeometry(eLen, 0.42, 0.5), brightYellowMat);
          sideFascia.position.set(emx, 5.29, emz);
          sideFascia.rotation.y = eYaw;
          const sideCornice = new THREE.Mesh(new THREE.BoxGeometry(eLen + 0.16, 0.28, 0.72), m.whitePlaster);
          sideCornice.position.set(emx, 10.28, emz);
          sideCornice.rotation.y = eYaw;
          parent.add(sideFascia, sideCornice);
          addBsBalustrade(parent, ea[0], ea[1], eb[0], eb[1], 5.4, 1.1);
        }
        // Solid ground-to-roof collider ONLY on rear buffet wall (edge 0); waist-high balustrade colliders (5.4..6.6) on open edges 1, 2, 3
        const bsRearA = b.polygon[0];
        const bsRearB = b.polygon[1];
        addWallSegment(bsRearA[0], bsRearA[1], bsRearB[0], bsRearB[1], 0.35, 0, 10.7, 'Blue Spring Rear Wall');
        for (const edgeIdx of [1, 2, 3]) {
          const ea = b.polygon[edgeIdx];
          const eb = b.polygon[(edgeIdx + 1) % b.polygon.length];
          addWallSegment(ea[0], ea[1], eb[0], eb[1], 0.35, 5.4, 6.6, `Blue Spring Balustrade ${edgeIdx}`);
        }
      } else if (b.id === 1356153775) {
        // Blue Dove Mess & Gym (step_57.png)
        // Warm mustard-ochre & coral-peach 7-bay arched colonnade along front edge 1 (length ≈ 49.65m)
        const mustardOchreMat = new THREE.MeshStandardMaterial({
          color: 0xcc8e22,
          roughness: 0.74,
          metalness: 0.04,
          side: THREE.DoubleSide,
        });
        const coralPeachMat = new THREE.MeshStandardMaterial({
          color: 0xe27d5b,
          roughness: 0.74,
          metalness: 0.03,
          side: THREE.DoubleSide,
        });
        const doveGlassMat = new THREE.MeshStandardMaterial({
          color: 0x3b6d8c,
          roughness: 0.16,
          metalness: 0.65,
          transparent: true,
          opacity: 0.76,
          side: THREE.DoubleSide,
        });
        const brushedSteelMat = new THREE.MeshStandardMaterial({
          color: 0xd4d8de,
          roughness: 0.24,
          metalness: 0.88,
        });
        const bdBalustradeGlassMat = new THREE.MeshStandardMaterial({
          color: 0xdff2fb,
          roughness: 0.1,
          metalness: 0.18,
          transparent: true,
          opacity: 0.28,
          depthWrite: false,
          side: THREE.DoubleSide,
        });
        const addBdBalustrade = (
          target: THREE.Object3D,
          ax: number,
          az: number,
          bx: number,
          bz: number,
          baseY: number,
          height: number
        ): void => {
          const dx = bx - ax;
          const dz = bz - az;
          const len = Math.hypot(dx, dz);
          if (len < 0.2) return;
          const yaw = -Math.atan2(dz, dx);
          const mx = (ax + bx) * 0.5;
          const mz = (az + bz) * 0.5;

          const shoe = new THREE.Mesh(new THREE.BoxGeometry(len, 0.08, 0.09), brushedSteelMat);
          shoe.position.set(mx, baseY + 0.04, mz);
          shoe.rotation.y = yaw;
          const glass = new THREE.Mesh(
            new THREE.BoxGeometry(len - 0.08, height - 0.14, 0.045),
            bdBalustradeGlassMat
          );
          glass.position.set(mx, baseY + 0.08 + (height - 0.14) * 0.5, mz);
          glass.rotation.y = yaw;
          const topRail = new THREE.Mesh(new THREE.BoxGeometry(len + 0.06, 0.065, 0.085), brushedSteelMat);
          topRail.position.set(mx, baseY + height - 0.03, mz);
          topRail.rotation.y = yaw;
          target.add(shoe, glass, topRail);

          const postCount = Math.max(2, Math.ceil(len / 2.6) + 1);
          const postGeo = new THREE.BoxGeometry(0.06, height, 0.06);
          for (let p = 0; p < postCount; p++) {
            const t = postCount === 1 ? 0.5 : p / (postCount - 1);
            const post = new THREE.Mesh(postGeo, brushedSteelMat);
            post.position.set(ax + dx * t, baseY + height * 0.5, az + dz * t);
            post.rotation.y = yaw;
            target.add(post);
          }
        };
        const redBrickMat = new THREE.MeshStandardMaterial({
          map: createRedBrickTexture(),
          roughness: 0.84,
          metalness: 0.02,
        });
        const creamLaneMat = new THREE.MeshStandardMaterial({
          color: 0xe8e0d2,
          roughness: 0.86,
          metalness: 0.02,
        });
        const lawnShrubMat = new THREE.MeshStandardMaterial({
          color: 0x3a6f2e,
          roughness: 0.92,
        });

        // Open-air Ground Floor Mess (skip edges 0, 1, 2) + solid rear peacock mural wall (edge 3)
        // skipRoof so the 4-part walkable diamond-tile slab & open stairwell cutout in interiors.ts show cleanly
        const groundMesh = createExtrudedPolygonMesh(b.polygon, 5.4, mustardOchreMat, roofTerracottaMat, {
          skipWallIndices: new Set([0, 1, 2]),
          skipRoof: true,
          plinthMat: m.sandstoneDark,
          plinthHeight: 0.25,
          floorCount: 1,
          castShadow: false,
          receiveShadow: true,
        });
        parent.add(groundMesh);

        // Open-air 1st-floor Fitness Studio & Terrace (baseY = 5.4, height = 4.8m — NO enclosing side/front walls!)
        const upperH = 4.8;
        const gymTopY = 5.4 + upperH;
        const upperMesh = createExtrudedPolygonMesh(b.polygon, upperH, mustardOchreMat, roofTerracottaMat, {
          baseY: 5.4,
          skipWallIndices: new Set([0, 1, 2]),
          chajjaMat: m.whitePlaster,
          parapetMat: coralPeachMat,
          floorCount: 1,
          chajjaOverhang: 0.65,
          castShadow: true,
          receiveShadow: true,
        });
        parent.add(upperMesh);

        for (const rp of roofPts.slice(0, 2)) {
          buildChhatri(parent, rp[0], gymTopY, rp[1], 0.84);
        }

        // Front edge 1 frame facing East toward G4 / street (length ≈ 49.65m)
        const v1 = b.polygon[1];
        const v2 = b.polygon[2];
        const frame = buildOrientedFrame(v1, v2, 0, 1, [0.937, -0.35]);
        const halfLen = frame.length * 0.5;

        const front = new THREE.Group();
        front.name = 'BlueDoveMessFront';
        front.position.set(frame.originX, 0, frame.originZ);
        front.rotation.y = frame.yaw;

        // 7 rhythmic wide open arch bays (8 rectangular mustard-ochre piers + coral-peach arch spandrels!)
        const archBays = 7;
        const pierW = 1.05;
        const pierD = 0.85;
        const spanStep = (frame.length - pierW) / archBays;
        const clearBayW = spanStep - pierW;

        for (let i = 0; i <= archBays; i++) {
          const px = -halfLen + pierW * 0.5 + i * spanStep;
          const pierBase = new THREE.Mesh(new THREE.BoxGeometry(pierW + 0.14, 0.36, pierD + 0.14), m.sandstoneDark);
          pierBase.position.set(px, 0.18, 0.04);
          const pier = new THREE.Mesh(new THREE.BoxGeometry(pierW, 10.2, pierD), mustardOchreMat);
          pier.position.set(px, 5.1, 0.04);
          pier.castShadow = true;
          pier.receiveShadow = true;
          const pierCap = new THREE.Mesh(new THREE.BoxGeometry(pierW + 0.18, 0.18, pierD + 0.18), m.whitePlaster);
          pierCap.position.set(px, 3.82, 0.04);
          const pierUpperCap = pierCap.clone();
          pierUpperCap.position.y = 8.92;
          front.add(pierBase, pier, pierCap, pierUpperCap);

          const [pwx, pwz] = frame.toWorld(px, 0.04);
          addBoxCollider(pwx, 5.1, pwz, pierW, 10.2, pierD, 'Blue Dove Colonnade Pier');

          if (i < archBays) {
            const bayCX = px + spanStep * 0.5;
            // Ground-floor coral-peach curved arch spandrel header (y = 3.85..5.4m, wide airy opening!)
            const archHeader = createArchSpandrelMesh(
              clearBayW + 0.08,
              3.85,
              4.92,
              5.4,
              0.72,
              coralPeachMat,
              m.whitePlaster
            );
            archHeader.position.set(bayCX, 0, 0.04);
            front.add(archHeader);

            // Open-air 1st-floor matching coral-peach curved arch spandrel (y = 8.95..10.2m)
            const upperArchHeader = createArchSpandrelMesh(
              clearBayW + 0.08,
              8.95,
              9.82,
              10.2,
              0.72,
              coralPeachMat,
              m.whitePlaster
            );
            upperArchHeader.position.set(bayCX, 0, 0.04);
            front.add(upperArchHeader);

            // Waist-high brushed-steel & clear-glass open-air balustrade across each upper front bay (y = 5.4..6.5)
            addBdBalustrade(front, px + pierW * 0.5, 0.04, px + spanStep - pierW * 0.5, 0.04, 5.4, 1.1);
          }
        }

        // Horizontal belt fascia & crisp white roof cornice across front
        const belt = new THREE.Mesh(new THREE.BoxGeometry(frame.length + 0.2, 0.48, 0.96), mustardOchreMat);
        belt.position.set(0, 5.5, 0.12);
        const roofCornice = new THREE.Mesh(new THREE.BoxGeometry(frame.length + 0.65, 0.24, 1.24), m.whitePlaster);
        roofCornice.position.set(0, 10.28, 0.24);
        const topParapet = new THREE.Mesh(new THREE.BoxGeometry(frame.length + 0.18, 0.62, 0.54), coralPeachMat);
        topParapet.position.set(0, 10.68, 0.06);
        front.add(belt, roofCornice, topParapet);

        // Sleek integrated "BLUE DOVE MESS & GYM" fascia sign proud of mustard belt (front face z = 0.60!)
        const fasciaBack = new THREE.Mesh(new THREE.BoxGeometry(11.0, 1.02, 0.1), m.darkMetal);
        fasciaBack.position.set(0, 5.55, 0.66);
        const fasciaSign = makeSignMesh('BLUE DOVE MESS & GYM', 'PEACOCK HALL • DINING • FITNESS', 10.6, 0.88, {
          bg: '#1d4ed8',
          fg: '#fef3c7',
          accent: '#f4c430',
          emissiveIntensity: 0.94,
          doubleSide: false,
        });
        fasciaSign.position.set(0, 5.55, 0.72);
        front.add(fasciaBack, fasciaSign);

        const roofSign = makeSignMesh('BLUE DOVE MESS & GYM', 'GOOD HOST SPACES • DINING HALL', 14.4, 2.7, {
          bg: '#1d4ed8',
          fg: '#fef3c7',
          accent: '#f4c430',
          emissiveIntensity: 0.9,
          doubleSide: true,
        });
        roofSign.position.set(0, gymTopY + 2.15, -1.2);
        front.add(roofSign);

        // Clean cream-concrete approach lane along front (unobstructed!)
        const creamLane = new THREE.Mesh(new THREE.BoxGeometry(frame.length + 2.0, 0.04, 6.4), creamLaneMat);
        creamLane.position.set(0, 0.02, 3.3);
        creamLane.receiveShadow = true;
        front.add(creamLane);

        // Wide low granite entry steps + sleek brushed stainless-steel double-rail accessible ramp (100% unobstructed!)
        const landing = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.25, 2.0), m.concrete);
        landing.position.set(0, 0.125, 1.0);
        landing.receiveShadow = true;
        front.add(landing);

        const step1 = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.125, 0.9), m.graniteDark);
        step1.position.set(1.0, 0.0625, 2.45);
        step1.receiveShadow = true;
        const step2 = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.25, 0.48), m.paver);
        step2.position.set(1.0, 0.125, 2.02);
        step2.receiveShadow = true;
        front.add(step1, step2);

        const rampLen = 3.6;
        const rampW = 2.1;
        const rampX = -3.65;
        const rampRise = 0.21;
        const rampAngle = Math.atan2(rampRise, rampLen);
        const rampSlab = new THREE.Mesh(
          new THREE.BoxGeometry(rampW, 0.08, Math.hypot(rampLen, rampRise)),
          m.concrete
        );
        rampSlab.position.set(rampX, 0.105, 2.0 + rampLen * 0.5);
        rampSlab.rotation.x = rampAngle;
        rampSlab.receiveShadow = true;
        front.add(rampSlab);

        for (const rxOff of [-rampW * 0.5 + 0.06, rampW * 0.5 - 0.06]) {
          const rx = rampX + rxOff;
          for (let p = 0; p < 4; p++) {
            const t = p / 3;
            const pz = 2.0 + t * rampLen;
            const pyBase = (1 - t) * 0.25;
            const post = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.94, 8), brushedSteelMat);
            post.position.set(rx, pyBase + 0.47, pz);
            front.add(post);
          }
          for (const railOff of [0.92, 0.56]) {
            const railGeo = new THREE.CylinderGeometry(0.03, 0.03, Math.hypot(rampLen, 0.25) + 0.16, 10);
            railGeo.rotateX(Math.PI * 0.5);
            const rail = new THREE.Mesh(railGeo, brushedSteelMat);
            rail.position.set(rx, 0.125 + railOff, 2.0 + rampLen * 0.5);
            rail.rotation.x = rampAngle;
            front.add(rail);
          }
        }
        const stepRail = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.055, 1.3), brushedSteelMat);
        stepRail.position.set(4.32, 0.96, 2.25);
        stepRail.rotation.x = 0.2;
        const stepPostTop = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.92, 8), brushedSteelMat);
        stepPostTop.position.set(4.32, 0.66, 1.7);
        const stepPostBot = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.88, 8), brushedSteelMat);
        stepPostBot.position.set(4.32, 0.44, 2.8);
        front.add(stepRail, stepPostTop, stepPostBot);

        // Manicured green lawn strips + leafy shrubs bordering the entry steps & ramp (step_57.png!)
        for (const [lx0, lx1] of [
          [-16.2, -5.8],
          [5.8, 16.2],
        ] as [number, number][]) {
          const lLen = lx1 - lx0;
          const lMid = (lx0 + lx1) * 0.5;
          const lawn = new THREE.Mesh(new THREE.BoxGeometry(lLen, 0.1, 1.9), m.grass);
          lawn.position.set(lMid, 0.05, 1.85);
          lawn.receiveShadow = true;
          const edge = new THREE.Mesh(new THREE.BoxGeometry(lLen + 0.12, 0.14, 0.12), m.concrete);
          edge.position.set(lMid, 0.07, 2.82);
          front.add(lawn, edge);
          for (const sx of [lx0 + 1.8, lMid, lx1 - 1.8]) {
            const shrub = new THREE.Mesh(new THREE.IcosahedronGeometry(0.56, 1), lawnShrubMat);
            shrub.scale.set(1.25, 0.78, 1.0);
            shrub.position.set(sx, 0.46, 1.85);
            front.add(shrub);
          }
        }

        // 4 ornate black Victorian curved-arm street lamp posts along the lane
        for (const lx of [-18, -6, 6, 18]) {
          addVintageLampPost(front, lx, 4.2, m.darkMetal, m.lampBulb, 0);
        }

        parent.add(front);

        // Red-brick-and-white security guard kiosk with flat black canopy (step_57.png left side!)
        // Check dynamically against G4 Block & BlueDove polygons so it sits 100% clear
        const g4Block = REAL_BUILDINGS.find((item) => item.name === 'G4 Block');
        const kioskCandidates: [number, number][] = [
          [24.0, 10.5],
          [25.0, 11.5],
          [-25.0, 7.5],
        ];
        const chosenKiosk = kioskCandidates.find(([klx, klz]) => {
          const [wx, wz] = frame.toWorld(klx, klz);
          if (pointInPolygon(wx, wz, b.polygon)) return false;
          if (g4Block && pointInPolygon(wx, wz, g4Block.polygon)) return false;
          return true;
        });
        if (chosenKiosk) {
          const [kx, kz] = frame.toWorld(chosenKiosk[0], chosenKiosk[1]);
          const kiosk = new THREE.Group();
          kiosk.name = 'BlueDoveSecurityKiosk';
          kiosk.position.set(kx, 0, kz);
          kiosk.rotation.y = frame.yaw;

          const kBase = new THREE.Mesh(new THREE.BoxGeometry(2.65, 0.2, 2.35), m.concrete);
          kBase.position.y = 0.1;
          const kBrick = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.08, 2.1), redBrickMat);
          kBrick.position.y = 0.74;
          kBrick.castShadow = true;
          kBrick.receiveShadow = true;
          const kGlass = new THREE.Mesh(new THREE.BoxGeometry(2.22, 1.15, 1.92), doveGlassMat);
          kGlass.position.y = 1.85;
          for (const ox of [-1.1, 1.1]) {
            for (const oz of [-0.95, 0.95]) {
              const post = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.48, 0.24), m.whitePlaster);
              post.position.set(ox, 1.85, oz);
              kiosk.add(post);
            }
          }
          const kHeader = new THREE.Mesh(new THREE.BoxGeometry(2.54, 0.28, 2.24), m.whitePlaster);
          kHeader.position.y = 2.52;
          const kCanopy = new THREE.Mesh(new THREE.BoxGeometry(3.3, 0.16, 2.95), m.darkMetal);
          kCanopy.position.y = 2.72;
          kCanopy.castShadow = true;
          const kSign = makeSignMesh('SECURITY', 'GHS GUARD POST', 1.85, 0.36, {
            bg: '#0f172a',
            fg: '#f8fafc',
            accent: '#f4c430',
            emissiveIntensity: 0.72,
            doubleSide: true,
          });
          kSign.position.set(0, 2.52, 1.16);
          kiosk.add(kBase, kBrick, kGlass, kHeader, kCanopy, kSign);
          parent.add(kiosk);

          addBoxCollider(kx, 1.35, kz, 2.6, 2.7, 2.4, 'Blue Dove Security Kiosk');
        }

        // Full-height rear corner masonry support piers (0..10.2) on edges 3/0 & 2/3
        for (const pt of [b.polygon[0], b.polygon[3]]) {
          const pier = new THREE.Mesh(new THREE.BoxGeometry(0.95, 10.2, 0.95), mustardOchreMat);
          pier.position.set(pt[0], 5.1, pt[1]);
          pier.castShadow = true;
          pier.receiveShadow = true;
          parent.add(pier);
          addBoxCollider(pt[0], 5.1, pt[1], 1.0, 10.2, 1.0, 'Blue Dove Corner Pier');
        }
        // Open-air upper North & South edge beams + waist-high brushed-steel & clear-glass balustrades (y = 5.4..6.5)
        for (const edgeIdx of [0, 2]) {
          const ea = b.polygon[edgeIdx];
          const eb = b.polygon[(edgeIdx + 1) % b.polygon.length];
          const eLen = Math.hypot(eb[0] - ea[0], eb[1] - ea[1]);
          const eYaw = -Math.atan2(eb[1] - ea[1], eb[0] - ea[0]);
          const emx = (ea[0] + eb[0]) * 0.5;
          const emz = (ea[1] + eb[1]) * 0.5;
          const sideBelt = new THREE.Mesh(new THREE.BoxGeometry(eLen, 0.44, 0.46), mustardOchreMat);
          sideBelt.position.set(emx, 5.3, emz);
          sideBelt.rotation.y = eYaw;
          const sideCornice = new THREE.Mesh(new THREE.BoxGeometry(eLen + 0.14, 0.24, 0.72), m.whitePlaster);
          sideCornice.position.set(emx, 10.28, emz);
          sideCornice.rotation.y = eYaw;
          const sideParapet = new THREE.Mesh(new THREE.BoxGeometry(eLen + 0.08, 0.62, 0.42), coralPeachMat);
          sideParapet.position.set(emx, 10.68, emz);
          sideParapet.rotation.y = eYaw;
          parent.add(sideBelt, sideCornice, sideParapet);
          addBdBalustrade(parent, ea[0], ea[1], eb[0], eb[1], 5.4, 1.1);
        }
        // Solid ground-to-roof collider ONLY on rear mural wall (edge 3); waist-high balustrade colliders (5.4..6.6) on open edges 0, 1, 2
        const bdRearA = b.polygon[3];
        const bdRearB = b.polygon[0];
        addWallSegment(bdRearA[0], bdRearA[1], bdRearB[0], bdRearB[1], 0.35, 0, 10.7, 'Blue Dove Rear Wall');
        for (const edgeIdx of [0, 1, 2]) {
          const ea = b.polygon[edgeIdx];
          const eb = b.polygon[(edgeIdx + 1) % b.polygon.length];
          addWallSegment(ea[0], ea[1], eb[0], eb[1], 0.35, 5.4, 6.6, `Blue Dove Balustrade ${edgeIdx}`);
        }
      } else {
        const mesh = createExtrudedPolygonMesh(b.polygon, b.height, m.hostelWarm, roofTerracottaMat, {
          chajjaMat: m.whitePlaster,
          parapetMat: m.crimsonWall,
          plinthMat: m.crimsonWall,
          plinthHeight: 0.95,
          floorCount: b.levels,
          chajjaOverhang: 0.95,
          castShadow: true,
          receiveShadow: true,
          uvScaleU: 14,
          uvScaleV: b.height * 0.68,
        });
        parent.add(mesh);

        for (const rp of roofPts.slice(0, 2)) {
          buildChhatri(parent, rp[0], b.height, rp[1], 0.82);
        }
        addSolidPolygon(b.polygon, 0, b.height + 1.0, b.name);
      }
    } else if (b.category === 'pool_house') {
      // Removed Ocean Hills Pool House — MUJ has no swimming pool complex
      continue;
    } else if (b.category === 'faculty') {
      const mesh = createExtrudedPolygonMesh(b.polygon, b.height, m.hostelCool, roofCoolMat, {
        chajjaMat: m.whitePlaster,
        parapetMat: m.sandstoneLight,
        plinthMat: m.sandstoneDark,
        floorCount: b.levels,
        chajjaOverhang: 0.58,
        castShadow: false,
        receiveShadow: true,
        uvScaleU: 15,
        uvScaleV: b.height * (5 / Math.max(1, b.levels)),
      });
      parent.add(mesh);
      addRooftopWaterTanks(parent, roofPts.slice(0, 2), b.height, blueTankMat);
      addSolidPolygon(b.polygon, 0, b.height + 0.8, b.name);
    } else {
      // Utility / secondary / far blocks — castShadow = false for crisp FPS!
      const isBoxing = b.name.toLowerCase().includes('boxing');
      const isCctv = b.name.toLowerCase().includes('cctv');
      const mesh = createExtrudedPolygonMesh(
        b.polygon,
        b.height,
        isBoxing ? m.crimsonWall : utilityWallMat,
        isBoxing ? roofBlueMat : roofCoolMat,
        {
          chajjaMat: isBoxing ? m.gold : m.sandstoneDark,
          parapetMat: m.whitePlaster,
          plinthMat: m.concrete,
          floorCount: Math.max(1, b.levels),
          castShadow: false,
          receiveShadow: true,
          uvScaleU: 10,
          uvScaleV: b.height,
        }
      );
      parent.add(mesh);

      if (isBoxing) {
        const bSign = makeSignMesh('BOXING & MMA ARENA', 'MUJ COMBAT SPORTS', 8.4, 1.85, {
          bg: '#450a0a',
          fg: '#fef2f2',
          accent: '#facc15',
          emissiveIntensity: 0.85,
          doubleSide: true,
        });
        bSign.position.set(bounds.cx, b.height + 1.65, bounds.cz);
        parent.add(bSign);
      } else if (isCctv) {
        const cSign = makeSignMesh('CCTV', 'SECURITY ROOM', 3.4, 0.95, {
          bg: '#0f172a',
          fg: '#e2e8f0',
          accent: '#38bdf8',
          emissiveIntensity: 0.78,
          doubleSide: true,
        });
        cSign.position.set(bounds.cx, b.height + 1.1, bounds.cz);
        parent.add(cSign);
      }

      addSolidPolygon(b.polygon, 0, b.height + 0.5, b.name);
    }
  }
}

function buildWroughtIronGateLeaf(
  width: number,
  height: number,
  hingeSide: -1 | 1,
  ironMat: THREE.Material,
  goldMat: THREE.Material
): THREE.Group {
  const leaf = new THREE.Group();
  const dir = -hingeSide; // extends inward toward center when closed

  // Frame rails
  const topRail = new THREE.Mesh(new THREE.BoxGeometry(width, 0.14, 0.1), ironMat);
  topRail.position.set(dir * (width * 0.5), height - 0.18, 0);
  const midRail = new THREE.Mesh(new THREE.BoxGeometry(width, 0.12, 0.1), ironMat);
  midRail.position.set(dir * (width * 0.5), height * 0.52, 0);
  const botRail = new THREE.Mesh(new THREE.BoxGeometry(width, 0.2, 0.12), ironMat);
  botRail.position.set(dir * (width * 0.5), 0.22, 0);
  leaf.add(topRail, midRail, botRail);

  // Vertical bars + gold fleur-de-lis spear finials!
  const bars = 9;
  const barGeo = new THREE.BoxGeometry(0.08, height - 0.1, 0.08);
  const spearGeo = new THREE.ConeGeometry(0.09, 0.34, 4);
  for (let i = 0; i <= bars; i++) {
    const bx = dir * (i * (width / bars));
    const bar = new THREE.Mesh(barGeo, ironMat);
    bar.position.set(bx, height * 0.5, 0);
    leaf.add(bar);

    const spear = new THREE.Mesh(spearGeo, goldMat);
    spear.position.set(bx, height + 0.12, 0);
    leaf.add(spear);
  }

  // Ornamental gold medallion ring near center
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.055, 6, 16), goldMat);
  ring.position.set(dir * (width * 0.5), height * 0.72, 0);
  leaf.add(ring);

  return leaf;
}

function buildHeroGhsMainGate(parent: THREE.Group): void {
  const m = getMaterials();
  const gate = new THREE.Group();
  // Exact real POI (-153.8, 159.4), yaw = 2.041 facing cleanly across the widened road toward MUJ Main Gate 2 (-113.5, 160.7) and saffron Dome
  const gx = -153.8;
  const gz = 159.4;
  const yaw = 2.041;
  gate.position.set(gx, 0, gz);
  gate.rotation.y = yaw;

  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  const toWorld = (lx: number, lz: number): [number, number] => [
    gx + lx * cosY + lz * sinY,
    gz - lx * sinY + lz * cosY,
  ];

  // Authentic mustard-ochre masonry material matching YouTube frame step_448_shot_1
  const ochrePierMat = new THREE.MeshStandardMaterial({
    color: 0xd99b26,
    roughness: 0.76,
    metalness: 0.04,
  });
  const royalBlueMat = new THREE.MeshStandardMaterial({
    color: 0x1d4ed8,
    emissive: new THREE.Color(0x1d4ed8),
    emissiveIntensity: 0.35,
    roughness: 0.32,
  });
  const yellowCanopyMat = new THREE.MeshStandardMaterial({
    color: 0xf5b31a,
    roughness: 0.38,
    metalness: 0.08,
  });
  const blackIronMat = m.darkMetal;

  // Shared 4-sided lightbox texture ("GHS / Good Host Spaces") crowning EACH pillar — OPEN SKY across driveway!
  const cubeSignTex = createSignTexture('GHS', 'Good Host Spaces', {
    bg: '#1d4ed8',
    fg: '#ffffff',
    accent: '#facc15',
    width: 512,
    height: 380,
    border: true,
  });
  const cubeSignMat = new THREE.MeshStandardMaterial({
    map: cubeSignTex,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: cubeSignTex,
    emissiveIntensity: 0.88,
    roughness: 0.3,
    metalness: 0.05,
  });

  // Wide mustard-ochre rectangular masonry piers (center carriageway x ∈ [-5.8, +5.8])
  const pierCoords = [-7.1, 7.1];
  for (const px of pierCoords) {
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.9, 2.8), m.sandstoneDark);
    plinth.position.set(px, 0.45, 0);
    gate.add(plinth);

    const pier = new THREE.Mesh(new THREE.BoxGeometry(2.55, 6.2, 2.35), ochrePierMat);
    pier.position.set(px, 3.9, 0);
    pier.castShadow = true;
    pier.receiveShadow = true;
    gate.add(pier);

    // Crisp white masonry cornice cap (top exactly y = 7.25)
    const cap = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.34, 2.7), m.whitePlaster);
    cap.position.set(px, 7.08, 0);
    gate.add(cap);

    // Royal-blue 4-sided lightbox cube (2.7m × 2.0m × 2.7m, resting on y = 7.25) — NO bridge!
    const cube = new THREE.Mesh(new THREE.BoxGeometry(2.7, 2.0, 2.7), royalBlueMat);
    cube.position.set(px, 8.25, 0);
    cube.castShadow = true;
    gate.add(cube);

    const cubeCap = new THREE.Mesh(new THREE.BoxGeometry(2.86, 0.14, 2.86), blackIronMat);
    cubeCap.position.set(px, 9.32, 0);
    gate.add(cubeCap);

    // Display GHS / Good Host Spaces on ALL 4 vertical faces
    const faceGeo = new THREE.PlaneGeometry(2.52, 1.82);
    const faceSpecs: [number, number, number][] = [
      [0, 1.37, 0],
      [0, -1.37, Math.PI],
      [1.37, 0, Math.PI * 0.5],
      [-1.37, 0, -Math.PI * 0.5],
    ];
    for (const [ox, oz, ry] of faceSpecs) {
      const face = new THREE.Mesh(faceGeo, cubeSignMat);
      face.position.set(px + ox, 8.25, oz);
      face.rotation.y = ry;
      gate.add(face);
    }

    // Exact rotated pier collider in world space (zero bypass gaps into fence!)
    const [wx0, wz0] = toWorld(px - 1.35, 0);
    const [wx1, wz1] = toWorld(px + 1.35, 0);
    addWallSegment(wx0, wz0, wx1, wz1, 1.32, 0, 9.4, 'GHS Gate Pier');
  }

  // Embedded black digital LED temperature board showing "24°C" in bright glowing red!
  const tempTex = createTempLedTexture('24°C');
  const tempMat = new THREE.MeshStandardMaterial({
    map: tempTex,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: tempTex,
    emissiveIntensity: 1.45,
    roughness: 0.25,
  });
  const tempBoard = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.96, 0.16), blackIronMat);
  tempBoard.position.set(7.1, 4.95, 1.2);
  gate.add(tempBoard);
  const tempFace = new THREE.Mesh(new THREE.PlaneGeometry(1.72, 0.78), tempMat);
  tempFace.position.set(7.1, 4.95, 1.29);
  gate.add(tempFace);
  const tempBack = tempFace.clone();
  tempBack.position.z = -1.29;
  tempBack.rotation.y = Math.PI;
  gate.add(tempBack);

  // Tall black wrought-iron double gates with gold fleur-de-lis spear finials (swung open inward for walk-through!)
  const leftGate = buildWroughtIronGateLeaf(5.2, 4.4, -1, blackIronMat, m.gold);
  leftGate.position.set(-5.8, 0.15, 0);
  leftGate.rotation.y = 1.35; // swung open inward
  gate.add(leftGate);

  const rightGate = buildWroughtIronGateLeaf(5.2, 4.4, 1, blackIronMat, m.gold);
  rightGate.position.set(5.8, 0.15, 0);
  rightGate.rotation.y = -1.35; // swung open inward
  gate.add(rightGate);

  // Flanking black-and-gold wrought-iron perimeter fence landing cleanly at (-161.27, 144.69) and (-146.33, 174.11)
  // flush with landscape.ts's roadside fence, sealing tightly around biometric station [-15.9, -8.7] and main piers!
  const fenceSpans: [number, number][] = [
    [-16.5, -8.35],
    [15.9, 16.5],
  ];
  for (const [lx0, lx1] of fenceSpans) {
    const fLen = lx1 - lx0;
    const fMid = (lx0 + lx1) * 0.5;

    const lowWall = new THREE.Mesh(new THREE.BoxGeometry(fLen, 1.05, 0.55), ochrePierMat);
    lowWall.position.set(fMid, 0.525, 0);
    gate.add(lowWall);

    const railTop = new THREE.Mesh(new THREE.BoxGeometry(fLen, 0.1, 0.1), blackIronMat);
    railTop.position.set(fMid, 2.75, 0);
    const railMid = new THREE.Mesh(new THREE.BoxGeometry(fLen, 0.08, 0.1), blackIronMat);
    railMid.position.set(fMid, 1.8, 0);
    gate.add(railTop, railMid);

    const pickets = Math.max(1, Math.floor(fLen / 0.65));
    const pGeo = new THREE.BoxGeometry(0.06, 1.85, 0.06);
    const sGeo = new THREE.ConeGeometry(0.065, 0.24, 4);
    for (let i = 0; i <= pickets; i++) {
      const px = lx0 + i * (fLen / pickets);
      const pk = new THREE.Mesh(pGeo, blackIronMat);
      pk.position.set(px, 1.98, 0);
      gate.add(pk);
      const sp = new THREE.Mesh(sGeo, m.gold);
      sp.position.set(px, 2.98, 0);
      gate.add(sp);
    }

    // Impenetrable perimeter fence wall collider sealing right to jambs and piers!
    const [wx0, wz0] = toWorld(lx0, 0);
    const [wx1, wz1] = toWorld(lx1, 0);
    addWallSegment(wx0, wz0, wx1, wz1, 0.36, 0, 3.6, 'GHS Perimeter Fence');
  }

  // Sloped Amber-Yellow Cantilevered Biometric Flap-Barrier Station FLUSH on the SUBWAY (North, +X) side [8.7, 15.9]!
  // Solid masonry jamb walls seal tightly to right main pier (8.4) and outer Subway-side wing fence (15.9) — ZERO bypass gaps!
  const bioCenterX = 12.3;
  const bioHalfSpan = 3.6; // exact opening width 7.2m (8.7 to 15.9)
  const bioStation = new THREE.Group();
  bioStation.position.set(bioCenterX, 0, 0);

  // Subtle elevated slate pedestrian threshold terrace + double entry steps on both faces
  const bioLanding = new THREE.Mesh(
    new THREE.BoxGeometry(bioHalfSpan * 2, 0.24, 3.6),
    new THREE.MeshStandardMaterial({ color: 0x374151, roughness: 0.85 })
  );
  bioLanding.position.set(0, 0.12, 0);
  bioLanding.receiveShadow = true;
  bioStation.add(bioLanding);
  for (const s of [-1, 1] as const) {
    const stepA = new THREE.Mesh(new THREE.BoxGeometry(bioHalfSpan * 2 - 0.3, 0.12, 0.65), m.sandstoneLight);
    stepA.position.set(0, 0.06, s * 2.15);
    stepA.receiveShadow = true;
    const stepB = new THREE.Mesh(new THREE.BoxGeometry(bioHalfSpan * 2 - 0.3, 0.12, 0.55), m.sandstoneDark);
    stepB.position.set(0, 0.18, s * 1.92);
    stepB.receiveShadow = true;
    bioStation.add(stepA, stepB);
  }

  // Solid ochre masonry jamb return walls sealing both sides tightly across full canopy depth
  for (const side of [-1, 1] as const) {
    const jx = side * bioHalfSpan;
    const jambWall = new THREE.Mesh(new THREE.BoxGeometry(0.56, 3.15, 3.5), ochrePierMat);
    jambWall.position.set(jx, 1.575, 0);
    jambWall.receiveShadow = true;
    const jambCap = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.16, 3.68), m.whitePlaster);
    jambCap.position.set(jx, 3.18, 0);
    const jambPlinth = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.45, 3.64), m.sandstoneDark);
    jambPlinth.position.set(jx, 0.225, 0);
    bioStation.add(jambWall, jambCap, jambPlinth);

    // Exact world-space collider sealing jamb sides across entire depth
    const [jwx0, jwz0] = toWorld(bioCenterX + jx, -1.75);
    const [jwx1, jwz1] = toWorld(bioCenterX + jx, 1.75);
    addWallSegment(jwx0, jwz0, jwx1, jwz1, 0.34, 0, 3.6, 'GHS Biometric Jamb Wall');
  }

  // Sloped cantilevered amber-yellow canopy roof + fascia skirt (pitched forward cleanly toward road!)
  const canopyGroup = new THREE.Group();
  canopyGroup.position.set(0, 3.46, 0.16);
  canopyGroup.rotation.x = 0.09;
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(7.7, 0.3, 4.35), yellowCanopyMat);
  canopy.castShadow = true;
  const canopyTrim = new THREE.Mesh(new THREE.BoxGeometry(7.84, 0.1, 4.48), blackIronMat);
  canopyTrim.position.y = -0.15;
  canopyGroup.add(canopy, canopyTrim);
  bioStation.add(canopyGroup);

  // Corner steel roof posts anchored cleanly at the jamb faces
  for (const cx of [-3.32, 3.32]) {
    for (const cz of [-1.52, 1.52]) {
      const postH = cz > 0 ? 3.22 : 3.48;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, postH, 8), blackIronMat);
      post.position.set(cx, postH * 0.5, cz);
      bioStation.add(post);
    }
  }

  const steelMat = new THREE.MeshStandardMaterial({ color: 0xd4d4d8, roughness: 0.26, metalness: 0.86 });
  const greenLedMat = new THREE.MeshStandardMaterial({
    color: 0x22c55e,
    emissive: new THREE.Color(0x22c55e),
    emissiveIntensity: 2.0,
  });
  const redLedMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: new THREE.Color(0xef4444),
    emissiveIntensity: 1.8,
  });
  const faceScreenMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: new THREE.Color(0x0ea5e9),
    emissiveIntensity: 1.55,
    roughness: 0.18,
  });
  const flapWingMat = new THREE.MeshStandardMaterial({
    color: 0xbae6fd,
    transparent: true,
    opacity: 0.42,
    roughness: 0.12,
    metalness: 0.15,
  });

  // 4 stainless-steel biometric face-scanner pedestals -> 3 generous ~1.84m clear walk-through lanes!
  const pedXs = [-3.18, -1.06, 1.06, 3.18];
  pedXs.forEach((px, idx) => {
    const ped = new THREE.Mesh(new THREE.BoxGeometry(0.28, 1.0, 1.32), steelMat);
    ped.position.set(px, 0.5, 0);
    bioStation.add(ped);

    // Glowing lane status arrows (green open lanes, red outer side)
    const led = new THREE.Mesh(
      new THREE.BoxGeometry(0.2, 0.08, 0.14),
      idx === 0 || idx === 3 ? redLedMat : greenLedMat
    );
    led.position.set(px, 1.04, 0.54);
    bioStation.add(led);
    const ledBack = led.clone();
    ledBack.position.z = -0.54;
    bioStation.add(ledBack);

    // Dual-sided angled biometric face-scanner tablet screens mounted on chrome neck
    for (const s of [-1, 1] as const) {
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 0.34, 8), blackIronMat);
      neck.position.set(px, 1.16, s * 0.46);
      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.28, 0.045), blackIronMat);
      housing.position.set(px, 1.38, s * 0.49);
      housing.rotation.x = s * -0.18;
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.17, 0.22), faceScreenMat);
      screen.position.set(px, 1.38, s * 0.515);
      screen.rotation.x = s * -0.18;
      if (s < 0) screen.rotation.y = Math.PI;
      bioStation.add(neck, housing, screen);
    }

    // Retracted translucent flap wing hints tucked cleanly near inner pedestal housings
    if (idx === 1 || idx === 2) {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.62, 0.04), flapWingMat);
      wing.position.set(px, 0.56, 0);
      bioStation.add(wing);

      // Precise angled housing collider ONLY on pedestal body (leaves 1.84m clear lanes!)
      const [pwx0, pwz0] = toWorld(bioCenterX + px, -0.62);
      const [pwx1, pwz1] = toWorld(bioCenterX + px, 0.62);
      addWallSegment(pwx0, pwz0, pwx1, pwz1, 0.14, 0, 1.25, 'GHS Turnstile Pedestal');
    }
  });

  // Both-sides royal-blue overhead lightbox mounted flush on the sloped amber-yellow canopy fascia
  const bioSignFront = makeSignMesh('BIOMETRIC ENTRY', 'FACE SCAN • OPEN LANES', 5.2, 0.72, {
    bg: '#1d4ed8',
    fg: '#ffffff',
    accent: '#facc15',
    emissiveIntensity: 0.85,
    doubleSide: false,
  });
  bioSignFront.position.set(0, 3.78, 2.18);
  bioStation.add(bioSignFront);

  const bioSignBack = makeSignMesh('BIOMETRIC ENTRY', 'FACE SCAN • OPEN LANES', 5.2, 0.72, {
    bg: '#1d4ed8',
    fg: '#ffffff',
    accent: '#facc15',
    emissiveIntensity: 0.85,
    doubleSide: false,
  });
  bioSignBack.position.set(0, 4.02, -1.96);
  bioSignBack.rotation.y = Math.PI;
  bioStation.add(bioSignBack);

  gate.add(bioStation);
  parent.add(gate);
}

interface FlushShopBay {
  name: string;
  subtitle: string;
  accentColor: number;
  signBg: string;
  signFg: string;
  signAccent: string;
  atm?: boolean;
  laundromat?: boolean;
  customSignTex?: () => THREE.CanvasTexture;
  pizzaBlade?: boolean;
}

interface FlushColonnadeConfig {
  buildingName: string;
  edgeIndex: number;
  tStart: number;
  tEnd: number;
  outHint: [number, number];
  depth?: number;
  shops: FlushShopBay[];
  includeDiningPlaza?: boolean;
  plazaDepth?: number;
  tableCount?: number;
  includeLawnStrip?: boolean;
  lawnDepth?: number;
}

interface OrientedFrame {
  originX: number;
  originZ: number;
  yaw: number;
  length: number;
  toWorld: (lx: number, lz: number) => [number, number];
}

function buildOrientedFrame(
  a: readonly [number, number],
  b: readonly [number, number],
  tStart: number,
  tEnd: number,
  outHint: readonly [number, number]
): OrientedFrame {
  let sx = a[0] + (b[0] - a[0]) * tStart;
  let sz = a[1] + (b[1] - a[1]) * tStart;
  let ex = a[0] + (b[0] - a[0]) * tEnd;
  let ez = a[1] + (b[1] - a[1]) * tEnd;

  const length = Math.hypot(ex - sx, ez - sz);
  let ux = (ex - sx) / length;
  let uz = (ez - sz) / length;

  let nx = -uz;
  let nz = ux;
  if (nx * outHint[0] + nz * outHint[1] < 0) {
    nx = -nx;
    nz = -nz;
  }

  // Enforce right-handed frame: local +X = (ux, uz) right, local +Z = (nx, nz) outward toward street
  if (ux * nz - uz * nx < 0) {
    const tx = sx;
    const tz = sz;
    sx = ex;
    sz = ez;
    ex = tx;
    ez = tz;
    ux = -ux;
    uz = -uz;
  }

  const originX = (sx + ex) * 0.5;
  const originZ = (sz + ez) * 0.5;
  const yaw = Math.atan2(nx, nz);
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);

  return {
    originX,
    originZ,
    yaw,
    length,
    toWorld: (lx: number, lz: number): [number, number] => [
      originX + lx * cosY + lz * sinY,
      originZ - lx * sinY + lz * cosY,
    ],
  };
}

/** Long outdoor wooden dining table with 6 bright YELLOW plastic molded chairs (step_210_shot_2.png). */
function addDiningTableWithYellowChairs(
  parent: THREE.Object3D,
  frame: OrientedFrame,
  lx: number,
  lz: number,
  yellowMat: THREE.Material,
  legMat: THREE.Material,
  woodMat: THREE.Material,
  tableLabel: string
): void {
  const g = new THREE.Group();
  g.position.set(lx, 0.04, lz);

  const tableW = 2.7;
  const tableD = 0.86;
  const top = new THREE.Mesh(new THREE.BoxGeometry(tableW, 0.065, tableD), woodMat);
  top.position.y = 0.74;
  top.receiveShadow = true;
  g.add(top);

  const apron = new THREE.Mesh(new THREE.BoxGeometry(tableW - 0.16, 0.06, tableD - 0.16), legMat);
  apron.position.y = 0.68;
  g.add(apron);

  const legGeo = new THREE.BoxGeometry(0.06, 0.72, 0.06);
  for (const ox of [-1.18, 1.18]) {
    for (const oz of [-0.34, 0.34]) {
      const leg = new THREE.Mesh(legGeo, legMat);
      leg.position.set(ox, 0.36, oz);
      g.add(leg);
    }
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.68), legMat);
    bar.position.set(ox, 0.22, 0);
    g.add(bar);
  }

  // 6 bright yellow plastic molded chairs (3 along each long side)
  const seatGeo = new THREE.BoxGeometry(0.42, 0.05, 0.42);
  const backGeo = new THREE.BoxGeometry(0.4, 0.38, 0.045);
  const armGeo = new THREE.BoxGeometry(0.045, 0.035, 0.3);
  const cLegGeo = new THREE.CylinderGeometry(0.016, 0.014, 0.42, 6);

  for (const side of [-1, 1] as const) {
    for (const cx of [-0.88, 0, 0.88]) {
      const cg = new THREE.Group();
      const jitter = Math.sin((lx + cx) * 2.1 + side) * 0.08;
      cg.position.set(cx, 0, side * 0.72);
      cg.rotation.y = (side > 0 ? Math.PI : 0) + jitter;

      const seat = new THREE.Mesh(seatGeo, yellowMat);
      seat.position.y = 0.43;
      const back = new THREE.Mesh(backGeo, yellowMat);
      back.position.set(0, 0.65, -0.19);
      back.rotation.x = -0.14;
      const armL = new THREE.Mesh(armGeo, yellowMat);
      armL.position.set(-0.2, 0.56, -0.02);
      const armR = armL.clone();
      armR.position.x = 0.2;
      cg.add(seat, back, armL, armR);

      for (const clx of [-0.17, 0.17]) {
        for (const clz of [-0.17, 0.17]) {
          const cl = new THREE.Mesh(cLegGeo, yellowMat);
          cl.position.set(clx, 0.21, clz);
          cg.add(cl);
        }
      }
      g.add(cg);
    }
  }

  parent.add(g);

  // Oriented collider along table span so students walk smoothly around dining tables
  const [wx0, wz0] = frame.toWorld(lx - tableW * 0.44, lz);
  const [wx1, wz1] = frame.toWorld(lx + tableW * 0.44, lz);
  addWallSegment(wx0, wz0, wx1, wz1, 0.52, 0, 0.9, tableLabel);
}

/** Low black-and-gold wrought-iron garden railing + black-and-white curb with solid addWallSegment colliders. */
function addLowGardenRailingSpan(
  parent: THREE.Object3D,
  frame: OrientedFrame,
  x0: number,
  x1: number,
  lz: number,
  curbMat: THREE.Material,
  ironMat: THREE.Material,
  goldMat: THREE.Material
): void {
  const len = x1 - x0;
  if (len < 0.8) return;
  const midX = (x0 + x1) * 0.5;

  const curb = new THREE.Mesh(new THREE.BoxGeometry(len, 0.18, 0.26), curbMat);
  curb.position.set(midX, 0.09, lz);
  curb.receiveShadow = true;
  parent.add(curb);

  const railTop = new THREE.Mesh(new THREE.BoxGeometry(len, 0.06, 0.06), ironMat);
  railTop.position.set(midX, 0.94, lz);
  const railBot = new THREE.Mesh(new THREE.BoxGeometry(len, 0.05, 0.05), ironMat);
  railBot.position.set(midX, 0.28, lz);
  parent.add(railTop, railBot);

  const pickets = Math.max(2, Math.floor(len / 0.45));
  const picketGeo = new THREE.BoxGeometry(0.035, 0.68, 0.035);
  const spearGeo = new THREE.ConeGeometry(0.036, 0.14, 4);
  for (let i = 0; i <= pickets; i++) {
    const px = x0 + (i / pickets) * len;
    const pk = new THREE.Mesh(picketGeo, ironMat);
    pk.position.set(px, 0.61, lz);
    parent.add(pk);
    const sp = new THREE.Mesh(spearGeo, goldMat);
    sp.position.set(px, 1.03, lz);
    parent.add(sp);
  }

  // Slightly taller end posts with gold ball finials
  for (const ex of [x0, x1]) {
    const ep = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.92, 0.09), ironMat);
    ep.position.set(ex, 0.64, lz);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 8), goldMat);
    ball.position.set(ex, 1.14, lz);
    parent.add(ep, ball);
  }

  const [wx0, wz0] = frame.toWorld(x0, lz);
  const [wx1, wz1] = frame.toWorld(x1, lz);
  addWallSegment(wx0, wz0, wx1, wz1, 0.15, 0, 1.2, 'GHS Courtyard Railing');
}

/**
 * Flush terracotta-red arched ground-floor colonnade arcade attached DIRECTLY onto real OSM GHS hostel walls:
 * - Warm terracotta-red textured piers & recessed storefront walls (#b84a32, matching step_171 & step_180)
 * - Crisp white-trimmed arched lintel tops bridging every column bay
 * - White parapet fascia with decorative square punch-outs & warm recessed soffit downlights
 * - Optional automated SpaceBasic laundromat with 8 front-loading washers & interactable drop-off
 * - Optional stone dining plaza, yellow molded chairs, black-and-white curb & low black-and-gold lawn railing
 */
function buildFlushColonnadeArcade(
  parent: THREE.Group,
  cfg: FlushColonnadeConfig,
  sharedMats: {
    yellowChair: THREE.Material;
    warmShopGlow: THREE.Material;
    laundryGlow: THREE.Material;
    laundryGlass: THREE.Material;
    terracottaWall: THREE.Material;
    atmBlue: THREE.Material;
    chrome: THREE.Material;
    washerBody: THREE.Material;
    washerDrum: THREE.Material;
    ledBlue: THREE.Material;
    basketBlue: THREE.Material;
    basketOrange: THREE.Material;
  },
  interactables: InteractableItem[]
): void {
  const b = REAL_BUILDINGS.find((item) => item.name === cfg.buildingName);
  if (!b || b.polygon.length < 3) return;
  const a = b.polygon[cfg.edgeIndex];
  const c = b.polygon[(cfg.edgeIndex + 1) % b.polygon.length];
  if (!a || !c) return;

  const m = getMaterials();
  const depth = cfg.depth ?? 3.2;
  const frame = buildOrientedFrame(a, c, cfg.tStart, cfg.tEnd, cfg.outHint);
  const len = frame.length;
  const halfLen = len * 0.5;

  const g = new THREE.Group();
  g.name = `FlushColonnade_${cfg.buildingName}`;
  g.position.set(frame.originX, 0, frame.originZ);
  g.rotation.y = frame.yaw;

  // Raised stone arcade deck bridging slightly inside the building wall to eliminate any hairline seam
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(len + 0.5, 0.16, depth + 0.65), m.paver);
  plinth.position.set(0, 0.08, depth * 0.5 + 0.02);
  plinth.receiveShadow = true;
  g.add(plinth);

  // Black-and-white painted curb strip edging the front of the colonnade walkway
  const arcadeCurb = new THREE.Mesh(new THREE.BoxGeometry(len + 0.52, 0.18, 0.24), m.curbStripe);
  arcadeCurb.position.set(0, 0.09, depth + 0.36);
  arcadeCurb.receiveShadow = true;
  g.add(arcadeCurb);

  // Recessed warm terracotta-red inner shop wall (z = 0.32, strictly proud of the 0.25m OSM plinth!)
  const innerWall = new THREE.Mesh(new THREE.BoxGeometry(len, 3.68, 0.2), sharedMats.terracottaWall);
  innerWall.position.set(0, 2.0, 0.32);
  innerWall.receiveShadow = true;
  g.add(innerWall);

  // Terracotta-red return end walls sealing both ends of the arcade tightly into the building facade
  for (const side of [-1, 1] as const) {
    const endWall = new THREE.Mesh(new THREE.BoxGeometry(0.32, 3.88, depth + 0.52), sharedMats.terracottaWall);
    endWall.position.set(side * (halfLen - 0.14), 1.94, depth * 0.5 + 0.02);
    endWall.receiveShadow = true;
    g.add(endWall);
  }

  // White colonnade soffit roof bridging cleanly from the hostel wall (z = -0.25) out past columns
  const soffit = new THREE.Mesh(new THREE.BoxGeometry(len + 0.32, 0.28, depth + 0.72), m.whitePlaster);
  soffit.position.set(0, 3.82, depth * 0.5 + 0.08);
  soffit.receiveShadow = true;
  g.add(soffit);

  // White parapet fascia WITH REAL DECORATIVE SQUARE PUNCH-OUTS (y = 3.96..5.16)!
  const fasciaZ = depth + 0.3;
  const lowerBand = new THREE.Mesh(new THREE.BoxGeometry(len + 0.36, 0.28, 0.32), m.whitePlaster);
  lowerBand.position.set(0, 4.1, fasciaZ);
  const upperBand = new THREE.Mesh(new THREE.BoxGeometry(len + 0.48, 0.26, 0.44), m.whitePlaster);
  upperBand.position.set(0, 5.02, fasciaZ + 0.04);
  const backScreen = new THREE.Mesh(new THREE.BoxGeometry(len + 0.2, 0.72, 0.1), sharedMats.terracottaWall);
  backScreen.position.set(0, 4.56, fasciaZ - 0.32);
  g.add(lowerBand, upperBand, backScreen);

  // Vertical mullions creating crisp hollow square punch-outs between lowerBand and upperBand
  const mullionStep = 0.96;
  const mullionCount = Math.max(4, Math.floor(len / mullionStep));
  const mullionGeo = new THREE.BoxGeometry(0.32, 0.68, 0.32);
  for (let i = 0; i <= mullionCount; i++) {
    const mx = -halfLen + (i / mullionCount) * len;
    const mullion = new THREE.Mesh(mullionGeo, m.whitePlaster);
    mullion.position.set(mx, 4.56, fasciaZ);
    g.add(mullion);
  }

  // Warm terracotta-red textured piers + crisp white-trimmed arched lintel tops!
  const colSpacing = 3.8;
  const colCount = Math.max(3, Math.round(len / colSpacing));
  const baySpan = len / colCount;
  const pierW = 0.48;
  const colBaseGeo = new THREE.BoxGeometry(0.58, 0.28, 0.56);
  const colPierGeo = new THREE.BoxGeometry(pierW, 3.22, 0.46);
  const colCapGeo = new THREE.BoxGeometry(0.58, 0.14, 0.56);
  const lightDiscGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.05, 8);

  for (let i = 0; i <= colCount; i++) {
    const lx = -halfLen + i * baySpan;
    const cBase = new THREE.Mesh(colBaseGeo, m.sandstoneDark);
    cBase.position.set(lx, 0.3, depth + 0.14);
    const cPier = new THREE.Mesh(colPierGeo, sharedMats.terracottaWall);
    cPier.position.set(lx, 2.05, depth + 0.14);
    const cCap = new THREE.Mesh(colCapGeo, m.whitePlaster);
    cCap.position.set(lx, 2.94, depth + 0.14);
    g.add(cBase, cPier, cCap);

    // Small pier-only collider (keeps the covered colonnade arcade fully walkable!)
    if (i > 0 && i < colCount) {
      const [cwx, cwz] = frame.toWorld(lx, depth + 0.14);
      addWallSegment(cwx - 0.02, cwz, cwx + 0.02, cwz, 0.25, 0, 3.7, `${cfg.buildingName} Col`);
    }

    if (i < colCount) {
      const lxMid = lx + baySpan * 0.5;
      // Crisp white-trimmed arched/corbelled lintel spandrel bridging adjacent terracotta piers
      const arch = createArchSpandrelMesh(
        baySpan - pierW + 0.06,
        2.96,
        3.54,
        3.68,
        0.42,
        sharedMats.terracottaWall,
        m.whitePlaster
      );
      arch.position.set(lxMid, 0, depth + 0.14);
      g.add(arch);

      // Recessed warm soffit downlight between column bays
      const disc = new THREE.Mesh(lightDiscGeo, m.fluorescent);
      disc.position.set(lxMid, 3.66, depth * 0.55);
      g.add(disc);
    }
  }

  // Individual shopfronts, recessed glass doors, warm interior glow & crisp fascia signboards
  const bayW = len / cfg.shops.length;
  cfg.shops.forEach((shop, idx) => {
    const bayCX = -halfLen + (idx + 0.5) * bayW;
    const accentMat = new THREE.MeshStandardMaterial({ color: shop.accentColor, roughness: 0.45 });

    // Accent trim band perched cleanly above the bay's fascia cornice
    const trim = new THREE.Mesh(new THREE.BoxGeometry(bayW - 0.18, 0.14, 0.48), accentMat);
    trim.position.set(bayCX, 5.22, fasciaZ + 0.04);
    g.add(trim);

    // Crisp signboard mounted proudly across the center of the punched-out white fascia
    const signW = Math.min(bayW * 0.72, 7.6);
    const signBacking = new THREE.Mesh(new THREE.BoxGeometry(signW + 0.2, 1.06, 0.14), m.darkMetal);
    signBacking.position.set(bayCX, 4.56, fasciaZ + 0.22);
    g.add(signBacking);

    const sign = shop.customSignTex
      ? (() => {
          const customTex = shop.customSignTex();
          const mat = new THREE.MeshStandardMaterial({
            map: customTex,
            emissive: new THREE.Color(0xffffff),
            emissiveMap: customTex,
            emissiveIntensity: 0.94,
            roughness: 0.34,
            metalness: 0.05,
            side: THREE.FrontSide,
          });
          return new THREE.Mesh(new THREE.PlaneGeometry(signW, 0.94), mat);
        })()
      : makeSignMesh(shop.name, shop.subtitle, signW, 0.94, {
          bg: shop.signBg,
          fg: shop.signFg,
          accent: shop.signAccent,
          emissiveIntensity: 0.9,
          doubleSide: false,
        });
    sign.position.set(bayCX, 4.56, fasciaZ + 0.3);
    g.add(sign);

    // Projecting circular black backlit blade sign (Pizza Baker's — step_171_shot_1_ghs_pizza_bakers_1313.png)
    if (shop.pizzaBlade) {
      const bladeTex = createPizzaSliceBladeTexture();
      const bladeFaceMat = new THREE.MeshStandardMaterial({
        map: bladeTex,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: bladeTex,
        emissiveIntensity: 1.05,
        roughness: 0.25,
        metalness: 0.1,
      });
      const bladeGroup = new THREE.Group();
      const bladeX = Math.min(halfLen - 0.65, bayCX + signW * 0.5 + 0.52);
      bladeGroup.position.set(bladeX, 3.18, fasciaZ + 0.18);

      const mountPlate = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.38, 0.08), m.darkMetal);
      const bracketArmTop = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.72), m.darkMetal);
      bracketArmTop.position.set(0, 0.14, 0.36);
      const bracketArmBot = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.72), m.darkMetal);
      bracketArmBot.position.set(0, -0.14, 0.36);

      const housing = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.58, 0.14, 28), m.darkMetal);
      housing.rotation.z = Math.PI * 0.5;
      housing.position.set(0, 0, 0.92);

      const faceGeo = new THREE.CircleGeometry(0.54, 28);
      const facePos = new THREE.Mesh(faceGeo, bladeFaceMat);
      facePos.position.set(0.074, 0, 0.92);
      facePos.rotation.y = Math.PI * 0.5;
      const faceNeg = new THREE.Mesh(faceGeo, bladeFaceMat);
      faceNeg.position.set(-0.074, 0, 0.92);
      faceNeg.rotation.y = -Math.PI * 0.5;

      bladeGroup.add(mountPlate, bracketArmTop, bracketArmBot, housing, facePos, faceNeg);
      g.add(bladeGroup);
    }

    // Recessed glass storefront + warm/laundry interior glow + dark-metal mullions + double door handles
    const glassW = Math.min(bayW - 1.8, 8.2);
    const glowBack = new THREE.Mesh(
      new THREE.PlaneGeometry(glassW - 0.18, 2.38),
      shop.laundromat ? sharedMats.laundryGlow : sharedMats.warmShopGlow
    );
    glowBack.position.set(bayCX, 1.46, 0.44);
    const glassPane = new THREE.Mesh(
      new THREE.BoxGeometry(glassW, 2.46, 0.08),
      shop.laundromat ? sharedMats.laundryGlass : m.glassFacade
    );
    glassPane.position.set(bayCX, 1.46, shop.laundromat ? 1.12 : 0.48);
    g.add(glowBack, glassPane);

    // Automated SpaceBasic Laundromat: 8 stainless-steel front-loading washers (4×2 stack) + 2 colorful laundry baskets!
    if (shop.laundromat) {
      const cols = 4;
      const rows = 2;
      const mW = 0.72;
      const mH = 0.84;
      const mD = 0.44;
      const spacingX = Math.min(1.05, (glassW - 1.4) / cols);
      const startX = bayCX - ((cols - 1) * spacingX) * 0.5;

      for (let r = 0; r < rows; r++) {
        for (let col = 0; col < cols; col++) {
          const mx = startX + col * spacingX;
          const my = 0.62 + r * 0.92;
          const mz = 0.68;

          const cabinet = new THREE.Mesh(new THREE.BoxGeometry(mW, mH, mD), sharedMats.washerBody);
          cabinet.position.set(mx, my, mz);
          const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.032, 8, 18), sharedMats.chrome);
          bezel.position.set(mx, my - 0.04, mz + mD * 0.5 + 0.015);
          const drum = new THREE.Mesh(new THREE.CircleGeometry(0.22, 16), sharedMats.washerDrum);
          drum.position.set(mx, my - 0.04, mz + mD * 0.5 + 0.012);
          const led = new THREE.Mesh(new THREE.SphereGeometry(0.024, 6, 6), sharedMats.ledBlue);
          led.position.set(mx + 0.22, my + 0.3, mz + mD * 0.5 + 0.018);
          const soap = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.07, 0.03), sharedMats.chrome);
          soap.position.set(mx - 0.18, my + 0.3, mz + mD * 0.5 + 0.015);
          g.add(cabinet, bezel, drum, led, soap);
        }
      }

      // 2 colorful laundry baskets sitting right in front of the sunlit laundromat window
      for (const [bxOff, bMat] of [
        [-glassW * 0.34, sharedMats.basketBlue],
        [glassW * 0.34, sharedMats.basketOrange],
      ] as [number, THREE.Material][]) {
        const basket = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.2, 0.42, 12), bMat);
        basket.position.set(bayCX + bxOff, 0.37, 1.48);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.028, 6, 14), bMat);
        rim.rotation.x = Math.PI * 0.5;
        rim.position.set(bayCX + bxOff, 0.58, 1.48);
        g.add(basket, rim);
      }

      const [iwx, iwz] = frame.toWorld(bayCX, depth + 1.15);
      interactables.push({
        id: 'ghs-laundromat',
        label: 'Drop Laundry Bag (SpaceBasic)',
        position: { x: iwx, y: 1.4, z: iwz },
        radius: 4.5,
        onInteract: (ctx) => {
          ctx.playChime(true);
          ctx.showToast(
            'GHS LAUNDROMAT',
            'Laundry Bag Checked In',
            'SpaceBasic token confirmed! Automated wash & fold pickup is ready in 24 hrs at B4 Laundromat.'
          );
        },
      });
    }

    // Framing mullions + transom bar + twin chrome door handles
    const mullionZ = shop.laundromat ? 1.14 : 0.5;
    const frameTop = new THREE.Mesh(new THREE.BoxGeometry(glassW + 0.18, 0.12, 0.14), m.darkMetal);
    frameTop.position.set(bayCX, 2.72, mullionZ);
    const transom = new THREE.Mesh(new THREE.BoxGeometry(glassW, 0.08, 0.12), m.darkMetal);
    transom.position.set(bayCX, 2.18, mullionZ);
    g.add(frameTop, transom);

    for (const mx of [-glassW * 0.5, -1.0, 1.0, glassW * 0.5]) {
      const mul = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.52, 0.14), m.darkMetal);
      mul.position.set(bayCX + mx, 1.46, mullionZ);
      g.add(mul);
    }
    for (const hx of [-0.14, 0.14]) {
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.46, 6), sharedMats.chrome);
      handle.position.set(bayCX + hx, 1.24, mullionZ + 0.07);
      g.add(handle);
    }

    // SBI ATM booth glowing screen detail
    if (shop.atm) {
      const booth = new THREE.Mesh(new THREE.BoxGeometry(1.5, 2.2, 0.36), m.whitePlaster);
      booth.position.set(bayCX - glassW * 0.36, 1.26, 0.58);
      const screen = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.52, 0.08), sharedMats.atmBlue);
      screen.position.set(bayCX - glassW * 0.36, 1.56, 0.78);
      const tray = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.1, 0.24), m.darkMetal);
      tray.position.set(bayCX - glassW * 0.36, 1.16, 0.78);
      g.add(booth, screen, tray);
    }

    // Divider pilaster between adjacent shops sharing one continuous terracotta-red colonnade
    if (idx > 0) {
      const divX = -halfLen + idx * bayW;
      const pilaster = new THREE.Mesh(new THREE.BoxGeometry(0.28, 3.68, 0.28), m.whitePlaster);
      pilaster.position.set(divX, 2.0, 0.42);
      g.add(pilaster);
    }
  });

  // Stone dining plaza + long wooden tables with bright YELLOW plastic molded chairs
  if (cfg.includeDiningPlaza) {
    const pDepth = cfg.plazaDepth ?? 6.2;
    const plazaStart = depth + 0.48;
    const plaza = new THREE.Mesh(new THREE.BoxGeometry(len + 0.6, 0.06, pDepth), m.paver);
    plaza.position.set(0, 0.03, plazaStart + pDepth * 0.5);
    plaza.receiveShadow = true;
    g.add(plaza);

    const tCount = cfg.tableCount ?? 4;
    const tableZ = plazaStart + pDepth * 0.52;
    for (let i = 0; i < tCount; i++) {
      const tFrac = tCount === 1 ? 0.5 : (i + 0.5) / tCount;
      const tlx = -halfLen + 1.8 + tFrac * (len - 3.6);
      addDiningTableWithYellowChairs(
        g,
        frame,
        tlx,
        tableZ,
        sharedMats.yellowChair,
        m.darkMetal,
        m.wood,
        `${cfg.buildingName} Dining Table`
      );
    }
  }

  // Manicured courtyard lawn strip framed by black-and-white curb & low black-and-gold wrought-iron railing
  if (cfg.includeLawnStrip) {
    const lStart = depth + 0.48 + (cfg.plazaDepth ?? 6.2);
    const lDepth = cfg.lawnDepth ?? 4.2;
    const lawnZ = lStart + lDepth * 0.5;
    const railZ = lStart + lDepth;

    // Leave clean wide pedestrian gate openings (~4.6m) so students walk right into the plaza
    const gapHalf = 2.3;
    const segments: [number, number][] =
      len > 26
        ? [
            [-halfLen, -halfLen * 0.32 - gapHalf],
            [-halfLen * 0.32 + gapHalf, halfLen * 0.32 - gapHalf],
            [halfLen * 0.32 + gapHalf, halfLen],
          ]
        : [
            [-halfLen, -gapHalf],
            [gapHalf, halfLen],
          ];

    for (const [sx0, sx1] of segments) {
      const sLen = sx1 - sx0;
      if (sLen < 1.2) continue;
      const grassPatch = new THREE.Mesh(new THREE.BoxGeometry(sLen, 0.04, lDepth), m.grass);
      grassPatch.position.set((sx0 + sx1) * 0.5, 0.02, lawnZ);
      grassPatch.receiveShadow = true;
      g.add(grassPatch);

      addLowGardenRailingSpan(g, frame, sx0, sx1, railZ, m.curbStripe, m.darkMetal, m.gold);
      // Inner low curb edging the stone dining plaza
      const innerCurb = new THREE.Mesh(new THREE.BoxGeometry(sLen, 0.14, 0.2), m.curbStripe);
      innerCurb.position.set((sx0 + sx1) * 0.5, 0.07, lStart);
      g.add(innerCurb);
    }
  }

  parent.add(g);
}

function buildGhsCentralStreetAndBaba(
  parent: THREE.Group,
  interactables: InteractableItem[]
): void {
  const m = getMaterials();
  const street = new THREE.Group();

  const sharedMats = {
    yellowChair: new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      roughness: 0.34,
      metalness: 0.04,
    }),
    warmShopGlow: new THREE.MeshStandardMaterial({
      color: 0xfff0cc,
      emissive: new THREE.Color(0xffd28a),
      emissiveIntensity: 0.36,
      roughness: 0.6,
    }),
    laundryGlow: new THREE.MeshStandardMaterial({
      color: 0xf0f9ff,
      emissive: new THREE.Color(0xbae6fd),
      emissiveIntensity: 0.52,
      roughness: 0.4,
    }),
    laundryGlass: new THREE.MeshStandardMaterial({
      color: 0xe0f2fe,
      roughness: 0.12,
      metalness: 0.18,
      transparent: true,
      opacity: 0.26,
    }),
    terracottaWall: new THREE.MeshStandardMaterial({
      map: createTerracottaArcadeTexture(),
      roughness: 0.78,
      metalness: 0.03,
      side: THREE.DoubleSide,
    }),
    atmBlue: new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: new THREE.Color(0x0ea5e9),
      emissiveIntensity: 1.75,
    }),
    chrome: new THREE.MeshStandardMaterial({
      color: 0xdce1e8,
      roughness: 0.18,
      metalness: 0.88,
    }),
    washerBody: new THREE.MeshStandardMaterial({
      color: 0xe5e7eb,
      roughness: 0.28,
      metalness: 0.68,
    }),
    washerDrum: new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.16,
      metalness: 0.75,
    }),
    ledBlue: new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: new THREE.Color(0x0ea5e9),
      emissiveIntensity: 2.0,
    }),
    basketBlue: new THREE.MeshStandardMaterial({
      color: 0x0284c7,
      roughness: 0.48,
    }),
    basketOrange: new THREE.MeshStandardMaterial({
      color: 0xea580c,
      roughness: 0.48,
    }),
  };

  // Authentic 2025/2026 GHS terracotta-red arched colonnade arcades + automated SpaceBasic Laundromat
  const flushArcades: FlushColonnadeConfig[] = [
    // B1 Block — South road-facing entry facade right inside GHS Main Gate
    {
      buildingName: 'B1 Block',
      edgeIndex: 3,
      tStart: 0.05,
      tEnd: 0.95,
      outHint: [0.35, 0.94],
      depth: 3.1,
      shops: [
        {
          name: "PIZZA BAKER'S",
          subtitle: 'FRESH OVEN PIZZAS • SHAKES • GARLIC BREAD',
          accentColor: 0xf97316,
          signBg: '#24140d',
          signFg: '#ffedd5',
          signAccent: '#fb923c',
          customSignTex: createPizzaBakersSignTexture,
          pizzaBlade: true,
        },
        {
          name: 'DIALOG CAFE',
          subtitle: 'HAND-TOSSED PIZZA • PASTA • COFFEE',
          accentColor: 0x16a34a,
          signBg: '#14532d',
          signFg: '#fefce8',
          signAccent: '#facc15',
        },
      ],
      includeDiningPlaza: true,
      plazaDepth: 5.4,
      tableCount: 3,
      includeLawnStrip: true,
      lawnDepth: 3.8,
    },
    // B3 Block — North side wide Central Street facade
    {
      buildingName: 'B3 Block',
      edgeIndex: 1,
      tStart: 0.03,
      tEnd: 0.97,
      outHint: [0.38, 0.93],
      depth: 3.2,
      shops: [
        {
          name: 'BURGER FARM',
          subtitle: 'BURGERS • FRIES • SHAKES',
          accentColor: 0x15803d,
          signBg: '#14532d',
          signFg: '#fef08a',
          signAccent: '#eab308',
        },
        {
          name: 'CHATKARA',
          subtitle: 'SOYA CHAAP • MOMOS • PARANTHAS',
          accentColor: 0xea580c,
          signBg: '#7c2d12',
          signFg: '#ffedd5',
          signAccent: '#facc15',
        },
        {
          name: 'DEV SWEETS & BAKERS',
          subtitle: 'SHAKES • SANDWICHES • LAVA CAKE',
          accentColor: 0xfacc15,
          signBg: '#7f1d1d',
          signFg: '#fef3c7',
          signAccent: '#facc15',
        },
      ],
      includeDiningPlaza: true,
      plazaDepth: 7.4,
      tableCount: 6,
      includeLawnStrip: true,
      lawnDepth: 5.2,
    },
    // B4 Block — Modest depth plaza strictly clear of TEDx Chowk (edge 0 faces SE toward street & Chowk)
    {
      buildingName: 'B4 Block',
      edgeIndex: 0,
      tStart: 0.04,
      tEnd: 0.96,
      outHint: [0.37, 0.93],
      depth: 3.0,
      shops: [
        {
          name: 'SIX SEASONS CAFE',
          subtitle: 'COFFEE • BOWLS • MAGGI',
          accentColor: 0xd97706,
          signBg: '#451a03',
          signFg: '#fef3c7',
          signAccent: '#fbbf24',
        },
        {
          name: 'GHS LAUNDROMAT',
          subtitle: 'SPACEBASIC • AUTOMATED WASHERS',
          accentColor: 0x0ea5e9,
          signBg: '#0c4a6e',
          signFg: '#f0f9ff',
          signAccent: '#38bdf8',
          laundromat: true,
        },
      ],
      includeDiningPlaza: true,
      plazaDepth: 3.6,
      tableCount: 3,
      includeLawnStrip: false,
    },
    // G2 Block — South side directly across Central Street from B3
    {
      buildingName: 'G2 Block',
      edgeIndex: 0,
      tStart: 0.04,
      tEnd: 0.96,
      outHint: [-0.37, -0.93],
      depth: 3.1,
      shops: [
        {
          name: 'SUBWAY • GHS',
          subtitle: 'SUBS • WRAPS • COOKIES',
          accentColor: 0x16a34a,
          signBg: '#14532d',
          signFg: '#fef08a',
          signAccent: '#4ade80',
        },
        {
          name: 'CHOWPAATY JUNCTION',
          subtitle: 'CHAAT • DOSA • SHAKES',
          accentColor: 0xdb2777,
          signBg: '#831843',
          signFg: '#fce7f3',
          signAccent: '#f472b6',
        },
        {
          name: 'BELGIAN WAFFLE CO.',
          subtitle: 'WAFFLES • THICK SHAKES',
          accentColor: 0xd97706,
          signBg: '#2b160c',
          signFg: '#fde68a',
          signAccent: '#d97706',
        },
      ],
      includeDiningPlaza: true,
      plazaDepth: 5.8,
      tableCount: 6,
      includeLawnStrip: false,
    },
    // G4 Block — South side facing Mess Hall approach
    {
      buildingName: 'G4 Block',
      edgeIndex: 5,
      tStart: 0.04,
      tEnd: 0.96,
      outHint: [-0.35, -0.94],
      depth: 3.0,
      shops: [
        {
          name: 'SBI ATM & MART',
          subtitle: '24 HR CASH • CONVENIENCE',
          accentColor: 0x0284c7,
          signBg: '#075985',
          signFg: '#ffffff',
          signAccent: '#7dd3fc',
          atm: true,
        },
        {
          name: 'AMUL & SARAS PARLOUR',
          subtitle: 'MILK • ICE CREAM • LASSI',
          accentColor: 0xef4444,
          signBg: '#991b1b',
          signFg: '#fef2f2',
          signAccent: '#facc15',
        },
        {
          name: '24×7 ESSENTIAL MART',
          subtitle: 'SNACKS • STATIONERY • MILK',
          accentColor: 0xfacc15,
          signBg: '#1e3a8a',
          signFg: '#ffffff',
          signAccent: '#facc15',
        },
      ],
      includeDiningPlaza: true,
      plazaDepth: 5.2,
      tableCount: 3,
      includeLawnStrip: false,
    },
  ];

  for (const cfg of flushArcades) {
    buildFlushColonnadeArcade(street, cfg, sharedMats, interactables);
  }

  // Low black-and-gold wrought-iron garden railings + black-and-white curbs edging the road along G2 & G4 plazas
  const g2 = REAL_BUILDINGS.find((item) => item.name === 'G2 Block');
  if (g2 && g2.polygon.length >= 2) {
    const f = buildOrientedFrame(g2.polygon[0], g2.polygon[1], 0.04, 0.96, [-0.37, -0.93]);
    const g2Rail = new THREE.Group();
    g2Rail.position.set(f.originX, 0, f.originZ);
    g2Rail.rotation.y = f.yaw;
    const gap = 2.4;
    addLowGardenRailingSpan(g2Rail, f, -f.length * 0.5, -gap, 10.6, m.curbStripe, m.darkMetal, m.gold);
    addLowGardenRailingSpan(g2Rail, f, gap, f.length * 0.5, 10.6, m.curbStripe, m.darkMetal, m.gold);
    street.add(g2Rail);
  }
  const g4 = REAL_BUILDINGS.find((item) => item.name === 'G4 Block');
  if (g4 && g4.polygon.length >= 6) {
    const f = buildOrientedFrame(g4.polygon[5], g4.polygon[0], 0.04, 0.96, [-0.35, -0.94]);
    const g4Rail = new THREE.Group();
    g4Rail.position.set(f.originX, 0, f.originZ);
    g4Rail.rotation.y = f.yaw;
    const gap = 2.4;
    addLowGardenRailingSpan(g4Rail, f, -f.length * 0.5, -gap, 10.2, m.curbStripe, m.darkMetal, m.gold);
    addLowGardenRailingSpan(g4Rail, f, gap, f.length * 0.5, 10.2, m.curbStripe, m.darkMetal, m.gold);
    street.add(g4Rail);
  }

  // Criss-crossing overhead café string lights over EAST & WEST stretches (leaves Mess Hall [-298..-270, 213..235] unobstructed!)
  const dx = -334 - -196;
  const dz = 256 - 204;
  const roadLen = Math.hypot(dx, dz);
  const poleGeo = new THREE.CylinderGeometry(0.08, 0.11, 6.4, 8);
  const bulbMatrices: THREE.Matrix4[] = [];
  const nx = -dz / roadLen;
  const nz = dx / roadLen;

  const addSpanGroup = (startX: number, startZ: number, endX: number, endZ: number, pairs: number) => {
    for (let i = 0; i < pairs; i++) {
      const t = pairs === 1 ? 0 : i / (pairs - 1);
      const cx = startX + (endX - startX) * t;
      const cz = startZ + (endZ - startZ) * t;
      const pLeft = new THREE.Vector3(cx - nx * 7.2, 6.2, cz - nz * 7.2);
      const pRight = new THREE.Vector3(cx + nx * 7.2, 6.2, cz + nz * 7.2);

      const pL = new THREE.Mesh(poleGeo, m.darkMetal);
      pL.position.set(pLeft.x, 3.2, pLeft.z);
      const pR = new THREE.Mesh(poleGeo, m.darkMetal);
      pR.position.set(pRight.x, 3.2, pRight.z);
      street.add(pL, pR);

      addStringLightCatenary(street, pLeft, pRight, 0.72, bulbMatrices, 10);
      if (i < pairs - 1) {
        const nt = (i + 1) / (pairs - 1);
        const ncx = startX + (endX - startX) * nt;
        const ncz = startZ + (endZ - startZ) * nt;
        const npLeft = new THREE.Vector3(ncx - nx * 7.2, 6.2, ncz - nz * 7.2);
        const npRight = new THREE.Vector3(ncx + nx * 7.2, 6.2, ncz + nz * 7.2);
        addStringLightCatenary(street, pLeft, npRight, 0.95, bulbMatrices, 10);
        addStringLightCatenary(street, pRight, npLeft, 0.95, bulbMatrices, 10);
      }
    }
  };
  addSpanGroup(-198, 204, -242, 223.5, 3);
  addSpanGroup(-290, 248, -330, 258, 3);

  const bulbInst = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.11, 6, 6),
    m.stringLight,
    bulbMatrices.length
  );
  bulbMatrices.forEach((mat, idx) => bulbInst.setMatrixAt(idx, mat));
  bulbInst.instanceMatrix.needsUpdate = true;
  street.add(bulbInst);

  // Girls' Hostel Courtyard Pergola with Bougainvillea & String Lights at (-246, 0, 282)
  const pg = new THREE.Group();
  pg.position.set(-246, 0, 282);
  pg.rotation.y = 0.35;
  const pFloor = new THREE.Mesh(new THREE.BoxGeometry(8.5, 0.08, 6.8), m.paver);
  pFloor.position.y = 0.04;
  pFloor.receiveShadow = true;
  pg.add(pFloor);
  for (const ox of [-3.6, 3.6]) {
    for (const oz of [-2.8, 2.8]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.24, 3.6, 0.24), m.sandstoneDark);
      post.position.set(ox, 1.8, oz);
      pg.add(post);
      const bloom = new THREE.Mesh(new THREE.IcosahedronGeometry(0.62, 1), m.bougainvillea);
      bloom.position.set(ox, 3.15, oz);
      pg.add(bloom);
    }
  }
  for (let bx = -3.4; bx <= 3.4; bx += 1.13) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.18, 6.2), m.wood);
    beam.position.set(bx, 3.72, 0);
    pg.add(beam);
  }
  for (const oz of [-1.4, 1.4]) {
    const bench = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.12, 0.56), m.wood);
    bench.position.set(0, 0.48, oz);
    pg.add(bench);
  }
  const pgBulbs: THREE.Matrix4[] = [];
  addStringLightCatenary(
    pg,
    new THREE.Vector3(-3.6, 3.5, -2.8),
    new THREE.Vector3(3.6, 3.5, 2.8),
    0.35,
    pgBulbs,
    9
  );
  addStringLightCatenary(
    pg,
    new THREE.Vector3(3.6, 3.5, -2.8),
    new THREE.Vector3(-3.6, 3.5, 2.8),
    0.35,
    pgBulbs,
    9
  );
  const pgBulbInst = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.09, 6, 6),
    m.stringLight,
    pgBulbs.length
  );
  pgBulbs.forEach((mat, idx) => pgBulbInst.setMatrixAt(idx, mat));
  pgBulbInst.instanceMatrix.needsUpdate = true;
  pg.add(pgBulbInst);
  street.add(pg);

  // BABA Food Court Pavilion at EXACT real POI (-191, -3)
  const baba = new THREE.Group();
  baba.position.set(-191, 0, -3);
  baba.rotation.y = 0.25;
  const babaPlinth = new THREE.Mesh(new THREE.BoxGeometry(9.0, 0.22, 6.8), m.sandstoneDark);
  babaPlinth.position.y = 0.11;
  baba.add(babaPlinth);
  const babaCounter = new THREE.Mesh(new THREE.BoxGeometry(6.8, 1.15, 2.4), m.crimsonWall);
  babaCounter.position.set(0, 0.78, -1.2);
  baba.add(babaCounter);
  for (const px of [-4.0, 4.0]) {
    for (const pz of [-2.8, 2.8]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 3.6, 8), m.whitePlaster);
      col.position.set(px, 1.9, pz);
      baba.add(col);
    }
  }
  const babaRoof = new THREE.Mesh(
    new THREE.BoxGeometry(9.8, 0.36, 7.6),
    new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.65 })
  );
  babaRoof.position.y = 3.85;
  baba.add(babaRoof);
  const babaSign = makeSignMesh('BABA FOOD COURT', 'CHAI • ROLLS • MAGGI • JUICE', 7.4, 1.45, {
    bg: '#431407',
    fg: '#fef3c7',
    accent: '#fb923c',
    emissiveIntensity: 0.9,
    doubleSide: true,
  });
  babaSign.position.set(0, 4.82, 3.45);
  baba.add(babaSign);
  const babaSignBack = babaSign.clone();
  babaSignBack.position.z = -3.45;
  babaSignBack.rotation.y = Math.PI;
  baba.add(babaSignBack);
  for (const tx of [-2.2, 2.2]) {
    const tTop = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.08, 0.9), m.wood);
    tTop.position.set(tx, 0.8, 1.8);
    baba.add(tTop);
  }
  addBoxCollider(-191, 1.0, -3, 6.8, 2.0, 2.4, 'BABA Food Court Counter');
  street.add(baba);

  parent.add(street);
}

/**
 * Authentic TEDx Chowk widened road junction at (-258, 0, 224) — NO STAGE!
 * Features smooth widened dark asphalt disc, subtle flush painted teal/gold road emblem (step_180_shot_1),
 * 2 small landscaped curved outer shoulder islands w/ yellow-and-black striped curbs & low shrubs,
 * a tall quad-lamp street floodlight pole, and crisp "TEDx CHOWK • GOOD HOST SPACES" street plaque (step_67_shot_2).
 */
function buildTedxChowkJunction(parent: THREE.Group): void {
  const m = getMaterials();
  const chowk = new THREE.Group();
  chowk.name = 'TedxChowkJunction';
  const cx = -258;
  const cz = 224;
  chowk.position.set(cx, 0, cz);

  // Smooth widened circular asphalt intersection (r = 14.5m, top flush at y = 0.036)
  const asphaltTex = createPlainAsphaltTexture();
  const darkAsphaltMat = new THREE.MeshStandardMaterial({
    map: asphaltTex,
    roughness: 0.92,
    metalness: 0.04,
  });
  const roadDisc = new THREE.Mesh(new THREE.CylinderGeometry(14.5, 14.7, 0.04, 48), darkAsphaltMat);
  roadDisc.position.y = 0.016;
  roadDisc.receiveShadow = true;
  chowk.add(roadDisc);

  // Subtle painted circular chowk ring/graphic flush at road center (y = 0.042 — walkable, drive-over!)
  const emblemTex = createTedxChowkRoadTexture();
  const emblemMat = new THREE.MeshStandardMaterial({
    map: emblemTex,
    transparent: true,
    roughness: 0.88,
    metalness: 0.02,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const emblem = new THREE.Mesh(new THREE.CircleGeometry(6.2, 48), emblemMat);
  emblem.rotation.x = -Math.PI * 0.5;
  emblem.position.y = 0.042;
  emblem.receiveShadow = true;
  chowk.add(emblem);

  // Yellow-and-black striped curb material matching real GHS shoulder islands
  const ybCurbTex = createYellowBlackCurbTexture(6);
  const ybCurbMat = new THREE.MeshStandardMaterial({
    map: ybCurbTex,
    roughness: 0.82,
    metalness: 0.02,
  });
  const islandSoilMat = new THREE.MeshStandardMaterial({ color: 0x3b6e2f, roughness: 0.96 });

  // 2 small landscaped curved outer shoulder islands positioned cleanly outside traffic lanes
  // (placed along the east/west median shoulders between the split GHS Main Road lanes!)
  const islands: { ox: number; oz: number; rotY: number; withLight: boolean; withPlaque: boolean }[] = [
    { ox: -12.8, oz: 6.2, rotY: -0.35, withLight: true, withPlaque: true },
    { ox: 12.8, oz: -4.8, rotY: Math.PI - 0.35, withLight: false, withPlaque: false },
  ];

  const shrubMatrices: THREE.Matrix4[] = [];
  const tmp = new THREE.Object3D();

  for (const isl of islands) {
    const ig = new THREE.Group();
    ig.position.set(isl.ox, 0, isl.oz);
    ig.rotation.y = isl.rotY;

    // Curved crescent/oval shoulder island edged in crisp yellow-and-black striped curb
    const curbBase = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.35, 0.24, 24), ybCurbMat);
    curbBase.scale.set(1.38, 1, 0.62);
    curbBase.position.y = 0.12;
    curbBase.receiveShadow = true;
    ig.add(curbBase);

    const lawnTop = new THREE.Mesh(new THREE.CylinderGeometry(2.92, 2.98, 0.26, 24), islandSoilMat);
    lawnTop.scale.set(1.34, 1, 0.56);
    lawnTop.position.y = 0.13;
    lawnTop.receiveShadow = true;
    ig.add(lawnTop);

    // Low lush shrubs along the curved island (zero sightline obstruction!)
    const offsets: [number, number, number][] = [
      [-2.1, 0.35, 0.56],
      [-0.7, -0.35, 0.66],
      [0.8, 0.28, 0.62],
      [2.1, -0.25, 0.52],
      [0.1, 0.45, 0.48],
    ];
    const cosR = Math.cos(isl.rotY);
    const sinR = Math.sin(isl.rotY);
    for (const [sx, sz, sr] of offsets) {
      const wx = cx + isl.ox + sx * cosR + sz * sinR;
      const wz = cz + isl.oz - sx * sinR + sz * cosR;
      tmp.position.set(wx, 0.48, wz);
      tmp.scale.set(sr * 1.15, sr * 0.78, sr * 1.05);
      tmp.rotation.set(0, sx + sz, 0);
      tmp.updateMatrix();
      shrubMatrices.push(tmp.matrix.clone());
    }

    if (isl.withLight) {
      // Tall sleek quad-lamp street floodlight pole at island edge
      const poleX = -1.6;
      const poleZ = 0;
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.36, 0.6, 12), m.concrete);
      base.position.set(poleX, 0.3, poleZ);
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.16, 10.2, 12), m.darkMetal);
      mast.position.set(poleX, 5.4, poleZ);
      mast.castShadow = true;
      const headHub = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.18, 0.24, 12), m.darkMetal);
      headHub.position.set(poleX, 10.45, poleZ);
      ig.add(base, mast, headHub);

      for (let i = 0; i < 4; i++) {
        const ang = (i * Math.PI) / 2 + Math.PI / 4;
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.95), m.darkMetal);
        arm.position.set(poleX + Math.sin(ang) * 0.46, 10.48, poleZ + Math.cos(ang) * 0.46);
        arm.rotation.y = ang;
        const fixture = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.14, 0.38), m.darkMetal);
        fixture.position.set(poleX + Math.sin(ang) * 0.88, 10.38, poleZ + Math.cos(ang) * 0.88);
        fixture.rotation.order = 'YXZ';
        fixture.rotation.set(0.32, ang, 0);
        // Attach lens directly as child of fixture so emissive LED face is guaranteed flush downward-outward
        const lens = new THREE.Mesh(new THREE.PlaneGeometry(0.48, 0.3), m.floodlight);
        lens.position.set(0, -0.075, 0);
        lens.rotation.x = Math.PI * 0.5;
        fixture.add(lens);
        ig.add(arm, fixture);
      }

      // Tiny mast collider only so pedestrians never snag on the wide chowk
      const mwx = cx + isl.ox + poleX * cosR + poleZ * sinR;
      const mwz = cz + isl.oz - poleX * sinR + poleZ * cosR;
      addBoxCollider(mwx, 2.0, mwz, 0.65, 4.0, 0.65, 'TEDx Chowk Floodlight Pole');
    }

    if (isl.withPlaque) {
      // Crisp street plaque sign "TEDx CHOWK • GOOD HOST SPACES" (step_67_shot_2)
      const plaqueGroup = new THREE.Group();
      plaqueGroup.position.set(1.65, 0, -0.1);
      plaqueGroup.rotation.y = 0.65;
      for (const px of [-1.05, 1.05]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.055, 2.35, 8), m.darkMetal);
        post.position.set(px, 1.18, 0);
        plaqueGroup.add(post);
      }
      const backing = new THREE.Mesh(new THREE.BoxGeometry(2.75, 1.02, 0.12), m.darkMetal);
      backing.position.set(0, 1.98, 0);
      const faceF = makeSignMesh('TEDx CHOWK', 'GOOD HOST SPACES', 2.58, 0.88, {
        bg: '#0f172a',
        fg: '#f8fafc',
        accent: '#facc15',
        emissiveIntensity: 0.92,
        doubleSide: false,
      });
      faceF.position.set(0, 1.98, 0.068);
      const faceB = faceF.clone();
      faceB.position.z = -0.068;
      faceB.rotation.y = Math.PI;
      plaqueGroup.add(backing, faceF, faceB);
      ig.add(plaqueGroup);
    }

    chowk.add(ig);
  }

  // Instanced low lush shrubs across both shoulder islands
  const shrubInst = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(1.0, 1),
    m.foliageLight,
    shrubMatrices.length
  );
  shrubMatrices.forEach((mat, idx) => shrubInst.setMatrixAt(idx, mat));
  shrubInst.instanceMatrix.needsUpdate = true;
  parent.add(shrubInst);

  parent.add(chowk);
}

/**
 * GHS Entrance Elevated Seating Terraces, Hedges, Illuminated Billboards & Inter-Block Walkways (step_180_shot_1.png).
 * All coordinates verified clear of GHS Hostel Main Road, Subway Road, hostel polygons, and TEDx Chowk (d >= 70m).
 */
function buildGhsEntranceCourtyardAndWalkways(parent: THREE.Group): void {
  const m = getMaterials();
  const group = new THREE.Group();
  group.name = 'GhsEntranceCourtyardAndWalkways';

  const hedgeMat = new THREE.MeshStandardMaterial({
    color: 0x2d5a27,
    roughness: 0.92,
  });
  const yellowChairMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    roughness: 0.34,
    metalness: 0.04,
  });
  const blueBinMat = new THREE.MeshStandardMaterial({
    color: 0x1d6fe8,
    roughness: 0.36,
    metalness: 0.08,
  });

  const addCafeTableWithYellowChairs = (
    host: THREE.Group,
    lx: number,
    baseY: number,
    lz: number
  ) => {
    const t = new THREE.Group();
    t.position.set(lx, baseY, lz);
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.72, 8), m.darkMetal);
    ped.position.y = 0.36;
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.3, 0.04, 12), m.darkMetal);
    base.position.y = 0.02;
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.56, 0.055, 16), m.wood);
    top.position.y = 0.74;
    top.receiveShadow = true;
    t.add(ped, base, top);

    const seatGeo = new THREE.BoxGeometry(0.38, 0.05, 0.38);
    const backGeo = new THREE.BoxGeometry(0.36, 0.34, 0.045);
    const legGeo = new THREE.CylinderGeometry(0.016, 0.014, 0.42, 6);
    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) / 2 + Math.PI / 4;
      const cg = new THREE.Group();
      cg.position.set(Math.sin(ang) * 0.8, 0, Math.cos(ang) * 0.8);
      cg.rotation.y = ang + Math.PI;
      const seat = new THREE.Mesh(seatGeo, yellowChairMat);
      seat.position.y = 0.43;
      const back = new THREE.Mesh(backGeo, yellowChairMat);
      back.position.set(0, 0.62, -0.17);
      cg.add(seat, back);
      for (const ox of [-0.15, 0.15]) {
        for (const oz of [-0.15, 0.15]) {
          const cl = new THREE.Mesh(legGeo, yellowChairMat);
          cl.position.set(ox, 0.21, oz);
          cg.add(cl);
        }
      }
      t.add(cg);
    }
    host.add(t);
  };

  const addIlluminatedBillboard = (
    host: THREE.Group,
    lx: number,
    baseY: number,
    lz: number,
    rotY: number,
    tex: THREE.CanvasTexture
  ) => {
    const bb = new THREE.Group();
    bb.position.set(lx, baseY, lz);
    bb.rotation.y = rotY;
    for (const px of [-1.85, 1.85]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 4.1, 8), m.darkMetal);
      post.position.set(px, 2.05, 0);
      bb.add(post);
    }
    const frameBox = new THREE.Mesh(new THREE.BoxGeometry(4.55, 2.38, 0.2), m.darkMetal);
    frameBox.position.set(0, 3.25, 0);
    const faceMat = new THREE.MeshStandardMaterial({
      map: tex,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: tex,
      emissiveIntensity: 0.78,
      roughness: 0.28,
    });
    const faceF = new THREE.Mesh(new THREE.PlaneGeometry(4.3, 2.15), faceMat);
    faceF.position.set(0, 3.25, 0.11);
    const faceB = faceF.clone();
    faceB.position.z = -0.11;
    faceB.rotation.y = Math.PI;
    bb.add(frameBox, faceF, faceB);
    host.add(bb);
  };

  const terraceSpecs: {
    cx: number;
    cz: number;
    yaw: number;
    w: number;
    d: number;
    tableXs: number[];
    billboardTex: THREE.CanvasTexture;
  }[] = [
    {
      // North shoulder inside GHS Main Gate (leading cleanly toward B1 & Pizza Baker's)
      cx: -168.5,
      cz: 173.2,
      yaw: 0.37,
      w: 10.8,
      d: 4.6,
      tableXs: [-2.4, 2.4],
      billboardTex: createGhsBillboardTexture(
        'WELCOME TO GHS • MUJ',
        'GOOD HOST SPACES',
        'DINING  •  CAFES  •  24×7 LAUNDRY  •  FITNESS',
        '#1d4ed8',
        '#f4c430'
      ),
    },
    {
      // South shoulder across GHS Main Road near gate entrance
      cx: -185.5,
      cz: 221.0,
      yaw: 0.37 + Math.PI,
      w: 11.6,
      d: 4.8,
      tableXs: [-3.4, 0, 3.4],
      billboardTex: createGhsBillboardTexture(
        'CAMPUS LIFE • 2025/26',
        'GHS NIGHT STREET',
        'LIVE SCREENINGS  •  FOOD FESTS  •  TEDx CHOWK',
        '#991b1b',
        '#f4c430'
      ),
    },
  ];

  for (const spec of terraceSpecs) {
    // Safety guard keeping TEDx Chowk >= 18m clear
    if (Math.hypot(spec.cx + 258, spec.cz - 224) < 18) continue;

    const tg = new THREE.Group();
    tg.position.set(spec.cx, 0, spec.cz);
    tg.rotation.y = spec.yaw;

    const topY = 0.34;
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(spec.w, topY, spec.d), m.paver);
    plinth.position.y = topY * 0.5;
    plinth.receiveShadow = true;
    const coping = new THREE.Mesh(
      new THREE.BoxGeometry(spec.w + 0.14, 0.08, spec.d + 0.14),
      m.sandstoneDark
    );
    coping.position.y = topY - 0.03;
    tg.add(plinth, coping);

    // Twin low approach steps centered along road-facing (+Z) side
    const step1 = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.17, 0.42), m.sandstoneLight);
    step1.position.set(0, 0.085, spec.d * 0.5 + 0.46);
    step1.receiveShadow = true;
    const step2 = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.17, 0.36), m.sandstoneDark);
    step2.position.set(0, 0.255, spec.d * 0.5 + 0.18);
    step2.receiveShadow = true;
    tg.add(step1, step2);

    // Continuous trimmed dark-green hedges (0.9m tall) wrapping back & outer terrace edges
    const backHedge = new THREE.Mesh(new THREE.BoxGeometry(spec.w - 0.4, 0.9, 0.68), hedgeMat);
    backHedge.position.set(0, topY + 0.45, -spec.d * 0.5 + 0.38);
    tg.add(backHedge);
    for (const side of [-1, 1] as const) {
      const sideHedge = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.9, spec.d - 1.1), hedgeMat);
      sideHedge.position.set(side * (spec.w * 0.5 - 0.38), topY + 0.45, 0.16);
      tg.add(sideHedge);
    }

    // Outdoor café tables with yellow chairs
    for (const tx of spec.tableXs) {
      addCafeTableWithYellowChairs(tg, tx, topY, -0.05);
    }

    // Bright blue cylindrical GHS waste bin flanking the steps
    addBlueWasteBin(tg, 2.35, 0, spec.d * 0.5 + 0.48, blueBinMat, m.darkMetal);

    // Illuminated GHS welcome/event billboard angled slightly toward approaching students
    addIlluminatedBillboard(tg, spec.w * 0.5 - 2.6, topY, -spec.d * 0.5 + 0.4, 0.18, spec.billboardTex);

    // Leafy shade trees flanking terrace outer corners
    const treeLX = -(spec.w * 0.5 + 1.35);
    const treeLZ = -spec.d * 0.25;
    addShadeTree(tg, treeLX, treeLZ, 0.88);
    const cosY = Math.cos(spec.yaw);
    const sinY = Math.sin(spec.yaw);
    addBoxCollider(
      spec.cx + treeLX * cosY + treeLZ * sinY,
      1.6,
      spec.cz - treeLX * sinY + treeLZ * cosY,
      0.55,
      3.2,
      0.55,
      'GHS Terrace Tree'
    );

    group.add(tg);
  }

  // Crisp paved stone pedestrian alleys running cleanly between B1/B3 and G2/G3/G4
  const addStoneAlley = (ax: number, az: number, bx: number, bz: number, width: number) => {
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz);
    const mx = (ax + bx) * 0.5;
    const mz = (az + bz) * 0.5;
    const yaw = Math.atan2(dx, dz);

    const alley = new THREE.Group();
    alley.position.set(mx, 0, mz);
    alley.rotation.y = yaw;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(width, 0.05, len), m.paver);
    deck.position.y = 0.025;
    deck.receiveShadow = true;
    alley.add(deck);
    for (const side of [-1, 1] as const) {
      const curb = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.09, len), m.sandstoneDark);
      curb.position.set(side * (width * 0.5 + 0.09), 0.045, 0);
      curb.receiveShadow = true;
      alley.add(curb);
    }
    group.add(alley);
  };

  // B1 / B3 pedestrian alley (verified clear of both B1 & B3 walls!)
  addStoneAlley(-225.0, 186.0, -236.0, 144.0, 3.6);
  // G2 / G3 / G4 pedestrian alley (verified clear of G2 & G4, connects straight to pergola!)
  addStoneAlley(-248.5, 260.5, -260.0, 290.0, 3.6);

  parent.add(group);
}

export function buildGhsHostels(scene: THREE.Scene): GhsHostelsHandle {
  const root = new THREE.Group();
  root.name = 'ghs_hostels_youtube_overhaul';
  const interactables: InteractableItem[] = [];

  // 1. All real OSM residential, mess, pool house, faculty & utility blocks (100% solid addSolidPolygon!)
  buildRealBuildings(root, interactables);

  // 2. Hero Authentic GHS Main Gate at (-153.8, 159.4, yaw=2.041): mustard-ochre piers crowned with
  //    individual royal-blue 4-sided "GHS | Good Host Spaces" lightboxes (open sky across driveway!),
  //    24°C glowing red LED board, wrought-iron gates w/ gold finials, outer perimeter wing fences flush w/ landscape.ts,
  //    and sloped amber-yellow cantilevered biometric flap-barrier station!
  buildHeroGhsMainGate(root);

  // 3. Flush terracotta-red arched colonnade arcades (authentic 2025/2026 outlets + automated SpaceBasic Laundromat!),
  //    stone dining plazas with bright yellow molded chairs, black-and-white curbs, low black-and-gold garden railings,
  //    overhead string lights, courtyard pergola & BABA Food Court!
  buildGhsCentralStreetAndBaba(root, interactables);

  // 4. GHS Entrance elevated seating terraces, hedges, illuminated billboards, waste bins & stone inter-block walkways!
  buildGhsEntranceCourtyardAndWalkways(root);

  // 5. Authentic TEDx Chowk widened road junction at (-258, 0, 224) — NO STAGE!
  buildTedxChowkJunction(root);

  scene.add(root);
  return { interactables };
}
