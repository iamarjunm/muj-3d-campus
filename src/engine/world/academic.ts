import * as THREE from 'three';
import type { InteractableItem } from '@/types/campus';
import { getMaterials, type MaterialsPalette } from '@/engine/core/materials';
import { createSignTexture, createWoodSlatCladdingTexture, type SignTextureOptions } from '@/engine/core/textures';
import {
  addBoxCollider,
  addWallSegment,
  STAIRS_START,
  STAIRS_LEN,
  STAIRS_UX,
  STAIRS_UZ,
  STAIRS_HALF_WIDTH,
  STAIRS_TOP_Y,
} from '@/engine/core/terrain';
import { REAL_BUILDINGS, type OsmBuilding } from '@/engine/data/mujRealMap';
import {
  createExtrudedPolygonMesh,
  addPolygonCollider,
  polygonBounds,
  pointInPolygon,
  ensureWindingXZ,
} from '@/engine/data/geometryHelpers';

export interface AcademicZoneHandle {
  interactables: InteractableItem[];
  update: (dt: number, elapsed: number, playerPos: { x: number; y: number; z: number }) => void;
}

interface FlagRig {
  geo: THREE.PlaneGeometry;
  baseX: Float32Array;
  baseY: Float32Array;
  width: number;
  phaseOffset: number;
}

interface BoomGateRig {
  centerX: number;
  centerZ: number;
  pivots: Array<{ group: THREE.Group; sign: 1 | -1 }>;
  angle: number;
}

function addBox(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  castShadow = false,
  receiveShadow = true
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  parent.add(mesh);
  return mesh;
}

function addCyl(
  parent: THREE.Object3D,
  rt: number,
  rb: number,
  h: number,
  segs: number,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  castShadow = false,
  receiveShadow = true
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, segs), mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  parent.add(mesh);
  return mesh;
}

function expandPolygon(poly: readonly [number, number][], meters: number): [number, number][] {
  const b = polygonBounds(poly);
  return poly.map(([x, z]) => {
    const dx = x - b.cx;
    const dz = z - b.cz;
    const d = Math.hypot(dx, dz) || 1;
    return [x + (dx / d) * meters, z + (dz / d) * meters];
  });
}

function createLotusDomeGeometry(radius: number, height: number, radialSegs = 40): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [];
  const steps = 18;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const angle = t * (Math.PI / 2);
    const flare = Math.sin(t * Math.PI) * 0.05;
    const r = Math.max(0.01, radius * (Math.cos(angle) * 0.97 + flare));
    const y = Math.pow(Math.sin(angle), 0.93) * height;
    pts.push(new THREE.Vector2(r, y));
  }
  return new THREE.LatheGeometry(pts, radialSegs);
}

function createArchSpandrelGeometry(
  outerW: number,
  outerH: number,
  archW: number,
  archSpringY: number,
  archPeakY: number,
  depth: number
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const hw = outerW / 2;
  const ahw = Math.min(hw - 0.05, archW / 2);
  // Trace one continuous open-bottom arch outline so NO floating bottom bar crosses the opening!
  shape.moveTo(-hw, 0);
  shape.lineTo(-ahw, 0);
  shape.lineTo(-ahw, archSpringY);
  shape.absarc(0, archSpringY, ahw, Math.PI, 0, true);
  if (archPeakY > archSpringY + ahw + 0.05) {
    shape.lineTo(ahw, archSpringY);
  }
  shape.lineTo(ahw, 0);
  shape.lineTo(hw, 0);
  shape.lineTo(hw, outerH);
  shape.lineTo(-hw, outerH);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: false,
    curveSegments: 16,
  });
  geo.translate(0, 0, -depth / 2);
  return geo;
}

function createKalashFinial(
  parent: THREE.Object3D,
  x: number,
  baseY: number,
  z: number,
  scale: number,
  m: MaterialsPalette
): void {
  const g = new THREE.Group();
  g.position.set(x, baseY, z);
  g.scale.setScalar(scale);
  const pts = [
    new THREE.Vector2(0.01, 0),
    new THREE.Vector2(0.54, 0.08),
    new THREE.Vector2(0.3, 0.3),
    new THREE.Vector2(0.48, 0.62),
    new THREE.Vector2(0.16, 1.05),
    new THREE.Vector2(0.25, 1.28),
    new THREE.Vector2(0.07, 1.65),
    new THREE.Vector2(0.03, 2.3),
    new THREE.Vector2(0.005, 2.68),
  ];
  g.add(new THREE.Mesh(new THREE.LatheGeometry(pts, 14), m.gold));
  parent.add(g);
}

/**
 * Crisp WHITE-domed Rajasthani Chhatri cupola (matches YouTube campus tour frames).
 */
function buildWhiteChhatri(
  parent: THREE.Object3D,
  x: number,
  baseY: number,
  z: number,
  scale: number,
  m: MaterialsPalette,
  octagonal = true
): void {
  const g = new THREE.Group();
  g.position.set(x, baseY, z);
  g.scale.setScalar(scale);

  const sides = octagonal ? 8 : 4;
  addCyl(g, 2.25, 2.45, 0.36, sides, m.sandstone, 0, 0.18, 0, false, true);
  addCyl(g, 2.05, 2.2, 0.2, sides, m.whitePlaster, 0, 0.46, 0, false, true);

  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2 + (octagonal ? Math.PI / 8 : Math.PI / 4);
    const cx = Math.cos(a) * 1.55;
    const cz = Math.sin(a) * 1.55;
    addCyl(g, 0.12, 0.15, 2.35, 8, m.whitePlaster, cx, 1.72, cz, false, true);
    addBox(g, 0.36, 0.16, 0.36, m.whitePlaster, cx, 2.94, cz);
    addBox(g, 0.34, 0.14, 0.34, m.sandstone, cx, 0.62, cz);
  }

  addCyl(g, 2.15, 2.75, 0.24, sides, m.whitePlaster, 0, 3.08, 0, false, true);
  addCyl(g, 1.75, 1.92, 0.5, 14, m.whitePlaster, 0, 3.44, 0, false, true);
  const dome = new THREE.Mesh(createLotusDomeGeometry(1.74, 1.85, 18), m.whitePlaster);
  dome.position.y = 3.68;
  dome.castShadow = false;
  g.add(dome);
  createKalashFinial(g, 0, 5.45, 0, 0.46, m);

  parent.add(g);
}

function buildSignBoard(
  parent: THREE.Object3D,
  title: string,
  subtitle: string,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  rotY: number,
  opts: SignTextureOptions,
  m: MaterialsPalette,
  emissiveGlow = 0.22,
  doubleSided = false
): void {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = rotY;

  addBox(g, w + 0.3, h + 0.3, 0.22, m.darkMetal, 0, 0, -0.04);
  addBox(g, w + 0.12, h + 0.12, 0.16, m.gold, 0, 0, 0);

  const tex = createSignTexture(title, subtitle, {
    width: Math.max(512, Math.round(w * 96)),
    height: Math.max(160, Math.round(h * 96)),
    ...opts,
  });
  const faceMat = new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.42,
    metalness: 0.1,
    emissive: new THREE.Color(opts.accent ?? '#e0a058'),
    emissiveMap: tex,
    emissiveIntensity: emissiveGlow,
  });
  const faceGeo = new THREE.PlaneGeometry(w, h);
  const face = new THREE.Mesh(faceGeo, faceMat);
  face.position.z = 0.095;
  g.add(face);

  if (doubleSided) {
    const backFace = new THREE.Mesh(faceGeo, faceMat);
    backFace.position.z = -0.165;
    backFace.rotation.y = Math.PI;
    g.add(backFace);
  }

  parent.add(g);
}

function buildLampPedestal(
  parent: THREE.Object3D,
  x: number,
  baseY: number,
  z: number,
  postHeight: number,
  m: MaterialsPalette
): void {
  if (postHeight > 0.35) {
    addCyl(parent, 0.06, 0.09, postHeight, 8, m.darkMetal, x, baseY + postHeight / 2, z);
  }
  addCyl(parent, 0.14, 0.1, 0.1, 8, m.gold, x, baseY + postHeight + 0.04, z);
  const orb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), m.lampBulb);
  orb.position.set(x, baseY + postHeight + 0.26, z);
  parent.add(orb);
}

function createSolarArrayOnPolygon(
  parent: THREE.Object3D,
  poly: readonly [number, number][],
  roofY: number,
  m: MaterialsPalette,
  spacingX = 11.0,
  spacingZ = 13.0
): void {
  const bounds = polygonBounds(poly);
  const positions: Array<[number, number]> = [];
  for (let x = bounds.minX + 6; x <= bounds.maxX - 6; x += spacingX) {
    for (let z = bounds.minZ + 6; z <= bounds.maxZ - 6; z += spacingZ) {
      if (
        pointInPolygon(x, z, poly) &&
        pointInPolygon(x - 2.2, z - 1.4, poly) &&
        pointInPolygon(x + 2.2, z + 1.4, poly)
      ) {
        positions.push([x, z]);
      }
    }
  }
  if (positions.length === 0) return;

  const panelGeo = new THREE.BoxGeometry(4.8, 0.09, 2.9);
  const panelInst = new THREE.InstancedMesh(panelGeo, m.solarPanel, positions.length);
  const legGeo = new THREE.BoxGeometry(0.16, 0.9, 0.16);
  const legInst = new THREE.InstancedMesh(legGeo, m.darkMetal, positions.length * 2);
  const dummy = new THREE.Object3D();

  for (let i = 0; i < positions.length; i++) {
    const [px, pz] = positions[i];
    dummy.position.set(px, roofY + 1.25, pz);
    dummy.rotation.set(0.32, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    panelInst.setMatrixAt(i, dummy.matrix);

    for (let s = 0; s < 2; s++) {
      dummy.position.set(px + (s === 0 ? -1.6 : 1.6), roofY + 0.85, pz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      legInst.setMatrixAt(i * 2 + s, dummy.matrix);
    }
  }
  panelInst.instanceMatrix.needsUpdate = true;
  legInst.instanceMatrix.needsUpdate = true;
  parent.add(panelInst);
  parent.add(legInst);
}

function createPerimeterVerticalFins(
  parent: THREE.Object3D,
  poly: readonly [number, number][],
  baseY: number,
  height: number,
  spacing: number,
  width: number,
  depth: number,
  mat: THREE.Material,
  skipEdgeIndices?: Set<number>
): void {
  const matrices: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();

  for (let i = 0; i < poly.length; i++) {
    if (skipEdgeIndices?.has(i)) continue;
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len < spacing * 1.15) continue;
    const count = Math.floor(len / spacing);
    const angle = Math.atan2(dx, dz);
    for (let s = 1; s < count; s++) {
      const t = s / count;
      dummy.position.set(a[0] + dx * t, baseY + height / 2, a[1] + dz * t);
      dummy.rotation.set(0, angle, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      matrices.push(dummy.matrix.clone());
    }
  }
  if (matrices.length === 0) return;

  const inst = new THREE.InstancedMesh(new THREE.BoxGeometry(width, height, depth), mat, matrices.length);
  for (let i = 0; i < matrices.length; i++) {
    inst.setMatrixAt(i, matrices[i]);
  }
  inst.instanceMatrix.needsUpdate = true;
  parent.add(inst);
}

/**
 * Adds tall bright white geometric jaali lattice screen bays along the longest edges
 * of AB2 wings (matches step_733_shot_1.png).
 */
function addAb2WhiteJaaliScreens(
  parent: THREE.Object3D,
  poly: readonly [number, number][],
  height: number,
  m: MaterialsPalette
): void {
  const b = polygonBounds(poly);
  const matrices: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();

  for (let i = 0; i < poly.length; i++) {
    const p1 = poly[i];
    const p2 = poly[(i + 1) % poly.length];
    const dx = p2[0] - p1[0];
    const dz = p2[1] - p1[1];
    const len = Math.hypot(dx, dz);
    if (len < 11.5) continue;
    const mx = (p1[0] + p2[0]) * 0.5;
    const mz = (p1[1] + p2[1]) * 0.5;
    // Slight outward nudge away from polygon centroid
    const odx = mx - b.cx;
    const odz = mz - b.cz;
    const od = Math.hypot(odx, odz) || 1;
    const bayCount = Math.max(1, Math.floor(len / 10));
    const angle = Math.atan2(dx, dz);
    for (let k = 0; k < bayCount; k++) {
      const t = (k + 0.5) / bayCount;
      dummy.position.set(
        p1[0] + dx * t + (odx / od) * 0.22,
        height * 0.54,
        p1[1] + dz * t + (odz / od) * 0.22
      );
      dummy.rotation.set(0, angle + Math.PI / 2, 0);
      dummy.scale.set(2.4, height * 0.72, 0.22);
      dummy.updateMatrix();
      matrices.push(dummy.matrix.clone());
    }
  }
  if (matrices.length === 0) return;

  const inst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), m.jali, matrices.length);
  for (let i = 0; i < matrices.length; i++) {
    inst.setMatrixAt(i, matrices[i]);
  }
  inst.instanceMatrix.needsUpdate = true;
  parent.add(inst);
}

function createIndianFlagTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 320;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#FF9933';
  ctx.fillRect(0, 0, w, h / 3);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, h / 3, w, h / 3);
  ctx.fillStyle = '#138808';
  ctx.fillRect(0, (h * 2) / 3, w, h / 3);

  const cx = w / 2;
  const cy = h / 2;
  const r = h * 0.132;
  ctx.strokeStyle = '#000080';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#000080';
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.18, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 2;
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createMujFlagTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 320;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#c85a1c');
  grad.addColorStop(0.55, '#e87d2e');
  grad.addColorStop(1, '#f4b142');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#ffe5a3';
  ctx.lineWidth = 10;
  ctx.strokeRect(14, 14, w - 28, h - 28);

  const cx = w * 0.3;
  const cy = h * 0.5;
  ctx.fillStyle = '#2d150c';
  ctx.beginPath();
  ctx.arc(cx, cy, 72, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ffd27a';
  ctx.lineWidth = 6;
  ctx.stroke();
  ctx.fillStyle = '#f5a54a';
  ctx.beginPath();
  ctx.arc(cx, cy + 8, 36, Math.PI, 0);
  ctx.fill();
  ctx.fillRect(cx - 44, cy + 8, 88, 16);
  ctx.fillRect(cx - 3, cy - 44, 6, 20);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff5e0';
  ctx.font = '800 84px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText('MUJ', w * 0.68, h * 0.44);
  ctx.fillStyle = '#2a120a';
  ctx.font = '700 22px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText('EST. 2011 • JAIPUR', w * 0.68, h * 0.66);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createHeartGeometry(scale = 1): THREE.ExtrudeGeometry {
  const s = new THREE.Shape();
  s.moveTo(0, -0.78);
  s.bezierCurveTo(0.85, -0.25, 1.15, 0.45, 0.62, 0.85);
  s.bezierCurveTo(0.28, 1.08, 0.05, 0.82, 0, 0.56);
  s.bezierCurveTo(-0.05, 0.82, -0.28, 1.08, -0.62, 0.85);
  s.bezierCurveTo(-1.15, 0.45, -0.85, -0.25, 0, -0.78);
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.34,
    bevelEnabled: true,
    bevelThickness: 0.07,
    bevelSize: 0.06,
    bevelSegments: 4,
    curveSegments: 20,
  });
  geo.translate(0, 0, -0.17);
  geo.scale(scale, scale, scale);
  return geo;
}

function createBoomArmTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 32;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#dc2626' : '#f8fafc';
    ctx.fillRect(i * 32, 0, 32, h);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.repeat.set(2, 1);
  return tex;
}

function createEventPosterMaterial(
  title: string,
  subtitle: string,
  bg: string,
  accent: string
): THREE.MeshStandardMaterial {
  const tex = createSignTexture(title, subtitle, {
    bg,
    fg: '#ffffff',
    accent,
    width: 384,
    height: 512,
    border: true,
  });
  return new THREE.MeshStandardMaterial({
    map: tex,
    emissive: new THREE.Color(accent),
    emissiveMap: tex,
    emissiveIntensity: 0.38,
    roughness: 0.32,
  });
}

function buildWroughtIronGateLeaf(
  parent: THREE.Object3D,
  width: number,
  height: number,
  m: MaterialsPalette
): void {
  // Bottom & top horizontal rails
  addBox(parent, width, 0.14, 0.1, m.darkMetal, width * 0.5, 0.35, 0);
  addBox(parent, width, 0.14, 0.1, m.darkMetal, width * 0.5, height * 0.52, 0);
  addBox(parent, width, 0.14, 0.1, m.darkMetal, width * 0.5, height - 0.18, 0);
  // Hinge post & lead post
  addBox(parent, 0.16, height, 0.16, m.darkMetal, 0.08, height * 0.5, 0);
  addBox(parent, 0.16, height, 0.16, m.darkMetal, width - 0.08, height * 0.5, 0);

  // Vertical iron bars + gold-tipped spear finials
  const barCount = Math.max(4, Math.floor(width / 0.42));
  for (let i = 1; i < barCount; i++) {
    const bx = (i / barCount) * width;
    addBox(parent, 0.06, height - 0.25, 0.06, m.darkMetal, bx, height * 0.5, 0);
    const spear = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.34, 6), m.gold);
    spear.position.set(bx, height + 0.12, 0);
    parent.add(spear);
  }
}

function localToWorldXZ(
  originX: number,
  originZ: number,
  rotY: number,
  lx: number,
  lz: number
): [number, number] {
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  return [originX + lx * c + lz * s, originZ - lx * s + lz * c];
}

function buildSteelHandrail(
  parent: THREE.Object3D,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  mat: THREE.Material,
  railHeight = 0.96,
  postCount = 4
): void {
  const startTop = new THREE.Vector3(x0, y0 + railHeight, z0);
  const endTop = new THREE.Vector3(x1, y1 + railHeight, z1);
  const spanVec = endTop.clone().sub(startTop);
  const spanLen = spanVec.length();
  if (spanLen < 0.05) return;

  const up = new THREE.Vector3(0, 1, 0);
  const dir = spanVec.clone().normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(up, dir);

  const topRail = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, spanLen + 0.14, 10), mat);
  topRail.position.copy(startTop).addScaledVector(spanVec, 0.5);
  topRail.quaternion.copy(q);
  parent.add(topRail);

  const midRail = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, spanLen, 8), mat);
  midRail.position.set((x0 + x1) * 0.5, (y0 + y1) * 0.5 + railHeight * 0.56, (z0 + z1) * 0.5);
  midRail.quaternion.copy(q);
  parent.add(midRail);

  const count = Math.max(2, postCount);
  for (let i = 0; i < count; i++) {
    const f = i / (count - 1);
    const px = x0 + (x1 - x0) * f;
    const py = y0 + (y1 - y0) * f;
    const pz = z0 + (z1 - z0) * f;
    addCyl(parent, 0.028, 0.03, railHeight, 8, mat, px, py + railHeight * 0.5, pz);
    addCyl(parent, 0.068, 0.075, 0.04, 8, mat, px, py + 0.02, pz);
  }
}

function buildTerracottaPottedPlant(
  parent: THREE.Object3D,
  x: number,
  baseY: number,
  z: number,
  scale: number,
  m: MaterialsPalette
): void {
  const g = new THREE.Group();
  g.position.set(x, baseY, z);
  g.scale.setScalar(scale);

  addCyl(g, 0.44, 0.3, 0.64, 12, m.sandstoneDark, 0, 0.32, 0, false, true);
  addCyl(g, 0.49, 0.46, 0.12, 12, m.sandstoneDark, 0, 0.64, 0, false, true);
  addCyl(g, 0.4, 0.4, 0.06, 10, m.trunk, 0, 0.66, 0, false, true);

  const bushMat = m.foliage;
  const bushLight = m.foliageLight;
  const puffs: Array<[number, number, number, number, THREE.Material]> = [
    [0, 1.02, 0, 0.44, bushMat],
    [0.24, 0.9, 0.16, 0.3, bushLight],
    [-0.22, 0.92, -0.14, 0.32, bushLight],
    [0.14, 1.18, -0.12, 0.28, bushLight],
    [-0.14, 1.15, 0.18, 0.26, bushMat],
  ];
  for (const [px, py, pz, pr, pm] of puffs) {
    const puff = new THREE.Mesh(new THREE.DodecahedronGeometry(pr, 1), pm);
    puff.position.set(px, py, pz);
    g.add(puff);
  }
  parent.add(g);
}

function createCorrugatedShutterTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#8b929a';
  ctx.fillRect(0, 0, w, h);

  const slatH = 8;
  for (let y = 0; y < h; y += slatH) {
    ctx.fillStyle = '#a2aab3';
    ctx.fillRect(0, y, w, 3);
    ctx.fillStyle = '#5c626a';
    ctx.fillRect(0, y + 5, w, 2);
  }
  // Bottom steel lock bar & yellow-black industrial caution strip
  ctx.fillStyle = '#2d3138';
  ctx.fillRect(0, h - 22, w, 22);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, h - 38, w, 16);
  ctx.clip();
  ctx.fillStyle = '#eab308';
  ctx.fillRect(0, h - 38, w, 16);
  ctx.fillStyle = '#18181b';
  for (let sx = -32; sx < w + 32; sx += 28) {
    ctx.beginPath();
    ctx.moveTo(sx, h - 22);
    ctx.lineTo(sx + 14, h - 38);
    ctx.lineTo(sx + 26, h - 38);
    ctx.lineTo(sx + 12, h - 22);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSafetyBollardTexture(): THREE.CanvasTexture {
  const w = 64;
  const h = 128;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  for (let i = 0; i < 6; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#facc15' : '#18181b';
    ctx.fillRect(0, i * (h / 6), w, h / 6 + 1);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createTerracottaWalkwayTexture(repeatX: number, repeatY: number): THREE.CanvasTexture {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#c48671';
  ctx.fillRect(0, 0, s, s);
  const grid = 4;
  const cell = s / grid;
  const tones = ['#d99b86', '#d3937e', '#e0a591', '#cf8e79'];
  for (let r = 0; r < grid; r++) {
    for (let col = 0; col < grid; col++) {
      ctx.fillStyle = tones[(r * 3 + col * 5) % tones.length];
      ctx.fillRect(col * cell + 2, r * cell + 2, cell - 4, cell - 4);
      ctx.strokeStyle = 'rgba(255,235,225,0.22)';
      ctx.lineWidth = 1;
      ctx.strokeRect(col * cell + 3, r * cell + 3, cell - 6, cell - 6);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  return tex;
}

function createMujCrestTexture(): THREE.CanvasTexture {
  const s = 512;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, s, s);

  const cx = s * 0.5;
  const cy = s * 0.5;
  ctx.beginPath();
  ctx.arc(cx, cy, 244, 0, Math.PI * 2);
  ctx.fillStyle = '#7f1d1d';
  ctx.fill();
  ctx.lineWidth = 16;
  ctx.strokeStyle = '#eab308';
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, 206, 0, Math.PI * 2);
  ctx.lineWidth = 6;
  ctx.strokeStyle = '#fde68a';
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, 166, 0, Math.PI * 2);
  ctx.fillStyle = '#5c1111';
  ctx.fill();

  // Stylized MUJ Dome crest emblem inside shield
  ctx.fillStyle = '#f59e0b';
  ctx.beginPath();
  ctx.arc(cx, cy + 12, 76, Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#fff5e0';
  ctx.fillRect(cx - 88, cy + 12, 176, 16);
  ctx.fillRect(cx - 72, cy + 28, 144, 40);
  ctx.fillStyle = '#eab308';
  ctx.fillRect(cx - 5, cy - 102, 10, 40);
  ctx.beginPath();
  ctx.arc(cx, cy - 104, 11, 0, Math.PI * 2);
  ctx.fill();

  // Crisp gold crest arc labels
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fef3c7';
  ctx.font = '800 38px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText('MANIPAL', cx, cy - 138);
  ctx.font = '800 34px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText('JAIPUR', cx, cy + 120);
  ctx.fillStyle = '#fcd34d';
  ctx.font = '700 22px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText('EST. 2011', cx, cy + 152);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function buildDatePalm(
  parent: THREE.Object3D,
  x: number,
  baseY: number,
  z: number,
  scale: number,
  rotY: number,
  m: MaterialsPalette,
  leanRad = 0
): void {
  const g = new THREE.Group();
  g.position.set(x, baseY, z);
  g.rotation.y = rotY;
  g.rotation.z = leanRad;
  g.scale.setScalar(scale);

  const barkDark = new THREE.MeshStandardMaterial({ color: 0x6b4c33, roughness: 0.92, metalness: 0.02 });
  const barkRing = new THREE.MeshStandardMaterial({ color: 0x8d6a4c, roughness: 0.9, metalness: 0.02 });
  const frondMat = new THREE.MeshStandardMaterial({
    color: 0x3b6e2f,
    roughness: 0.78,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  const frondBright = new THREE.MeshStandardMaterial({
    color: 0x4f893b,
    roughness: 0.76,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });

  // Ringed date palm trunk (11 tapered stacked segments w/ alternating bark ridges)
  const segCount = 11;
  const segH = 0.64;
  for (let i = 0; i < segCount; i++) {
    const f = i / segCount;
    const rb = 0.34 - f * 0.1;
    const rt = 0.36 - f * 0.095;
    addCyl(g, rt, rb, segH - 0.08, 10, barkDark, 0, i * segH + segH * 0.45, 0, true, true);
    addCyl(g, rt + 0.045, rb + 0.02, 0.14, 10, barkRing, 0, (i + 1) * segH - 0.04, 0, false, true);
  }
  const crownY = segCount * segH;
  addCyl(g, 0.24, 0.31, 0.55, 10, m.trunk, 0, crownY + 0.18, 0);

  // 14 radial arched date palm frond blades in two lush drooping tiers
  const frondCount = 14;
  for (let i = 0; i < frondCount; i++) {
    const isUpper = i % 2 === 0;
    const a = (i / frondCount) * Math.PI * 2;
    const len = isUpper ? 3.2 : 3.7;
    const lift = isUpper ? 1.55 : 0.72;
    const droop = isUpper ? 1.65 : 2.15;
    const segs = 6;
    const widths = [0.09, 0.32, 0.42, 0.38, 0.24, 0.1, 0.01];
    const verts: number[] = [];
    const pts: Array<{ r: number; y: number; w: number }> = [];
    for (let s = 0; s <= segs; s++) {
      const f = s / segs;
      pts.push({
        r: f * len,
        y: Math.sin(f * Math.PI * 0.75) * lift - f * f * droop,
        w: widths[s],
      });
    }
    for (let s = 0; s < segs; s++) {
      const p0 = pts[s];
      const p1 = pts[s + 1];
      const p0L = [p0.r, p0.y - 0.11, -p0.w];
      const p0M = [p0.r, p0.y + 0.06, 0];
      const p0R = [p0.r, p0.y - 0.11, p0.w];
      const p1L = [p1.r, p1.y - 0.11, -p1.w];
      const p1M = [p1.r, p1.y + 0.06, 0];
      const p1R = [p1.r, p1.y - 0.11, p1.w];
      verts.push(...p0M, ...p1M, ...p0L, ...p0L, ...p1M, ...p1L);
      verts.push(...p0M, ...p0R, ...p1M, ...p0R, ...p1R, ...p1M);
    }
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    fg.computeVertexNormals();
    const blade = new THREE.Mesh(fg, isUpper ? frondBright : frondMat);
    blade.position.y = crownY + 0.32;
    blade.rotation.y = a;
    g.add(blade);
  }
  parent.add(g);
}

function buildYellowFlowerPot(
  parent: THREE.Object3D,
  x: number,
  baseY: number,
  z: number,
  scale: number,
  isPalm: boolean,
  potMat: THREE.Material,
  m: MaterialsPalette
): void {
  const g = new THREE.Group();
  g.position.set(x, baseY, z);
  g.scale.setScalar(scale);

  addCyl(g, 0.42, 0.34, 0.58, 16, potMat, 0, 0.29, 0, false, true);
  addCyl(g, 0.47, 0.44, 0.1, 16, potMat, 0, 0.57, 0, false, true);
  addCyl(g, 0.38, 0.38, 0.06, 12, m.trunk, 0, 0.6, 0, false, true);

  if (isPalm) {
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const frond = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.95, 5), i % 2 === 0 ? m.foliage : m.foliageLight);
      frond.position.set(Math.cos(a) * 0.28, 0.94, Math.sin(a) * 0.28);
      frond.rotation.z = -Math.cos(a) * 0.72;
      frond.rotation.x = Math.sin(a) * 0.72;
      g.add(frond);
    }
  } else {
    const puffs: ReadonlyArray<readonly [number, number, number, number, THREE.Material]> = [
      [0, 0.92, 0, 0.38, m.foliage],
      [0.2, 0.84, 0.14, 0.25, m.foliageLight],
      [-0.2, 0.86, -0.14, 0.26, m.foliageLight],
      [0.08, 1.08, -0.1, 0.22, m.bougainvillea],
    ];
    for (const [px, py, pz, pr, mat] of puffs) {
      const mesh = new THREE.Mesh(new THREE.DodecahedronGeometry(pr, 1), mat);
      mesh.position.set(px, py, pz);
      g.add(mesh);
    }
  }
  parent.add(g);
}

function buildVintageTwinLamp(
  parent: THREE.Object3D,
  x: number,
  baseY: number,
  z: number,
  rotY: number,
  greenMat: THREE.Material,
  m: MaterialsPalette
): void {
  const g = new THREE.Group();
  g.position.set(x, baseY, z);
  g.rotation.y = rotY;

  addCyl(g, 0.24, 0.32, 0.35, 12, greenMat, 0, 0.175, 0, false, true);
  addCyl(g, 0.14, 0.22, 0.65, 12, greenMat, 0, 0.65, 0, false, true);
  addCyl(g, 0.08, 0.12, 3.6, 10, greenMat, 0, 2.75, 0, true, true);
  addCyl(g, 0.16, 0.16, 0.12, 12, m.gold, 0, 4.42, 0);
  addCyl(g, 0.06, 0.09, 0.35, 8, greenMat, 0, 4.65, 0);
  const topFin = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.24, 8), m.gold);
  topFin.position.set(0, 4.92, 0);
  g.add(topFin);

  // Twin curved scroll arms + opal globes
  for (const side of [-1, 1] as const) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 4.35, 0),
      new THREE.Vector3(side * 0.34, 4.62, 0),
      new THREE.Vector3(side * 0.72, 4.48, 0),
      new THREE.Vector3(side * 0.76, 4.24, 0),
    ]);
    const arm = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.035, 6, false), greenMat);
    g.add(arm);
    addCyl(g, 0.14, 0.08, 0.09, 10, greenMat, side * 0.76, 4.18, 0);
    const globe = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), m.lampBulb);
    globe.position.set(side * 0.76, 4.42, 0);
    g.add(globe);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.14, 10), greenMat);
    cap.position.set(side * 0.76, 4.66, 0);
    g.add(cap);
  }
  parent.add(g);
}

function buildTrussSpan(
  parent: THREE.Object3D,
  p0: THREE.Vector3,
  p1: THREE.Vector3,
  size: number,
  bays: number,
  mat: THREE.Material
): void {
  const vec = p1.clone().sub(p0);
  const len = vec.length();
  if (len < 0.2) return;

  const g = new THREE.Group();
  g.position.copy(p0);
  g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vec.clone().normalize());

  const hs = size * 0.5;
  const corners: Array<[number, number]> = [
    [-hs, -hs],
    [hs, -hs],
    [hs, hs],
    [-hs, hs],
  ];
  for (const [cx, cz] of corners) {
    addCyl(g, 0.036, 0.036, len, 6, mat, cx, len * 0.5, cz);
  }

  const bayH = len / Math.max(1, bays);
  const diagLen = Math.hypot(size, bayH);
  const diagAngle = Math.atan2(size, bayH);

  for (let i = 0; i <= bays; i++) {
    const y = i * bayH;
    addBox(g, size, 0.035, 0.035, mat, 0, y, -hs);
    addBox(g, size, 0.035, 0.035, mat, 0, y, hs);
    addBox(g, 0.035, 0.035, size, mat, -hs, y, 0);
    addBox(g, 0.035, 0.035, size, mat, hs, y, 0);

    if (i < bays) {
      const ym = y + bayH * 0.5;
      const flip = i % 2 === 0 ? 1 : -1;
      const df = addBox(g, 0.028, diagLen, 0.028, mat, 0, ym, hs);
      df.rotation.z = flip * diagAngle;
      const db = addBox(g, 0.028, diagLen, 0.028, mat, 0, ym, -hs);
      db.rotation.z = -flip * diagAngle;
      const dl = addBox(g, 0.028, diagLen, 0.028, mat, -hs, ym, 0);
      dl.rotation.x = flip * diagAngle;
      const dr = addBox(g, 0.028, diagLen, 0.028, mat, hs, ym, 0);
      dr.rotation.x = -flip * diagAngle;
    }
  }
  parent.add(g);
}

function createCurvedTierGeometry(
  rIn: number,
  rOut: number,
  aStart: number,
  aEnd: number,
  height: number,
  segs = 32
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  for (let i = 0; i <= segs; i++) {
    const a = aStart + (aEnd - aStart) * (i / segs);
    const x = Math.cos(a) * rOut;
    const y = Math.sin(a) * rOut;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  for (let i = segs; i >= 0; i--) {
    const a = aStart + (aEnd - aStart) * (i / segs);
    shape.lineTo(Math.cos(a) * rIn, Math.sin(a) * rIn);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false, curveSegments: 1 });
  geo.rotateX(-Math.PI / 2);
  return geo;
}

function createArchJaliGeometry(
  archW: number,
  archSpringY: number,
  depth: number
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const ahw = archW * 0.5;
  shape.moveTo(-ahw, 0);
  shape.lineTo(ahw, 0);
  shape.lineTo(ahw, archSpringY);
  shape.absarc(0, archSpringY, ahw, 0, Math.PI, false);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: false,
    curveSegments: 18,
  });
  geo.translate(0, 0, -depth * 0.5);
  return geo;
}

function mergeSimpleGeometries(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const nonIndexed = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  let total = 0;
  for (let i = 0; i < nonIndexed.length; i++) {
    total += nonIndexed[i].attributes.position.count;
  }
  const posArr = new Float32Array(total * 3);
  const normArr = new Float32Array(total * 3);
  let off = 0;
  for (let i = 0; i < nonIndexed.length; i++) {
    const g = nonIndexed[i];
    const p = g.attributes.position;
    let n = g.attributes.normal;
    if (!n) {
      g.computeVertexNormals();
      n = g.attributes.normal;
    }
    for (let v = 0; v < p.count; v++) {
      const k = (off + v) * 3;
      posArr[k] = p.getX(v);
      posArr[k + 1] = p.getY(v);
      posArr[k + 2] = p.getZ(v);
      normArr[k] = n.getX(v);
      normArr[k + 1] = n.getY(v);
      normArr[k + 2] = n.getZ(v);
    }
    off += p.count;
  }
  for (let i = 0; i < geos.length; i++) {
    if (nonIndexed[i] !== geos[i]) nonIndexed[i].dispose();
    geos[i].dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
  return out;
}

function createRoyalPalmTrunkGeometry(): THREE.BufferGeometry {
  const trunk = new THREE.CylinderGeometry(0.24, 0.36, 9.6, 12);
  trunk.translate(0, 4.8, 0);
  const bulge = new THREE.CylinderGeometry(0.32, 0.31, 3.0, 12);
  bulge.translate(0, 2.2, 0);
  return mergeSimpleGeometries([trunk, bulge]);
}

function createRoyalPalmCrownGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const shaft = new THREE.CylinderGeometry(0.24, 0.28, 1.85, 10);
  shaft.translate(0, 10.45, 0);
  parts.push(shaft);

  const frondCount = 10;
  for (let i = 0; i < frondCount; i++) {
    const angle = (i / frondCount) * Math.PI * 2;
    const isUpper = i % 2 === 0;
    const len = isUpper ? 3.85 : 4.35;
    const lift = isUpper ? 1.55 : 0.72;
    const segs = 5;
    const widths = [0.1, 0.42, 0.5, 0.36, 0.16, 0.0];
    const pts: Array<{ x: number; y: number; z: number; w: number }> = [];
    for (let s = 0; s <= segs; s++) {
      const f = s / segs;
      const d = f * len;
      const y = 11.25 + Math.sin(f * Math.PI * 0.72) * lift - f * f * 1.9;
      pts.push({
        x: Math.cos(angle) * d,
        y,
        z: Math.sin(angle) * d,
        w: widths[s],
      });
    }
    const px = -Math.sin(angle);
    const pz = Math.cos(angle);
    const verts: number[] = [];
    for (let s = 0; s < segs; s++) {
      const a = pts[s];
      const b = pts[s + 1];
      const aL = [a.x + px * a.w, a.y - 0.14, a.z + pz * a.w];
      const aM = [a.x, a.y + 0.08, a.z];
      const aR = [a.x - px * a.w, a.y - 0.14, a.z - pz * a.w];
      const bL = [b.x + px * b.w, b.y - 0.14, b.z + pz * b.w];
      const bM = [b.x, b.y + 0.08, b.z];
      const bR = [b.x - px * b.w, b.y - 0.14, b.z - pz * b.w];
      verts.push(...aM, ...bM, ...aL, ...aL, ...bM, ...bL);
      verts.push(...aM, ...aL, ...bM, ...aL, ...bL, ...bM);
      verts.push(...aM, ...aR, ...bM, ...aR, ...bR, ...bM);
      verts.push(...aM, ...bM, ...aR, ...aR, ...bM, ...bR);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    g.computeVertexNormals();
    parts.push(g);
  }
  return mergeSimpleGeometries(parts);
}

function buildFlagpole(
  parent: THREE.Object3D,
  flags: FlagRig[],
  x: number,
  baseY: number,
  z: number,
  poleH: number,
  tex: THREE.CanvasTexture,
  phaseOffset: number,
  m: MaterialsPalette,
  fw = 5.0,
  fh = 3.1
): void {
  const poleMat = new THREE.MeshStandardMaterial({ color: 0xe6e8ec, roughness: 0.24, metalness: 0.86 });
  addCyl(parent, 0.09, 0.19, poleH, 12, poleMat, x, baseY + poleH * 0.5, z, true, false);
  const fin = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), m.gold);
  fin.position.set(x, baseY + poleH + 0.18, z);
  parent.add(fin);

  const fGeo = new THREE.PlaneGeometry(fw, fh, 16, 8);
  fGeo.translate(fw / 2 + 0.12, 0, 0);
  const pa = fGeo.attributes.position as THREE.BufferAttribute;
  const baseX = new Float32Array(pa.count);
  const baseYArr = new Float32Array(pa.count);
  for (let v = 0; v < pa.count; v++) {
    baseX[v] = pa.getX(v);
    baseYArr[v] = pa.getY(v);
  }
  const fMesh = new THREE.Mesh(
    fGeo,
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.72, side: THREE.DoubleSide })
  );
  fMesh.position.set(x, baseY + poleH - fh * 0.55, z);
  fMesh.castShadow = true;
  parent.add(fMesh);
  flags.push({ geo: fGeo, baseX, baseY: baseYArr, width: fw, phaseOffset });
}

/**
 * Adds crisp circular upper oculus/medallion windows along the North-West & South
 * boomerang facade segments of the Hero Dome Building.
 */
function addOculusWindow(
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  rotY: number,
  radius: number,
  m: MaterialsPalette
): void {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = rotY;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.18, 8, 20), m.whitePlaster);
  g.add(ring);
  const glass = new THREE.Mesh(new THREE.CircleGeometry(radius - 0.08, 20), m.glassFacade);
  glass.position.z = -0.02;
  g.add(glass);
  parent.add(g);
}

/**
 * Adds 3D block-letter style sign board (bold dark lettering on cream/white fascia)
 * or dark-stone marquee board cleanly framed.
 */
function buildBlockFasciaText(
  parent: THREE.Object3D,
  text: string,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  rotY: number,
  fg = '#201816',
  bg = 'rgba(246,243,238,0.0)'
): void {
  const c = document.createElement('canvas');
  c.width = Math.max(512, Math.round(w * 96));
  c.height = Math.max(128, Math.round(h * 96));
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, c.width, c.height);
  if (!bg.endsWith(',0.0)')) {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, c.width, c.height);
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 ${Math.round(c.height * 0.62)}px "Plus Jakarta Sans", Arial, sans-serif`;
  ctx.fillStyle = fg;
  ctx.fillText(text, c.width / 2, c.height / 2, c.width - 28);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    transparent: bg.endsWith(',0.0)'),
    roughness: 0.45,
    metalness: 0.15,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  mesh.position.set(x, y, z);
  mesh.rotation.y = rotY;
  parent.add(mesh);
}

/**
 * Adds a sleek blocky white 3D capital letter composed of crisp bars centered at x=0, resting at y=0.
 */
function build3DLetter(
  parent: THREE.Object3D,
  ch: string,
  x: number,
  baseY: number,
  mat: THREE.Material
): void {
  const H = 1.65;
  const T = 0.22;
  const D = 0.3;
  const g = new THREE.Group();
  g.position.set(x, baseY, 0);

  if (ch === 'I') {
    addBox(g, T, H, D, mat, 0, H / 2, 0, true, true);
    addBox(g, 0.56, 0.18, D + 0.02, mat, 0, H - 0.09, 0);
    addBox(g, 0.56, 0.18, D + 0.02, mat, 0, 0.09, 0);
  } else if (ch === 'M') {
    addBox(g, T * 0.9, H, D, mat, -0.42, H / 2, 0, true, true);
    addBox(g, T * 0.9, H, D, mat, 0.42, H / 2, 0, true, true);
    addBox(g, T * 0.8, H * 0.56, D, mat, -0.2, H * 0.72, 0).rotation.z = 0.42;
    addBox(g, T * 0.8, H * 0.56, D, mat, 0.2, H * 0.72, 0).rotation.z = -0.42;
  } else if (ch === 'A') {
    addBox(g, T * 0.9, H * 1.02, D, mat, -0.23, H / 2, 0, true, true).rotation.z = -0.24;
    addBox(g, T * 0.9, H * 1.02, D, mat, 0.23, H / 2, 0, true, true).rotation.z = 0.24;
    addBox(g, 0.54, 0.18, D, mat, 0, H * 0.38, 0);
  } else if (ch === 'N') {
    addBox(g, T * 0.9, H, D, mat, -0.34, H / 2, 0, true, true);
    addBox(g, T * 0.9, H, D, mat, 0.34, H / 2, 0, true, true);
    addBox(g, T * 0.82, H * 1.08, D, mat, 0, H / 2, 0).rotation.z = 0.4;
  } else if (ch === 'P') {
    addBox(g, T * 0.9, H, D, mat, -0.28, H / 2, 0, true, true);
    addBox(g, 0.58, 0.19, D, mat, 0.04, H - 0.1, 0);
    addBox(g, 0.58, 0.19, D, mat, 0.04, H * 0.52, 0);
    addBox(g, T * 0.85, H * 0.48, D, mat, 0.28, H * 0.76, 0);
  } else if (ch === 'L') {
    addBox(g, T * 0.9, H, D, mat, -0.24, H / 2, 0, true, true);
    addBox(g, 0.68, 0.2, D, mat, 0.02, 0.1, 0);
  }
  parent.add(g);
}

function buildAuditoriumPorticoAndPosters(
  parent: THREE.Object3D,
  x: number,
  z: number,
  rotY: number,
  title: string,
  subtitle: string,
  m: MaterialsPalette
): void {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rotY;

  const carpetMat = new THREE.MeshStandardMaterial({ color: 0x9b242c, roughness: 0.9 });
  addBox(g, 13.4, 1.25, 5.6, m.whitePlaster, 0, 6.75, 2.3, false, true);
  addBox(g, 14.2, 0.3, 6.4, m.sandstoneDark, 0, 6.08, 2.5);
  for (const px of [-5.6, -2.8, 2.8, 5.6]) {
    addCyl(g, 0.34, 0.42, 5.8, 10, m.whitePlaster, px, 3.05, 4.8, false, true);
    addBox(g, 0.92, 0.36, 0.92, m.sandstoneDark, px, 0.18, 4.8);
  }
  for (let s = 0; s < 4; s++) {
    addBox(g, 10.6 - s * 0.4, 0.16, 4.8 - s * 0.55, m.sandstoneLight, 0, 0.08 + s * 0.16, 3.4 - s * 0.25);
  }
  addBox(g, 4.8, 0.04, 5.2, carpetMat, 0, 0.66, 3.4);

  buildSignBoard(
    g,
    title,
    subtitle,
    0,
    6.82,
    5.28,
    11.4,
    1.15,
    0,
    { bg: '#201014', fg: '#fff1d6', accent: '#f472b6', border: true },
    m,
    0.32
  );

  const posterSpecs = [
    { t: 'ONEIROS', s: 'ANNUAL CULTURAL FEST', bg: '#2b0f2c', ac: '#f472b6', px: -9.8, pz: 1.4, ry: -0.22 },
    { t: 'TECHIDEATE', s: 'INNOVATION & HACKATHON', bg: '#0c1f3a', ac: '#38bdf8', px: 9.8, pz: 1.4, ry: 0.22 },
    { t: 'TEDxMUJ', s: 'IDEAS WORTH SPREADING', bg: '#260808', ac: '#ef4444', px: 13.8, pz: -0.4, ry: 0.42 },
  ];
  for (const ps of posterSpecs) {
    const pg = new THREE.Group();
    pg.position.set(ps.px, 3.0, ps.pz);
    pg.rotation.y = ps.ry;
    addBox(pg, 3.2, 4.2, 0.24, m.darkMetal, 0, 0, -0.05);
    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(2.9, 3.9),
      createEventPosterMaterial(ps.t, ps.s, ps.bg, ps.ac)
    );
    face.position.z = 0.11;
    pg.add(face);
    g.add(pg);
  }
  parent.add(g);
}

export function buildAcademicZone(scene: THREE.Scene): AcademicZoneHandle {
  const m = getMaterials();
  const root = new THREE.Group();
  root.name = 'academic_zone';
  scene.add(root);

  const roofTerracotta = new THREE.MeshStandardMaterial({
    color: 0xb97150,
    roughness: 0.88,
    metalness: 0.03,
    side: THREE.DoubleSide,
  });
  const roofSlate = new THREE.MeshStandardMaterial({
    color: 0x6f7378,
    roughness: 0.86,
    metalness: 0.08,
    side: THREE.DoubleSide,
  });
  const brushedSteel = new THREE.MeshStandardMaterial({
    color: 0xd6dce4,
    roughness: 0.28,
    metalness: 0.86,
  });

  const interactables: InteractableItem[] = [];
  const boomRigs: BoomGateRig[] = [];
  const flags: FlagRig[] = [];

  // =========================================================================
  // 1. HERO SAFFRON-YELLOW RIBBED DOME BUILDING (id === 1158522861)
  //    Raised stone plinth (y = 1.2m), North/South/East exterior granite-edged
  //    entry steps + brushed steel handrails, tall colonnades anchored at y=1.2,
  //    upper boomerang floors (y = 7.4..16.6), saffron dome w/ WHITE ribs,
  //    4 white chhatris, North & South Atrium entrances cleanly OPEN.
  // =========================================================================
  const domeBuilding = REAL_BUILDINGS.find((b) => b.id === 1158522861);
  const domeGroup = new THREE.Group();
  domeGroup.name = 'iconic_dome_building_real';
  root.add(domeGroup);

  const domePlinthY = 1.2;

  if (domeBuilding) {
    // Upper curved boomerang floors (y = 7.4 .. 16.6) in warm cream-beige sandstone
    const upperBoomerang = createExtrudedPolygonMesh(domeBuilding.polygon, 9.2, m.sandstoneLight, roofTerracotta, {
      baseY: 7.4,
      chajjaMat: m.whitePlaster,
      parapetMat: m.whitePlaster,
      floorCount: 2,
      chajjaOverhang: 0.85,
      castShadow: true,
      receiveShadow: true,
      uvScaleU: 16,
      uvScaleV: 6,
    });
    domeGroup.add(upperBoomerang);

    // Subtle classical dark cornice band separating colonnade and upper entablature
    const entablatureBand = createExtrudedPolygonMesh(
      expandPolygon(domeBuilding.polygon, 0.25),
      0.7,
      m.sandstoneDark,
      roofTerracotta,
      { baseY: 7.05, castShadow: false, receiveShadow: false }
    );
    domeGroup.add(entablatureBand);

    // Solid 1.2m raised stone plinth under West Wing (x ∈ [2.2, 74.0], z ∈ [151.0, 181.5])
    addBox(domeGroup, 71.8, domePlinthY - 0.04, 30.5, m.sandstoneDark, 38.1, (domePlinthY - 0.04) * 0.5, 166.25, false, true);
    addBox(domeGroup, 72.1, 0.14, 30.8, m.whitePlaster, 38.1, domePlinthY - 0.09, 166.25, false, true);

    // Solid 1.2m raised stone plinth under Central Dome Atrium (x ∈ [74, 110.5], z ∈ [134, 170])
    addBox(domeGroup, 36.5, domePlinthY - 0.04, 36.0, m.sandstoneDark, 92.25, (domePlinthY - 0.04) * 0.5, 152.0, false, true);
    addBox(domeGroup, 36.5, 0.06, 36.0, m.marble, 92.25, domePlinthY - 0.03, 152.0, false, true);
    // Flanking plinth cheek walls cleanly framing North (x∈[85,99]) & South (x∈[86,98]) stair openings
    addBox(domeGroup, 11.0, domePlinthY, 2.2, m.sandstoneDark, 79.5, domePlinthY * 0.5, 133.1, false, true);
    addBox(domeGroup, 11.2, 0.14, 2.45, m.whitePlaster, 79.5, domePlinthY - 0.07, 133.1, false, true);
    addBox(domeGroup, 11.5, domePlinthY, 2.2, m.sandstoneDark, 104.75, domePlinthY * 0.5, 133.1, false, true);
    addBox(domeGroup, 11.7, 0.14, 2.45, m.whitePlaster, 104.75, domePlinthY - 0.07, 133.1, false, true);
    addBox(domeGroup, 12.0, domePlinthY, 6.2, m.sandstoneDark, 80.0, domePlinthY * 0.5, 173.1, false, true);
    addBox(domeGroup, 12.2, 0.14, 6.45, m.whitePlaster, 80.0, domePlinthY - 0.07, 173.1, false, true);
    addBox(domeGroup, 17.4, domePlinthY, 6.8, m.sandstoneDark, 106.7, domePlinthY * 0.5, 173.4, false, true);
    addBox(domeGroup, 17.6, 0.14, 7.05, m.whitePlaster, 106.7, domePlinthY - 0.07, 173.4, false, true);

    // Circular upper oculus / medallion windows along West Wing & Central facade
    for (let ox = 12; ox <= 62; ox += 10) {
      const zNorth = 152.2 - (ox - 8) * 0.055;
      const zSouth = 181.8 - (ox - 8) * 0.055;
      addOculusWindow(domeGroup, ox, 12.0, zNorth - 0.14, Math.PI, 1.35, m);
      addOculusWindow(domeGroup, ox, 12.0, zSouth + 0.14, 0, 1.35, m);
    }
    for (let i = 0; i < 4; i++) {
      const ex = 118 + i * 11.5;
      const ez = 124 - i * 8.5;
      addOculusWindow(domeGroup, ex - 0.4, 12.0, ez - 0.4, Math.PI + 0.64, 1.35, m);
    }

    // Ground-floor East Admin Wing (shifted west edge to x=117.5 so East stairs & landing stay clear!)
    const eastWingPoly: [number, number][] = [
      [117.5, 125.5],
      [151.8, 99.0],
      [150.6, 97.5],
      [156.7, 93.2],
      [176.2, 117.9],
      [171.4, 121.5],
      [170.0, 120.3],
      [117.5, 159.5],
    ];
    const eastPlinth = createExtrudedPolygonMesh(eastWingPoly, domePlinthY, m.sandstoneDark, roofTerracotta, {
      baseY: 0,
      chajjaMat: m.whitePlaster,
      floorCount: 1,
      chajjaOverhang: 0.24,
      castShadow: false,
      receiveShadow: true,
    });
    domeGroup.add(eastPlinth);
    const eastGround = createExtrudedPolygonMesh(eastWingPoly, 6.2, m.sandstoneLight, roofTerracotta, {
      baseY: domePlinthY,
      chajjaMat: m.whitePlaster,
      floorCount: 1,
      chajjaOverhang: 0.45,
      castShadow: true,
      receiveShadow: true,
      uvScaleU: 14,
      uvScaleV: 6.0,
    });
    domeGroup.add(eastGround);
    addPolygonCollider(eastWingPoly, 0, 16.6, 'dome_east_wing_solid');

    // --- EXTERIOR FRONT (NORTH) ENTRY STEPS: x∈[85,99], z∈[128,134], y=0→1.2m ---
    const northStepCount = 6;
    const northStepH = domePlinthY / northStepCount;
    const northStepD = 6.0 / northStepCount;
    for (let i = 0; i < northStepCount; i++) {
      const sh = (i + 1) * northStepH;
      const sz = 128 + (i + 0.5) * northStepD;
      const frontZ = 128 + i * northStepD;
      addBox(domeGroup, 14.0, sh, northStepD + 0.04, m.sandstoneLight, 92.0, sh * 0.5, sz, false, true);
      addBox(domeGroup, 14.02, 0.045, 0.14, m.graniteDark, 92.0, sh + 0.005, frontZ + 0.05, false, true);
    }
    buildSteelHandrail(domeGroup, 85.1, 0, 128.05, 85.1, domePlinthY, 133.9, brushedSteel, 0.96, 4);
    buildSteelHandrail(domeGroup, 98.9, 0, 128.05, 98.9, domePlinthY, 133.9, brushedSteel, 0.96, 4);
    addWallSegment(85.1, 128.0, 85.1, 134.0, 0.14, 0, 2.2, 'dome_north_rail_w');
    addWallSegment(98.9, 128.0, 98.9, 134.0, 0.14, 0, 2.2, 'dome_north_rail_e');

    // --- EXTERIOR SOUTH (VIP PORTICO) SWEEPING RED-TERRACOTTA STAIR CASCADE: x∈[86,98], z∈[170,176], y=0→1.2m ---
    const southStepCount = 8;
    const southStepH = domePlinthY / southStepCount;
    const southStepD = 6.0 / southStepCount;
    for (let i = 0; i < southStepCount; i++) {
      const sh = (i + 1) * southStepH;
      const sz = 176 - (i + 0.5) * southStepD;
      const frontZ = 176 - i * southStepD;
      const cascadeW = 12.0 + Math.max(0, 2 - i) * 0.45;
      addBox(domeGroup, cascadeW, sh, southStepD + 0.05, m.sandstoneDark, 92.0, sh * 0.5, sz, false, true);
      addBox(domeGroup, cascadeW + 0.04, 0.042, 0.12, m.sandstoneLight, 92.0, sh + 0.004, frontZ - 0.05, false, true);
    }
    buildSteelHandrail(domeGroup, 86.1, 0, 175.95, 86.1, domePlinthY, 170.1, brushedSteel, 0.96, 4);
    buildSteelHandrail(domeGroup, 97.9, 0, 175.95, 97.9, domePlinthY, 170.1, brushedSteel, 0.96, 4);
    addWallSegment(86.1, 170.0, 86.1, 176.0, 0.14, 0, 2.2, 'dome_south_rail_w');
    addWallSegment(97.9, 170.0, 97.9, 176.0, 0.14, 0, 2.2, 'dome_south_rail_e');

    // Two neat diagonal rows of 6 yellow cylindrical flower pots flanking the sweeping South stair cascade
    const yellowPotMat = new THREE.MeshStandardMaterial({ color: 0xf4c430, roughness: 0.42, metalness: 0.05 });
    for (let pi = 0; pi < 6; pi++) {
      const pz = 176.6 + pi * 0.92;
      buildYellowFlowerPot(domeGroup, 85.2 - pi * 0.72, 0, pz, 0.92 + (pi % 2) * 0.08, pi % 2 === 1, yellowPotMat, m);
      buildYellowFlowerPot(domeGroup, 98.8 + pi * 0.72, 0, pz, 0.92 + (pi % 2) * 0.08, pi % 2 === 1, yellowPotMat, m);
    }

    // --- EXTERIOR RIGHT-SIDE (EAST) STAIRS: x∈[110.5,117.5], z∈[126,134], y=0→1.2m ---
    //     + Raised East Colonnade Landing: x∈[110.5,117.5], z∈[134,146], y=1.2m
    const eastStepCount = 6;
    const eastStepH = domePlinthY / eastStepCount;
    const eastStepD = 8.0 / eastStepCount;
    for (let i = 0; i < eastStepCount; i++) {
      const sh = (i + 1) * eastStepH;
      const sz = 126 + (i + 0.5) * eastStepD;
      const frontZ = 126 + i * eastStepD;
      addBox(domeGroup, 7.0, sh, eastStepD + 0.04, m.sandstoneLight, 114.0, sh * 0.5, sz, false, true);
      addBox(domeGroup, 7.02, 0.045, 0.14, m.graniteDark, 114.0, sh + 0.005, frontZ + 0.05, false, true);
    }
    addBox(domeGroup, 7.0, domePlinthY - 0.04, 12.0, m.sandstoneDark, 114.0, (domePlinthY - 0.04) * 0.5, 140.0, false, true);
    addBox(domeGroup, 7.04, 0.06, 12.04, m.sandstoneLight, 114.0, domePlinthY - 0.03, 140.0, false, true);
    addBox(domeGroup, 0.24, 0.09, 12.0, m.graniteDark, 117.4, domePlinthY - 0.015, 140.0, false, true);
    buildSteelHandrail(domeGroup, 110.65, 0, 126.1, 110.65, domePlinthY, 133.9, brushedSteel, 0.96, 4);
    buildSteelHandrail(domeGroup, 117.35, 0, 126.1, 117.35, domePlinthY, 133.9, brushedSteel, 0.96, 4);
    buildSteelHandrail(domeGroup, 117.35, domePlinthY, 133.95, 117.35, domePlinthY, 145.9, brushedSteel, 0.96, 5);
    addWallSegment(110.65, 126.0, 110.65, 134.0, 0.14, 0, 2.2, 'dome_east_rail_w');
    addWallSegment(117.35, 126.0, 117.35, 146.0, 0.14, 0, 2.2, 'dome_east_rail_e');
    buildTerracottaPottedPlant(domeGroup, 116.35, domePlinthY, 136.0, 1.05, m);
    buildTerracottaPottedPlant(domeGroup, 116.35, domePlinthY, 140.2, 1.12, m);
    buildTerracottaPottedPlant(domeGroup, 116.35, domePlinthY, 144.4, 1.05, m);

    // Ground-floor tall smooth cylindrical colonnade columns + semicircular arches along West Wing
    // Anchored cleanly from raised plinth y=1.2 up to entablature y=7.1
    const colXs = [6, 15, 24, 33, 42, 51, 60, 68];
    const colH = 5.9;
    for (let i = 0; i < colXs.length; i++) {
      const cx = colXs[i];
      const zN = 152.0 - (cx - 6) * 0.048;
      const zS = 180.5 - (cx - 6) * 0.048;

      // North colonnade column
      addCyl(domeGroup, 0.44, 0.5, colH, 12, m.sandstoneLight, cx, domePlinthY + colH * 0.5, zN, true, true);
      addBox(domeGroup, 1.16, 0.42, 1.16, m.whitePlaster, cx, domePlinthY + 0.21, zN);
      addBox(domeGroup, 1.12, 0.34, 1.12, m.whitePlaster, cx, domePlinthY + colH - 0.08, zN);

      // South colonnade column (backed by solid back wall collider)
      addCyl(domeGroup, 0.44, 0.5, colH, 12, m.sandstoneLight, cx, domePlinthY + colH * 0.5, zS, false, true);
      addBox(domeGroup, 1.16, 0.42, 1.16, m.whitePlaster, cx, domePlinthY + 0.21, zS);
      addBox(domeGroup, 1.12, 0.34, 1.12, m.whitePlaster, cx, domePlinthY + colH - 0.08, zS);

      // Semicircular colonnade arches spanning between adjacent columns
      if (i < colXs.length - 1) {
        const nx = colXs[i + 1];
        const span = nx - cx;
        const archGeo = createArchSpandrelGeometry(span, 2.75, span - 1.15, 0.15, 2.2, 0.65);
        const nzN = 152.0 - (nx - 6) * 0.048;
        const archN = new THREE.Mesh(archGeo, m.sandstoneLight);
        archN.position.set((cx + nx) * 0.5, 4.45, (zN + nzN) * 0.5);
        archN.rotation.y = Math.atan2(nzN - zN, nx - cx);
        domeGroup.add(archN);

        const nzS = 180.5 - (nx - 6) * 0.048;
        const archS = new THREE.Mesh(archGeo, m.sandstoneLight);
        archS.position.set((cx + nx) * 0.5, 4.45, (zS + nzS) * 0.5);
        archS.rotation.y = Math.atan2(nzS - zS, nx - cx);
        domeGroup.add(archS);
      }
    }

    // Impenetrable South back wall collider (leaves x∈[86,98] South VIP entrance completely OPEN!)
    addWallSegment(2.5, 182.8, 86.0, 180.6, 1.0, 0, 7.4, 'dome_south_back_wall_w');
    addWallSegment(98.0, 180.7, 114.5, 180.8, 1.0, 0, 7.4, 'dome_south_back_wall_hub_e');
    addWallSegment(2.2, 152.5, 2.2, 182.8, 1.1, 0, 7.4, 'dome_west_end_pier');

    // Clean marble floor base matching terrain.ts (y = 1.2) — NO interior furniture (interiors.ts handles it!)
    addBox(domeGroup, 62, 0.06, 28, m.marble, 35, domePlinthY - 0.03, 164, false, true);

    // 4 Crisp WHITE-DOMED Rajasthani Corner Chhatris (y = 16.6, matching raised upperBoomerang!)
    buildWhiteChhatri(domeGroup, 16.0, 16.6, 166.0, 1.05, m, true);
    buildWhiteChhatri(domeGroup, 62.0, 16.6, 157.0, 1.0, m, true);
    buildWhiteChhatri(domeGroup, 122.0, 16.6, 134.0, 1.0, m, true);
    buildWhiteChhatri(domeGroup, 158.0, 16.6, 112.0, 1.05, m, true);

    // Prominent classical facade signage (North-West Grand Stairs side; South signage mounts on colossal portico fascia)
    buildSignBoard(
      domeGroup,
      'MANIPAL UNIVERSITY JAIPUR',
      'ADMINISTRATIVE BLOCK  •  CENTRAL LIBRARY',
      78.0,
      11.4,
      131.2,
      18.6,
      2.2,
      Math.PI + 0.36,
      { bg: '#201512', fg: '#fff3d6', accent: '#f0b14d', border: true },
      m,
      0.26
    );

    // Crisp architectural wall lettering "Administrative Block" on West wing gable facing I ♥ MANIPAL (-27, 137)
    // Edge [2.8, 183.8] -> [0.3, 152.7], midpoint (1.55, 168.25), outward West normal (-0.9968, +0.0801)
    buildSignBoard(
      domeGroup,
      'Administrative Block',
      '',
      1.39,
      14.2,
      168.26,
      18.0,
      2.0,
      Math.atan2(-0.9968, 0.0801),
      { bg: '#e9d8be', fg: '#241812', accent: '#241812', border: false },
      m,
      0.04
    );
    // Matching clean upper fascia lettering on North wing edge [8.2, 153.8] -> [61.9, 149.1] (above oculus row)
    buildSignBoard(
      domeGroup,
      'Administrative Block',
      '',
      34.98,
      14.6,
      151.27,
      16.0,
      1.65,
      Math.atan2(-0.0872, -0.9962),
      { bg: '#e9d8be', fg: '#241812', accent: '#241812', border: false },
      m,
      0.04
    );
  }

  // --- Central Saffron-Yellow Ribbed Dome & Two-Tier Classical Drum at (92, 1.2, 152) ---
  const rotX = 92;
  const rotZ = 152;
  const rotunda = new THREE.Group();
  rotunda.name = 'hero_saffron_dome';
  rotunda.position.set(rotX, domePlinthY, rotZ);
  domeGroup.add(rotunda);

  // Polished marble rotunda base floor (y = 1.2m) & circular plinth skirt cylinder (y = 0..1.2m)
  addCyl(rotunda, 18.6, 18.8, 0.06, 40, m.marble, 0, -0.02, 0, false, true);
  addCyl(rotunda, 18.35, 18.45, domePlinthY - 0.04, 40, m.sandstoneDark, 0, -(domePlinthY * 0.5 + 0.02), 0, false, true);

  // Open Ring of 8 Classical Columns supporting the drum (leaving North & South entrances wide open!)
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const cx = Math.cos(a) * 14.2;
    const cz = Math.sin(a) * 14.2;
    addCyl(rotunda, 0.52, 0.64, 15.4, 12, m.sandstoneLight, cx, 7.7, cz, true, true);
    addBox(rotunda, 1.5, 0.55, 1.5, m.whitePlaster, cx, 0.275, cz);
    addBox(rotunda, 1.44, 0.42, 1.44, m.whitePlaster, cx, 15.15, cz);
    addBoxCollider(rotX + cx, domePlinthY + 2.5, rotZ + cz, 1.35, 5.0, 1.35, `dome_rot_col_${i}`);
  }

  // Two-tier cream-beige classical drum (local y = 15.45..21.85 -> world y = 16.65..23.05)
  addCyl(rotunda, 19.0, 19.5, 3.4, 24, m.sandstoneLight, 0, 17.15, 0, true, true);
  addCyl(rotunda, 20.1, 20.4, 0.42, 24, m.whitePlaster, 0, 15.52, 0, true, true);
  addCyl(rotunda, 19.6, 20.1, 0.42, 24, m.whitePlaster, 0, 18.9, 0, false, true);
  addCyl(rotunda, 17.8, 18.2, 2.8, 24, m.sandstoneLight, 0, 20.4, 0, true, true);
  addCyl(rotunda, 18.6, 18.9, 0.38, 24, m.whitePlaster, 0, 21.85, 0, false, true);

  // Classical pilasters & arched clerestory windows on drum
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const wx = Math.cos(a) * 19.15;
    const wz = Math.sin(a) * 19.15;
    const win = addBox(rotunda, 2.6, 2.0, 0.24, m.glassFacade, wx, 17.2, wz);
    win.rotation.y = -a + Math.PI / 2;

    const pAngle = a + Math.PI / 16;
    const pil = addBox(rotunda, 0.55, 2.6, 0.36, m.whitePlaster, Math.cos(pAngle) * 18.0, 20.4, Math.sin(pAngle) * 18.0);
    pil.rotation.y = -pAngle + Math.PI / 2;
  }

  // BRIGHT SAFFRON-YELLOW DOME (m.dome) with CRISP WHITE vertical ribs!
  const domeR = 17.5;
  const domeH = 13.4;
  const mainDome = new THREE.Mesh(createLotusDomeGeometry(domeR, domeH, 48), m.dome);
  mainDome.position.y = 21.9;
  mainDome.castShadow = true;
  mainDome.receiveShadow = true;
  rotunda.add(mainDome);

  // 16 Crisp raised WHITE vertical ribs hugging the saffron dome contour
  const ribCurvePts: THREE.Vector3[] = [];
  for (let s = 0; s <= 14; s++) {
    const t = s / 14;
    const ang = t * (Math.PI * 0.49);
    const flare = Math.sin(t * Math.PI) * 0.05;
    const r = (domeR + 0.16) * (Math.cos(ang) * 0.97 + flare);
    const y = 21.9 + Math.pow(Math.sin(ang), 0.93) * domeH;
    ribCurvePts.push(new THREE.Vector3(r, y, 0));
  }
  const ribGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ribCurvePts), 16, 0.17, 6, false);
  for (let i = 0; i < 16; i++) {
    const rib = new THREE.Mesh(ribGeo, m.whitePlaster);
    rib.rotation.y = (i / 16) * Math.PI * 2;
    rotunda.add(rib);
  }

  // White-and-yellow cupola lantern & gleaming gold finial (apex ~40.3m world!)
  const lanternBaseY = 34.95;
  addCyl(rotunda, 2.75, 3.25, 0.52, 16, m.whitePlaster, 0, lanternBaseY, 0);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    addCyl(rotunda, 0.18, 0.22, 1.95, 8, m.whitePlaster, Math.cos(a) * 2.1, lanternBaseY + 1.2, Math.sin(a) * 2.1);
  }
  const lanternCap = new THREE.Mesh(createLotusDomeGeometry(2.35, 1.55, 20), m.dome);
  lanternCap.position.y = lanternBaseY + 2.15;
  rotunda.add(lanternCap);
  createKalashFinial(rotunda, 0, lanternBaseY + 3.62, 0, 0.95, m);

  // Hollow BackSide inner dome ceiling with sunlit golden oculus skylight for interiors.ts!
  const innerPts: THREE.Vector2[] = [];
  for (let i = 0; i <= 14; i++) {
    const t = i / 14;
    const ang = t * (Math.PI * 0.45);
    innerPts.push(new THREE.Vector2(16.8 * Math.cos(ang), Math.sin(ang) * 14.2));
  }
  const innerDome = new THREE.Mesh(
    new THREE.LatheGeometry(innerPts, 28),
    new THREE.MeshStandardMaterial({
      color: 0xf6ebd2,
      roughness: 0.72,
      side: THREE.BackSide,
      emissive: new THREE.Color(0x523914),
      emissiveIntensity: 0.22,
    })
  );
  innerDome.position.y = 15.4;
  rotunda.add(innerDome);
  const oculus = new THREE.Mesh(
    new THREE.CircleGeometry(2.9, 24),
    new THREE.MeshStandardMaterial({
      color: 0xfff8df,
      emissive: new THREE.Color(0xffe4a8),
      emissiveIntensity: 1.4,
      roughness: 0.1,
    })
  );
  oculus.rotation.x = Math.PI / 2;
  oculus.position.y = 29.5;
  rotunda.add(oculus);

  interactables.push({
    id: 'dome_fun_facts',
    label: '[E] View MUJ Fun Facts',
    position: { x: 82, y: domePlinthY, z: 140 },
    radius: 4.5,
    onInteract: (ctx) => {
      ctx.playChime(true);
      ctx.showToast(
        'ARCHITECTURE & HERITAGE',
        'Manipal University Jaipur — The Saffron Dome',
        'Designed by Hafeez Contractor across 150 acres in Dahmi Kalan (Est. 2011). The iconic white-ribbed saffron Dome rises nearly 40m above the curved boomerang campus core!'
      );
    },
  });

  // =========================================================================
  // 2. ALL REAL ACADEMIC BUILDINGS FROM OPENSTREETMAP POLYGONS
  //    (addPolygonCollider now delegates to addSolidPolygon — 100% solid walls!)
  // =========================================================================
  const academicCats = new Set<OsmBuilding['category']>([
    'ab1',
    'ab2',
    'ab3',
    'lhc',
    'nbc',
    'knowledge',
    'workshop',
    'auditorium',
  ]);

  let shardaBuilt = false;
  let tmaBuilt = false;

  for (const b of REAL_BUILDINGS) {
    if (!academicCats.has(b.category)) continue;

    if (b.category === 'ab1') {
      // Mustard-ochre walls + white parapet/chajjas (castShadow=false on secondary wing modules for FPS!)
      const mesh = createExtrudedPolygonMesh(b.polygon, b.height, m.sandstone, roofTerracotta, {
        baseY: 0,
        plinthMat: m.sandstoneDark,
        chajjaMat: m.whitePlaster,
        parapetMat: m.whitePlaster,
        floorCount: b.levels,
        chajjaOverhang: 0.65,
        castShadow: false,
        receiveShadow: true,
        uvScaleU: 13,
        uvScaleV: 6.5,
      });
      root.add(mesh);
      addPolygonCollider(b.polygon, 0, b.height, `ab1_${b.id}`);
    } else if (b.category === 'ab2') {
      const mesh = createExtrudedPolygonMesh(b.polygon, b.height, m.sandstone, roofTerracotta, {
        baseY: 0,
        plinthMat: m.sandstoneDark,
        chajjaMat: m.whitePlaster,
        parapetMat: m.whitePlaster,
        floorCount: b.levels,
        chajjaOverhang: 0.68,
        castShadow: false,
        receiveShadow: true,
        uvScaleU: 13,
        uvScaleV: 6.5,
      });
      root.add(mesh);
      // Prominent bright WHITE geometric jaali lattice screens on AB2 (step_733_shot_1.png!)
      addAb2WhiteJaaliScreens(root, b.polygon, b.height, m);
      addPolygonCollider(b.polygon, 0, b.height, `ab2_${b.id}`);
    } else if (b.category === 'ab3') {
      const mesh = createExtrudedPolygonMesh(b.polygon, b.height, m.sandstone, roofSlate, {
        baseY: 0,
        plinthMat: m.sandstoneDark,
        chajjaMat: m.whitePlaster,
        parapetMat: m.whitePlaster,
        floorCount: 4,
        chajjaOverhang: 0.85,
        castShadow: true,
        receiveShadow: true,
        uvScaleU: 15,
        uvScaleV: 7,
      });
      root.add(mesh);
      createPerimeterVerticalFins(root, b.polygon, 1.2, b.height - 2.0, 9.5, 0.95, 0.55, m.whitePlaster);
      const ab3Glass = createExtrudedPolygonMesh(expandPolygon(b.polygon, 0.08), 3.0, m.glassFacade, roofSlate, {
        baseY: b.height * 0.48,
        castShadow: false,
        receiveShadow: false,
      });
      root.add(ab3Glass);
      createSolarArrayOnPolygon(root, b.polygon, b.height, m, 11.5, 13.5);
      addPolygonCollider(b.polygon, 0, b.height, `ab3_${b.id}`);

      buildBlockFasciaText(root, 'ACADEMIC BLOCK 3', -75.0, b.height + 1.35, -56.0, 15.0, 1.85, 0.38, '#1e1614');
    } else if (b.category === 'lhc') {
      const mesh = createExtrudedPolygonMesh(b.polygon, b.height, m.sandstone, roofSlate, {
        baseY: 0,
        plinthMat: m.sandstoneDark,
        chajjaMat: m.whitePlaster,
        parapetMat: m.whitePlaster,
        floorCount: 3,
        chajjaOverhang: 0.82,
        castShadow: true,
        receiveShadow: true,
        uvScaleU: 14,
        uvScaleV: 6.5,
      });
      root.add(mesh);
      const lhcGlass = createExtrudedPolygonMesh(expandPolygon(b.polygon, 0.08), 2.8, m.glassFacade, roofSlate, {
        baseY: 5.5,
        castShadow: false,
        receiveShadow: false,
      });
      root.add(lhcGlass);
      createSolarArrayOnPolygon(root, b.polygon, b.height, m, 12.0, 14.0);
      addPolygonCollider(b.polygon, 0, b.height, `lhc_${b.id}`);

      buildBlockFasciaText(root, 'LECTURE HALL COMPLEX', -2.0, b.height + 1.25, -72.0, 15.5, 1.75, 0.35, '#1e1614');
    } else if (b.category === 'nbc') {
      const mesh = createExtrudedPolygonMesh(b.polygon, b.height, m.sandstone, roofSlate, {
        baseY: 0,
        plinthMat: m.darkMetal,
        chajjaMat: m.whitePlaster,
        parapetMat: m.whitePlaster,
        floorCount: b.levels,
        chajjaOverhang: 0.68,
        castShadow: true,
        receiveShadow: true,
        uvScaleU: 16,
        uvScaleV: 7,
      });
      root.add(mesh);
      createPerimeterVerticalFins(root, b.polygon, 1.0, b.height - 1.6, 12.0, 0.9, 0.5, m.darkMetal);
      addPolygonCollider(b.polygon, 0, b.height, `nbc_${b.id}`);

      buildBlockFasciaText(root, 'NBC COMPLEX', -152.0, b.height + 1.3, -52.0, 13.0, 1.7, 1.32, '#1e1614');
    } else if (b.category === 'knowledge') {
      // ENTERABLE New Knowledge Centre (id = 1581553392) — NO solid polygon collider!
      // Contemporary Jaipur sandstone + warm teak wood-slat + sunlit sky-glass library
      const kcPoly = ensureWindingXZ(b.polygon);
      const kcSkyGlass = new THREE.MeshStandardMaterial({
        color: 0x73b0d4,
        emissive: new THREE.Color(0x3a6a8c),
        emissiveIntensity: 0.16,
        roughness: 0.14,
        metalness: 0.55,
        transparent: true,
        opacity: 0.64,
        side: THREE.DoubleSide,
      });
      const kcWoodSlatMat = new THREE.MeshStandardMaterial({
        map: createWoodSlatCladdingTexture(6, 1),
        roughness: 0.58,
        metalness: 0.05,
        side: THREE.DoubleSide,
      });

      // Ground tier glazing (y = 0 .. 4.6), open along edge 13 ([166.5,85.2] -> [153.7,46.7])
      const kcGround = createExtrudedPolygonMesh(kcPoly, 4.6, kcSkyGlass, roofSlate, {
        baseY: 0,
        skipWallIndices: new Set([13]),
        skipRoof: true,
        plinthMat: m.sandstoneDark,
        plinthHeight: 0.25,
        floorCount: 1,
        castShadow: false,
        receiveShadow: true,
        uvScaleU: 10,
        uvScaleV: 4.6,
      });
      root.add(kcGround);

      // Upper glazing wall behind sculpted sandstone spandrels (y = 4.6 .. 11.2)
      const kcUpper = createExtrudedPolygonMesh(kcPoly, 6.6, kcSkyGlass, roofSlate, {
        baseY: 4.6,
        skipRoof: true,
        chajjaMat: m.sandstoneLight,
        floorCount: 2,
        chajjaOverhang: 0.45,
        castShadow: true,
        receiveShadow: true,
        uvScaleU: 10,
        uvScaleV: 3.8,
      });
      root.add(kcUpper);

      // Sculpted Jaipur sandstone horizontal spandrel bands wrapping the glass
      const kcSpandrelPoly = expandPolygon(kcPoly, 0.18);
      const spandrelBands: ReadonlyArray<readonly [number, number]> = [
        [4.6, 0.85], // 1st floor slab fascia
        [8.45, 0.72], // 2nd floor slab fascia
        [10.75, 0.62], // lower cornice below clerestory crown
      ];
      for (const [bandY, bandH] of spandrelBands) {
        const band = createExtrudedPolygonMesh(kcSpandrelPoly, bandH, m.sandstoneLight, roofSlate, {
          baseY: bandY,
          skipRoof: true,
          castShadow: false,
          receiveShadow: true,
        });
        root.add(band);
      }

      // Warm cedar-terracotta horizontal louver accent slats across mid-facade window bays (y = 6.2..7.8, skip edge 13)
      const kcCedarSlatMat = new THREE.MeshStandardMaterial({
        color: 0xa45032,
        roughness: 0.62,
        metalness: 0.08,
        side: THREE.DoubleSide,
      });
      const kcLouverPoly = expandPolygon(kcPoly, 0.24);
      for (const slatY of [6.24, 6.6, 6.96, 7.32, 7.68]) {
        const louverBand = createExtrudedPolygonMesh(kcLouverPoly, 0.14, kcCedarSlatMat, roofSlate, {
          baseY: slatY,
          skipWallIndices: new Set([13]),
          skipRoof: true,
          castShadow: false,
          receiveShadow: true,
        });
        root.add(louverBand);
      }

      // Sculpted warm terracotta-red curved corner core tower wrapping vertices 9..12 (y = 0..13.95)
      const kcTerracottaMat = new THREE.MeshStandardMaterial({
        color: 0xb9472e,
        roughness: 0.72,
        metalness: 0.04,
        side: THREE.DoubleSide,
      });
      const kcTowerOuterPoly = expandPolygon(kcPoly, 0.68);
      const kcTowerInnerPoly = expandPolygon(kcPoly, 0.08);
      const cornerCtrlOuter = [9, 10, 11, 12].map(
        (idx) => new THREE.Vector3(kcTowerOuterPoly[idx][0], 0, kcTowerOuterPoly[idx][1])
      );
      const cornerCtrlInner = [9, 10, 11, 12].map(
        (idx) => new THREE.Vector3(kcTowerInnerPoly[idx][0], 0, kcTowerInnerPoly[idx][1])
      );
      const outerCurve = new THREE.CatmullRomCurve3(cornerCtrlOuter);
      const innerCurve = new THREE.CatmullRomCurve3(cornerCtrlInner);
      const curveSegs = 24;
      const towerH = 13.95;
      const towerPos: number[] = [];
      for (let ci = 0; ci < curveSegs; ci++) {
        const t0 = ci / curveSegs;
        const t1 = (ci + 1) / curveSegs;
        const o0 = outerCurve.getPoint(t0);
        const o1 = outerCurve.getPoint(t1);
        const n0 = innerCurve.getPoint(t0);
        const n1 = innerCurve.getPoint(t1);
        // Outer curved terracotta shell
        towerPos.push(o0.x, 0, o0.z, o1.x, 0, o1.z, o1.x, towerH, o1.z);
        towerPos.push(o0.x, 0, o0.z, o1.x, towerH, o1.z, o0.x, towerH, o0.z);
        // Top cap closing thickness
        towerPos.push(n0.x, towerH, n0.z, o0.x, towerH, o0.z, o1.x, towerH, o1.z);
        towerPos.push(n0.x, towerH, n0.z, o1.x, towerH, o1.z, n1.x, towerH, n1.z);
      }
      // End caps at vertices 9 and 12
      const oStart = outerCurve.getPoint(0);
      const nStart = innerCurve.getPoint(0);
      towerPos.push(nStart.x, 0, nStart.z, oStart.x, 0, oStart.z, oStart.x, towerH, oStart.z);
      towerPos.push(nStart.x, 0, nStart.z, oStart.x, towerH, oStart.z, nStart.x, towerH, nStart.z);
      const oEnd = outerCurve.getPoint(1);
      const nEnd = innerCurve.getPoint(1);
      towerPos.push(oEnd.x, 0, oEnd.z, nEnd.x, 0, nEnd.z, nEnd.x, towerH, nEnd.z);
      towerPos.push(oEnd.x, 0, oEnd.z, nEnd.x, towerH, nEnd.z, oEnd.x, towerH, oEnd.z);
      const towerGeo = new THREE.BufferGeometry();
      towerGeo.setAttribute('position', new THREE.Float32BufferAttribute(towerPos, 3));
      towerGeo.computeVertexNormals();
      const kcCornerTower = new THREE.Mesh(towerGeo, kcTerracottaMat);
      kcCornerTower.castShadow = true;
      kcCornerTower.receiveShadow = true;
      root.add(kcCornerTower);
      // Smooth rounded vertical pilasters capping ends & subtle white parapet coping ring on corner core tower
      addCyl(root, 0.36, 0.36, towerH, 12, kcTerracottaMat, oStart.x, towerH * 0.5, oStart.z);
      addCyl(root, 0.36, 0.36, towerH, 12, kcTerracottaMat, oEnd.x, towerH * 0.5, oEnd.z);
      for (const bandY of [4.6, 8.45, 13.95]) {
        const trimPts = outerCurve.getPoints(18).map((p) => new THREE.Vector3(p.x, bandY + 0.08, p.z));
        const trimGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(trimPts), 22, bandY > 13 ? 0.14 : 0.09, 6, false);
        root.add(new THREE.Mesh(trimGeo, m.sandstoneLight));
      }

      // Sculpted protruding Jaipur sandstone vertical architectural fins (spacing = 3.2m)
      // Edges 0..12 run y = 0.25..11.35; edge 13 starts at y = 4.6 so fins never block the entrance!
      const kcFinPoly = expandPolygon(kcPoly, 0.34);
      createPerimeterVerticalFins(root, kcFinPoly, 0.25, 11.1, 3.2, 0.68, 0.28, m.sandstoneLight, new Set([13]));
      const e13a = kcFinPoly[13];
      const e13b = kcFinPoly[0];
      const e13dx = e13b[0] - e13a[0];
      const e13dz = e13b[1] - e13a[1];
      const e13len = Math.hypot(e13dx, e13dz);
      const e13count = Math.floor(e13len / 3.2);
      const e13angle = Math.atan2(e13dx, e13dz);
      if (e13count > 1) {
        const fin13Inst = new THREE.InstancedMesh(
          new THREE.BoxGeometry(0.68, 6.75, 0.28),
          m.sandstoneLight,
          e13count - 1
        );
        const finDummy = new THREE.Object3D();
        for (let fi = 1; fi < e13count; fi++) {
          const ft = fi / e13count;
          finDummy.position.set(e13a[0] + e13dx * ft, 4.6 + 6.75 * 0.5, e13a[1] + e13dz * ft);
          finDummy.rotation.set(0, e13angle, 0);
          finDummy.scale.set(1, 1, 1);
          finDummy.updateMatrix();
          fin13Inst.setMatrixAt(fi - 1, finDummy.matrix);
        }
        fin13Inst.instanceMatrix.needsUpdate = true;
        root.add(fin13Inst);
      }

      // Clerestory glass lantern crown (y = 11.2 .. 13.45) + dark-bronze vertical mullions
      const kcClerestory = createExtrudedPolygonMesh(kcPoly, 2.25, kcSkyGlass, roofSlate, {
        baseY: 11.2,
        skipRoof: true,
        castShadow: false,
        receiveShadow: true,
        uvScaleU: 8,
        uvScaleV: 2.25,
      });
      root.add(kcClerestory);
      createPerimeterVerticalFins(root, kcPoly, 11.2, 2.25, 2.8, 0.22, 0.14, m.darkMetal);

      // Sculptural overhanging Jaipur sandstone & white roof slab capping cleanly at y = 13.45 .. 13.95
      // (strictly above interior ceiling mural at y = 12.75 so zero Z-fighting!)
      const kcRoofPoly = expandPolygon(kcPoly, 1.5);
      const kcRoofSlab = createExtrudedPolygonMesh(kcRoofPoly, 0.5, m.sandstoneLight, m.whitePlaster, {
        baseY: 13.45,
        parapetMat: m.whitePlaster,
        castShadow: false,
        receiveShadow: true,
      });
      root.add(kcRoofSlab);
      const soffitShape = new THREE.Shape();
      soffitShape.moveTo(kcRoofPoly[0][0], kcRoofPoly[0][1]);
      for (let si = 1; si < kcRoofPoly.length; si++) {
        soffitShape.lineTo(kcRoofPoly[si][0], kcRoofPoly[si][1]);
      }
      soffitShape.closePath();
      const soffitGeo = new THREE.ShapeGeometry(soffitShape);
      soffitGeo.rotateX(Math.PI / 2);
      const kcRoofSoffit = new THREE.Mesh(soffitGeo, m.sandstoneLight);
      kcRoofSoffit.position.y = 13.45;
      kcRoofSoffit.receiveShadow = true;
      root.add(kcRoofSoffit);

      // Register solid wall colliders on edges 0..12 (full height 0..13.5)
      for (let ei = 0; ei < 13; ei++) {
        const pA = kcPoly[ei];
        const pB = kcPoly[ei + 1];
        addWallSegment(pA[0], pA[1], pB[0], pB[1], 0.35, 0, 13.5, `knowledge_edge_${ei}`);
      }

      // Edge 13: [166.5, 85.2] -> [153.7, 46.7] (len 40.57m, midpoint 160.1, 65.95)
      // Two solid sandstone-dado & sky-glass wing walls leaving a 6.8m clear open entrance!
      const k13a = kcPoly[13];
      const k13b = kcPoly[0];
      const kdx = k13b[0] - k13a[0];
      const kdz = k13b[1] - k13a[1];
      const kLen = Math.hypot(kdx, kdz);
      const kux = kdx / kLen;
      const kuz = kdz / kLen;
      const knx = kdz / kLen; // outward WSW normal toward I ♥ MANIPAL promenade
      const knz = -kdx / kLen;
      const kMidX = (k13a[0] + k13b[0]) * 0.5;
      const kMidZ = (k13a[1] + k13b[1]) * 0.5;
      const doorHalf = 3.4; // 6.8m clear doorway width
      const p1x = kMidX - kux * doorHalf;
      const p1z = kMidZ - kuz * doorHalf;
      const p2x = kMidX + kux * doorHalf;
      const p2z = kMidZ + kuz * doorHalf;
      const kFaceYaw = Math.atan2(knx, knz); // local +Z faces outward along (knx, knz)

      // South & North flanking wing walls: sandstone dado (y = 0..0.95) + sky-glass (y = 0.95..4.6) + sandstone pilasters
      const wingSpecs: Array<[number, number, number, number, string]> = [
        [k13a[0], k13a[1], p1x, p1z, 'knowledge_edge_13_s'],
        [p2x, p2z, k13b[0], k13b[1], 'knowledge_edge_13_n'],
      ];
      for (const [ax, az, bx, bz, lbl] of wingSpecs) {
        const wLen = Math.hypot(bx - ax, bz - az);
        const wMidX = (ax + bx) * 0.5;
        const wMidZ = (az + bz) * 0.5;
        const wRotY = -Math.atan2(bz - az, bx - ax);

        const basePlinth = new THREE.Mesh(new THREE.BoxGeometry(wLen + 0.1, 0.24, 0.42), m.sandstoneDark);
        basePlinth.position.set(wMidX, 0.12, wMidZ);
        basePlinth.rotation.y = wRotY;
        basePlinth.receiveShadow = true;
        root.add(basePlinth);

        const dadoWall = new THREE.Mesh(new THREE.BoxGeometry(wLen, 0.95, 0.34), m.sandstone);
        dadoWall.position.set(wMidX, 0.475, wMidZ);
        dadoWall.rotation.y = wRotY;
        dadoWall.receiveShadow = true;
        root.add(dadoWall);

        const dadoSill = new THREE.Mesh(new THREE.BoxGeometry(wLen + 0.12, 0.1, 0.46), m.sandstoneLight);
        dadoSill.position.set(wMidX, 0.95, wMidZ);
        dadoSill.rotation.y = wRotY;
        dadoSill.receiveShadow = true;
        root.add(dadoSill);

        const wMesh = new THREE.Mesh(new THREE.BoxGeometry(wLen, 3.65, 0.26), kcSkyGlass);
        wMesh.position.set(wMidX, 0.95 + 3.65 * 0.5, wMidZ);
        wMesh.rotation.y = wRotY;
        wMesh.receiveShadow = true;
        root.add(wMesh);

        const pilasterCount = Math.max(2, Math.floor(wLen / 3.0));
        for (let mi = 0; mi <= pilasterCount; mi++) {
          const mf = mi / pilasterCount;
          const pCol = addBox(
            root,
            0.34,
            4.6,
            0.52,
            m.sandstoneLight,
            ax + (bx - ax) * mf,
            2.3,
            az + (bz - az) * mf,
            false,
            true
          );
          pCol.rotation.y = kFaceYaw;
        }
        addWallSegment(ax, az, bx, bz, 0.35, 0, 4.6, lbl);
      }

      // Grand sunlit cantilevered portico, wood-slat soffit, planters, benches & architectural signage
      const kcEntry = new THREE.Group();
      kcEntry.position.set(kMidX, 0, kMidZ);
      kcEntry.rotation.y = kFaceYaw;
      root.add(kcEntry);

      // Wide 2-step welcoming granite & Jaipur sandstone entry plaza (width = 12.6m, y = 0 -> 0.25m, z = 0..2.8m)
      addBox(kcEntry, 12.6, 0.125, 2.8, m.graniteDark, 0, 0.0625, 1.4, false, true);
      addBox(kcEntry, 9.4, 0.125, 1.8, m.sandstoneLight, 0, 0.1875, 0.9, false, true);

      // Sandstone portal jambs flanking the 6.8m clear opening & warm teak wood-slat lintel header (y = 3.95..4.6)
      addBox(kcEntry, 0.28, 4.6, 0.52, m.sandstoneLight, -3.54, 2.3, 0, false, true);
      addBox(kcEntry, 0.28, 4.6, 0.52, m.sandstoneLight, 3.54, 2.3, 0, false, true);
      addBox(kcEntry, 7.16, 0.14, 0.48, m.darkMetal, 0, 3.92, 0);
      addBox(kcEntry, 7.08, 0.65, 0.42, kcWoodSlatMat, 0, 4.275, 0.04, false, true);

      // Wide open glass sliding door panels pulled cleanly aside (±3.1m -> full open center!)
      for (const side of [-1, 1] as const) {
        addBox(kcEntry, 0.1, 3.65, 1.05, kcSkyGlass, side * 3.1, 2.08, 0.58);
        addBox(kcEntry, 0.12, 0.12, 1.1, m.darkMetal, side * 3.1, 3.88, 0.58);
        addBox(kcEntry, 0.12, 0.12, 1.1, m.darkMetal, side * 3.1, 0.3, 0.58);
        addBox(kcEntry, 0.12, 3.65, 0.08, m.darkMetal, side * 3.1, 2.08, 1.08);
      }

      // Dramatic cantilevered Jaipur sandstone fascia + warm teak wood-slat underside canopy
      addBox(kcEntry, 13.4, 0.36, 5.0, m.sandstoneLight, 0, 4.65, 2.5, true, true);
      addBox(kcEntry, 13.56, 0.08, 5.12, m.darkMetal, 0, 4.86, 2.52);
      addBox(kcEntry, 13.52, 0.07, 0.1, m.darkMetal, 0, 4.49, 5.01);
      addBox(kcEntry, 12.8, 0.06, 4.6, kcWoodSlatMat, 0, 4.46, 2.38, false, true);
      addBox(kcEntry, 9.8, 0.04, 0.16, m.fluorescent, 0, 4.425, 3.3);
      addBox(kcEntry, 9.8, 0.04, 0.16, m.fluorescent, 0, 4.425, 2.2);
      addBox(kcEntry, 9.8, 0.04, 0.16, m.fluorescent, 0, 4.425, 1.1);

      // Two sleek bronze/sandstone portico columns wide clear of the doorway (x = ±5.6m, z = 4.2m)
      for (const side of [-1, 1] as const) {
        addBox(kcEntry, 0.56, 0.85, 0.56, m.sandstoneLight, side * 5.6, 0.425, 4.2, true, true);
        addBox(kcEntry, 0.62, 0.1, 0.62, m.sandstoneDark, side * 5.6, 0.86, 4.2);
        addCyl(kcEntry, 0.18, 0.21, 3.55, 14, m.darkMetal, side * 5.6, 2.66, 4.2, true, true);
        addCyl(kcEntry, 0.28, 0.2, 0.18, 14, m.sandstoneLight, side * 5.6, 4.4, 4.2);
        const [colWx, colWz] = localToWorldXZ(kMidX, kMidZ, kFaceYaw, side * 5.6, 4.2);
        addBoxCollider(colWx, 2.25, colWz, 0.62, 4.5, 0.62, `knowledge_canopy_col_${side < 0 ? 'w' : 'e'}`);

        // Stepped sandstone planter with lush foliage puffs (x = ±6.6m, z = 2.6m)
        const px = side * 6.6;
        const pz = 2.6;
        addBox(kcEntry, 1.15, 0.42, 1.75, m.sandstoneDark, px, 0.21, pz, false, true);
        addBox(kcEntry, 1.02, 0.58, 1.6, m.sandstoneLight, px, 0.42 + 0.12, pz, false, true);
        addBox(kcEntry, 0.82, 0.08, 1.4, m.trunk, px, 0.82, pz);
        const puffSpecs: ReadonlyArray<readonly [number, number, number, number, THREE.Material]> = [
          [0, 1.14, 0, 0.44, m.foliage],
          [-0.18, 1.08, -0.45, 0.36, m.foliageLight],
          [0.16, 1.06, 0.44, 0.38, m.foliage],
          [0.12, 1.38, -0.15, 0.3, m.foliageLight],
          [-0.14, 1.34, 0.24, 0.26, m.bougainvillea],
        ];
        for (const [ox, oy, oz, rad, mat] of puffSpecs) {
          const puff = new THREE.Mesh(new THREE.DodecahedronGeometry(rad, 1), mat);
          puff.position.set(px + ox, oy, pz + oz);
          puff.receiveShadow = true;
          kcEntry.add(puff);
        }

        // Flanking wooden bench resting cleanly on lower granite step (x = ±5.6m, z = 2.0m, facing inward)
        const bench = new THREE.Group();
        bench.position.set(side * 5.6, 0.125, 2.0);
        bench.rotation.y = -side * Math.PI * 0.5;
        addBox(bench, 1.56, 0.07, 0.48, m.wood, 0, 0.46, 0, false, true);
        addBox(bench, 1.56, 0.32, 0.06, m.wood, 0, 0.72, -0.22, false, true);
        for (const lx of [-0.62, 0.62]) {
          addBox(bench, 0.08, 0.46, 0.44, m.darkMetal, lx, 0.23, 0);
          addBox(bench, 0.06, 0.38, 0.06, m.darkMetal, lx, 0.66, -0.22);
        }
        kcEntry.add(bench);
      }

      // Roofline signage support struts anchored into overhanging slab
      for (const sx of [-6.5, 6.5]) {
        addBox(kcEntry, 0.22, 1.1, 0.24, m.darkMetal, sx, 14.3, 1.35);
      }

      // Warm bronze-brown & ivory/gold architectural signage facing I ♥ MANIPAL promenade
      buildSignBoard(
        kcEntry,
        'KNOWLEDGE CENTRE',
        'CENTRAL LIBRARY  •  INNOVATION HUB',
        0,
        4.78,
        5.08,
        9.4,
        0.96,
        0,
        { bg: '#2a1a12', fg: '#fff8ee', accent: '#eab308', border: true },
        m,
        0.45
      );
      buildSignBoard(
        kcEntry,
        'KNOWLEDGE CENTRE',
        'MANIPAL UNIVERSITY JAIPUR',
        0,
        14.95,
        1.6,
        17.5,
        2.25,
        0,
        { bg: '#2a1a12', fg: '#fff8ee', accent: '#eab308', border: true },
        m,
        0.5
      );
    } else if (b.category === 'workshop') {
      // Authentic warm mustard-ochre industrial-Rajasthani Workshop Building
      const wsPoly = ensureWindingXZ(b.polygon);
      const mesh = createExtrudedPolygonMesh(wsPoly, b.height, m.sandstone, roofSlate, {
        baseY: 0,
        plinthMat: m.sandstoneDark,
        plinthHeight: 0.9,
        chajjaMat: m.whitePlaster,
        parapetMat: m.whitePlaster,
        floorCount: 2,
        chajjaOverhang: 0.65,
        castShadow: false,
        receiveShadow: true,
        uvScaleU: 12,
        uvScaleV: 5.5,
      });
      root.add(mesh);
      addPolygonCollider(wsPoly, 0, b.height, `workshop_${b.id}`);

      if (b.id === 1164291057) {
        // Edge 3 is the long West/South-West facade: [193.5,-38.7] -> [164.2,-115.4] (len 82.11m)
        const w3a = wsPoly[3];
        const w3b = wsPoly[4];
        const wdx = w3b[0] - w3a[0];
        const wdz = w3b[1] - w3a[1];
        const wLen = Math.hypot(wdx, wdz);
        const wnx = wdz / wLen; // outward WSW normal
        const wnz = -wdx / wLen;
        const wMidX = (w3a[0] + w3b[0]) * 0.5;
        const wMidZ = (w3a[1] + w3b[1]) * 0.5;
        const wFaceYaw = Math.atan2(wnx, wnz); // local +Z faces outward WSW, local -X runs toward North

        const wsFacade = new THREE.Group();
        wsFacade.position.set(wMidX, 0, wMidZ);
        wsFacade.rotation.y = wFaceYaw;
        root.add(wsFacade);

        // 4 pitched saw-tooth industrial roof bays with north-facing clerestory skylight strips
        const sawShape = new THREE.Shape();
        sawShape.moveTo(-6.8, 0);
        sawShape.lineTo(-6.8, 2.8);
        sawShape.lineTo(6.8, 0);
        sawShape.closePath();
        const sawGeo = new THREE.ExtrudeGeometry(sawShape, { depth: 16.4, bevelEnabled: false });
        sawGeo.translate(0, 0, -17.2); // stays strictly inside Workshop roof polygon (including SE notch!)

        const cowlMat = brushedSteel;
        for (let bi = 0; bi < 4; bi++) {
          const bx = -25.0 + bi * 14.2;
          const sawBay = new THREE.Mesh(sawGeo, roofSlate);
          sawBay.position.set(bx, b.height + 0.04, 0);
          sawBay.receiveShadow = true;
          wsFacade.add(sawBay);

          // North-facing vertical clerestory glass skylight strip (faces local -X = North!)
          const skyGlass = addBox(wsFacade, 0.14, 2.45, 15.6, m.glassFacade, bx - 6.86, b.height + 1.32, -9.0);
          skyGlass.receiveShadow = false;
          for (let mz = -16.0; mz <= -2.0; mz += 3.5) {
            addBox(wsFacade, 0.24, 2.65, 0.18, m.whitePlaster, bx - 6.88, b.height + 1.35, mz);
          }
          addBox(wsFacade, 0.34, 0.22, 16.6, m.whitePlaster, bx - 6.78, b.height + 2.84, -9.0);

          // Rooftop exhaust cowls along bay ridges
          for (const cz of [-5.2, -12.8]) {
            addCyl(wsFacade, 0.42, 0.5, 0.85, 10, m.darkMetal, bx - 3.4, b.height + 2.65, cz);
            addCyl(wsFacade, 0.72, 0.78, 0.36, 12, cowlMat, bx - 3.4, b.height + 3.22, cz);
            addCyl(wsFacade, 0.28, 0.74, 0.22, 12, cowlMat, bx - 3.4, b.height + 3.5, cz);
          }
        }

        // 5 recessed corrugated-metal rolling workshop bay shutters with shaded steel awnings & bollards
        const shutterMat = new THREE.MeshStandardMaterial({
          map: createCorrugatedShutterTexture(),
          roughness: 0.48,
          metalness: 0.68,
        });
        const bollardMat = new THREE.MeshStandardMaterial({
          map: createSafetyBollardTexture(),
          roughness: 0.45,
          metalness: 0.25,
        });
        const bayXs = [-27.5, -13.8, 0.0, 13.8, 27.5];
        for (const sx of bayXs) {
          // Apron pad & recessed terracotta surround
          addBox(wsFacade, 7.2, 0.08, 3.2, m.concrete, sx, 0.04, 1.6, false, true);
          addBox(wsFacade, 6.4, 4.9, 0.5, m.sandstoneDark, sx, 2.45, 0.14);
          // Corrugated steel rolling shutter
          const shutter = new THREE.Mesh(new THREE.PlaneGeometry(5.4, 4.3), shutterMat);
          shutter.position.set(sx, 2.15, 0.41);
          wsFacade.add(shutter);
          addBox(wsFacade, 5.7, 0.24, 0.52, m.darkMetal, sx, 4.42, 0.26);

          // Shaded steel awning canopy projecting outward over each bay
          const awning = addBox(wsFacade, 6.8, 0.14, 2.3, m.darkMetal, sx, 4.82, 1.15, true, true);
          awning.rotation.x = 0.16;
          for (const side of [-1, 1] as const) {
            const tie = addBox(wsFacade, 0.06, 0.06, 1.85, m.darkMetal, sx + side * 3.1, 5.2, 1.0);
            tie.rotation.x = 0.46;
            // Yellow-and-black safety bollards flanking each workshop bay
            addCyl(wsFacade, 0.12, 0.13, 0.96, 10, bollardMat, sx + side * 3.15, 0.48, 1.25);
            const cap = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), m.darkMetal);
            cap.position.set(sx + side * 3.15, 0.96, 1.25);
            wsFacade.add(cap);
          }
        }

        // Bold "CENTRAL ENGINEERING WORKSHOP" fascia signage facing campus road
        buildSignBoard(
          wsFacade,
          'CENTRAL ENGINEERING WORKSHOP',
          'MECHANICAL  •  MANUFACTURING  •  FABRICATION LABS',
          0,
          b.height + 0.98,
          0.62,
          20.5,
          1.95,
          0,
          { bg: '#1e1917', fg: '#fff4dc', accent: '#f59e0b', border: true },
          m,
          0.32
        );
      }
    } else if (b.category === 'auditorium') {
      const mesh = createExtrudedPolygonMesh(b.polygon, b.height, m.sandstone, roofTerracotta, {
        baseY: 0,
        plinthMat: m.sandstoneDark,
        chajjaMat: m.whitePlaster,
        parapetMat: m.whitePlaster,
        floorCount: 2,
        chajjaOverhang: 0.78,
        castShadow: false,
        receiveShadow: true,
        uvScaleU: 13,
        uvScaleV: 6.5,
      });
      root.add(mesh);
      addPolygonCollider(b.polygon, 0, b.height, `aud_${b.id}`);

      if (b.id === 1249398706 && !shardaBuilt) {
        shardaBuilt = true;
        buildAuditoriumPorticoAndPosters(
          root,
          64.5,
          -24.0,
          -0.95,
          'SMT. SHARDA PAI AUDITORIUM',
          'KEYNOTES  •  CONVOCATIONS  •  ARTS',
          m
        );
      }
      if (b.id === 1249393737 && !tmaBuilt) {
        tmaBuilt = true;
        buildAuditoriumPorticoAndPosters(
          root,
          148.0,
          -18.0,
          -0.38,
          'DR. TMA PAI AUDITORIUM',
          'CULTURAL GALAS  •  TEDxMUJ  •  ONEIROS',
          m
        );
      }
    }
  }

  // Bold dark parapet lettering on AB1 & AB2 matching YouTube (step_733_shot_1.png!)
  buildBlockFasciaText(root, 'ACADEMIC BLOCK 1', -24.0, 14.3, 96.0, 13.5, 1.75, 0.36, '#1f1816');
  buildBlockFasciaText(root, 'ACADEMIC BLOCK 2', 102.0, 14.5, 45.8, 13.5, 1.75, -0.38, '#1f1816');

  // Interactive AB1 Maker Lab / 3D Printer Kiosk positioned cleanly EAST of AB1-101 pavilion (no doorway overlap!)
  const kioskGroup = new THREE.Group();
  kioskGroup.name = 'ab1_maker_lab_kiosk';
  kioskGroup.position.set(-25, 0, 56);
  kioskGroup.rotation.y = 0.22;
  root.add(kioskGroup);

  addBox(kioskGroup, 6.2, 0.14, 4.2, m.sandstoneDark, 0, 0.07, 0, false, true);
  addBox(kioskGroup, 6.4, 0.24, 4.4, m.whitePlaster, 0, 3.4, 0, false, true);
  for (const kx of [-2.7, 2.7]) {
    for (const kz of [-1.7, 1.7]) {
      addCyl(kioskGroup, 0.1, 0.12, 3.3, 8, m.darkMetal, kx, 1.7, kz);
    }
  }
  addBox(kioskGroup, 4.2, 0.12, 1.4, m.darkMetal, 0, 0.92, 0);
  addBox(kioskGroup, 0.1, 0.85, 1.2, m.darkMetal, -1.8, 0.48, 0);
  addBox(kioskGroup, 0.1, 0.85, 1.2, m.darkMetal, 1.8, 0.48, 0);

  const printHeadMat = new THREE.MeshStandardMaterial({
    color: 0xff6b2b,
    emissive: new THREE.Color(0xff5500),
    emissiveIntensity: 1.5,
  });
  const nozzles: THREE.Mesh[] = [];
  for (const px of [-1.05, 1.05]) {
    addBox(kioskGroup, 0.88, 0.1, 0.78, m.darkMetal, px, 1.02, 0);
    addBox(kioskGroup, 0.06, 0.88, 0.06, m.darkMetal, px - 0.38, 1.48, 0);
    addBox(kioskGroup, 0.06, 0.88, 0.06, m.darkMetal, px + 0.38, 1.48, 0);
    addBox(kioskGroup, 0.82, 0.06, 0.06, m.darkMetal, px, 1.9, 0);
    addBox(kioskGroup, 0.56, 0.03, 0.56, m.glassFacade, px, 1.09, 0);
    addCyl(kioskGroup, 0.12, 0.18, 0.18, 12, m.dome, px, 1.19, 0);
    nozzles.push(addBox(kioskGroup, 0.12, 0.14, 0.12, printHeadMat, px, 1.44, 0));
    addCyl(kioskGroup, 0.16, 0.16, 0.08, 12, m.gold, px + 0.28, 2.04, 0).rotation.x = Math.PI / 2;
  }
  buildSignBoard(
    kioskGroup,
    'AB1 MAKER LAB',
    '3D PRINTING  •  IOT  •  ROBOTICS',
    0,
    3.92,
    2.25,
    4.8,
    0.76,
    0,
    { bg: '#0c1f2e', fg: '#e6f7ff', accent: '#38bdf8', border: true },
    m,
    0.36
  );
  addBoxCollider(-25, 0.9, 56, 4.4, 1.8, 1.8, 'ab1_maker_kiosk');

  interactables.push({
    id: 'ab1_3d_printer',
    label: '[E] Inspect 3D Printer',
    position: { x: -25, y: 0, z: 58.6 },
    radius: 4.5,
    onInteract: (ctx) => {
      ctx.playChime(true);
      ctx.showToast(
        'MUJ MAKER LAB • AB1 PLAZA',
        '3D Printer Active — Print Progress 68%',
        'Printing a 1:250 scale model of the saffron-yellow ribbed MUJ Dome in PLA+ filament! Stop by during TechIdeate to test your prototypes.'
      );
    },
  });

  // =========================================================================
  // 2B. HERO DR. RAMDAS PAI OPEN-AIR AMPHITHEATRE (AB2 Courtyard: 114, 0, -24)
  //     Central flat stage (r=7.4m, y=0.45m), silver aluminum overhead box-truss
  //     lighting arch + spotlights, 7 semicircular seating tiers (r=7.4→19.2m),
  //     iconic mustard-ochre 3-arch backdrop facade w/ white jali screens & fascia,
  //     curved tan-tiled raised planters overflowing with magenta bougainvillea!
  // =========================================================================
  const amphiX = 114;
  const amphiZ = -24;
  const amphiYaw = -0.38;
  const amphiGroup = new THREE.Group();
  amphiGroup.name = 'dr_ramdas_pai_amphitheatre';
  amphiGroup.position.set(amphiX, 0, amphiZ);
  amphiGroup.rotation.y = amphiYaw;
  root.add(amphiGroup);

  // Central flat stone stage disc (r = 7.4m, y = 0.45m) matching terrain.ts
  addCyl(amphiGroup, 7.44, 7.52, 0.45, 48, m.sandstoneDark, 0, 0.225, 0, false, true);
  addCyl(amphiGroup, 6.9, 6.95, 0.04, 48, m.sandstoneLight, 0, 0.44, 0, false, true);
  const stageRing = new THREE.Mesh(new THREE.RingGeometry(4.4, 4.7, 40), m.sandstoneDark);
  stageRing.rotation.x = -Math.PI / 2;
  stageRing.position.y = 0.465;
  amphiGroup.add(stageRing);
  const stageCenter = new THREE.Mesh(new THREE.CircleGeometry(1.6, 28), m.sandstoneDark);
  stageCenter.rotation.x = -Math.PI / 2;
  stageCenter.position.y = 0.465;
  amphiGroup.add(stageCenter);

  // Silver aluminum overhead lighting truss arch at local (±8.2, 0, 1.5), beam y = 6.2m
  addBox(amphiGroup, 1.2, 0.16, 1.2, m.darkMetal, -8.2, 0.08, 1.5, false, true);
  addBox(amphiGroup, 1.2, 0.16, 1.2, m.darkMetal, 8.2, 0.08, 1.5, false, true);
  buildTrussSpan(amphiGroup, new THREE.Vector3(-8.2, 0.16, 1.5), new THREE.Vector3(-8.2, 6.2, 1.5), 0.62, 6, brushedSteel);
  buildTrussSpan(amphiGroup, new THREE.Vector3(8.2, 0.16, 1.5), new THREE.Vector3(8.2, 6.2, 1.5), 0.62, 6, brushedSteel);
  buildTrussSpan(amphiGroup, new THREE.Vector3(-8.52, 6.2, 1.5), new THREE.Vector3(8.52, 6.2, 1.5), 0.58, 16, brushedSteel);
  for (const side of [-1, 1] as const) {
    const [tx, tz] = localToWorldXZ(amphiX, amphiZ, amphiYaw, side * 8.2, 1.5);
    addBoxCollider(tx, 3.1, tz, 0.96, 6.2, 0.96, `amphi_truss_tower_${side < 0 ? 'w' : 'e'}`);
  }
  // 6 stage spotlight fixtures hung under the overhead truss beam
  for (const lx of [-5.8, -3.5, -1.2, 1.2, 3.5, 5.8]) {
    const lamp = new THREE.Group();
    lamp.position.set(lx, 5.76, 1.5);
    addBox(lamp, 0.08, 0.28, 0.08, m.darkMetal, 0, 0.12, 0);
    const body = addCyl(lamp, 0.13, 0.18, 0.36, 10, m.darkMetal, 0, -0.06, -0.08);
    body.rotation.x = 0.58;
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.14, 10), m.floodlight);
    lens.position.set(0, -0.22, -0.18);
    lens.rotation.x = Math.PI * 0.5 + 0.58;
    lamp.add(lens);
    amphiGroup.add(lamp);
  }

  // 7 Semicircular Walkable Stone Seating Tiers (r = 7.4 → 19.2m, lz <= 4.0, step = 0.34m)
  const tierCount = 7;
  for (let i = 0; i < tierCount; i++) {
    const rIn = 7.4 + i * 1.65;
    const rOut = i === tierCount - 1 ? 19.2 : rIn + 1.68;
    const topY = (i + 1) * 0.34;
    const alpha = Math.asin(Math.min(0.92, 4.0 / ((rIn + rOut) * 0.5)));
    const aStart = -alpha;
    const aEnd = Math.PI + alpha;

    const riserGeo = createCurvedTierGeometry(rIn, rOut, aStart, aEnd, topY - 0.05, 36);
    const riserMesh = new THREE.Mesh(riserGeo, m.sandstoneDark);
    riserMesh.receiveShadow = true;
    amphiGroup.add(riserMesh);

    const treadGeo = createCurvedTierGeometry(rIn - 0.04, rOut, aStart, aEnd, 0.055, 36);
    const treadMesh = new THREE.Mesh(treadGeo, m.sandstoneLight);
    treadMesh.position.y = topY - 0.055;
    treadMesh.receiveShadow = true;
    amphiGroup.add(treadMesh);
  }

  // Iconic Mustard-Ochre 3-Arch Backdrop Facade at local z = +8.8 (22m wide, 7.8m tall)
  const bdZ = 8.8;
  addBox(amphiGroup, 22.8, 0.75, 1.5, m.sandstoneDark, 0, 0.375, bdZ, false, true);
  const pierXs = [-10.2, -3.4, 3.4, 10.2];
  for (const px of pierXs) {
    addBox(amphiGroup, 1.6, 5.8, 1.15, m.sandstone, px, 3.65, bdZ, true, true);
    addBox(amphiGroup, 1.88, 0.24, 1.38, m.whitePlaster, px, 6.52, bdZ);
    addBox(amphiGroup, 1.84, 0.22, 1.34, m.whitePlaster, px, 0.86, bdZ);
  }
  const archCenters = [-6.8, 0.0, 6.8];
  const archSpandrelGeo = createArchSpandrelGeometry(5.2, 5.8, 4.4, 3.0, 5.2, 1.0);
  const archJaliGeo = createArchJaliGeometry(4.48, 3.0, 0.22);
  for (const ax of archCenters) {
    const spandrel = new THREE.Mesh(archSpandrelGeo, m.sandstone);
    spandrel.position.set(ax, 0.75, bdZ);
    spandrel.castShadow = true;
    spandrel.receiveShadow = true;
    amphiGroup.add(spandrel);

    const jaliScreen = new THREE.Mesh(archJaliGeo, m.jali);
    jaliScreen.position.set(ax, 0.75, bdZ);
    amphiGroup.add(jaliScreen);

    const trimRing = new THREE.Mesh(new THREE.TorusGeometry(2.26, 0.12, 8, 20, Math.PI), m.whitePlaster);
    trimRing.position.set(ax, 3.75, bdZ - 0.52);
    amphiGroup.add(trimRing);
    const trimRingBack = trimRing.clone();
    trimRingBack.position.z = bdZ + 0.52;
    amphiGroup.add(trimRingBack);
  }
  // Upper frieze, white chajja cornice & decorative parapet finials
  addBox(amphiGroup, 22.8, 1.25, 1.38, m.sandstone, 0, 7.18, bdZ, true, true);
  addBox(amphiGroup, 23.4, 0.24, 1.85, m.whitePlaster, 0, 6.56, bdZ);
  addBox(amphiGroup, 23.2, 0.26, 1.65, m.whitePlaster, 0, 7.82, bdZ);
  buildWhiteChhatri(amphiGroup, -10.2, 7.92, bdZ, 0.42, m, false);
  buildWhiteChhatri(amphiGroup, 10.2, 7.92, bdZ, 0.42, m, false);

  buildSignBoard(
    amphiGroup,
    'DR. RAMDAS PAI AMPHITHEATRE',
    'MANIPAL UNIVERSITY JAIPUR  •  AB2 COURTYARD',
    0,
    7.2,
    bdZ - 0.76,
    18.2,
    1.12,
    Math.PI,
    { bg: '#1e1614', fg: '#fff4dc', accent: '#f0b14d', border: true },
    m,
    0.26
  );
  buildSignBoard(
    amphiGroup,
    'DR. RAMDAS PAI AMPHITHEATRE',
    'MANIPAL UNIVERSITY JAIPUR  •  AB2 COURTYARD',
    0,
    7.2,
    bdZ + 0.76,
    18.2,
    1.12,
    0,
    { bg: '#1e1614', fg: '#fff4dc', accent: '#f0b14d', border: true },
    m,
    0.26
  );
  const [bdAx, bdAz] = localToWorldXZ(amphiX, amphiZ, amphiYaw, -11.2, bdZ);
  const [bdBx, bdBz] = localToWorldXZ(amphiX, amphiZ, amphiYaw, 11.2, bdZ);
  addWallSegment(bdAx, bdAz, bdBx, bdBz, 0.7, 0, 8.0, 'amphi_backdrop_wall');

  // Raised tan-tiled curved stone planters (1.05m above tier 6 rim y=2.38 -> y=3.43m, solid down to y=0!)
  const rimAlpha = Math.asin(Math.min(0.92, 4.0 / 19.2));
  const planterWallGeo = createCurvedTierGeometry(19.2, 20.65, -rimAlpha, Math.PI + rimAlpha, 3.43, 36);
  const planterWallMesh = new THREE.Mesh(planterWallGeo, m.sandstoneLight);
  planterWallMesh.receiveShadow = true;
  amphiGroup.add(planterWallMesh);
  const planterCopingGeo = createCurvedTierGeometry(19.12, 20.75, -rimAlpha, Math.PI + rimAlpha, 0.14, 36);
  const planterCoping = new THREE.Mesh(planterCopingGeo, m.sandstoneDark);
  planterCoping.position.y = 3.36;
  amphiGroup.add(planterCoping);

  // Brushed metal safety rail lining inner terrace rim (tier 6) & solid planter wall colliders
  const planterSegs = 12;
  const shrubMats: THREE.Matrix4[] = [];
  const bougMats: THREE.Matrix4[] = [];
  const floraDummy = new THREE.Object3D();

  for (let pi = 0; pi < planterSegs; pi++) {
    const a0 = -rimAlpha + (Math.PI + 2 * rimAlpha) * (pi / planterSegs);
    const a1 = -rimAlpha + (Math.PI + 2 * rimAlpha) * ((pi + 1) / planterSegs);
    const ax = Math.cos(a0) * 19.95;
    const az = -Math.sin(a0) * 19.95;
    const bx = Math.cos(a1) * 19.95;
    const bz = -Math.sin(a1) * 19.95;
    const [w0x, w0z] = localToWorldXZ(amphiX, amphiZ, amphiYaw, ax, az);
    const [w1x, w1z] = localToWorldXZ(amphiX, amphiZ, amphiYaw, bx, bz);
    // Leave outer left & right entry bays open (pi=0 and pi=planterSegs-1) so students walk in from AB2 sides!
    if (pi > 0 && pi < planterSegs - 1) {
      addWallSegment(w0x, w0z, w1x, w1z, 0.72, 0, 3.85, `amphi_planter_${pi}`);
    }

    // Brushed metal safety rail perched cleanly on the inner coping face
    const rx0 = Math.cos(a0) * 19.28;
    const rz0 = -Math.sin(a0) * 19.28;
    const rx1 = Math.cos(a1) * 19.28;
    const rz1 = -Math.sin(a1) * 19.28;
    buildSteelHandrail(amphiGroup, rx0, 3.43, rz0, rx1, 3.43, rz1, brushedSteel, 0.65, 2);

    // Lush green shrub puffs & vibrant magenta bougainvillea clusters overflowing rim
    for (let k = 0; k < 3; k++) {
      const f = (k + 0.5) / 3;
      const ak = a0 + (a1 - a0) * f;
      const rk = 19.92 + ((pi + k) % 2 === 0 ? -0.15 : 0.18);
      const sx = Math.cos(ak) * rk;
      const sz = -Math.sin(ak) * rk;
      const sc = 0.72 + ((pi * 3 + k) % 4) * 0.12;
      floraDummy.position.set(sx, 3.68, sz);
      floraDummy.rotation.set(0, ak, 0);
      floraDummy.scale.set(sc * 1.15, sc * 0.88, sc * 1.15);
      floraDummy.updateMatrix();
      shrubMats.push(floraDummy.matrix.clone());

      if ((pi + k) % 2 === 0) {
        floraDummy.position.set(Math.cos(ak) * (rk - 0.34), 3.92, -Math.sin(ak) * (rk - 0.34));
        floraDummy.scale.set(sc * 0.78, sc * 0.68, sc * 0.78);
        floraDummy.updateMatrix();
        bougMats.push(floraDummy.matrix.clone());
      }
    }
  }
  const shrubInst = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.85, 1), m.foliage, shrubMats.length);
  shrubMats.forEach((mat4, idx) => shrubInst.setMatrixAt(idx, mat4));
  shrubInst.instanceMatrix.needsUpdate = true;
  amphiGroup.add(shrubInst);

  if (bougMats.length > 0) {
    const bougInst = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.75, 1), m.bougainvillea, bougMats.length);
    bougMats.forEach((mat4, idx) => bougInst.setMatrixAt(idx, mat4));
    bougInst.instanceMatrix.needsUpdate = true;
    amphiGroup.add(bougInst);
  }

  // =========================================================================
  // 3. MONUMENTAL 2-STORY GRAND STAIRCASE (STAIRS_START=[54,73] → STAIRS_END=[43,44])
  //    44 mustard-ochre steps rising y: 0 → 10.4m with TWIN 5.2m terracotta-red
  //    runners at lx = ±11.5 flanked by crisp white handrails, solid stepped
  //    retaining walls & carved jali balustrades (zero side ramp wedges!),
  //    and HOLLOW elevated rooftop deck slab (s∈[STAIRS_LEN,88], t∈[-20.5,+24.5],
  //    slab bottom y=9.95m, top y=10.4m — 2-story Old Mess fully open beneath!).
  // =========================================================================
  const stairsGroup = new THREE.Group();
  stairsGroup.name = 'grand_staircase_real';
  stairsGroup.position.set(STAIRS_START[0], 0, STAIRS_START[1]);
  const stairsYaw = Math.atan2(-STAIRS_UX, -STAIRS_UZ);
  stairsGroup.rotation.y = stairsYaw;
  root.add(stairsGroup);

  const rightX = -STAIRS_UZ;
  const rightZ = STAIRS_UX;
  const stairToWorld = (s: number, t: number): [number, number] => [
    STAIRS_START[0] + s * STAIRS_UX + t * rightX,
    STAIRS_START[1] + s * STAIRS_UZ + t * rightZ,
  ];

  const stepCount = 44;
  const stepD = STAIRS_LEN / stepCount;
  const stepH = STAIRS_TOP_Y / stepCount;
  // Twin 5.2m terracotta-red runners at local x = -11.5 and +11.5
  const runnerW = 5.2;
  const runnerCenters = [-11.5, 11.5] as const;
  const centerBayW = 17.8; // [-8.9, +8.9]
  const outerFlankW = 7.9; // [-22.0, -14.1] and [+14.1, +22.0]
  const outerFlankX = 18.05;

  for (let i = 0; i < stepCount; i++) {
    const h = (i + 1) * stepH;
    const zLocal = -(i + 0.5) * stepD;
    const frontZ = zLocal + stepD * 0.5;

    // Center bay & both outer flank mustard-ochre sandstone step blocks
    addBox(stairsGroup, centerBayW, h, stepD + 0.05, m.sandstone, 0, h * 0.5, zLocal, false, true);
    addBox(stairsGroup, outerFlankW, h, stepD + 0.05, m.sandstone, -outerFlankX, h * 0.5, zLocal, false, true);
    addBox(stairsGroup, outerFlankW, h, stepD + 0.05, m.sandstone, outerFlankX, h * 0.5, zLocal, false, true);

    // Subtle crisp white step nosing strips across all 3 ochre bays
    addBox(stairsGroup, centerBayW, 0.045, 0.13, m.whitePlaster, 0, h + 0.004, frontZ - 0.05, false, true);
    addBox(stairsGroup, outerFlankW, 0.045, 0.13, m.whitePlaster, -outerFlankX, h + 0.004, frontZ - 0.05, false, true);
    addBox(stairsGroup, outerFlankW, 0.045, 0.13, m.whitePlaster, outerFlankX, h + 0.004, frontZ - 0.05, false, true);

    // Twin bold terracotta-red runners with white border edge strips
    for (const rx of runnerCenters) {
      addBox(stairsGroup, runnerW, h, stepD + 0.05, m.sandstoneDark, rx, h * 0.5, zLocal, false, true);
      addBox(stairsGroup, runnerW, stepH + 0.02, 0.05, m.sandstoneDark, rx, h - stepH * 0.5, frontZ + 0.015, false, true);
      addBox(stairsGroup, 0.16, 0.035, stepD + 0.04, m.whitePlaster, rx - (runnerW * 0.5 - 0.08), h + 0.012, zLocal, false, true);
      addBox(stairsGroup, 0.16, 0.035, stepD + 0.04, m.whitePlaster, rx + (runnerW * 0.5 - 0.08), h + 0.012, zLocal, false, true);
    }
  }

  // Crisp white sloped handrail edges flanking left & right of BOTH red runners
  const slopeLen = Math.hypot(STAIRS_LEN, STAIRS_TOP_Y);
  const slopePitch = Math.atan2(STAIRS_TOP_Y, STAIRS_LEN);
  const runnerRailXs = [-14.26, -8.74, 8.74, 14.26];
  for (const railX of runnerRailXs) {
    const curb = addBox(
      stairsGroup,
      0.22,
      0.26,
      slopeLen,
      m.whitePlaster,
      railX,
      STAIRS_TOP_Y * 0.5 + 0.13,
      -STAIRS_LEN * 0.5,
      false,
      true
    );
    curb.rotation.x = slopePitch;

    const topRail = addBox(
      stairsGroup,
      0.12,
      0.1,
      slopeLen + 0.25,
      m.whitePlaster,
      railX,
      STAIRS_TOP_Y * 0.5 + 0.96,
      -STAIRS_LEN * 0.5,
      false,
      true
    );
    topRail.rotation.x = slopePitch;

    const midRail = addBox(
      stairsGroup,
      0.08,
      0.07,
      slopeLen + 0.18,
      m.whitePlaster,
      railX,
      STAIRS_TOP_Y * 0.5 + 0.58,
      -STAIRS_LEN * 0.5,
      false,
      true
    );
    midRail.rotation.x = slopePitch;

    for (let sIdx = 0; sIdx <= 10; sIdx++) {
      const f = sIdx / 10;
      const pz = -f * STAIRS_LEN;
      const py = f * STAIRS_TOP_Y;
      addBox(stairsGroup, 0.1, 0.96, 0.1, m.whitePlaster, railX, py + 0.48, pz);
      if (sIdx === 0 || sIdx === 10) {
        addBox(stairsGroup, 0.22, 0.16, 0.22, m.sandstoneDark, railX, py + 1.0, pz);
      }
    }
  }

  // Stepped solid white/ochre retaining walls & carved jali balustrades climbing BOTH sides of the stairs (x = ±22.48)
  for (const side of [-1, 1] as const) {
    const outerX = side * 22.48;

    addBox(stairsGroup, 1.55, 2.05, 1.55, m.whitePlaster, outerX, 1.025, 0.35, true, true);
    addBox(stairsGroup, 1.82, 0.24, 1.82, m.sandstoneDark, outerX, 2.12, 0.35);
    buildLampPedestal(stairsGroup, outerX, 2.24, 0.35, 0.28, m);

    const tiers = 11;
    const tierD = STAIRS_LEN / tiers;
    for (let t = 0; t < tiers; t++) {
      const f = (t + 0.5) / tiers;
      const tz = -f * STAIRS_LEN;
      const baseH = ((t + 1) / tiers) * STAIRS_TOP_Y;
      addBox(stairsGroup, 0.96, baseH, tierD + 0.14, m.sandstone, outerX, baseH * 0.5, tz, true, true);
      addBox(stairsGroup, 1.16, 0.18, tierD + 0.2, m.sandstoneDark, outerX, baseH + 0.09, tz);
      // Carved white pierced Rajasthani jali infill panel
      addBox(stairsGroup, 0.34, 0.84, tierD - 0.18, m.jali, outerX, baseH + 0.6, tz);
      addBox(stairsGroup, 1.08, 0.16, tierD + 0.18, m.whitePlaster, outerX, baseH + 1.08, tz);

      if (t % 2 === 1 || t === tiers - 1) {
        const pierZ = tz - tierD * 0.42;
        addBox(stairsGroup, 1.32, 1.35, 1.32, m.whitePlaster, outerX, baseH + 0.675, pierZ);
        addBox(stairsGroup, 1.54, 0.2, 1.54, m.sandstoneDark, outerX, baseH + 1.42, pierZ);
        buildLampPedestal(stairsGroup, outerX, baseH + 1.52, pierZ, 0.22, m);
      }
    }

    const [ax, az] = stairToWorld(0, outerX);
    const [bx, bz] = stairToWorld(STAIRS_LEN, outerX);
    addWallSegment(ax, az, bx, bz, 0.62, 0, STAIRS_TOP_Y + 2.2, `grand_stairs_retaining_${side < 0 ? 'w' : 'e'}`);
  }

  // --- HOLLOW OPEN-AIR ROOFTOP DECK SLAB: s ∈ [STAIRS_LEN, 88.0], t ∈ [-20.5, +24.5], y = 9.95..10.4m ---
  const roofEndS = 88.0;
  const roofMinT = -20.5;
  const roofMaxT = 24.5;
  const roofLen = roofEndS - STAIRS_LEN;
  const roofW = roofMaxT - roofMinT; // 45.0m
  const roofCenterS = (STAIRS_LEN + roofEndS) * 0.5;
  const roofCenterT = (roofMinT + roofMaxT) * 0.5; // +2.0m

  // Structural 0.45m deck slab (bottom y=9.95m, top y=10.4m) — ENTIRE 2-story Old Mess underneath (y=0..9.95m) is open & hollow!
  addBox(stairsGroup, roofW, 0.37, roofLen + 0.14, m.sandstoneDark, roofCenterT, STAIRS_TOP_Y - 0.265, -roofCenterS, true, true);
  addBox(stairsGroup, roofW, 0.08, roofLen + 0.1, m.sandstoneLight, roofCenterT, STAIRS_TOP_Y - 0.04, -roofCenterS, false, true);
  // Crisp white soffit perimeter trim framing slab underside
  addBox(stairsGroup, 0.28, 0.12, roofLen + 0.16, m.whitePlaster, roofMinT + 0.14, STAIRS_TOP_Y - 0.42, -roofCenterS, false, true);
  addBox(stairsGroup, 0.28, 0.12, roofLen + 0.16, m.whitePlaster, roofMaxT - 0.14, STAIRS_TOP_Y - 0.42, -roofCenterS, false, true);
  addBox(stairsGroup, roofW, 0.12, 0.28, m.whitePlaster, roofCenterT, STAIRS_TOP_Y - 0.42, -roofEndS + 0.14, false, true);

  // Subtle patterned terracotta bands & twin red runner continuations toward the viewing dais
  for (const rx of runnerCenters) {
    addBox(stairsGroup, runnerW, 0.03, 50.0 - STAIRS_LEN, m.sandstoneDark, rx, STAIRS_TOP_Y + 0.005, -(STAIRS_LEN + 50.0) * 0.5, false, true);
    addBox(stairsGroup, 0.18, 0.035, 50.0 - STAIRS_LEN, m.whitePlaster, rx - (runnerW * 0.5 - 0.09), STAIRS_TOP_Y + 0.008, -(STAIRS_LEN + 50.0) * 0.5, false, true);
    addBox(stairsGroup, 0.18, 0.035, 50.0 - STAIRS_LEN, m.whitePlaster, rx + (runnerW * 0.5 - 0.09), STAIRS_TOP_Y + 0.008, -(STAIRS_LEN + 50.0) * 0.5, false, true);
  }
  for (const bs of [33.5, 45.0, 68.0, 84.0]) {
    addBox(stairsGroup, roofW - 1.2, 0.025, 0.9, m.sandstoneDark, roofCenterT, STAIRS_TOP_Y + 0.002, -bs, false, true);
  }
  for (const bt of [-18.5, 22.5]) {
    addBox(stairsGroup, 1.1, 0.025, roofLen - 1.2, m.sandstoneDark, bt, STAIRS_TOP_Y + 0.002, -roofCenterS, false, true);
  }

  // Central Raised Viewing Dais (s ∈ [52, 64], |t| <= 10, center z = -58.0, top y = STAIRS_TOP_Y + 1.0 = 11.4m)
  for (let ds = 0; ds < 4; ds++) {
    const sh = 0.25 * (ds + 1);
    const stepW = 24.0 - ds * 1.0; // 24 -> 21
    const stepLen = 16.0 - ds * 1.0; // 16 -> 13
    addBox(stairsGroup, stepW, 0.25, stepLen, m.sandstoneLight, 0, STAIRS_TOP_Y + sh - 0.125, -58.0, false, true);
  }
  addBox(stairsGroup, 20.0, 0.06, 12.0, m.marble, 0, STAIRS_TOP_Y + 0.97, -58.0, false, true);
  addBox(stairsGroup, 20.2, 0.04, 0.65, m.sandstoneDark, 0, STAIRS_TOP_Y + 0.99, -52.3, false, true);
  addBox(stairsGroup, 20.2, 0.04, 0.65, m.sandstoneDark, 0, STAIRS_TOP_Y + 0.99, -63.7, false, true);

  // 5 White Rajasthani Chhatri Pavilions across the rooftop
  const roofChhatris: Array<[number, number]> = [
    [32.5, -16.5],
    [32.5, 16.5],
    [45.0, -11.0],
    [45.0, 0.0],
    [45.0, 11.0],
  ];
  for (let ci = 0; ci < roofChhatris.length; ci++) {
    const [cs, ct] = roofChhatris[ci];
    const cScale = ci < 2 ? 1.06 : 1.32;
    buildWhiteChhatri(stairsGroup, ct, STAIRS_TOP_Y, -cs, cScale, m, true);
    // Slender corner post colliders so players can walk right inside/around each pavilion
    for (let pi = 0; pi < 8; pi += 2) {
      const a = (pi / 8) * Math.PI * 2 + Math.PI / 8;
      const [px, pz] = stairToWorld(cs - Math.sin(a) * 1.55 * cScale, ct + Math.cos(a) * 1.55 * cScale);
      addBoxCollider(px, STAIRS_TOP_Y + 1.5, pz, 0.44, 3.0, 0.44, `terrace_chhatri_${ci}_p${pi}`);
    }
  }

  // Helper to build carved white jali balustrade spans + crisp white decorative jaali parapet piers + addWallSegment colliders
  const addBalustradeSpan = (
    s0: number,
    t0: number,
    s1: number,
    t1: number,
    label: string,
    minY = STAIRS_TOP_Y - 0.2,
    pierStep = 10.5
  ): void => {
    const ds = s1 - s0;
    const dt = t1 - t0;
    const len = Math.hypot(ds, dt);
    if (len < 0.2) return;
    const midS = (s0 + s1) * 0.5;
    const midT = (t0 + t1) * 0.5;
    const rotY = Math.atan2(dt, -ds);

    const g = new THREE.Group();
    g.position.set(midT, STAIRS_TOP_Y, -midS);
    g.rotation.y = rotY;
    addBox(g, 0.72, 0.24, len, m.sandstoneDark, 0, 0.12, 0, false, true);
    addBox(g, 0.34, 0.86, len, m.jali, 0, 0.67, 0, false, true);
    addBox(g, 0.82, 0.18, len + 0.1, m.whitePlaster, 0, 1.18, 0, false, true);
    stairsGroup.add(g);

    const piers = Math.max(1, Math.round(len / pierStep));
    for (let k = 0; k <= piers; k++) {
      const f = k / piers;
      const ps = s0 + ds * f;
      const pt = t0 + dt * f;
      addBox(stairsGroup, 1.05, 1.48, 1.05, m.whitePlaster, pt, STAIRS_TOP_Y + 0.74, -ps);
      addBox(stairsGroup, 1.24, 0.18, 1.24, m.sandstoneDark, pt, STAIRS_TOP_Y + 1.54, -ps);
      if (pierStep <= 6.0) {
        addBox(stairsGroup, 1.12, 0.86, 0.62, m.jali, pt, STAIRS_TOP_Y + 0.72, -ps);
        addBox(stairsGroup, 0.62, 0.86, 1.12, m.jali, pt, STAIRS_TOP_Y + 0.72, -ps);
        addBox(stairsGroup, 1.16, 0.1, 1.16, m.whitePlaster, pt, STAIRS_TOP_Y + 1.38, -ps);
      }
      if (k === 0 || k === piers || k % 2 === 0) {
        buildLampPedestal(stairsGroup, pt, STAIRS_TOP_Y + 1.63, -ps, 0.2, m);
      }
    }

    const [ax, az] = stairToWorld(s0, t0);
    const [bx, bz] = stairToWorld(s1, t1);
    addWallSegment(ax, az, bx, bz, 0.48, minY, STAIRS_TOP_Y + 2.2, label);
  };

  // Balustrade transitions sealing step-in/step-out at s = STAIRS_LEN (ground-to-roof transition only)
  addBalustradeSpan(STAIRS_LEN, -22.48, STAIRS_LEN, -20.5, 'terrace_trans_w', 0, 4.0);
  addBalustradeSpan(STAIRS_LEN, 22.0, STAIRS_LEN, 24.5, 'terrace_trans_e', 0, 4.0);
  // Rooftop parapet balustrades ONLY at rooftop elevation (minY = STAIRS_TOP_Y - 0.2) so both Old Mess floors remain open below!
  addBalustradeSpan(STAIRS_LEN, roofMinT, roofEndS, roofMinT, 'terrace_bal_w', STAIRS_TOP_Y - 0.2, 5.2);
  addBalustradeSpan(STAIRS_LEN, roofMaxT, roofEndS, roofMaxT, 'terrace_bal_e', STAIRS_TOP_Y - 0.2, 5.2);
  addBalustradeSpan(roofEndS, roofMinT, roofEndS, roofMaxT, 'terrace_bal_n', STAIRS_TOP_Y - 0.2, 10.5);

  // =========================================================================
  // 4. HERO "I ♥ MANIPAL" PLAZA (-27, 137)
  // =========================================================================
  const selfieGroup = new THREE.Group();
  selfieGroup.name = 'i_love_manipal_sculpture';
  selfieGroup.position.set(-27, 0, 137);
  // Oriented facing South-East toward main promenade & Dome!
  selfieGroup.rotation.y = 0.62;
  root.add(selfieGroup);

  // Clean wide light-sandstone promenade border plinth
  addBox(selfieGroup, 10.6, 0.22, 3.0, m.sandstoneLight, 0, 0.11, 0, false, true);
  addBox(selfieGroup, 10.8, 0.08, 3.2, m.whitePlaster, 0, 0.04, 0, false, true);
  addBox(selfieGroup, 9.8, 0.24, 1.9, m.whitePlaster, 0, 0.34, 0, true, true);

  const whiteGloss = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.2,
    metalness: 0.06,
    emissive: new THREE.Color(0xfff4e0),
    emissiveIntensity: 0.08,
  });
  const redHeartGloss = new THREE.MeshStandardMaterial({
    color: 0xe11d2e,
    roughness: 0.16,
    metalness: 0.14,
    emissive: new THREE.Color(0xa60f1d),
    emissiveIntensity: 0.28,
  });

  // White 3D block lettering: I ♥ MANIPAL
  build3DLetter(selfieGroup, 'I', -4.25, 0.46, whiteGloss);
  const heart = new THREE.Mesh(createHeartGeometry(0.92), redHeartGloss);
  heart.position.set(-3.0, 1.32, 0);
  heart.castShadow = true;
  selfieGroup.add(heart);

  const word: Array<{ ch: string; x: number }> = [
    { ch: 'M', x: -1.62 },
    { ch: 'A', x: -0.58 },
    { ch: 'N', x: 0.42 },
    { ch: 'I', x: 1.32 },
    { ch: 'P', x: 2.18 },
    { ch: 'A', x: 3.16 },
    { ch: 'L', x: 4.12 },
  ];
  for (const w of word) {
    build3DLetter(selfieGroup, w.ch, w.x, 0.46, whiteGloss);
  }

  addBoxCollider(-27, 1.2, 137, 9.6, 2.4, 3.0, 'i_love_manipal_plinth');

  // =========================================================================
  // 5. HERO AUTHENTIC GATES (4-Pillar MUJ Main Gate 2, Colossal Dome Portico,
  //    Concentric Flag Plaza & Royal Palms, Triple-Arch VIP Gate 1)
  // =========================================================================
  const boomTex = createBoomArmTexture();
  const boomMat = new THREE.MeshStandardMaterial({ map: boomTex, roughness: 0.45, metalness: 0.2 });
  const housingMat = new THREE.MeshStandardMaterial({ color: 0xe5a21d, roughness: 0.4, metalness: 0.4 });
  const yellowBarricadeMat = new THREE.MeshStandardMaterial({ color: 0xf4c41c, roughness: 0.55, metalness: 0.1 });

  // --- A. 4-PILLAR MUJ MAIN GATE 2 at (-113.5, 160.7), perpendicular to Dehmi Kalan road 758426673 ---
  const gate2X = -113.5;
  const gate2Z = 160.7;
  const gate2RotY = -1.101;
  const g2 = new THREE.Group();
  g2.name = 'muj_main_gate_2';
  g2.position.set(gate2X, 0, gate2Z);
  g2.rotation.y = gate2RotY;
  root.add(g2);

  // FOUR tall mustard-ochre square masonry gatehouse pillars (2.6m × 10.5m × 2.6m), each capped with a crisp WHITE chhatri dome!
  const g2PierXs = [-13.0, -3.8, 3.8, 13.0];
  for (let i = 0; i < g2PierXs.length; i++) {
    const px = g2PierXs[i];
    addBox(g2, 2.6, 10.5, 2.6, m.sandstone, px, 5.25, 0, true, true);
    addBox(g2, 3.05, 1.05, 3.05, m.sandstoneDark, px, 0.525, 0);
    // Crisp white horizontal molding bands & decorative corner pilasters
    addBox(g2, 2.86, 0.26, 2.86, m.whitePlaster, px, 3.45, 0);
    addBox(g2, 2.86, 0.26, 2.86, m.whitePlaster, px, 7.25, 0);
    addBox(g2, 2.95, 0.22, 2.95, m.sandstoneDark, px, 10.18, 0);
    addBox(g2, 3.16, 0.36, 3.16, m.whitePlaster, px, 10.5, 0);
    // Recessed cream decorative Rajasthani wall panel frames on West/East pillar faces
    addBox(g2, 1.5, 2.8, 2.7, m.sandstoneLight, px, 5.35, 0);
    addBox(g2, 1.2, 2.4, 2.74, m.sandstone, px, 5.35, 0);
    // Crisp WHITE Rajasthani chhatri dome crowning every pillar
    buildWhiteChhatri(g2, px, 10.68, 0, 0.84, m, false);

    const [wx, wz] = localToWorldXZ(gate2X, gate2Z, gate2RotY, px, 0);
    addBoxCollider(wx, 5.4, wz, 2.6, 10.8, 2.6, `gate2_pillar_${i}`);
  }

  // Center arched pedestrian portal (clear 5.0m width between inner pillars -3.8 and +3.8)
  const g2PedArch = new THREE.Mesh(
    createArchSpandrelGeometry(5.0, 4.0, 4.2, 1.0, 3.1, 2.2),
    m.sandstone
  );
  g2PedArch.position.set(0, 3.4, 0);
  g2.add(g2PedArch);

  // Photo-accurate North Pedestrian Entry/Exit Plaza & Guard House spanning local x ∈ [-14.2, -27.2]
  const scanGlowGreen = new THREE.MeshStandardMaterial({
    color: 0x10b981,
    emissive: new THREE.Color(0x059669),
    emissiveIntensity: 0.9,
  });
  const scanGlowBlue = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: new THREE.Color(0x0284c7),
    emissiveIntensity: 0.85,
  });
  const tensileMat = new THREE.MeshStandardMaterial({
    color: 0xe8dec0,
    roughness: 0.68,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
  const guardGlassMat = new THREE.MeshStandardMaterial({
    color: 0x182530,
    roughness: 0.14,
    metalness: 0.72,
    emissive: new THREE.Color(0x0b1620),
    emissiveIntensity: 0.18,
  });
  const flapGlassMat = new THREE.MeshStandardMaterial({
    color: 0xbae6fd,
    roughness: 0.12,
    metalness: 0.2,
    transparent: true,
    opacity: 0.42,
    side: THREE.DoubleSide,
  });
  const chairRedMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.5 });
  const chairGreyMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.5 });
  const hedgeMat = new THREE.MeshStandardMaterial({ color: 0x264b25, roughness: 0.88 });
  const terracottaWalkMat = new THREE.MeshStandardMaterial({
    map: createTerracottaWalkwayTexture(3, 8),
    roughness: 0.82,
    metalness: 0.02,
  });
  const yellowBorderMat = new THREE.MeshStandardMaterial({ color: 0xe6bd3c, roughness: 0.76, metalness: 0.02 });

  const northPlaza = new THREE.Group();
  northPlaza.name = 'gate2_north_pedestrian_plaza';
  g2.add(northPlaza);

  // 1. Biometric Pedestrian Bay (local x ∈ [-22.4, -14.2], center -18.3, width 8.2m)
  // Wide gently arched cream/beige tensile fabric barrel-vault canopy (y = 3.25..3.88, z ∈ [-2.7, 2.7])
  const arcHalfZ = 2.7;
  const arcRise = 0.63; // 3.88 - 3.25
  const arcR = (arcHalfZ * arcHalfZ + arcRise * arcRise) / (2 * arcRise); // ~6.10m
  const arcCY = 3.88 - arcR;
  const arcSegs = 18;
  const canopyShape = new THREE.Shape();
  for (let ai = 0; ai <= arcSegs; ai++) {
    const lz = -arcHalfZ + (2 * arcHalfZ * ai) / arcSegs;
    const ly = arcCY + Math.sqrt(Math.max(0, arcR * arcR - lz * lz)) + 0.03;
    if (ai === 0) canopyShape.moveTo(lz, ly);
    else canopyShape.lineTo(lz, ly);
  }
  for (let ai = arcSegs; ai >= 0; ai--) {
    const lz = -arcHalfZ + (2 * arcHalfZ * ai) / arcSegs;
    const ly = arcCY + Math.sqrt(Math.max(0, arcR * arcR - lz * lz)) - 0.03;
    canopyShape.lineTo(lz, ly);
  }
  canopyShape.closePath();
  const canopyGeo = new THREE.ExtrudeGeometry(canopyShape, { depth: 8.2, bevelEnabled: false });
  canopyGeo.rotateY(Math.PI / 2); // profile X->-Z (symmetric), extrusion +Z->+X
  const canopyMesh = new THREE.Mesh(canopyGeo, tensileMat);
  canopyMesh.position.x = -22.4;
  canopyMesh.castShadow = true;
  canopyMesh.receiveShadow = true;
  northPlaza.add(canopyMesh);

  // Slim dark-steel edge trusses, purlins & curved under-ribs
  addBox(northPlaza, 8.26, 0.09, 0.09, m.darkMetal, -18.3, 3.23, -2.7);
  addBox(northPlaza, 8.26, 0.09, 0.09, m.darkMetal, -18.3, 3.23, 2.7);
  addBox(northPlaza, 8.24, 0.06, 0.06, m.darkMetal, -18.3, 3.81, 0);
  addBox(northPlaza, 8.24, 0.05, 0.05, m.darkMetal, -18.3, 3.66, -1.35);
  addBox(northPlaza, 8.24, 0.05, 0.05, m.darkMetal, -18.3, 3.66, 1.35);
  for (const ribX of [-22.34, -19.63, -16.92, -14.26]) {
    const rPts: THREE.Vector3[] = [];
    for (let ai = 0; ai <= 14; ai++) {
      const lz = -arcHalfZ + (2 * arcHalfZ * ai) / 14;
      const ly = arcCY + Math.sqrt(Math.max(0, arcR * arcR - lz * lz)) - 0.055;
      rPts.push(new THREE.Vector3(ribX, ly, lz));
    }
    northPlaza.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rPts), 16, 0.042, 6, false), m.darkMetal));
  }
  // 6 slender corner/mid support posts
  for (const px of [-22.25, -18.3, -14.35]) {
    for (const pz of [-2.55, 2.55]) {
      addCyl(northPlaza, 0.06, 0.068, 3.25, 8, m.darkMetal, px, 1.625, pz, true, true);
      addBox(northPlaza, 0.22, 0.06, 0.22, m.darkMetal, px, 0.03, pz);
    }
  }

  // 7 brushed stainless-steel biometric flap-barrier pedestals across x ∈ [-21.8, -14.8] -> 6 open pedestrian lanes
  for (let pi = 0; pi < 7; pi++) {
    const px = -21.8 + (pi * 7.0) / 6;
    addBox(northPlaza, 0.2, 1.02, 1.15, brushedSteel, px, 0.51, 0, false, true);
    addBox(northPlaza, 0.21, 0.94, 0.08, m.darkMetal, px, 0.49, -0.56);
    addBox(northPlaza, 0.21, 0.94, 0.08, m.darkMetal, px, 0.49, 0.56);
    addBox(northPlaza, 0.19, 0.04, 1.12, m.darkMetal, px, 1.03, 0);
    // Glowing top status LEDs (green inside, blue outside)
    addBox(northPlaza, 0.12, 0.025, 0.12, scanGlowGreen, px, 1.055, -0.34);
    addBox(northPlaza, 0.12, 0.025, 0.12, scanGlowBlue, px, 1.055, 0.34);
    // Retracted translucent glass flap wings
    if (pi < 6) {
      addBox(northPlaza, 0.025, 0.62, 0.42, flapGlassMat, px + 0.115, 0.56, 0.0);
    }
    if (pi > 0) {
      addBox(northPlaza, 0.025, 0.62, 0.42, flapGlassMat, px - 0.115, 0.56, 0.0);
    }
    const [pwx0, pwz0] = localToWorldXZ(gate2X, gate2Z, gate2RotY, px, -0.575);
    const [pwx1, pwz1] = localToWorldXZ(gate2X, gate2Z, gate2RotY, px, 0.575);
    addWallSegment(pwx0, pwz0, pwx1, pwz1, 0.11, 0, 1.25, `gate2_flap_pedestal_${pi}`);
  }

  // Dark charcoal wrought-iron security barrier panels parked open behind at z = +2.2
  for (const bxStart of [-22.2, -16.1]) {
    const bp = new THREE.Group();
    bp.position.set(bxStart, 0, 2.2);
    bp.rotation.y = bxStart < -19 ? -0.18 : 0.18;
    addBox(bp, 1.65, 0.06, 0.06, m.darkMetal, 0.825, 0.16, 0);
    addBox(bp, 1.65, 0.06, 0.06, m.darkMetal, 0.825, 1.24, 0);
    for (let k = 0; k <= 6; k++) {
      addBox(bp, 0.038, 1.2, 0.038, m.darkMetal, (k / 6) * 1.65, 0.68, 0);
    }
    northPlaza.add(bp);
  }

  // Inside security station (z = -2.4): check-in desk + red & light-grey guard chairs
  addBox(northPlaza, 1.25, 0.06, 0.6, m.wood, -15.6, 0.76, -2.4, false, true);
  addBox(northPlaza, 1.18, 0.72, 0.05, m.sandstoneLight, -15.6, 0.36, -2.13, false, true);
  for (const dx of [-0.56, 0.56]) {
    for (const dz of [-0.25, 0.25]) {
      addBox(northPlaza, 0.05, 0.73, 0.05, m.darkMetal, -15.6 + dx, 0.365, -2.4 + dz);
    }
  }
  addBox(northPlaza, 0.34, 0.035, 0.26, m.whitePlaster, -15.42, 0.805, -2.35);
  addBox(northPlaza, 0.44, 0.3, 0.04, m.darkMetal, -15.86, 0.96, -2.46);
  const [dwx0, dwz0] = localToWorldXZ(gate2X, gate2Z, gate2RotY, -16.22, -2.4);
  const [dwx1, dwz1] = localToWorldXZ(gate2X, gate2Z, gate2RotY, -14.98, -2.4);
  addWallSegment(dwx0, dwz0, dwx1, dwz1, 0.32, 0, 1.0, 'gate2_guard_desk');

  for (const [cx, cMat] of [
    [-14.6, chairRedMat],
    [-15.4, chairGreyMat],
  ] as const) {
    const ch = new THREE.Group();
    ch.position.set(cx, 0, -3.0);
    addBox(ch, 0.46, 0.06, 0.44, cMat, 0, 0.46, 0);
    addBox(ch, 0.46, 0.42, 0.06, cMat, 0, 0.7, -0.2);
    for (const lx of [-0.19, 0.19]) {
      for (const lz of [-0.18, 0.18]) {
        addCyl(ch, 0.02, 0.02, 0.44, 6, m.darkMetal, lx, 0.22, lz);
      }
    }
    northPlaza.add(ch);
  }

  // Pink-terracotta square walkway paver strip bordered by crisp yellow paver bands (width 5.6m, length 14.0m, z ∈ [-14, 0], top y = 0.025)
  addBox(northPlaza, 4.8, 0.03, 14.0, terracottaWalkMat, -18.3, 0.01, -7.0, false, true);
  addBox(northPlaza, 0.4, 0.032, 14.0, yellowBorderMat, -20.9, 0.011, -7.0, false, true);
  addBox(northPlaza, 0.4, 0.032, 14.0, yellowBorderMat, -15.7, 0.011, -7.0, false, true);
  addBox(northPlaza, 5.6, 0.032, 0.4, yellowBorderMat, -18.3, 0.011, -13.8, false, true);

  // 2. Mustard-Ochre Security Guard House (local x ∈ [-22.4, -27.2], z ∈ [-2.2, 2.2], height 3.6m)
  addBox(northPlaza, 4.8, 3.34, 4.4, m.sandstone, -24.8, 1.67, 0, true, true);
  addBox(northPlaza, 4.96, 0.46, 4.56, m.sandstoneDark, -24.8, 0.23, 0, false, true);
  addBox(northPlaza, 4.94, 0.18, 4.54, m.sandstoneDark, -24.8, 3.24, 0);
  addBox(northPlaza, 5.18, 0.26, 4.78, m.whitePlaster, -24.8, 3.47, 0, true, true);

  // Wide recessed dark horizontal tinted glass window facing inside (-Z, y = 1.65, width = 3.6m, height = 1.05m)
  addBox(northPlaza, 3.76, 1.18, 0.14, m.darkMetal, -24.8, 1.65, -2.18);
  addBox(northPlaza, 3.6, 1.05, 0.08, guardGlassMat, -24.8, 1.65, -2.23);
  addBox(northPlaza, 0.07, 1.08, 0.12, m.darkMetal, -26.0, 1.65, -2.25);
  addBox(northPlaza, 0.07, 1.08, 0.12, m.darkMetal, -23.6, 1.65, -2.25);
  addBox(northPlaza, 3.92, 0.1, 0.26, m.whitePlaster, -24.8, 1.07, -2.26);
  addBox(northPlaza, 3.96, 0.12, 0.34, m.whitePlaster, -24.8, 2.23, -2.28);
  // Secondary roadside service window (+Z)
  addBox(northPlaza, 2.4, 0.9, 0.08, guardGlassMat, -24.8, 1.65, 2.22);
  addBox(northPlaza, 2.66, 0.1, 0.24, m.whitePlaster, -24.8, 1.18, 2.26);
  addBox(northPlaza, 2.66, 0.1, 0.24, m.whitePlaster, -24.8, 2.12, 2.26);

  // Brushed stainless-steel guardrail in front of guard house (z = -2.85, x ∈ [-26.8, -22.6])
  buildSteelHandrail(northPlaza, -26.8, 0, -2.85, -22.6, 0, -2.85, brushedSteel, 0.95, 4);

  // Trimmed dark-green hedge along inside apron (z = -4.2)
  addBox(northPlaza, 4.4, 0.24, 1.02, m.sandstoneDark, -24.75, 0.12, -4.2, false, true);
  addBox(northPlaza, 4.2, 0.86, 0.82, hedgeMat, -24.75, 0.62, -4.2, false, true);
  for (let hi = 0; hi < 5; hi++) {
    const puff = new THREE.Mesh(new THREE.DodecahedronGeometry(0.42, 1), hi % 2 === 0 ? hedgeMat : m.foliage);
    puff.position.set(-26.45 + hi * 0.85, 0.92, -4.2);
    puff.scale.set(1.15, 0.65, 0.88);
    northPlaza.add(puff);
  }

  // 2 tall date palms framing the North pedestrian plaza
  for (const [tx, tz, sc, ry, lbl] of [
    [-13.6, -4.6, 1.02, 0.6, 'gate2_palm_n_inner'],
    [-23.6, -4.4, 0.96, 2.1, 'gate2_palm_n_outer'],
  ] as const) {
    addCyl(northPlaza, 0.68, 0.76, 0.24, 14, m.sandstoneDark, tx, 0.12, tz, false, true);
    buildDatePalm(northPlaza, tx, 0.14, tz, sc, ry, m);
    const [pwx, pwz] = localToWorldXZ(gate2X, gate2Z, gate2RotY, tx, tz);
    addBoxCollider(pwx, 1.4, pwz, 0.72, 2.8, 0.72, lbl);
  }

  // Solid perimeter colliders sealing guard house [-22.4, -27.2] & short gap [-14.25, -13.0] to pier
  const [gh0x, gh0z] = localToWorldXZ(gate2X, gate2Z, gate2RotY, -27.2, 0);
  const [gh1x, gh1z] = localToWorldXZ(gate2X, gate2Z, gate2RotY, -22.4, 0);
  addWallSegment(gh0x, gh0z, gh1x, gh1z, 2.2, 0, 3.8, 'gate2_north_guard_house');
  const [ns0x, ns0z] = localToWorldXZ(gate2X, gate2Z, gate2RotY, -14.25, 0);
  const [ns1x, ns1z] = localToWorldXZ(gate2X, gate2Z, gate2RotY, -13.0, 0);
  addWallSegment(ns0x, ns0z, ns1x, ns1z, 0.42, 0, 3.8, 'gate2_north_seal');

  // Crisp white masonry header reading "MANIPAL UNIVERSITY JAIPUR" spanning cleanly between inner pillars
  addBox(g2, 8.2, 2.1, 2.85, m.whitePlaster, 0, 8.45, 0, true, true);
  addBox(g2, 8.6, 0.26, 3.1, m.sandstoneDark, 0, 9.6, 0);
  buildSignBoard(
    g2,
    'MANIPAL UNIVERSITY JAIPUR',
    'GATE NO. 2  •  MAIN ACADEMIC ENTRY',
    0,
    8.45,
    1.52,
    7.6,
    1.62,
    0,
    { bg: '#f6f3ee', fg: '#2b1810', accent: '#c95c1e', border: true },
    m,
    0.1
  );
  buildSignBoard(
    g2,
    'MANIPAL UNIVERSITY JAIPUR',
    'GATE NO. 2  •  MAIN ACADEMIC ENTRY',
    0,
    8.45,
    -1.52,
    7.6,
    1.62,
    Math.PI,
    { bg: '#f6f3ee', fg: '#2b1810', accent: '#c95c1e', border: true },
    m,
    0.1
  );

  // Left (North, -8.4) wide vehicle entry & Right (South, +8.4) wide vehicle exit (each 6.6m clear width!)
  const g2Pivots: Array<{ group: THREE.Group; sign: 1 | -1 }> = [];
  const laneSpecs: Array<{ label: string; sub: string; centerX: number; hingeX: number; swingAngle: number; boomX: number; boomZ: number; boomDir: 1 | -1; sign: 1 | -1 }> = [
    { label: 'ENTRY', sub: 'IN', centerX: -8.4, hingeX: -11.6, swingAngle: 1.46, boomX: -5.25, boomZ: 1.75, boomDir: -1, sign: -1 },
    { label: 'EXIT', sub: 'OUT', centerX: 8.4, hingeX: 11.6, swingAngle: Math.PI - 1.46, boomX: 5.25, boomZ: -1.75, boomDir: 1, sign: 1 },
  ];
  for (const lane of laneSpecs) {
    // Swung-open black-gold spear iron gate (leaves full 6.6m drive lane open!)
    const hinge = new THREE.Group();
    hinge.position.set(lane.hingeX, 0, 0);
    hinge.rotation.y = lane.swingAngle;
    buildWroughtIronGateLeaf(hinge, 5.4, 4.1, m);
    g2.add(hinge);

    // Compact lane plaque mounted neatly above vehicle bay on adjacent pillar edge
    buildSignBoard(
      g2,
      lane.label,
      lane.sub,
      lane.centerX > 0 ? 13.0 : -13.0,
      4.5,
      1.48,
      1.9,
      0.72,
      0,
      { bg: lane.label === 'ENTRY' ? '#14532d' : '#7f1d1d', fg: '#ffffff', accent: '#facc15', border: true },
      m,
      0.22
    );

    // Animated red-and-white boom barrier
    addBox(g2, 0.5, 1.2, 0.5, housingMat, lane.boomX, 0.6, lane.boomZ);
    const pivot = new THREE.Group();
    pivot.position.set(lane.boomX + lane.boomDir * 0.22, 1.04, lane.boomZ);
    addBox(pivot, 5.6, 0.13, 0.08, boomMat, lane.boomDir * 2.8, 0, 0);
    g2.add(pivot);
    g2Pivots.push({ group: pivot, sign: lane.sign });
  }
  boomRigs.push({ centerX: gate2X, centerZ: gate2Z, pivots: g2Pivots, angle: 0 });

  // Solid ochre masonry + black wrought-iron South wing fence only (North replaced by pedestrian plaza & guard house!)
  {
    const side = 1 as const;
    const startX = side * 14.3;
    const endX = side * 16.8;
    const span = Math.abs(endX - startX);
    const midX = (startX + endX) * 0.5;
    addBox(g2, span, 1.25, 0.85, m.sandstone, midX, 0.625, 0, false, true);
    addBox(g2, span + 0.12, 0.2, 1.08, m.whitePlaster, midX, 1.32, 0);
    addBox(g2, span, 0.12, 0.12, m.darkMetal, midX, 2.72, 0);
    const barN = Math.max(4, Math.floor(span / 0.38));
    for (let b = 0; b <= barN; b++) {
      const bx = startX + side * (b / barN) * span;
      addBox(g2, 0.06, 1.5, 0.06, m.darkMetal, bx, 2.1, 0);
      const spear = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.28, 6), m.gold);
      spear.position.set(bx, 2.98, 0);
      g2.add(spear);
    }
    const [w0x, w0z] = localToWorldXZ(gate2X, gate2Z, gate2RotY, startX, 0);
    const [w1x, w1z] = localToWorldXZ(gate2X, gate2Z, gate2RotY, endX, 0);
    addWallSegment(w0x, w0z, w1x, w1z, 0.55, 0, 3.2, 'gate2_wing_fence_s');
  }

  // Yellow roadside barricade ("MANIPAL UNIVERSITY JAIPUR WELCOMES YOU") + crisp white "NO PARKING / NO HALT ZONE"
  // positioned cleanly outside the new North guard house (x = -24.2, z = +3.8) — 100% clear of all 6 pedestrian lanes!
  const barX = -24.2;
  const barZ = 3.8;
  const barYaw = 0.14;
  const barGroup = new THREE.Group();
  barGroup.position.set(barX, 0, barZ);
  barGroup.rotation.y = barYaw;
  addBox(barGroup, 3.5, 1.06, 0.14, yellowBarricadeMat, 0, 0.72, 0);
  addBox(barGroup, 0.12, 0.45, 0.62, m.darkMetal, -1.45, 0.225, 0);
  addBox(barGroup, 0.12, 0.45, 0.62, m.darkMetal, 1.45, 0.225, 0);
  buildBlockFasciaText(barGroup, 'MANIPAL UNIVERSITY JAIPUR WELCOMES YOU', 0, 0.74, 0.085, 3.36, 0.62, 0, '#141414');
  buildBlockFasciaText(barGroup, 'MANIPAL UNIVERSITY JAIPUR WELCOMES YOU', 0, 0.74, -0.085, 3.36, 0.62, Math.PI, '#141414');
  g2.add(barGroup);
  const [barL0x, barL0z] = localToWorldXZ(barX, barZ, barYaw, -1.75, 0);
  const [barL1x, barL1z] = localToWorldXZ(barX, barZ, barYaw, 1.75, 0);
  const [barW0x, barW0z] = localToWorldXZ(gate2X, gate2Z, gate2RotY, barL0x, barL0z);
  const [barW1x, barW1z] = localToWorldXZ(gate2X, gate2Z, gate2RotY, barL1x, barL1z);
  addWallSegment(barW0x, barW0z, barW1x, barW1z, 0.34, 0, 1.4, 'gate2_yellow_barricade');

  const noParkGroup = new THREE.Group();
  noParkGroup.position.set(-26.8, 0, 3.2);
  noParkGroup.rotation.y = 0.14;
  addCyl(noParkGroup, 0.045, 0.055, 2.25, 8, m.darkMetal, 0, 1.125, 0);
  addBox(noParkGroup, 1.75, 0.96, 0.08, m.whitePlaster, 0, 1.92, 0);
  addBox(noParkGroup, 1.84, 1.05, 0.05, m.darkMetal, 0, 1.92, -0.02);
  buildBlockFasciaText(noParkGroup, 'NO PARKING / NO HALT ZONE', 0, 1.92, 0.055, 1.66, 0.68, 0, '#b91c1c');
  buildBlockFasciaText(noParkGroup, 'NO PARKING / NO HALT ZONE', 0, 1.92, -0.055, 1.66, 0.68, Math.PI, '#b91c1c');
  g2.add(noParkGroup);

  // --- B. COLOSSAL DOME SOUTH PORTICO ↔ CONCENTRIC FLAG PLAZA (r=15m) ↔ TRIPLE-ARCH VIP GATE 1 (step_689_shot_2.png) ---
  const porticoX = 103.5;
  const porticoZ = 182.0;
  const porticoRotY = 0.34;
  const porticoGroup = new THREE.Group();
  porticoGroup.name = 'dome_south_colossal_portico';
  porticoGroup.position.set(porticoX, 0, porticoZ);
  porticoGroup.rotation.y = porticoRotY;
  root.add(porticoGroup);

  // Ground apron in light gray-cream stone framed by bold terracotta-red border
  addBox(porticoGroup, 26.8, 0.14, 9.2, m.sandstoneDark, 0, 0.07, 2.2, false, true);
  addBox(porticoGroup, 25.0, 0.15, 7.8, m.concrete, 0, 0.08, 2.1, false, true);

  // SIX colossal cream-sandstone hexastyle columns (clear 5.2m center axis opening!) + entablature portico
  const porticoColXs = [-10.8, -7.2, -3.6, 3.6, 7.2, 10.8] as const;
  for (let pci = 0; pci < porticoColXs.length; pci++) {
    const cx = porticoColXs[pci];
    const cz = 4.2;
    addBox(porticoGroup, 2.22, 0.82, 2.22, m.sandstoneDark, cx, 0.41, cz, true, true);
    addBox(porticoGroup, 1.98, 0.24, 1.98, m.whitePlaster, cx, 0.94, cz);
    addCyl(porticoGroup, 0.92, 1.04, 0.3, 18, m.sandstoneLight, cx, 1.21, cz);
    addCyl(porticoGroup, 0.8, 0.84, 13.2, 22, m.sandstoneLight, cx, 7.95, cz, true, true);
    addCyl(porticoGroup, 1.12, 0.84, 0.48, 20, m.whitePlaster, cx, 14.68, cz);
    addBox(porticoGroup, 2.18, 0.44, 2.18, m.whitePlaster, cx, 15.08, cz);

    const [cwx, cwz] = localToWorldXZ(porticoX, porticoZ, porticoRotY, cx, cz);
    addBoxCollider(cwx, 7.5, cwz, 2.0, 15.0, 2.0, `dome_portico_col_${pci}`);
  }

  // Grand entablature canopy tying the 6 colossal columns back into the raised Dome upper facade (16.6m)
  addBox(porticoGroup, 25.4, 1.55, 7.6, m.sandstoneLight, 0, 15.95, 2.2, true, true);
  addBox(porticoGroup, 26.1, 0.32, 8.2, m.sandstoneDark, 0, 16.82, 2.25);
  addBox(porticoGroup, 25.8, 0.26, 7.9, m.whitePlaster, 0, 15.22, 2.22);
  buildSignBoard(
    porticoGroup,
    'MANIPAL UNIVERSITY JAIPUR',
    'ADMINISTRATIVE BLOCK  •  CENTRAL LIBRARY',
    0,
    15.98,
    6.08,
    15.2,
    1.28,
    0,
    { bg: '#201512', fg: '#fff3d6', accent: '#f0b14d', border: true },
    m,
    0.26
  );

  // Classical portico attic wall framing prominent crimson-and-gold MUJ crest emblem
  addBox(porticoGroup, 9.6, 3.4, 1.2, m.sandstoneLight, 0, 18.62, 5.4, false, true);
  addBox(porticoGroup, 10.1, 0.26, 1.45, m.sandstoneDark, 0, 20.42, 5.45);
  addBox(porticoGroup, 10.0, 0.18, 1.38, m.whitePlaster, 0, 20.18, 5.44);
  const crestMat = new THREE.MeshStandardMaterial({
    map: createMujCrestTexture(),
    roughness: 0.32,
    metalness: 0.35,
    transparent: true,
    alphaTest: 0.1,
  });
  addCyl(porticoGroup, 1.62, 1.62, 0.14, 32, m.gold, 0, 18.65, 6.02).rotation.x = Math.PI / 2;
  const crestDisc = new THREE.Mesh(new THREE.CircleGeometry(1.54, 32), crestMat);
  crestDisc.position.set(0, 18.65, 6.1);
  porticoGroup.add(crestDisc);

  // Concentric gray-and-terracotta stone circular Flag Plaza (r = 15m) straight on the Dome Portico ↔ VIP Gate 1 sightline!
  // Unified straight ceremonial axis rotY = 0.34 matching porticoRotY!
  const flagPlazaX = 114.67;
  const flagPlazaZ = 213.58;
  const axisRotY = 0.34;
  const flagPlaza = new THREE.Group();
  flagPlaza.name = 'vip_flag_plaza_circle';
  flagPlaza.position.set(flagPlazaX, 0, flagPlazaZ);
  root.add(flagPlaza);

  const ringSpecs: Array<{ rIn: number; rOut: number; mat: THREE.Material; y: number }> = [
    { rIn: 14.3, rOut: 15.2, mat: m.sandstoneDark, y: 0.055 },
    { rIn: 12.2, rOut: 14.3, mat: m.concrete, y: 0.05 },
    { rIn: 9.8, rOut: 12.2, mat: m.sandstoneDark, y: 0.052 },
    { rIn: 6.8, rOut: 9.8, mat: m.concrete, y: 0.05 },
    { rIn: 4.9, rOut: 6.8, mat: m.sandstoneDark, y: 0.054 },
    { rIn: 3.1, rOut: 4.9, mat: m.paver, y: 0.052 },
  ];
  for (const rs of ringSpecs) {
    const rGeo = new THREE.RingGeometry(rs.rIn, rs.rOut, 48);
    rGeo.rotateX(-Math.PI / 2);
    const rMesh = new THREE.Mesh(rGeo, rs.mat);
    rMesh.position.y = rs.y;
    rMesh.receiveShadow = true;
    flagPlaza.add(rMesh);
  }
  // Subtle raised outer curb rim
  addCyl(flagPlaza, 15.35, 15.45, 0.08, 48, m.concrete, 0, 0.02, 0, false, true);

  // 4 dark forest-green (0x1b4332) twin-globe vintage lamp posts around concentric Flag Plaza rim
  const forestGreenLampMat = new THREE.MeshStandardMaterial({ color: 0x1b4332, roughness: 0.36, metalness: 0.58 });
  for (let li = 0; li < 4; li++) {
    const a = Math.PI * 0.25 + li * Math.PI * 0.5;
    const lx = Math.cos(a) * 14.8;
    const lz = Math.sin(a) * 14.8;
    buildVintageTwinLamp(flagPlaza, lx, 0.04, lz, -a + Math.PI * 0.5, forestGreenLampMat, m);
    addBoxCollider(flagPlazaX + lx, 1.4, flagPlazaZ + lz, 0.55, 2.8, 0.55, `vip_plaza_lamp_${li}`);
  }

  // Central circular stone planter + tall Indian National Flagpole + 4 framing royal date palms!
  addCyl(flagPlaza, 3.25, 3.45, 0.68, 32, m.sandstoneLight, 0, 0.34, 0, false, true);
  addCyl(flagPlaza, 3.38, 3.42, 0.14, 32, m.sandstoneDark, 0, 0.68, 0, false, true);
  addCyl(flagPlaza, 2.75, 2.85, 0.16, 28, m.grass, 0, 0.72, 0, false, true);
  for (let pi = 0; pi < 4; pi++) {
    const a = 0.4 + pi * Math.PI * 0.5;
    buildDatePalm(
      flagPlaza,
      Math.cos(a) * 2.15,
      0.74,
      Math.sin(a) * 2.15,
      0.72 + (pi % 2) * 0.08,
      -a,
      m,
      -0.08
    );
  }
  buildFlagpole(flagPlaza, flags, 0, 0.72, 0, 22.0, createIndianFlagTexture(), 0.2, m, 6.8, 4.4);
  addBoxCollider(flagPlazaX, 1.1, flagPlazaZ, 6.2, 2.2, 6.2, 'vip_flag_planter');

  // Axial ceremonial gray-and-terracotta stone promenade linking Dome Portico ↔ Flag Plaza ↔ VIP Gate 1
  const axisGroup = new THREE.Group();
  axisGroup.position.set(flagPlazaX, 0, flagPlazaZ);
  axisGroup.rotation.y = axisRotY;
  root.add(axisGroup);

  const promSegs: Array<{ zCenter: number; len: number }> = [
    { zCenter: -21.5, len: 13.0 }, // Dome Portico apron -> North edge of Flag Plaza circle
    { zCenter: 26.5, len: 23.0 },  // South edge of Flag Plaza circle cleanly through VIP Gate 1 to SE Highway
  ];
  for (const ps of promSegs) {
    addBox(axisGroup, 9.6, 0.07, ps.len, m.concrete, 0, 0.035, ps.zCenter, false, true);
    addBox(axisGroup, 0.78, 0.09, ps.len, m.sandstoneDark, -5.19, 0.045, ps.zCenter, false, true);
    addBox(axisGroup, 0.78, 0.09, ps.len, m.sandstoneDark, 5.19, 0.045, ps.zCenter, false, true);
  }

  // 12 Instanced Royal Palms flanking the Flag Plaza & axial promenade (zero sightline blocking!)
  const royalPalmLocal: Array<[number, number, number]> = [
    [-8.4, -25.2, 1.0],
    [8.4, -25.2, 1.06],
    [-8.4, -19.8, 0.96],
    [8.4, -19.8, 1.02],
    [-12.8, -10.2, 1.08],
    [12.8, -10.2, 1.04],
    [-16.6, 0.0, 1.12],
    [16.6, 0.0, 1.08],
    [-12.8, 10.2, 1.0],
    [12.8, 10.2, 0.96],
    [-8.4, 17.6, 1.02],
    [8.4, 17.6, 0.98],
  ];
  const rPalmTrunkMat = new THREE.MeshStandardMaterial({ color: 0xa69f96, roughness: 0.9 });
  const rPalmTrunkInst = new THREE.InstancedMesh(createRoyalPalmTrunkGeometry(), rPalmTrunkMat, royalPalmLocal.length);
  const rPalmCrownInst = new THREE.InstancedMesh(createRoyalPalmCrownGeometry(), m.foliage, royalPalmLocal.length);
  rPalmTrunkInst.castShadow = false;
  rPalmTrunkInst.receiveShadow = true;
  rPalmCrownInst.castShadow = false;
  rPalmCrownInst.receiveShadow = true;
  const palmDummy = new THREE.Object3D();
  for (let i = 0; i < royalPalmLocal.length; i++) {
    const [plx, plz, sc] = royalPalmLocal[i];
    palmDummy.position.set(plx, 0.35, plz);
    palmDummy.rotation.set(0, i * 1.13, 0);
    palmDummy.scale.set(sc, sc, sc);
    palmDummy.updateMatrix();
    rPalmTrunkInst.setMatrixAt(i, palmDummy.matrix);
    rPalmCrownInst.setMatrixAt(i, palmDummy.matrix);

    addCyl(axisGroup, 1.08, 1.18, 0.42, 16, m.sandstoneDark, plx, 0.21, plz, false, true);
    addCyl(axisGroup, 0.92, 0.96, 0.46, 14, m.grass, plx, 0.23, plz, false, true);
    const [pwx, pwz] = localToWorldXZ(flagPlazaX, flagPlazaZ, axisRotY, plx, plz);
    addBoxCollider(pwx, 1.2, pwz, 1.4, 2.4, 1.4, `royal_palm_${i}`);
  }
  rPalmTrunkInst.instanceMatrix.needsUpdate = true;
  rPalmCrownInst.instanceMatrix.needsUpdate = true;
  axisGroup.add(rPalmTrunkInst, rPalmCrownInst);

  // --- C. TRIPLE-ARCH OCHRE-AND-WHITE-CHHATRI VIP GATE 1 aligned squarely along Dome South axis (rotY = 0.34) ---
  const vipX = 123.01;
  const vipZ = 237.15;
  const vipRotY = 0.34;
  const vipArchFrame = new THREE.Group();
  vipArchFrame.name = 'vip_gate_1_triple_arch';
  vipArchFrame.position.set(vipX, 0, vipZ);
  vipArchFrame.rotation.y = vipRotY;
  root.add(vipArchFrame);

  // 4 tall mustard-ochre masonry piers with WHITE chhatri cupolas framing the triple-arch portal!
  const vipPierXs = [-13.0, -5.0, 5.0, 13.0];
  for (let i = 0; i < vipPierXs.length; i++) {
    const px = vipPierXs[i];
    const isCenter = i === 1 || i === 2;
    const ph = isCenter ? 9.6 : 8.2;
    addBox(vipArchFrame, 2.6, ph, 2.6, m.sandstone, px, ph * 0.5, 0, true, true);
    addBox(vipArchFrame, 3.05, 0.9, 3.05, m.sandstoneDark, px, 0.45, 0);
    addBox(vipArchFrame, 2.88, 0.24, 2.88, m.whitePlaster, px, 3.6, 0);
    addBox(vipArchFrame, 2.95, 0.22, 2.95, m.sandstoneDark, px, ph - 0.32, 0);
    addBox(vipArchFrame, 3.16, 0.34, 3.16, m.whitePlaster, px, ph + 0.04, 0);
    buildWhiteChhatri(vipArchFrame, px, ph + 0.2, 0, isCenter ? 0.98 : 0.82, m, false);

    const [pwx, pwz] = localToWorldXZ(vipX, vipZ, vipRotY, px, 0);
    addBoxCollider(pwx, ph * 0.5, pwz, 2.8, ph + 0.4, 2.8, `vip_pier_${i}`);
  }

  // Grand central VIP arch (7.4m clear span) + white masonry header reading "MANIPAL UNIVERSITY JAIPUR"
  const vipCenterArch = new THREE.Mesh(
    createArchSpandrelGeometry(7.4, 4.4, 6.6, 1.0, 4.1, 2.2),
    m.sandstone
  );
  vipCenterArch.position.set(0, 3.6, 0);
  vipArchFrame.add(vipCenterArch);
  addBox(vipArchFrame, 10.6, 2.1, 2.9, m.whitePlaster, 0, 8.95, 0, true, true);
  addBox(vipArchFrame, 11.1, 0.28, 3.15, m.sandstoneDark, 0, 10.12, 0);
  buildSignBoard(
    vipArchFrame,
    'MANIPAL UNIVERSITY JAIPUR',
    'VIP GATE  •  GATE NO. 1',
    0,
    8.95,
    1.54,
    9.4,
    1.55,
    0,
    { bg: '#f6f3ee', fg: '#2b1810', accent: '#c95c1e', border: true },
    m,
    0.1
  );
  buildSignBoard(
    vipArchFrame,
    'MANIPAL UNIVERSITY JAIPUR',
    'VIP GATE  •  GATE NO. 1',
    0,
    8.95,
    -1.54,
    9.4,
    1.55,
    Math.PI,
    { bg: '#f6f3ee', fg: '#2b1810', accent: '#c95c1e', border: true },
    m,
    0.1
  );

  // Two side arched portals (each 5.4m clear span) with swung-open black-gold wrought-iron gates
  for (const side of [-1, 1] as const) {
    const archX = side * 9.0;
    const sideArch = new THREE.Mesh(
      createArchSpandrelGeometry(5.4, 3.8, 4.6, 0.8, 3.0, 2.0),
      m.sandstone
    );
    sideArch.position.set(archX, 3.6, 0);
    vipArchFrame.add(sideArch);
    addBox(vipArchFrame, 6.0, 0.8, 2.35, m.whitePlaster, archX, 7.65, 0);
    addBox(vipArchFrame, 6.3, 0.22, 2.55, m.sandstoneDark, archX, 8.15, 0);

    const hinge = new THREE.Group();
    hinge.position.set(side * 11.55, 0, 0);
    hinge.rotation.y = side < 0 ? 1.45 : Math.PI - 1.45;
    buildWroughtIronGateLeaf(hinge, 4.4, 3.7, m);
    vipArchFrame.add(hinge);

    // Radiating ochre masonry + wrought-iron wing walls terminating flush at SE fence (East) & South boundary (West)
    const wStart = side * 14.3;
    const wEnd = side > 0 ? 18.07 : -26.0;
    const wSpan = Math.abs(wEnd - wStart);
    const wMid = (wStart + wEnd) * 0.5;
    addBox(vipArchFrame, wSpan, 1.35, 0.85, m.sandstone, wMid, 0.675, 0);
    addBox(vipArchFrame, wSpan + 0.14, 0.22, 1.08, m.whitePlaster, wMid, 1.44, 0);
    addBox(vipArchFrame, wSpan, 0.12, 0.12, m.darkMetal, wMid, 2.82, 0);
    const barCount = Math.floor(wSpan / 0.55);
    for (let b = 0; b <= barCount; b++) {
      const bx = wStart + side * (b / barCount) * wSpan;
      addBox(vipArchFrame, 0.06, 1.5, 0.06, m.darkMetal, bx, 2.18, 0);
    }
    const [w0x, w0z] = localToWorldXZ(vipX, vipZ, vipRotY, wStart, 0);
    const [w1x, w1z] = localToWorldXZ(vipX, vipZ, vipRotY, wEnd, 0);
    addWallSegment(w0x, w0z, w1x, w1z, 0.55, 0, 3.2, `vip_fence_${side < 0 ? 'w' : 'e'}`);
  }

  // Animated boom barriers flanking central VIP portal
  const vipPivots: Array<{ group: THREE.Group; sign: 1 | -1 }> = [];
  for (const side of [-1, 1] as const) {
    const bx = side * 3.65;
    const bz = side < 0 ? 3.8 : -3.8;
    addBox(vipArchFrame, 0.48, 1.18, 0.48, housingMat, bx, 0.59, bz);
    const pivot = new THREE.Group();
    pivot.position.set(bx - side * 0.2, 1.04, bz);
    addBox(pivot, 5.2, 0.12, 0.08, boomMat, -side * 2.6, 0, 0);
    vipArchFrame.add(pivot);
    vipPivots.push({ group: pivot, sign: side < 0 ? 1 : -1 });
  }
  boomRigs.push({ centerX: vipX, centerZ: vipZ, pivots: vipPivots, angle: 0 });

  // Secondary MUJ Saffron Flag on Grand Stairs Plaza (12, 0, 118)
  const plazaFlagGroup = new THREE.Group();
  plazaFlagGroup.name = 'grand_stairs_plaza_flag';
  plazaFlagGroup.position.set(12, 0, 118);
  root.add(plazaFlagGroup);
  addCyl(plazaFlagGroup, 4.6, 4.9, 0.18, 28, m.sandstoneLight, 0, 0.09, 0, false, true);
  addCyl(plazaFlagGroup, 3.8, 4.0, 0.22, 24, m.grass, 0, 0.22, 0, false, true);
  buildFlagpole(plazaFlagGroup, flags, 0, 0.3, 0, 15.8, createMujFlagTexture(), 1.8, m);
  addBoxCollider(12, 1.0, 118, 2.2, 2.0, 2.2, 'plaza_muj_flagpole');

  return {
    interactables,
    update(dt: number, elapsed: number, playerPos: { x: number; y: number; z: number }): void {
      // 1. Animate Gate 2 & VIP Gate 1 Boom Barriers smoothly within 16m
      const lerpF = Math.min(1, dt * 4.5);
      for (let i = 0; i < boomRigs.length; i++) {
        const rig = boomRigs[i];
        const dist = Math.hypot(playerPos.x - rig.centerX, playerPos.z - rig.centerZ);
        const target = dist < 16 ? (Math.PI * 78) / 180 : 0;
        rig.angle += (target - rig.angle) * lerpF;
        for (let p = 0; p < rig.pivots.length; p++) {
          const pv = rig.pivots[p];
          pv.group.rotation.z = pv.sign * rig.angle;
        }
      }

      // 2. Smoothly wave Indian National & MUJ flags
      for (let f = 0; f < flags.length; f++) {
        const fl = flags[f];
        const fp = fl.geo.attributes.position as THREE.BufferAttribute;
        for (let v = 0; v < fp.count; v++) {
          const bx = fl.baseX[v];
          const by = fl.baseY[v];
          const u = Math.max(0, (bx - 0.1) / fl.width);
          const wave =
            Math.sin(elapsed * 4.2 - u * 5.8 + fl.phaseOffset) * 0.28 * u +
            Math.cos(elapsed * 2.7 + by * 1.4 - u * 3.1) * 0.08 * u;
          fp.setZ(v, wave);
        }
        fp.needsUpdate = true;
        fl.geo.computeVertexNormals();
      }

      // 3. Subtle 3D printer nozzle motion in AB1 Maker Lab kiosk
      for (let n = 0; n < nozzles.length; n++) {
        const basePx = n === 0 ? -1.05 : 1.05;
        nozzles[n].position.x = basePx + Math.sin(elapsed * 2.8 + n * 2.1) * 0.14;
        nozzles[n].position.z = Math.cos(elapsed * 3.4 + n * 1.7) * 0.14;
      }
    },
  };
}
