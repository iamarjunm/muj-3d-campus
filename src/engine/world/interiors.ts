import * as THREE from 'three';
import type { InteractableItem } from '@/types/campus';
import { getMaterials } from '@/engine/core/materials';
import {
  createBlueDoveColumnTexture,
  createPeacockMuralTexture,
  createSignTexture,
  createWarliColumnTexture,
  createWarliMedallionTexture,
} from '@/engine/core/textures';
import {
  addBoxCollider,
  addWallSegment,
  clearInteriorZones,
  registerInteriorPolyZone,
  registerInteriorZone,
} from '@/engine/core/terrain';
import { buildSolidWall, buildSolidWallWithDoorway } from '@/engine/data/geometryHelpers';
import { REAL_BUILDINGS } from '@/engine/data/mujRealMap';

export interface InteriorsHandle {
  interactables: InteractableItem[];
}

interface OrientedFrame {
  cx: number;
  cz: number;
  y: number;
  rotY: number;
  cos: number;
  sin: number;
}

function makeOrientedFrame(cx: number, cz: number, y: number, rotY: number): OrientedFrame {
  return { cx, cz, y, rotY, cos: Math.cos(rotY), sin: Math.sin(rotY) };
}

function toWorld(frame: OrientedFrame, lx: number, lz: number): [number, number] {
  return [
    frame.cx + lx * frame.cos + lz * frame.sin,
    frame.cz - lx * frame.sin + lz * frame.cos,
  ];
}

function addOrientedWallSegment(
  frame: OrientedFrame,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  halfThick: number,
  sy: number,
  label: string,
  baseLocalY = 0
): void {
  const [wax, waz] = toWorld(frame, ax, az);
  const [wbx, wbz] = toWorld(frame, bx, bz);
  addWallSegment(wax, waz, wbx, wbz, halfThick, frame.y + baseLocalY, frame.y + baseLocalY + sy, label);
}

function addOrientedCollider(
  frame: OrientedFrame,
  lx: number,
  lz: number,
  sx: number,
  sy: number,
  sz: number,
  label: string,
  baseLocalY = 0
): void {
  if (sx >= sz) {
    const halfThick = sz * 0.5;
    const halfRun = Math.max(0, (sx - sz) * 0.5);
    addOrientedWallSegment(frame, lx - halfRun, lz, lx + halfRun, lz, halfThick, sy, label, baseLocalY);
  } else {
    const halfThick = sx * 0.5;
    const halfRun = Math.max(0, (sz - sx) * 0.5);
    addOrientedWallSegment(frame, lx, lz - halfRun, lx, lz + halfRun, halfThick, sy, label, baseLocalY);
  }
}

function createPolygonSlab(
  poly: readonly [number, number][],
  thickness: number,
  bottomY: number,
  uvScale: number,
  mat: THREE.Material
): THREE.Mesh {
  const shape = new THREE.Shape();
  shape.moveTo(poly[0][0], -poly[0][1]);
  for (let i = 1; i < poly.length; i++) {
    shape.lineTo(poly[i][0], -poly[i][1]);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
  const uv = geo.attributes.uv;
  if (uv) {
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, uv.getX(i) * uvScale, uv.getY(i) * uvScale);
    }
    uv.needsUpdate = true;
  }
  geo.rotateX(-Math.PI * 0.5);

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = bottomY;
  mesh.receiveShadow = true;
  return mesh;
}

function createTileFloorTexture(
  colorA: string,
  colorB: string,
  grout: string,
  repeatX: number,
  repeatY: number
): THREE.CanvasTexture {
  const s = 512;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const tiles = 4;
  const t = s / tiles;
  for (let r = 0; r < tiles; r++) {
    for (let col = 0; col < tiles; col++) {
      ctx.fillStyle = (r + col) % 2 === 0 ? colorA : colorB;
      ctx.fillRect(col * t, r * t, t, t);
    }
  }
  ctx.strokeStyle = grout;
  ctx.lineWidth = 3;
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
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface DiningChairSpec {
  x: number;
  z: number;
  rotY: number;
  colorHex: number;
}

function addInstancedDiningChairs(
  parent: THREE.Object3D,
  specs: readonly DiningChairSpec[],
  legMat: THREE.Material
): void {
  if (specs.length === 0) return;

  const plasticMat = new THREE.MeshStandardMaterial({ roughness: 0.44, metalness: 0.04 });
  const seatGeo = new THREE.BoxGeometry(0.42, 0.045, 0.4);
  const backGeo = new THREE.BoxGeometry(0.4, 0.38, 0.04);
  const legGeo = new THREE.CylinderGeometry(0.018, 0.016, 0.44, 6);

  const seatInst = new THREE.InstancedMesh(seatGeo, plasticMat, specs.length);
  const backInst = new THREE.InstancedMesh(backGeo, plasticMat, specs.length);
  const legInst = new THREE.InstancedMesh(legGeo, legMat, specs.length * 4);

  const baseObj = new THREE.Object3D();
  const partObj = new THREE.Object3D();
  const worldMat = new THREE.Matrix4();
  const tmpColor = new THREE.Color();
  const legOffsets: readonly [number, number][] = [
    [-0.17, -0.16],
    [0.17, -0.16],
    [-0.17, 0.16],
    [0.17, 0.16],
  ];

  for (let i = 0; i < specs.length; i++) {
    const sp = specs[i];
    baseObj.position.set(sp.x, 0, sp.z);
    baseObj.rotation.set(0, sp.rotY, 0);
    baseObj.scale.set(1, 1, 1);
    baseObj.updateMatrix();

    tmpColor.setHex(sp.colorHex);

    partObj.position.set(0, 0.45, 0);
    partObj.rotation.set(0, 0, 0);
    partObj.scale.set(1, 1, 1);
    partObj.updateMatrix();
    worldMat.multiplyMatrices(baseObj.matrix, partObj.matrix);
    seatInst.setMatrixAt(i, worldMat);
    seatInst.setColorAt(i, tmpColor);

    partObj.position.set(0, 0.67, -0.185);
    partObj.rotation.set(-0.1, 0, 0);
    partObj.updateMatrix();
    worldMat.multiplyMatrices(baseObj.matrix, partObj.matrix);
    backInst.setMatrixAt(i, worldMat);
    backInst.setColorAt(i, tmpColor);

    for (let l = 0; l < 4; l++) {
      partObj.position.set(legOffsets[l][0], 0.22, legOffsets[l][1]);
      partObj.rotation.set(0, 0, 0);
      partObj.updateMatrix();
      worldMat.multiplyMatrices(baseObj.matrix, partObj.matrix);
      legInst.setMatrixAt(i * 4 + l, worldMat);
    }
  }

  seatInst.instanceMatrix.needsUpdate = true;
  if (seatInst.instanceColor) seatInst.instanceColor.needsUpdate = true;
  backInst.instanceMatrix.needsUpdate = true;
  if (backInst.instanceColor) backInst.instanceColor.needsUpdate = true;
  legInst.instanceMatrix.needsUpdate = true;

  parent.add(seatInst, backInst, legInst);
}

function addSignBoard(
  parent: THREE.Object3D,
  title: string,
  subtitle: string,
  width: number,
  height: number,
  x: number,
  y: number,
  z: number,
  rotY: number,
  opts?: { bg?: string; fg?: string; accent?: string; doubleSided?: boolean; glow?: boolean }
): THREE.Mesh {
  const tex = createSignTexture(title, subtitle, {
    bg: opts?.bg ?? '#1f1512',
    fg: opts?.fg ?? '#fff0d4',
    accent: opts?.accent ?? '#f59e0b',
    width: 640,
    height: 170,
  });
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.42,
    metalness: 0.08,
    emissive: opts?.glow ? new THREE.Color(0xffe0b2) : new THREE.Color(0x281c14),
    emissiveMap: tex,
    emissiveIntensity: opts?.glow ? 0.55 : 0.22,
    side: opts?.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat);
  mesh.position.set(x, y, z);
  mesh.rotation.y = rotY;
  parent.add(mesh);
  return mesh;
}

function addCeilingFan(parent: THREE.Object3D, x: number, y: number, z: number, darkMat: THREE.Material): void {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.36, 6), darkMat);
  rod.position.y = -0.18;
  g.add(rod);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.1, 12), darkMat);
  hub.position.y = -0.38;
  g.add(hub);
  for (let i = 0; i < 3; i++) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.025, 0.12), darkMat);
    const ang = (i * Math.PI * 2) / 3;
    blade.position.set(Math.cos(ang) * 0.4, -0.38, Math.sin(ang) * 0.4);
    blade.rotation.y = -ang;
    g.add(blade);
  }
  parent.add(g);
}

function addFloorSlab(
  parent: THREE.Object3D,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  topY: number,
  mat: THREE.Material
): THREE.Mesh {
  const sx = maxX - minX;
  const sz = maxZ - minZ;
  const thickness = 0.16;
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, thickness, sz), mat);
  mesh.position.set((minX + maxX) * 0.5, topY - thickness * 0.5, (minZ + maxZ) * 0.5);
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function addCeilingSlab(
  parent: THREE.Object3D,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  bottomY: number,
  mat: THREE.Material
): THREE.Mesh {
  const sx = maxX - minX;
  const sz = maxZ - minZ;
  const thickness = 0.2;
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, thickness, sz), mat);
  mesh.position.set((minX + maxX) * 0.5, bottomY + thickness * 0.5, (minZ + maxZ) * 0.5);
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function addOfficeChair(
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  rotY: number,
  seatMat: THREE.Material,
  metalMat: THREE.Material
): void {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = rotY;
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.06, 0.44), seatMat);
  seat.position.y = 0.46;
  g.add(seat);
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.48, 0.05), seatMat);
  back.position.set(0, 0.72, -0.2);
  g.add(back);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.42, 6), metalMat);
  stem.position.y = 0.22;
  g.add(stem);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.26, 0.04, 8), metalMat);
  base.position.y = 0.02;
  g.add(base);
  parent.add(g);
}

function addSplitAC(
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  rotY: number,
  whiteMat: THREE.Material,
  darkMat: THREE.Material
): void {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = rotY;
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.3, 0.22), whiteMat);
  g.add(body);
  const vent = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.06, 0.04), darkMat);
  vent.position.set(0, -0.09, 0.11);
  g.add(vent);
  parent.add(g);
}

function addHostelBed(
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  rotY: number,
  mapleMat: THREE.Material,
  mattressMat: THREE.Material,
  blanketMat: THREE.Material,
  pillowMat: THREE.Material
): void {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = rotY;

  const frame = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.34, 2.08), mapleMat);
  frame.position.y = 0.22;
  g.add(frame);

  const headboard = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.92, 0.08), mapleMat);
  headboard.position.set(0, 0.48, -1.02);
  g.add(headboard);

  const mattress = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.16, 1.98), mattressMat);
  mattress.position.y = 0.46;
  g.add(mattress);

  const blanket = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.07, 1.25), blanketMat);
  blanket.position.set(0, 0.56, 0.32);
  g.add(blanket);

  const pillow = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.13, 0.38), pillowMat);
  pillow.position.set(0, 0.59, -0.74);
  g.add(pillow);

  parent.add(g);
}

function addWardrobe(
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  rotY: number,
  mapleMat: THREE.Material,
  darkMat: THREE.Material,
  label: string
): void {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = rotY;
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.15, 2.15, 0.6), mapleMat);
  body.position.y = 1.075;
  g.add(body);
  const loft = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.58, 0.6), mapleMat);
  loft.position.y = 2.46;
  g.add(loft);
  const seam = new THREE.Mesh(new THREE.BoxGeometry(0.02, 2.1, 0.62), darkMat);
  seam.position.y = 1.075;
  g.add(seam);
  const handleL = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.22, 0.04), darkMat);
  handleL.position.set(-0.08, 1.12, 0.32);
  const handleR = handleL.clone();
  handleR.position.x = 0.08;
  g.add(handleL, handleR);
  parent.add(g);

  const isRot = Math.abs(Math.sin(rotY)) > 0.5;
  addBoxCollider(x, y + 1.35, z, isRot ? 0.66 : 1.18, 2.7, isRot ? 1.18 : 0.66, label);
}

function addGrilledWindow(
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  rotY: number,
  width: number,
  height: number,
  frameMat: THREE.Material
): void {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = rotY;
  const skyMat = new THREE.MeshStandardMaterial({
    color: 0xd9f2ff,
    emissive: new THREE.Color(0xbfe8ff),
    emissiveIntensity: 0.72,
    roughness: 0.15,
  });
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(width, height), skyMat);
  g.add(glass);

  const top = new THREE.Mesh(new THREE.BoxGeometry(width + 0.14, 0.08, 0.12), frameMat);
  top.position.y = height * 0.5;
  const bot = top.clone();
  bot.position.y = -height * 0.5;
  const left = new THREE.Mesh(new THREE.BoxGeometry(0.08, height, 0.12), frameMat);
  left.position.x = -width * 0.5;
  const right = left.clone();
  right.position.x = width * 0.5;
  const mid = left.clone();
  mid.position.x = 0;
  g.add(top, bot, left, right, mid);

  // Horizontal aluminum safety grille bars
  const bars = 4;
  for (let i = 1; i <= bars; i++) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(width, 0.025, 0.03), frameMat);
    bar.position.set(0, -height * 0.5 + (height / (bars + 1)) * i, 0.06);
    g.add(bar);
  }
  parent.add(g);
}

function addAttachedWashroom(
  parent: THREE.Object3D,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  baseY: number,
  height: number,
  doorCenterRatio: number,
  labelPrefix: string
): void {
  const m = getMaterials();
  const tileMat = new THREE.MeshStandardMaterial({
    color: 0xf4f6f7,
    roughness: 0.35,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xd4dbe3,
    roughness: 0.18,
    metalness: 0.88,
  });
  const ceramicMat = new THREE.MeshStandardMaterial({
    color: 0xfbfcfd,
    roughness: 0.22,
    metalness: 0.06,
  });
  const mirrorMat = new THREE.MeshStandardMaterial({
    color: 0xcfe8f7,
    roughness: 0.08,
    metalness: 0.9,
  });

  // Slightly raised ceramic floor tint
  addFloorSlab(parent, minX, maxX, minZ, maxZ, baseY + 0.015, tileMat);

  // Interior partition walls (East wall & North wall facing inside room)
  buildSolidWallWithDoorway(
    parent,
    minX,
    minZ,
    maxX,
    minZ,
    baseY,
    height,
    0.16,
    doorCenterRatio,
    1.45,
    2.25,
    tileMat,
    m.wood,
    `${labelPrefix} Washroom Door`
  );
  buildSolidWall(parent, maxX, minZ, maxX, maxZ, baseY, height, 0.16, tileMat, `${labelPrefix} Washroom Partition`);

  // Dark-brown granite vanity counter along West wall
  const counterX = minX + 0.42;
  const counterZ = minZ + 1.5;
  const counter = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.84, 1.5), m.graniteDark);
  counter.position.set(counterX, baseY + 0.42, counterZ);
  parent.add(counter);
  addBoxCollider(counterX, baseY + 0.42, counterZ, 0.66, 0.86, 1.52, `${labelPrefix} Vanity`);

  // White ceramic round vessel washbasin + chrome tap
  const basin = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.16, 0.14, 16), ceramicMat);
  basin.position.set(counterX, baseY + 0.91, counterZ);
  parent.add(basin);
  const tap = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.22, 8), chromeMat);
  tap.position.set(counterX - 0.18, baseY + 0.95, counterZ);
  const spout = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.025, 0.03), chromeMat);
  spout.position.set(counterX - 0.1, baseY + 1.05, counterZ);
  parent.add(tap, spout);

  // Frameless mirror + horizontal LED tube light
  const mirror = new THREE.Mesh(new THREE.PlaneGeometry(1.18, 0.86), mirrorMat);
  mirror.position.set(minX + 0.18, baseY + 1.62, counterZ);
  mirror.rotation.y = Math.PI * 0.5;
  const tube = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.96), m.fluorescent);
  tube.position.set(minX + 0.2, baseY + 2.15, counterZ);
  parent.add(mirror, tube);

  // Western toilet
  const wcX = maxX - 0.9;
  const wcZ = maxZ - 0.65;
  const tank = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.52, 0.2), ceramicMat);
  tank.position.set(wcX, baseY + 0.64, maxZ - 0.35);
  const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.16, 0.42, 12), ceramicMat);
  bowl.position.set(wcX, baseY + 0.21, wcZ);
  parent.add(tank, bowl);
  addBoxCollider(wcX, baseY + 0.42, wcZ, 0.5, 0.85, 0.85, `${labelPrefix} Toilet`);

  // Overhead showerhead & pipe on South-West corner
  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.35, 8), chromeMat);
  pipe.position.set(minX + 0.4, baseY + 1.45, maxZ - 0.6);
  const head = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.04, 0.06, 12), chromeMat);
  head.position.set(minX + 0.56, baseY + 2.1, maxZ - 0.6);
  parent.add(pipe, head);

  // Frosted vent window
  const vent = new THREE.Mesh(
    new THREE.PlaneGeometry(0.85, 0.42),
    new THREE.MeshStandardMaterial({
      color: 0xdff1f8,
      emissive: new THREE.Color(0xc5e6f4),
      emissiveIntensity: 0.5,
      roughness: 0.55,
    })
  );
  vent.position.set(minX + 0.17, baseY + 2.55, maxZ - 0.95);
  vent.rotation.y = Math.PI * 0.5;
  parent.add(vent);
}

export function buildWalkableInteriors(scene: THREE.Scene): InteriorsHandle {
  clearInteriorZones();
  const m = getMaterials();
  const root = new THREE.Group();
  root.name = 'WalkableInteriors';
  scene.add(root);

  const interactables: InteractableItem[] = [];

  const yellowSoffitMat = new THREE.MeshStandardMaterial({
    color: 0xe5a620,
    roughness: 0.45,
    metalness: 0.12,
    side: THREE.DoubleSide,
  });
  const blackChairMat = new THREE.MeshStandardMaterial({ color: 0x1e2229, roughness: 0.65 });
  const grayMeshMat = new THREE.MeshStandardMaterial({ color: 0x5d6470, roughness: 0.72 });
  const orangeChairMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.52 });
  const yellowChairMat = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.5 });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0xd1d5db, roughness: 0.28, metalness: 0.85 });
  const mattressMat = new THREE.MeshStandardMaterial({ color: 0xe8edf3, roughness: 0.86 });
  const blanketMat = new THREE.MeshStandardMaterial({ color: 0x2e6496, roughness: 0.82 });
  const pillowMat = new THREE.MeshStandardMaterial({ color: 0xf7f9fc, roughness: 0.8 });

  // =========================================================================
  // 1. DOME BUILDING ATRIUM & CAFE COURT (92, 1.2, 152) — DOUBLE-HEIGHT 9.2m
  //    Walkable 22-step Grand Marble Staircase + 2nd-Floor Circular Balcony (y=5.45)
  //    (No full-box registerInteriorZone here so terrain.ts step #4 handles the
  //    staircase slope & 2nd-floor balcony elevation; getZoneName covers the rotunda.)
  // =========================================================================
  {
    const minX = 74;
    const maxX = 110;
    const minZ = 134;
    const maxZ = 170;
    const cx0 = 92;
    const cz0 = 152;
    const y = 1.2;
    const h = 9.2;
    const balconyY = 5.45;
    const slabThick = 0.32;
    const holeR = 8.2;

    const g = new THREE.Group();
    g.name = 'DomeAtriumInterior';
    addFloorSlab(g, minX, maxX, minZ, maxZ, y, m.marble);
    addCeilingSlab(g, minX, maxX, minZ, maxZ, y + h, m.creamCeiling);

    // Local atrium materials
    const maroonGraniteMat = new THREE.MeshStandardMaterial({
      color: 0x4b151b,
      roughness: 0.24,
      metalness: 0.12,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      side: THREE.DoubleSide,
    });
    const creamMarbleMat = new THREE.MeshStandardMaterial({
      color: 0xf0e4cf,
      roughness: 0.22,
      metalness: 0.08,
    });
    const atriumGlassMat = new THREE.MeshStandardMaterial({
      color: 0xdff2fa,
      transparent: true,
      opacity: 0.3,
      roughness: 0.1,
      metalness: 0.25,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const darkWoodRailMat = new THREE.MeshStandardMaterial({
      color: 0x3b2316,
      roughness: 0.42,
      metalness: 0.08,
    });
    const brassTrimMat = new THREE.MeshStandardMaterial({
      color: 0xd4a238,
      roughness: 0.26,
      metalness: 0.78,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      side: THREE.DoubleSide,
    });

    // Curved dark-maroon granite border ring inlays on ground checkerboard marble floor
    const floorRingInner = new THREE.Mesh(new THREE.RingGeometry(8.05, 8.85, 48), maroonGraniteMat);
    floorRingInner.rotation.x = -Math.PI * 0.5;
    floorRingInner.position.set(cx0, y + 0.012, cz0);
    const floorRingBrass = new THREE.Mesh(new THREE.RingGeometry(7.9, 8.02, 48), brassTrimMat);
    floorRingBrass.rotation.x = -Math.PI * 0.5;
    floorRingBrass.position.set(cx0, y + 0.015, cz0);
    const floorRingOuter = new THREE.Mesh(new THREE.RingGeometry(12.2, 12.6, 48), maroonGraniteMat);
    floorRingOuter.rotation.x = -Math.PI * 0.5;
    floorRingOuter.position.set(cx0, y + 0.012, cz0);
    g.add(floorRingInner, floorRingBrass, floorRingOuter);

    // Twin yellow recessed ceiling soffit rings (#e5a620) at y + h - 0.55 + recessed LED downlights
    const outerRing = new THREE.Mesh(new THREE.TorusGeometry(10.6, 0.62, 10, 40), yellowSoffitMat);
    outerRing.rotation.x = Math.PI * 0.5;
    outerRing.position.set(cx0, y + h - 0.55, cz0);
    const innerRing = new THREE.Mesh(new THREE.TorusGeometry(5.5, 0.48, 10, 32), yellowSoffitMat);
    innerRing.rotation.x = Math.PI * 0.5;
    innerRing.position.set(cx0, y + h - 0.55, cz0);
    g.add(outerRing, innerRing);

    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI * 2) / 10;
      const bulb = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.08, 12), m.fluorescent);
      bulb.position.set(cx0 + Math.cos(a) * 10.6, y + h - 1.09, cz0 + Math.sin(a) * 10.6);
      g.add(bulb);
    }
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI * 2) / 6;
      const bulb = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.07, 10), m.fluorescent);
      bulb.position.set(cx0 + Math.cos(a) * 5.5, y + h - 1.01, cz0 + Math.sin(a) * 5.5);
      g.add(bulb);
    }

    // 8 tall cream cylindrical columns rising full double-height h = 9.2m
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI * 2) / 8 + Math.PI / 8;
      const colX = cx0 + Math.cos(a) * 12.6;
      const colZ = cz0 + Math.sin(a) * 12.6;
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.52, h, 16), m.creamCeiling);
      col.position.set(colX, y + h * 0.5, colZ);
      col.receiveShadow = true;
      const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.62, 0.36, 16), maroonGraniteMat);
      plinth.position.set(colX, y + 0.18, colZ);
      const midBand = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.26, 16), yellowSoffitMat);
      midBand.position.set(colX, balconyY - 0.14, colZ);
      const capBand = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.58, 0.3, 16), yellowSoffitMat);
      capBand.position.set(colX, y + h - 0.6, colZ);
      g.add(col, plinth, midBand, capBand);
      addBoxCollider(colX, y + h * 0.5, colZ, 1.04, h, 1.04, 'Dome Atrium Column');
    }

    // Solid perimeter walls leaving wide North (z=134), South (z=170), and West Library doorway (x=74, z∈[160,168])
    buildSolidWall(g, 74, 134, 86, 134, y, h, 0.42, m.sandstoneLight, 'Dome Atrium Wall N1');
    buildSolidWall(g, 98, 134, 110, 134, y, h, 0.42, m.sandstoneLight, 'Dome Atrium Wall N2');
    buildSolidWall(g, 74, 170, 86, 170, y, h, 0.42, m.sandstoneLight, 'Dome Atrium Wall S1');
    buildSolidWall(g, 98, 170, 110, 170, y, h, 0.42, m.sandstoneLight, 'Dome Atrium Wall S2');
    buildSolidWall(g, 74, 134, 74, 160, y, h, 0.42, m.sandstoneLight, 'Dome Atrium Wall W1');
    buildSolidWall(g, 74, 168, 74, 170, y, h, 0.42, m.sandstoneLight, 'Dome Atrium Wall W2');
    buildSolidWall(g, 110, 134, 110, 170, y, h, 0.42, m.sandstoneLight, 'Dome Atrium Wall E');

    // Warm yellow horizontal cornice belt wrapping interior walls at mezzanine level
    const beltN1 = new THREE.Mesh(new THREE.BoxGeometry(11.6, 0.24, 0.14), yellowSoffitMat);
    beltN1.position.set(80.1, balconyY - 0.16, 134.26);
    const beltN2 = beltN1.clone();
    beltN2.position.x = 103.9;
    const beltS1 = beltN1.clone();
    beltS1.position.set(80.1, balconyY - 0.16, 169.74);
    const beltS2 = beltN1.clone();
    beltS2.position.set(103.9, balconyY - 0.16, 169.74);
    g.add(beltN1, beltN2, beltS1, beltS2);

    // ---------------------------------------------------------------------
    // WALKABLE 2ND-FLOOR CIRCULAR ATRIUM BALCONY / MEZZANINE (y = 5.45)
    // Spans x∈[74.5,109.5], z∈[134.5,169.5] with circular hole r=8.2m at (92,152)
    // AND stairwell cutout x∈[104.4,109.32], z∈[143.0,159.0] so stairs ascend cleanly!
    // ---------------------------------------------------------------------
    const balcShape = new THREE.Shape();
    balcShape.moveTo(74.5 - cx0, cz0 - 169.5);
    balcShape.lineTo(109.5 - cx0, cz0 - 169.5);
    balcShape.lineTo(109.5 - cx0, cz0 - 134.5);
    balcShape.lineTo(74.5 - cx0, cz0 - 134.5);
    balcShape.closePath();

    // Hole 1: Circular open atrium center (r = 8.2m)
    const atriumHole = new THREE.Path();
    atriumHole.absarc(0, 0, holeR, 0, Math.PI * 2, true);
    balcShape.holes.push(atriumHole);

    // Hole 2: Stairwell opening (slightly inset from 109.5 East edge for spotless triangulation)
    const stairHole = new THREE.Path();
    stairHole.moveTo(104.4 - cx0, cz0 - 159.0);
    stairHole.lineTo(104.4 - cx0, cz0 - 143.0);
    stairHole.lineTo(109.32 - cx0, cz0 - 143.0);
    stairHole.lineTo(109.32 - cx0, cz0 - 159.0);
    stairHole.closePath();
    balcShape.holes.push(stairHole);

    const balcGeo = new THREE.ExtrudeGeometry(balcShape, {
      depth: slabThick,
      bevelEnabled: false,
      curveSegments: 48,
    });
    // Scale world-meter UVs so checkerboard marble tile size matches ground floor slab
    const balcUv = balcGeo.attributes.uv;
    if (balcUv) {
      for (let i = 0; i < balcUv.count; i++) {
        balcUv.setXY(i, balcUv.getX(i) * 0.14, balcUv.getY(i) * 0.14);
      }
      balcUv.needsUpdate = true;
    }
    balcGeo.rotateX(-Math.PI * 0.5);
    const balconyMesh = new THREE.Mesh(balcGeo, m.marble);
    balconyMesh.position.set(cx0, balconyY - slabThick, cz0);
    balconyMesh.receiveShadow = true;
    g.add(balconyMesh);

    // Dark-maroon granite fascia band rimming the circular atrium opening underside
    const fasciaGeo = new THREE.CylinderGeometry(holeR + 0.02, holeR + 0.02, slabThick + 0.08, 48, 1, true);
    const fascia = new THREE.Mesh(fasciaGeo, maroonGraniteMat);
    fascia.position.set(cx0, balconyY - slabThick * 0.5 - 0.02, cz0);
    const fasciaLip = new THREE.Mesh(new THREE.TorusGeometry(holeR + 0.04, 0.07, 8, 48), brassTrimMat);
    fasciaLip.rotation.x = Math.PI * 0.5;
    fasciaLip.position.set(cx0, balconyY - slabThick - 0.02, cz0);
    g.add(fascia, fasciaLip);

    // Circular open atrium edge glass-and-dark-wood safety balustrade (24 segments + addWallSegment ring!)
    const railSegs = 24;
    const railR = holeR + 0.06;
    const railBaseH = 1.12;
    const woodHandrail = new THREE.Mesh(new THREE.TorusGeometry(railR, 0.075, 10, 48), darkWoodRailMat);
    woodHandrail.rotation.x = Math.PI * 0.5;
    woodHandrail.position.set(cx0, balconyY + railBaseH, cz0);
    const botTrimRing = new THREE.Mesh(new THREE.TorusGeometry(railR, 0.05, 8, 48), steelMat);
    botTrimRing.rotation.x = Math.PI * 0.5;
    botTrimRing.position.set(cx0, balconyY + 0.06, cz0);
    g.add(woodHandrail, botTrimRing);

    const postGeo = new THREE.CylinderGeometry(0.038, 0.042, railBaseH, 8);
    for (let i = 0; i < railSegs; i++) {
      const a0 = (i * Math.PI * 2) / railSegs;
      const a1 = ((i + 1) * Math.PI * 2) / railSegs;
      const ax = cx0 + Math.cos(a0) * railR;
      const az = cz0 + Math.sin(a0) * railR;
      const bx = cx0 + Math.cos(a1) * railR;
      const bz = cz0 + Math.sin(a1) * railR;

      const post = new THREE.Mesh(postGeo, m.darkMetal);
      post.position.set(ax, balconyY + railBaseH * 0.5, az);
      g.add(post);

      const segLen = Math.hypot(bx - ax, bz - az);
      const panel = new THREE.Mesh(new THREE.BoxGeometry(segLen, 0.9, 0.04), atriumGlassMat);
      panel.position.set((ax + bx) * 0.5, balconyY + 0.54, (az + bz) * 0.5);
      panel.rotation.y = -Math.atan2(bz - az, bx - ax);
      g.add(panel);

      // Solid invisible safety barrier at balcony height (minY=balconyY, maxY=balconyY+1.25)
      addWallSegment(ax, az, bx, bz, 0.1, balconyY, balconyY + 1.25, 'Dome Balcony Railing');
    }

    // ---------------------------------------------------------------------
    // WALKABLE GRAND INTERIOR MARBLE STAIRCASE (x∈[104.5,109.2], z∈[143,159])
    // 22 polished cream/beige marble steps rising y=1.2 (z=159) -> y=5.45 (z=143)
    // ---------------------------------------------------------------------
    const stairMinX = 104.5;
    const stairMaxX = 109.2;
    const stairW = stairMaxX - stairMinX;
    const stairCX = (stairMinX + stairMaxX) * 0.5;
    const stairStartZ = 159.0;
    const stairEndZ = 143.0;
    const stairRun = stairStartZ - stairEndZ;
    const stairRise = balconyY - y;
    const stepCount = 22;
    const riserH = stairRise / stepCount;
    const treadD = stairRun / stepCount;

    for (let i = 0; i < stepCount; i++) {
      const stepTop = y + (i + 1) * riserH;
      const stepH = stepTop - y;
      const zCenter = stairStartZ - (i + 0.5) * treadD;
      const stepMesh = new THREE.Mesh(
        new THREE.BoxGeometry(stairW, stepH, treadD + 0.015),
        creamMarbleMat
      );
      stepMesh.position.set(stairCX, y + stepH * 0.5, zCenter);
      stepMesh.receiveShadow = true;
      g.add(stepMesh);

      // Crisp dark-maroon granite nosing accent on every tread lip
      const nose = new THREE.Mesh(new THREE.BoxGeometry(stairW, 0.032, 0.06), maroonGraniteMat);
      nose.position.set(stairCX, stepTop - 0.012, zCenter + treadD * 0.5 - 0.025);
      g.add(nose);
    }

    // Sleek glass-and-steel balustrade ONLY on inner drop side (x = 104.5)
    // (Leaves bottom z=159 & top landing z=143 completely open to walk cleanly!)
    const slopeLen = Math.hypot(stairRun, stairRise);
    const slopePitch = Math.atan2(stairRise, stairRun);
    const stairRailH = 1.04;
    const railMidY = (y + balconyY) * 0.5;
    const railMidZ = (stairStartZ + stairEndZ) * 0.5;

    const stairGlass = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.86, slopeLen), atriumGlassMat);
    stairGlass.position.set(stairMinX, railMidY + 0.52, railMidZ);
    stairGlass.rotation.x = slopePitch;
    g.add(stairGlass);

    const stairHandrailGeo = new THREE.CylinderGeometry(0.044, 0.044, slopeLen + 0.14, 10);
    stairHandrailGeo.rotateX(Math.PI * 0.5);
    const stairHandrail = new THREE.Mesh(stairHandrailGeo, steelMat);
    stairHandrail.position.set(stairMinX, railMidY + stairRailH, railMidZ);
    stairHandrail.rotation.x = slopePitch;
    g.add(stairHandrail);

    const wallRail = new THREE.Mesh(stairHandrailGeo, steelMat);
    wallRail.position.set(109.62, railMidY + stairRailH, railMidZ);
    wallRail.rotation.x = slopePitch;
    g.add(wallRail);

    const sPostCount = 9;
    const sPostGeo = new THREE.CylinderGeometry(0.036, 0.04, stairRailH, 8);
    for (let i = 0; i < sPostCount; i++) {
      const t = i / (sPostCount - 1);
      const pz = stairStartZ - t * stairRun;
      const py = y + t * stairRise;
      const sp = new THREE.Mesh(sPostGeo, steelMat);
      sp.position.set(stairMinX, py + stairRailH * 0.5, pz);
      g.add(sp);
    }

    // Drop-side stair collider (blocks falling off x=104.5 on ground, stair, and balcony)
    addWallSegment(stairMinX, stairEndZ, stairMinX, stairStartZ, 0.12, y, balconyY + 1.25, 'Dome Staircase Balustrade');

    // South edge guardrail across stairwell hole on 2nd-floor balcony (z=159, x∈[104.4,109.5])
    const sGuardLen = 109.5 - 104.4;
    const sGuardCX = (104.4 + 109.5) * 0.5;
    const sGuardGlass = new THREE.Mesh(new THREE.BoxGeometry(sGuardLen, 0.9, 0.045), atriumGlassMat);
    sGuardGlass.position.set(sGuardCX, balconyY + 0.54, stairStartZ);
    const sGuardTop = new THREE.Mesh(new THREE.BoxGeometry(sGuardLen + 0.08, 0.08, 0.1), darkWoodRailMat);
    sGuardTop.position.set(sGuardCX, balconyY + railBaseH, stairStartZ);
    const sGuardEndPost = new THREE.Mesh(postGeo, steelMat);
    sGuardEndPost.position.set(109.42, balconyY + railBaseH * 0.5, stairStartZ);
    g.add(sGuardGlass, sGuardTop, sGuardEndPost);
    addWallSegment(104.4, stairStartZ, 109.5, stairStartZ, 0.1, balconyY, balconyY + 1.25, 'Dome Stairwell Guard S');

    // Signage
    addSignBoard(
      g,
      'DOME ATRIUM',
      'MANIPAL UNIVERSITY JAIPUR',
      5.8,
      1.3,
      cx0,
      y + 5.2,
      133.7,
      0,
      { bg: '#261710', accent: '#f59e0b', doubleSided: true }
    );
    addSignBoard(
      g,
      '← KNOWLEDGE CENTRE LIBRARY',
      'OPEN READING HALL & STACKS',
      4.4,
      1.0,
      74.3,
      y + 4.1,
      164,
      Math.PI * 0.5,
      { bg: '#7f1d1d', accent: '#fbbf24' }
    );
    addSignBoard(
      g,
      'LEVEL 2 BALCONY ↑',
      'GRAND STAIRCASE • MEZZANINE',
      3.8,
      0.8,
      stairCX,
      y + 3.45,
      159.4,
      0,
      { bg: '#4b151b', accent: '#facc15', doubleSided: true }
    );

    // Yellow-framed Elevator Lobby Doors on East wall at z = 164.2 (south of staircase!)
    // Built cleanly on BOTH Ground Floor (y=1.2) AND 2nd-Floor Balcony (y=5.45)!
    for (const floorCfg of [
      { fy: y, sub: 'GROUND LOBBY • LEVEL G' },
      { fy: balconyY, sub: 'BALCONY LOBBY • LEVEL 2' },
    ]) {
      for (const dz of [-1.45, 1.45]) {
        const ez = 164.2 + dz;
        const frame = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.75, 2.02), yellowSoffitMat);
        frame.position.set(109.68, floorCfg.fy + 1.375, ez);
        const door = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.52, 1.66), steelMat);
        door.position.set(109.66, floorCfg.fy + 1.26, ez);
        const seam = new THREE.Mesh(new THREE.BoxGeometry(0.24, 2.5, 0.04), m.darkMetal);
        seam.position.set(109.65, floorCfg.fy + 1.26, ez);
        const indicator = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.2, 0.56), m.darkMetal);
        indicator.position.set(109.65, floorCfg.fy + 2.66, ez);
        g.add(frame, door, seam, indicator);
      }
      const callBox = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.34, 0.16), m.darkMetal);
      callBox.position.set(109.66, floorCfg.fy + 1.25, 164.2);
      g.add(callBox);
      addSignBoard(
        g,
        'ELEVATORS',
        floorCfg.sub,
        3.6,
        0.72,
        109.54,
        floorCfg.fy + 3.25,
        164.2,
        -Math.PI * 0.5,
        { bg: '#1c1917', accent: '#e5a620' }
      );
    }

    // Reception Desk on Ground Floor
    const rx = cx0;
    const rz = 143.5;
    const deskBase = new THREE.Mesh(new THREE.BoxGeometry(4.8, 1.05, 1.3), m.wood);
    deskBase.position.set(rx, y + 0.525, rz);
    const deskTop = new THREE.Mesh(new THREE.BoxGeometry(5.1, 0.1, 1.55), m.graniteDark);
    deskTop.position.set(rx, y + 1.08, rz);
    g.add(deskBase, deskTop);
    addBoxCollider(rx, y + 0.6, rz, 5.1, 1.2, 1.6, 'Dome Reception Desk');

    interactables.push({
      id: 'dome-reception',
      label: 'View MUJ Fun Facts',
      position: { x: rx, y, z: rz + 1.6 },
      radius: 4.5,
      onInteract: (ctx) => {
        ctx.playChime(true);
        ctx.showToast(
          'MUJ Campus Trivia',
          'Did You Know?',
          'MUJ’s 122-acre Dehmi Kalan campus is LEED Platinum rated and designed by Hafeez Contractor with passive Rajasthani jali cooling.'
        );
      },
    });

    // Helper for round metal cafe tables with orange/dark chairs
    const addCafeTable = (tx: number, ty: number, tz: number, flip: boolean) => {
      const top = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.06, 16), steelMat);
      top.position.set(tx, ty + 0.76, tz);
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.74, 8), m.darkMetal);
      leg.position.set(tx, ty + 0.37, tz);
      const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.04, 12), m.darkMetal);
      foot.position.set(tx, ty + 0.02, tz);
      g.add(top, leg, foot);
      addBoxCollider(tx, ty + 0.5, tz, 1.35, 1.0, 1.35, 'Cafe Table');
      addOfficeChair(g, tx - 1.0, ty, tz, Math.PI * 0.5, flip ? orangeChairMat : blackChairMat, m.darkMetal);
      addOfficeChair(g, tx + 1.0, ty, tz, -Math.PI * 0.5, flip ? blackChairMat : orangeChairMat, m.darkMetal);
    };

    // 6 ground-floor cafe tables (East row nudged clear of staircase balustrade)
    const groundTables: [number, number][] = [
      [81.5, 144],
      [81.5, 152],
      [81.5, 160],
      [101.4, 144],
      [101.4, 152],
      [101.4, 160],
    ];
    for (let i = 0; i < groundTables.length; i++) {
      const [tx, tz] = groundTables[i];
      addCafeTable(tx, y, tz, i % 2 === 0);
    }

    // 4 upstairs 2nd-floor balcony cafe tables overlooking the rotunda
    const balconyTables: [number, number][] = [
      [80.2, 144.5],
      [80.2, 152.0],
      [80.2, 159.5],
      [92.0, 165.4],
    ];
    for (let i = 0; i < balconyTables.length; i++) {
      const [tx, tz] = balconyTables[i];
      addCafeTable(tx, balconyY, tz, i % 2 === 1);
    }

    // Double-height atrium lighting
    const atriumLowerLight = new THREE.PointLight(0xfff1d6, 1.8, 30, 1.2);
    atriumLowerLight.position.set(cx0, y + 3.65, cz0);
    const atriumUpperLight = new THREE.PointLight(0xfff4de, 2.5, 38, 1.2);
    atriumUpperLight.position.set(cx0, y + 7.85, cz0);
    const stairLight = new THREE.PointLight(0xffe9c2, 1.5, 22, 1.2);
    stairLight.position.set(stairCX, y + 6.85, railMidZ);
    g.add(atriumLowerLight, atriumUpperLight, stairLight);

    root.add(g);
  }

  // =========================================================================
  // 2. KNOWLEDGE CENTRE — CRIMSON CENTRAL LIBRARY (x∈[10,66], z∈[150,178])
  //    Entered strictly from inside Dome Building Atrium via West gallery!
  // =========================================================================
  {
    const minX = 10;
    const maxX = 66;
    const minZ = 150;
    const maxZ = 178;
    const y = 1.2;
    const h = 5.0;

    registerInteriorZone({
      minX,
      maxX,
      minZ,
      maxZ,
      y,
      surface: 'marble',
      label: 'Knowledge Centre Library',
    });
    // Enclosed marble connector gallery linking Library (x=66) <-> Dome Atrium (x=74)
    registerInteriorZone({
      minX: 66,
      maxX: 74,
      minZ: 160,
      maxZ: 168,
      y,
      surface: 'marble',
      label: 'Dome–Library Gallery',
    });

    const g = new THREE.Group();
    g.name = 'KnowledgeCentreLibrary';
    addFloorSlab(g, minX, maxX, minZ, maxZ, y, m.marble);
    addCeilingSlab(g, minX, maxX, minZ, maxZ, y + h, m.creamCeiling);
    addFloorSlab(g, 66, 74, 160, 168, y, m.marble);
    addCeilingSlab(g, 66, 74, 160, 168, y + h, m.creamCeiling);
    buildSolidWall(g, 66, 160, 74, 160, y, h, 0.35, m.creamCeiling, 'Gallery Wall N');
    buildSolidWall(g, 66, 168, 74, 168, y, h, 0.35, m.creamCeiling, 'Gallery Wall S');

    // Outer solid walls (North exterior sealed — entry strictly via Dome Atrium gallery!)
    buildSolidWall(g, minX, minZ, minX, maxZ, y, h, 0.42, m.sandstoneLight, 'Library Wall W');
    buildSolidWall(g, minX, maxZ, maxX, maxZ, y, h, 0.42, m.sandstoneLight, 'Library Wall S');
    buildSolidWall(g, minX, minZ, maxX, minZ, y, h, 0.42, m.sandstoneLight, 'Library North Wall');
    // East wall open z∈[160,168] for wide connector to Dome Atrium
    buildSolidWall(g, maxX, minZ, maxX, 160, y, h, 0.42, m.sandstoneLight, 'Library Wall E1');
    buildSolidWall(g, maxX, 168, maxX, maxZ, y, h, 0.42, m.sandstoneLight, 'Library Wall E2');

    // Interior signage above West Gallery opening between Dome Atrium and Central Library
    addSignBoard(
      g,
      'KNOWLEDGE CENTRE',
      'CENTRAL LIBRARY • MUJ',
      5.4,
      1.0,
      maxX + 0.25,
      y + 4.05,
      164,
      Math.PI * 0.5,
      { bg: '#7f1d1d', accent: '#fbbf24' }
    );
    addSignBoard(
      g,
      'DOME ATRIUM →',
      'MAIN ROTUNDA & LEVEL 2',
      4.4,
      0.85,
      maxX - 0.28,
      y + 4.05,
      164,
      -Math.PI * 0.5,
      { bg: '#261710', accent: '#f59e0b' }
    );

    // Signature angled crimson-red inner core wall + dark granite skirting to ground cleanly on marble
    buildSolidWall(g, 35, 160, 44, 167, y, h - 0.1, 0.36, m.crimsonWall, 'Library Crimson Core 1');
    buildSolidWall(g, 44, 167, 44, 174, y, h - 0.1, 0.36, m.crimsonWall, 'Library Crimson Core 2');
    const base1Len = Math.hypot(44 - 35, 167 - 160);
    const base1 = new THREE.Mesh(new THREE.BoxGeometry(base1Len, 0.22, 0.44), m.graniteDark);
    base1.position.set(39.5, y + 0.11, 163.5);
    base1.rotation.y = -Math.atan2(167 - 160, 44 - 35);
    const base2 = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.22, 7.05), m.graniteDark);
    base2.position.set(44, y + 0.11, 170.5);
    g.add(base1, base2);

    // Orange/yellow ceiling soffit bands + linear LED strips
    for (let z = 154; z <= 174; z += 5) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(52, 0.24, 0.72), yellowSoffitMat);
      band.position.set(38, y + h - 0.14, z);
      const led = new THREE.Mesh(new THREE.BoxGeometry(46, 0.06, 0.24), m.fluorescent);
      led.position.set(38, y + h - 0.28, z);
      g.add(band, led);
    }

    // Yellow cylindrical columns
    for (const [cx, cz] of [
      [24, 158],
      [38, 158],
      [52, 158],
      [52, 170],
      [28, 170],
    ]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.42, h, 14), yellowSoffitMat);
      col.position.set(cx, y + h * 0.5, cz);
      g.add(col);
      addBoxCollider(cx, y + h * 0.5, cz, 0.88, h, 0.88, 'Library Column');
    }

    // Glazed Reading Room in SW corner with horizontal orange frosted-glass stripes
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0xd9eef8,
      transparent: true,
      opacity: 0.34,
      roughness: 0.12,
      metalness: 0.2,
      side: THREE.DoubleSide,
    });
    const frostOrangeMat = new THREE.MeshStandardMaterial({
      color: 0xf97316,
      transparent: true,
      opacity: 0.78,
      roughness: 0.35,
    });
    // Glass front along z=166.5 (x=10.5..20) with open doorway x=20..24
    const glassPane = new THREE.Mesh(new THREE.BoxGeometry(9.5, 3.2, 0.08), glassMat);
    glassPane.position.set(15.25, y + 1.6, 166.5);
    g.add(glassPane);
    for (const sy of [1.1, 1.55, 2.0]) {
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(9.5, 0.18, 0.1), frostOrangeMat);
      stripe.position.set(15.25, y + sy, 166.5);
      g.add(stripe);
    }
    addBoxCollider(15.25, y + 1.6, 166.5, 9.5, 3.2, 0.14, 'Reading Room Glass');

    // White metal bookshelves + colorful InstancedMesh book rows
    const shelfFrameMat = new THREE.MeshStandardMaterial({ color: 0xeff2f6, roughness: 0.42, metalness: 0.25 });
    const shelfPositions: [number, number, number][] = [];
    for (let sx = 49; sx <= 61; sx += 4) {
      shelfPositions.push([sx, 156, 0], [sx, 162, 0], [sx, 173, 0]);
    }
    for (let sx = 15; sx <= 27; sx += 4) {
      shelfPositions.push([sx, 156, 0]);
    }

    const bookGeo = new THREE.BoxGeometry(0.18, 0.28, 0.26);
    const bookMat = new THREE.MeshStandardMaterial({ roughness: 0.65, metalness: 0.04 });
    const maxBooks = shelfPositions.length * 4 * 12;
    const bookInst = new THREE.InstancedMesh(bookGeo, bookMat, maxBooks);
    const dummy = new THREE.Object3D();
    const bookPalette = [0xc0392b, 0x2563eb, 0x16a34a, 0xd97706, 0x7c3aed, 0x0d9488, 0xf43f5e, 0x475569];
    const tmpColor = new THREE.Color();
    let bIdx = 0;

    for (let s = 0; s < shelfPositions.length; s++) {
      const [sx, sz] = shelfPositions[s];
      const frame = new THREE.Mesh(new THREE.BoxGeometry(2.8, 2.25, 0.44), shelfFrameMat);
      frame.position.set(sx, y + 1.125, sz);
      g.add(frame);
      addBoxCollider(sx, y + 1.125, sz, 2.86, 2.25, 0.5, 'Library Bookshelf');

      for (let tier = 0; tier < 4; tier++) {
        const ty = y + 0.45 + tier * 0.46;
        for (let k = 0; k < 12; k++) {
          const bx = sx - 1.12 + k * 0.2;
          const bz = sz + (tier % 2 === 0 ? 0.14 : -0.14);
          dummy.position.set(bx, ty, bz);
          dummy.rotation.set(0, 0, ((k + tier) % 5 === 0 ? 0.08 : 0));
          dummy.scale.set(0.85, 0.85 + ((s + k) % 3) * 0.1, 1);
          dummy.updateMatrix();
          bookInst.setMatrixAt(bIdx, dummy.matrix);
          tmpColor.setHex(bookPalette[(s * 7 + tier * 3 + k) % bookPalette.length]);
          bookInst.setColorAt(bIdx, tmpColor);
          bIdx++;
        }
      }
    }
    bookInst.count = bIdx;
    bookInst.instanceMatrix.needsUpdate = true;
    if (bookInst.instanceColor) bookInst.instanceColor.needsUpdate = true;
    g.add(bookInst);

    // Dark-gray study tables with black mesh chairs
    const tableMat = new THREE.MeshStandardMaterial({ color: 0x3b4048, roughness: 0.52 });
    const studySpots: [number, number][] = [
      [16, 172],
      [22, 172],
      [34, 173],
      [32, 162],
      [56, 166],
    ];
    for (const [tx, tz] of studySpots) {
      const top = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.08, 1.3), tableMat);
      top.position.set(tx, y + 0.76, tz);
      const legL = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.74, 1.1), m.darkMetal);
      legL.position.set(tx - 1.15, y + 0.37, tz);
      const legR = legL.clone();
      legR.position.x = tx + 1.15;
      g.add(top, legL, legR);
      addBoxCollider(tx, y + 0.5, tz, 2.6, 1.0, 1.32, 'Study Table');
      addOfficeChair(g, tx - 0.65, y, tz - 0.85, 0, blackChairMat, m.darkMetal);
      addOfficeChair(g, tx + 0.65, y, tz - 0.85, 0, blackChairMat, m.darkMetal);
      addOfficeChair(g, tx - 0.65, y, tz + 0.85, Math.PI, blackChairMat, m.darkMetal);
      addOfficeChair(g, tx + 0.65, y, tz + 0.85, Math.PI, blackChairMat, m.darkMetal);
    }

    const libLight1 = new THREE.PointLight(0xffeed4, 2.0, 32, 1.2);
    libLight1.position.set(24, y + h - 0.9, 164);
    const libLight2 = new THREE.PointLight(0xffeed4, 2.0, 32, 1.2);
    libLight2.position.set(52, y + h - 0.9, 164);
    g.add(libLight1, libLight2);

    root.add(g);
  }

  // =========================================================================
  // 3. AB1 JAIPUR ARCH MURAL CORRIDOR & CLASSROOM AB1-101 (-44, 0.2, 54)
  // =========================================================================
  {
    const minX = -55;
    const maxX = -33;
    const minZ = 46;
    const maxZ = 62;
    const y = 0.2;
    const h = 4.6;

    registerInteriorZone({
      minX,
      maxX,
      minZ,
      maxZ,
      y,
      surface: 'marble',
      label: 'AB1 Classroom 101 & Mural Corridor',
    });

    const g = new THREE.Group();
    g.name = 'Ab1Classroom101';
    addFloorSlab(g, minX, maxX, minZ, maxZ, y, m.marble);
    addCeilingSlab(g, minX, maxX, minZ, maxZ, y + h, m.creamCeiling);

    // Outer walls (ochre-yellow hostelWarm / white inside)
    buildSolidWall(g, minX, minZ, maxX, minZ, y, h, 0.4, m.whitePlaster, 'AB1-101 North Wall');
    buildSolidWall(g, minX, minZ, minX, maxZ, y, h, 0.4, m.whitePlaster, 'AB1-101 West Wall');
    buildSolidWall(g, maxX, minZ, maxX, maxZ, y, h, 0.4, m.whitePlaster, 'AB1-101 East Wall');

    // South exterior ochre-yellow entry wall with wide glass vestibule doorway
    buildSolidWallWithDoorway(
      g,
      minX,
      maxZ,
      maxX,
      maxZ,
      y,
      h,
      0.42,
      0.5,
      4.2,
      3.3,
      m.hostelWarm,
      m.darkMetal,
      'AB1-101 South Entry'
    );
    addSignBoard(
      g,
      'AB1 • CLASSROOM 101',
      'CS & IT SMART LECTURE HALL',
      5.6,
      1.15,
      -44,
      y + 3.95,
      maxZ + 0.26,
      0,
      { bg: '#213a4f', accent: '#f59e0b', doubleSided: true }
    );

    // Tall teal/sky-blue Jaipur cusped-arch fresco mural on West corridor wall (z∈[56.2,61.8])
    const muralMesh = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 3.8), m.ab1Mural);
    muralMesh.position.set(minX + 0.24, y + 2.0, 59);
    muralMesh.rotation.y = Math.PI * 0.5;
    g.add(muralMesh);

    // Partition wall between Corridor (z∈[56,62]) and Classroom AB1-101 (z∈[46,56])
    buildSolidWallWithDoorway(
      g,
      minX,
      56,
      maxX,
      56,
      y,
      h,
      0.28,
      0.5,
      3.2,
      2.85,
      m.whitePlaster,
      m.wood,
      'AB1-101 Partition Wall'
    );
    addSignBoard(g, 'AB1-101', 'DATA STRUCTURES', 2.4, 0.58, -44, y + 3.25, 56.18, 0, {
      bg: '#1e3a5f',
      accent: '#fbbf24',
    });

    // White geometric jaali windows along North wall backed by sunlit sky glow
    const sunBackMat = new THREE.MeshStandardMaterial({
      color: 0xeaf7ff,
      emissive: new THREE.Color(0xd5efff),
      emissiveIntensity: 0.72,
    });
    for (const wx of [-51, -37]) {
      const back = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 2.2), sunBackMat);
      back.position.set(wx, y + 2.35, minZ + 0.24);
      const jaliWin = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 2.2), m.jali);
      jaliWin.position.set(wx, y + 2.35, minZ + 0.28);
      g.add(back, jaliWin);
    }

    // Linear suspended LED strip tubes & ceiling fans
    for (const lz of [49.5, 53.2, 59.0]) {
      const tube = new THREE.Mesh(new THREE.BoxGeometry(16, 0.08, 0.16), m.fluorescent);
      tube.position.set(-44, y + h - 0.35, lz);
      g.add(tube);
    }
    for (const [fx, fz] of [
      [-49, 51],
      [-39, 51],
      [-49, 59],
      [-39, 59],
    ]) {
      addCeilingFan(g, fx, y + h, fz, m.darkMetal);
    }

    // Raised black granite dais/podium at North end
    const dais = new THREE.Mesh(new THREE.BoxGeometry(10.5, 0.26, 2.6), m.graniteDark);
    dais.position.set(-44, y + 0.13, 47.9);
    g.add(dais);
    const lectern = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.12, 0.6), m.wood);
    lectern.position.set(-40.2, y + 0.82, 48.2);
    g.add(lectern);
    addBoxCollider(-40.2, y + 0.82, 48.2, 0.88, 1.15, 0.68, 'AB1-101 Lectern');

    // Dual wide whiteboards (CS101: Data Structures & Algorithms)
    addSignBoard(
      g,
      'CS101: Data Structures & Algorithms',
      'Trees • Graphs • Dynamic Programming • O(n log n)',
      5.2,
      1.65,
      -46.7,
      y + 2.25,
      minZ + 0.24,
      0,
      { bg: '#f8fafc', fg: '#0f172a', accent: '#1d4ed8', glow: true }
    );
    addSignBoard(
      g,
      'Dijkstra(G, s) • BFS / DFS',
      'Mid-Sem Exam: Friday 10:00 AM • AB1-101',
      4.4,
      1.65,
      -41.4,
      y + 2.25,
      minZ + 0.24,
      0,
      { bg: '#f8fafc', fg: '#0f172a', accent: '#b45309', glow: true }
    );

    // Ceiling-mounted projector
    const projMount = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.45, 6), m.darkMetal);
    projMount.position.set(-44, y + h - 0.22, 51.6);
    const projBody = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.16, 0.38), m.whitePlaster);
    projBody.position.set(-44, y + h - 0.48, 51.6);
    g.add(projMount, projBody);

    // 4 rows of light-walnut student desks with black cushioned chairs (clean center aisle)
    for (let row = 0; row < 4; row++) {
      const rz = 50.4 + row * 1.38;
      for (const side of [-1, 1]) {
        const dx = -44 + side * 4.2;
        const desk = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.06, 0.56), m.mapleWood);
        desk.position.set(dx, y + 0.74, rz);
        const mod = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.42, 0.05), m.mapleWood);
        mod.position.set(dx, y + 0.5, rz - 0.24);
        const legL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.72, 0.5), m.darkMetal);
        legL.position.set(dx - 2.45, y + 0.36, rz);
        const legR = legL.clone();
        legR.position.x = dx + 2.45;
        g.add(desk, mod, legL, legR);
        addBoxCollider(dx, y + 0.45, rz, 5.2, 0.9, 0.62, 'Classroom Desk');

        for (let c = -1; c <= 1; c++) {
          addOfficeChair(g, dx + c * 1.65, y, rz + 0.52, Math.PI, blackChairMat, m.darkMetal);
        }
      }
    }

    interactables.push({
      id: 'ab1-lecture',
      label: 'Start CS101 Lecture',
      position: { x: -40.2, y, z: 49.4 },
      radius: 4.0,
      onInteract: (ctx) => {
        ctx.playChime(true);
        ctx.showToast(
          'AB1-101 Smart Classroom',
          'CS101: Data Structures Live!',
          'Today’s topic: Dijkstra’s shortest-path algorithm with min-heaps — attendance marked!'
        );
      },
    });

    const ab1Light = new THREE.PointLight(0xfffaf0, 2.2, 28, 1.2);
    ab1Light.position.set(-44, y + h - 0.8, 52.5);
    g.add(ab1Light);

    root.add(g);
  }

  // =========================================================================
  // 4. LHC TIERED LECTURE HALL LHC-LH1 (-32, 0.2, -62)
  // =========================================================================
  {
    const minX = -42;
    const maxX = -22;
    const minZ = -69;
    const maxZ = -55;
    const y = 0.2;
    const h = 5.4;

    registerInteriorZone({
      minX,
      maxX,
      minZ,
      maxZ,
      y,
      surface: 'marble',
      label: 'LHC Lecture Hall 1',
    });

    const g = new THREE.Group();
    g.name = 'LhcLectureHall1';
    addFloorSlab(g, minX, maxX, minZ, maxZ, y, m.marble);
    addCeilingSlab(g, minX, maxX, minZ, maxZ, y + h, m.creamCeiling);

    // Solid thick outer walls (South entrance wall open near SW foyer leading into West teaching dais!)
    buildSolidWallWithDoorway(
      g,
      minX,
      maxZ,
      maxX,
      maxZ,
      y,
      h,
      0.45,
      0.3,
      3.8,
      3.2,
      m.sandstone,
      m.darkMetal,
      'LHC-LH1 South Entrance'
    );
    buildSolidWall(g, minX, minZ, minX, maxZ, y, h, 0.45, m.sandstone, 'LHC-LH1 West Wall');
    buildSolidWall(g, maxX, minZ, maxX, maxZ, y, h, 0.45, m.lhcAccentWall, 'LHC-LH1 East Wall');
    buildSolidWall(g, minX, minZ, maxX, minZ, y, h, 0.45, m.lhcAccentWall, 'LHC-LH1 North Wall');

    // Interior crimson/mustard/white geometric accent panels on South inside wall too
    const southAccent = new THREE.Mesh(new THREE.PlaneGeometry(11.5, h - 0.2), m.lhcAccentWall);
    southAccent.position.set(-28.0, y + h * 0.5, maxZ - 0.26);
    southAccent.rotation.y = Math.PI;
    g.add(southAccent);

    addSignBoard(
      g,
      'LHC • LECTURE HALL 1',
      'TIERED AMPHITHEATRE HALL',
      5.8,
      1.15,
      -36,
      y + 4.15,
      maxZ + 0.28,
      0,
      { bg: '#7f1d1d', accent: '#facc15', doubleSided: true }
    );

    // Continuous linear LED strips & ceiling fans
    for (const lz of [-65.2, -61.8, -58.4]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(16, 0.08, 0.16), m.fluorescent);
      strip.position.set(-32, y + h - 0.28, lz);
      g.add(strip);
    }
    for (const [fx, fz] of [
      [-37, -64],
      [-28, -64],
      [-37, -59],
      [-28, -59],
    ]) {
      addCeilingFan(g, fx, y + h, fz, m.darkMetal);
    }

    // Wide front teaching dais & crisp projection screen along West wall
    const dais = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.3, 10.6), m.graniteDark);
    dais.position.set(-40.3, y + 0.15, -62.5);
    g.add(dais);
    addSignBoard(
      g,
      'WELCOME TO LHC-LH1',
      'Manipal University Jaipur • Seminar & Lectures',
      7.4,
      2.6,
      minX + 0.28,
      y + 2.75,
      -62.5,
      Math.PI * 0.5,
      { bg: '#f8fafc', fg: '#111827', accent: '#dc2626', glow: true }
    );

    // 4 stepped wooden seating tiers rising toward East wall (facing West screen!)
    for (let t = 0; t < 4; t++) {
      const tx = -33.2 + t * 2.55;
      const th = (t + 1) * 0.26;
      const step = new THREE.Mesh(new THREE.BoxGeometry(2.55, th, 12.6), m.wood);
      step.position.set(tx, y + th * 0.5, -62.2);
      step.receiveShadow = true;
      g.add(step);

      // Split long maple bench desks leaving a central horizontal aisle around z=-62
      for (const sideZ of [-1, 1]) {
        const dz = -62.2 + sideZ * 3.5;
        const desk = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.06, 4.4), m.mapleWood);
        desk.position.set(tx - 0.85, y + th + 0.74, dz);
        const mod = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.44, 4.4), m.mapleWood);
        mod.position.set(tx - 1.1, y + th + 0.5, dz);
        g.add(desk, mod);
        addBoxCollider(tx - 0.85, y + th + 0.5, dz, 0.62, 1.0, 4.4, 'LHC Tier Desk');

        for (let c = -1; c <= 1; c++) {
          addOfficeChair(g, tx - 0.2, y + th, dz + c * 1.35, -Math.PI * 0.5, grayMeshMat, m.darkMetal);
        }
      }
    }

    const lhcLight = new THREE.PointLight(0xfff4e0, 2.3, 30, 1.2);
    lhcLight.position.set(-32, y + h - 0.8, -62);
    g.add(lhcLight);

    root.add(g);
  }

  // (Removed fake standalone GhsB2WalkableWing box sitting on hostel road 1159998433)

  // =========================================================================
  // 6. NEW KNOWLEDGE CENTRE (REAL_BUILDINGS id === 1581553392)
  //    Exact OSM polygon marble floor & ceiling + oriented library interior
  // =========================================================================
  {
    const kc = REAL_BUILDINGS.find((b) => b.id === 1581553392);
    if (kc) {
      const y = 0.25;
      const h = 5.0; // ceiling underside 5.25 < 5.4
      const rotY = Math.atan2(-0.948, 0.316); // local +Z points West toward entrance (160.1, 65.95)
      const frame = makeOrientedFrame(177.5, 61.0, y, rotY);

      registerInteriorPolyZone({
        poly: kc.polygon,
        y,
        surface: 'marble',
        label: 'New Knowledge Centre',
      });

      const kcWorld = new THREE.Group();
      kcWorld.name = 'NewKnowledgeCentreInterior';
      kcWorld.add(createPolygonSlab(kc.polygon, 0.14, y - 0.14, 0.14, m.marble));
      kcWorld.add(createPolygonSlab(kc.polygon, 0.16, y + h, 0.1, m.creamCeiling));

      const g = new THREE.Group();
      g.position.set(frame.cx, y, frame.cz);
      g.rotation.y = rotY;
      kcWorld.add(g);

      // Orange/yellow ceiling soffit beams & linear LED light strips
      for (const sz of [-6.5, -1.5, 3.5, 8.5]) {
        const band = new THREE.Mesh(new THREE.BoxGeometry(18.0, 0.22, 0.62), yellowSoffitMat);
        band.position.set(-0.5, h - 0.12, sz);
        const led = new THREE.Mesh(new THREE.BoxGeometry(15.5, 0.05, 0.22), m.fluorescent);
        led.position.set(-0.5, h - 0.24, sz);
        g.add(band, led);
      }

      // Signature angled crimson-red feature core wall + dark granite skirting + crisp signage
      const buildCrimsonSeg = (ax: number, az: number, bx: number, bz: number, label: string) => {
        const dx = bx - ax;
        const dz = bz - az;
        const len = Math.hypot(dx, dz);
        const ang = -Math.atan2(dz, dx);
        const midX = (ax + bx) * 0.5;
        const midZ = (az + bz) * 0.5;
        const wall = new THREE.Mesh(new THREE.BoxGeometry(len, h - 0.08, 0.34), m.crimsonWall);
        wall.position.set(midX, (h - 0.08) * 0.5, midZ);
        wall.rotation.y = ang;
        const skirt = new THREE.Mesh(new THREE.BoxGeometry(len + 0.08, 0.24, 0.42), m.graniteDark);
        skirt.position.set(midX, 0.12, midZ);
        skirt.rotation.y = ang;
        g.add(wall, skirt);
        addOrientedWallSegment(frame, ax, az, bx, bz, 0.21, h - 0.08, label);
      };
      buildCrimsonSeg(-1.8, 2.4, 3.2, 0.2, 'New KC Crimson Core 1');
      buildCrimsonSeg(3.2, 0.2, 3.2, -5.6, 'New KC Crimson Core 2');

      // Mount "NEW KNOWLEDGE CENTRE" sign facing +Z (toward incoming West entrance)
      const seg1Ang = -Math.atan2(0.2 - 2.4, 3.2 - -1.8);
      addSignBoard(
        g,
        'NEW KNOWLEDGE CENTRE',
        'MUJ DIGITAL ARCHIVE & STACKS',
        4.6,
        0.95,
        0.7 + Math.sin(seg1Ang) * 0.21,
        3.45,
        1.3 + Math.cos(seg1Ang) * 0.21,
        seg1Ang,
        { bg: '#7f1d1d', accent: '#fbbf24' }
      );

      // 4 yellow cylindrical columns (with circular colliders)
      const kcCols: readonly [number, number][] = [
        [-5.6, 6.0],
        [5.6, 6.0],
        [-5.6, -4.2],
        [5.6, -4.2],
      ];
      for (const [cx, cz] of kcCols) {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.4, h, 14), yellowSoffitMat);
        col.position.set(cx, h * 0.5, cz);
        const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.48, 0.26, 14), m.graniteDark);
        plinth.position.set(cx, 0.13, cz);
        g.add(col, plinth);
        addOrientedCollider(frame, cx, cz, 0.84, h, 0.84, 'New KC Column');
      }

      // Frosted-orange striped glass reading pod (open doorway facing +X)
      const glassMat = new THREE.MeshStandardMaterial({
        color: 0xd9eef8,
        transparent: true,
        opacity: 0.34,
        roughness: 0.12,
        metalness: 0.2,
        side: THREE.DoubleSide,
      });
      const frostOrangeMat = new THREE.MeshStandardMaterial({
        color: 0xf97316,
        transparent: true,
        opacity: 0.82,
        roughness: 0.32,
      });
      const addPodGlass = (ax: number, az: number, bx: number, bz: number, label: string) => {
        const dx = bx - ax;
        const dz = bz - az;
        const len = Math.hypot(dx, dz);
        const ang = -Math.atan2(dz, dx);
        const midX = (ax + bx) * 0.5;
        const midZ = (az + bz) * 0.5;
        const pane = new THREE.Mesh(new THREE.BoxGeometry(len, 3.1, 0.08), glassMat);
        pane.position.set(midX, 1.55, midZ);
        pane.rotation.y = ang;
        g.add(pane);
        for (const sy of [1.05, 1.5, 1.95]) {
          const stripe = new THREE.Mesh(new THREE.BoxGeometry(len, 0.16, 0.1), frostOrangeMat);
          stripe.position.set(midX, sy, midZ);
          stripe.rotation.y = ang;
          g.add(stripe);
        }
        const topRail = new THREE.Mesh(new THREE.BoxGeometry(len + 0.06, 0.08, 0.12), steelMat);
        topRail.position.set(midX, 3.12, midZ);
        topRail.rotation.y = ang;
        g.add(topRail);
        addOrientedWallSegment(frame, ax, az, bx, bz, 0.08, 3.1, label);
      };
      // Pod bounds: localX ∈ [-10.2, -6.6], localZ ∈ [7.6, 12.0] with wide doorway along +X (z∈[8.6, 11.0])
      addPodGlass(-10.2, 7.6, -6.6, 7.6, 'KC Reading Pod N');
      addPodGlass(-10.2, 12.0, -6.6, 12.0, 'KC Reading Pod S');
      addPodGlass(-10.2, 7.6, -10.2, 12.0, 'KC Reading Pod W');
      addPodGlass(-6.6, 7.6, -6.6, 8.6, 'KC Reading Pod Door N');
      addPodGlass(-6.6, 11.0, -6.6, 12.0, 'KC Reading Pod Door S');

      const tableMat = new THREE.MeshStandardMaterial({ color: 0x3b4048, roughness: 0.5 });
      const podTable = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.07, 1.0), tableMat);
      podTable.position.set(-8.6, 0.76, 9.8);
      const podLegL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.74, 0.8), m.darkMetal);
      podLegL.position.set(-9.2, 0.37, 9.8);
      const podLegR = podLegL.clone();
      podLegR.position.x = -8.0;
      g.add(podTable, podLegL, podLegR);
      addOrientedCollider(frame, -8.6, 9.8, 1.5, 0.9, 1.0, 'KC Pod Table');

      // 6 white metal bookshelves filled with colorful InstancedMesh books
      const shelfFrameMat = new THREE.MeshStandardMaterial({ color: 0xeff2f6, roughness: 0.4, metalness: 0.24 });
      const kcShelves: readonly [number, number][] = [
        [-8.2, 3.2],
        [-8.2, 0.2],
        [-8.2, -2.8],
        [-8.2, -6.8],
        [-1.5, -7.4],
        [6.4, -7.4],
      ];
      const bookGeo = new THREE.BoxGeometry(0.17, 0.27, 0.25);
      const bookMat = new THREE.MeshStandardMaterial({ roughness: 0.65, metalness: 0.04 });
      const bookInst = new THREE.InstancedMesh(bookGeo, bookMat, kcShelves.length * 4 * 11);
      const dummy = new THREE.Object3D();
      const bookPalette = [0xc0392b, 0x2563eb, 0x16a34a, 0xd97706, 0x7c3aed, 0x0d9488, 0xf43f5e, 0x475569];
      const tmpColor = new THREE.Color();
      let bIdx = 0;

      for (let s = 0; s < kcShelves.length; s++) {
        const [sx, sz] = kcShelves[s];
        const shelf = new THREE.Mesh(new THREE.BoxGeometry(2.5, 2.25, 0.44), shelfFrameMat);
        shelf.position.set(sx, 1.125, sz);
        g.add(shelf);
        addOrientedCollider(frame, sx, sz, 2.55, 2.25, 0.5, 'New KC Bookshelf');

        for (let tier = 0; tier < 4; tier++) {
          const ty = 0.45 + tier * 0.46;
          for (let k = 0; k < 11; k++) {
            dummy.position.set(sx - 1.0 + k * 0.2, ty, sz + (tier % 2 === 0 ? 0.14 : -0.14));
            dummy.rotation.set(0, 0, (k + tier) % 5 === 0 ? 0.08 : 0);
            dummy.scale.set(0.85, 0.85 + ((s + k) % 3) * 0.1, 1);
            dummy.updateMatrix();
            bookInst.setMatrixAt(bIdx, dummy.matrix);
            tmpColor.setHex(bookPalette[(s * 7 + tier * 3 + k) % bookPalette.length]);
            bookInst.setColorAt(bIdx, tmpColor);
            bIdx++;
          }
        }
      }
      bookInst.count = bIdx;
      bookInst.instanceMatrix.needsUpdate = true;
      if (bookInst.instanceColor) bookInst.instanceColor.needsUpdate = true;
      g.add(bookInst);

      // 4 dark-gray study tables with ergonomic black mesh chairs
      const kcTables: readonly [number, number][] = [
        [4.8, 10.4],
        [7.8, 2.8],
        [-3.6, 4.4],
        [-2.2, -2.8],
      ];
      const kcChairs: DiningChairSpec[] = [
        { x: -8.6, z: 9.0, rotY: 0, colorHex: 0x1e2229 },
        { x: -8.6, z: 10.6, rotY: Math.PI, colorHex: 0x1e2229 },
      ];
      for (const [tx, tz] of kcTables) {
        const top = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.08, 1.2), tableMat);
        top.position.set(tx, 0.76, tz);
        const legL = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.74, 1.0), m.darkMetal);
        legL.position.set(tx - 1.05, 0.37, tz);
        const legR = legL.clone();
        legR.position.x = tx + 1.05;
        g.add(top, legL, legR);
        addOrientedCollider(frame, tx, tz, 2.45, 0.96, 1.24, 'New KC Study Table');
        kcChairs.push(
          { x: tx - 0.6, z: tz - 0.82, rotY: 0, colorHex: 0x1e2229 },
          { x: tx + 0.6, z: tz - 0.82, rotY: 0, colorHex: 0x1e2229 },
          { x: tx - 0.6, z: tz + 0.82, rotY: Math.PI, colorHex: 0x1e2229 },
          { x: tx + 0.6, z: tz + 0.82, rotY: Math.PI, colorHex: 0x1e2229 }
        );
      }
      addInstancedDiningChairs(g, kcChairs, m.darkMetal);

      // 2 bright interior PointLights
      const kcLight1 = new THREE.PointLight(0xfff1dc, 2.2, 32, 1.2);
      kcLight1.position.set(-2.5, 4.1, 6.2);
      const kcLight2 = new THREE.PointLight(0xfff4e2, 2.2, 32, 1.2);
      kcLight2.position.set(2.8, 4.1, -3.0);
      g.add(kcLight1, kcLight2);

      // Digital Archive Interactable near front of crimson feature wall
      const [ix, iz] = toWorld(frame, 0.6, 2.8);
      interactables.push({
        id: 'new-knowledge-archive',
        label: 'Browse MUJ Digital Archive',
        position: { x: ix, y, z: iz },
        radius: 4.5,
        onInteract: (ctx) => {
          ctx.playChime(true);
          ctx.showToast(
            'New Knowledge Centre',
            'MUJ Digital Archive Unlocked!',
            'Access granted to 60,000+ journals, IEEE papers & Manipal thesis archives across the silent reading wings.'
          );
        },
      });

      root.add(kcWorld);
    }
  }

  // =========================================================================
  // 7. BLUE SPRING MESS & GYM DINING HALL (REAL_BUILDINGS id === 1141643445)
  //    Maroon Warli columns + circular ceiling medallions + yellow tables
  // =========================================================================
  {
    const bs = REAL_BUILDINGS.find((b) => b.id === 1141643445);
    if (bs) {
      const y = 0.25;
      const h = 4.95; // ceiling underside 5.20 < 5.4
      const rotY = Math.atan2(0.341, 0.940); // local +Z points South-SE toward open entrance doorway
      const frame = makeOrientedFrame(-338.65, 195.45, y, rotY);

      registerInteriorPolyZone({
        poly: bs.polygon,
        y,
        surface: 'marble',
        label: 'Blue Spring Mess & Gym',
      });

      const g = new THREE.Group();
      g.name = 'BlueSpringMessInterior';
      g.position.set(frame.cx, y, frame.cz);
      g.rotation.y = rotY;

      const lightTileTex = createTileFloorTexture('#f2ede4', '#e6dfd3', '#c8beb0', 10, 12);
      const lightTileMat = new THREE.MeshStandardMaterial({
        map: lightTileTex,
        roughness: 0.26,
        metalness: 0.06,
      });
      const floor = new THREE.Mesh(new THREE.BoxGeometry(41.2, 0.12, 51.8), lightTileMat);
      floor.position.set(0, -0.06, 0);
      floor.receiveShadow = true;
      const ceiling = new THREE.Mesh(new THREE.BoxGeometry(41.2, 0.16, 51.8), m.creamCeiling);
      ceiling.position.set(0, h + 0.08, 0);
      ceiling.receiveShadow = true;
      g.add(floor, ceiling);

      // Rear buffet wall liner & maroon wainscot skirting only — sides stay OPEN-AIR!
      const maroonTrimMat = new THREE.MeshStandardMaterial({ color: 0x6b1d22, roughness: 0.58 });
      const rearLiner = new THREE.Mesh(new THREE.PlaneGeometry(40.8, h), m.whitePlaster);
      rearLiner.position.set(0, h * 0.5, -25.6);
      const rearSkirt = new THREE.Mesh(new THREE.PlaneGeometry(40.8, 0.95), maroonTrimMat);
      rearSkirt.position.set(0, 0.475, -25.56);
      g.add(rearLiner, rearSkirt);

      // Internal staircase leading up to 1st-floor enclosed Gym (NE corner)
      for (let s = 0; s < 14; s++) {
        const sh = ((s + 1) / 14) * h;
        const step = new THREE.Mesh(new THREE.BoxGeometry(2.6, sh, 0.52), m.sandstoneLight);
        step.position.set(17.4, sh * 0.5, -16.5 - s * 0.54);
        g.add(step);
      }
      addSignBoard(g, '↑ 1ST FLOOR: GYM', 'ENCLOSED FITNESS STUDIO', 3.4, 0.72, 17.4, 3.65, -15.8, 0, {
        bg: '#4b151b',
        accent: '#facc15',
        doubleSided: true,
      });

      // Recessed LED panels & ceiling fans
      for (const lz of [-18, -6, 6, 18]) {
        for (const lx of [-13.5, 0, 13.5]) {
          const panel = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.06, 1.05), m.fluorescent);
          panel.position.set(lx, h - 0.05, lz);
          g.add(panel);
        }
      }
      for (const lz of [-14, -4, 6, 16]) {
        for (const lx of [-14.2, 14.2]) {
          addCeilingFan(g, lx, h, lz, m.darkMetal);
        }
      }

      // 6 maroon round columns with Warli folk-art wrap + circular Warli ceiling medallions (r = 2.6m)
      const warliColMat = new THREE.MeshStandardMaterial({
        map: createWarliColumnTexture(),
        roughness: 0.62,
        metalness: 0.04,
      });
      const warliMedMat = new THREE.MeshStandardMaterial({
        map: createWarliMedallionTexture(),
        roughness: 0.58,
        metalness: 0.04,
      });
      const medMaterials = [maroonTrimMat, warliMedMat, warliMedMat];
      for (const lx of [-8.2, 8.2]) {
        for (const lz of [-11.5, 1.5, 14.5]) {
          const col = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.5, h, 18), warliColMat);
          col.position.set(lx, h * 0.5, lz);
          const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.62, 0.3, 18), maroonTrimMat);
          plinth.position.set(lx, 0.15, lz);
          const medallion = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 0.14, 32), medMaterials);
          medallion.position.set(lx, h - 0.09, lz);
          g.add(col, plinth, medallion);
          addOrientedCollider(frame, lx, lz, 1.0, h, 1.0, 'Blue Spring Column');
        }
      }

      // 4 long rows of bright yellow dining tables keeping central 6.4m+ aisle completely open
      const yellowTableMat = new THREE.MeshStandardMaterial({
        color: 0xfacc15,
        roughness: 0.38,
        metalness: 0.06,
      });
      const bsChairs: DiningChairSpec[] = [];
      const bsPalette = [0x16a34a, 0xf97316, 0x1e293b];
      const rowXs: readonly number[] = [-14.8, -5.0, 5.0, 14.8];
      const segZs: readonly number[] = [-9.5, 1.5, 12.5];
      let chairSeed = 0;

      for (const rx of rowXs) {
        for (const sz of segZs) {
          const top = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.07, 7.8), yellowTableMat);
          top.position.set(rx, 0.76, sz);
          top.receiveShadow = true;
          const beam = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 7.2), m.darkMetal);
          beam.position.set(rx, 0.69, sz);
          g.add(top, beam);
          for (const legZ of [-3.3, 0, 3.3]) {
            const leg = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.72, 0.08), m.darkMetal);
            leg.position.set(rx, 0.36, sz + legZ);
            g.add(leg);
          }
          addOrientedCollider(frame, rx, sz, 1.24, 0.9, 7.85, 'Blue Spring Table');

          for (let c = 0; c < 6; c++) {
            const cz = sz - 3.0 + c * 1.2;
            bsChairs.push({
              x: rx - 0.88,
              z: cz,
              rotY: Math.PI * 0.5,
              colorHex: bsPalette[chairSeed % bsPalette.length],
            });
            chairSeed++;
            bsChairs.push({
              x: rx + 0.88,
              z: cz,
              rotY: -Math.PI * 0.5,
              colorHex: bsPalette[chairSeed % bsPalette.length],
            });
            chairSeed++;
          }
        }
      }
      addInstancedDiningChairs(g, bsChairs, m.darkMetal);

      // Stainless-steel rear serving counters & sneeze-guards along -Z wall
      const sneezeMat = new THREE.MeshStandardMaterial({
        color: 0xdff2fa,
        transparent: true,
        opacity: 0.35,
        roughness: 0.1,
        side: THREE.DoubleSide,
      });
      for (const cx of [-11.0, 0.0, 11.0]) {
        const counter = new THREE.Mesh(new THREE.BoxGeometry(9.0, 0.95, 1.3), steelMat);
        counter.position.set(cx, 0.475, -22.2);
        const sneeze = new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.44, 0.07), sneezeMat);
        sneeze.position.set(cx, 1.17, -21.58);
        g.add(counter, sneeze);
        addOrientedCollider(frame, cx, -22.2, 9.05, 1.3, 1.36, 'Blue Spring Buffet Counter');

        for (let t = 0; t < 5; t++) {
          const tray = new THREE.Mesh(
            new THREE.BoxGeometry(1.15, 0.08, 0.7),
            t % 2 === 0 ? yellowChairMat : orangeChairMat
          );
          tray.position.set(cx - 3.2 + t * 1.6, 0.99, -22.2);
          g.add(tray);
        }
      }

      addSignBoard(
        g,
        'BLUE SPRING MESS',
        'BREAKFAST • LUNCH • HI-TEA • DINNER',
        8.6,
        1.45,
        0,
        3.9,
        -25.4,
        0,
        { bg: '#6b1d22', accent: '#facc15' }
      );
      addSignBoard(
        g,
        'BLUE SPRING MESS & GYM',
        'GHS CENTRAL DINING HALL',
        6.8,
        1.25,
        0,
        3.95,
        24.6,
        0,
        { bg: '#6b1d22', accent: '#fbbf24' }
      );

      // 3 interior PointLights
      const bsLight1 = new THREE.PointLight(0xfff4e0, 2.2, 42, 1.2);
      bsLight1.position.set(0, 4.2, -13);
      const bsLight2 = new THREE.PointLight(0xfff4e0, 2.0, 40, 1.2);
      bsLight2.position.set(-10, 4.2, 6);
      const bsLight3 = new THREE.PointLight(0xfff4e0, 2.0, 40, 1.2);
      bsLight3.position.set(10, 4.2, 6);
      g.add(bsLight1, bsLight2, bsLight3);

      // Interactable near center buffet counter
      const [ix, iz] = toWorld(frame, 0, -19.2);
      interactables.push({
        id: 'blue-spring-meal',
        label: 'Grab Blue Spring Mess Meal',
        position: { x: ix, y, z: iz },
        radius: 5.0,
        onInteract: (ctx) => {
          ctx.playChime(true);
          ctx.grantSpeedBoost(25, 'Blue Spring Thali Boost');
          ctx.showToast(
            'Blue Spring Mess & Gym',
            'Fresh Rajasthani Thali Served!',
            'Dal baati, paneer & cold nimbu pani — +25s speed boost active!'
          );
        },
      });

      root.add(g);
    }
  }

  // =========================================================================
  // 8. BLUE DOVE MESS & GYM DINING HALL (REAL_BUILDINGS id === 1356153775)
  //    Coral floral columns + red ceiling lattice + peacock mural + yellow chairs
  // =========================================================================
  {
    const bd = REAL_BUILDINGS.find((b) => b.id === 1356153775);
    if (bd) {
      const y = 0.25;
      const h = 4.95;
      const rotY = Math.atan2(0.937, -0.350); // local +Z points East toward ramp entrance
      const frame = makeOrientedFrame(-318.1, 289.1, y, rotY);

      registerInteriorPolyZone({
        poly: bd.polygon,
        y,
        surface: 'marble',
        label: 'Blue Dove Mess & Gym',
      });

      const g = new THREE.Group();
      g.name = 'BlueDoveMessInterior';
      g.position.set(frame.cx, y, frame.cz);
      g.rotation.y = rotY;

      // Cream/gray checkerboard tile floor & bright white ceiling
      const bdTileTex = createTileFloorTexture('#f2ede4', '#d8d4cc', '#b8b2a8', 12, 7);
      const bdTileMat = new THREE.MeshStandardMaterial({
        map: bdTileTex,
        roughness: 0.26,
        metalness: 0.06,
      });
      const floor = new THREE.Mesh(new THREE.BoxGeometry(49.0, 0.12, 27.2), bdTileMat);
      floor.position.set(0, -0.06, 0);
      floor.receiveShadow = true;
      const ceiling = new THREE.Mesh(new THREE.BoxGeometry(49.0, 0.16, 27.2), m.creamCeiling);
      ceiling.position.set(0, h + 0.08, 0);
      ceiling.receiveShadow = true;
      g.add(floor, ceiling);

      // Rear mural wall liner only — sides stay OPEN-AIR!
      const coralMat = new THREE.MeshStandardMaterial({ color: 0xd95b43, roughness: 0.56 });
      const redLatticeMat = new THREE.MeshStandardMaterial({ color: 0xc0392b, roughness: 0.5 });
      const rearLiner = new THREE.Mesh(new THREE.PlaneGeometry(48.6, h), m.whitePlaster);
      rearLiner.position.set(0, h * 0.5, -13.25);
      g.add(rearLiner);

      // Internal staircase leading up to 1st-floor enclosed Gym (corner by rear mural)
      for (let s = 0; s < 14; s++) {
        const sh = ((s + 1) / 14) * h;
        const step = new THREE.Mesh(new THREE.BoxGeometry(2.6, sh, 0.52), m.sandstoneLight);
        step.position.set(17.2, sh * 0.5, -4.5 - s * 0.54);
        g.add(step);
      }
      addSignBoard(g, '↑ 1ST FLOOR: GYM', 'ENCLOSED FITNESS STUDIO', 3.4, 0.72, 17.2, 3.65, -3.9, 0, {
        bg: '#7f1d1d',
        accent: '#facc15',
        doubleSided: true,
      });

      // Subtle red geometric ceiling lattice strips + LED panels + fans
      for (const lz of [-9.5, -3.2, 3.2, 9.5]) {
        const beam = new THREE.Mesh(new THREE.BoxGeometry(46.0, 0.12, 0.22), redLatticeMat);
        beam.position.set(0, h - 0.07, lz);
        g.add(beam);
      }
      for (const lx of [-18, -9, 0, 9, 18]) {
        const beam = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 25.0), redLatticeMat);
        beam.position.set(lx, h - 0.07, 0);
        g.add(beam);
      }
      for (const lz of [-6.4, 6.4]) {
        for (const lx of [-13.5, -4.5, 4.5, 13.5]) {
          const panel = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.06, 0.95), m.fluorescent);
          panel.position.set(lx, h - 0.05, lz);
          g.add(panel);
          addCeilingFan(g, lx, h - 0.04, lz === -6.4 ? -9.5 : 9.5, m.darkMetal);
        }
      }

      // Large peacock garden wall mural (14m × 3.8m) centered on rear -Z wall
      const muralMat = new THREE.MeshStandardMaterial({
        map: createPeacockMuralTexture(),
        roughness: 0.68,
        metalness: 0.02,
      });
      const muralFrame = new THREE.Mesh(new THREE.BoxGeometry(14.5, 4.15, 0.1), m.wood);
      muralFrame.position.set(0, 2.65, -13.18);
      const muralPlane = new THREE.Mesh(new THREE.PlaneGeometry(14.0, 3.8), muralMat);
      muralPlane.position.set(0, 2.65, -13.11);
      g.add(muralFrame, muralPlane);

      // 6 coral round columns with Blue Dove stencil wrap, coral circular medallions & dual TV screens
      const bdColMat = new THREE.MeshStandardMaterial({
        map: createBlueDoveColumnTexture(),
        roughness: 0.6,
        metalness: 0.04,
      });
      const tvScreenMat = new THREE.MeshStandardMaterial({
        color: 0x0b1628,
        emissive: new THREE.Color(0x1d4ed8),
        emissiveIntensity: 0.35,
        roughness: 0.18,
      });
      const bdCols: readonly [number, number][] = [
        [-13.5, -4.8],
        [-13.5, 4.8],
        [-4.8, 0.0],
        [4.8, 0.0],
        [13.5, -4.8],
        [13.5, 4.8],
      ];
      for (const [lx, lz] of bdCols) {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.48, h, 18), bdColMat);
        col.position.set(lx, h * 0.5, lz);
        const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.6, 0.28, 18), m.creamCeiling);
        plinth.position.set(lx, 0.14, lz);
        const medOuter = new THREE.Mesh(new THREE.CylinderGeometry(2.05, 2.05, 0.14, 28), coralMat);
        medOuter.position.set(lx, h - 0.09, lz);
        const medInner = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.35, 0.16, 28), m.creamCeiling);
        medInner.position.set(lx, h - 0.11, lz);
        g.add(col, plinth, medOuter, medInner);
        addOrientedCollider(frame, lx, lz, 0.96, h, 0.96, 'Blue Dove Column');

        // Dual angled black flat-screen TV monitors mounted on columns
        for (const side of [-1, 1]) {
          const tvG = new THREE.Group();
          tvG.position.set(lx + side * 0.58, 3.05, lz + 0.15);
          tvG.rotation.y = side * 0.62;
          const bezel = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.7, 0.07), m.darkMetal);
          const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.06, 0.58), tvScreenMat);
          screen.position.z = 0.04;
          tvG.add(bezel, screen);
          g.add(tvG);
        }
      }

      // Cream-top dining tables + InstancedMesh bright yellow chairs keeping central 6.2m+ aisle open
      const creamTableMat = new THREE.MeshStandardMaterial({
        color: 0xf5efe2,
        roughness: 0.36,
        metalness: 0.05,
      });
      const bdChairs: DiningChairSpec[] = [];
      const bdTableXs: readonly number[] = [-9.6, 9.6];
      const bdTableZs: readonly number[] = [-8.4, -2.8, 2.8, 8.4];

      for (const tx of bdTableXs) {
        for (const tz of bdTableZs) {
          const top = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.07, 1.2), creamTableMat);
          top.position.set(tx, 0.76, tz);
          top.receiveShadow = true;
          const legL = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.74, 0.98), m.darkMetal);
          legL.position.set(tx - 2.1, 0.37, tz);
          const legR = legL.clone();
          legR.position.x = tx + 2.1;
          g.add(top, legL, legR);
          addOrientedCollider(frame, tx, tz, 4.86, 0.9, 1.24, 'Blue Dove Dining Table');

          for (let c = 0; c < 4; c++) {
            const cx = tx - 1.65 + c * 1.1;
            bdChairs.push({ x: cx, z: tz - 0.88, rotY: 0, colorHex: 0xfacc15 });
            bdChairs.push({ x: cx, z: tz + 0.88, rotY: Math.PI, colorHex: 0xfacc15 });
          }
        }
      }
      addInstancedDiningChairs(g, bdChairs, m.darkMetal);

      // Stainless-steel serving counters on side wings (localX = ±20)
      const sneezeMat = new THREE.MeshStandardMaterial({
        color: 0xdff2fa,
        transparent: true,
        opacity: 0.35,
        roughness: 0.1,
        side: THREE.DoubleSide,
      });
      for (const side of [-1, 1]) {
        const cx = side * 20.0;
        const counter = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.95, 13.0), steelMat);
        counter.position.set(cx, 0.475, 0);
        const sneeze = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.44, 12.6), sneezeMat);
        sneeze.position.set(cx - side * 0.62, 1.17, 0);
        g.add(counter, sneeze);
        addOrientedCollider(frame, cx, 0, 1.36, 1.3, 13.05, 'Blue Dove Serving Counter');

        for (let t = 0; t < 6; t++) {
          const tray = new THREE.Mesh(
            new THREE.BoxGeometry(0.7, 0.08, 1.25),
            t % 2 === 0 ? yellowChairMat : orangeChairMat
          );
          tray.position.set(cx, 0.99, -4.5 + t * 1.8);
          g.add(tray);
        }
      }

      addSignBoard(
        g,
        'BLUE DOVE MESS',
        'GHS DINING & LATE-NIGHT MAGGI',
        6.4,
        1.2,
        23.8,
        3.85,
        0,
        -Math.PI * 0.5,
        { bg: '#9a3412', accent: '#facc15' }
      );
      addSignBoard(
        g,
        'NIGHT CANTEEN',
        'MAGGI • PARATHA • CHAI • SHAKES',
        6.4,
        1.2,
        -23.8,
        3.85,
        0,
        Math.PI * 0.5,
        { bg: '#9a3412', accent: '#facc15' }
      );

      // 3 interior PointLights
      const bdLight1 = new THREE.PointLight(0xfff4e2, 2.2, 38, 1.2);
      bdLight1.position.set(0, 4.2, 2.0);
      const bdLight2 = new THREE.PointLight(0xfff4e2, 2.1, 36, 1.2);
      bdLight2.position.set(-13, 4.2, -2.0);
      const bdLight3 = new THREE.PointLight(0xfff4e2, 2.1, 36, 1.2);
      bdLight3.position.set(13, 4.2, -2.0);
      g.add(bdLight1, bdLight2, bdLight3);

      // Interactable near right serving counter
      const [ix, iz] = toWorld(frame, 17.5, 0.0);
      interactables.push({
        id: 'blue-dove-maggi',
        label: 'Grab Blue Dove Late-Night Maggi',
        position: { x: ix, y, z: iz },
        radius: 5.0,
        onInteract: (ctx) => {
          ctx.playChime(true);
          ctx.grantSpeedBoost(25, 'Blue Dove Maggi Boost');
          ctx.showToast(
            'Blue Dove Mess & Gym',
            'Hot Cheese Maggi & Chai!',
            'Late-night Blue Dove fuel unlocked — +25s speed boost active!'
          );
        },
      });

      root.add(g);
    }
  }

  return { interactables };
}
