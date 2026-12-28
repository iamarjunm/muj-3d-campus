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
  const glassRailMat = new THREE.MeshPhysicalMaterial({
    color: 0xdff2ff,
    roughness: 0.1,
    metalness: 0.08,
    transparent: true,
    opacity: 0.44,
    side: THREE.DoubleSide,
  });
  const stripedMarbleMat = new THREE.MeshStandardMaterial({
    map: createStripedMarbleTexture(),
    roughness: 0.24,
    metalness: 0.08,
  });

  const terraceY = STAIRS_TOP_Y; // 6.4m
  const oldMess = REAL_BUILDINGS.find((b) => b.id === 1162173991);
  const oldMessHeight = Math.max(oldMess?.height ?? 9.2, terraceY + 7.2); // 13.6m

  // Local frame aligned directly to Grand Staircase:
  // local +X = +t (East), local -Z = +s (North), local +Y = world Y (0 = ground!)
  const bw = new THREE.Group();
  bw.name = 'old_mess_complex';
  bw.position.set(STAIRS_START[0], 0, STAIRS_START[1]);
  bw.rotation.y = STAIRS_YAW;
  group.add(bw);

  // =========================================================================
  // 1A. OPEN ROOFTOP CONCOURSE (s ∈ [36.65, 78.0], t ∈ [-20.5, 24.5], y = 6.4)
  // =========================================================================
  const concS0 = 36.65;
  const concS1 = 78.0;
  const concLen = concS1 - concS0; // 41.35m
  const concMidZ = -(concS0 + concS1) * 0.5;
  const concTMin = -20.5;
  const concTMax = 24.5;
  const concW = concTMax - concTMin; // 45.0m
  const concMidX = (concTMin + concTMax) * 0.5; // +2.0m

  // Solid sandstone podium block supporting the elevated open-air concourse
  const concPodium = new THREE.Mesh(
    new THREE.BoxGeometry(concW, terraceY, concLen),
    m.sandstone
  );
  concPodium.position.set(concMidX, terraceY * 0.5, concMidZ);
  concPodium.receiveShadow = true;
  bw.add(concPodium);

  // Crisp paver deck surface flush at y = 6.4
  const concDeck = new THREE.Mesh(
    new THREE.BoxGeometry(concW, 0.06, concLen),
    m.paver
  );
  concDeck.position.set(concMidX, terraceY - 0.02, concMidZ);
  concDeck.receiveShadow = true;
  bw.add(concDeck);

  // Terracotta-red runner continuing from Grand Staircase straight to Dais & Overlook
  const runnerS = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.04, 9.4), m.sandstoneDark);
  runnerS.position.set(0, terraceY + 0.015, -41.35);
  runnerS.receiveShadow = true;
  bw.add(runnerS);
  const runnerN = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.04, 16.0), m.sandstoneDark);
  runnerN.position.set(0, terraceY + 0.015, -70.0);
  runnerN.receiveShadow = true;
  bw.add(runnerN);
  for (const bx of [-3.21, 3.21]) {
    const borderS = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.05, 9.4), m.whitePlaster);
    borderS.position.set(bx, terraceY + 0.02, -41.35);
    bw.add(borderS);
    const borderN = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.05, 16.0), m.whitePlaster);
    borderN.position.set(bx, terraceY + 0.02, -70.0);
    bw.add(borderN);
  }
  // Cross runner leading directly toward the North-East Roof-to-Ground Staircase (t=14..22)
  const crossRunner = new THREE.Mesh(new THREE.BoxGeometry(20.0, 0.04, 4.4), m.sandstoneDark);
  crossRunner.position.set(11.0, terraceY + 0.016, -74.0);
  crossRunner.receiveShadow = true;
  bw.add(crossRunner);

  // Central Raised Viewing Dais (s ∈ [48, 60], |t| <= 10, top y = 7.4) + 5 transition steps (s ∈ [46, 62], |t| <= 12)
  for (let i = 0; i < 5; i++) {
    const inset = i * 0.4;
    const stepW = 24.0 - inset * 2;
    const stepD = 16.0 - inset * 2;
    const stepTop = terraceY + (i + 1) * 0.2;
    const stepMesh = new THREE.Mesh(
      new THREE.BoxGeometry(stepW, 0.2, stepD),
      i === 4 ? m.sandstoneLight : i % 2 === 0 ? m.sandstone : m.whitePlaster
    );
    stepMesh.position.set(0, stepTop - 0.1, -54.0);
    stepMesh.receiveShadow = true;
    bw.add(stepMesh);
  }
  const daisSurface = new THREE.Mesh(new THREE.BoxGeometry(20.0, 0.05, 12.0), m.paver);
  daisSurface.position.set(0, 7.385, -54.0);
  daisSurface.receiveShadow = true;
  bw.add(daisSurface);
  for (const [ds, dt] of [
    [48.9, -9.1],
    [48.9, 9.1],
    [59.1, -9.1],
    [59.1, 9.1],
  ] as [number, number][]) {
    const bollard = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 0.72, 10), m.whitePlaster);
    bollard.position.set(dt, 7.76, -ds);
    bw.add(bollard);
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), m.stringLight);
    orb.position.set(dt, 8.2, -ds);
    bw.add(orb);
  }

  // Ornate Carved White Rajasthani Jali Perimeter Balustrades & exterior blind-arch articulation
  const jaliBalMat = new THREE.MeshStandardMaterial({
    map: createJaliBalustradeTexture(),
    alphaTest: 0.45,
    roughness: 0.78,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  for (const side of [-1, 1] as const) {
    const edgeX = side < 0 ? concTMin + 0.45 : concTMax - 0.45;
    const outerWallX = side < 0 ? concTMin : concTMax;

    // Cornice, carved jali lattice panel, & top coping rail along full concourse flank
    const curb = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.24, concLen), m.sandstoneDark);
    curb.position.set(edgeX, terraceY + 0.12, concMidZ);
    bw.add(curb);
    const jaliPanel = new THREE.Mesh(new THREE.PlaneGeometry(concLen, 0.86), jaliBalMat);
    jaliPanel.position.set(edgeX, terraceY + 0.67, concMidZ);
    jaliPanel.rotation.y = Math.PI / 2;
    bw.add(jaliPanel);
    const coping = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.18, concLen + 0.1), m.whitePlaster);
    coping.position.set(edgeX, terraceY + 1.14, concMidZ);
    bw.add(coping);
    for (let sz = concS0 + 0.4; sz <= concS1 - 0.2; sz += 5.1) {
      const pier = new THREE.Mesh(new THREE.BoxGeometry(0.56, 1.18, 0.56), m.whitePlaster);
      pier.position.set(edgeX, terraceY + 0.59, -sz);
      bw.add(pier);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.12, 0.7), m.sandstoneDark);
      cap.position.set(edgeX, terraceY + 1.24, -sz);
      bw.add(cap);
    }

    // Ground-level decorative blind pilasters & recessed windows along podium flank walls
    for (let sz = concS0 + 4.5; sz <= concS1 - 4.0; sz += 7.4) {
      const pil = new THREE.Mesh(new THREE.BoxGeometry(0.45, terraceY, 0.85), m.whitePlaster);
      pil.position.set(outerWallX + side * 0.18, terraceY * 0.5, -sz);
      bw.add(pil);
      if (sz + 3.7 <= concS1 - 2.0) {
        const win = buildRajasthaniSideWindow(2.0, 2.5, m.whitePlaster, m.glassFacade, m.darkMetal);
        win.position.set(outerWallX + side * 0.1, 2.2, -(sz + 3.7));
        win.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
        bw.add(win);
      }
    }

    // Solid flank wall collider (y = 0..8.4)
    addLocalWallSegment(concS0, outerWallX, concS1, outerWallX, 0.55, 0, 8.4, `Old Mess Concourse Flank ${side < 0 ? 'W' : 'E'}`);
  }
  // Short South corner return walls closing jog from academic.ts Grand Staircase balustrade (|t|=22.48)
  const jogW = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.25, 0.6), m.whitePlaster);
  jogW.position.set(-21.5, terraceY + 0.625, -concS0);
  bw.add(jogW);
  const jogE = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.25, 0.6), m.whitePlaster);
  jogE.position.set(23.5, terraceY + 0.625, -concS0);
  bw.add(jogE);
  addLocalWallSegment(concS0, -22.5, concS0, concTMin, 0.45, 0, 8.4, 'Old Mess Concourse SW Return');
  addLocalWallSegment(concS0, 22.5, concS0, concTMax, 0.45, 0, 8.4, 'Old Mess Concourse SE Return');

  // 3 White Rajasthani Chhatris crowning the elevated concourse (2 more sit on academic.ts terrace = 5 total!)
  const concChhatris: [number, number][] = [
    [54.0, -17.0],
    [54.0, 21.0],
    [73.5, -16.8],
  ];
  for (const [cs, ct] of concChhatris) {
    buildSmallChhatri(bw, ct, terraceY, -cs, 1.0, m);
    addLocalBoxCollider(cs, terraceY + 1.8, ct, 2.4, 3.6, 2.4, 'Old Mess Rooftop Chhatri');
  }

  // Full-width glass-railed overlook lip at s = 78.0, y = 6.4 — keeps Grand Staircase as a standalone open roof!
  const buildOverlookRail = (tA: number, tB: number) => {
    const len = tB - tA;
    const midX = (tA + tB) * 0.5;
    const curb = new THREE.Mesh(new THREE.BoxGeometry(len, 0.24, 0.36), m.whitePlaster);
    curb.position.set(midX, terraceY + 0.12, -78.0);
    bw.add(curb);
    const glass = new THREE.Mesh(new THREE.BoxGeometry(len - 0.1, 0.96, 0.08), glassRailMat);
    glass.position.set(midX, terraceY + 0.72, -78.0);
    bw.add(glass);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.08, 0.14), m.darkMetal);
    rail.position.set(midX, terraceY + 1.24, -78.0);
    bw.add(rail);
    const posts = Math.max(2, Math.ceil(len / 3.4) + 1);
    for (let i = 0; i < posts; i++) {
      const px = tA + (i / (posts - 1)) * len;
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.1, 0.08), m.darkMetal);
      post.position.set(px, terraceY + 0.7, -78.0);
      bw.add(post);
    }
  };
  buildOverlookRail(-20.5, 24.5);
  // Solid wall sealing the entire North rooftop face at s = 78.0 (podium below + glass railing above — NO connection to Old Mess!)
  addLocalWallSegment(78.0, -20.5, 78.0, 28.0, 0.4, 0, 8.4, 'Grand Terrace North Seal Wall');
  // Ground-level Old Mess opens cleanly on West & East (no flank masonry wall or east jog wall!)

  // =========================================================================
  // 1C. GROUND-LEVEL DOUBLE-HEIGHT OCHRE BREEZEWAY (y = 0, s ∈ [78, 124], t ∈ [-19, +28])
  // =========================================================================
  const bwTMin = -19.0;
  const bwTMax = 28.0;
  const bwW = bwTMax - bwTMin; // 47.0m
  const bwMidX = (bwTMin + bwTMax) * 0.5; // +4.5m
  const bwS0 = 78.0;
  const bwS1 = 124.0;
  const bwDepth = bwS1 - bwS0; // 46.0m
  const bwMidZ = -(bwS0 + bwS1) * 0.5; // -101.0m
  const rearZ = -123.0; // s = 123.0

  // Striped cream-and-gray marble floor at y = 0.02
  const marbleFloor = new THREE.Mesh(
    new THREE.BoxGeometry(bwW + 0.4, 0.06, bwDepth + 0.6),
    stripedMarbleMat
  );
  marbleFloor.position.set(bwMidX, -0.01, bwMidZ); // top surface strictly at y = 0.02
  marbleFloor.receiveShadow = true;
  bw.add(marbleFloor);

  // Subtle terracotta service walkway strip in front of the 5 food bays
  const serviceStrip = new THREE.Mesh(
    new THREE.BoxGeometry(bwW - 2.0, 0.03, 3.6),
    m.sandstoneDark
  );
  serviceStrip.position.set(bwMidX, 0.018, -119.2);
  serviceStrip.receiveShadow = true;
  bw.add(serviceStrip);

  // 4-part Walkable 1st-Floor Deck (y = 6.2..6.8) with EXACT open stairwell cutouts on Left & Right!
  // Left stairwell cutout: s ∈ [86, 102], t ∈ [-17.4, -14.2]
  // Right stairwell cutout: s ∈ [86, 102], t ∈ [23.2, 26.4]
  const f1Slabs: { x: number; w: number; z: number; d: number }[] = [
    { x: 4.5, w: 37.4, z: -101.1, d: 46.2 },    // Center deck: t ∈ [-14.2, 23.2], s ∈ [78, 124.2]
    { x: -16.7, w: 5.0, z: -113.1, d: 22.2 },   // North landing L: t ∈ [-19.2, -14.2], s ∈ [102, 124.2]
    { x: 25.7, w: 5.0, z: -113.1, d: 22.2 },    // North landing R: t ∈ [23.2, 28.2], s ∈ [102, 124.2]
    { x: -16.7, w: 5.0, z: -82.0, d: 8.0 },     // South apron L: t ∈ [-19.2, -14.2], s ∈ [78, 86]
    { x: 25.7, w: 5.0, z: -82.0, d: 8.0 },      // South apron R: t ∈ [23.2, 28.2], s ∈ [78, 86]
    { x: -18.3, w: 1.8, z: -94.0, d: 16.0 },    // Outer strip L: t ∈ [-19.2, -17.4], s ∈ [86, 102]
    { x: 27.3, w: 1.8, z: -94.0, d: 16.0 },     // Outer strip R: t ∈ [26.4, 28.2], s ∈ [86, 102]
  ];
  for (const sl of f1Slabs) {
    const slab = new THREE.Mesh(new THREE.BoxGeometry(sl.w, 0.6, sl.d), ochreMat);
    slab.position.set(sl.x, 6.5, sl.z);
    slab.castShadow = true;
    slab.receiveShadow = true;
    bw.add(slab);
  }
  // Subtle perimeter fascia trim rimming the y = 6.8 canopy
  const rimW = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.72, bwDepth + 0.4), m.sandstoneDark);
  rimW.position.set(-19.0, 7.16, bwMidZ);
  bw.add(rimW);
  const rimE = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.72, bwDepth + 0.4), m.sandstoneDark);
  rimE.position.set(28.0, 7.16, bwMidZ);
  bw.add(rimE);

  // Walkable Symmetric Left (t=-15.8) & Right (t=+24.8) Internal Staircases (s=86 -> 102, y=0 -> 6.8)
  const omSteps = 28;
  const omRun = 16.0;
  const omStepD = omRun / omSteps;
  const omStepH = 6.8 / omSteps;
  const omSlopeLen = Math.hypot(omRun, 6.8);
  const omSlopeAng = Math.atan2(6.8, omRun);
  for (const [stairLabel, sx] of [
    ['W', -15.8],
    ['E', 24.8],
  ] as [string, number][]) {
    for (let i = 0; i < omSteps; i++) {
      const topY = (i + 1) * omStepH;
      const sz = -(86.0 + (i + 0.5) * omStepD);
      const step = new THREE.Mesh(
        new THREE.BoxGeometry(3.15, topY, omStepD + 0.04),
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
      const rx = sx + side * 1.55;
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, omSlopeLen + 0.25), m.whitePlaster);
      rail.position.set(rx, 3.4 + 0.96, -94.0);
      rail.rotation.x = omSlopeAng;
      bw.add(rail);
      for (let p = 0; p <= 4; p++) {
        const f = p / 4;
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.0, 0.08), m.whitePlaster);
        post.position.set(rx, f * 6.8 + 0.48, -(86.0 + f * omRun));
        bw.add(post);
      }
      addLocalWallSegment(86.0, sx + side * 1.6, 102.0, sx + side * 1.6, 0.14, 0, 8.2, `Old Mess Stair Rail ${stairLabel}${side}`);
    }
    // 1st-floor stairwell drop guardrail across South edge (s = 86.0)
    const dropRail = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.05, 0.14), m.whitePlaster);
    dropRail.position.set(sx, 7.35, -86.0);
    bw.add(dropRail);
    addLocalWallSegment(86.0, sx - 1.6, 86.0, sx + 1.6, 0.14, 6.6, 8.4, `Old Mess Stairwell Guard ${stairLabel}`);
  }

  // Open-air outer support yellow columns along West (t = -18.2) & East (t = +27.2) sides — ZERO side walls!
  for (const fx of [-18.2, 27.2]) {
    for (const sz of [84.0, 98.0, 110.0, 121.5]) {
      const pCol = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 6.2, 14), ochreMat);
      pCol.position.set(fx, 3.1, -sz);
      pCol.castShadow = true;
      bw.add(pCol);
      const pBase = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.64, 0.34, 12), m.sandstoneLight);
      pBase.position.set(fx, 0.17, -sz);
      bw.add(pBase);
      addLocalBoxCollider(sz, 3.1, fx, 0.96, 6.2, 0.96, 'Old Mess Open Colonnade Pillar');
    }
  }

  // 2nd-Floor Open Dining / Gallery Level (y = 6.8 .. 11.4) matching real 2-story Old Mess!
  const f2Roof = new THREE.Mesh(new THREE.BoxGeometry(bwW + 0.6, 0.55, bwDepth + 0.6), ochreMat);
  f2Roof.position.set(bwMidX, 11.35, bwMidZ);
  f2Roof.castShadow = false;
  f2Roof.receiveShadow = true;
  bw.add(f2Roof);
  const f2Fascia = new THREE.Mesh(new THREE.BoxGeometry(bwW + 0.9, 0.24, bwDepth + 0.9), m.whitePlaster);
  f2Fascia.position.set(bwMidX, 11.72, bwMidZ);
  bw.add(f2Fascia);
  // Upper-floor yellow colonnade columns + white safety railing along all 3 open sides
  for (const fx of [-18.2, 27.2]) {
    for (const sz of [84.0, 98.0, 110.0, 121.5]) {
      const uCol = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.42, 4.3, 12), ochreMat);
      uCol.position.set(fx, 8.95, -sz);
      bw.add(uCol);
    }
    const uRail = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.05, bwDepth - 0.8), m.whitePlaster);
    uRail.position.set(fx, 7.35, bwMidZ);
    bw.add(uRail);
  }
  const f2FrontRail = new THREE.Mesh(new THREE.BoxGeometry(bwW - 0.8, 1.05, 0.18), m.whitePlaster);
  f2FrontRail.position.set(bwMidX, 7.35, -78.4);
  bw.add(f2FrontRail);
  // Solid 1st-floor perimeter safety railing colliders (minY=6.6, maxY=8.4)
  addLocalWallSegment(78.0, -18.2, 122.0, -18.2, 0.22, 6.6, 8.4, 'Old Mess 1F Rail W');
  addLocalWallSegment(78.0, 27.2, 122.0, 27.2, 0.22, 6.6, 8.4, 'Old Mess 1F Rail E');
  addLocalWallSegment(78.4, -18.2, 78.4, 27.2, 0.22, 6.6, 8.4, 'Old Mess 1F Rail S');

  // Tall smooth yellow cylindrical columns (y = 0..6.2) with slim box collider on EVERY column!
  const colRowsS = [98.0, 110.0];
  const colColsT = [-12.0, -3.5, 5.0, 13.8, 22.2];
  for (const cs of colRowsS) {
    for (const ct of colColsT) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.5, 6.2, 16), ochreMat);
      col.position.set(ct, 3.1, -cs);
      col.castShadow = true;
      bw.add(col);
      const colBase = new THREE.Mesh(new THREE.CylinderGeometry(0.64, 0.72, 0.36, 12), m.sandstoneLight);
      colBase.position.set(ct, 0.18, -cs);
      bw.add(colBase);
      const colCap = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.5, 0.34, 12), m.sandstoneLight);
      colCap.position.set(ct, 6.02, -cs);
      bw.add(colCap);

      addLocalBoxCollider(cs, 3.1, ct, 1.0, 6.2, 1.0, 'Old Mess Breezeway Column');
    }

    // Warm string lights slung cleanly between adjacent yellow columns
    for (let i = 0; i < colColsT.length - 1; i++) {
      addStringLightStrand(
        bw,
        new THREE.Vector3(colColsT[i], 5.45, -cs),
        new THREE.Vector3(colColsT[i + 1], 5.45, -cs),
        0.38,
        8,
        m.darkMetal,
        m.stringLight
      );
    }
  }

  // Recessed round ceiling LED downlights across the double-height ochre soffit
  const dlDiscGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.06, 12);
  const dlTrimGeo = new THREE.CylinderGeometry(0.31, 0.31, 0.04, 12);
  const addCeilLight = (lx: number, lz: number) => {
    const trim = new THREE.Mesh(dlTrimGeo, m.darkMetal);
    trim.position.set(lx, 6.2, lz);
    bw.add(trim);
    const dl = new THREE.Mesh(dlDiscGeo, m.fluorescent);
    dl.position.set(lx, 6.18, lz);
    bw.add(dl);
  };
  for (const sz of [84, 92, 100, 108, 116]) {
    for (const tx of [-13, -5, 3, 11]) addCeilLight(tx, -sz);
    if (sz >= 96) {
      for (const tx of [18, 25]) addCeilLight(tx, -sz);
    } else {
      addCeilLight(25, -sz);
    }
  }

  // Subtle warm point lights illuminating the ground-level ochre breezeway
  for (const [lt, ls] of [
    [-7.5, 96.0],
    [4.5, 113.5],
    [18.0, 104.0],
  ] as [number, number][]) {
    const pt = new THREE.PointLight(0xffcf88, 16, 36, 1.35);
    pt.position.set(lt, 5.2, -ls);
    bw.add(pt);
  }

  // =========================================================================
  // 1D. 5 FLUSH RECESSED FOOD BAYS AT GROUND LEVEL (s = 123.0)
  // =========================================================================
  const rearFullBack = new THREE.Mesh(new THREE.BoxGeometry(bwW + 0.8, oldMessHeight, 1.1), ochreMat);
  rearFullBack.position.set(bwMidX, oldMessHeight * 0.5, rearZ - 0.5);
  rearFullBack.receiveShadow = true;
  bw.add(rearFullBack);

  // Rear North Old Mess OSM wing strictly behind s >= 123.0 (never cuts across breezeway or rooftop!)
  if (oldMess) {
    const [rearSwX, rearSwZ] = stairToWorld(123.0, -19.2);
    const [rearSeX, rearSeZ] = stairToWorld(123.0, 28.8);
    const solidRearVisualPoly: [number, number][] = [
      [-11.1, -45.4],
      [16.3, -56.5],
      [33.9, -62.8],
      [rearSeX, rearSeZ],
      [rearSwX, rearSwZ],
    ];
    const wallMat = m.sandstone.clone();
    wallMat.side = THREE.DoubleSide;
    const rearBlock = createExtrudedPolygonMesh(
      solidRearVisualPoly,
      oldMessHeight,
      wallMat,
      m.sandstoneLight,
      {
        baseY: 0,
        chajjaMat: m.sandstoneDark,
        parapetMat: m.sandstoneDark,
        plinthMat: m.sandstoneDark,
        plinthHeight: 0.75,
        floorCount: 3,
        chajjaOverhang: 0.85,
        castShadow: true,
        receiveShadow: true,
        uvScaleU: 16,
        uvScaleV: 8,
        skipWallIndices: new Set([3]),
      }
    );
    group.add(rearBlock);

    // Polygon collider starts strictly behind s >= 122.5!
    const [coreSwX, coreSwZ] = stairToWorld(122.5, -19.2);
    const [coreSeX, coreSeZ] = stairToWorld(122.5, 28.8);
    const solidCorePoly: [number, number][] = [
      [-11.1, -45.4],
      [16.3, -56.5],
      [33.9, -62.8],
      [coreSeX, coreSeZ],
      [coreSwX, coreSwZ],
    ];
    addPolygonCollider(solidCorePoly, 0, oldMessHeight, 'Old Mess North Core Block');

    // Crowning rooftop Rajasthani chhatri on the rear block (s = 126.0, t = 4.5)
    buildSmallChhatri(bw, 4.5, oldMessHeight, -126.0, 1.35, m);

    // Grand rooftop-facing South signage perched cleanly above the 2nd-floor fascia (y = 12.85)!
    const heroSignFrame = new THREE.Mesh(new THREE.BoxGeometry(21.4, 2.3, 0.28), m.darkMetal);
    heroSignFrame.position.set(4.45, 12.85, rearZ + 0.42);
    bw.add(heroSignFrame);
    const heroSign = new THREE.Mesh(
      new THREE.PlaneGeometry(20.8, 1.98),
      makeGlowSign(
        'OLD MESS • FOOD COURT',
        'GROUND: NESCAFÉ & CCD • 1ST FLOOR: FOOD COURT',
        '#4a1d0b',
        '#fff3d6',
        '#fb923c',
        1024,
        160,
        0.8
      )
    );
    heroSign.position.set(4.45, 12.85, rearZ + 0.58);
    bw.add(heroSign);
  }

  // Horizontal white upper band & gallery windows above the 5 ground-level shop bays
  const band = new THREE.Mesh(new THREE.BoxGeometry(bwW, 0.32, 1.8), m.whitePlaster);
  band.position.set(bwMidX, 3.82, rearZ + 0.85);
  bw.add(band);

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

  // GROUND FLOOR (y = 0): ONLY 2 flagship shops — NESCAFÉ & CAFÉ COFFEE DAY!
  const groundShopSpecs: MessShopSpec[] = [
    {
      x: -1.8,
      title: 'NESCAFÉ',
      subtitle: 'COLD COFFEE • MAGGI • FRAPPÉ',
      bg: '#7f1d1d',
      fg: '#fef3c7',
      accent: '#facc15',
      awningColor: 0xb91c1c,
    },
    {
      x: 10.8,
      title: 'CAFÉ COFFEE DAY',
      subtitle: 'ESPRESSO • CAPPUCCINO • SANDWICHES',
      bg: '#4c1d95',
      fg: '#f5f3ff',
      accent: '#c084fc',
      awningColor: 0x6d28d9,
    },
  ];
  for (const px of [-7.5, 4.5, 16.5]) {
    const pil = new THREE.Mesh(new THREE.BoxGeometry(1.2, 3.8, 1.85), ochreMat);
    pil.position.set(px, 1.9, rearZ + 0.85);
    pil.receiveShadow = true;
    bw.add(pil);
    const pilBase = new THREE.Mesh(new THREE.BoxGeometry(1.34, 0.28, 2.0), m.sandstoneLight);
    pilBase.position.set(px, 0.14, rearZ + 0.85);
    bw.add(pilBase);
  }
  for (const s of groundShopSpecs) {
    buildShopBay(s, 0, 10.2);
  }

  // 1ST FLOOR (y = 6.8): 5 upper food court shops!
  const upperShopSpecs: MessShopSpec[] = [
    {
      x: -12.55,
      title: 'STATIONERY & XEROX',
      subtitle: 'PRINTS • BINDING • LAB MANUALS',
      bg: '#1e3a8a',
      fg: '#eff6ff',
      accent: '#60a5fa',
      awningColor: 0x2563eb,
    },
    {
      x: -4.05,
      title: 'CHAAT & MAGGI',
      subtitle: 'PANI PURI • SAMOSA • TADKA',
      bg: '#713f12',
      fg: '#fef9c3',
      accent: '#fbbf24',
      awningColor: 0xeab308,
    },
    {
      x: 4.45,
      title: 'TEA POST',
      subtitle: 'KULHAD CHAI • BUN MASKA',
      bg: '#4a1d0b',
      fg: '#fff3d6',
      accent: '#fb923c',
      awningColor: 0xd96b27,
    },
    {
      x: 12.95,
      title: 'AMUL PARLOUR',
      subtitle: 'SUNDAES • SHAKES • DAIRY',
      bg: '#991b1b',
      fg: '#ffffff',
      accent: '#fde68a',
      awningColor: 0xe11d48,
    },
    {
      x: 21.45,
      title: 'JUICE & SHAKES',
      subtitle: 'FRESH JUICE • MOCKTAILS',
      bg: '#065f46',
      fg: '#ecfdf5',
      accent: '#34d399',
      awningColor: 0x059669,
    },
  ];
  for (const px of [-16.8, -8.3, 0.2, 8.7, 17.2, 25.7]) {
    const pil = new THREE.Mesh(new THREE.BoxGeometry(1.1, 3.8, 1.8), ochreMat);
    pil.position.set(px, 6.8 + 1.9, rearZ + 0.85);
    bw.add(pil);
  }
  for (const s of upperShopSpecs) {
    buildShopBay(s, 6.8, 7.3);
  }

  // Solid wall collider sealing rear counter wall across BOTH Ground & 1st floor at s = 121.2!
  addLocalWallSegment(121.2, bwTMin, 121.2, bwTMax, 0.45, 0, 11.8, 'Old Mess Rear Shop Counter Wall');

  // --- Long Dining Tables (with slim box colliders!) & INSTANCED Red Molded Chairs at y = 0 ---
  const redChairMat = new THREE.MeshStandardMaterial({ color: 0xc92534, roughness: 0.42, metalness: 0.05 });
  const chairBackGeo = new THREE.BoxGeometry(0.42, 0.42, 0.07);
  const chairSeatGeo = new THREE.BoxGeometry(0.44, 0.06, 0.42);
  const chairLegGeo = new THREE.BoxGeometry(0.045, 0.44, 0.045);

  const tablePlacements: [number, number, number][] = [
    // Ground-floor dining hall row (s = 104, between columns at s=98 & s=110)
    [104.0, -12.2, 0],
    [104.0, -5.2, 0],
    [104.0, 3.0, 0],
    [104.0, 9.6, 0],
    // Ground-floor South dining row (s = 87)
    [87.0, -11.8, 0],
    [87.0, -4.5, 0],
    [87.0, 3.2, 0],
    // 1st-floor upper food court dining tables (y = 6.8)
    [109.0, -10.0, 6.8],
    [109.0, -2.0, 6.8],
    [109.0, 6.0, 6.8],
    [109.0, 14.0, 6.8],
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

    // Tight 3-cube box collider hugging the rotated table along its local X axis
    for (const dx of [-1.15, 0, 1.15]) {
      addLocalBoxCollider(ts, ty + 0.44, tx + dx, 0.95, 0.88, 0.95, ty > 1 ? 'Old Mess Upper Dining Table' : 'Old Mess Dining Table');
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

  // Interactable right in front of ground-level NESCAFÉ / CCD (y = 0)!
  const [teaX, teaZ] = stairToWorld(118.8, 4.5);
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
