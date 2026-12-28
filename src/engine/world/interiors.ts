import * as THREE from 'three';
import type { InteractableItem } from '@/types/campus';
import { getMaterials } from '@/engine/core/materials';
import {
  createBlueDoveCeilingLatticeTexture,
  createBlueDoveColumnTexture,
  createBlueDoveDiamondFloorTexture,
  createBlueSpringNourishMuralTexture,
  createKnowledgeCeilingMuralTexture,
  createPeacockMuralTexture,
  createSignTexture,
  createWarliColumnTexture,
  createWarliMedallionTexture,
  createWoodSlatCladdingTexture,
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
  //    3-Story Rounded-Triangle Sunlit Atrium, Wood-Slat Balconies,
  //    Clerestory Ring, World-Map Ceiling Mural & 14 Floating Open Books
  // =========================================================================
  {
    const kc = REAL_BUILDINGS.find((b) => b.id === 1581553392);
    if (kc) {
      const y = 0.25;
      const totalH = 12.6;
      const level1Y = 4.35; // world y = 4.60 (matches terrain.ts)
      const level2Y = 8.55; // world y = 8.80
      const rotY = Math.atan2(-0.948, 0.316); // local +Z points West toward entrance (160.1, 65.95)
      const frame = makeOrientedFrame(177.5, 61.0, y, rotY);

      registerInteriorPolyZone({
        poly: kc.polygon,
        y,
        surface: 'marble',
        label: 'New Knowledge Centre',
      });

      // Local-frame helpers
      const localPoly: [number, number][] = kc.polygon.map(([wx, wz]) => {
        const dx = wx - frame.cx;
        const dz = wz - frame.cz;
        return [dx * frame.cos - dz * frame.sin, dx * frame.sin + dz * frame.cos];
      });

      const holeCX = -3.0;
      const holeCZ = 0.0;
      const holeRX = 9.0;
      const holeRZ = 10.0;
      const sampleRoundedTriangle = (scale = 1.0, segments = 36): [number, number][] => {
        const pts: [number, number][] = [];
        for (let i = 0; i < segments; i++) {
          const theta = (i / segments) * Math.PI * 2;
          const r = 1 / (1 + 0.14 * Math.cos(3 * theta));
          pts.push([
            holeCX + Math.cos(theta) * holeRX * r * scale,
            holeCZ + Math.sin(theta) * holeRZ * r * scale,
          ]);
        }
        return pts;
      };

      const makeShapeFromXZ = (pts: readonly [number, number][], uvScale = 1): THREE.Shape => {
        const v2 = pts.map(([lx, lz]) => new THREE.Vector2(lx, -lz));
        if (THREE.ShapeUtils.isClockWise(v2)) v2.reverse();
        const s = new THREE.Shape(v2.map((p) => new THREE.Vector2(p.x * uvScale, p.y * uvScale)));
        s.closePath();
        return s;
      };

      const makeHolePathFromXZ = (pts: readonly [number, number][]): THREE.Path => {
        const v2 = pts.map(([lx, lz]) => new THREE.Vector2(lx, -lz));
        if (!THREE.ShapeUtils.isClockWise(v2)) v2.reverse();
        const p = new THREE.Path(v2);
        p.closePath();
        return p;
      };

      const scaleExtrudeUVs = (geo: THREE.BufferGeometry, uvScale: number): void => {
        const uv = geo.attributes.uv;
        if (!uv) return;
        for (let i = 0; i < uv.count; i++) {
          uv.setXY(i, uv.getX(i) * uvScale, uv.getY(i) * uvScale);
        }
        uv.needsUpdate = true;
      };

      // Builds a smooth closed vertical ribbon wall along an XZ loop (1 draw call, clean wrapping UVs)
      const createClosedRibbon = (
        pts: readonly [number, number][],
        yBot: number,
        yTop: number,
        uRepeat: number,
        mat: THREE.Material
      ): THREE.Mesh => {
        const n = pts.length;
        const positions: number[] = [];
        const uvs: number[] = [];
        const indices: number[] = [];
        let perim = 0;
        const cum: number[] = [0];
        for (let i = 0; i < n; i++) {
          const a = pts[i];
          const b = pts[(i + 1) % n];
          perim += Math.hypot(b[0] - a[0], b[1] - a[1]);
          cum.push(perim);
        }
        for (let i = 0; i <= n; i++) {
          const [px, pz] = pts[i % n];
          const u = (cum[i] / (perim || 1)) * uRepeat;
          positions.push(px, yBot, pz, px, yTop, pz);
          uvs.push(u, 0, u, 1);
          if (i < n) {
            const b = i * 2;
            indices.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
          }
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        geo.setIndex(indices);
        geo.computeVertexNormals();
        return new THREE.Mesh(geo, mat);
      };

      const createClosedRailTube = (
        pts: readonly [number, number][],
        yPos: number,
        radius: number,
        mat: THREE.Material
      ): THREE.Mesh => {
        const curve = new THREE.CatmullRomCurve3(
          pts.map(([px, pz]) => new THREE.Vector3(px, yPos, pz)),
          true
        );
        return new THREE.Mesh(new THREE.TubeGeometry(curve, pts.length * 2, radius, 8, true), mat);
      };

      // Shared Knowledge Centre materials (warm sunlit modern library palette)
      const terrazzoTex = createTileFloorTexture('#f5f0e6', '#ebe3d5', '#d4cab9', 10, 12);
      const terrazzoFloorMat = new THREE.MeshStandardMaterial({
        map: terrazzoTex,
        roughness: 0.24,
        metalness: 0.05,
        side: THREE.DoubleSide,
      });
      const brightWhiteCeilingMat = new THREE.MeshStandardMaterial({
        color: 0xfbfaf7,
        emissive: new THREE.Color(0xfff8ee),
        emissiveIntensity: 0.42,
        roughness: 0.72,
        metalness: 0.02,
        side: THREE.DoubleSide,
      });
      const whiteTrimMat = new THREE.MeshStandardMaterial({
        color: 0xf8f6f2,
        emissive: new THREE.Color(0xfff8ee),
        emissiveIntensity: 0.22,
        roughness: 0.42,
        metalness: 0.04,
      });
      const woodSlatMat = new THREE.MeshStandardMaterial({
        map: createWoodSlatCladdingTexture(5, 1),
        roughness: 0.52,
        metalness: 0.06,
        side: THREE.DoubleSide,
      });
      const oakMat = new THREE.MeshStandardMaterial({
        color: 0xc28e5b,
        roughness: 0.48,
        metalness: 0.04,
      });
      const oakDarkMat = new THREE.MeshStandardMaterial({
        color: 0x8f6239,
        roughness: 0.52,
        metalness: 0.05,
      });
      const marbleDeskMat = new THREE.MeshStandardMaterial({
        color: 0xf4f1ea,
        roughness: 0.18,
        metalness: 0.06,
      });
      const bronzeMat = new THREE.MeshStandardMaterial({
        color: 0x2f2823,
        roughness: 0.34,
        metalness: 0.68,
      });
      const brassMat = new THREE.MeshStandardMaterial({
        color: 0xcfa04a,
        roughness: 0.26,
        metalness: 0.82,
      });
      const brassGlowMat = new THREE.MeshStandardMaterial({
        color: 0xfff3d4,
        emissive: new THREE.Color(0xffdfa0),
        emissiveIntensity: 0.85,
        roughness: 0.3,
      });
      const clearGlassMat = new THREE.MeshStandardMaterial({
        color: 0xe6f4fc,
        transparent: true,
        opacity: 0.28,
        roughness: 0.08,
        metalness: 0.15,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const clerestoryGlassMat = new THREE.MeshStandardMaterial({
        color: 0xe6f5ff,
        emissive: new THREE.Color(0xd8f0ff),
        emissiveIntensity: 0.72,
        roughness: 0.1,
        metalness: 0.08,
        side: THREE.DoubleSide,
      });
      const planterMat = new THREE.MeshStandardMaterial({ color: 0xf2eee6, roughness: 0.38 });
      const soilMat = new THREE.MeshStandardMaterial({ color: 0x3b2d22, roughness: 0.92 });
      const leafMat = new THREE.MeshStandardMaterial({ color: 0x2f7d43, roughness: 0.68 });
      const leafLightMat = new THREE.MeshStandardMaterial({ color: 0x4ca65a, roughness: 0.62 });

      const kcWorld = new THREE.Group();
      kcWorld.name = 'NewKnowledgeCentreInterior';
      kcWorld.add(createPolygonSlab(kc.polygon, 0.14, y - 0.14, 0.022, terrazzoFloorMat));

      const g = new THREE.Group();
      g.position.set(frame.cx, y, frame.cz);
      g.rotation.y = rotY;
      kcWorld.add(g);

      // -------------------------------------------------------------------
      // Two Open Rounded-Triangle Atrium Balconies (Level 1 & Level 2)
      // -------------------------------------------------------------------
      const innerRimPts = sampleRoundedTriangle(1.0, 36);
      const stairCutoutPts: readonly [number, number][] = [
        [9.1, -5.9],
        [12.7, -5.9],
        [12.7, 6.3],
        [9.1, 6.3],
      ];

      const buildAtriumBalcony = (topY: number, includeStairHole: boolean): void => {
        const floorShape = makeShapeFromXZ(localPoly);
        floorShape.holes.push(makeHolePathFromXZ(innerRimPts));
        if (includeStairHole) {
          floorShape.holes.push(makeHolePathFromXZ(stairCutoutPts));
        }

        // Top terrazzo deck (0.36m) + bright white underside soffit (0.06m) = 0.42m total
        const floorGeo = new THREE.ExtrudeGeometry(floorShape, { depth: 0.36, bevelEnabled: false });
        scaleExtrudeUVs(floorGeo, 0.022);
        floorGeo.rotateX(-Math.PI * 0.5);
        const floorMesh = new THREE.Mesh(floorGeo, terrazzoFloorMat);
        floorMesh.position.y = topY - 0.36;
        floorMesh.receiveShadow = true;
        g.add(floorMesh);

        const soffitGeo = new THREE.ExtrudeGeometry(floorShape, { depth: 0.06, bevelEnabled: false });
        soffitGeo.rotateX(-Math.PI * 0.5);
        const soffitMesh = new THREE.Mesh(soffitGeo, brightWhiteCeilingMat);
        soffitMesh.position.y = topY - 0.42;
        g.add(soffitMesh);

        // Curved warm teak wood-slat fascia (0.64m tall) inset inward (0.982) so zero Z-fighting with balcony slab!
        const fasciaRimPts = sampleRoundedTriangle(0.982, 36);
        const fascia = createClosedRibbon(fasciaRimPts, topY - 0.46, topY + 0.18, 1.0, woodSlatMat);
        g.add(fascia);

        // Crisp white sculpted upper & lower lip rims bridging slab seam cleanly
        g.add(createClosedRailTube(sampleRoundedTriangle(0.991, 36), topY + 0.18, 0.12, whiteTrimMat));
        g.add(createClosedRailTube(sampleRoundedTriangle(0.991, 36), topY - 0.43, 0.08, whiteTrimMat));

        // Frameless clear glass balustrade (1.08m high) + slim dark-bronze handrail
        const glassBalustrade = createClosedRibbon(fasciaRimPts, topY + 0.22, topY + 1.08, 1.0, clearGlassMat);
        g.add(glassBalustrade);
        g.add(createClosedRailTube(fasciaRimPts, topY + 1.08, 0.036, bronzeMat));

        // 18 slim bronze vertical glass stanchions
        const postGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.92, 6);
        const postInst = new THREE.InstancedMesh(postGeo, bronzeMat, 18);
        const pd = new THREE.Object3D();
        for (let i = 0; i < 18; i++) {
          const [px, pz] = fasciaRimPts[i * 2];
          pd.position.set(px, topY + 0.62, pz);
          pd.rotation.set(0, 0, 0);
          pd.scale.set(1, 1, 1);
          pd.updateMatrix();
          postInst.setMatrixAt(i, pd.matrix);
        }
        postInst.instanceMatrix.needsUpdate = true;
        g.add(postInst);

        // Flush warm-white circular LED soffit downlights around walkway underside
        const ledPts = sampleRoundedTriangle(1.42, 12);
        const ledGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.04, 14);
        for (const [lx, lz] of ledPts) {
          if (lx > -19 && lx < 22 && lz > -23 && lz < 16) {
            if (includeStairHole && lx > 8.6 && lx < 13.2 && lz > -6.4 && lz < 6.8) continue;
            const led = new THREE.Mesh(ledGeo, m.fluorescent);
            led.position.set(lx, topY - 0.43, lz);
            g.add(led);
          }
        }
      };

      buildAtriumBalcony(level1Y, true);
      buildAtriumBalcony(level2Y, false);

      // Register Level 1 rounded-triangle rim safety colliders
      for (let i = 0; i < innerRimPts.length; i++) {
        const a = innerRimPts[i];
        const b = innerRimPts[(i + 1) % innerRimPts.length];
        addOrientedWallSegment(frame, a[0], a[1], b[0], b[1], 0.12, 1.25, `KC L1 Atrium Rim ${i}`, level1Y);
      }

      // -------------------------------------------------------------------
      // Top Clerestory Daylight Window Ring (8.65 .. 12.35m)
      // -------------------------------------------------------------------
      const clerePts = sampleRoundedTriangle(1.12, 36);
      const clereRing = createClosedRibbon(clerePts, 8.65, totalH - 0.25, 1.0, clerestoryGlassMat);
      g.add(clereRing);

      // White soffit collar bridging Level 2 opening to clerestory base
      const collarShape = makeShapeFromXZ(clerePts);
      collarShape.holes.push(makeHolePathFromXZ(innerRimPts));
      const collarGeo = new THREE.ExtrudeGeometry(collarShape, { depth: 0.14, bevelEnabled: false });
      collarGeo.rotateX(-Math.PI * 0.5);
      const collarMesh = new THREE.Mesh(collarGeo, whiteTrimMat);
      collarMesh.position.y = 8.55;
      g.add(collarMesh);

      // 28 crisp dark-bronze vertical mullions + top/bottom transoms
      const mullionPts = sampleRoundedTriangle(1.108, 28);
      const mulGeo = new THREE.BoxGeometry(0.11, 3.74, 0.16);
      const mulInst = new THREE.InstancedMesh(mulGeo, bronzeMat, mullionPts.length);
      const md = new THREE.Object3D();
      for (let i = 0; i < mullionPts.length; i++) {
        const [mx, mz] = mullionPts[i];
        const nxt = mullionPts[(i + 1) % mullionPts.length];
        md.position.set(mx, 10.5, mz);
        md.rotation.set(0, Math.atan2(nxt[0] - mx, nxt[1] - mz), 0);
        md.scale.set(1, 1, 1);
        md.updateMatrix();
        mulInst.setMatrixAt(i, md.matrix);
      }
      mulInst.instanceMatrix.needsUpdate = true;
      g.add(mulInst);
      g.add(createClosedRailTube(mullionPts, 8.72, 0.06, bronzeMat));
      g.add(createClosedRailTube(mullionPts, 12.28, 0.06, bronzeMat));

      // -------------------------------------------------------------------
      // Bright White Outer Ceiling, Rounded-Triangle Mural & Cove Border
      // -------------------------------------------------------------------
      const muralY = totalH - 0.18; // 12.42m
      const ceilShape = makeShapeFromXZ(localPoly);
      const ceilGeo = new THREE.ExtrudeGeometry(ceilShape, { depth: 0.14, bevelEnabled: false });
      ceilGeo.rotateX(-Math.PI * 0.5);
      const ceilDeck = new THREE.Mesh(ceilGeo, brightWhiteCeilingMat);
      ceilDeck.position.y = totalH - 0.08;
      g.add(ceilDeck);

      // Mural fitted strictly inside the rounded-triangle cove (1.13x) so zero square corners bleed out
      const muralPts = sampleRoundedTriangle(1.14, 48);
      const muralShape = makeShapeFromXZ(muralPts);
      const muralGeo = new THREE.ShapeGeometry(muralShape, 1);
      muralGeo.computeBoundingBox();
      if (muralGeo.boundingBox) {
        const bb = muralGeo.boundingBox;
        const spanX = bb.max.x - bb.min.x || 1;
        const spanY = bb.max.y - bb.min.y || 1;
        const pos = muralGeo.attributes.position;
        const uv = muralGeo.attributes.uv;
        for (let i = 0; i < pos.count; i++) {
          uv.setXY(i, (pos.getX(i) - bb.min.x) / spanX, (pos.getY(i) - bb.min.y) / spanY);
        }
        uv.needsUpdate = true;
      }
      muralGeo.rotateX(-Math.PI * 0.5);
      const muralTex = createKnowledgeCeilingMuralTexture();
      const muralMat = new THREE.MeshStandardMaterial({
        map: muralTex,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: muralTex,
        emissiveIntensity: 0.42,
        roughness: 0.65,
        metalness: 0.02,
        side: THREE.DoubleSide,
      });
      const muralMesh = new THREE.Mesh(muralGeo, muralMat);
      muralMesh.position.y = muralY;
      g.add(muralMesh);

      // Sculpted white rounded-triangle cove border right below mural
      const coveOuterPts = sampleRoundedTriangle(1.26, 36);
      const coveInnerPts = sampleRoundedTriangle(1.06, 36);
      const coveShape = makeShapeFromXZ(coveOuterPts);
      coveShape.holes.push(makeHolePathFromXZ(coveInnerPts));
      const coveGeo = new THREE.ExtrudeGeometry(coveShape, { depth: 0.22, bevelEnabled: false });
      coveGeo.rotateX(-Math.PI * 0.5);
      const coveMesh = new THREE.Mesh(coveGeo, brightWhiteCeilingMat);
      coveMesh.position.y = totalH - 0.3;
      g.add(coveMesh);

      // -------------------------------------------------------------------
      // 14 Sculptural 3D Floating Open Books Suspended on Steel Wires
      // -------------------------------------------------------------------
      const wireMat = new THREE.MeshStandardMaterial({ color: 0xbac2cc, roughness: 0.35, metalness: 0.85 });
      const pageCreamMat = new THREE.MeshStandardMaterial({
        color: 0xfbf5e6,
        emissive: new THREE.Color(0xfff5dc),
        emissiveIntensity: 0.16,
        roughness: 0.72,
        side: THREE.DoubleSide,
      });

      const addFloatingOpenBook = (
        parent: THREE.Object3D,
        bx: number,
        by: number,
        bz: number,
        scale: number,
        coverHex: number,
        rotX: number,
        rotY: number,
        rotZ: number
      ): void => {
        const dropLen = Math.max(0.2, muralY - by);
        const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, dropLen, 5), wireMat);
        wire.position.set(bx, by + dropLen * 0.5, bz);
        parent.add(wire);

        const book = new THREE.Group();
        book.position.set(bx, by, bz);
        book.rotation.set(rotX, rotY, rotZ);
        book.scale.setScalar(scale);

        const coverMat = new THREE.MeshStandardMaterial({
          color: coverHex,
          roughness: 0.48,
          metalness: 0.08,
        });

        // Spine
        const spine = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.04, 0.62), coverMat);
        book.add(spine);

        // Two angled hardcover boards
        for (const side of [-1, 1]) {
          const cover = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.032, 0.64), coverMat);
          const pivot = new THREE.Group();
          pivot.position.set(side * 0.05, 0.01, 0);
          pivot.rotation.z = side * 0.42;
          cover.position.set(side * 0.23, 0, 0);
          pivot.add(cover);
          book.add(pivot);

          // 3 fanned arched cream page sheets per side (6 total)
          for (let p = 0; p < 3; p++) {
            const page = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.012, 0.58), pageCreamMat);
            const pPivot = new THREE.Group();
            pPivot.position.set(side * 0.04, 0.025 + p * 0.01, 0);
            pPivot.rotation.z = side * (0.48 + (2 - p) * 0.16);
            page.position.set(side * 0.21, 0, 0);
            pPivot.add(page);
            book.add(pPivot);
          }
        }
        parent.add(book);
      };

      const bookCovers = [0x6d7ba3, 0xd29b9b, 0x7a2634, 0xeee4d0, 0x4a7d8a, 0xd8a350];
      const floatingBookSpecs: ReadonlyArray<[number, number, number, number, number, number, number]> = [
        [-3.0, 11.4, -0.4, 1.38, 0.14, 0.2, -0.1],
        [-5.2, 10.7, 1.9, 1.16, -0.18, 1.1, 0.14],
        [-0.8, 10.2, 2.2, 1.24, 0.22, -0.8, 0.12],
        [-1.1, 11.2, -2.5, 1.12, -0.12, 2.1, -0.18],
        [-5.8, 9.6, -2.1, 1.08, 0.18, 0.7, -0.12],
        [-7.5, 10.9, 0.2, 1.22, -0.2, 1.6, 0.08],
        [0.9, 9.4, 0.3, 1.18, 0.15, -1.5, -0.14],
        [-3.2, 9.0, 4.3, 1.1, -0.16, 0.3, 0.16],
        [-3.4, 9.9, -4.6, 1.16, 0.2, 2.6, -0.1],
        [-6.6, 8.8, 3.8, 0.98, 0.24, -0.5, -0.16],
        [0.1, 11.6, 4.1, 1.04, -0.1, 1.2, 0.12],
        [-8.3, 10.1, -2.9, 0.95, 0.12, -2.1, 0.1],
        [1.4, 10.6, -2.8, 1.02, -0.22, 0.9, -0.14],
        [-3.0, 8.65, 1.5, 1.28, 0.08, -1.1, 0.06],
      ];
      for (let i = 0; i < floatingBookSpecs.length; i++) {
        const [bx, by, bz, sc, rx, ry, rz] = floatingBookSpecs[i];
        addFloatingOpenBook(g, bx, by, bz, sc, bookCovers[i % bookCovers.length], rx, ry, rz);
      }

      // -------------------------------------------------------------------
      // Walkable Open Timber & Glass Grand Staircase
      // lx ∈ [9.2, 12.6], lz = 6.2 → -5.8, localY = 0 → 4.35
      // -------------------------------------------------------------------
      const stairSteps = 24;
      const stairZStart = 6.2;
      const stairZEnd = -5.8;
      const stairSpanZ = stairZStart - stairZEnd; // 12.0
      const treadD = stairSpanZ / stairSteps; // 0.50
      const stairW = 3.4;
      const stairCX = 10.9;
      for (let i = 0; i < stairSteps; i++) {
        const top = ((i + 1) / stairSteps) * level1Y;
        const tread = new THREE.Mesh(new THREE.BoxGeometry(stairW, 0.09, treadD + 0.02), oakMat);
        tread.position.set(stairCX, top - 0.045, stairZStart - (i + 0.5) * treadD);
        tread.receiveShadow = true;
        g.add(tread);
      }

      // Twin angled dark-steel stringers
      const slopeLen = Math.hypot(stairSpanZ, level1Y);
      const slopeAng = Math.atan2(level1Y, stairSpanZ);
      for (const sx of [9.36, 12.44]) {
        const stringer = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.28, slopeLen + 0.2), bronzeMat);
        stringer.position.set(sx, level1Y * 0.5 - 0.16, (stairZStart + stairZEnd) * 0.5);
        stringer.rotation.x = slopeAng;
        g.add(stringer);
      }

      // Sloped frameless glass balustrades & bronze handrails on West (open drop) & East sides
      const buildSlopedGlassWall = (xPos: number): void => {
        const verts = new Float32Array([
          xPos, 0.0, stairZStart,
          xPos, 0.0 + 1.08, stairZStart,
          xPos, level1Y + 1.08, stairZEnd,
          xPos, 0.0, stairZStart,
          xPos, level1Y + 1.08, stairZEnd,
          xPos, level1Y, stairZEnd,
        ]);
        const glassGeo = new THREE.BufferGeometry();
        glassGeo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
        glassGeo.computeVertexNormals();
        g.add(new THREE.Mesh(glassGeo, clearGlassMat));

        const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, slopeLen + 0.15, 8), bronzeMat);
        rail.position.set(xPos, level1Y * 0.5 + 1.08, (stairZStart + stairZEnd) * 0.5);
        rail.rotation.x = Math.PI * 0.5 + slopeAng;
        g.add(rail);
      };
      buildSlopedGlassWall(9.2);
      buildSlopedGlassWall(12.6);

      // Level 1 South stairwell edge guardrail (leaving North top landing lz = -5.9 wide open!)
      const l1SouthGlass = new THREE.Mesh(new THREE.BoxGeometry(3.6, 1.02, 0.06), clearGlassMat);
      l1SouthGlass.position.set(10.9, level1Y + 0.55, 6.3);
      const l1SouthRail = new THREE.Mesh(new THREE.BoxGeometry(3.68, 0.06, 0.08), bronzeMat);
      l1SouthRail.position.set(10.9, level1Y + 1.08, 6.3);
      g.add(l1SouthGlass, l1SouthRail);

      addOrientedWallSegment(frame, 9.15, -5.8, 9.15, 6.2, 0.08, 5.6, 'KC Stair West Guardrail', 0);
      addOrientedWallSegment(frame, 12.65, -5.8, 12.65, 6.2, 0.08, 5.6, 'KC Stair East Guardrail', 0);
      addOrientedWallSegment(frame, 9.1, 6.3, 12.7, 6.3, 0.08, 1.25, 'KC L1 Stairwell South Rail', level1Y);

      addSignBoard(
        g,
        '↑ LEVEL 1 & 2',
        'SILENT READING • SKY ATRIUM',
        3.2,
        0.72,
        10.9,
        3.4,
        6.35,
        0,
        { bg: '#2c221b', accent: '#e5b869', doubleSided: true }
      );

      // -------------------------------------------------------------------
      // Warm Modern Ground-Floor Furnishings
      // -------------------------------------------------------------------
      // Curved oak & white-marble RFID Welcome Desk at (-0.8, 12.4) facing +Z entrance
      const deskG = new THREE.Group();
      deskG.position.set(-0.8, 0, 12.4);
      const deskBase = new THREE.Mesh(
        new THREE.CylinderGeometry(2.3, 2.3, 1.02, 24, 1, false, -Math.PI * 0.48, Math.PI * 0.96),
        woodSlatMat
      );
      deskBase.position.y = 0.51;
      const deskCore = new THREE.Mesh(new THREE.BoxGeometry(4.3, 0.98, 1.2), oakDarkMat);
      deskCore.position.set(0, 0.49, 0.15);
      const deskTop = new THREE.Mesh(
        new THREE.CylinderGeometry(2.45, 2.45, 0.1, 24, 1, false, -Math.PI * 0.49, Math.PI * 0.98),
        marbleDeskMat
      );
      deskTop.position.y = 1.06;
      const deskTopBack = new THREE.Mesh(new THREE.BoxGeometry(4.65, 0.1, 1.35), marbleDeskMat);
      deskTopBack.position.set(0, 1.06, 0.15);
      const deskBrass = new THREE.Mesh(
        new THREE.CylinderGeometry(2.34, 2.34, 0.06, 24, 1, true, -Math.PI * 0.48, Math.PI * 0.96),
        brassMat
      );
      deskBrass.position.y = 0.12;
      deskG.add(deskBase, deskCore, deskTop, deskTopBack, deskBrass);

      // Twin sleek RFID checkout screens
      for (const mx of [-1.1, 1.1]) {
        const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.06, 0.24, 8), bronzeMat);
        stand.position.set(mx, 1.22, 0.55);
        const scr = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.36, 0.04), bronzeMat);
        scr.position.set(mx, 1.4, 0.55);
        scr.rotation.x = -0.18;
        const glow = new THREE.Mesh(
          new THREE.PlaneGeometry(0.48, 0.28),
          new THREE.MeshStandardMaterial({
            color: 0x0f2537,
            emissive: new THREE.Color(0x38bdf8),
            emissiveIntensity: 0.48,
          })
        );
        glow.position.set(mx, 1.4, 0.575);
        glow.rotation.x = -0.18;
        deskG.add(stand, scr, glow);
      }
      g.add(deskG);
      addOrientedCollider(frame, -0.8, 12.6, 4.9, 1.25, 2.1, 'KC Welcome Desk');

      addSignBoard(
        g,
        'KNOWLEDGE CENTRE',
        'DIGITAL ARCHIVE • CHECK-IN',
        2.6,
        0.44,
        -0.8,
        0.66,
        14.78,
        0,
        { bg: '#2c221b', accent: '#e5b869', glow: true }
      );

      // 8 warm natural-oak bookshelves stocked with colorful InstancedMesh books
      const bookGeo = new THREE.BoxGeometry(0.16, 0.26, 0.22);
      const bookMat = new THREE.MeshStandardMaterial({ roughness: 0.64, metalness: 0.04 });
      const bookPalette = [0x6d7ba3, 0xc26d5a, 0x3b7a6c, 0xd8a350, 0x7c3e4b, 0x4b6a82, 0xe8dcc4, 0x5c646d];
      const bookDummy = new THREE.Object3D();
      const tmpColor = new THREE.Color();

      const addOakBookshelves = (
        parent: THREE.Object3D,
        shelves: ReadonlyArray<[number, number, number]>,
        baseLocalY: number,
        label: string
      ): void => {
        const inst = new THREE.InstancedMesh(bookGeo, bookMat, shelves.length * 4 * 10);
        let idx = 0;
        for (let s = 0; s < shelves.length; s++) {
          const [sx, sz, sRot] = shelves[s];
          const shelfG = new THREE.Group();
          shelfG.position.set(sx, 0, sz);
          shelfG.rotation.y = sRot;
          const back = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.2, 0.06), oakDarkMat);
          back.position.y = 1.1;
          const sideL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.2, 0.44), oakMat);
          sideL.position.set(-1.18, 1.1, 0);
          const sideR = sideL.clone();
          sideR.position.x = 1.18;
          shelfG.add(back, sideL, sideR);
          for (let t = 0; t < 5; t++) {
            const plank = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.05, 0.46), oakMat);
            plank.position.y = 0.1 + t * 0.5;
            shelfG.add(plank);
          }
          parent.add(shelfG);

          const isRot = Math.abs(Math.sin(sRot)) > 0.5;
          addOrientedCollider(
            frame,
            sx,
            sz,
            isRot ? 0.54 : 2.48,
            2.2,
            isRot ? 2.48 : 0.54,
            label,
            baseLocalY
          );

          const cos = Math.cos(sRot);
          const sin = Math.sin(sRot);
          for (let tier = 0; tier < 4; tier++) {
            const ty = 0.28 + tier * 0.5;
            for (let k = 0; k < 10; k++) {
              const ox = -0.98 + k * 0.215;
              const oz = tier % 2 === 0 ? 0.13 : -0.13;
              bookDummy.position.set(sx + ox * cos + oz * sin, ty, sz - ox * sin + oz * cos);
              bookDummy.rotation.set(0, sRot, (k + tier) % 6 === 0 ? 0.08 : 0);
              bookDummy.scale.set(0.86, 0.84 + ((s + k) % 3) * 0.1, 1);
              bookDummy.updateMatrix();
              inst.setMatrixAt(idx, bookDummy.matrix);
              tmpColor.setHex(bookPalette[(s * 7 + tier * 3 + k) % bookPalette.length]);
              inst.setColorAt(idx, tmpColor);
              idx++;
            }
          }
        }
        inst.count = idx;
        inst.instanceMatrix.needsUpdate = true;
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
        parent.add(inst);
      };

      const gfShelves: ReadonlyArray<[number, number, number]> = [
        [-17.8, 10.5, 0],
        [-17.8, 6.0, 0],
        [-17.8, 1.5, 0],
        [-17.8, -3.0, 0],
        [-17.8, -7.5, 0],
        [-17.8, -12.0, 0],
        [-11.0, -16.8, 0],
        [-5.0, -16.8, 0],
      ];
      addOakBookshelves(g, gfShelves, 0, 'KC Oak Bookshelf');

      // Helper for oak study desk with brass lamp
      const addOakStudyTable = (
        parent: THREE.Object3D,
        tx: number,
        tz: number,
        baseLocalY: number,
        rotTable = 0
      ): void => {
        const tg = new THREE.Group();
        tg.position.set(tx, 0, tz);
        tg.rotation.y = rotTable;
        const top = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.08, 1.15), oakMat);
        top.position.y = 0.76;
        const legL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.74, 0.96), bronzeMat);
        legL.position.set(-0.98, 0.37, 0);
        const legR = legL.clone();
        legR.position.x = 0.98;
        // Warm brass library desk lamp
        const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.04, 12), brassMat);
        lampBase.position.set(0, 0.82, 0);
        const lampStem = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.42, 8), brassMat);
        lampStem.position.set(0, 1.03, 0);
        const lampShade = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.22, 0.14, 14), brassGlowMat);
        lampShade.position.set(0, 1.24, 0);
        tg.add(top, legL, legR, lampBase, lampStem, lampShade);
        parent.add(tg);

        const isRot = Math.abs(Math.sin(rotTable)) > 0.5;
        addOrientedCollider(
          frame,
          tx,
          tz,
          isRot ? 1.2 : 2.36,
          0.96,
          isRot ? 2.36 : 1.2,
          'KC Oak Study Table',
          baseLocalY
        );
      };

      const gfTables: ReadonlyArray<[number, number]> = [
        [-14.5, 14.2],
        [5.8, 12.5],
        [14.8, 12.5],
        [17.8, 6.8],
        [0.0, -13.5],
      ];
      const gfChairs: DiningChairSpec[] = [];
      for (const [tx, tz] of gfTables) {
        addOakStudyTable(g, tx, tz, 0);
        gfChairs.push(
          { x: tx - 0.58, z: tz - 0.82, rotY: 0, colorHex: 0x334155 },
          { x: tx + 0.58, z: tz - 0.82, rotY: 0, colorHex: 0x334155 },
          { x: tx - 0.58, z: tz + 0.82, rotY: Math.PI, colorHex: 0x334155 },
          { x: tx + 0.58, z: tz + 0.82, rotY: Math.PI, colorHex: 0x334155 }
        );
      }

      // 2 glass-and-oak acoustic study pods in the North-West wing
      const addAcousticPod = (px: number, pz: number, label: string): void => {
        const pod = new THREE.Group();
        pod.position.set(px, 0, pz);
        const plinth = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.08, 3.2), oakDarkMat);
        plinth.position.y = 0.04;
        const roof = new THREE.Mesh(new THREE.BoxGeometry(3.3, 0.14, 3.3), oakMat);
        roof.position.y = 2.75;
        const led = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.05, 0.35), m.fluorescent);
        led.position.y = 2.66;
        // Back wall oak acoustic panel, West/East glass, open South doorway (+Z)
        const backPanel = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.7, 0.1), woodSlatMat);
        backPanel.position.set(0, 1.38, -1.55);
        const sideW = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.66, 3.1), clearGlassMat);
        sideW.position.set(-1.56, 1.38, 0);
        const sideE = sideW.clone();
        sideE.position.x = 1.56;
        for (const cx of [-1.56, 1.56]) {
          for (const cz of [-1.56, 1.56]) {
            const post = new THREE.Mesh(new THREE.BoxGeometry(0.11, 2.76, 0.11), oakDarkMat);
            post.position.set(cx, 1.38, cz);
            pod.add(post);
          }
        }
        const pDesk = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.06, 0.8), oakMat);
        pDesk.position.set(0, 0.78, -0.7);
        pod.add(plinth, roof, led, backPanel, sideW, sideE, pDesk);
        g.add(pod);
        addOrientedWallSegment(frame, px - 1.55, pz - 1.55, px + 1.55, pz - 1.55, 0.08, 2.7, `${label} N`);
        addOrientedWallSegment(frame, px - 1.56, pz - 1.55, px - 1.56, pz + 1.55, 0.08, 2.7, `${label} W`);
        addOrientedWallSegment(frame, px + 1.56, pz - 1.55, px + 1.56, pz + 1.55, 0.08, 2.7, `${label} E`);
        gfChairs.push(
          { x: px - 0.5, z: pz + 0.08, rotY: Math.PI, colorHex: 0x3b7a6c },
          { x: px + 0.5, z: pz + 0.08, rotY: Math.PI, colorHex: 0x3b7a6c }
        );
      };
      addAcousticPod(-16.8, -18.8, 'KC Acoustic Pod 1');
      addAcousticPod(-11.4, -22.2, 'KC Acoustic Pod 2');
      addInstancedDiningChairs(g, gfChairs, bronzeMat);

      // 6 indoor leafy Ficus planters around the atrium floor
      const planterPositions: ReadonlyArray<[number, number]> = [
        [-13.5, 8.0],
        [-13.5, -6.5],
        [-3.0, -11.5],
        [6.0, -5.5],
        [6.0, 6.5],
        [14.5, 11.0],
      ];
      for (const [px, pz] of planterPositions) {
        const plant = new THREE.Group();
        plant.position.set(px, 0, pz);
        const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.36, 0.72, 16), planterMat);
        pot.position.y = 0.36;
        const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 0.05, 16), brassMat);
        rim.position.y = 0.71;
        const soil = new THREE.Mesh(new THREE.CylinderGeometry(0.41, 0.41, 0.04, 12), soilMat);
        soil.position.y = 0.7;
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 1.35, 8), oakDarkMat);
        trunk.position.y = 1.35;
        const c1 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.58, 1), leafMat);
        c1.position.set(0, 2.05, 0);
        const c2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.42, 1), leafLightMat);
        c2.position.set(0.28, 2.38, 0.14);
        const c3 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.38, 1), leafMat);
        c3.position.set(-0.26, 2.28, -0.18);
        plant.add(pot, rim, soil, trunk, c1, c2, c3);
        g.add(plant);
        addOrientedCollider(frame, px, pz, 0.96, 1.6, 0.96, 'KC Ficus Planter');
      }

      // -------------------------------------------------------------------
      // Level 1 Balcony Furnishings (localY = 4.35)
      // -------------------------------------------------------------------
      const level1G = new THREE.Group();
      level1G.position.y = level1Y;
      g.add(level1G);

      const l1Shelves: ReadonlyArray<[number, number, number]> = [
        [-19.5, 10.5, Math.PI * 0.5],
        [-19.5, -10.5, Math.PI * 0.5],
        [-14.0, -19.8, 0],
        [19.5, 10.5, Math.PI * 0.5],
      ];
      addOakBookshelves(level1G, l1Shelves, level1Y, 'KC L1 Bookshelf');

      const l1DeskSpecs: ReadonlyArray<[number, number, number]> = [
        [-17.2, 3.5, Math.PI * 0.5],
        [-17.2, -3.5, Math.PI * 0.5],
        [-8.5, -14.8, 0],
        [-1.5, -14.8, 0],
        [16.8, 7.0, 0],
        [16.2, 12.8, 0],
      ];
      const l1Chairs: DiningChairSpec[] = [];
      for (const [tx, tz, rotT] of l1DeskSpecs) {
        addOakStudyTable(level1G, tx, tz, level1Y, rotT);
        const isRot = Math.abs(Math.sin(rotT)) > 0.5;
        if (isRot) {
          l1Chairs.push(
            { x: tx - 0.82, z: tz - 0.58, rotY: Math.PI * 0.5, colorHex: 0x3b7a6c },
            { x: tx - 0.82, z: tz + 0.58, rotY: Math.PI * 0.5, colorHex: 0x3b7a6c }
          );
        } else {
          l1Chairs.push(
            { x: tx - 0.58, z: tz - 0.82, rotY: 0, colorHex: 0x3b7a6c },
            { x: tx + 0.58, z: tz - 0.82, rotY: 0, colorHex: 0x3b7a6c }
          );
        }
      }
      addInstancedDiningChairs(level1G, l1Chairs, bronzeMat);

      // 3 bright warm-daylight atrium PointLights (localY = 3.8, 7.6, 11.4)
      const kcLight1 = new THREE.PointLight(0xfff5e4, 2.4, 38, 1.15);
      kcLight1.position.set(-2.5, 3.8, 2.0);
      const kcLight2 = new THREE.PointLight(0xfff7ea, 2.4, 38, 1.15);
      kcLight2.position.set(-3.0, 7.6, 0.0);
      const kcLight3 = new THREE.PointLight(0xf6fbff, 2.5, 40, 1.1);
      kcLight3.position.set(-3.0, 11.4, 0.0);
      g.add(kcLight1, kcLight2, kcLight3);

      // Ground Desk Archive Interactable
      const [ix, iz] = toWorld(frame, -0.8, 14.2);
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
            'Access granted to 60,000+ journals, IEEE papers & Manipal thesis archives across the 3-story sunlit atrium.'
          );
        },
      });

      // Level 1 Atrium Floating Books Interactable
      const [fbx, fbz] = toWorld(frame, 4.8, -5.0);
      interactables.push({
        id: 'kc-floating-books',
        label: 'Inspect Floating Book Sculpture',
        position: { x: fbx, y: y + level1Y, z: fbz },
        radius: 4.8,
        onInteract: (ctx) => {
          ctx.playChime(true);
          ctx.showToast(
            'Atrium Sky Installation',
            '14 Suspended Open Books',
            'Inspired by knowledge in flight — framed by the rounded-triangle clerestory ring & world-map ceiling mural.'
          );
        },
      });

      root.add(kcWorld);
    }
  }

  // =========================================================================
  // 7. BLUE SPRING MESS & GYM DINING HALL (REAL_BUILDINGS id === 1141643445)
  //    Ground: bright white ceiling + amber cove + Warli columns & medallions +
  //    Nourish mural + dense yellow tables + open stairwell cutout
  //    1st Floor (localY = 5.15): FULL open-air terrace with Fitness Studio & dining
  // =========================================================================
  {
    // Local helpers strictly scoped to sections 7 & 8 (Blue Spring & Blue Dove)
    const addCutoutSlabPart = (
      parent: THREE.Object3D,
      minX: number,
      maxX: number,
      minZ: number,
      maxZ: number,
      topY: number,
      thick: number,
      originX: number,
      originZ: number,
      topTileW: number,
      topTileD: number,
      botTileW: number,
      botTileD: number,
      topMat: THREE.Material,
      bottomMat: THREE.Material,
      edgeMat: THREE.Material
    ): void => {
      const sx = maxX - minX;
      const sz = maxZ - minZ;
      const cx = (minX + maxX) * 0.5;
      const cz = (minZ + maxZ) * 0.5;
      const geo = new THREE.BoxGeometry(sx, thick, sz);
      const posAttr = geo.attributes.position;
      const uvAttr = geo.attributes.uv;
      const nrmAttr = geo.attributes.normal;
      for (let i = 0; i < posAttr.count; i++) {
        const ny = nrmAttr.getY(i);
        if (Math.abs(ny) > 0.5) {
          const wx = posAttr.getX(i) + cx;
          const wz = posAttr.getZ(i) + cz;
          if (ny > 0) {
            uvAttr.setXY(i, (wx - originX) / topTileW, (wz - originZ) / topTileD);
          } else {
            uvAttr.setXY(i, (wx - originX) / botTileW, (wz - originZ) / botTileD);
          }
        }
      }
      uvAttr.needsUpdate = true;
      const mesh = new THREE.Mesh(geo, [edgeMat, edgeMat, topMat, bottomMat, edgeMat, edgeMat]);
      mesh.position.set(cx, topY - thick * 0.5, cz);
      mesh.receiveShadow = true;
      parent.add(mesh);
    };

    const addDropGuardRail = (
      parent: THREE.Object3D,
      frame: OrientedFrame,
      ax: number,
      az: number,
      bx: number,
      bz: number,
      baseLocalY: number,
      steelMatArg: THREE.Material,
      glassMatArg: THREE.Material,
      label: string
    ): void => {
      const dx = bx - ax;
      const dz = bz - az;
      const len = Math.hypot(dx, dz);
      const ang = -Math.atan2(dz, dx);
      const mx = (ax + bx) * 0.5;
      const mz = (az + bz) * 0.5;
      const railH = 1.05;
      const glass = new THREE.Mesh(new THREE.BoxGeometry(len - 0.06, railH - 0.16, 0.045), glassMatArg);
      glass.position.set(mx, baseLocalY + 0.08 + (railH - 0.16) * 0.5, mz);
      glass.rotation.y = ang;
      const shoe = new THREE.Mesh(new THREE.BoxGeometry(len, 0.06, 0.08), steelMatArg);
      shoe.position.set(mx, baseLocalY + 0.03, mz);
      shoe.rotation.y = ang;
      const topRail = new THREE.Mesh(new THREE.BoxGeometry(len + 0.06, 0.055, 0.08), steelMatArg);
      topRail.position.set(mx, baseLocalY + railH - 0.025, mz);
      topRail.rotation.y = ang;
      parent.add(shoe, glass, topRail);
      const posts = Math.max(2, Math.ceil(len / 2.4) + 1);
      const postGeo = new THREE.BoxGeometry(0.055, railH, 0.055);
      for (let p = 0; p < posts; p++) {
        const t = posts === 1 ? 0.5 : p / (posts - 1);
        const post = new THREE.Mesh(postGeo, steelMatArg);
        post.position.set(ax + dx * t, baseLocalY + railH * 0.5, az + dz * t);
        post.rotation.y = ang;
        parent.add(post);
      }
      addOrientedWallSegment(frame, ax, az, bx, bz, 0.08, railH, label, baseLocalY);
    };

    const gymRubberMat = new THREE.MeshStandardMaterial({
      color: 0x1e222a,
      roughness: 0.92,
      metalness: 0.04,
    });
    const gymFrameMat = new THREE.MeshStandardMaterial({
      color: 0x181b20,
      roughness: 0.42,
      metalness: 0.65,
    });
    const gymBeltMat = new THREE.MeshStandardMaterial({
      color: 0x2c3038,
      roughness: 0.96,
      metalness: 0.0,
    });
    const gymLeatherMat = new THREE.MeshStandardMaterial({
      color: 0x262930,
      roughness: 0.55,
      metalness: 0.08,
    });
    const gymAccentRedMat = new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      roughness: 0.42,
      metalness: 0.14,
    });
    const gymAccentBlueMat = new THREE.MeshStandardMaterial({
      color: 0x2563eb,
      roughness: 0.42,
      metalness: 0.14,
    });
    const gymScreenMat = new THREE.MeshStandardMaterial({
      color: 0x0b1728,
      emissive: new THREE.Color(0x38bdf8),
      emissiveIntensity: 0.58,
      roughness: 0.18,
    });
    const gymChromeMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.18,
      metalness: 0.92,
    });

    const addTreadmill = (
      parent: THREE.Object3D,
      frame: OrientedFrame,
      lx: number,
      lz: number,
      baseLocalY: number,
      label: string
    ): void => {
      const tg = new THREE.Group();
      tg.position.set(lx, 0, lz);
      const deck = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.16, 2.02), gymFrameMat);
      deck.position.set(0, 0.12, 0);
      const belt = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.03, 1.7), gymBeltMat);
      belt.position.set(0, 0.21, -0.06);
      const motorHood = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.2, 0.34), gymFrameMat);
      motorHood.position.set(0, 0.24, 0.84);
      tg.add(deck, belt, motorHood);
      for (const sx of [-0.36, 0.36]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.07, 1.24, 0.09), gymFrameMat);
        post.position.set(sx, 0.72, 0.74);
        post.rotation.x = -0.14;
        const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.62, 8), gymChromeMat);
        handle.rotation.x = Math.PI * 0.5;
        handle.position.set(sx, 0.96, 0.42);
        tg.add(post, handle);
      }
      const consoleBox = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.4, 0.11), gymFrameMat);
      consoleBox.position.set(0, 1.32, 0.66);
      consoleBox.rotation.x = -0.52;
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.54, 0.24), gymScreenMat);
      screen.position.set(0, 1.36, 0.6);
      screen.rotation.set(-0.52, Math.PI, 0);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.04, 0.14), gymAccentRedMat);
      stripe.position.set(0, 0.21, 0.99);
      tg.add(consoleBox, screen, stripe);
      parent.add(tg);
      addOrientedCollider(frame, lx, lz, 0.88, 1.4, 2.06, label, baseLocalY);
    };

    const addWeightBench = (
      parent: THREE.Object3D,
      frame: OrientedFrame,
      lx: number,
      lz: number,
      baseLocalY: number,
      label: string
    ): void => {
      const bg = new THREE.Group();
      bg.position.set(lx, 0, lz);
      const spine = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, 1.35), gymFrameMat);
      spine.position.set(0, 0.34, 0);
      const legFront = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.34, 0.08), gymFrameMat);
      legFront.position.set(0, 0.17, 0.52);
      const legBack = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.34, 0.08), gymFrameMat);
      legBack.position.set(0, 0.17, -0.52);
      const pad = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.09, 1.24), gymLeatherMat);
      pad.position.set(0, 0.44, 0);
      const redTrim = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.03, 1.26), gymAccentRedMat);
      redTrim.position.set(0, 0.395, 0);
      bg.add(spine, legFront, legBack, pad, redTrim);
      for (const rx of [-0.56, 0.56]) {
        const upright = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.22, 0.08), gymFrameMat);
        upright.position.set(rx, 0.61, -0.52);
        const foot = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.06, 0.52), gymFrameMat);
        foot.position.set(rx, 0.03, -0.44);
        bg.add(upright, foot);
      }
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 2.08, 10), gymChromeMat);
      bar.rotation.z = Math.PI * 0.5;
      bar.position.set(0, 1.12, -0.52);
      bg.add(bar);
      for (const side of [-1, 1] as const) {
        const pOuter = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.055, 16), gymRubberMat);
        pOuter.rotation.z = Math.PI * 0.5;
        pOuter.position.set(side * 0.82, 1.12, -0.52);
        const pInner = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.05, 16), gymAccentRedMat);
        pInner.rotation.z = Math.PI * 0.5;
        pInner.position.set(side * 0.9, 1.12, -0.52);
        bg.add(pOuter, pInner);
      }
      parent.add(bg);
      addOrientedCollider(frame, lx, lz, 2.1, 1.3, 1.4, label, baseLocalY);
    };

    const addDumbbellRack = (
      parent: THREE.Object3D,
      frame: OrientedFrame,
      lx: number,
      lz: number,
      baseLocalY: number,
      label: string
    ): void => {
      const dg = new THREE.Group();
      dg.position.set(lx, 0, lz);
      // Oriented along local Z axis so rack sits cleanly flush along the West edge
      for (const sz of [-1.05, 1.05]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.84, 0.08), gymFrameMat);
        leg.position.set(0, 0.42, sz);
        dg.add(leg);
      }
      for (const [ry, rxOff] of [
        [0.44, 0.1],
        [0.78, -0.06],
      ] as readonly [number, number][]) {
        const shelf = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.05, 2.28), gymFrameMat);
        shelf.position.set(rxOff, ry, 0);
        dg.add(shelf);
        for (let k = 0; k < 5; k++) {
          const dz = -0.84 + k * 0.42;
          const r = 0.065 + k * 0.011;
          const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.24, 6), gymChromeMat);
          handle.rotation.z = Math.PI * 0.5;
          handle.position.set(rxOff, ry + r + 0.025, dz);
          const headL = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.075, 6), gymRubberMat);
          headL.rotation.z = Math.PI * 0.5;
          headL.position.set(rxOff - 0.12, ry + r + 0.025, dz);
          const headR = headL.clone();
          headR.position.x = rxOff + 0.12;
          dg.add(handle, headL, headR);
        }
      }
      parent.add(dg);
      addOrientedCollider(frame, lx, lz, 0.64, 1.0, 2.38, label, baseLocalY);
    };

    const addSquatRack = (
      parent: THREE.Object3D,
      frame: OrientedFrame,
      lx: number,
      lz: number,
      baseLocalY: number,
      label: string
    ): void => {
      const sq = new THREE.Group();
      sq.position.set(lx, 0, lz);
      for (const px of [-0.68, 0.68]) {
        for (const pz of [-0.62, 0.62]) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.085, 2.32, 0.085), gymFrameMat);
          post.position.set(px, 1.16, pz);
          sq.add(post);
        }
        const botRail = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.08, 1.32), gymFrameMat);
        botRail.position.set(px, 0.04, 0);
        const topRail = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.08, 1.32), gymFrameMat);
        topRail.position.set(px, 2.28, 0);
        const safety = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.055, 1.24), gymAccentBlueMat);
        safety.position.set(px, 0.88, 0);
        sq.add(botRail, topRail, safety);
      }
      const pullup = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.36, 8), gymChromeMat);
      pullup.rotation.z = Math.PI * 0.5;
      pullup.position.set(0, 2.24, 0.62);
      const rearCross = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.08, 0.08), gymFrameMat);
      rearCross.position.set(0, 2.28, -0.62);
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 2.2, 10), gymChromeMat);
      bar.rotation.z = Math.PI * 0.5;
      bar.position.set(0, 1.46, 0.48);
      sq.add(pullup, rearCross, bar);
      for (const side of [-1, 1] as const) {
        const plateB = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.06, 16), gymAccentBlueMat);
        plateB.rotation.z = Math.PI * 0.5;
        plateB.position.set(side * 0.88, 1.46, 0.48);
        const plateR = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.05, 16), gymAccentRedMat);
        plateR.rotation.z = Math.PI * 0.5;
        plateR.position.set(side * 0.96, 1.46, 0.48);
        sq.add(plateB, plateR);
      }
      parent.add(sq);
      addOrientedCollider(frame, lx, lz, 2.24, 2.34, 1.42, label, baseLocalY);
    };

    const addUpperDiningTable = (
      parent: THREE.Object3D,
      frame: OrientedFrame,
      chairs: DiningChairSpec[],
      lx: number,
      lz: number,
      topMat: THREE.Material,
      chairColors: readonly number[],
      baseLocalY: number,
      label: string
    ): void => {
      const trim = new THREE.Mesh(new THREE.BoxGeometry(3.26, 0.045, 1.12), m.darkMetal);
      trim.position.set(lx, 0.72, lz);
      const top = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.06, 1.06), topMat);
      top.position.set(lx, 0.765, lz);
      top.receiveShadow = true;
      const legL = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.72, 0.88), m.darkMetal);
      legL.position.set(lx - 1.32, 0.36, lz);
      const legR = legL.clone();
      legR.position.x = lx + 1.32;
      parent.add(trim, top, legL, legR);
      addOrientedCollider(frame, lx, lz, 3.28, 0.9, 1.14, label, baseLocalY);
      for (let c = 0; c < 3; c++) {
        const cx = lx - 1.0 + c * 1.0;
        chairs.push(
          { x: cx, z: lz - 0.82, rotY: 0, colorHex: chairColors[c % chairColors.length] },
          { x: cx, z: lz + 0.82, rotY: Math.PI, colorHex: chairColors[(c + 1) % chairColors.length] }
        );
      }
    };

    const bs = REAL_BUILDINGS.find((b) => b.id === 1141643445);
    if (bs) {
      const y = 0.25;
      const firstFloorY = 5.15; // world y = 5.40 (matches terrain.ts & ghsHostels.ts)
      const slabThick = 0.24;
      const h = firstFloorY - slabThick; // ground ceiling underside 4.91
      const upperCeilY = 9.94; // world y = 10.19 (just beneath exterior roof 10.22)
      const rotY = Math.atan2(0.341, 0.940); // local +Z points South-SE toward open entrance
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
        roughness: 0.24,
        metalness: 0.05,
      });
      const slabTopTileTex = createTileFloorTexture('#f2ede4', '#e6dfd3', '#c8beb0', 1, 1);
      const slabTopTileMat = new THREE.MeshStandardMaterial({
        map: slabTopTileTex,
        roughness: 0.24,
        metalness: 0.05,
      });
      const brightWhiteCeilingMat = new THREE.MeshStandardMaterial({
        color: 0xfbfaf7,
        emissive: new THREE.Color(0xfff8ee),
        emissiveIntensity: 0.44,
        roughness: 0.7,
        metalness: 0.02,
      });
      const coveAmberMat = new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: new THREE.Color(0xf59e0b),
        emissiveIntensity: 0.28,
        roughness: 0.45,
      });
      const whiteFanMat = new THREE.MeshStandardMaterial({
        color: 0xf4f4f2,
        roughness: 0.4,
        metalness: 0.06,
      });
      const whiteWallMat = new THREE.MeshStandardMaterial({
        color: 0xfbfaf7,
        emissive: new THREE.Color(0xfff8f0),
        emissiveIntensity: 0.24,
        roughness: 0.65,
      });
      const whiteStepMat = new THREE.MeshStandardMaterial({
        color: 0xf6f5f2,
        roughness: 0.34,
        metalness: 0.05,
      });
      const railGlassMat = new THREE.MeshStandardMaterial({
        color: 0xe2f2fb,
        transparent: true,
        opacity: 0.3,
        roughness: 0.1,
        depthWrite: false,
        side: THREE.DoubleSide,
      });

      const floor = new THREE.Mesh(new THREE.BoxGeometry(41.2, 0.12, 51.8), lightTileMat);
      floor.position.set(0, -0.06, 0);
      floor.receiveShadow = true;
      g.add(floor);

      // 4-part walkable 1st-floor slab at localY = 5.15 (thickness 0.24, bright white underside 4.91)
      // Punches a 100% OPEN STAIRWELL CUTOUT at lx ∈ [13.0, 16.6], lz ∈ [-20.0, -7.0]
      const bsTileW = 41.2 / 10;
      const bsTileD = 51.8 / 12;
      addCutoutSlabPart(g, -20.6, 13.0, -25.9, 25.9, firstFloorY, slabThick, -20.6, -25.9, bsTileW, bsTileD, 1, 1, slabTopTileMat, brightWhiteCeilingMat, whiteWallMat);
      addCutoutSlabPart(g, 16.6, 20.6, -25.9, 25.9, firstFloorY, slabThick, -20.6, -25.9, bsTileW, bsTileD, 1, 1, slabTopTileMat, brightWhiteCeilingMat, whiteWallMat);
      addCutoutSlabPart(g, 13.0, 16.6, -25.9, -20.0, firstFloorY, slabThick, -20.6, -25.9, bsTileW, bsTileD, 1, 1, slabTopTileMat, brightWhiteCeilingMat, whiteWallMat);
      addCutoutSlabPart(g, 13.0, 16.6, -7.0, 25.9, firstFloorY, slabThick, -20.6, -25.9, bsTileW, bsTileD, 1, 1, slabTopTileMat, brightWhiteCeilingMat, whiteWallMat);

      // Warm orange-yellow glowing perimeter cove soffit band along upper ground ceiling edges
      const coveRear = new THREE.Mesh(new THREE.BoxGeometry(40.8, 0.48, 0.28), coveAmberMat);
      coveRear.position.set(0, h - 0.34, -25.45);
      const coveFront = new THREE.Mesh(new THREE.BoxGeometry(40.8, 0.48, 0.28), coveAmberMat);
      coveFront.position.set(0, h - 0.34, 25.45);
      const coveWest = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.48, 51.0), coveAmberMat);
      coveWest.position.set(-20.2, h - 0.34, 0);
      const coveEast = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.48, 51.0), coveAmberMat);
      coveEast.position.set(20.2, h - 0.34, 0);
      g.add(coveRear, coveFront, coveWest, coveEast);

      // Bright white rear buffet wall liner + maroon wainscot skirting — sides stay OPEN-AIR!
      const maroonTrimMat = new THREE.MeshStandardMaterial({ color: 0x6b1d22, roughness: 0.56 });
      const rearLiner = new THREE.Mesh(new THREE.PlaneGeometry(40.8, h), whiteWallMat);
      rearLiner.position.set(0, h * 0.5, -25.6);
      const rearSkirt = new THREE.Mesh(new THREE.PlaneGeometry(40.8, 0.92), maroonTrimMat);
      rearSkirt.position.set(0, 0.46, -25.56);
      g.add(rearLiner, rearSkirt);

      // Hero "Nourish." Mural (18.0m × 4.0m) mounted along bright white rear wall
      const nourishTex = createBlueSpringNourishMuralTexture();
      const nourishMat = new THREE.MeshStandardMaterial({
        map: nourishTex,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: nourishTex,
        emissiveIntensity: 0.26,
        roughness: 0.58,
      });
      const nourishPlane = new THREE.Mesh(new THREE.PlaneGeometry(18.0, 4.0), nourishMat);
      nourishPlane.position.set(-6.0, 2.36, -25.45);
      g.add(nourishPlane);

      // Flush white LED ground ceiling panels (skipping open stairwell cutout)
      for (const lz of [-20, -10, 0, 10, 20]) {
        for (const lx of [-15.0, -5.0, 5.0, 15.0]) {
          if (lx === 15.0 && (lz === -10 || lz === -20)) continue;
          const panel = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.05, 1.12), m.fluorescent);
          panel.position.set(lx, h - 0.04, lz);
          g.add(panel);
        }
      }

      // WHITE ground ceiling fans clear of Warli medallions & open stairwell
      for (const lz of [-17.0, -5.0, 8.0, 20.0]) {
        for (const lx of [-14.8, 0, 14.8]) {
          if (lx === 14.8 && lz === -17.0) continue;
          addCeilingFan(g, lx, h, lz, whiteFanMat);
        }
      }

      // 6 massive maroon Warli columns (r = 0.62m) crowned with r = 3.2m Warli medallions
      const warliColTex = createWarliColumnTexture();
      const warliColMat = new THREE.MeshStandardMaterial({
        map: warliColTex,
        emissive: new THREE.Color(0x6b1d22),
        emissiveMap: warliColTex,
        emissiveIntensity: 0.16,
        roughness: 0.58,
        metalness: 0.04,
      });
      const warliMedTex = createWarliMedallionTexture();
      const warliMedMat = new THREE.MeshStandardMaterial({
        map: warliMedTex,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: warliMedTex,
        emissiveIntensity: 0.2,
        roughness: 0.54,
        metalness: 0.04,
      });
      const medMaterials = [maroonTrimMat, warliMedMat, warliMedMat];
      for (const lx of [-8.2, 8.2]) {
        for (const lz of [-11.5, 1.5, 14.5]) {
          const col = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.64, h, 22), warliColMat);
          col.position.set(lx, h * 0.5, lz);
          const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.76, 0.3, 22), maroonTrimMat);
          plinth.position.set(lx, 0.15, lz);
          const outerCollar = new THREE.Mesh(
            new THREE.CylinderGeometry(3.48, 3.38, 0.18, 36),
            brightWhiteCeilingMat
          );
          outerCollar.position.set(lx, h - 0.09, lz);
          const medallion = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 0.14, 36), medMaterials);
          medallion.position.set(lx, h - 0.13, lz);
          g.add(col, plinth, outerCollar, medallion);
          addOrientedCollider(frame, lx, lz, 1.28, h, 1.28, 'Blue Spring Column');
        }
      }

      // Walkable Right-Side Bright-White Staircase straight to FULL Open-Air 1st Floor
      // Stair: 24 steps, lx ∈ [13.0, 16.6], lz = -7.0 → -20.0, localY = 0 → 5.15 (matches terrain.ts!)
      const bsSteps = 24;
      const bsZStart = -7.0;
      const bsZEnd = -20.0;
      const bsSpanZ = bsZStart - bsZEnd; // 13.0
      const bsStepD = bsSpanZ / bsSteps;
      for (let s = 0; s < bsSteps; s++) {
        const sh = ((s + 1) / bsSteps) * firstFloorY;
        const step = new THREE.Mesh(new THREE.BoxGeometry(3.6, sh, bsStepD + 0.02), whiteStepMat);
        step.position.set(14.8, sh * 0.5, bsZStart - (s + 0.5) * bsStepD);
        step.receiveShadow = true;
        g.add(step);
      }

      // Brushed stainless-steel double handrails along BOTH sides of the white staircase
      const bsSlopeLen = Math.hypot(bsSpanZ, firstFloorY);
      const bsSlopeAng = Math.atan2(firstFloorY, bsSpanZ);
      for (const rx of [13.08, 16.52]) {
        for (const hOff of [0.56, 0.96]) {
          const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, bsSlopeLen + 0.2, 8), steelMat);
          rail.position.set(rx, firstFloorY * 0.5 + hOff, (bsZStart + bsZEnd) * 0.5);
          rail.rotation.x = Math.PI * 0.5 + bsSlopeAng;
          g.add(rail);
        }
        for (let p = 0; p <= 5; p++) {
          const t = p / 5;
          const pz = bsZStart - t * bsSpanZ;
          const py = t * firstFloorY;
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.98, 6), steelMat);
          post.position.set(rx, py + 0.49, pz);
          g.add(post);
        }
      }
      addOrientedWallSegment(frame, 12.98, -20.0, 12.98, -7.0, 0.08, 6.2, 'BS Stair West Rail', 0);
      addOrientedWallSegment(frame, 16.62, -20.0, 16.62, -7.0, 0.08, 6.2, 'BS Stair East Rail', 0);

      // 1st-floor stairwell drop guardrails (West, East, South — top landing lz = -20.0 stays 100% OPEN!)
      addDropGuardRail(g, frame, 13.0, -20.0, 13.0, -7.0, firstFloorY, steelMat, railGlassMat, 'BS Stairwell Guard West');
      addDropGuardRail(g, frame, 16.6, -20.0, 16.6, -7.0, firstFloorY, steelMat, railGlassMat, 'BS Stairwell Guard East');
      addDropGuardRail(g, frame, 13.0, -7.0, 16.6, -7.0, firstFloorY, steelMat, railGlassMat, 'BS Stairwell Guard South');

      addSignBoard(
        g,
        '↑ 1ST FLOOR: OPEN-AIR GYM & DINING',
        'FITNESS STUDIO • UPPER TERRACE',
        4.6,
        0.72,
        14.8,
        3.85,
        -6.75,
        0,
        { bg: '#4b151b', accent: '#facc15', doubleSided: true }
      );

      // Wall-to-wall 6 columns × 3 rows of bright yellow tables (keeping 4m+ central aisle & right stair clear)
      const yellowTableMat = new THREE.MeshStandardMaterial({
        color: 0xfacc15,
        roughness: 0.36,
        metalness: 0.06,
      });
      const bsChairs: DiningChairSpec[] = [];
      const rowXs: readonly number[] = [-16.0, -10.2, -4.4, 4.4, 10.2, 16.0];
      const segZs: readonly number[] = [-10.5, 1.5, 13.5];
      const rowColors: readonly number[] = [0x4ade80, 0xf97316, 0x1f2937, 0x4ade80, 0xf97316, 0x1f2937];

      for (let ri = 0; ri < rowXs.length; ri++) {
        const rx = rowXs[ri];
        const cHex = rowColors[ri];
        for (const sz of segZs) {
          // Keep right-side staircase entrance completely unobstructed
          if (rx === 16.0 && sz === -10.5) continue;

          const top = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.07, 7.4), yellowTableMat);
          top.position.set(rx, 0.76, sz);
          top.receiveShadow = true;
          const beam = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 6.8), m.darkMetal);
          beam.position.set(rx, 0.69, sz);
          g.add(top, beam);
          for (const legZ of [-3.1, 0, 3.1]) {
            const leg = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.72, 0.08), m.darkMetal);
            leg.position.set(rx, 0.36, sz + legZ);
            g.add(leg);
          }
          addOrientedCollider(frame, rx, sz, 1.2, 0.9, 7.46, 'Blue Spring Table');

          for (let c = 0; c < 6; c++) {
            const cz = sz - 2.9 + c * 1.16;
            bsChairs.push({ x: rx - 0.86, z: cz, rotY: Math.PI * 0.5, colorHex: cHex });
            bsChairs.push({ x: rx + 0.86, z: cz, rotY: -Math.PI * 0.5, colorHex: cHex });
          }
        }
      }
      addInstancedDiningChairs(g, bsChairs, m.darkMetal);

      // Stainless-steel rear serving counters shifted left/center (clear of right-side staircase)
      const sneezeMat = new THREE.MeshStandardMaterial({
        color: 0xdff2fa,
        transparent: true,
        opacity: 0.35,
        roughness: 0.1,
        side: THREE.DoubleSide,
      });
      for (const cx of [-13.4, -4.0, 5.4]) {
        const counter = new THREE.Mesh(new THREE.BoxGeometry(7.8, 0.95, 1.3), steelMat);
        counter.position.set(cx, 0.475, -22.2);
        const sneeze = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.44, 0.07), sneezeMat);
        sneeze.position.set(cx, 1.17, -21.58);
        g.add(counter, sneeze);
        addOrientedCollider(frame, cx, -22.2, 7.85, 1.3, 1.36, 'Blue Spring Buffet Counter');

        for (let t = 0; t < 4; t++) {
          const tray = new THREE.Mesh(
            new THREE.BoxGeometry(1.2, 0.08, 0.7),
            t % 2 === 0 ? yellowChairMat : orangeChairMat
          );
          tray.position.set(cx - 2.4 + t * 1.6, 0.99, -22.2);
          g.add(tray);
        }
      }

      // 3 bright ground interior PointLights (localY = 4.15)
      const bsLight1 = new THREE.PointLight(0xfff6e8, 2.4, 44, 1.15);
      bsLight1.position.set(0, 4.15, -13);
      const bsLight2 = new THREE.PointLight(0xfff6e8, 2.3, 42, 1.15);
      bsLight2.position.set(-10, 4.15, 6);
      const bsLight3 = new THREE.PointLight(0xfff6e8, 2.3, 42, 1.15);
      bsLight3.position.set(10, 4.15, 6);
      g.add(bsLight1, bsLight2, bsLight3);

      // -------------------------------------------------------------------
      // FULL OPEN-AIR 1ST FLOOR (localY = 5.15, ceiling underside = 9.94)
      // -------------------------------------------------------------------
      const bsUpperCeiling = new THREE.Mesh(new THREE.BoxGeometry(41.2, 0.02, 51.8), brightWhiteCeilingMat);
      bsUpperCeiling.position.set(0, upperCeilY + 0.01, 0);
      bsUpperCeiling.receiveShadow = true;
      g.add(bsUpperCeiling);

      for (const lz of [-20, -10, 0, 10, 20]) {
        for (const lx of [-15.0, -5.0, 5.0, 15.0]) {
          const panel = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.05, 1.12), m.fluorescent);
          panel.position.set(lx, upperCeilY - 0.03, lz);
          g.add(panel);
        }
      }
      for (const lz of [-17.0, -5.0, 8.0, 20.0]) {
        for (const lx of [-14.8, 0, 14.8]) {
          addCeilingFan(g, lx, upperCeilY, lz, whiteFanMat);
        }
      }

      // Upper bright rear wall liner (lz = -25.6, localY = 5.15..9.95)
      const upperRearH = upperCeilY - firstFloorY;
      const upperRearLiner = new THREE.Mesh(new THREE.PlaneGeometry(40.8, upperRearH), whiteWallMat);
      upperRearLiner.position.set(0, firstFloorY + upperRearH * 0.5, -25.6);
      const upperRearSkirt = new THREE.Mesh(new THREE.PlaneGeometry(40.8, 0.72), maroonTrimMat);
      upperRearSkirt.position.set(0, firstFloorY + 0.36, -25.56);
      g.add(upperRearLiner, upperRearSkirt);

      const upperG = new THREE.Group();
      upperG.name = 'BlueSpringUpperOpenFloor';
      upperG.position.y = firstFloorY;
      g.add(upperG);

      // East/Center Upper Dining: 6 bright yellow dining tables w/ green/orange/black chairs
      const upperDiningChairs: DiningChairSpec[] = [];
      const bsUpperColors: readonly number[] = [0x4ade80, 0xf97316, 0x1f2937];
      for (const ux of [4.2, 12.8]) {
        for (const uz of [1.5, 10.0, 18.5]) {
          addUpperDiningTable(upperG, frame, upperDiningChairs, ux, uz, yellowTableMat, bsUpperColors, firstFloorY, 'BS Upper Dining Table');
        }
      }
      addInstancedDiningChairs(upperG, upperDiningChairs, m.darkMetal);

      // West Open-Air Fitness Studio / Gym (lx ∈ [-18.5, -3.5])
      const bsGymMat = new THREE.Mesh(new THREE.BoxGeometry(15.0, 0.04, 22.0), gymRubberMat);
      bsGymMat.position.set(-11.0, 0.02, -9.0);
      bsGymMat.receiveShadow = true;
      upperG.add(bsGymMat);

      for (const tx of [-16.2, -13.6, -11.0, -8.4]) {
        addTreadmill(upperG, frame, tx, -1.8, firstFloorY, 'Blue Spring Treadmill');
      }
      for (const bx of [-15.5, -11.0, -6.5]) {
        addWeightBench(upperG, frame, bx, -10.5, firstFloorY, 'Blue Spring Weight Bench');
      }
      addDumbbellRack(upperG, frame, -17.4, -16.0, firstFloorY, 'Blue Spring Dumbbell Rack');
      addSquatRack(upperG, frame, -7.0, -17.2, firstFloorY, 'Blue Spring Squat Rack');

      addSignBoard(
        upperG,
        'BLUE SPRING FITNESS STUDIO',
        'OPEN-AIR GYM • CARDIO • STRENGTH • YOGA',
        12.4,
        1.75,
        -11.0,
        3.1,
        -25.45,
        0,
        { bg: '#18181b', fg: '#fef08a', accent: '#f4c430', glow: true }
      );

      // 2 bright upper-level PointLights (gym + open dining terrace)
      const bsUpLight1 = new THREE.PointLight(0xf0f7ff, 2.5, 42, 1.15);
      bsUpLight1.position.set(-11.0, 4.1, -10.0);
      const bsUpLight2 = new THREE.PointLight(0xfff6e8, 2.4, 42, 1.15);
      bsUpLight2.position.set(8.5, 4.1, 10.0);
      upperG.add(bsUpLight1, bsUpLight2);

      // Interactable near center buffet counter (ground)
      const [ix, iz] = toWorld(frame, -4.0, -19.2);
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

      // Interactable inside Blue Spring Open-Air Fitness Studio (1st floor)
      const [gx, gz] = toWorld(frame, -11.0, -7.0);
      interactables.push({
        id: 'blue-spring-gym',
        label: 'Workout at Blue Spring Gym',
        position: { x: gx, y: y + firstFloorY, z: gz },
        radius: 6.0,
        onInteract: (ctx) => {
          ctx.playChime(true);
          ctx.grantSpeedBoost(25, 'Blue Spring Gym Pump');
          ctx.showToast(
            'Blue Spring Fitness Studio',
            'Open-Air Workout Complete!',
            'Fresh breeze, heavy sets & cardio — +25s speed boost active!'
          );
        },
      });

      root.add(g);
    }

    // =========================================================================
    // 8. BLUE DOVE MESS & GYM DINING HALL (REAL_BUILDINGS id === 1356153775)
    //    Ground: red arabesque lattice ceiling + diamond floor + peacock mural +
    //    coral stencil columns & TVs + yellow armchairs + open stairwell cutout
    //    1st Floor (localY = 5.15): FULL open-air terrace with Fitness Studio & dining
    // =========================================================================
    const bd = REAL_BUILDINGS.find((b) => b.id === 1356153775);
    if (bd) {
      const y = 0.25;
      const firstFloorY = 5.15; // world y = 5.40 (matches terrain.ts & ghsHostels.ts)
      const slabThick = 0.24;
      const h = firstFloorY - slabThick; // ground ceiling underside 4.91
      const upperCeilY = 9.94; // world y = 10.19 (just beneath exterior roof 10.22)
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

      // Diagonal warm beige/tan diamond tile floor + bright white red-arabesque lattice ceiling
      const bdFloorTex = createBlueDoveDiamondFloorTexture(12, 7);
      const bdFloorMat = new THREE.MeshStandardMaterial({
        map: bdFloorTex,
        roughness: 0.24,
        metalness: 0.05,
      });
      const bdSlabTopTex = createBlueDoveDiamondFloorTexture(1, 1);
      const bdSlabTopMat = new THREE.MeshStandardMaterial({
        map: bdSlabTopTex,
        roughness: 0.24,
        metalness: 0.05,
      });
      const bdLatticeTex = createBlueDoveCeilingLatticeTexture(1, 1);
      const bdCeilingMat = new THREE.MeshStandardMaterial({
        map: bdLatticeTex,
        emissive: new THREE.Color(0xfff8f0),
        emissiveMap: bdLatticeTex,
        emissiveIntensity: 0.44,
        roughness: 0.68,
        metalness: 0.02,
      });
      const brightWhiteCeilingMat = new THREE.MeshStandardMaterial({
        color: 0xfbfaf7,
        emissive: new THREE.Color(0xfff8ee),
        emissiveIntensity: 0.42,
        roughness: 0.68,
      });
      const woodFanMat = new THREE.MeshStandardMaterial({
        color: 0x5c3a21,
        roughness: 0.48,
        metalness: 0.08,
      });
      const coralMat = new THREE.MeshStandardMaterial({ color: 0xd95b43, roughness: 0.54 });
      const graniteCreamMat = new THREE.MeshStandardMaterial({ color: 0xf2e9da, roughness: 0.32 });
      const walnutTrimMat = new THREE.MeshStandardMaterial({ color: 0x3b2416, roughness: 0.48 });
      const whiteEdgeMat = new THREE.MeshStandardMaterial({
        color: 0xfbfaf7,
        emissive: new THREE.Color(0xfff8f0),
        emissiveIntensity: 0.22,
        roughness: 0.68,
      });
      const railGlassMat = new THREE.MeshStandardMaterial({
        color: 0xe2f2fb,
        transparent: true,
        opacity: 0.3,
        roughness: 0.1,
        depthWrite: false,
        side: THREE.DoubleSide,
      });

      const floor = new THREE.Mesh(new THREE.BoxGeometry(49.0, 0.12, 27.2), bdFloorMat);
      floor.position.set(0, -0.06, 0);
      floor.receiveShadow = true;
      g.add(floor);

      // 4-part walkable 1st-floor slab at localY = 5.15 (thickness 0.24, lattice ceiling underside 4.91)
      // Punches a 100% OPEN STAIRWELL CUTOUT at lx ∈ [14.6, 18.0], lz ∈ [-12.6, -1.6]
      const bdTileW = 49.0 / 12;
      const bdTileD = 27.2 / 7;
      const bdLatW = 49.0 / 7;
      const bdLatD = 27.2 / 4;
      addCutoutSlabPart(g, -24.5, 14.6, -13.6, 13.6, firstFloorY, slabThick, -24.5, -13.6, bdTileW, bdTileD, bdLatW, bdLatD, bdSlabTopMat, bdCeilingMat, whiteEdgeMat);
      addCutoutSlabPart(g, 18.0, 24.5, -13.6, 13.6, firstFloorY, slabThick, -24.5, -13.6, bdTileW, bdTileD, bdLatW, bdLatD, bdSlabTopMat, bdCeilingMat, whiteEdgeMat);
      addCutoutSlabPart(g, 14.6, 18.0, -13.6, -12.6, firstFloorY, slabThick, -24.5, -13.6, bdTileW, bdTileD, bdLatW, bdLatD, bdSlabTopMat, bdCeilingMat, whiteEdgeMat);
      addCutoutSlabPart(g, 14.6, 18.0, -1.6, 13.6, firstFloorY, slabThick, -24.5, -13.6, bdTileW, bdTileD, bdLatW, bdLatD, bdSlabTopMat, bdCeilingMat, whiteEdgeMat);

      // Rear mural wall liner only — sides stay OPEN-AIR!
      const rearLiner = new THREE.Mesh(new THREE.PlaneGeometry(48.6, h), whiteEdgeMat);
      rearLiner.position.set(0, h * 0.5, -13.25);
      g.add(rearLiner);

      // Bright circular recessed white LED ceiling downlights & warm wood-brown ceiling fans (ground)
      const downlightGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.05, 16);
      for (const lz of [-8.8, -2.6, 3.2, 8.8]) {
        for (const lx of [-18.5, -9.5, 0, 9.5, 18.5]) {
          const light = new THREE.Mesh(downlightGeo, m.fluorescent);
          light.position.set(lx, h - 0.03, lz);
          g.add(light);
        }
      }
      for (const lz of [-9.0, 9.0]) {
        for (const lx of [-14.0, -4.5, 4.5, 14.0]) {
          if (lx === 14.0 && lz === -9.0) continue; // clear Gym staircase cutout
          addCeilingFan(g, lx, h - 0.02, lz, woodFanMat);
        }
      }

      // Centerpiece Peacock Garden Mural (16.8m × 4.2m) framed in sleek dark walnut trim
      const peacockTex = createPeacockMuralTexture();
      const muralMat = new THREE.MeshStandardMaterial({
        map: peacockTex,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: peacockTex,
        emissiveIntensity: 0.26,
        roughness: 0.62,
        metalness: 0.02,
      });
      const muralFrame = new THREE.Mesh(new THREE.BoxGeometry(17.3, 4.56, 0.12), walnutTrimMat);
      muralFrame.position.set(0, 2.55, -13.23);
      const muralPlane = new THREE.Mesh(new THREE.PlaneGeometry(16.8, 4.2), muralMat);
      muralPlane.position.set(0, 2.55, -13.15);
      g.add(muralFrame, muralPlane);

      // 6 thick coral-orange stencil columns (r = 0.62m), medallions & dual TVs
      const bdColTex = createBlueDoveColumnTexture();
      const bdColMat = new THREE.MeshStandardMaterial({
        map: bdColTex,
        emissive: new THREE.Color(0xd95b43),
        emissiveMap: bdColTex,
        emissiveIntensity: 0.14,
        roughness: 0.56,
        metalness: 0.04,
      });
      const tvScreenMat = new THREE.MeshStandardMaterial({
        color: 0x0b1628,
        emissive: new THREE.Color(0x1d4ed8),
        emissiveIntensity: 0.36,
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
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.64, h, 22), bdColMat);
        col.position.set(lx, h * 0.5, lz);
        const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.76, 0.28, 22), graniteCreamMat);
        plinth.position.set(lx, 0.14, lz);
        // Trim capital ring on East-rear column next to open stairwell cutout so it never intrudes into the void
        const medR = lx === 13.5 && lz === -4.8 ? 1.05 : 2.4;
        const medOuter = new THREE.Mesh(new THREE.CylinderGeometry(medR, medR, 0.14, 32), coralMat);
        medOuter.position.set(lx, h - 0.08, lz);
        const medInner = new THREE.Mesh(new THREE.CylinderGeometry(medR * 0.85, medR * 0.85, 0.17, 32), brightWhiteCeilingMat);
        medInner.position.set(lx, h - 0.11, lz);
        g.add(col, plinth, medOuter, medInner);
        addOrientedCollider(frame, lx, lz, 1.28, h, 1.28, 'Blue Dove Column');

        for (const faceZ of [-1, 1]) {
          const tvG = new THREE.Group();
          tvG.position.set(lx, 3.15, lz + faceZ * 0.7);
          tvG.rotation.y = faceZ === 1 ? 0 : Math.PI;
          const bezel = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.84, 0.07), m.darkMetal);
          const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.72), tvScreenMat);
          screen.position.z = 0.04;
          tvG.add(bezel, screen);
          g.add(tvG);
        }
      }

      // Walkable Right-Rear Cream-Granite Staircase straight to FULL Open-Air 1st Floor
      // Stair: 24 steps, lx ∈ [14.6, 18.0], lz = -1.6 → -12.6, localY = 0 → 5.15 (matches terrain.ts!)
      const bdSteps = 24;
      const bdZStart = -1.6;
      const bdZEnd = -12.6;
      const bdSpanZ = bdZStart - bdZEnd; // 11.0
      const bdStepD = bdSpanZ / bdSteps;
      for (let s = 0; s < bdSteps; s++) {
        const sh = ((s + 1) / bdSteps) * firstFloorY;
        const step = new THREE.Mesh(new THREE.BoxGeometry(3.4, sh, bdStepD + 0.02), graniteCreamMat);
        step.position.set(16.3, sh * 0.5, bdZStart - (s + 0.5) * bdStepD);
        step.receiveShadow = true;
        g.add(step);
      }

      // Brushed stainless-steel double handrails along both sides of the staircase
      const bdSlopeLen = Math.hypot(bdSpanZ, firstFloorY);
      const bdSlopeAng = Math.atan2(firstFloorY, bdSpanZ);
      for (const rx of [14.68, 17.92]) {
        for (const hOff of [0.56, 0.96]) {
          const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, bdSlopeLen + 0.2, 8), steelMat);
          rail.position.set(rx, firstFloorY * 0.5 + hOff, (bdZStart + bdZEnd) * 0.5);
          rail.rotation.x = Math.PI * 0.5 + bdSlopeAng;
          g.add(rail);
        }
        for (let p = 0; p <= 4; p++) {
          const t = p / 4;
          const pz = bdZStart - t * bdSpanZ;
          const py = t * firstFloorY;
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.98, 6), steelMat);
          post.position.set(rx, py + 0.49, pz);
          g.add(post);
        }
      }
      // Keep full-height stair rail colliders along guarded span [-10.2..-1.6]; stop below floorY on [-12.6..-10.2] so top-landing step-off works freely both West & East
      addOrientedWallSegment(frame, 14.58, -10.2, 14.58, -1.6, 0.08, 6.2, 'BD Stair West Rail', 0);
      addOrientedWallSegment(frame, 18.02, -10.2, 18.02, -1.6, 0.08, 6.2, 'BD Stair East Rail', 0);
      addOrientedWallSegment(frame, 14.58, -12.6, 14.58, -10.2, 0.08, 4.95, 'BD Stair West Rail Top', 0);
      addOrientedWallSegment(frame, 18.02, -12.6, 18.02, -10.2, 0.08, 4.95, 'BD Stair East Rail Top', 0);

      // 1st-floor stairwell drop guardrails (West & East leave 2.4m wide step-off at top landing lz=-12.6!)
      addDropGuardRail(g, frame, 14.6, -10.2, 14.6, -1.6, firstFloorY, steelMat, railGlassMat, 'BD Stairwell Guard West');
      addDropGuardRail(g, frame, 18.0, -10.2, 18.0, -1.6, firstFloorY, steelMat, railGlassMat, 'BD Stairwell Guard East');
      addDropGuardRail(g, frame, 14.6, -1.6, 18.0, -1.6, firstFloorY, steelMat, railGlassMat, 'BD Stairwell Guard South');

      addSignBoard(g, '↑ 1ST FLOOR: OPEN-AIR GYM', 'FITNESS STUDIO & UPPER DINING', 4.0, 0.72, 16.3, 3.85, -1.3, 0, {
        bg: '#7f1d1d',
        accent: '#facc15',
        doubleSided: true,
      });

      // Dense lively 4 columns × 4 rows of sleek dark-trimmed cream tables with bright yellow chairs
      // (skip right-rear tables at lx = +15.2, lz = -8.4 & -2.8 so Gym staircase stays 100% clear)
      const creamTableMat = new THREE.MeshStandardMaterial({
        color: 0xf5efe2,
        roughness: 0.34,
        metalness: 0.05,
      });
      const bdChairs: DiningChairSpec[] = [];
      const bdTableXs: readonly number[] = [-15.2, -7.2, 7.2, 15.2];
      const bdTableZs: readonly number[] = [-8.4, -2.8, 2.8, 8.4];

      for (const tx of bdTableXs) {
        for (const tz of bdTableZs) {
          if (tx === 15.2 && (tz === -8.4 || tz === -2.8)) continue;

          const trim = new THREE.Mesh(new THREE.BoxGeometry(4.86, 0.05, 1.21), m.darkMetal);
          trim.position.set(tx, 0.72, tz);
          const top = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.06, 1.15), creamTableMat);
          top.position.set(tx, 0.765, tz);
          top.receiveShadow = true;
          const legL = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.72, 0.94), m.darkMetal);
          legL.position.set(tx - 2.1, 0.36, tz);
          const legR = legL.clone();
          legR.position.x = tx + 2.1;
          g.add(trim, top, legL, legR);
          addOrientedCollider(frame, tx, tz, 4.86, 0.9, 1.22, 'Blue Dove Dining Table');

          for (let c = 0; c < 4; c++) {
            const cx = tx - 1.65 + c * 1.1;
            bdChairs.push({ x: cx, z: tz - 0.86, rotY: 0, colorHex: 0xeab308 });
            bdChairs.push({ x: cx, z: tz + 0.86, rotY: Math.PI, colorHex: 0xeab308 });
          }
        }
      }
      addInstancedDiningChairs(g, bdChairs, m.darkMetal);

      // Stainless buffet counters: West flank (full) & East front wing (clear of staircase)
      const sneezeMat = new THREE.MeshStandardMaterial({
        color: 0xdff2fa,
        transparent: true,
        opacity: 0.35,
        roughness: 0.1,
        side: THREE.DoubleSide,
      });
      {
        const counter = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.95, 13.0), steelMat);
        counter.position.set(-20.0, 0.475, 0);
        const sneeze = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.44, 12.6), sneezeMat);
        sneeze.position.set(-19.38, 1.17, 0);
        g.add(counter, sneeze);
        addOrientedCollider(frame, -20.0, 0, 1.36, 1.3, 13.05, 'Blue Dove Serving Counter W');
        for (let t = 0; t < 6; t++) {
          const tray = new THREE.Mesh(
            new THREE.BoxGeometry(0.7, 0.08, 1.25),
            t % 2 === 0 ? yellowChairMat : orangeChairMat
          );
          tray.position.set(-20.0, 0.99, -4.5 + t * 1.8);
          g.add(tray);
        }
      }
      {
        const counter = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.95, 11.0), steelMat);
        counter.position.set(20.0, 0.475, 4.5);
        const sneeze = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.44, 10.6), sneezeMat);
        sneeze.position.set(19.38, 1.17, 4.5);
        g.add(counter, sneeze);
        addOrientedCollider(frame, 20.0, 4.5, 1.36, 1.3, 11.05, 'Blue Dove Serving Counter E');
        for (let t = 0; t < 5; t++) {
          const tray = new THREE.Mesh(
            new THREE.BoxGeometry(0.7, 0.08, 1.25),
            t % 2 === 0 ? yellowChairMat : orangeChairMat
          );
          tray.position.set(20.0, 0.99, 0.5 + t * 2.0);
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

      // 3 bright ground interior PointLights (localY = 4.15)
      const bdLight1 = new THREE.PointLight(0xfff6e8, 2.4, 42, 1.15);
      bdLight1.position.set(0, 4.15, 2.0);
      const bdLight2 = new THREE.PointLight(0xfff6e8, 2.3, 38, 1.15);
      bdLight2.position.set(-13, 4.15, -2.0);
      const bdLight3 = new THREE.PointLight(0xfff6e8, 2.3, 38, 1.15);
      bdLight3.position.set(13, 4.15, -2.0);
      g.add(bdLight1, bdLight2, bdLight3);

      // -------------------------------------------------------------------
      // FULL OPEN-AIR 1ST FLOOR (localY = 5.15, ceiling underside = 9.94)
      // -------------------------------------------------------------------
      const bdUpperCeiling = new THREE.Mesh(new THREE.BoxGeometry(49.0, 0.02, 27.2), brightWhiteCeilingMat);
      bdUpperCeiling.position.set(0, upperCeilY + 0.01, 0);
      bdUpperCeiling.receiveShadow = true;
      g.add(bdUpperCeiling);

      for (const lz of [-8.8, -2.6, 3.2, 8.8]) {
        for (const lx of [-18.5, -9.5, 0, 9.5, 18.5]) {
          const light = new THREE.Mesh(downlightGeo, m.fluorescent);
          light.position.set(lx, upperCeilY - 0.03, lz);
          g.add(light);
        }
      }
      for (const lz of [-7.0, 7.0]) {
        for (const lx of [-15.0, -5.0, 5.0, 15.0]) {
          addCeilingFan(g, lx, upperCeilY - 0.02, lz, woodFanMat);
        }
      }

      // Upper rear wall liner (lz = -13.65 gives extra breathing room behind top stair landing!)
      const upperRearH = upperCeilY - firstFloorY;
      const upperRearLiner = new THREE.Mesh(new THREE.PlaneGeometry(48.6, upperRearH), whiteEdgeMat);
      upperRearLiner.position.set(0, firstFloorY + upperRearH * 0.5, -13.65);
      const upperRearBand = new THREE.Mesh(new THREE.PlaneGeometry(48.6, 0.72), coralMat);
      upperRearBand.position.set(0, firstFloorY + 0.36, -13.61);
      g.add(upperRearLiner, upperRearBand);

      const upperG = new THREE.Group();
      upperG.name = 'BlueDoveUpperOpenFloor';
      upperG.position.y = firstFloorY;
      g.add(upperG);

      // East/Center Upper Dining: 6 dark-trimmed cream tables w/ bright yellow armchairs
      const bdUpperChairs: DiningChairSpec[] = [];
      for (const ux of [1.6, 9.2]) {
        for (const uz of [-6.0, 1.5, 8.5]) {
          addUpperDiningTable(upperG, frame, bdUpperChairs, ux, uz, creamTableMat, [0xeab308], firstFloorY, 'BD Upper Dining Table');
        }
      }
      addInstancedDiningChairs(upperG, bdUpperChairs, m.darkMetal);

      // West Open-Air Blue Dove Fitness Studio (lx ∈ [-20.5, -4.0])
      const bdGymMat = new THREE.Mesh(new THREE.BoxGeometry(16.5, 0.04, 20.0), gymRubberMat);
      bdGymMat.position.set(-12.25, 0.02, -1.5);
      bdGymMat.receiveShadow = true;
      upperG.add(bdGymMat);

      for (const tx of [-17.8, -15.0, -12.2, -9.4]) {
        addTreadmill(upperG, frame, tx, 5.2, firstFloorY, 'Blue Dove Treadmill');
      }
      for (const bx of [-16.8, -11.4]) {
        addWeightBench(upperG, frame, bx, -4.2, firstFloorY, 'Blue Dove Bench Press');
      }
      addDumbbellRack(upperG, frame, -19.2, -8.6, firstFloorY, 'Blue Dove Dumbbell Rack');

      // Colorful yoga mats in the airy stretch zone
      const yogaColors: readonly number[] = [0x0d9488, 0xf97316, 0xeab308, 0x7c3aed];
      const yogaZs: readonly number[] = [-6.0, -3.5, -1.0, 1.5];
      for (let yi = 0; yi < yogaZs.length; yi++) {
        const yMat = new THREE.MeshStandardMaterial({ color: yogaColors[yi], roughness: 0.88 });
        const mat = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.025, 0.72), yMat);
        mat.position.set(-6.4, 0.052, yogaZs[yi]);
        mat.receiveShadow = true;
        const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.68, 10), yMat);
        roll.rotation.x = Math.PI * 0.5;
        roll.position.set(-7.3, 0.095, yogaZs[yi]);
        upperG.add(mat, roll);
      }

      addSignBoard(
        upperG,
        'BLUE DOVE FITNESS STUDIO',
        'OPEN-AIR GYM • CARDIO • WEIGHTS • YOGA',
        12.4,
        1.75,
        -12.25,
        3.1,
        -13.5,
        0,
        { bg: '#1e3a8a', fg: '#fef08a', accent: '#f4c430', glow: true }
      );

      // 2 bright upper-level PointLights (gym + open dining terrace)
      const bdUpLight1 = new THREE.PointLight(0xf0f7ff, 2.5, 40, 1.15);
      bdUpLight1.position.set(-12.25, 4.1, -1.5);
      const bdUpLight2 = new THREE.PointLight(0xfff6e8, 2.4, 40, 1.15);
      bdUpLight2.position.set(8.5, 4.1, 2.0);
      upperG.add(bdUpLight1, bdUpLight2);

      // Interactable near East front serving counter (ground)
      const [ix, iz] = toWorld(frame, 17.5, 4.0);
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

      // Interactable inside Blue Dove Open-Air Fitness Studio (1st floor)
      const [gx, gz] = toWorld(frame, -12.25, 0.0);
      interactables.push({
        id: 'blue-dove-gym',
        label: 'Hit Blue Dove Open-Air Gym',
        position: { x: gx, y: y + firstFloorY, z: gz },
        radius: 6.0,
        onInteract: (ctx) => {
          ctx.playChime(true);
          ctx.grantSpeedBoost(25, 'Blue Dove Gym Pump');
          ctx.showToast(
            'Blue Dove Fitness Studio',
            'Open-Air Workout Complete!',
            'Cardio, bench sets & yoga stretch — +25s speed boost active!'
          );
        },
      });

      root.add(g);
    }
  }

  return { interactables };
}
