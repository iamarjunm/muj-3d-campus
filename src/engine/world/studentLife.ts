import * as THREE from 'three';
import type { InteractableItem } from '@/types/campus';
import { REAL_BUILDINGS, REAL_PITCHES } from '@/engine/data/mujRealMap';
import {
  createExtrudedPolygonMesh,
  addPolygonCollider,
  polygonBounds,
} from '@/engine/data/geometryHelpers';
import {
  addBoxCollider,
  addWallSegment,
  SUBWAY_START,
  SUBWAY_LEN,
  SUBWAY_UX,
  SUBWAY_UZ,
  SUBWAY_HALF_WIDTH,
  SUBWAY_DEPTH,
  STAIRS_START,
  STAIRS_LEN,
  STAIRS_UX,
  STAIRS_UZ,
  STAIRS_TOP_Y,
} from '@/engine/core/terrain';
import { getMaterials } from '@/engine/core/materials';
import {
  createSignTexture,
  createMuralTexture,
  createConcertScreenTexture,
  getCricketFieldTexture,
  getCourtTexture,
  createCourtyardMandalaWallTexture,
} from '@/engine/core/textures';

export interface StudentLifeHandle {
  interactables: InteractableItem[];
  totalMedallions: number;
  update: (
    dt: number,
    elapsed: number,
    nightFactor: number,
    concertMode: boolean,
    playerPos: { x: number; y: number; z: number },
    onCollectMedallion?: (title: string, found: number, total: number) => void
  ) => void;
}

const STAIRS_YAW = Math.atan2(-STAIRS_UX, -STAIRS_UZ);
const STAIRS_RIGHT_X = -STAIRS_UZ;
const STAIRS_RIGHT_Z = STAIRS_UX;

function stairToWorld(s: number, t: number): [number, number] {
  return [
    STAIRS_START[0] + s * STAIRS_UX + t * STAIRS_RIGHT_X,
    STAIRS_START[1] + s * STAIRS_UZ + t * STAIRS_RIGHT_Z,
  ];
}

interface MedallionState {
  title: string;
  x: number;
  baseY: number;
  z: number;
  holder: THREE.Group;
  spinner: THREE.Group;
  haloMat: THREE.MeshBasicMaterial;
  collected: boolean;
}

interface OrientedRect {
  cx: number;
  cz: number;
  length: number;
  width: number;
  angleY: number;
}

interface ConcertRig {
  group: THREE.Group;
  interactable: InteractableItem;
  screen: ReturnType<typeof createConcertScreenTexture>;
  spots: {
    light: THREE.SpotLight;
    target: THREE.Object3D;
    coneMat: THREE.ShaderMaterial;
    pivot: THREE.Group;
    phase: number;
    baseColor: number;
    side: number;
  }[];
  stageWash: THREE.PointLight;
}

interface ShotState {
  active: boolean;
  t: number;
  duration: number;
  idlePos: THREE.Vector3;
  start: THREE.Vector3;
  hoop: THREE.Vector3;
}

function makeGlowSign(
  title: string,
  subtitle: string,
  bg: string,
  fg: string,
  accent: string,
  width: number,
  height: number,
  emissiveIntensity = 0.72
): THREE.MeshStandardMaterial {
  const tex = createSignTexture(title, subtitle, { bg, fg, accent, width, height });
  return new THREE.MeshStandardMaterial({
    map: tex,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: tex,
    emissiveIntensity,
    roughness: 0.35,
    metalness: 0.08,
  });
}

function createSubwayStripeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const stripes = 8;
  const h = c.height / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#d8ceb9' : '#8a9198';
    ctx.fillRect(0, i * h, c.width, h);
    ctx.fillStyle = 'rgba(0,0,0,0.08)';
    ctx.fillRect(0, i * h, c.width, 3);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 6);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createJaliBalustradeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 128);

  // Carved warm Jaipur white-stone jali frame & diagonal diamond lattice cutouts
  ctx.fillStyle = '#f6f0e6';
  ctx.fillRect(0, 0, 256, 128);

  ctx.globalCompositeOperation = 'destination-out';
  const cols = 4;
  const cellW = 256 / cols;
  const midY = 64;
  for (let i = 0; i < cols; i++) {
    const cx = (i + 0.5) * cellW;
    // Outer scalloped diamond void
    ctx.beginPath();
    ctx.moveTo(cx, 16);
    ctx.lineTo(cx + cellW * 0.36, midY);
    ctx.lineTo(cx, 112);
    ctx.lineTo(cx - cellW * 0.36, midY);
    ctx.closePath();
    ctx.fill();
    // Corner trefoil cutouts between diamonds
    for (const dx of [-cellW * 0.5, cellW * 0.5]) {
      for (const cy of [24, 104]) {
        ctx.beginPath();
        ctx.arc(cx + dx, cy, 10, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.globalCompositeOperation = 'source-over';

  // Crisp inner rosette mullions
  ctx.strokeStyle = '#efe5d6';
  ctx.lineWidth = 4;
  for (let i = 0; i < cols; i++) {
    const cx = (i + 0.5) * cellW;
    ctx.beginPath();
    ctx.moveTo(cx, 16);
    ctx.lineTo(cx, 112);
    ctx.moveTo(cx - cellW * 0.36, midY);
    ctx.lineTo(cx + cellW * 0.36, midY);
    ctx.stroke();
    ctx.fillStyle = '#e7dac6';
    ctx.beginPath();
    ctx.arc(cx, midY, 8, 0, Math.PI * 2);
    ctx.fill();
  }
  // Top and bottom solid stone rails
  ctx.fillStyle = '#f2e8da';
  ctx.fillRect(0, 0, 256, 12);
  ctx.fillRect(0, 116, 256, 12);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(16, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createStripedMarbleTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#efe7d8';
  ctx.fillRect(0, 0, 512, 512);
  const bands = 8;
  const bh = 512 / bands;
  for (let i = 0; i < bands; i++) {
    if (i % 2 === 1) {
      ctx.fillStyle = '#7e8389';
      ctx.fillRect(0, i * bh, 512, bh);
    }
    ctx.strokeStyle = 'rgba(180,165,145,0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, i * bh);
    ctx.lineTo(512, i * bh);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 3);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function addStringLightStrand(
  parent: THREE.Object3D,
  start: THREE.Vector3,
  end: THREE.Vector3,
  sag: number,
  bulbs: number,
  cordMat: THREE.Material,
  bulbMat: THREE.Material
): void {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 14; i++) {
    const t = i / 14;
    const p = new THREE.Vector3().lerpVectors(start, end, t);
    p.y -= 4 * sag * t * (1 - t);
    pts.push(p);
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  parent.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 14, 0.026, 4, false), cordMat));

  const bulbGeo = new THREE.SphereGeometry(0.105, 6, 5);
  const inst = new THREE.InstancedMesh(bulbGeo, bulbMat, bulbs);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < bulbs; i++) {
    const p = curve.getPoint((i + 0.5) / bulbs);
    p.y -= 0.08;
    dummy.position.copy(p);
    dummy.updateMatrix();
    inst.setMatrixAt(i, dummy.matrix);
  }
  inst.instanceMatrix.needsUpdate = true;
  parent.add(inst);
}

function fitOrientedRect(poly: readonly [number, number][]): OrientedRect {
  const b = polygonBounds(poly);
  if (poly.length < 4) {
    return {
      cx: b.cx,
      cz: b.cz,
      length: Math.max(b.width, b.depth),
      width: Math.min(b.width, b.depth),
      angleY: b.width >= b.depth ? Math.PI / 2 : 0,
    };
  }
  const p0 = poly[0];
  const p1 = poly[1];
  const p2 = poly[2];
  const l0 = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
  const l1 = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);

  if (l0 >= l1) {
    return {
      cx: b.cx,
      cz: b.cz,
      length: l0,
      width: l1,
      angleY: Math.atan2(p1[0] - p0[0], p1[1] - p0[1]),
    };
  }
  return {
    cx: b.cx,
    cz: b.cz,
    length: l1,
    width: l0,
    angleY: Math.atan2(p2[0] - p1[0], p2[1] - p1[1]),
  };
}

function makeShapeFromPoly(poly: readonly [number, number][]): THREE.Shape {
  const shape = new THREE.Shape();
  shape.moveTo(poly[0][0], -poly[0][1]);
  for (let i = 1; i < poly.length; i++) {
    shape.lineTo(poly[i][0], -poly[i][1]);
  }
  shape.closePath();
  return shape;
}

function makeWorldPlanarUvShapeGeo(poly: readonly [number, number][]): THREE.ShapeGeometry {
  const b = polygonBounds(poly);
  const geo = new THREE.ShapeGeometry(makeShapeFromPoly(poly));
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    uvs[i * 2] = (x - b.minX) / Math.max(1, b.width);
    uvs[i * 2 + 1] = (z - b.minZ) / Math.max(1, b.depth);
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return geo;
}

/**
 * Builds crisp raised 3D blocky lettering for the iconic "SUB WAY" facade sign.
 */
function build3DSubwayLetters(mat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const t = 0.14;
  const h = 0.85;
  const w = 0.56;
  const d = 0.18;

  const bar = (x: number, y: number, bw: number, bh: number, rotZ = 0) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, d), mat);
    m.position.set(x, y, 0);
    m.rotation.z = rotZ;
    g.add(m);
  };

  const drawChar = (ch: string, ox: number) => {
    switch (ch) {
      case 'S':
        bar(ox, h * 0.42, w, t);
        bar(ox, 0, w, t);
        bar(ox, -h * 0.42, w, t);
        bar(ox - w * 0.42, h * 0.21, t, h * 0.45);
        bar(ox + w * 0.42, -h * 0.21, t, h * 0.45);
        break;
      case 'U':
        bar(ox - w * 0.42, 0, t, h);
        bar(ox + w * 0.42, 0, t, h);
        bar(ox, -h * 0.42, w, t);
        break;
      case 'B':
        bar(ox - w * 0.42, 0, t, h);
        bar(ox, h * 0.42, w, t);
        bar(ox, 0, w * 0.92, t);
        bar(ox, -h * 0.42, w, t);
        bar(ox + w * 0.4, h * 0.21, t, h * 0.44);
        bar(ox + w * 0.42, -h * 0.21, t, h * 0.44);
        break;
      case 'W':
        bar(ox - w * 0.48, 0, t, h);
        bar(ox + w * 0.48, 0, t, h);
        bar(ox - w * 0.16, -h * 0.12, t * 0.92, h * 0.72, -0.2);
        bar(ox + w * 0.16, -h * 0.12, t * 0.92, h * 0.72, 0.2);
        break;
      case 'A':
        bar(ox - w * 0.24, 0, t, h * 1.04, -0.25);
        bar(ox + w * 0.24, 0, t, h * 1.04, 0.25);
        bar(ox, -h * 0.08, w * 0.65, t);
        break;
      case 'Y':
        bar(ox - w * 0.24, h * 0.24, t, h * 0.56, 0.42);
        bar(ox + w * 0.24, h * 0.24, t, h * 0.56, -0.42);
        bar(ox, -h * 0.22, t, h * 0.54);
        break;
      default:
        break;
    }
  };

  const letters: [string, number][] = [
    ['S', -2.7],
    ['U', -1.85],
    ['B', -1.0],
    ['W', 0.6],
    ['A', 1.65],
    ['Y', 2.55],
  ];
  for (const [ch, ox] of letters) drawChar(ch, ox);
  return g;
}

/**
 * Builds a white scalloped Rajasthani cusped-arch portal facade frame.
 */
function buildCuspedArchFacade(
  outerW: number,
  outerH: number,
  openW: number,
  openH: number,
  depth: number,
  mat: THREE.Material
): THREE.Mesh {
  const shape = new THREE.Shape();
  shape.moveTo(-outerW / 2, 0);
  shape.lineTo(outerW / 2, 0);
  shape.lineTo(outerW / 2, outerH);
  shape.lineTo(-outerW / 2, outerH);
  shape.closePath();

  // Scalloped Rajasthani multi-foil arch opening cutout
  const hw = openW / 2;
  const springY = openH * 0.62;
  const hole = new THREE.Path();
  hole.moveTo(-hw, 0);
  hole.lineTo(hw, 0);
  hole.lineTo(hw, springY);

  const lobes = 6;
  for (let i = 0; i < lobes; i++) {
    const a0 = (i / lobes) * Math.PI;
    const a1 = ((i + 1) / lobes) * Math.PI;
    const aMid = (a0 + a1) * 0.5;
    const rx = hw;
    const ry = openH - springY;
    // Slight inward cusp dip between lobes for unmistakable Rajasthani scalloped arch
    const cuspR = 0.88;
    const cx = Math.cos(aMid) * rx * cuspR;
    const cy = springY + Math.sin(aMid) * ry * cuspR;
    const ex = Math.cos(a1) * rx;
    const ey = springY + Math.sin(a1) * ry;
    hole.quadraticCurveTo(cx, cy, ex, ey);
  }
  hole.lineTo(-hw, 0);
  shape.holes.push(hole);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.04,
    bevelSegments: 1,
  });
  geo.translate(0, 0, -depth / 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Builds ornamental white vertical-bar double metal gates swung cleanly open outward (+Z).
 */
function buildOpenOrnamentalGates(
  openW: number,
  gateH: number,
  mat: THREE.Material
): THREE.Group {
  const g = new THREE.Group();
  const leafW = openW * 0.44;

  for (const side of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(side * (openW * 0.5 - 0.08), 0, 0);
    // Swing cleanly open outward toward +Z (>105 deg) so the entire entry stays clear!
    pivot.rotation.y = side * 1.85;

    const dir = -side;
    const frameTop = new THREE.Mesh(new THREE.BoxGeometry(leafW, 0.08, 0.08), mat);
    frameTop.position.set(dir * leafW * 0.5, gateH, 0);
    pivot.add(frameTop);
    const frameBot = new THREE.Mesh(new THREE.BoxGeometry(leafW, 0.08, 0.08), mat);
    frameBot.position.set(dir * leafW * 0.5, 0.16, 0);
    pivot.add(frameBot);
    const frameMid = new THREE.Mesh(new THREE.BoxGeometry(leafW, 0.06, 0.06), mat);
    frameMid.position.set(dir * leafW * 0.5, gateH * 0.52, 0);
    pivot.add(frameMid);

    const bars = 8;
    for (let i = 0; i <= bars; i++) {
      const bx = dir * (i / bars) * leafW;
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, gateH, 5), mat);
      bar.position.set(bx, gateH * 0.5 + 0.08, 0);
      pivot.add(bar);
    }
    g.add(pivot);
  }
  return g;
}

/**
 * Builds a Rajasthani arched side window with white scalloped plaster trim,
 * sill moulding, reflective dark glass, and crisp metal grille bars.
 */
function buildRajasthaniSideWindow(
  width: number,
  height: number,
  frameMat: THREE.Material,
  glassMat: THREE.Material,
  barMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group();
  const hw = width * 0.5;
  const springY = height * 0.56;

  const surround = buildCuspedArchFacade(width + 0.44, height + 0.34, width, height - 0.12, 0.16, frameMat);
  g.add(surround);

  const pane = new THREE.Mesh(new THREE.PlaneGeometry(width + 0.06, height - 0.08), glassMat);
  pane.position.set(0, height * 0.48, -0.02);
  g.add(pane);

  for (const bx of [-hw * 0.46, 0, hw * 0.46]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.04, springY + 0.25, 0.05), barMat);
    bar.position.set(bx, (springY + 0.25) * 0.5, 0.03);
    g.add(bar);
  }
  for (const by of [height * 0.26, springY]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(width, 0.045, 0.05), barMat);
    bar.position.set(0, by, 0.03);
    g.add(bar);
  }

  const sill = new THREE.Mesh(new THREE.BoxGeometry(width + 0.62, 0.16, 0.34), frameMat);
  sill.position.set(0, -0.04, 0.06);
  g.add(sill);

  return g;
}

// =============================================================================
// 1. HERO OLD MESS: OPEN ROOFTOP CONCOURSE (y=6.4), NE ROOF-TO-GROUND STAIRS,
//    & GROUND-LEVEL DOUBLE-HEIGHT OCHRE BREEZEWAY (y=0, s∈[78,124], t∈[-19,28])
//    Matches YouTube frame step_738_shot_3_old_mess_10_55.png!
// =============================================================================
function buildSmallChhatri(
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  scale: number,
  m: ReturnType<typeof getMaterials>
): void {
  const chhatri = new THREE.Group();
  chhatri.position.set(x, y, z);
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(2.0 * scale, 2.3 * scale, 0.45 * scale, 8),
    m.sandstoneLight
  );
  base.position.set(0, 0.225 * scale, 0);
  chhatri.add(base);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const col = new THREE.Mesh(
      new THREE.CylinderGeometry(0.12 * scale, 0.15 * scale, 2.35 * scale, 8),
      m.whitePlaster
    );
    col.position.set(Math.cos(a) * 1.58 * scale, 1.55 * scale, Math.sin(a) * 1.58 * scale);
    chhatri.add(col);
  }
  const cornice = new THREE.Mesh(
    new THREE.CylinderGeometry(2.1 * scale, 2.28 * scale, 0.22 * scale, 8),
    m.sandstoneDark
  );
  cornice.position.set(0, 2.72 * scale, 0);
  chhatri.add(cornice);
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(1.92 * scale, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.56),
    m.dome
  );
  dome.position.set(0, 2.8 * scale, 0);
  dome.castShadow = true;
  chhatri.add(dome);
  const finial = new THREE.Mesh(new THREE.ConeGeometry(0.2 * scale, 0.72 * scale, 8), m.gold);
  finial.position.set(0, 4.88 * scale, 0);
  chhatri.add(finial);
  parent.add(chhatri);
}

function addLocalBoxCollider(
  s: number,
  y: number,
  t: number,
  sx: number,
  sy: number,
  sz: number,
  label: string
): void {
  const [wx, wz] = stairToWorld(s, t);
  addBoxCollider(wx, y, wz, sx, sy, sz, label);
}

function addLocalWallSegment(
  sA: number,
  tA: number,
  sB: number,
  tB: number,
  halfThick: number,
  minY: number,
  maxY: number,
  label: string
): void {
  const [ax, az] = stairToWorld(sA, tA);
  const [bx, bz] = stairToWorld(sB, tB);
  addWallSegment(ax, az, bx, bz, halfThick, minY, maxY, label);
}

function buildOldMessFoodHub(root: THREE.Group, interactables: InteractableItem[]): void {
  const m = getMaterials();
  const group = new THREE.Group();
  group.name = 'old_mess_food_hub';
  root.add(group);

  const ochreMat = new THREE.MeshStandardMaterial({
    color: 0xe6ab38,
    roughness: 0.78,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  const ochreCeilingMat = new THREE.MeshStandardMaterial({
    color: 0xf6deaa,
    emissive: new THREE.Color(0xffe1a0),
    emissiveIntensity: 0.22,
    roughness: 0.86,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  const alcoveDarkMat = new THREE.MeshStandardMaterial({
    color: 0x3b261b,
    roughness: 0.85,
    metalness: 0.05,
  });
  const counterTopMat = new THREE.MeshStandardMaterial({
    color: 0x363434,
    roughness: 0.28,
    metalness: 0.18,
  });
  const stripedMarbleMat = new THREE.MeshStandardMaterial({
    map: createStripedMarbleTexture(),
    roughness: 0.24,
    metalness: 0.08,
  });
  const jaliScreenMat = new THREE.MeshStandardMaterial({
    map: createJaliBalustradeTexture(),
    alphaTest: 0.42,
    roughness: 0.76,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  const redGraniteMat = new THREE.MeshStandardMaterial({
    color: 0x5c1f1c,
    roughness: 0.26,
    metalness: 0.14,
  });
  const pinkSandstoneMat = new THREE.MeshStandardMaterial({
    color: 0xe8c4aa,
    roughness: 0.32,
    metalness: 0.05,
  });
  const lionStoneMat = new THREE.MeshStandardMaterial({
    color: 0xeed8a4,
    roughness: 0.34,
    metalness: 0.16,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xd4a43b,
    roughness: 0.24,
    metalness: 0.88,
  });
  const soilMat = new THREE.MeshStandardMaterial({
    color: 0x4b3626,
    roughness: 0.96,
    metalness: 0.0,
  });
  const mandalaWallMat = new THREE.MeshStandardMaterial({
    map: createCourtyardMandalaWallTexture(),
    roughness: 0.74,
    metalness: 0.02,
  });
  const f1DeckMats: THREE.Material[] = [
    ochreMat,
    ochreMat,
    stripedMarbleMat,
    ochreCeilingMat,
    ochreMat,
    ochreMat,
  ];

  // Local frame aligned directly to Grand Staircase (STAIRS_TOP_Y = 10.4m):
  // local +X = +t (East), local -Z = +s (North), local +Y = world Y (0 = ground!)
  const bw = new THREE.Group();
  bw.name = 'old_mess_complex';
  bw.position.set(STAIRS_START[0], 0, STAIRS_START[1]);
  bw.rotation.y = STAIRS_YAW;
  group.add(bw);

  const roofTopY = STAIRS_TOP_Y; // 10.4m
  const f1FloorY = 5.2;
  const f1SlabThick = 0.25; // bottom = 4.95m, top = 5.20m
  const f1SlabBotY = f1FloorY - f1SlabThick; // 4.95m
  const roofBotY = 9.95;

  const bwTMin = -19.5;
  const bwTMax = 24.5;
  const bwW = bwTMax - bwTMin; // 44.0m
  const bwMidX = (bwTMin + bwTMax) * 0.5; // +2.5m
  const bwS0 = 34.0;
  const bwS1 = 86.0;
  const bwDepth = bwS1 - bwS0; // 52.0m
  const bwMidZ = -(bwS0 + bwS1) * 0.5; // -60.0m
  const rearZ = -85.0; // s = 85.0m

  // =========================================================================
  // 2A. SOUTH RETAINING BACKWALL (s = 34.0, y = 0..10.0) & FLOOR (y = 0.02)
  //     Tucked cleanly behind the Grand Staircase steps!
  // =========================================================================
  const southWall = new THREE.Mesh(
    new THREE.BoxGeometry(bwW + 0.4, 10.0, 0.65),
    ochreMat
  );
  southWall.position.set(bwMidX, 5.0, -bwS0);
  southWall.receiveShadow = true;
  bw.add(southWall);
  // Crisp white pilasters & cornice bands breaking up the South interior backdrop
  for (let px = bwTMin + 3.0; px <= bwTMax - 2.5; px += 6.5) {
    const pil = new THREE.Mesh(new THREE.BoxGeometry(0.65, 9.85, 0.82), m.whitePlaster);
    pil.position.set(px, 4.925, -bwS0 - 0.14);
    bw.add(pil);
  }
  const southMidBand = new THREE.Mesh(new THREE.BoxGeometry(bwW + 0.5, 0.28, 0.9), m.sandstoneDark);
  southMidBand.position.set(bwMidX, f1FloorY - 0.05, -bwS0 - 0.14);
  bw.add(southMidBand);
  addLocalWallSegment(bwS0, bwTMin, bwS0, bwTMax, 0.45, 0, 10.0, 'Old Mess South Wall');

  // Striped cream-and-gray marble ground floor (top strictly at y = 0.02)
  const marbleFloor = new THREE.Mesh(
    new THREE.BoxGeometry(bwW + 0.6, 0.06, bwDepth + 0.4),
    stripedMarbleMat
  );
  marbleFloor.position.set(bwMidX, -0.01, bwMidZ);
  marbleFloor.receiveShadow = true;
  bw.add(marbleFloor);

  // Cream-sandstone threshold curbs along West & East open-air flanks (flush y = 0.03)
  for (const edgeX of [bwTMin, bwTMax]) {
    const curb = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.04, bwDepth), m.sandstoneLight);
    curb.position.set(edgeX, 0.01, bwMidZ);
    curb.receiveShadow = true;
    bw.add(curb);
  }

  // Subtle terracotta service walkway strip in front of Ground Floor Nescafé & CCD
  const serviceStrip = new THREE.Mesh(
    new THREE.BoxGeometry(bwW - 2.0, 0.03, 3.6),
    m.sandstoneDark
  );
  serviceStrip.position.set(bwMidX, 0.018, -81.0);
  serviceStrip.receiveShadow = true;
  bw.add(serviceStrip);

  // =========================================================================
  // 2B. 1ST-FLOOR DECK (y = 4.95..5.20) WITH EXACT STAIRWELL CUTOUTS
  //     Left cutout:  s ∈ [42.0, 58.0], t ∈ [-17.4, -14.2]
  //     Right cutout: s ∈ [42.0, 58.0], t ∈ [19.8, 23.0]
  // =========================================================================
  const f1Slabs: { x: number; w: number; z: number; d: number }[] = [
    { x: 2.8, w: 34.0, z: -60.0, d: 52.0 },    // Center deck: t ∈ [-14.2, 19.8], s ∈ [34, 86]
    { x: -16.85, w: 5.3, z: -72.0, d: 28.0 },  // North landing L: t ∈ [-19.5, -14.2], s ∈ [58, 86]
    { x: 22.15, w: 4.7, z: -72.0, d: 28.0 },   // North landing R: t ∈ [19.8, 24.5], s ∈ [58, 86]
    { x: -16.85, w: 5.3, z: -38.0, d: 8.0 },   // South apron L: t ∈ [-19.5, -14.2], s ∈ [34, 42]
    { x: 22.15, w: 4.7, z: -38.0, d: 8.0 },    // South apron R: t ∈ [19.8, 24.5], s ∈ [34, 42]
    { x: -18.45, w: 2.1, z: -50.0, d: 16.0 },  // Outer strip L: t ∈ [-19.5, -17.4], s ∈ [42, 58]
    { x: 23.75, w: 1.5, z: -50.0, d: 16.0 },   // Outer strip R: t ∈ [23.0, 24.5], s ∈ [42, 58]
  ];
  for (const sl of f1Slabs) {
    const slab = new THREE.Mesh(
      new THREE.BoxGeometry(sl.w, f1SlabThick, sl.d),
      f1DeckMats
    );
    slab.position.set(sl.x, f1SlabBotY + f1SlabThick * 0.5, sl.z);
    slab.receiveShadow = true;
    bw.add(slab);
  }

  // Luminous ceiling soffit directly beneath the y = 10.4m Grand Staircase platform
  const f1Ceiling = new THREE.Mesh(
    new THREE.BoxGeometry(bwW + 0.1, 0.08, bwDepth + 0.1),
    ochreCeilingMat
  );
  f1Ceiling.position.set(bwMidX, roofBotY - 0.01, bwMidZ); // bottom at 9.90, top at 9.98
  f1Ceiling.receiveShadow = true;
  bw.add(f1Ceiling);

  // Subtle perimeter fascia bands on open West & East flanks (ZERO side walls!)
  const fasciaSignMat = makeGlowSign(
    'OLD MESS • FOOD COURT',
    'NESCAFÉ • CCD • UPPER FOOD COURT',
    '#4a1d0b',
    '#fff3d6',
    '#fb923c',
    768,
    96,
    0.68
  );
  for (const side of [-1, 1] as const) {
    const edgeX = side < 0 ? bwTMin : bwTMax;
    const midBand = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.36, bwDepth + 0.2), m.sandstoneDark);
    midBand.position.set(edgeX, f1SlabBotY + 0.16, bwMidZ);
    bw.add(midBand);
    const midTrim = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.12, bwDepth + 0.26), m.whitePlaster);
    midTrim.position.set(edgeX, f1FloorY - 0.02, bwMidZ);
    bw.add(midTrim);
    const topBand = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.28, bwDepth + 0.24), m.sandstoneDark);
    topBand.position.set(edgeX, roofBotY - 0.08, bwMidZ);
    bw.add(topBand);

    const sideBanner = new THREE.Mesh(new THREE.PlaneGeometry(11.6, 0.85), fasciaSignMat);
    sideBanner.position.set(edgeX + side * 0.2, 5.08, -60.0);
    sideBanner.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
    bw.add(sideBanner);
  }

  // =========================================================================
  // 2C. WALKABLE SYMMETRIC INTERNAL STAIRCASES (s = 42 -> 58, y = 0 -> 5.2m)
  //     Left: t ∈ [-17.4, -14.2] (center -15.8)
  //     Right: t ∈ [19.8, 23.0] (center +21.4)
  // =========================================================================
  const omSteps = 22;
  const omS0 = 42.0;
  const omRun = 16.0;
  const omStepD = omRun / omSteps;
  const omStepH = f1FloorY / omSteps;
  const omSlopeLen = Math.hypot(omRun, f1FloorY);
  const omSlopeAng = Math.atan2(f1FloorY, omRun);

  for (const [stairLabel, sx] of [
    ['W', -15.8],
    ['E', 21.4],
  ] as [string, number][]) {
    for (let i = 0; i < omSteps; i++) {
      const topY = (i + 1) * omStepH;
      const sz = -(omS0 + (i + 0.5) * omStepD);
      const step = new THREE.Mesh(
        new THREE.BoxGeometry(3.14, topY, omStepD + 0.04),
        i % 2 === 0 ? m.sandstoneLight : m.sandstone
      );
      step.position.set(sx, topY * 0.5, sz);
      step.receiveShadow = true;
      bw.add(step);
      const nose = new THREE.Mesh(new THREE.BoxGeometry(3.16, 0.04, 0.08), m.whitePlaster);
      nose.position.set(sx, topY + 0.01, sz + omStepD * 0.44);
      bw.add(nose);
    }

    for (const side of [-1, 1] as const) {
      const rx = sx + side * 1.54;
      const topRail = new THREE.Mesh(
        new THREE.BoxGeometry(0.1, 0.09, omSlopeLen + 0.25),
        m.whitePlaster
      );
      topRail.position.set(rx, f1FloorY * 0.5 + 0.96, -(omS0 + omRun * 0.5));
      topRail.rotation.x = omSlopeAng;
      bw.add(topRail);

      const midRail = new THREE.Mesh(
        new THREE.BoxGeometry(0.06, 0.06, omSlopeLen + 0.16),
        m.whitePlaster
      );
      midRail.position.set(rx, f1FloorY * 0.5 + 0.54, -(omS0 + omRun * 0.5));
      midRail.rotation.x = omSlopeAng;
      bw.add(midRail);

      // Horizontal 1F stairwell rim guardrail along the floor cutout edge
      const f1EdgeRail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.09, omRun + 0.1), m.whitePlaster);
      f1EdgeRail.position.set(rx, f1FloorY + 1.0, -(omS0 + omRun * 0.5));
      bw.add(f1EdgeRail);
      const f1EdgeMid = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, omRun + 0.1), m.whitePlaster);
      f1EdgeMid.position.set(rx, f1FloorY + 0.52, -(omS0 + omRun * 0.5));
      bw.add(f1EdgeMid);

      for (let p = 0; p <= 4; p++) {
        const f = p / 4;
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.0, 0.08), m.whitePlaster);
        post.position.set(rx, f * f1FloorY + 0.48, -(omS0 + f * omRun));
        bw.add(post);

        const rimPost = new THREE.Mesh(new THREE.BoxGeometry(0.07, 1.02, 0.07), m.whitePlaster);
        rimPost.position.set(rx, f1FloorY + 0.51, -(omS0 + f * omRun));
        bw.add(rimPost);
      }
      addLocalWallSegment(
        omS0,
        sx + side * 1.6,
        omS0 + omRun,
        sx + side * 1.6,
        0.14,
        0,
        6.5,
        `Old Mess Stair Rail ${stairLabel}${side}`
      );
    }

    // 1st-floor South stairwell drop guardrail (s = 42.0)
    const dropTop = new THREE.Mesh(new THREE.BoxGeometry(3.22, 0.1, 0.14), m.whitePlaster);
    dropTop.position.set(sx, f1FloorY + 1.0, -omS0);
    bw.add(dropTop);
    const dropMid = new THREE.Mesh(new THREE.BoxGeometry(3.18, 0.06, 0.08), m.whitePlaster);
    dropMid.position.set(sx, f1FloorY + 0.52, -omS0);
    bw.add(dropMid);
    for (let k = -1; k <= 1; k++) {
      const dPost = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.02, 0.08), m.whitePlaster);
      dPost.position.set(sx + k * 0.95, f1FloorY + 0.51, -omS0);
      bw.add(dPost);
    }
    addLocalWallSegment(
      omS0,
      sx - 1.6,
      omS0,
      sx + 1.6,
      0.14,
      5.0,
      6.6,
      `Old Mess Stairwell Guard ${stairLabel}`
    );
  }

  // =========================================================================
  // 2D. OPEN-AIR COLONNADE, STRING LIGHTS, LED DOWNLIGHTS & 1F SAFETY RAILS
  // =========================================================================
  const flankColS = [38.0, 48.0, 56.0, 65.0, 73.0, 81.0];
  const gfOuterColGeo = new THREE.CylinderGeometry(0.36, 0.4, f1SlabBotY, 14);
  const gfOuterBaseGeo = new THREE.CylinderGeometry(0.46, 0.5, 0.28, 12);
  const gfOuterCapGeo = new THREE.CylinderGeometry(0.52, 0.38, 0.26, 12);
  const f1OuterColH = roofBotY - f1FloorY; // 4.75m
  const f1OuterColGeo = new THREE.CylinderGeometry(0.33, 0.37, f1OuterColH, 12);
  const f1OuterBaseGeo = new THREE.CylinderGeometry(0.44, 0.48, 0.24, 12);
  const f1OuterCapGeo = new THREE.CylinderGeometry(0.48, 0.35, 0.24, 12);

  for (const fx of [-18.6, 23.6]) {
    for (const sz of flankColS) {
      // Ground-floor outer yellow column (y = 0 .. 4.95)
      const gCol = new THREE.Mesh(gfOuterColGeo, ochreMat);
      gCol.position.set(fx, f1SlabBotY * 0.5, -sz);
      gCol.castShadow = true;
      bw.add(gCol);
      const gBase = new THREE.Mesh(gfOuterBaseGeo, m.sandstoneLight);
      gBase.position.set(fx, 0.14, -sz);
      bw.add(gBase);
      const gCap = new THREE.Mesh(gfOuterCapGeo, m.sandstoneLight);
      gCap.position.set(fx, f1SlabBotY - 0.13, -sz);
      bw.add(gCap);
      addLocalBoxCollider(sz, f1SlabBotY * 0.5, fx, 0.84, f1SlabBotY, 0.84, 'Old Mess Outer Pillar GF');

      // 1st-floor outer yellow column (y = 5.2 .. 9.95)
      const uCol = new THREE.Mesh(f1OuterColGeo, ochreMat);
      uCol.position.set(fx, f1FloorY + f1OuterColH * 0.5, -sz);
      bw.add(uCol);
      const uBase = new THREE.Mesh(f1OuterBaseGeo, m.sandstoneLight);
      uBase.position.set(fx, f1FloorY + 0.12, -sz);
      bw.add(uBase);
      const uCap = new THREE.Mesh(f1OuterCapGeo, m.sandstoneLight);
      uCap.position.set(fx, roofBotY - 0.12, -sz);
      bw.add(uCap);
      addLocalBoxCollider(
        sz,
        f1FloorY + f1OuterColH * 0.5,
        fx,
        0.78,
        f1OuterColH,
        0.78,
        'Old Mess Outer Pillar 1F'
      );
    }
  }

  // Waist-high white safety railings on 1st Floor open-air flanks (ZERO ground-blocking walls!)
  const railS0 = 34.2;
  const railS1 = 83.2;
  const railLen = railS1 - railS0;
  const railMidZ = -(railS0 + railS1) * 0.5;
  for (const [label, rx] of [
    ['W', -19.25],
    ['E', 24.25],
  ] as [string, number][]) {
    const curb = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.18, railLen), m.sandstoneLight);
    curb.position.set(rx, f1FloorY + 0.09, railMidZ);
    bw.add(curb);
    const mid = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.07, railLen), m.whitePlaster);
    mid.position.set(rx, f1FloorY + 0.56, railMidZ);
    bw.add(mid);
    const top = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, railLen), m.whitePlaster);
    top.position.set(rx, f1FloorY + 1.0, railMidZ);
    bw.add(top);

    const postCount = Math.floor(railLen / 2.45) + 1;
    const postGeo = new THREE.BoxGeometry(0.08, 0.96, 0.08);
    const postInst = new THREE.InstancedMesh(postGeo, m.whitePlaster, postCount);
    const pDummy = new THREE.Object3D();
    for (let i = 0; i < postCount; i++) {
      const ps = railS0 + (i / (postCount - 1)) * railLen;
      pDummy.position.set(rx, f1FloorY + 0.54, -ps);
      pDummy.updateMatrix();
      postInst.setMatrixAt(i, pDummy.matrix);
    }
    postInst.instanceMatrix.needsUpdate = true;
    bw.add(postInst);

    addLocalWallSegment(railS0, rx, railS1, rx, 0.18, 5.0, 6.6, `Old Mess 1F Rail ${label}`);
  }

  // Interior smooth yellow cylindrical columns (s = 56, 70; t = [-11.5, -2.5, 6.5, 15.5])
  const colRowsS = [56.0, 70.0];
  const colColsT = [-11.5, -2.5, 6.5, 15.5];
  const gfIntColGeo = new THREE.CylinderGeometry(0.42, 0.46, f1SlabBotY, 16);
  const gfIntBaseGeo = new THREE.CylinderGeometry(0.56, 0.64, 0.32, 12);
  const gfIntCapGeo = new THREE.CylinderGeometry(0.62, 0.44, 0.28, 12);
  const f1IntColGeo = new THREE.CylinderGeometry(0.36, 0.4, f1OuterColH, 14);

  for (const cs of colRowsS) {
    for (const ct of colColsT) {
      // Ground-floor column
      const col = new THREE.Mesh(gfIntColGeo, ochreMat);
      col.position.set(ct, f1SlabBotY * 0.5, -cs);
      col.castShadow = true;
      bw.add(col);
      const colBase = new THREE.Mesh(gfIntBaseGeo, m.sandstoneLight);
      colBase.position.set(ct, 0.16, -cs);
      bw.add(colBase);
      const colCap = new THREE.Mesh(gfIntCapGeo, m.sandstoneLight);
      colCap.position.set(ct, f1SlabBotY - 0.14, -cs);
      bw.add(colCap);
      addLocalBoxCollider(cs, f1SlabBotY * 0.5, ct, 0.94, f1SlabBotY, 0.94, 'Old Mess Breezeway Column GF');

      // 1st-floor column aligned cleanly above
      const uCol = new THREE.Mesh(f1IntColGeo, ochreMat);
      uCol.position.set(ct, f1FloorY + f1OuterColH * 0.5, -cs);
      bw.add(uCol);
      const uBase = new THREE.Mesh(f1OuterBaseGeo, m.sandstoneLight);
      uBase.position.set(ct, f1FloorY + 0.12, -cs);
      bw.add(uBase);
      const uCap = new THREE.Mesh(f1OuterCapGeo, m.sandstoneLight);
      uCap.position.set(ct, roofBotY - 0.12, -cs);
      bw.add(uCap);
      addLocalBoxCollider(
        cs,
        f1FloorY + f1OuterColH * 0.5,
        ct,
        0.84,
        f1OuterColH,
        0.84,
        'Old Mess Breezeway Column 1F'
      );
    }

    // Glowing string lights slung between interior columns on Ground Floor
    for (let i = 0; i < colColsT.length - 1; i++) {
      addStringLightStrand(
        bw,
        new THREE.Vector3(colColsT[i], 4.38, -cs),
        new THREE.Vector3(colColsT[i + 1], 4.38, -cs),
        0.32,
        8,
        m.darkMetal,
        m.stringLight
      );
      addStringLightStrand(
        bw,
        new THREE.Vector3(colColsT[i], 9.3, -cs),
        new THREE.Vector3(colColsT[i + 1], 9.3, -cs),
        0.26,
        7,
        m.darkMetal,
        m.stringLight
      );
    }
  }
  // Longitudinal warm string-light strands linking row s=56 to s=70 on outer bays
  for (const ct of [-11.5, 15.5]) {
    addStringLightStrand(
      bw,
      new THREE.Vector3(ct, 4.38, -56.0),
      new THREE.Vector3(ct, 4.38, -70.0),
      0.34,
      8,
      m.darkMetal,
      m.stringLight
    );
  }

  // Bright recessed round ceiling LED downlights on BOTH Ground Floor (y=4.93) & 1st Floor (y=9.88)
  const dlDiscGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.05, 10);
  const dlTrimGeo = new THREE.CylinderGeometry(0.31, 0.31, 0.04, 10);
  const dlCoords: [number, number, number][] = [];
  for (const sz of [40, 48, 56, 64, 72, 80]) {
    for (const tx of [-11.5, -4.5, 2.5, 9.5, 16.5]) {
      dlCoords.push([tx, f1SlabBotY - 0.01, -sz]);
      dlCoords.push([tx, roofBotY - 0.06, -sz]);
    }
    if (sz >= 62 || sz <= 39) {
      dlCoords.push([-17.2, f1SlabBotY - 0.01, -sz]);
      dlCoords.push([22.0, f1SlabBotY - 0.01, -sz]);
    }
    dlCoords.push([-17.2, roofBotY - 0.06, -sz]);
    dlCoords.push([22.0, roofBotY - 0.06, -sz]);
  }
  const dlTrimInst = new THREE.InstancedMesh(dlTrimGeo, m.darkMetal, dlCoords.length);
  const dlDiscInst = new THREE.InstancedMesh(dlDiscGeo, m.fluorescent, dlCoords.length);
  const dlDummy = new THREE.Object3D();
  for (let i = 0; i < dlCoords.length; i++) {
    const [dx, dy, dz] = dlCoords[i];
    dlDummy.position.set(dx, dy, dz);
    dlDummy.rotation.set(0, 0, 0);
    dlDummy.updateMatrix();
    dlTrimInst.setMatrixAt(i, dlDummy.matrix);
    dlDummy.position.set(dx, dy - 0.02, dz);
    dlDummy.updateMatrix();
    dlDiscInst.setMatrixAt(i, dlDummy.matrix);
  }
  dlTrimInst.instanceMatrix.needsUpdate = true;
  dlDiscInst.instanceMatrix.needsUpdate = true;
  bw.add(dlTrimInst, dlDiscInst);

  // Subtle warm point lights illuminating both Ground & 1st-floor dining halls
  for (const [lt, ly, ls, intensity] of [
    [-9.5, 4.3, 62.0, 18],
    [2.5, 4.3, 47.0, 18],
    [2.5, 4.3, 76.0, 20],
    [14.5, 4.3, 62.0, 18],
    [-8.5, 9.2, 64.0, 14],
    [2.5, 9.2, 76.0, 16],
    [13.5, 9.2, 64.0, 14],
  ] as [number, number, number, number][]) {
    const pt = new THREE.PointLight(0xffd28e, intensity, 34, 1.35);
    pt.position.set(lt, ly, -ls);
    bw.add(pt);
  }

  // =========================================================================
  // 2E. REAR SHOP BACKWALL (s = 85.0..86.2), NORTH EXTERIOR FACADE (s = 86.2),
  //     2 GROUND FLAGSHIPS (NESCAFÉ & CCD) & 5 UPPER FOOD COURT SHOPS
  // =========================================================================
  const rearFullBack = new THREE.Mesh(
    new THREE.BoxGeometry(bwW + 0.6, roofTopY, 1.2),
    ochreMat
  );
  rearFullBack.position.set(bwMidX, roofTopY * 0.5, rearZ - 0.6); // s = 85.0 .. 86.2
  rearFullBack.receiveShadow = true;
  bw.add(rearFullBack);

  // Side cheek walls closing the 3m-deep shop backroom cleanly on West & East (s = 83.2..86.2)
  for (const side of [-1, 1] as const) {
    const cx = side < 0 ? bwTMin + 0.25 : bwTMax - 0.25;
    const cheek = new THREE.Mesh(new THREE.BoxGeometry(0.5, roofTopY, 3.0), ochreMat);
    cheek.position.set(cx, roofTopY * 0.5, -84.7);
    bw.add(cheek);
    addLocalWallSegment(83.2, side < 0 ? bwTMin : bwTMax, 86.0, side < 0 ? bwTMin : bwTMax, 0.35, 0, 10.2, `Old Mess Shop End Wall ${side < 0 ? 'W' : 'E'}`);
  }

  // Clean North-facing exterior facade at s = 86.2 opening toward Ashoka Pillar Courtyard & LHC!
  const northFaceZ = -86.22;
  for (let i = 0; i <= 5; i++) {
    const px = bwTMin + 0.6 + (i / 5) * (bwW - 1.2);
    const pil = new THREE.Mesh(new THREE.BoxGeometry(0.85, roofTopY, 0.32), m.whitePlaster);
    pil.position.set(px, roofTopY * 0.5, northFaceZ);
    bw.add(pil);
    const pilCap = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.24, 0.44), m.sandstoneDark);
    pilCap.position.set(px, roofTopY - 0.12, northFaceZ - 0.04);
    bw.add(pilCap);
  }
  const northMidCornice = new THREE.Mesh(new THREE.BoxGeometry(bwW + 0.8, 0.28, 0.42), m.sandstoneDark);
  northMidCornice.position.set(bwMidX, f1FloorY - 0.05, northFaceZ - 0.05);
  bw.add(northMidCornice);
  const northTopCornice = new THREE.Mesh(new THREE.BoxGeometry(bwW + 0.9, 0.32, 0.48), m.sandstoneDark);
  northTopCornice.position.set(bwMidX, roofTopY - 0.16, northFaceZ - 0.08);
  bw.add(northTopCornice);
  const northPlinth = new THREE.Mesh(new THREE.BoxGeometry(bwW + 0.7, 0.58, 0.34), m.sandstoneDark);
  northPlinth.position.set(bwMidX, 0.29, northFaceZ);
  bw.add(northPlinth);

  // Articulated Rajasthani cusped-arch blind jali bays on North exterior facade
  for (const ax of [-14.5, -6.0, 2.5, 11.0, 19.5]) {
    const gfArch = buildCuspedArchFacade(5.4, 3.85, 3.4, 2.85, 0.2, m.whitePlaster);
    gfArch.position.set(ax, 0.58, northFaceZ - 0.06);
    gfArch.rotation.y = Math.PI;
    bw.add(gfArch);
    const gfJali = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 2.9), m.jali);
    gfJali.position.set(ax, 2.04, northFaceZ - 0.02);
    gfJali.rotation.y = Math.PI;
    bw.add(gfJali);

    if (ax <= -6.0 || ax >= 11.0) {
      const f1Arch = buildCuspedArchFacade(5.4, 3.4, 3.4, 2.45, 0.2, m.whitePlaster);
      f1Arch.position.set(ax, f1FloorY + 0.45, northFaceZ - 0.06);
      f1Arch.rotation.y = Math.PI;
      bw.add(f1Arch);
      const f1Jali = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 2.55), m.jali);
      f1Jali.position.set(ax, f1FloorY + 1.72, northFaceZ - 0.02);
      f1Jali.rotation.y = Math.PI;
      bw.add(f1Jali);
    }
  }

  // Prominent North-facing fascia sign overlooking Ashoka Pillar Courtyard & LHC
  const northSignFrame = new THREE.Mesh(new THREE.BoxGeometry(19.2, 2.24, 0.26), m.darkMetal);
  northSignFrame.position.set(bwMidX, 7.65, northFaceZ - 0.24);
  bw.add(northSignFrame);
  const northSign = new THREE.Mesh(
    new THREE.PlaneGeometry(18.6, 1.94),
    makeGlowSign(
      'OLD MESS • FOOD COURT',
      'GROUND: NESCAFÉ & CCD  •  1ST FLOOR: FOOD COURT  •  ASHOKA COURTYARD',
      '#4a1d0b',
      '#fff3d6',
      '#fb923c',
      1024,
      160,
      0.82
    )
  );
  northSign.position.set(bwMidX, 7.65, northFaceZ - 0.39);
  northSign.rotation.y = Math.PI;
  bw.add(northSign);

  // Horizontal crisp white fascia bands above Ground (y=3.82) & 1st-Floor (y=9.02) shops
  for (const bandY of [3.82, f1FloorY + 3.82]) {
    const band = new THREE.Mesh(new THREE.BoxGeometry(bwW, 0.32, 1.8), m.whitePlaster);
    band.position.set(bwMidX, bandY, rearZ + 0.85);
    bw.add(band);
  }

  interface MessShopSpec {
    x: number;
    title: string;
    subtitle: string;
    bg: string;
    fg: string;
    accent: string;
    awningColor: number;
  }

  const buildShopBay = (s: MessShopSpec, baseY: number, width: number): void => {
    const bay = new THREE.Group();
    bay.position.set(s.x, baseY, rearZ + 1.65);

    const backWall = new THREE.Mesh(
      new THREE.PlaneGeometry(width, 2.85),
      new THREE.MeshStandardMaterial({
        color: 0xfff1d6,
        emissive: new THREE.Color(0xffbe6e),
        emissiveIntensity: 0.48,
        roughness: 0.5,
      })
    );
    backWall.position.set(0, 1.42, -1.52);
    bay.add(backWall);

    for (const side of [-1, 1]) {
      const liner = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.9, 1.65), m.whitePlaster);
      liner.position.set(side * (width * 0.5 - 0.04), 1.45, -0.78);
      bay.add(liner);
    }
    const soffit = new THREE.Mesh(new THREE.BoxGeometry(width, 0.12, 1.7), alcoveDarkMat);
    soffit.position.set(0, 2.66, -0.78);
    bay.add(soffit);

    const menuBoard = new THREE.Mesh(
      new THREE.PlaneGeometry(width * 0.72, 0.62),
      makeGlowSign(s.title, s.subtitle, '#1b1412', s.fg, s.accent, 512, 112, 0.62)
    );
    menuBoard.position.set(0, 1.98, -1.46);
    bay.add(menuBoard);
    const shelf = new THREE.Mesh(new THREE.BoxGeometry(width - 0.5, 0.08, 0.45), m.wood);
    shelf.position.set(0, 1.25, -1.25);
    bay.add(shelf);

    const counterBase = new THREE.Mesh(new THREE.BoxGeometry(width, 0.94, 0.68), m.wood);
    counterBase.position.set(0, 0.47, -0.15);
    counterBase.receiveShadow = true;
    bay.add(counterBase);
    const counterTop = new THREE.Mesh(new THREE.BoxGeometry(width + 0.06, 0.08, 0.8), counterTopMat);
    counterTop.position.set(0, 0.98, -0.12);
    bay.add(counterTop);

    const signBoard = new THREE.Mesh(
      new THREE.BoxGeometry(width + 0.08, 0.82, 0.14),
      makeGlowSign(s.title, s.subtitle, s.bg, s.fg, s.accent, 512, 144, 0.85)
    );
    signBoard.position.set(0, 3.16, 0.08);
    bay.add(signBoard);

    const awning = new THREE.Mesh(
      new THREE.BoxGeometry(width, 0.09, 0.78),
      new THREE.MeshStandardMaterial({ color: s.awningColor, roughness: 0.72 })
    );
    awning.position.set(0, 2.6, 0.36);
    awning.rotation.x = 0.28;
    bay.add(awning);

    bw.add(bay);
  };

  // GROUND FLOOR (y = 0): 2 flagship shops — NESCAFÉ (-4.0) & CAFÉ COFFEE DAY (+9.0)
  const groundShopSpecs: MessShopSpec[] = [
    {
      x: -4.0,
      title: 'NESCAFÉ',
      subtitle: 'COLD COFFEE • MAGGI • FRAPPÉ',
      bg: '#7f1d1d',
      fg: '#fef3c7',
      accent: '#facc15',
      awningColor: 0xb91c1c,
    },
    {
      x: 9.0,
      title: 'CAFÉ COFFEE DAY',
      subtitle: 'ESPRESSO • CAPPUCCINO • SANDWICHES',
      bg: '#4c1d95',
      fg: '#f5f3ff',
      accent: '#c084fc',
      awningColor: 0x6d28d9,
    },
  ];
  for (const px of [-10.2, 2.5, 15.2]) {
    const pil = new THREE.Mesh(new THREE.BoxGeometry(1.4, 3.8, 1.85), ochreMat);
    pil.position.set(px, 1.9, rearZ + 0.85);
    pil.receiveShadow = true;
    bw.add(pil);
    const pilBase = new THREE.Mesh(new THREE.BoxGeometry(1.54, 0.28, 2.0), m.sandstoneLight);
    pilBase.position.set(px, 0.14, rearZ + 0.85);
    bw.add(pilBase);
  }
  // Decorative framed cream plaster panels flanking Nescafé & CCD on GF backwall
  for (const wx of [-15.1, 20.1]) {
    const panel = new THREE.Mesh(new THREE.BoxGeometry(7.2, 3.2, 0.18), m.whitePlaster);
    panel.position.set(wx, 1.85, rearZ + 0.09);
    bw.add(panel);
    const innerJali = new THREE.Mesh(new THREE.PlaneGeometry(4.8, 2.25), m.jali);
    innerJali.position.set(wx, 1.56, rearZ + 0.24);
    bw.add(innerJali);
    const innerArch = buildCuspedArchFacade(6.4, 2.75, 4.6, 2.15, 0.18, ochreMat);
    innerArch.position.set(wx, 0.45, rearZ + 0.36);
    bw.add(innerArch);
  }
  for (const s of groundShopSpecs) {
    buildShopBay(s, 0, 10.2);
  }

  // 1ST FLOOR (y = 5.2): 5 upper food court shops centered neatly around bwMidX = 2.5!
  const upperShopSpecs: MessShopSpec[] = [
    {
      x: -14.5,
      title: 'STATIONERY & XEROX',
      subtitle: 'PRINTS • BINDING • LAB MANUALS',
      bg: '#1e3a8a',
      fg: '#eff6ff',
      accent: '#60a5fa',
      awningColor: 0x2563eb,
    },
    {
      x: -6.0,
      title: 'CHAAT & MAGGI',
      subtitle: 'PANI PURI • SAMOSA • TADKA',
      bg: '#713f12',
      fg: '#fef9c3',
      accent: '#fbbf24',
      awningColor: 0xeab308,
    },
    {
      x: 2.5,
      title: 'TEA POST',
      subtitle: 'KULHAD CHAI • BUN MASKA',
      bg: '#4a1d0b',
      fg: '#fff3d6',
      accent: '#fb923c',
      awningColor: 0xd96b27,
    },
    {
      x: 11.0,
      title: 'AMUL PARLOUR',
      subtitle: 'SUNDAES • SHAKES • DAIRY',
      bg: '#991b1b',
      fg: '#ffffff',
      accent: '#fde68a',
      awningColor: 0xe11d48,
    },
    {
      x: 19.5,
      title: 'JUICE & SHAKES',
      subtitle: 'FRESH JUICE • MOCKTAILS',
      bg: '#065f46',
      fg: '#ecfdf5',
      accent: '#34d399',
      awningColor: 0x059669,
    },
  ];
  for (const px of [-18.75, -10.25, -1.75, 6.75, 15.25, 23.75]) {
    const pil = new THREE.Mesh(new THREE.BoxGeometry(1.1, 3.8, 1.8), ochreMat);
    pil.position.set(px, f1FloorY + 1.9, rearZ + 0.85);
    bw.add(pil);
  }
  for (const s of upperShopSpecs) {
    buildShopBay(s, f1FloorY, 7.3);
  }

  // Solid colliders sealing the rear counter wall (s = 83.2) & North exterior face (s = 86.0)
  addLocalWallSegment(83.2, bwTMin, 83.2, bwTMax, 0.45, 0, 10.2, 'Old Mess Rear Shop Counter Wall');
  addLocalWallSegment(86.0, bwTMin, 86.0, bwTMax, 0.35, 0, 10.2, 'Old Mess North Facade Wall');

  // =========================================================================
  // 2F. DINING TABLES & INSTANCED RED MOLDED CHAIRS (GF s=46,63,74; 1F s=66,74)
  // =========================================================================
  const redChairMat = new THREE.MeshStandardMaterial({
    color: 0xc92534,
    roughness: 0.42,
    metalness: 0.05,
  });
  const chairBackGeo = new THREE.BoxGeometry(0.42, 0.42, 0.07);
  const chairSeatGeo = new THREE.BoxGeometry(0.44, 0.06, 0.42);
  const chairLegGeo = new THREE.BoxGeometry(0.045, 0.44, 0.045);

  const tablePlacements: [number, number, number][] = [
    // Ground-floor South row (s = 46, strictly clear of Left/Right stairs!)
    [46.0, -7.0, 0],
    [46.0, 0.5, 0],
    [46.0, 8.0, 0],
    [46.0, 14.5, 0],
    // Ground-floor mid row (s = 63, clear of columns at s=56 & s=70)
    [63.0, -11.0, 0],
    [63.0, -3.0, 0],
    [63.0, 5.0, 0],
    [63.0, 13.0, 0],
    // Ground-floor North row (s = 74, generous queue space in front of Nescafé & CCD)
    [74.0, -11.0, 0],
    [74.0, -3.0, 0],
    [74.0, 5.0, 0],
    [74.0, 13.0, 0],
    // 1st-floor food court rows (y = 5.2, s = 66 & 74)
    [66.0, -10.5, f1FloorY],
    [66.0, -2.5, f1FloorY],
    [66.0, 5.5, f1FloorY],
    [66.0, 13.5, f1FloorY],
    [74.0, -10.5, f1FloorY],
    [74.0, -2.5, f1FloorY],
    [74.0, 5.5, f1FloorY],
    [74.0, 13.5, f1FloorY],
  ];
  const chairsPerTable = 6;
  const totalChairs = tablePlacements.length * chairsPerTable;
  const backInst = new THREE.InstancedMesh(chairBackGeo, redChairMat, totalChairs);
  const seatInst = new THREE.InstancedMesh(chairSeatGeo, redChairMat, totalChairs);
  const legInst = new THREE.InstancedMesh(chairLegGeo, m.darkMetal, totalChairs * 4);
  const dummy = new THREE.Object3D();
  let cIdx = 0;
  let lIdx = 0;

  for (const [ts, tx, ty] of tablePlacements) {
    const tz = -ts;
    const tableTop = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.08, 1.08), m.whitePlaster);
    tableTop.position.set(tx, ty + 0.78, tz);
    tableTop.receiveShadow = true;
    bw.add(tableTop);
    for (const legX of [-1.42, 1.42]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.76, 0.8), m.darkMetal);
      leg.position.set(tx + legX, ty + 0.38, tz);
      bw.add(leg);
    }

    for (const dx of [-1.15, 0, 1.15]) {
      addLocalBoxCollider(
        ts,
        ty + 0.44,
        tx + dx,
        0.95,
        0.88,
        0.95,
        ty > 1 ? 'Old Mess Upper Dining Table' : 'Old Mess Dining Table'
      );
    }

    for (const side of [-1, 1]) {
      for (let k = -1; k <= 1; k++) {
        const cx = tx + k * 1.02;
        const cz = tz + side * 0.8;
        dummy.position.set(cx, ty + 0.46, cz);
        dummy.rotation.set(0, side > 0 ? Math.PI : 0, 0);
        dummy.updateMatrix();
        seatInst.setMatrixAt(cIdx, dummy.matrix);

        dummy.position.set(cx, ty + 0.69, cz + side * 0.19);
        dummy.updateMatrix();
        backInst.setMatrixAt(cIdx, dummy.matrix);

        for (const lx of [-0.17, 0.17]) {
          for (const lz of [-0.16, 0.16]) {
            dummy.position.set(cx + lx, ty + 0.22, cz + lz);
            dummy.rotation.set(0, 0, 0);
            dummy.updateMatrix();
            legInst.setMatrixAt(lIdx++, dummy.matrix);
          }
        }
        cIdx++;
      }
    }
  }
  backInst.instanceMatrix.needsUpdate = true;
  seatInst.instanceMatrix.needsUpdate = true;
  legInst.instanceMatrix.needsUpdate = true;
  bw.add(legInst, seatInst, backInst);

  // Interactable right in front of Ground-Floor NESCAFÉ / CCD
  const [teaX, teaZ] = stairToWorld(80.5, 2.5);
  interactables.push({
    id: 'food-chai-boost',
    label: '[E] Grab Nescafé / CCD Coffee',
    position: { x: teaX, y: 0, z: teaZ },
    radius: 6.5,
    onInteract: (ctx) => {
      ctx.grantSpeedBoost(15, 'Cold Coffee Boost');
      ctx.playChime(true);
      ctx.showToast(
        'OLD MESS • NESCAFÉ × CAFÉ COFFEE DAY',
        'Cold Coffee Secured!',
        '+15s Coffee Boost activated. Head up the left or right stairs for the 1st-floor food court!'
      );
    },
  });

  // =========================================================================
  // 3. ASHOKA PILLAR & MANDALA COURTYARD (s ∈ [86.5, 108.0], t ∈ [-19.5, 24.5])
  //    Opens cleanly North straight toward LHC!
  // =========================================================================
  const plazaS0 = 86.2;
  const plazaS1 = 108.0;
  const plazaDepth = plazaS1 - plazaS0; // 21.8m
  const plazaMidZ = -(plazaS0 + plazaS1) * 0.5; // -97.1m
  const pillarS = 96.5;
  const pillarT = 2.5;
  const pillarZ = -pillarS;

  // Open patterned stone courtyard floor flush at y = 0.02
  const plazaFloor = new THREE.Mesh(
    new THREE.BoxGeometry(bwW + 0.4, 0.06, plazaDepth + 0.2),
    m.paver
  );
  plazaFloor.position.set(bwMidX, -0.01, plazaMidZ);
  plazaFloor.receiveShadow = true;
  bw.add(plazaFloor);

  // Inlaid cream-sandstone & terracotta geometric paving bands radiating from Ashoka Pillar
  const nsWalk = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.03, plazaDepth), m.sandstoneLight);
  nsWalk.position.set(pillarT, 0.015, plazaMidZ); // top y = 0.030 (zero z-fight with ewWalk!)
  nsWalk.receiveShadow = true;
  bw.add(nsWalk);
  const ewWalk = new THREE.Mesh(new THREE.BoxGeometry(bwW - 6.0, 0.03, 4.4), m.sandstoneLight);
  ewWalk.position.set(pillarT, 0.013, pillarZ); // top y = 0.028
  ewWalk.receiveShadow = true;
  bw.add(ewWalk);
  const plazaRingOuter = new THREE.Mesh(
    new THREE.RingGeometry(3.4, 4.4, 36),
    m.sandstoneDark
  );
  plazaRingOuter.rotation.x = -Math.PI / 2;
  plazaRingOuter.position.set(pillarT, 0.032, pillarZ);
  bw.add(plazaRingOuter);
  const plazaRingInner = new THREE.Mesh(
    new THREE.RingGeometry(2.72, 3.38, 36),
    m.sandstoneLight
  );
  plazaRingInner.rotation.x = -Math.PI / 2;
  plazaRingInner.position.set(pillarT, 0.031, pillarZ);
  bw.add(plazaRingInner);

  // --- Iconic Ashoka Lion Capital Pillar centered at (s = 96.5, t = 2.5) ---
  const pillarGroup = new THREE.Group();
  pillarGroup.name = 'ashoka_lion_pillar';
  pillarGroup.position.set(pillarT, 0, pillarZ);

  // 2-tier circular dark red-granite stepped plinth
  const plinthTier1 = new THREE.Mesh(
    new THREE.CylinderGeometry(2.75, 2.82, 0.28, 32),
    redGraniteMat
  );
  plinthTier1.position.y = 0.14;
  plinthTier1.receiveShadow = true;
  pillarGroup.add(plinthTier1);
  const plinthEdge1 = new THREE.Mesh(
    new THREE.TorusGeometry(2.75, 0.03, 6, 36),
    m.sandstoneLight
  );
  plinthEdge1.rotation.x = Math.PI / 2;
  plinthEdge1.position.y = 0.27;
  pillarGroup.add(plinthEdge1);

  const plinthTier2 = new THREE.Mesh(
    new THREE.CylinderGeometry(2.2, 2.26, 0.3, 32),
    redGraniteMat
  );
  plinthTier2.position.y = 0.43; // top strictly at y = 0.58
  plinthTier2.receiveShadow = true;
  pillarGroup.add(plinthTier2);
  const plinthEdge2 = new THREE.Mesh(
    new THREE.TorusGeometry(2.2, 0.028, 6, 36),
    m.sandstoneLight
  );
  plinthEdge2.rotation.x = Math.PI / 2;
  plinthEdge2.position.y = 0.57;
  pillarGroup.add(plinthEdge2);

  // Brass collar lotus footing
  const shaftCollar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.76, 1.05, 0.24, 24),
    redGraniteMat
  );
  shaftCollar.position.y = 0.7;
  pillarGroup.add(shaftCollar);

  // 8 slim brass stanchion posts (h = 0.95m) ringing the plinth + sagging brass barrier ropes
  const stanchionR = 2.58;
  const stanchionPts: THREE.Vector3[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const sx = Math.cos(a) * stanchionR;
    const sz = Math.sin(a) * stanchionR;
    const sBase = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.08, 12), brassMat);
    sBase.position.set(sx, 0.32, sz);
    pillarGroup.add(sBase);
    const sPost = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.038, 0.95, 10), brassMat);
    sPost.position.set(sx, 0.28 + 0.475, sz);
    pillarGroup.add(sPost);
    const sOrb = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), brassMat);
    sOrb.position.set(sx, 1.25, sz);
    pillarGroup.add(sOrb);
    stanchionPts.push(new THREE.Vector3(sx, 1.15, sz));
  }
  for (let i = 0; i < 8; i++) {
    const pA = stanchionPts[i];
    const pB = stanchionPts[(i + 1) % 8];
    const mid = new THREE.Vector3().lerpVectors(pA, pB, 0.5);
    mid.y -= 0.18;
    const ropeCurve = new THREE.CatmullRomCurve3([pA, mid, pB]);
    const rope = new THREE.Mesh(new THREE.TubeGeometry(ropeCurve, 10, 0.018, 5, false), brassMat);
    pillarGroup.add(rope);
  }

  // Heritage brass plaque angled toward South entrance (facing Old Mess)
  const plaquePost = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.78, 0.12), redGraniteMat);
  plaquePost.position.set(0, 0.39, 3.02);
  pillarGroup.add(plaquePost);
  const plaqueFace = new THREE.Mesh(
    new THREE.BoxGeometry(0.95, 0.48, 0.06),
    makeGlowSign('ASHOKA STAMBHA', 'MANIPAL UNIVERSITY JAIPUR', '#3d1614', '#f7dfb0', '#d4a43b', 512, 256, 0.14)
  );
  plaqueFace.position.set(0, 0.84, 3.08);
  plaqueFace.rotation.x = -0.52;
  pillarGroup.add(plaqueFace);

  // Tall smoothly tapered polished pink-cream sandstone shaft (rb=0.62, rt=0.44, h=11.2m)
  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.44, 0.62, 11.2, 28),
    pinkSandstoneMat
  );
  shaft.position.y = 0.58 + 5.6; // base 0.58, top 11.78
  shaft.castShadow = true;
  shaft.receiveShadow = true;
  pillarGroup.add(shaft);

  // Astragal necking torus bead
  const astragal = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.055, 8, 24), lionStoneMat);
  astragal.rotation.x = Math.PI / 2;
  astragal.position.y = 11.78;
  pillarGroup.add(astragal);

  // Sculpted inverted lotus bell capital (y = 11.78 .. 12.44), wound bottom-to-top for outward normals
  const bellProfile = [
    new THREE.Vector2(0.72, 0.0),
    new THREE.Vector2(0.79, 0.02),
    new THREE.Vector2(0.75, 0.14),
    new THREE.Vector2(0.62, 0.36),
    new THREE.Vector2(0.5, 0.54),
    new THREE.Vector2(0.44, 0.64),
  ];
  const bellGeo = new THREE.LatheGeometry(bellProfile, 24);
  const bellMesh = new THREE.Mesh(bellGeo, lionStoneMat);
  bellMesh.position.y = 11.78;
  pillarGroup.add(bellMesh);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const petal = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), lionStoneMat);
    petal.scale.set(0.75, 2.3, 0.55);
    petal.position.set(Math.cos(a) * 0.63, 12.06, Math.sin(a) * 0.63);
    petal.rotation.y = -a + Math.PI * 0.5;
    petal.rotation.x = -0.35;
    pillarGroup.add(petal);
  }

  // Circular abacus drum with 4 gold Ashoka Chakra wheel medallions (y = 12.42 .. 12.72)
  const abacus = new THREE.Mesh(
    new THREE.CylinderGeometry(0.76, 0.78, 0.3, 28),
    lionStoneMat
  );
  abacus.position.y = 12.57;
  pillarGroup.add(abacus);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const chakra = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.018, 6, 16), brassMat);
    chakra.position.set(Math.sin(a) * 0.78, 12.57, Math.cos(a) * 0.78);
    chakra.rotation.y = a;
    pillarGroup.add(chakra);
  }

  // 4 stylized cream-gold standing lions facing N/S/E/W (y = 12.72 .. 13.70)
  for (let i = 0; i < 4; i++) {
    const lion = new THREE.Group();
    lion.rotation.y = (i / 4) * Math.PI * 2;
    lion.position.set(0, 12.72, 0);

    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.52, 10), lionStoneMat);
    torso.position.set(0, 0.36, 0.25);
    torso.rotation.x = 0.22;
    lion.add(torso);

    const haunch = new THREE.Mesh(new THREE.SphereGeometry(0.21, 10, 8), lionStoneMat);
    haunch.position.set(0, 0.2, 0.14);
    lion.add(haunch);

    const mane = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), lionStoneMat);
    mane.scale.set(1.06, 1.18, 0.96);
    mane.position.set(0, 0.62, 0.3);
    lion.add(mane);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), lionStoneMat);
    head.position.set(0, 0.71, 0.41);
    lion.add(head);

    const muzzle = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.11, 0.12), lionStoneMat);
    muzzle.position.set(0, 0.67, 0.53);
    lion.add(muzzle);

    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.068, 0.44, 8), lionStoneMat);
      leg.position.set(side * 0.11, 0.22, 0.42);
      lion.add(leg);
      const paw = new THREE.Mesh(new THREE.SphereGeometry(0.068, 8, 6), lionStoneMat);
      paw.scale.set(1.0, 0.65, 1.35);
      paw.position.set(side * 0.11, 0.03, 0.45);
      lion.add(paw);
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.042, 6, 6), lionStoneMat);
      ear.position.set(side * 0.13, 0.84, 0.36);
      lion.add(ear);
    }

    pillarGroup.add(lion);
  }
  // Subtle crowning Dharma Chakra finial silhouette above the 4 lions
  const apexWheel = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.025, 8, 20), brassMat);
  apexWheel.position.y = 13.78;
  pillarGroup.add(apexWheel);

  bw.add(pillarGroup);
  addLocalBoxCollider(pillarS, 2.2, pillarT, 5.1, 4.4, 5.1, 'Ashoka Pillar Plinth');

  // Helper: white lotus square capital crowning Courtyard pilasters
  const addLotusSquareCapital = (px: number, topY: number, pz: number) => {
    const capGroup = new THREE.Group();
    capGroup.position.set(px, topY, pz);
    const neck = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.12, 0.76), m.sandstoneDark);
    neck.position.y = 0.06;
    capGroup.add(neck);
    const petalTier = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.48, 0.28, 4), m.whitePlaster);
    petalTier.rotation.y = Math.PI * 0.25;
    petalTier.position.y = 0.26;
    capGroup.add(petalTier);
    const abacusPlate = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.14, 1.12), m.whitePlaster);
    abacusPlate.position.y = 0.46;
    capGroup.add(abacusPlate);
    const capTrim = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.07, 1.2), m.sandstoneDark);
    capTrim.position.y = 0.56;
    capGroup.add(capTrim);
    bw.add(capGroup);
  };

  // --- Courtyard Mandala Mural Wall along West flank (t = -16.5, s ∈ [86.5, 99.0]) ---
  const mWallS0 = 86.5;
  const mWallS1 = 99.0;
  const mWallLen = mWallS1 - mWallS0; // 12.5m
  const mWallMidZ = -(mWallS0 + mWallS1) * 0.5;
  const mWallX = -16.5;

  const muralPlinth = new THREE.Mesh(
    new THREE.BoxGeometry(0.84, 0.36, mWallLen + 0.6),
    m.sandstoneDark
  );
  muralPlinth.position.set(mWallX, 0.18, mWallMidZ);
  bw.add(muralPlinth);

  const muralBody = new THREE.Mesh(
    new THREE.BoxGeometry(0.55, 4.6, mWallLen),
    m.whitePlaster
  );
  muralBody.position.set(mWallX, 2.66, mWallMidZ);
  muralBody.receiveShadow = true;
  bw.add(muralBody);

  // Crisp golden-maroon-teal mandala mural facing East (+t) toward Ashoka Pillar
  const muralPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(12.0, 4.4),
    mandalaWallMat
  );
  muralPanel.position.set(mWallX + 0.3, 2.66, mWallMidZ);
  muralPanel.rotation.y = Math.PI / 2;
  bw.add(muralPanel);

  // Terracotta cornice cap & decorative rear band on back of mural wall
  const muralCornice = new THREE.Mesh(
    new THREE.BoxGeometry(0.92, 0.24, mWallLen + 0.6),
    m.sandstoneDark
  );
  muralCornice.position.set(mWallX, 5.06, mWallMidZ);
  bw.add(muralCornice);
  const muralBackBand = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.26, mWallLen),
    ochreMat
  );
  muralBackBand.position.set(mWallX - 0.14, 2.6, mWallMidZ);
  bw.add(muralBackBand);

  // Ochre pilasters with white lotus square capitals framing the Mandala Wall
  for (let i = 0; i < 4; i++) {
    const ps = mWallS0 + (i / 3) * mWallLen;
    const pil = new THREE.Mesh(new THREE.BoxGeometry(0.76, 4.86, 0.68), ochreMat);
    pil.position.set(mWallX, 2.43, -ps);
    bw.add(pil);
    addLotusSquareCapital(mWallX, 4.86, -ps);
  }
  addLocalWallSegment(mWallS0, mWallX, mWallS1, mWallX, 0.38, 0, 5.2, 'Ashoka Courtyard Mandala Wall');

  // --- 4 Scalloped Mustard-and-White Jaali Arch Screens along East flank (t = +20.0) ---
  const jaliX = 20.0;
  const jaliCentersS = [89.0, 93.4, 97.8, 102.2];
  const jaliTotalLen = 17.6; // covers s ∈ [86.8, 104.4]
  const jaliMidZ = -95.6;

  const jaliCurb = new THREE.Mesh(
    new THREE.BoxGeometry(0.84, 0.32, jaliTotalLen + 0.5),
    m.sandstoneLight
  );
  jaliCurb.position.set(jaliX, 0.16, jaliMidZ);
  jaliCurb.receiveShadow = true;
  bw.add(jaliCurb);

  for (const js of jaliCentersS) {
    // Mustard scalloped outer arch surround
    const outerArch = buildCuspedArchFacade(4.15, 4.0, 2.7, 3.0, 0.36, ochreMat);
    outerArch.position.set(jaliX, 0.32, -js);
    outerArch.rotation.y = -Math.PI / 2;
    bw.add(outerArch);

    // Crisp white inner cusped arch moulding rim
    const innerArch = buildCuspedArchFacade(3.15, 3.45, 2.52, 2.86, 0.44, m.whitePlaster);
    innerArch.position.set(jaliX, 0.32, -js);
    innerArch.rotation.y = -Math.PI / 2;
    bw.add(innerArch);

    // Pierced geometric white Rajasthani Jaali screen letting light filter through!
    const lattice = new THREE.Mesh(new THREE.PlaneGeometry(2.65, 2.96), jaliScreenMat);
    lattice.position.set(jaliX, 1.82, -js);
    lattice.rotation.y = -Math.PI / 2;
    bw.add(lattice);

    // Cream coping cornice capping each arch screen
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.18, 4.35), m.whitePlaster);
    cap.position.set(jaliX, 4.41, -js);
    bw.add(cap);
  }
  // 5 ochre pilasters w/ white lotus square capitals between & flanking the 4 arch screens
  for (const ps of [86.8, 91.2, 95.6, 100.0, 104.4]) {
    const pil = new THREE.Mesh(new THREE.BoxGeometry(0.66, 4.24, 0.56), ochreMat);
    pil.position.set(jaliX, 2.12, -ps);
    bw.add(pil);
    addLotusSquareCapital(jaliX, 4.24, -ps);
  }
  addLocalWallSegment(86.8, jaliX, 104.4, jaliX, 0.34, 0, 4.6, 'Courtyard Jaali Arch Screen');

  // --- 4 Wooden Campus Benches w/ cream concrete legs facing inward toward Ashoka Pillar ---
  const benchPlacements: [number, number][] = [
    [90.0, -6.5],
    [90.0, 11.5],
    [103.0, -6.5],
    [103.0, 11.5],
  ];
  for (const [bs, bt] of benchPlacements) {
    const bz = -bs;
    const bench = new THREE.Group();
    bench.position.set(bt, 0, bz);
    bench.rotation.y = Math.atan2(pillarT - bt, pillarZ - bz);

    for (const lx of [-0.78, 0, 0.78]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.44, 0.56), m.sandstoneLight);
      leg.position.set(lx, 0.22, 0);
      bench.add(leg);
    }
    for (let p = 0; p < 4; p++) {
      const seatSlat = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.055, 0.11), m.wood);
      seatSlat.position.set(0, 0.47, -0.21 + p * 0.14);
      bench.add(seatSlat);
    }
    for (const bx of [-0.76, 0.76]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.48, 0.08), m.sandstoneLight);
      arm.position.set(bx, 0.68, -0.26);
      arm.rotation.x = -0.18;
      bench.add(arm);
    }
    for (let p = 0; p < 2; p++) {
      const backSlat = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.14, 0.05), m.wood);
      backSlat.position.set(0, 0.68 + p * 0.19, -0.27 - p * 0.035);
      backSlat.rotation.x = -0.18;
      bench.add(backSlat);
    }
    bw.add(bench);
    addLocalBoxCollider(bs, 0.48, bt, 1.5, 0.96, 1.5, 'Courtyard Campus Bench');
  }

  // --- Low Bougainvillea Flowerbed Planters framing the Ashoka Pillar plaza ---
  const planterSpecs: { s: number; t: number; w: number; d: number }[] = [
    { s: 89.2, t: -12.6, w: 3.4, d: 1.3 },
    { s: 103.8, t: -12.6, w: 3.4, d: 1.3 },
    { s: 89.2, t: 15.8, w: 3.4, d: 1.3 },
    { s: 103.8, t: 15.8, w: 3.4, d: 1.3 },
    { s: 87.8, t: -2.2, w: 2.8, d: 1.2 },
    { s: 87.8, t: 7.2, w: 2.8, d: 1.2 },
  ];
  const shrubGeo = new THREE.IcosahedronGeometry(0.32, 0);
  const bloomGeo = new THREE.IcosahedronGeometry(0.18, 0);
  const shrubCount = planterSpecs.length * 10;
  const bloomCount = planterSpecs.length * 14;
  const shrubInst = new THREE.InstancedMesh(shrubGeo, m.foliage, shrubCount);
  const bloomInst = new THREE.InstancedMesh(bloomGeo, m.bougainvillea, bloomCount);
  let sIdx = 0;
  let bIdx = 0;

  for (let pi = 0; pi < planterSpecs.length; pi++) {
    const p = planterSpecs[pi];
    const pz = -p.s;
    const box = new THREE.Mesh(new THREE.BoxGeometry(p.w, 0.42, p.d), m.sandstoneLight);
    box.position.set(p.t, 0.21, pz);
    box.receiveShadow = true;
    bw.add(box);
    const coping = new THREE.Mesh(
      new THREE.BoxGeometry(p.w + 0.14, 0.08, p.d + 0.14),
      m.sandstoneDark
    );
    coping.position.set(p.t, 0.44, pz);
    bw.add(coping);
    const soil = new THREE.Mesh(
      new THREE.BoxGeometry(p.w - 0.24, 0.08, p.d - 0.24),
      soilMat
    );
    soil.position.set(p.t, 0.42, pz);
    bw.add(soil);
    addLocalBoxCollider(p.s, 0.42, p.t, p.w * 0.72, 0.84, p.d * 0.9, 'Courtyard Bougainvillea Planter');

    for (let i = 0; i < 10; i++) {
      const f = i / 9;
      const ox = (f - 0.5) * (p.w - 0.7);
      const oz = Math.sin(pi * 3.1 + i * 2.3) * (p.d * 0.24);
      const sc = 0.8 + ((i * 37 + pi * 13) % 5) * 0.11;
      dummy.position.set(p.t + ox, 0.62 + (i % 2) * 0.08, pz + oz);
      dummy.rotation.set(i * 0.7, pi * 1.1 + i, 0.2);
      dummy.scale.set(sc, sc * 0.82, sc);
      dummy.updateMatrix();
      shrubInst.setMatrixAt(sIdx++, dummy.matrix);
    }
    for (let i = 0; i < 14; i++) {
      const f = i / 13;
      const ox = (f - 0.5) * (p.w - 0.55);
      const oz = Math.cos(pi * 2.4 + i * 1.9) * (p.d * 0.3);
      const sc = 0.72 + ((i * 19 + pi * 7) % 4) * 0.16;
      dummy.position.set(p.t + ox, 0.82 + (i % 3) * 0.09, pz + oz);
      dummy.rotation.set(i * 0.5, i * 1.3, 0.3);
      dummy.scale.set(sc, sc * 0.78, sc);
      dummy.updateMatrix();
      bloomInst.setMatrixAt(bIdx++, dummy.matrix);
    }
  }
  dummy.scale.set(1, 1, 1);
  shrubInst.instanceMatrix.needsUpdate = true;
  bloomInst.instanceMatrix.needsUpdate = true;
  bw.add(shrubInst, bloomInst);

  // 4 Heritage courtyard lamp posts framing the outer corners of Ashoka Plaza
  for (const [ls, lt] of [
    [88.0, -9.5],
    [105.5, -9.5],
    [88.0, 15.0],
    [105.5, 15.0],
  ] as [number, number][]) {
    const lz = -ls;
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 0.42, 10), m.darkMetal);
    base.position.set(lt, 0.21, lz);
    bw.add(base);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 3.6, 8), m.darkMetal);
    pole.position.set(lt, 2.2, lz);
    bw.add(pole);
    const globe = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), m.lampBulb);
    globe.position.set(lt, 4.18, lz);
    bw.add(globe);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.18, 10), m.darkMetal);
    cap.position.set(lt, 4.4, lz);
    bw.add(cap);
    addLocalBoxCollider(ls, 1.5, lt, 0.44, 3.0, 0.44, 'Courtyard Heritage Lamp');
  }
}

// =============================================================================
// 2. ONEIROS FESTIVAL STAGE (Grand Stairs Plaza (58, 92))
//    Soft GLSL shader-faded spotlight cones (zero hard end-caps!)
// =============================================================================
function createSoftBeamMaterial(colorHex: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: 0.02 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalView = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        // vUv.y = 1 near apex (fixture), 0 at far open base -> smooth fade out!
        float lengthFade = pow(smoothstep(0.0, 0.85, vUv.y), 1.6);
        float apexSoft = smoothstep(1.0, 0.92, vUv.y);
        float rim = pow(abs(dot(vNormalView, vViewDir)), 1.75);
        float alpha = uOpacity * lengthFade * apexSoft * rim;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

function buildOneirosStage(
  root: THREE.Group,
  interactables: InteractableItem[]
): ConcertRig {
  const m = getMaterials();
  const oneirosStageGroup = new THREE.Group();
  oneirosStageGroup.name = 'oneiros_festival_stage';
  oneirosStageGroup.position.set(58, 0, 92);
  oneirosStageGroup.rotation.y = Math.atan2(47.5 - 58, 56 - 92);
  // Hidden by default — only summoned when user presses the Oneiros / Concert HUD button!
  oneirosStageGroup.visible = false;
  root.add(oneirosStageGroup);
  const group = oneirosStageGroup;

  const deckY = 0.6;
  const deckW = 20;
  const deckD = 10;

  const deck = new THREE.Mesh(new THREE.BoxGeometry(deckW, deckY + 0.1, deckD), m.wood);
  deck.position.set(0, (deckY - 0.1) / 2, 0);
  deck.receiveShadow = true;
  deck.castShadow = true;
  group.add(deck);

  const stageLip = new THREE.Mesh(new THREE.BoxGeometry(deckW + 0.2, 0.18, 0.26), m.darkMetal);
  stageLip.position.set(0, deckY - 0.08, deckD / 2);
  group.add(stageLip);

  const lipLed = new THREE.Mesh(new THREE.BoxGeometry(deckW - 1.2, 0.07, 0.08), m.stringLight);
  lipLed.position.set(0, deckY - 0.22, deckD / 2 + 0.12);
  group.add(lipLed);

  const trussH = 9.2;
  const beamY = deckY + trussH - 0.35;
  const towerGeo = new THREE.BoxGeometry(0.1, trussH, 0.1);
  for (const [tx, tz] of [
    [-9.4, 4.4],
    [9.4, 4.4],
    [-9.4, -4.4],
    [9.4, -4.4],
  ] as [number, number][]) {
    const t = new THREE.Group();
    t.position.set(tx, deckY, tz);
    for (const dx of [-0.24, 0.24]) {
      for (const dz of [-0.24, 0.24]) {
        const rail = new THREE.Mesh(towerGeo, m.darkMetal);
        rail.position.set(dx, trussH / 2, dz);
        t.add(rail);
      }
    }
    for (let h = 1.2; h < trussH; h += 1.4) {
      const b1 = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.06, 0.06), m.darkMetal);
      b1.position.set(0, h, 0.24);
      t.add(b1);
      const b2 = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.55), m.darkMetal);
      b2.position.set(0.24, h, 0);
      t.add(b2);
    }
    group.add(t);
  }

  for (const bz of [-4.4, 0, 4.4]) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(19.4, 0.55, 0.45), m.darkMetal);
    beam.position.set(0, beamY, bz);
    group.add(beam);
  }
  for (const bx of [-9.4, -4.7, 0, 4.7, 9.4]) {
    const cross = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.48, 9.3), m.darkMetal);
    cross.position.set(bx, beamY, 0);
    group.add(cross);
  }

  const canopy = new THREE.Mesh(new THREE.BoxGeometry(21.0, 0.26, 11.2), m.darkMetal);
  canopy.position.set(0, beamY + 0.55, 0.35);
  canopy.rotation.x = -0.04;
  canopy.castShadow = true;
  group.add(canopy);

  const backWall = new THREE.Mesh(new THREE.BoxGeometry(19.4, 8.2, 0.45), m.darkMetal);
  backWall.position.set(0, deckY + 4.1, -4.65);
  group.add(backWall);

  const screenHandle = createConcertScreenTexture();
  const screenFrame = new THREE.Mesh(new THREE.BoxGeometry(14.8, 6.9, 0.26), m.darkMetal);
  screenFrame.position.set(0, deckY + 4.3, -3.9);
  group.add(screenFrame);
  const screenMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(14.2, 6.3),
    new THREE.MeshBasicMaterial({ map: screenHandle.texture })
  );
  screenMesh.position.set(0, deckY + 4.3, -3.74);
  group.add(screenMesh);

  const grillMat = new THREE.MeshStandardMaterial({ color: 0x16181d, roughness: 0.85, metalness: 0.35 });
  for (const side of [-1, 1]) {
    const sx = side * 8.1;
    for (let k = 0; k < 2; k++) {
      const sub = new THREE.Mesh(new THREE.BoxGeometry(1.75, 1.15, 1.25), m.darkMetal);
      sub.position.set(sx, deckY + 0.58 + k * 1.18, 2.2);
      group.add(sub);
      const grill = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.82, 0.08), grillMat);
      grill.position.set(sx, deckY + 0.58 + k * 1.18, 2.84);
      group.add(grill);
    }
    for (let a = 0; a < 4; a++) {
      const cab = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.5, 0.78), m.darkMetal);
      cab.position.set(sx, beamY - 1.2 - a * 0.56, 3.6 - a * 0.06);
      cab.rotation.x = -0.06 - a * 0.05;
      group.add(cab);
    }
  }

  const dj = new THREE.Group();
  dj.position.set(0, deckY, 3.1);
  const desk = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.05, 1.08), m.darkMetal);
  desk.position.set(0, 0.525, 0);
  dj.add(desk);
  const deskTop = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.08, 1.2), m.wood);
  deskTop.position.set(0, 1.07, 0);
  dj.add(deskTop);
  const djPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(2.9, 0.65),
    makeGlowSign('DJ BOOTH', 'PRESS [E] FOR ONEIROS', '#140e1f', '#ffffff', '#22d3ee', 512, 128, 0.85)
  );
  djPanel.position.set(0, 0.55, 0.56);
  dj.add(djPanel);
  for (const dx of [-0.9, 0.9]) {
    const jog = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.02, 8, 16), m.stringLight);
    jog.rotation.x = Math.PI / 2;
    jog.position.set(dx, 1.13, 0);
    dj.add(jog);
  }
  group.add(dj);

  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 7.6, 8), m.darkMetal);
    post.position.set(side * 15, 3.8, 16);
    group.add(post);

    addStringLightStrand(
      group,
      new THREE.Vector3(side * 9.2, beamY - 0.1, 4.4),
      new THREE.Vector3(side * 15, 7.4, 16),
      1.15,
      10,
      m.darkMetal,
      m.stringLight
    );
  }
  addStringLightStrand(
    group,
    new THREE.Vector3(-15, 7.4, 16),
    new THREE.Vector3(15, 7.4, 16),
    1.65,
    18,
    m.darkMetal,
    m.stringLight
  );

  // Soft shader-faded outward/upward spotlight beams (zero hard end-caps!)
  const spotDefs: { x: number; side: number; color: number; phase: number }[] = [
    { x: -8.6, side: -1, color: 0xf43f8e, phase: 0.0 },
    { x: 0.0, side: 0, color: 0x22d3ee, phase: 2.0 },
    { x: 8.6, side: 1, color: 0xfbbf24, phase: 4.1 },
  ];
  const coneGeo = new THREE.ConeGeometry(2.6, 22, 18, 1, true);
  coneGeo.translate(0, -11, 0);
  coneGeo.rotateX(-Math.PI / 2);

  const spots: ConcertRig['spots'] = [];
  for (const def of spotDefs) {
    const pivot = new THREE.Group();
    pivot.position.set(def.x, beamY - 0.25, 4.75);
    group.add(pivot);

    const housing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.26, 0.48, 10),
      m.darkMetal
    );
    housing.rotation.x = Math.PI / 2;
    pivot.add(housing);

    const target = new THREE.Object3D();
    target.position.set(def.side * 12, def.side === 0 ? 11.5 : 3.5, 22);
    group.add(target);

    const light = new THREE.SpotLight(def.color, 6, 40, Math.PI / 7.5, 0.72, 1.3);
    light.position.set(def.x, beamY - 0.3, 4.8);
    light.target = target;
    light.castShadow = false;
    group.add(light);

    const coneMat = createSoftBeamMaterial(def.color);
    const cone = new THREE.Mesh(coneGeo, coneMat);
    pivot.add(cone);

    spots.push({
      light,
      target,
      coneMat,
      pivot,
      phase: def.phase,
      baseColor: def.color,
      side: def.side,
    });
  }

  const stageWash = new THREE.PointLight(0xffc9e3, 0, 22, 1.5);
  stageWash.position.set(0, deckY + 4.8, 3.8);
  group.add(stageWash);

  // NO permanent collider here so Grand Staircase Plaza is 100% open & walkable when stage is hidden!
  const interactable: InteractableItem = {
    id: 'oneiros-concert',
    label: '[E] Toggle Oneiros Concert Mode',
    position: { x: 58, y: 0.6, z: 86 },
    radius: -1, // Disabled while stage is hidden; set to 5.5 when concertMode is active
    onInteract: (ctx) => {
      const enabled = ctx.toggleConcertMode();
      ctx.playChime(enabled);
      if (enabled) {
        ctx.showToast(
          'ONEIROS • LIVE NOW',
          'Concert Mode Activated!',
          'LED visualizers and soft beams are rolling on the Grand Stairs Plaza.'
        );
      } else {
        ctx.showToast(
          'ONEIROS STAGE',
          'Concert Mode Paused',
          'Stage hidden and Grand Stairs Plaza restored.'
        );
      }
    },
  };
  interactables.push(interactable);

  return { group: oneirosStageGroup, interactable, screen: screenHandle, spots, stageWash };
}

// =============================================================================
// 3. HERO COVERED STEPPED "SUB WAY" PAVILION & BLACK-STEEL BIOMETRIC HALL
//    YouTube frames step_105_shot_1, step_156_shot_2, step_156_shot_3, step_593_shot_2
// =============================================================================
function buildRealSubway(root: THREE.Group): void {
  const m = getMaterials();
  const subGroup = new THREE.Group();
  subGroup.name = 'real_hero_subway';
  subGroup.position.set(SUBWAY_START[0], 0, SUBWAY_START[1]);
  subGroup.rotation.y = Math.atan2(SUBWAY_UX, SUBWAY_UZ);
  root.add(subGroup);

  const toWorldXZ = (lx: number, lz: number): [number, number] => [
    SUBWAY_START[0] + lz * SUBWAY_UX + lx * SUBWAY_UZ,
    SUBWAY_START[1] + lz * SUBWAY_UZ - lx * SUBWAY_UX,
  ];

  const halfW = SUBWAY_HALF_WIDTH; // 4.8m
  const width = halfW * 2;         // 9.6m clear interior width
  const floorY = SUBWAY_DEPTH;     // -4.2m
  const wallT = 0.48;
  const wallCenterX = halfW + wallT / 2;

  const ochreWallMat = new THREE.MeshStandardMaterial({
    color: 0xe2a83c,
    roughness: 0.78,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  const blackSteelMat = new THREE.MeshStandardMaterial({
    color: 0x1e2228,
    roughness: 0.42,
    metalness: 0.74,
  });
  const blackRibMat = new THREE.MeshStandardMaterial({
    color: 0x262b33,
    roughness: 0.5,
    metalness: 0.65,
  });
  const stripeFloorMat = new THREE.MeshStandardMaterial({
    map: createSubwayStripeTexture(),
    roughness: 0.72,
    metalness: 0.04,
  });
  const graniteTreadMat = new THREE.MeshStandardMaterial({
    color: 0x8e959c,
    roughness: 0.44,
    metalness: 0.1,
  });
  const graniteRiserMat = new THREE.MeshStandardMaterial({
    color: 0x5c636b,
    roughness: 0.52,
    metalness: 0.08,
  });
  const nosingMat = new THREE.MeshStandardMaterial({
    color: 0x2c3238,
    roughness: 0.6,
    metalness: 0.18,
  });
  const hallFloorMat = new THREE.MeshStandardMaterial({
    color: 0x4b5158,
    roughness: 0.36,
    metalness: 0.14,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0xd6dbe0,
    roughness: 0.24,
    metalness: 0.88,
  });
  const hallGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0xdbeeff,
    roughness: 0.08,
    metalness: 0.1,
    transparent: true,
    opacity: 0.3,
    side: THREE.DoubleSide,
  });

  // Properly aspect-matched Jaipur blue-gray floral block-print tile walls
  const tunnelTileMat = m.underpassTile.clone();
  if (m.underpassTile.map) {
    const tMap = m.underpassTile.map.clone();
    tMap.repeat.set(14, 2);
    tMap.needsUpdate = true;
    tunnelTileMat.map = tMap;
  }
  const stairTileMat = m.underpassTile.clone();
  if (m.underpassTile.map) {
    const sMap = m.underpassTile.map.clone();
    sMap.repeat.set(6, 3);
    sMap.needsUpdate = true;
    stairTileMat.map = sMap;
  }

  // --- Academic descending granite stairs: s = 0..12 (18 crisp steps, y: 0 -> -4.2) ---
  const numSteps = 18;
  const run1 = 12;
  const stepRise = Math.abs(floorY) / numSteps; // 0.2333m
  const stepRun1 = run1 / numSteps;             // 0.6667m
  for (let i = 0; i < numSteps; i++) {
    const yTop = -i * stepRise;
    const zStart = i * stepRun1;
    const blockH = stepRise + 0.16;
    const riser = new THREE.Mesh(
      new THREE.BoxGeometry(width + 0.08, blockH, stepRun1 + 0.04),
      graniteRiserMat
    );
    riser.position.set(0, yTop - blockH * 0.5, zStart + stepRun1 * 0.5);
    riser.receiveShadow = true;
    subGroup.add(riser);

    const tread = new THREE.Mesh(
      new THREE.BoxGeometry(width + 0.08, 0.055, stepRun1 + 0.05),
      graniteTreadMat
    );
    tread.position.set(0, yTop - 0.02, zStart + stepRun1 * 0.5);
    tread.receiveShadow = true;
    subGroup.add(tread);

    const nosing = new THREE.Mesh(new THREE.BoxGeometry(width + 0.06, 0.032, 0.09), nosingMat);
    nosing.position.set(0, yTop + 0.008, zStart + stepRun1 - 0.045);
    subGroup.add(nosing);
  }
  const angle1 = Math.atan2(Math.abs(floorY), run1);
  const len1 = Math.hypot(run1, Math.abs(floorY));
  const subSlab1 = new THREE.Mesh(
    new THREE.BoxGeometry(width + 0.2, 0.35, len1 + 0.4),
    graniteRiserMat
  );
  subSlab1.position.set(0, floorY * 0.5 - 0.32, run1 * 0.5);
  subSlab1.rotation.x = angle1;
  subGroup.add(subSlab1);

  // --- Unobstructed Tiled Subterranean Tunnel Floor: s = 12..30 (flat y = -4.2) ---
  const tunnelStart = 12;
  const tunnelEnd = 30;
  const tunnelLen = tunnelEnd - tunnelStart;
  const tunnelMid = (tunnelStart + tunnelEnd) * 0.5;
  const tFloor = new THREE.Mesh(
    new THREE.BoxGeometry(width + 0.2, 0.3, tunnelLen + 0.4),
    stripeFloorMat
  );
  tFloor.position.set(0, floorY - 0.15, tunnelMid);
  tFloor.receiveShadow = true;
  subGroup.add(tFloor);

  // Yellow tactile center guidance strip
  const stripMat = new THREE.MeshStandardMaterial({ color: 0xe6a83a, roughness: 0.72 });
  const cStrip = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.02, tunnelLen), stripMat);
  cStrip.position.set(0, floorY + 0.012, tunnelMid);
  subGroup.add(cStrip);

  // --- GHS ascending granite stairs: s = 30..SUBWAY_LEN (18 crisp steps, y: -4.2 -> 0) ---
  const run2 = SUBWAY_LEN - tunnelEnd;
  const stepRun2 = run2 / numSteps;
  for (let i = 0; i < numSteps; i++) {
    const yTop = floorY + (i + 1) * stepRise;
    const zStart = tunnelEnd + i * stepRun2;
    const blockH = stepRise + 0.16;
    const riser = new THREE.Mesh(
      new THREE.BoxGeometry(width + 0.08, blockH, stepRun2 + 0.04),
      graniteRiserMat
    );
    riser.position.set(0, yTop - blockH * 0.5, zStart + stepRun2 * 0.5);
    riser.receiveShadow = true;
    subGroup.add(riser);

    const tread = new THREE.Mesh(
      new THREE.BoxGeometry(width + 0.08, 0.055, stepRun2 + 0.05),
      graniteTreadMat
    );
    tread.position.set(0, yTop - 0.02, zStart + stepRun2 * 0.5);
    tread.receiveShadow = true;
    subGroup.add(tread);

    const nosing = new THREE.Mesh(new THREE.BoxGeometry(width + 0.06, 0.032, 0.09), nosingMat);
    nosing.position.set(0, yTop + 0.008, zStart + 0.045);
    subGroup.add(nosing);
  }
  const angle2 = Math.atan2(Math.abs(floorY), run2);
  const len2 = Math.hypot(run2, Math.abs(floorY));
  const subSlab2 = new THREE.Mesh(
    new THREE.BoxGeometry(width + 0.2, 0.35, len2 + 0.4),
    graniteRiserMat
  );
  subSlab2.position.set(0, floorY * 0.5 - 0.32, tunnelEnd + run2 * 0.5);
  subSlab2.rotation.x = -angle2;
  subGroup.add(subSlab2);

  // --- Floor-to-ceiling Jaipur block-print tiled interior walls + stainless handrails ---
  for (const side of [-1, 1]) {
    const tWall = new THREE.Mesh(
      new THREE.BoxGeometry(wallT, 4.6, tunnelLen + 0.8),
      tunnelTileMat
    );
    tWall.position.set(side * wallCenterX, -2.1, tunnelMid);
    tWall.receiveShadow = true;
    subGroup.add(tWall);

    // Academic stairwell interior ceramic tile liners floor-to-ceiling (s = 0..12, y = -4.4..4.2)
    const nLiner = new THREE.Mesh(new THREE.BoxGeometry(0.14, 8.6, run1), stairTileMat);
    nLiner.position.set(side * (halfW + 0.06), -0.1, run1 * 0.5);
    nLiner.receiveShadow = true;
    subGroup.add(nLiner);

    // GHS stairwell interior ceramic tile liners floor-to-ceiling (s = 30..SUBWAY_LEN-0.1, y = -4.4..4.8)
    const sLiner = new THREE.Mesh(new THREE.BoxGeometry(0.14, 9.2, Math.max(1, run2 - 0.1)), stairTileMat);
    sLiner.position.set(side * (halfW + 0.06), 0.2, tunnelEnd + (run2 - 0.1) * 0.5);
    sLiner.receiveShadow = true;
    subGroup.add(sLiner);

    // Stainless-steel double handrails (top + knee rail) along BOTH granite staircases
    const railX = side * (halfW - 0.3);
    for (const railOffY of [0.96, 0.52]) {
      const nRail = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, len1, 7), steelMat);
      nRail.position.set(railX, floorY * 0.5 + railOffY, run1 * 0.5);
      nRail.rotation.x = Math.PI / 2 + angle1;
      subGroup.add(nRail);

      const sRail = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, len2, 7), steelMat);
      sRail.position.set(railX, floorY * 0.5 + railOffY, tunnelEnd + run2 * 0.5);
      sRail.rotation.x = Math.PI / 2 - angle2;
      subGroup.add(sRail);
    }
    for (let i = 0; i <= 4; i++) {
      const f = i / 4;
      const p1 = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 1.0, 6), steelMat);
      p1.position.set(railX, floorY * f + 0.48, f * run1);
      subGroup.add(p1);
      const p2 = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 1.0, 6), steelMat);
      p2.position.set(railX, floorY * (1 - f) + 0.48, tunnelEnd + f * run2);
      subGroup.add(p2);
    }

    // Solid impenetrable world-space stairwell & tunnel wall colliders strictly along |t| = 4.8!
    const [ax, az] = toWorldXZ(side * (halfW + 0.28), 0);
    const [bx, bz] = toWorldXZ(side * (halfW + 0.28), SUBWAY_LEN + 0.4);
    addWallSegment(ax, az, bx, bz, 0.45, -5.0, 5.8, 'Subway Solid Wall');
  }

  // --- Solid flat cream tunnel ceiling + recessed round LED downlights ---
  const ceiling = new THREE.Mesh(
    new THREE.BoxGeometry(width + 1.1, 0.35, tunnelLen + 0.6),
    m.creamCeiling
  );
  ceiling.position.set(0, -0.35, tunnelMid);
  ceiling.receiveShadow = true;
  subGroup.add(ceiling);

  const downlightGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.06, 12);
  const downlightTrimGeo = new THREE.CylinderGeometry(0.31, 0.31, 0.04, 12);
  const addDownlight = (lx: number, ly: number, lz: number) => {
    const trim = new THREE.Mesh(downlightTrimGeo, m.darkMetal);
    trim.position.set(lx, ly + 0.02, lz);
    subGroup.add(trim);
    const dl = new THREE.Mesh(downlightGeo, m.fluorescent);
    dl.position.set(lx, ly, lz);
    subGroup.add(dl);
  };
  for (const lz of [14, 17.5, 21, 24.5, 28]) {
    for (const lx of [-2.2, 2.2]) addDownlight(lx, -0.54, lz);
  }

  // 3 Soft Tunnel PointLights (zero mid-tunnel blockers!)
  for (const [lz, col] of [
    [15, 0xfff3de],
    [21, 0xeef7ff],
    [27, 0xfff3de],
  ] as [number, number][]) {
    const pt = new THREE.PointLight(col, 14, 22, 1.3);
    pt.position.set(0, -1.15, lz);
    subGroup.add(pt);
  }

  // --- 6 Crisp Framed MUJ Club Murals lining the unobstructed Tunnel Walls ---
  const murals: {
    name: string;
    tagline: string;
    palette: [string, string, string];
    side: -1 | 1;
    lz: number;
  }[] = [
    { name: 'ACM MUJ', tagline: 'Code. Build. Innovate.', palette: ['#0f172a', '#1d4ed8', '#38bdf8'], side: -1, lz: 15.5 },
    { name: 'COREO', tagline: 'Official Dance Crew', palette: ['#3b0764', '#be185d', '#fb923c'], side: -1, lz: 21.0 },
    { name: 'LITMUS', tagline: 'Dramatics & Nukkad Natak', palette: ['#450a0a', '#b45309', '#facc15'], side: -1, lz: 26.5 },
    { name: 'IEEE SB MUJ', tagline: 'Advancing Technology', palette: ['#042f2e', '#0369a1', '#22d3ee'], side: 1, lz: 15.5 },
    { name: 'APERTURE', tagline: 'Photography & Design', palette: ['#1c1917', '#c2410c', '#fbbf24'], side: 1, lz: 21.0 },
    { name: 'TURING SAPIENS', tagline: 'AI & Deep Learning', palette: ['#0f172a', '#4f46e5', '#a855f7'], side: 1, lz: 26.5 },
  ];
  for (const mu of murals) {
    const tex = createMuralTexture(mu.name, mu.tagline, mu.palette);
    const frameGroup = new THREE.Group();
    frameGroup.position.set(mu.side * (halfW - 0.08), floorY + 1.9, mu.lz);
    frameGroup.rotation.y = mu.side === -1 ? Math.PI / 2 : -Math.PI / 2;

    frameGroup.add(new THREE.Mesh(new THREE.BoxGeometry(4.55, 2.32, 0.1), m.darkMetal));
    const art = new THREE.Mesh(
      new THREE.PlaneGeometry(4.3, 2.08),
      new THREE.MeshStandardMaterial({
        map: tex,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: tex,
        emissiveIntensity: 0.25,
        roughness: 0.45,
      })
    );
    art.position.set(0, 0, 0.06);
    frameGroup.add(art);
    subGroup.add(frameGroup);
  }

  // --- ACADEMIC SIDE COVERED STAIRWELL ENCLOSURE (s = 0..12) ---
  const acadRoof = new THREE.Mesh(new THREE.BoxGeometry(11.4, 0.42, run1 + 0.8), blackSteelMat);
  acadRoof.position.set(0, 4.2, run1 * 0.5);
  acadRoof.castShadow = true;
  acadRoof.receiveShadow = true;
  subGroup.add(acadRoof);
  const acadSoffit = new THREE.Mesh(new THREE.BoxGeometry(width + 0.4, 0.14, run1 + 0.4), m.creamCeiling);
  acadSoffit.position.set(0, 3.92, run1 * 0.5);
  subGroup.add(acadSoffit);
  for (const lz of [2.5, 6.0, 9.5]) {
    for (const lx of [-2.2, 2.2]) addDownlight(lx, 3.82, lz);
  }
  const acadStairLight = new THREE.PointLight(0xeef6ff, 12, 18, 1.4);
  acadStairLight.position.set(0, 2.1, 6.0);
  subGroup.add(acadStairLight);

  for (const side of [-1, 1]) {
    const flank = new THREE.Mesh(new THREE.BoxGeometry(0.75, 4.2, run1 + 0.6), ochreWallMat);
    flank.position.set(side * 5.28, 2.1, run1 * 0.5);
    flank.castShadow = true;
    subGroup.add(flank);
  }
  const nBulkhead = new THREE.Mesh(new THREE.BoxGeometry(11.4, 4.9, 0.45), ochreWallMat);
  nBulkhead.position.set(0, 1.95, tunnelStart + 0.18);
  subGroup.add(nBulkhead);
  const nBulkheadInner = new THREE.Mesh(new THREE.BoxGeometry(width, 4.65, 0.08), stairTileMat);
  nBulkheadInner.position.set(0, 1.78, tunnelStart - 0.08);
  subGroup.add(nBulkheadInner);

  // --- ACADEMIC EXIT BLACK-STEEL BIOMETRIC FACE-SCANNER HALL (s = -9..+1, 13m × 10m × 4.2m) ---
  const hall = new THREE.Group();
  hall.name = 'academic_subway_biometric_hall';
  subGroup.add(hall);

  const hallW = 13.0;
  const hallZ0 = -9.0;
  const hallZ1 = 1.0;
  const hallDepth = hallZ1 - hallZ0; // 10.0m
  const hallMidZ = (hallZ0 + hallZ1) * 0.5; // -4.0m
  const hallH = 4.2;

  // Flat honed dark-granite floor pad (stops cleanly at s = 0 so stairs cutout stays open!)
  const hFloor = new THREE.Mesh(new THREE.BoxGeometry(hallW, 0.06, 9.02), hallFloorMat);
  hFloor.position.set(0, 0.015, -4.49);
  hFloor.receiveShadow = true;
  hall.add(hFloor);

  // Dark-charcoal/black-steel flat roof deck + bold overhanging steel fascia
  const hRoof = new THREE.Mesh(new THREE.BoxGeometry(hallW + 0.5, 0.42, hallDepth + 0.5), blackSteelMat);
  hRoof.position.set(0, hallH + 0.12, hallMidZ);
  hRoof.castShadow = true;
  hRoof.receiveShadow = true;
  hall.add(hRoof);

  // Dark ribbed steel ceiling underside (steel I-beam cross ribs + recessed LED strips!)
  for (let rz = hallZ0 + 0.7; rz <= hallZ1 - 0.5; rz += 1.25) {
    const rib = new THREE.Mesh(new THREE.BoxGeometry(hallW - 0.4, 0.18, 0.14), blackRibMat);
    rib.position.set(0, hallH - 0.14, rz);
    hall.add(rib);
  }
  for (const lz of [-7.0, -4.0, -1.0]) {
    for (const lx of [-3.6, 0, 3.6]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.05, 0.18), m.fluorescent);
      strip.position.set(lx, hallH - 0.08, lz);
      hall.add(strip);
    }
  }
  const hallLight = new THREE.PointLight(0xe6f2ff, 14, 18, 1.3);
  hallLight.position.set(0, 3.6, -4.2);
  hall.add(hallLight);

  // Thick black steel H-columns along both sides of the 13m × 10m hall
  const colZs = [-8.75, -5.6, -2.4, 0.75];
  for (const side of [-1, 1]) {
    const colX = side * 6.2;
    for (const cz of colZs) {
      const web = new THREE.Mesh(new THREE.BoxGeometry(0.12, hallH, 0.28), blackSteelMat);
      web.position.set(colX, hallH * 0.5, cz);
      hall.add(web);
      for (const fz of [-0.14, 0.14]) {
        const flange = new THREE.Mesh(new THREE.BoxGeometry(0.36, hallH, 0.08), blackSteelMat);
        flange.position.set(colX, hallH * 0.5, cz + fz);
        hall.add(flange);
      }
      const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.18, 0.5), m.concrete);
      shoe.position.set(colX, 0.09, cz);
      hall.add(shoe);
    }

    // Steel-framed glass side enclosure wall + dark kickplate (cannot walk around scanners!)
    const kick = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.92, hallDepth - 0.2), blackSteelMat);
    kick.position.set(colX, 0.46, hallMidZ);
    hall.add(kick);
    const glass = new THREE.Mesh(new THREE.BoxGeometry(0.06, hallH - 1.05, hallDepth - 0.4), hallGlassMat);
    glass.position.set(colX, 0.92 + (hallH - 1.05) * 0.5, hallMidZ);
    hall.add(glass);

    // Solid impenetrable side wall collider enclosing the entire scanner hall flank
    const [hAx, hAz] = toWorldXZ(side * 6.2, hallZ0);
    const [hBx, hBz] = toWorldXZ(side * 6.2, hallZ1);
    addWallSegment(hAx, hAz, hBx, hBz, 0.35, -0.5, hallH + 0.5, 'Subway Scanner Hall Side Wall');

    // Return bulkhead closing step flank between hall side (±6.2) and stairwell wall (±4.8) at s = 0..1
    const bulkhead = new THREE.Mesh(new THREE.BoxGeometry(1.55, hallH, 0.36), blackSteelMat);
    bulkhead.position.set(side * 5.52, hallH * 0.5, 0.8);
    hall.add(bulkhead);
    const [rAx, rAz] = toWorldXZ(side * 4.8, 0.5);
    const [rBx, rBz] = toWorldXZ(side * 6.25, 0.5);
    addWallSegment(rAx, rAz, rBx, rBz, 0.35, -0.5, hallH + 0.5, 'Subway Hall Return Wall');
  }

  // Front fascia directional sign (facing Academic campus -Z!) & inner exit sign (facing stairs +Z!)
  const hallFrontSign = new THREE.Mesh(
    new THREE.PlaneGeometry(9.6, 0.88),
    makeGlowSign(
      'SUB WAY  •  TO GHS HOSTELS',
      'BIOMETRIC FACE-SCAN ENTRY  •  24×7 MONITORED',
      '#111418',
      '#ffffff',
      '#38bdf8',
      1024,
      144,
      0.78
    )
  );
  hallFrontSign.position.set(0, hallH + 0.14, hallZ0 - 0.27);
  hallFrontSign.rotation.y = Math.PI;
  hall.add(hallFrontSign);

  const hallExitSign = new THREE.Mesh(
    new THREE.PlaneGeometry(8.4, 0.78),
    makeGlowSign(
      'ACADEMIC CAMPUS',
      'DOME BUILDING  •  AB1–AB3  •  OLD MESS',
      '#111418',
      '#fff3d6',
      '#f59e0b',
      1024,
      144,
      0.78
    )
  );
  hallExitSign.position.set(0, 3.62, hallZ1 - 0.08);
  hall.add(hallExitSign);

  // --- 8 Wall-to-Wall Stainless-Steel Face-Recognition Flap-Barrier Gate Pedestals ---
  // Spaced at 1.43m pitch -> EXACTLY 1.15m open walk gaps between 0.28m pedestals!
  // Dead-center lane sits cleanly at lx = 0!
  const flapMat = new THREE.MeshPhysicalMaterial({
    color: 0x38bdf8,
    emissive: new THREE.Color(0x0284c7),
    emissiveIntensity: 0.65,
    roughness: 0.12,
    metalness: 0.1,
    transparent: true,
    opacity: 0.62,
    side: THREE.DoubleSide,
  });
  const greenLed = new THREE.MeshStandardMaterial({
    color: 0x34d399,
    emissive: new THREE.Color(0x10b981),
    emissiveIntensity: 1.5,
  });
  const redLed = new THREE.MeshStandardMaterial({
    color: 0xf87171,
    emissive: new THREE.Color(0xef4444),
    emissiveIntensity: 1.4,
  });
  const camScreenMat = new THREE.MeshStandardMaterial({
    color: 0x0ea5e9,
    emissive: new THREE.Color(0x0369a1),
    emissiveIntensity: 1.1,
    roughness: 0.15,
    metalness: 0.4,
  });

  const scannerZ = -4.2;
  const pedXs = [-5.005, -3.575, -2.145, -0.715, 0.715, 2.145, 3.575, 5.005];
  for (let i = 0; i < pedXs.length; i++) {
    const lx = pedXs[i];
    const pg = new THREE.Group();
    pg.position.set(lx, 0, scannerZ);

    // Main brushed stainless cabinet (0.28m wide × 1.05m tall × 1.4m deep)
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.28, 1.02, 1.4), steelMat);
    body.position.set(0, 0.54, 0);
    body.castShadow = true;
    pg.add(body);
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.31, 0.08, 1.44), blackSteelMat);
    plinth.position.set(0, 0.04, 0);
    pg.add(plinth);
    const topCap = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.04, 1.42), blackSteelMat);
    topCap.position.set(0, 1.05, 0);
    pg.add(topCap);

    // Glowing blue translucent wing flaps (retracted open into side slots so lanes invite walking!)
    if (i > 0) {
      const leftFlap = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.62, 0.03), flapMat);
      leftFlap.position.set(-0.22, 0.56, 0);
      pg.add(leftFlap);
    }
    if (i < pedXs.length - 1) {
      const rightFlap = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.62, 0.03), flapMat);
      rightFlap.position.set(0.22, 0.56, 0);
      pg.add(rightFlap);
    }

    // Green/red LED status indicators on both ends of pedestal
    const ledFront = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.07, 0.04), greenLed);
    ledFront.position.set(0, 0.92, -0.71);
    pg.add(ledFront);
    const ledBack = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.07, 0.04), i === 0 || i === 7 ? redLed : greenLed);
    ledBack.position.set(0, 0.92, 0.71);
    pg.add(ledBack);

    // Angled black biometric face-scanner camera screen pole on top (dual-sided!)
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.034, 0.42, 7), steelMat);
    pole.position.set(0, 1.27, 0);
    pg.add(pole);
    for (const faceDir of [-1, 1]) {
      const head = new THREE.Group();
      head.position.set(0, 1.5, faceDir * 0.055);
      head.rotation.x = faceDir * -0.22;
      const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.3, 0.04), blackSteelMat);
      head.add(bezel);
      const disp = new THREE.Mesh(new THREE.PlaneGeometry(0.17, 0.21), camScreenMat);
      disp.position.set(0, -0.02, faceDir * 0.022);
      if (faceDir < 0) disp.rotation.y = Math.PI;
      head.add(disp);
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.022, 10), m.darkMetal);
      lens.position.set(0, 0.11, faceDir * 0.023);
      if (faceDir < 0) lens.rotation.y = Math.PI;
      head.add(lens);
      pg.add(head);
    }

    hall.add(pg);

    // Tight addBoxCollider ONLY on the pedestal body (3 slim cubes along its 1.4m depth so 1.15m rotated lanes never snag!)
    for (const dz of [-0.48, 0, 0.48]) {
      const [wx, wz] = toWorldXZ(lx, scannerZ + dz);
      addBoxCollider(wx, 0.55, wz, 0.18, 1.1, 0.18, 'Face Scanner Pedestal');
    }
  }

  // Stainless side barrier wing infill closing the gap from outermost pedestals (±5.0) to side walls (±6.2)
  for (const side of [-1, 1]) {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.96, 0.08), steelMat);
    wing.position.set(side * 5.62, 0.52, scannerZ);
    hall.add(wing);
    const wingGlass = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.72, 0.04), hallGlassMat);
    wingGlass.position.set(side * 5.62, 0.56, scannerZ);
    hall.add(wingGlass);
    const [wAx, wAz] = toWorldXZ(side * 5.05, scannerZ);
    const [wBx, wBz] = toWorldXZ(side * 6.2, scannerZ);
    addWallSegment(wAx, wAz, wBx, wBz, 0.15, 0, 1.2, 'Subway Scanner Side Barrier');
  }

  // --- GHS COVERED OCHRE-YELLOW "SUB WAY" PAVILION (s = 30..SUBWAY_LEN, +Z outward) ---
  const pavLen = run2 + 0.2;
  const pavMidZ = tunnelEnd + run2 * 0.5;
  const mouthZ = SUBWAY_LEN - 0.05;
  const ghsPav = new THREE.Group();
  ghsPav.name = 'ghs_subway_pavilion';
  subGroup.add(ghsPav);

  const ghsRoof = new THREE.Mesh(new THREE.BoxGeometry(11.3, 0.44, pavLen + 0.3), ochreWallMat);
  ghsRoof.position.set(0, 5.08, pavMidZ);
  ghsRoof.castShadow = true;
  ghsRoof.receiveShadow = true;
  ghsPav.add(ghsRoof);

  const ghsParapet = new THREE.Mesh(new THREE.BoxGeometry(11.6, 0.72, pavLen + 0.5), m.whitePlaster);
  ghsParapet.position.set(0, 5.64, pavMidZ);
  ghsPav.add(ghsParapet);

  const ghsChajja = new THREE.Mesh(new THREE.BoxGeometry(12.2, 0.24, pavLen + 1.0), m.sandstoneDark);
  ghsChajja.position.set(0, 4.94, pavMidZ);
  ghsPav.add(ghsChajja);

  // Interior cream ceiling + recessed round LED downlights over GHS covered stairs
  const ghsSoffit = new THREE.Mesh(new THREE.BoxGeometry(width + 0.4, 0.14, pavLen), m.creamCeiling);
  ghsSoffit.position.set(0, 4.8, pavMidZ);
  ghsPav.add(ghsSoffit);
  for (const lz of [32.2, 35.6, 39.0, 41.4]) {
    for (const lx of [-2.2, 2.2]) addDownlight(lx, 4.7, lz);
  }
  const ghsStairLight = new THREE.PointLight(0xfff1dc, 12, 18, 1.4);
  ghsStairLight.position.set(0, 2.4, 36.2);
  ghsPav.add(ghsStairLight);

  // Bulkhead sealing gap between tunnel ceiling (y = -0.35) and GHS pavilion roof (y = 4.86) at s = 30
  const sBulkhead = new THREE.Mesh(new THREE.BoxGeometry(11.3, 5.55, 0.45), ochreWallMat);
  sBulkhead.position.set(0, 2.25, tunnelEnd - 0.18);
  ghsPav.add(sBulkhead);
  const sBulkheadInner = new THREE.Mesh(new THREE.BoxGeometry(width, 5.35, 0.08), stairTileMat);
  sBulkheadInner.position.set(0, 2.15, tunnelEnd + 0.08);
  ghsPav.add(sBulkheadInner);

  // Outer ochre masonry side walls + 4 Rajasthani arched side windows along BOTH flanks!
  for (const side of [-1, 1]) {
    const sWall = new THREE.Mesh(new THREE.BoxGeometry(0.75, 5.06, pavLen), ochreWallMat);
    sWall.position.set(side * 5.28, 2.53, pavMidZ);
    sWall.castShadow = true;
    ghsPav.add(sWall);

    for (const wz of [31.6, 34.4, 37.2, 40.0]) {
      const win = buildRajasthaniSideWindow(1.55, 2.05, m.whitePlaster, m.glassFacade, m.darkMetal);
      win.position.set(side * 5.74, 1.55, wz);
      win.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
      ghsPav.add(win);
    }
  }

  // White scalloped Rajasthani cusped-arch doorway framing wide 8.4m opening
  const archFacade = buildCuspedArchFacade(11.2, 4.95, 8.4, 3.65, 0.48, m.whitePlaster);
  archFacade.position.set(0, 0, mouthZ);
  ghsPav.add(archFacade);

  // White ornamental vertical-bar double metal gates swung cleanly open outward (+Z!)
  const gates = buildOpenOrnamentalGates(8.2, 2.55, m.whitePlaster);
  gates.position.set(0, 0, mouthZ + 0.28);
  ghsPav.add(gates);

  // Crisp raised 3D dark-metal "SUB WAY" lettering above the scalloped arch
  const letters = build3DSubwayLetters(m.darkMetal);
  letters.position.set(0, 4.38, mouthZ + 0.34);
  ghsPav.add(letters);

  // 3 grey granite entry steps right at the GHS mouth
  for (let s = 0; s < 3; s++) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.14, 0.54), graniteTreadMat);
    step.position.set(0, 0.04, mouthZ + 0.48 + s * 0.5);
    step.receiveShadow = true;
    ghsPav.add(step);
  }

  // Directional portal signboards (zero overlap with "SUB WAY" 3D letters!)
  const ghsOutSign = new THREE.Mesh(
    new THREE.PlaneGeometry(8.6, 0.72),
    makeGlowSign(
      'UNDERPASS TO ACADEMIC CAMPUS',
      'PEDESTRIAN SUBWAY • 24×7 LIT & MONITORED',
      '#1e1612',
      '#fff1d6',
      '#f59e0b',
      1024,
      144,
      0.8
    )
  );
  ghsOutSign.position.set(0, 5.64, mouthZ + 0.52);
  ghsPav.add(ghsOutSign);

  const ghsInSign = new THREE.Mesh(
    new THREE.PlaneGeometry(8.2, 0.84),
    makeGlowSign(
      'GOOD HOST SPACES (GHS)',
      'BOYS’ & GIRLS’ HOSTELS • BLUE SPRING • BLUE DOVE',
      '#1e1612',
      '#fff1d6',
      '#f59e0b',
      1024,
      144,
      0.8
    )
  );
  ghsInSign.position.set(0, 4.18, mouthZ - 0.32);
  ghsInSign.rotation.y = Math.PI;
  ghsPav.add(ghsInSign);

  // White security booth with orange-and-blue canopy flanking the GHS pavilion
  const booth = new THREE.Group();
  booth.position.set(6.9, 0, mouthZ + 1.15);
  const bBody = new THREE.Mesh(new THREE.BoxGeometry(1.9, 2.55, 1.9), m.whitePlaster);
  bBody.position.y = 1.275;
  booth.add(bBody);
  const bWin = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.95, 1.96), m.glassFacade);
  bWin.position.y = 1.6;
  booth.add(bWin);
  const orangeRoof = new THREE.Mesh(
    new THREE.BoxGeometry(2.55, 0.18, 2.55),
    new THREE.MeshStandardMaterial({ color: 0xea6a14, roughness: 0.55 })
  );
  orangeRoof.position.y = 2.66;
  booth.add(orangeRoof);
  const blueTrim = new THREE.Mesh(
    new THREE.BoxGeometry(2.65, 0.14, 2.65),
    new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.5 })
  );
  blueTrim.position.y = 2.82;
  booth.add(blueTrim);
  ghsPav.add(booth);

  const [bx, bz] = toWorldXZ(6.9, mouthZ + 1.15);
  addBoxCollider(bx, 1.4, bz, 2.0, 2.9, 2.0, 'Subway Security Booth');
}

// =============================================================================
// 4. ALL REAL SPORTS PITCHES & RUNNING TRACK (Swimming pool removed — inaccurate)
// =============================================================================
function buildAllSportsAndPool(
  root: THREE.Group,
  interactables: InteractableItem[]
): {
  stadiumGlow: THREE.PointLight;
  ball: THREE.Mesh;
  shot: ShotState;
} {
  const m = getMaterials();
  const group = new THREE.Group();
  group.name = 'real_sports_arenas';
  root.add(group);

  const bbMat = new THREE.MeshStandardMaterial({
    map: getCourtTexture('basketball'),
    roughness: 0.72,
    metalness: 0.04,
  });
  const tennisMat = new THREE.MeshStandardMaterial({
    map: getCourtTexture('tennis'),
    roughness: 0.76,
    metalness: 0.03,
  });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.6 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.35, metalness: 0.55 });
  const glassBackMat = new THREE.MeshPhysicalMaterial({
    color: 0xe6f4ff,
    roughness: 0.1,
    transparent: true,
    opacity: 0.58,
  });
  const netMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    wireframe: true,
    transparent: true,
    opacity: 0.45,
  });
  const trackMat = new THREE.MeshStandardMaterial({ color: 0xa64b36, roughness: 0.92 });
  const soccerMat = new THREE.MeshStandardMaterial({ color: 0x3a7d37, roughness: 0.92 });
  const badmintonMat = new THREE.MeshStandardMaterial({ color: 0x22685b, roughness: 0.78 });
  const volleyMat = new THREE.MeshStandardMaterial({ color: 0x2563a8, roughness: 0.76 });
  const futsalMat = new THREE.MeshStandardMaterial({ color: 0x2f855a, roughness: 0.8 });

  const addBasketballHoop = (parent: THREE.Object3D, zOffset: number, dirZ: number) => {
    const stanchion = new THREE.Group();
    stanchion.position.set(0, 0, zOffset);
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.22, 3.8, 0.22), m.darkMetal);
    post.position.set(0, 1.9, 0);
    stanchion.add(post);
    const boom = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 1.4), m.darkMetal);
    boom.position.set(0, 3.35, dirZ * 0.68);
    stanchion.add(boom);
    const board = new THREE.Mesh(new THREE.BoxGeometry(1.75, 1.1, 0.08), glassBackMat);
    board.position.set(0, 3.4, dirZ * 1.35);
    stanchion.add(board);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.025, 8, 16), rimMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.set(0, 3.05, dirZ * 1.68);
    stanchion.add(rim);
    const net = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.13, 0.42, 8, 1, true), netMat);
    net.position.set(0, 2.84, dirZ * 1.68);
    stanchion.add(net);
    parent.add(stanchion);
  };

  let b1BallCourt: OrientedRect | null = null;

  for (const pitch of REAL_PITCHES) {
    if (pitch.sport === 'running') {
      const trackGeo = new THREE.ShapeGeometry(makeShapeFromPoly(pitch.polygon));
      trackGeo.rotateX(-Math.PI / 2);
      const trackMesh = new THREE.Mesh(trackGeo, trackMat);
      trackMesh.position.y = 0.015;
      trackMesh.receiveShadow = true;
      group.add(trackMesh);
      continue;
    }

    if (pitch.sport === 'cricket') {
      const cMesh = new THREE.Mesh(
        makeWorldPlanarUvShapeGeo(pitch.polygon),
        new THREE.MeshStandardMaterial({ map: getCricketFieldTexture(), roughness: 0.94 })
      );
      cMesh.position.y = 0.032;
      cMesh.receiveShadow = true;
      group.add(cMesh);

      const pts = pitch.polygon.map(([x, z]) => new THREE.Vector3(x, 0.08, z));
      group.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 64, 0.16, 5, true), whiteMat));
      continue;
    }

    if (pitch.sport === 'swimming') {
      continue;
    }

    const r = fitOrientedRect(pitch.polygon);
    const courtGroup = new THREE.Group();
    courtGroup.position.set(r.cx, 0, r.cz);
    courtGroup.rotation.y = r.angleY;

    if (pitch.sport === 'soccer') {
      const surf = new THREE.Mesh(new THREE.PlaneGeometry(r.width, r.length), soccerMat);
      surf.rotation.x = -Math.PI / 2;
      surf.position.y = 0.032;
      surf.receiveShadow = true;
      courtGroup.add(surf);

      const border = new THREE.Mesh(
        new THREE.PlaneGeometry(r.width - 2.2, r.length - 2.2),
        new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true })
      );
      border.rotation.x = -Math.PI / 2;
      border.position.y = 0.04;
      courtGroup.add(border);
      const circle = new THREE.Mesh(new THREE.RingGeometry(8.6, 9.0, 28), whiteMat);
      circle.rotation.x = -Math.PI / 2;
      circle.position.y = 0.042;
      courtGroup.add(circle);
      const midLine = new THREE.Mesh(new THREE.BoxGeometry(r.width - 2.2, 0.02, 0.35), whiteMat);
      midLine.position.y = 0.04;
      courtGroup.add(midLine);

      for (const side of [-1, 1]) {
        const gz = side * (r.length * 0.5 - 1.6);
        const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 7.3, 6), whiteMat);
        bar.rotation.z = Math.PI / 2;
        bar.position.set(0, 2.45, gz);
        courtGroup.add(bar);
        for (const px of [-3.65, 3.65]) {
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.45, 6), whiteMat);
          post.position.set(px, 1.225, gz);
          courtGroup.add(post);
        }
        const net = new THREE.Mesh(new THREE.PlaneGeometry(7.3, 2.45, 8, 3), netMat);
        net.position.set(0, 1.225, gz + side * 1.4);
        courtGroup.add(net);
      }
    } else if (pitch.sport === 'basketball') {
      const surf = new THREE.Mesh(new THREE.PlaneGeometry(r.length, r.width), bbMat);
      surf.rotation.x = -Math.PI / 2;
      surf.rotation.z = Math.PI / 2;
      surf.position.y = 0.036;
      surf.receiveShadow = true;
      courtGroup.add(surf);

      addBasketballHoop(courtGroup, -r.length * 0.5 + 0.35, 1);
      addBasketballHoop(courtGroup, r.length * 0.5 - 0.35, -1);

      if (pitch.id === 1162173990) b1BallCourt = r;
    } else if (pitch.sport === 'tennis') {
      const surf = new THREE.Mesh(new THREE.PlaneGeometry(r.length, r.width), tennisMat);
      surf.rotation.x = -Math.PI / 2;
      surf.rotation.z = Math.PI / 2;
      surf.position.y = 0.036;
      surf.receiveShadow = true;
      courtGroup.add(surf);

      for (const side of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 1.1, 6), m.darkMetal);
        post.position.set(side * (r.width * 0.45), 0.55, 0);
        courtGroup.add(post);
      }
      const net = new THREE.Mesh(new THREE.PlaneGeometry(r.width * 0.9, 0.92, 12, 3), netMat);
      net.position.set(0, 0.54, 0);
      courtGroup.add(net);
      const tape = new THREE.Mesh(new THREE.BoxGeometry(r.width * 0.9, 0.07, 0.06), whiteMat);
      tape.position.set(0, 1.0, 0);
      courtGroup.add(tape);

      const chair = new THREE.Mesh(new THREE.BoxGeometry(0.75, 1.85, 0.75), whiteMat);
      chair.position.set(r.width * 0.54, 0.925, 0);
      courtGroup.add(chair);
    } else if (pitch.sport === 'badminton') {
      const surf = new THREE.Mesh(new THREE.PlaneGeometry(r.width, r.length), badmintonMat);
      surf.rotation.x = -Math.PI / 2;
      surf.position.y = 0.034;
      surf.receiveShadow = true;
      courtGroup.add(surf);
      const line = new THREE.Mesh(new THREE.BoxGeometry(r.width - 0.8, 0.02, 0.14), whiteMat);
      line.position.y = 0.04;
      courtGroup.add(line);
      const net = new THREE.Mesh(new THREE.PlaneGeometry(r.width - 0.8, 0.75, 8, 2), netMat);
      net.position.set(0, 1.12, 0);
      courtGroup.add(net);
    } else if (pitch.sport === 'volleyball') {
      const surf = new THREE.Mesh(new THREE.PlaneGeometry(r.width, r.length), volleyMat);
      surf.rotation.x = -Math.PI / 2;
      surf.position.y = 0.034;
      surf.receiveShadow = true;
      courtGroup.add(surf);
      const net = new THREE.Mesh(new THREE.PlaneGeometry(r.width - 0.8, 0.95, 10, 3), netMat);
      net.position.set(0, 1.85, 0);
      courtGroup.add(net);
    } else {
      const surf = new THREE.Mesh(new THREE.PlaneGeometry(r.width, r.length), futsalMat);
      surf.rotation.x = -Math.PI / 2;
      surf.position.y = 0.034;
      surf.receiveShadow = true;
      courtGroup.add(surf);
      const mid = new THREE.Mesh(new THREE.BoxGeometry(r.width - 1.2, 0.02, 0.25), whiteMat);
      mid.position.y = 0.04;
      courtGroup.add(mid);
    }

    group.add(courtGroup);
  }

  // --- 4 Tall 28m Stadium Floodlight Towers surrounding the Real Cricket Ground ---
  const crkX = -82;
  const crkZ = -280;
  for (const [ox, oz] of [
    [-70, -68],
    [70, -68],
    [-70, 68],
    [70, 68],
  ] as [number, number][]) {
    const tx = crkX + ox;
    const tz = crkZ + oz;
    const tower = new THREE.Group();
    tower.position.set(tx, 0, tz);
    tower.lookAt(crkX, 0, crkZ);

    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.35, 1.1, 8), m.concrete);
    plinth.position.y = 0.55;
    tower.add(plinth);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.72, 27.5, 8), m.darkMetal);
    mast.position.y = 14.2;
    mast.castShadow = true;
    tower.add(mast);

    const head = new THREE.Group();
    head.position.set(0, 27.6, 0.4);
    head.rotation.x = 0.45;
    head.add(new THREE.Mesh(new THREE.BoxGeometry(6.8, 2.6, 0.42), m.darkMetal));
    const bulbGeo = new THREE.BoxGeometry(0.85, 0.85, 0.16);
    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < 6; col++) {
        const lamp = new THREE.Mesh(bulbGeo, m.floodlight);
        lamp.position.set(-2.6 + col * 1.04, -0.55 + row * 1.1, 0.24);
        head.add(lamp);
      }
    }
    tower.add(head);
    group.add(tower);
    addBoxCollider(tx, 3.0, tz, 2.0, 6.0, 2.0, 'Stadium Floodlight Tower');
  }

  const stadiumGlow = new THREE.PointLight(0xe0efff, 0, 145, 1.0);
  stadiumGlow.position.set(crkX, 26, crkZ);
  group.add(stadiumGlow);

  // --- Animated Bouncing Basketball & Shoot Hoops at B1 Court (-243, 0, 99) ---
  const ball = new THREE.Mesh(
    new THREE.SphereGeometry(0.145, 14, 10),
    new THREE.MeshStandardMaterial({ color: 0xe6651f, roughness: 0.62, metalness: 0.05 })
  );
  const idleBallPos = new THREE.Vector3(-243, 0.18, 99);
  const hoopTarget = new THREE.Vector3(-243, 3.05, 99);
  if (b1BallCourt) {
    const reach = b1BallCourt.length * 0.5 - 2.03;
    hoopTarget.set(
      b1BallCourt.cx + Math.sin(b1BallCourt.angleY) * reach,
      3.05,
      b1BallCourt.cz + Math.cos(b1BallCourt.angleY) * reach
    );
  }
  ball.position.copy(idleBallPos);
  group.add(ball);

  const shot: ShotState = {
    active: false,
    t: 0,
    duration: 1.0,
    idlePos: idleBallPos.clone(),
    start: new THREE.Vector3(-243, 1.5, 99),
    hoop: hoopTarget,
  };

  interactables.push({
    id: 'basketball-hoops',
    label: '[E] Shoot Hoops',
    position: { x: -243, y: 0, z: 99 },
    radius: 5.0,
    onInteract: (ctx) => {
      shot.active = true;
      shot.t = 0;
      const score = ctx.recordHoopsScore();
      ctx.playChime(true);
      ctx.showToast(
        'B1 BASKETBALL COURT',
        `Swish! Score: ${score} • Nothing But Net!`,
        'Clean arc straight through the orange rim beside Block B1!'
      );
    },
  });

  return { stadiumGlow, ball, shot };
}

// =============================================================================
// 5. COLLECTIBLE SPINNING GOLDEN MUJ MEDALLIONS (8-SPOT SCAVENGER HUNT)
// =============================================================================
function buildGoldenMedallions(root: THREE.Group): MedallionState[] {
  const m = getMaterials();
  const group = new THREE.Group();
  group.name = 'golden_muj_medallions';
  root.add(group);

  const goldRingMat = m.gold.clone();
  goldRingMat.emissive = new THREE.Color(0xf59e0b);
  goldRingMat.emissiveIntensity = 0.55;
  goldRingMat.metalness = 0.88;
  goldRingMat.roughness = 0.18;

  const gemMat = new THREE.MeshStandardMaterial({
    color: 0xffe484,
    emissive: new THREE.Color(0xfbbf24),
    emissiveIntensity: 0.95,
    metalness: 0.72,
    roughness: 0.1,
  });

  const outerRingGeo = new THREE.TorusGeometry(0.56, 0.07, 12, 28);
  const innerRingGeo = new THREE.TorusGeometry(0.41, 0.026, 8, 22);
  const gemGeo = new THREE.OctahedronGeometry(0.28, 0);
  const crownGeo = new THREE.OctahedronGeometry(0.08, 0);
  const groundHaloGeo = new THREE.TorusGeometry(0.76, 0.035, 8, 28);
  const verticalHaloGeo = new THREE.CylinderGeometry(0.72, 0.72, 1.8, 18, 1, true);

  const [daisX, daisZ] = stairToWorld(54, 0);
  const spots: { title: string; pos: [number, number, number] }[] = [
    { title: 'Grand Staircase Rooftop Terrace', pos: [daisX, 7.4, daisZ] },
    { title: 'Dome Atrium 2nd-Floor Balcony', pos: [92, 5.45, 162.5] },
    { title: 'New Knowledge Centre', pos: [176, 0.25, 62] },
    { title: 'AB2 Dr. Ramdas Pai Amphitheatre', pos: [114, 0.45, -24] },
    { title: 'Covered Subway Tunnel', pos: [-152, -4.2, 115] },
    { title: 'GHS TEDx Chowk', pos: [-258, 0, 224] },
    { title: 'Blue Spring Mess', pos: [-338, 0.25, 196] },
    { title: 'GHS Hostel Twin Room B2-104', pos: [-194, 0.2, 50.5] },
  ];

  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xfbbf24,
    transparent: true,
    opacity: 0.14,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const medallions: MedallionState[] = [];
  for (const spot of spots) {
    const [x, baseY, z] = spot.pos;
    const holder = new THREE.Group();
    holder.position.set(x, baseY, z);

    const haloMat = new THREE.MeshBasicMaterial({
      color: 0xfcd34d,
      transparent: true,
      opacity: 0.45,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const groundRing = new THREE.Mesh(groundHaloGeo, haloMat);
    groundRing.rotation.x = Math.PI / 2;
    groundRing.position.y = 0.05;
    holder.add(groundRing);

    const verticalHalo = new THREE.Mesh(verticalHaloGeo, beamMat);
    verticalHalo.position.y = 0.9;
    holder.add(verticalHalo);

    const spinner = new THREE.Group();
    spinner.position.y = 1.35;

    const outerRing = new THREE.Mesh(outerRingGeo, goldRingMat);
    spinner.add(outerRing);

    const innerRing = new THREE.Mesh(innerRingGeo, goldRingMat);
    innerRing.rotation.y = Math.PI / 2;
    spinner.add(innerRing);

    const gem = new THREE.Mesh(gemGeo, gemMat);
    spinner.add(gem);

    const topCrown = new THREE.Mesh(crownGeo, gemMat);
    topCrown.position.y = 0.64;
    spinner.add(topCrown);
    const botCrown = new THREE.Mesh(crownGeo, gemMat);
    botCrown.position.y = -0.64;
    spinner.add(botCrown);

    holder.add(spinner);
    group.add(holder);

    medallions.push({
      title: spot.title,
      x,
      baseY,
      z,
      holder,
      spinner,
      haloMat,
      collected: false,
    });
  }

  return medallions;
}

// =============================================================================
// EXPORTED ENTRY POINT
// =============================================================================
export function buildStudentLife(scene: THREE.Scene): StudentLifeHandle {
  const root = new THREE.Group();
  root.name = 'student_life_real_world';
  scene.add(root);

  const interactables: InteractableItem[] = [];

  buildOldMessFoodHub(root, interactables);
  const concert = buildOneirosStage(root, interactables);
  buildRealSubway(root);
  const sports = buildAllSportsAndPool(root, interactables);
  const medallions = buildGoldenMedallions(root);
  let medallionsFound = 0;

  const worldTarget = new THREE.Vector3();

  const update = (
    dt: number,
    elapsed: number,
    nightFactor: number,
    concertMode: boolean,
    playerPos: { x: number; y: number; z: number },
    onCollectMedallion?: (title: string, found: number, total: number) => void
  ) => {
    const nf = Math.max(0, Math.min(1, nightFactor));

    // Oneiros festival stage is ONLY shown & active when toggled via the HUD button!
    concert.group.visible = concertMode;
    concert.interactable.radius = concertMode ? 5.5 : -1;

    if (concertMode) {
      concert.screen.update(elapsed, true);
      for (const s of concert.spots) {
        const swayX = s.side * 12.5 + Math.sin(elapsed * 1.15 + s.phase) * 5.2;
        const swayY = (s.side === 0 ? 11.5 : 4.2) + Math.cos(elapsed * 0.805 + s.phase) * 2.4;
        s.target.position.set(swayX, swayY, 22);
        s.target.getWorldPosition(worldTarget);
        s.pivot.lookAt(worldTarget);

        const pulse = 0.78 + 0.22 * Math.sin(elapsed * 4.8 + s.phase);
        s.light.intensity = (14 + nf * 10) * pulse;
        s.coneMat.uniforms.uOpacity.value = Math.min(0.11, (0.08 + nf * 0.03) * pulse);
        const hue = ((elapsed * 0.1 + s.phase * 0.17) % 1 + 1) % 1;
        s.light.color.setHSL(hue, 0.85, 0.6);
        s.coneMat.uniforms.uColor.value.setHSL(hue, 0.85, 0.6);
      }
      concert.stageWash.intensity = 10 + 4 * Math.sin(elapsed * 4.0);
    } else {
      for (const s of concert.spots) {
        s.light.intensity = 0;
        s.coneMat.uniforms.uOpacity.value = 0;
      }
      concert.stageWash.intensity = 0;
    }

    sports.stadiumGlow.intensity = nf * 68;

    const shot = sports.shot;
    if (shot.active) {
      shot.t += dt;
      const p = shot.t / shot.duration;
      if (p <= 0.72) {
        const u = p / 0.72;
        sports.ball.position.set(
          THREE.MathUtils.lerp(shot.start.x, shot.hoop.x, u),
          THREE.MathUtils.lerp(shot.start.y, shot.hoop.y, u) + 4.0 * 2.1 * u * (1 - u),
          THREE.MathUtils.lerp(shot.start.z, shot.hoop.z, u)
        );
      } else if (p <= 1.0) {
        const u = (p - 0.72) / 0.28;
        sports.ball.position.set(
          shot.hoop.x,
          THREE.MathUtils.lerp(shot.hoop.y, 0.18, u * u),
          shot.hoop.z
        );
      } else {
        shot.active = false;
      }
      sports.ball.rotation.z -= dt * 7.5;
    } else {
      const bounce = Math.abs(Math.sin(elapsed * 3.8));
      sports.ball.position.set(shot.idlePos.x, 0.18 + bounce * 0.92, shot.idlePos.z);
      sports.ball.rotation.x += dt * 1.4;
    }

    for (let i = 0; i < medallions.length; i++) {
      const med = medallions[i];
      if (med.collected) continue;
      med.spinner.position.y = 1.35 + 0.2 * Math.sin(elapsed * 2.5 + i);
      med.spinner.rotation.y += dt * 1.8;
      med.haloMat.opacity = 0.34 + 0.16 * Math.sin(elapsed * 3.0 + i);

      if (onCollectMedallion) {
        const dx = playerPos.x - med.x;
        const dz = playerPos.z - med.z;
        if (dx * dx + dz * dz < 2.6 * 2.6 && Math.abs(playerPos.y - med.baseY) < 2.5) {
          med.collected = true;
          med.holder.visible = false;
          medallionsFound += 1;
          onCollectMedallion(med.title, medallionsFound, medallions.length);
        }
      }
    }
  };

  return { interactables, totalMedallions: medallions.length, update };
}
