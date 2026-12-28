import * as THREE from 'three';
import { addSolidPolygon, addWallSegment } from '@/engine/core/terrain';

export interface PolygonBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  width: number;
  depth: number;
  cx: number;
  cz: number;
}

export function pointInPolygon(x: number, z: number, poly: readonly [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const zi = poly[i][1];
    const xj = poly[j][0];
    const zj = poly[j][1];
    const intersect = zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function distToSegmentSq(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): number {
  const abx = bx - ax;
  const abz = bz - az;
  const lenSq = abx * abx + abz * abz;
  if (lenSq < 1e-6) {
    const dx = px - ax;
    const dz = pz - az;
    return dx * dx + dz * dz;
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / lenSq));
  const cx = ax + abx * t;
  const cz = az + abz * t;
  const dx = px - cx;
  const dz = pz - cz;
  return dx * dx + dz * dz;
}

export function polygonBounds(poly: readonly [number, number][]): PolygonBounds {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < poly.length; i++) {
    const [x, z] = poly[i];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return {
    minX,
    maxX,
    minZ,
    maxZ,
    width: maxX - minX,
    depth: maxZ - minZ,
    cx: (minX + maxX) * 0.5,
    cz: (minZ + maxZ) * 0.5,
  };
}

export function polygonSignedArea(poly: readonly [number, number][]): number {
  let area = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    area += a[0] * b[1] - b[0] * a[1];
  }
  return area * 0.5;
}

export function ensureWindingXZ(poly: readonly [number, number][]): [number, number][] {
  const copy: [number, number][] = poly.map(([x, z]) => [x, z]);
  if (polygonSignedArea(copy) < 0) {
    copy.reverse();
  }
  return copy;
}

export interface ExtrudePolygonOptions {
  baseY?: number;
  chajjaMat?: THREE.Material;
  parapetMat?: THREE.Material;
  plinthMat?: THREE.Material;
  plinthHeight?: number;
  floorCount?: number;
  chajjaOverhang?: number;
  castShadow?: boolean;
  receiveShadow?: boolean;
  uvScaleU?: number;
  uvScaleV?: number;
  skipWallIndices?: Set<number>;
  skipRoof?: boolean;
}

export function createExtrudedPolygonMesh(
  rawPoly: readonly [number, number][],
  height: number,
  wallMat: THREE.Material,
  roofMat: THREE.Material,
  options: ExtrudePolygonOptions = {}
): THREE.Group {
  const {
    baseY = 0,
    chajjaMat,
    parapetMat,
    plinthMat,
    plinthHeight = 0.65,
    floorCount = 0,
    chajjaOverhang = 0.65,
    castShadow = false,
    receiveShadow = true,
    uvScaleU = 14,
    uvScaleV = 7.5,
    skipWallIndices,
    skipRoof = false,
  } = options;

  const group = new THREE.Group();
  const poly = ensureWindingXZ(rawPoly);
  const n = poly.length;
  if (n < 3) return group;

  const positions: number[] = [];
  const uvs: number[] = [];
  let perim = 0;

  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (skipWallIndices?.has(i) || segLen < 0.05) {
      perim += segLen;
      continue;
    }

    const u0 = perim / uvScaleU;
    const u1 = (perim + segLen) / uvScaleU;
    const v0 = 0;
    const v1 = height / uvScaleV;

    const y0 = baseY;
    const y1 = baseY + height;

    positions.push(a[0], y0, a[1], b[0], y0, b[1], b[0], y1, b[1]);
    uvs.push(u0, v0, u1, v0, u1, v1);

    positions.push(a[0], y0, a[1], b[0], y1, b[1], a[0], y1, a[1]);
    uvs.push(u0, v0, u1, v1, u0, v1);

    perim += segLen;
  }

  const wallGeo = new THREE.BufferGeometry();
  wallGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  wallGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  wallGeo.computeVertexNormals();

  const wallMesh = new THREE.Mesh(wallGeo, wallMat);
  wallMesh.castShadow = castShadow;
  wallMesh.receiveShadow = receiveShadow;
  group.add(wallMesh);

  if (!skipRoof) {
    const shape = new THREE.Shape();
    shape.moveTo(poly[0][0], -poly[0][1]);
    for (let i = 1; i < n; i++) {
      shape.lineTo(poly[i][0], -poly[i][1]);
    }
    shape.closePath();

    const roofGeo = new THREE.ShapeGeometry(shape);
    roofGeo.rotateX(-Math.PI / 2);
    const roofMesh = new THREE.Mesh(roofGeo, roofMat);
    roofMesh.position.y = baseY + height + 0.02;
    roofMesh.receiveShadow = receiveShadow;
    group.add(roofMesh);
  }

  if (parapetMat || chajjaMat || plinthMat) {
    const addBand = (yLevel: number, bandH: number, thickness: number, mat: THREE.Material) => {
      const bandPos: number[] = [];
      for (let i = 0; i < n; i++) {
        if (skipWallIndices?.has(i)) continue;
        const a = poly[i];
        const b = poly[(i + 1) % n];
        const dx = b[0] - a[0];
        const dz = b[1] - a[1];
        const len = Math.hypot(dx, dz);
        if (len < 0.3) continue;
        const nx = dz / len;
        const nz = -dx / len;
        const ax = a[0] + nx * thickness;
        const az = a[1] + nz * thickness;
        const bx = b[0] + nx * thickness;
        const bz = b[1] + nz * thickness;
        const y0 = yLevel;
        const y1 = yLevel + bandH;

        bandPos.push(a[0], y1, a[1], b[0], y1, b[1], bx, y1, bz);
        bandPos.push(a[0], y1, a[1], bx, y1, bz, ax, y1, az);
        bandPos.push(a[0], y0, a[1], bx, y0, bz, b[0], y0, b[1]);
        bandPos.push(a[0], y0, a[1], ax, y0, az, bx, y0, bz);
        bandPos.push(ax, y0, az, bx, y0, bz, bx, y1, bz);
        bandPos.push(ax, y0, az, bx, y1, bz, ax, y1, az);
      }
      if (bandPos.length === 0) return;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(bandPos, 3));
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      group.add(mesh);
    };

    if (plinthMat) addBand(baseY, plinthHeight, 0.25, plinthMat);
    if (parapetMat) addBand(baseY + height, 0.95, 0.42, parapetMat);
    if (chajjaMat && floorCount > 1) {
      const fh = height / floorCount;
      for (let f = 1; f <= floorCount; f++) {
        addBand(baseY + f * fh - 0.18, 0.26, chajjaOverhang, chajjaMat);
      }
    }
  }

  return group;
}

/**
 * Mathematically solid polygon building collider — blocks ALL perimeter edges AND ejects
 * any interior point outward along the nearest edge normal. Zero pass-through!
 */
export function addPolygonCollider(
  poly: readonly [number, number][],
  minY: number,
  maxY: number,
  label = ''
): void {
  addSolidPolygon(poly, minY, maxY, label);
}

/**
 * Builds a thick physical 3D wall between world points (ax, az) -> (bx, bz)
 * AND automatically registers an impenetrable wall-segment collider for it.
 */
export function buildSolidWall(
  parent: THREE.Object3D,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  baseY: number,
  height: number,
  thickness: number,
  mat: THREE.Material,
  label = '',
  options: { castShadow?: boolean; receiveShadow?: boolean } = {}
): THREE.Mesh {
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(len, height, thickness), mat);
  mesh.position.set((ax + bx) * 0.5, baseY + height * 0.5, (az + bz) * 0.5);
  mesh.rotation.y = -Math.atan2(dz, dx);
  mesh.castShadow = options.castShadow ?? false;
  mesh.receiveShadow = options.receiveShadow ?? true;
  parent.add(mesh);

  addWallSegment(ax, az, bx, bz, thickness * 0.5, baseY, baseY + height, label);
  return mesh;
}

/**
 * Builds a thick solid wall split cleanly around a walkable doorway,
 * adding solid wall colliders on the left/right segments and leaving the doorway open.
 */
export function buildSolidWallWithDoorway(
  parent: THREE.Object3D,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  baseY: number,
  height: number,
  thickness: number,
  doorCenterRatio: number,
  doorWidth: number,
  doorHeight: number,
  wallMat: THREE.Material,
  frameMat: THREE.Material,
  label = ''
): void {
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz);
  if (len < doorWidth + 0.2) {
    // Wall too narrow for a doorway — frame overhead lintel only
    return;
  }
  const ux = dx / len;
  const uz = dz / len;
  const centerDist = Math.max(doorWidth * 0.5 + 0.1, Math.min(len - doorWidth * 0.5 - 0.1, len * doorCenterRatio));
  const dStart = centerDist - doorWidth * 0.5;
  const dEnd = centerDist + doorWidth * 0.5;

  const p1x = ax + ux * dStart;
  const p1z = az + uz * dStart;
  const p2x = ax + ux * dEnd;
  const p2z = az + uz * dEnd;

  // Left solid segment
  if (dStart > 0.1) {
    buildSolidWall(parent, ax, az, p1x, p1z, baseY, height, thickness, wallMat, label);
  }
  // Right solid segment
  if (len - dEnd > 0.1) {
    buildSolidWall(parent, p2x, p2z, bx, bz, baseY, height, thickness, wallMat, label);
  }

  // Overhead lintel above doorway (visual only — player head clears doorHeight)
  const lintelH = Math.max(0.1, height - doorHeight);
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(doorWidth, lintelH, thickness), wallMat);
  lintel.position.set((p1x + p2x) * 0.5, baseY + doorHeight + lintelH * 0.5, (p1z + p2z) * 0.5);
  lintel.rotation.y = -Math.atan2(dz, dx);
  lintel.receiveShadow = true;
  parent.add(lintel);

  // Door frame jambs & top casing
  const jambThick = thickness + 0.08;
  const jambW = 0.16;
  for (const [jx, jz] of [
    [p1x, p1z],
    [p2x, p2z],
  ]) {
    const jamb = new THREE.Mesh(new THREE.BoxGeometry(jambW, doorHeight, jambThick), frameMat);
    jamb.position.set(jx, baseY + doorHeight * 0.5, jz);
    jamb.rotation.y = -Math.atan2(dz, dx);
    parent.add(jamb);
  }
  const head = new THREE.Mesh(new THREE.BoxGeometry(doorWidth + jambW, 0.16, jambThick), frameMat);
  head.position.set((p1x + p2x) * 0.5, baseY + doorHeight, (p1z + p2z) * 0.5);
  head.rotation.y = -Math.atan2(dz, dx);
  parent.add(head);
}

export function createRibbonGeometry(
  points: readonly [number, number][],
  width: number,
  y: number
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const half = width * 0.5;
  let dist = 0;

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len < 0.1) continue;
    const nx = (-dz / len) * half;
    const nz = (dx / len) * half;

    const u0 = dist / 10;
    const u1 = (dist + len) / 10;

    positions.push(
      a[0] + nx, y, a[1] + nz,
      b[0] + nx, y, b[1] + nz,
      b[0] - nx, y, b[1] - nz
    );
    uvs.push(u0, 0, u1, 0, u1, 1);

    positions.push(
      a[0] + nx, y, a[1] + nz,
      b[0] - nx, y, b[1] - nz,
      a[0] - nx, y, a[1] - nz
    );
    uvs.push(u0, 0, u1, 1, u0, 1);

    dist += len;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}
