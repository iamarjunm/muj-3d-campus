import * as THREE from 'three';
import { getMaterials } from '@/engine/core/materials';
import {
  getAsphaltTexture,
  getGrassTexture,
  getPaverTexture,
  createSignTexture,
} from '@/engine/core/textures';
import {
  WORLD_BOUNDS,
  SUBWAY_START,
  SUBWAY_LEN,
  SUBWAY_UX,
  SUBWAY_UZ,
  STAIRS_LEN,
  projectOnSubway,
  projectOnStairs,
  addBoxCollider,
  addWallSegment,
} from '@/engine/core/terrain';
import {
  REAL_BUILDINGS,
  REAL_ROADS,
  REAL_PITCHES,
} from '@/engine/data/mujRealMap';
import {
  pointInPolygon,
  distToSegmentSq,
  polygonBounds,
  createRibbonGeometry,
  type PolygonBounds,
} from '@/engine/data/geometryHelpers';

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function mergeBufferGeometries(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  if (geos.length === 0) {
    return new THREE.BufferGeometry();
  }
  let totalVerts = 0;
  const nonIndexed = geos.map((g) => (g.index ? g.toNonIndexed() : g));

  for (const g of nonIndexed) {
    totalVerts += g.attributes.position.count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);

  let offset = 0;
  for (const g of nonIndexed) {
    const pos = g.attributes.position;
    let norm = g.attributes.normal;
    if (!norm) {
      g.computeVertexNormals();
      norm = g.attributes.normal;
    }
    const uv = g.attributes.uv;
    const count = pos.count;

    for (let i = 0; i < count; i++) {
      const pIdx = (offset + i) * 3;
      positions[pIdx] = pos.getX(i);
      positions[pIdx + 1] = pos.getY(i);
      positions[pIdx + 2] = pos.getZ(i);

      normals[pIdx] = norm.getX(i);
      normals[pIdx + 1] = norm.getY(i);
      normals[pIdx + 2] = norm.getZ(i);

      const uIdx = (offset + i) * 2;
      if (uv) {
        uvs[uIdx] = uv.getX(i);
        uvs[uIdx + 1] = uv.getY(i);
      }
    }
    offset += count;
  }

  for (let i = 0; i < geos.length; i++) {
    if (nonIndexed[i] !== geos[i]) nonIndexed[i].dispose();
    geos[i].dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return merged;
}

function subwayWorldPoint(s: number, t: number): [number, number] {
  return [
    SUBWAY_START[0] + s * SUBWAY_UX - t * SUBWAY_UZ,
    SUBWAY_START[1] + s * SUBWAY_UZ + t * SUBWAY_UX,
  ];
}

function isInsideSubwayRampCutout(x: number, z: number, pad = 0): boolean {
  const { s, t } = projectOnSubway(x, z);
  if (Math.abs(t) > 4.85 + pad) return false;
  return (s >= -pad && s <= 12 + pad) || (s >= 30 - pad && s <= SUBWAY_LEN + pad);
}

const SKIPPED_ROAD_IDS = new Set<number>([
  1154143679, // removed "Swimming pool road"
  1154143680, // dead service loop west of Blue Dove leading to removed pool
  1154145948, // 16m cross-stub clashing inside GHS central street median
  1154145949, // 15m cross-stub cutting through TEDx Chowk
  1164502067, // 16m cross-stub clashing inside GHS street
  1245026709, // diagonal connector replaced by Gate 2 <-> GHS forecourt apron
  1245026710, // short stub overlapping GHS gate south wing
  1244943100, // 5m stub path at GHS gate
  1245274146, // 3m stub path at GHS subway
  1245274147, // 5m stub path at GHS gate
]);

function getEffectiveRoadWidth(road: { id: number; width: number }): number {
  if (road.id === 758426673) return 16.5;
  if (road.id === 1154145951) return 6.2;
  return road.width;
}

// ---------------------------------------------------------------------------
// Precomputed spatial index for blazing-fast, zero-clip prop placement
// ---------------------------------------------------------------------------
interface CachedPoly {
  poly: readonly [number, number][];
  bounds: PolygonBounds;
}

interface CachedRoadSeg {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  halfW: number;
  kind: string;
}

interface SpatialIndex {
  buildings: CachedPoly[];
  pitches: CachedPoly[];
  roadSegs: CachedRoadSeg[];
}

function buildSpatialIndex(): SpatialIndex {
  const buildings: CachedPoly[] = REAL_BUILDINGS.map((b) => ({
    poly: b.polygon,
    bounds: polygonBounds(b.polygon),
  }));

  const pitches: CachedPoly[] = REAL_PITCHES.map((p) => ({
    poly: p.polygon,
    bounds: polygonBounds(p.polygon),
  }));

  const roadSegs: CachedRoadSeg[] = [];
  for (const road of REAL_ROADS) {
    if (SKIPPED_ROAD_IDS.has(road.id)) continue;
    const halfW = getEffectiveRoadWidth(road) * 0.5;
    for (let i = 0; i < road.points.length - 1; i++) {
      const a = road.points[i];
      const b = road.points[i + 1];
      roadSegs.push({
        ax: a[0],
        az: a[1],
        bx: b[0],
        bz: b[1],
        minX: Math.min(a[0], b[0]),
        maxX: Math.max(a[0], b[0]),
        minZ: Math.min(a[1], b[1]),
        maxZ: Math.max(a[1], b[1]),
        halfW,
        kind: road.kind,
      });
    }
  }

  return { buildings, pitches, roadSegs };
}

function minEdgeDistSq(x: number, z: number, poly: readonly [number, number][]): number {
  let best = Infinity;
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    const d = distToSegmentSq(x, z, a[0], a[1], b[0], b[1]);
    if (d < best) best = d;
  }
  return best;
}

function isClearOfStructures(
  idx: SpatialIndex,
  x: number,
  z: number,
  buildingPad = 4.6,
  pitchPad = 5.0
): boolean {
  // Keep inside campus boundary wall with comfortable margin
  if (
    x < WORLD_BOUNDS.minX + 6 ||
    x > WORLD_BOUNDS.maxX - 6 ||
    z < WORLD_BOUNDS.minZ + 6 ||
    z > WORLD_BOUNDS.maxZ - 6
  ) {
    return false;
  }

  // Real Cricket Ground + running track oval buffer
  if (Math.hypot(x + 84, z + 283) < 82) return false;

  // Subway axis & ramp approaches
  const sub = projectOnSubway(x, z);
  if (Math.abs(sub.t) < 12 && sub.s > -8 && sub.s < 50) return false;

  // Grand Staircase & extended rooftop footprint (prevents trees poking through rooftop concourse & Old Mess)
  const st = projectOnStairs(x, z);
  if (st.s > -10 && st.s < 84 && st.t > -24 && st.t < 28) return false;

  // I <3 Manipal Selfie Plaza
  if (Math.hypot(x + 26.8, z - 137.2) < 12) return false;

  // Oneiros Festival Stage & front plaza apron
  if (Math.hypot(x - 58, z - 92) < 22) return false;

  // Keep VIP Gate 1 <-> Flag Plaza <-> Dome sightline clear
  if (Math.hypot(x - 114.7, z - 213.6) < 18) return false;
  if (Math.hypot(x - 123, z - 237) < 16) return false;

  // Left of Main Gate 2
  if (x >= -130 && x <= -25 && z >= 152 && z <= 260) return false;
  if (x >= -130 && x <= -85 && z >= 118 && z <= 154) return false;

  // Right / East / SE of Dome Building
  if (x >= 115 && x <= 275 && z >= 65 && z <= 270) return false;

  // North / Right side of GHS beyond B8-B10
  if (x < -150 && z < 10) return false;

  // AB2 Dr. Ramdas Pai Amphitheatre courtyard
  if (Math.hypot(x - 114, z + 24) < 24) return false;

  // TEDx Chowk widened junction
  if (Math.hypot(x + 258, z - 224) < 18) return false;

  // New Knowledge Centre entrance plaza
  if (Math.hypot(x - 155, z - 66) < 14) return false;

  // Roadside Bus/Auto Waiting Shelter (-85, 218) & Food Trolli Dhaba (-128, 214)
  if (Math.hypot(x + 85, z - 218) < 9.5) return false;
  if (Math.hypot(x + 128, z - 214) < 9.5) return false;

  // MUJ Gate 2 <-> GHS Main Gate widened forecourt
  if (x >= -168 && x <= -96 && z >= 140 && z <= 198) return false;

  // Walk-in Interior Room Showcase Pavilions (with clearance margin)
  if (x >= -60 && x <= -28 && z >= 41 && z <= 67) return false; // AB1-101
  if (x >= -47 && x <= -17 && z >= -74 && z <= -50) return false; // LHC-LH1
  if (x >= -207 && x <= -177 && z >= 39 && z <= 73) return false; // GHS B2 Wing

  // Excluded sports & pool references removed — MUJ has no Ocean Hills pool
  if (x >= -316 && x <= -260 && z >= 338 && z <= 384) return false;

  // All REAL_BUILDINGS: strict polygon + edge clearance check
  const bPadSq = buildingPad * buildingPad;
  for (let i = 0; i < idx.buildings.length; i++) {
    const b = idx.buildings[i];
    if (
      x < b.bounds.minX - buildingPad ||
      x > b.bounds.maxX + buildingPad ||
      z < b.bounds.minZ - buildingPad ||
      z > b.bounds.maxZ + buildingPad
    ) {
      continue;
    }
    if (pointInPolygon(x, z, b.poly)) return false;
    if (minEdgeDistSq(x, z, b.poly) < bPadSq) return false;
  }

  // All REAL_PITCHES: strict polygon + edge clearance check
  const pPadSq = pitchPad * pitchPad;
  for (let i = 0; i < idx.pitches.length; i++) {
    const p = idx.pitches[i];
    if (
      x < p.bounds.minX - pitchPad ||
      x > p.bounds.maxX + pitchPad ||
      z < p.bounds.minZ - pitchPad ||
      z > p.bounds.maxZ + pitchPad
    ) {
      continue;
    }
    if (pointInPolygon(x, z, p.poly)) return false;
    if (minEdgeDistSq(x, z, p.poly) < pPadSq) return false;
  }

  return true;
}

function isClearOfRoads(idx: SpatialIndex, x: number, z: number, roadPad = 2.8): boolean {
  for (let i = 0; i < idx.roadSegs.length; i++) {
    const s = idx.roadSegs[i];
    const r = s.halfW + roadPad;
    if (x < s.minX - r || x > s.maxX + r || z < s.minZ - r || z > s.maxZ + r) {
      continue;
    }
    if (distToSegmentSq(x, z, s.ax, s.az, s.bx, s.bz) <= r * r) {
      return false;
    }
  }
  return true;
}

// ---------------------------------------------------------------------------
// Ground plane with exact angled Subway ramp cutouts + outer desert skirt
// ---------------------------------------------------------------------------
function buildGroundAndSubwayCutouts(root: THREE.Group): void {
  const grassMat = new THREE.MeshStandardMaterial({
    map: getGrassTexture(1, 1),
    roughness: 0.96,
    metalness: 0.0,
    color: 0xd8d3be,
  });

  // Main campus ground shape: x in [-520, 340], z in [-430, 500]
  // Note: rotateX(-PI/2) maps Shape (sx, sy) -> World (sx, 0, -sy)
  const groundShape = new THREE.Shape();
  groundShape.moveTo(-520, -500); // world z = 500
  groundShape.lineTo(340, -500);
  groundShape.lineTo(340, 430); // world z = -430
  groundShape.lineTo(-520, 430);
  groundShape.closePath();

  const addRampHole = (s0: number, s1: number, halfW: number): void => {
    const p0 = subwayWorldPoint(s0, -halfW);
    const p1 = subwayWorldPoint(s1, -halfW);
    const p2 = subwayWorldPoint(s1, halfW);
    const p3 = subwayWorldPoint(s0, halfW);
    const hole = new THREE.Path();
    hole.moveTo(p0[0], -p0[1]);
    hole.lineTo(p1[0], -p1[1]);
    hole.lineTo(p2[0], -p2[1]);
    hole.lineTo(p3[0], -p3[1]);
    hole.closePath();
    groundShape.holes.push(hole);
  };

  // Academic-side open-air ramp cutout: s in [0, 12], |t| <= 4.85
  addRampHole(0, 12, 4.85);
  // GHS-side open-air ramp cutout: s in [30, SUBWAY_LEN], |t| <= 4.85
  addRampHole(30, SUBWAY_LEN, 4.85);

  const groundGeo = new THREE.ShapeGeometry(groundShape);
  groundGeo.rotateX(-Math.PI / 2);
  const pos = groundGeo.attributes.position;
  const uv = groundGeo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, pos.getX(i) / 22, pos.getZ(i) / 22);
  }
  const ground = new THREE.Mesh(groundGeo, grassMat);
  ground.position.y = 0;
  ground.receiveShadow = true;
  ground.castShadow = false;
  root.add(ground);

  // Subtle green campus turf underlay inside the Cricket oval (just visual ground accent)
  const cricketOuter = new THREE.Mesh(
    new THREE.CircleGeometry(82, 48),
    new THREE.MeshStandardMaterial({
      map: getGrassTexture(8, 8),
      color: 0x8ebc72,
      roughness: 0.96,
    })
  );
  cricketOuter.rotation.x = -Math.PI / 2;
  cricketOuter.position.set(-84, 0.006, -283);
  cricketOuter.receiveShadow = true;
  root.add(cricketOuter);

  // Outer desert skirt reaching out to 1050m with exact rectangular hole matching the main campus ground
  // so it NEVER plugs the sunken Subway ramps or subterranean tunnel!
  const skirtShape = new THREE.Shape();
  skirtShape.moveTo(-1050, -1050);
  skirtShape.lineTo(1050, -1050);
  skirtShape.lineTo(1050, 1050);
  skirtShape.lineTo(-1050, 1050);
  skirtShape.closePath();
  const campusCut = new THREE.Path();
  campusCut.moveTo(-518, -498);
  campusCut.lineTo(-518, 428);
  campusCut.lineTo(338, 428);
  campusCut.lineTo(338, -498);
  campusCut.closePath();
  skirtShape.holes.push(campusCut);

  const skirtGeo = new THREE.ShapeGeometry(skirtShape);
  skirtGeo.rotateX(-Math.PI / 2);
  const skirtMat = new THREE.MeshStandardMaterial({
    color: 0xb98c6e,
    roughness: 0.98,
    metalness: 0.0,
  });
  const skirt = new THREE.Mesh(skirtGeo, skirtMat);
  skirt.position.set(0, -0.05, 0);
  skirt.receiveShadow = false;
  root.add(skirt);
}

// ---------------------------------------------------------------------------
// All 195 REAL_ROADS batched by material into just 5 crisp draw calls
// ---------------------------------------------------------------------------
function buildRealRoads(root: THREE.Group): void {
  const asphaltRoadMat = new THREE.MeshStandardMaterial({
    map: getAsphaltTexture(1, 1),
    roughness: 0.92,
    metalness: 0.04,
  });
  const asphaltServiceMat = new THREE.MeshStandardMaterial({
    map: getAsphaltTexture(1, 1),
    color: 0xc2c6cc,
    roughness: 0.94,
    metalness: 0.03,
  });
  const paverPedMat = new THREE.MeshStandardMaterial({
    map: getPaverTexture(1, 1),
    roughness: 0.88,
    metalness: 0.02,
  });
  const paverPathMat = new THREE.MeshStandardMaterial({
    map: getPaverTexture(1, 1),
    color: 0xe6d2bc,
    roughness: 0.9,
    metalness: 0.02,
  });
  const joggingClayMat = new THREE.MeshStandardMaterial({
    color: 0xb9563c,
    roughness: 0.92,
    metalness: 0.02,
  });

  const roadGeos: THREE.BufferGeometry[] = [];
  const serviceGeos: THREE.BufferGeometry[] = [];
  const pedGeos: THREE.BufferGeometry[] = [];
  const pathGeos: THREE.BufferGeometry[] = [];
  const jogGeos: THREE.BufferGeometry[] = [];

  for (const road of REAL_ROADS) {
    if (road.points.length < 2 || SKIPPED_ROAD_IDS.has(road.id)) continue;

    // Skip OSM steps at Grand Staircase & Subway Stairs so they don't Z-fight with real 3D stairs
    if (road.kind === 'steps') {
      const lowerName = road.name.toLowerCase();
      if (lowerName.includes('grand staircase') || lowerName.includes('subway stairs')) {
        continue;
      }
      const mid = road.points[Math.floor(road.points.length * 0.5)];
      const sub = projectOnSubway(mid[0], mid[1]);
      if (Math.abs(sub.t) < 8 && sub.s > -6 && sub.s < SUBWAY_LEN + 6) continue;
      const st = projectOnStairs(mid[0], mid[1]);
      if (Math.abs(st.t) < 26 && st.s > -6 && st.s < STAIRS_LEN + 6) continue;
    }

    // Clip out individual segments that pass directly over the open-air Subway ramp cutouts
    // while keeping solid road deck across s in [12, 30] above the tunnel!
    const isJogging = road.name.toLowerCase().includes('jogging');
    let y = 0.018;
    let target = pathGeos;
    if (isJogging) {
      y = 0.024;
      target = jogGeos;
    } else if (road.kind === 'road') {
      y = 0.03;
      target = roadGeos;
    } else if (road.kind === 'service') {
      y = 0.025;
      target = serviceGeos;
    } else if (road.kind === 'pedestrian') {
      y = 0.02;
      target = pedGeos;
    } else if (road.kind === 'steps') {
      y = 0.021;
      target = pedGeos;
    }

    const filteredRuns: [number, number][][] = [];
    let currentRun: [number, number][] = [road.points[0]];

    for (let i = 0; i < road.points.length - 1; i++) {
      const a = road.points[i];
      const b = road.points[i + 1];
      const mx = (a[0] + b[0]) * 0.5;
      const mz = (a[1] + b[1]) * 0.5;
      if (isInsideSubwayRampCutout(mx, mz, -0.4)) {
        if (currentRun.length >= 2) filteredRuns.push(currentRun);
        currentRun = [b];
      } else {
        currentRun.push(b);
      }
    }
    if (currentRun.length >= 2) filteredRuns.push(currentRun);

    for (const run of filteredRuns) {
      const geo = createRibbonGeometry(run, getEffectiveRoadWidth(road), y);
      if (geo.attributes.position && geo.attributes.position.count > 0) {
        target.push(geo);
      } else {
        geo.dispose();
      }
    }
  }

  // Wide paved connecting forecourt apron spanning smoothly from road 758426673 (z in [142, 194])
  // straight West into GHS Main Gate (-153.8, 159.4) and GHS Main Road entry (-149, 186.7)
  // (clear of Subway ramp cutouts at z in [100, 126]).
  const forecourtPts: readonly [number, number][] = [
    [-106, 142],
    [-165, 142],
    [-165, 196],
    [-100, 196],
  ];
  const forecourtShape = new THREE.Shape();
  forecourtShape.moveTo(forecourtPts[0][0], -forecourtPts[0][1]);
  for (let i = 1; i < forecourtPts.length; i++) {
    forecourtShape.lineTo(forecourtPts[i][0], -forecourtPts[i][1]);
  }
  forecourtShape.closePath();
  const forecourtGeo = new THREE.ShapeGeometry(forecourtShape);
  forecourtGeo.rotateX(-Math.PI / 2);
  const fPos = forecourtGeo.attributes.position;
  const fUv = forecourtGeo.attributes.uv;
  for (let i = 0; i < fPos.count; i++) {
    fUv.setXY(i, fPos.getX(i) / 10, fPos.getZ(i) / 10);
  }
  const forecourtMesh = new THREE.Mesh(forecourtGeo, asphaltServiceMat);
  forecourtMesh.name = 'ghs_gate2_forecourt_apron';
  forecourtMesh.position.y = 0.028;
  forecourtMesh.receiveShadow = true;
  forecourtMesh.castShadow = false;
  root.add(forecourtMesh);

  const addBatched = (geos: THREE.BufferGeometry[], mat: THREE.Material, name: string): void => {
    if (geos.length === 0) return;
    const mesh = new THREE.Mesh(mergeBufferGeometries(geos), mat);
    mesh.name = name;
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    root.add(mesh);
  };

  addBatched(roadGeos, asphaltRoadMat, 'osm_roads');
  addBatched(serviceGeos, asphaltServiceMat, 'osm_service_roads');
  addBatched(pedGeos, paverPedMat, 'osm_pedestrian_ways');
  addBatched(pathGeos, paverPathMat, 'osm_paths');
  addBatched(jogGeos, joggingClayMat, 'osm_jogging_track');
}

// ---------------------------------------------------------------------------
// Shared offset polyline & span helpers for roadside perimeter fences
// ---------------------------------------------------------------------------
type FenceSpan = [[number, number], [number, number]];

function buildMiterOffsetPolyline(
  points: readonly [number, number][],
  side: 1 | -1,
  dist: number
): [number, number][] {
  const n = points.length;
  if (n < 2) return [];
  const segNormals: [number, number][] = [];
  for (let i = 0; i < n - 1; i++) {
    const dx = points[i + 1][0] - points[i][0];
    const dz = points[i + 1][1] - points[i][1];
    const len = Math.hypot(dx, dz) || 1;
    // Going South -> North (dz < 0), right-hand (+East / +X) normal is (-dz/len, dx/len)
    segNormals.push([-dz / len, dx / len]);
  }
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    let nx = segNormals[0][0];
    let nz = segNormals[0][1];
    let miterScale = 1;
    if (i === n - 1) {
      nx = segNormals[n - 2][0];
      nz = segNormals[n - 2][1];
    } else if (i > 0) {
      const n0 = segNormals[i - 1];
      const n1 = segNormals[i];
      const bx = n0[0] + n1[0];
      const bz = n0[1] + n1[1];
      const bl = Math.hypot(bx, bz);
      if (bl < 1e-4) {
        nx = n0[0];
        nz = n0[1];
      } else {
        nx = bx / bl;
        nz = bz / bl;
        const dot = nx * n0[0] + nz * n0[1];
        miterScale = Math.min(1.5, 1 / Math.max(0.5, dot));
      }
    }
    out.push([
      points[i][0] + side * dist * miterScale * nx,
      points[i][1] + side * dist * miterScale * nz,
    ]);
  }
  return out;
}

function clipOffsetPolylineByZ(
  poly: readonly [number, number][],
  zMin: number,
  zMax: number,
  gaps: readonly [number, number][]
): FenceSpan[] {
  const sortedGaps = [...gaps].sort((a, b) => a[0] - b[0]);
  const keep: [number, number][] = [];
  let cursor = zMin;
  for (const [g0, g1] of sortedGaps) {
    if (g0 > cursor + 0.1) {
      keep.push([cursor, Math.min(g0, zMax)]);
    }
    cursor = Math.max(cursor, g1);
  }
  if (cursor < zMax - 0.1) {
    keep.push([cursor, zMax]);
  }

  const spans: FenceSpan[] = [];
  for (const [k0, k1] of keep) {
    for (let i = 0; i < poly.length - 1; i++) {
      const a = poly[i];
      const b = poly[i + 1];
      const p0 = a[1] <= b[1] ? a : b;
      const p1 = a[1] <= b[1] ? b : a;
      if (p1[1] < k0 || p0[1] > k1) continue;
      const dz = p1[1] - p0[1];
      if (Math.abs(dz) < 1e-5) {
        if (Math.hypot(p1[0] - p0[0], dz) > 0.25) {
          spans.push([[p0[0], p0[1]], [p1[0], p1[1]]]);
        }
        continue;
      }
      const c0: [number, number] =
        p0[1] < k0 ? [p0[0] + (p1[0] - p0[0]) * ((k0 - p0[1]) / dz), k0] : [p0[0], p0[1]];
      const c1: [number, number] =
        p1[1] > k1 ? [p0[0] + (p1[0] - p0[0]) * ((k1 - p0[1]) / dz), k1] : [p1[0], p1[1]];
      if (Math.hypot(c1[0] - c0[0], c1[1] - c0[1]) > 0.25) {
        spans.push([c0, c1]);
      }
    }
  }
  return spans;
}

function findSpanEndpointAtZ(
  spans: readonly FenceSpan[],
  targetZ: number,
  tol = 0.6
): [number, number] | null {
  let best: [number, number] | null = null;
  let bestDz = tol;
  for (const [a, b] of spans) {
    const da = Math.abs(a[1] - targetZ);
    if (da < bestDz) {
      bestDz = da;
      best = a;
    }
    const db = Math.abs(b[1] - targetZ);
    if (db < bestDz) {
      bestDz = db;
      best = b;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Perimeter Rajasthani sandstone boundary walls (WORLD_BOUNDS) + continuous
// wrought-iron & masonry roadside fences covering MUJ, GHS & SE boundary
// ---------------------------------------------------------------------------
function getOpenWallIntervals(
  isVertical: boolean,
  fixedCoord: number,
  rangeStart: number,
  rangeEnd: number,
  gapHalfWidth = 11
): Array<[number, number]> {
  const cuts: Array<[number, number]> = [];
  for (const road of REAL_ROADS) {
    if (road.kind !== 'road') continue;
    for (let i = 0; i < road.points.length - 1; i++) {
      const a = road.points[i];
      const b = road.points[i + 1];
      const v0 = isVertical ? a[0] : a[1];
      const v1 = isVertical ? b[0] : b[1];
      if ((v0 - fixedCoord) * (v1 - fixedCoord) <= 0 && Math.abs(v1 - v0) > 1e-4) {
        const t = (fixedCoord - v0) / (v1 - v0);
        const cross = isVertical
          ? a[1] + (b[1] - a[1]) * t
          : a[0] + (b[0] - a[0]) * t;
        if (cross >= rangeStart - gapHalfWidth && cross <= rangeEnd + gapHalfWidth) {
          cuts.push([cross - gapHalfWidth, cross + gapHalfWidth]);
        }
      }
    }
  }
  if (cuts.length === 0) return [[rangeStart, rangeEnd]];
  cuts.sort((a, b) => a[0] - b[0]);

  const merged: Array<[number, number]> = [];
  for (const [c0, c1] of cuts) {
    if (merged.length === 0 || c0 > merged[merged.length - 1][1]) {
      merged.push([c0, c1]);
    } else {
      merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], c1);
    }
  }

  const out: Array<[number, number]> = [];
  let cursor = rangeStart;
  for (const [c0, c1] of merged) {
    if (c0 > cursor + 4) {
      out.push([cursor, Math.min(rangeEnd, c0)]);
    }
    cursor = Math.max(cursor, c1);
  }
  if (cursor < rangeEnd - 4) {
    out.push([cursor, rangeEnd]);
  }
  return out;
}

function createBatchedInstancedMesh(
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  matrices: readonly THREE.Matrix4[],
  receiveShadow: boolean,
  name: string
): THREE.InstancedMesh {
  const inst = new THREE.InstancedMesh(geo, mat, matrices.length);
  inst.name = name;
  inst.receiveShadow = receiveShadow;
  inst.castShadow = false;
  for (let i = 0; i < matrices.length; i++) {
    inst.setMatrixAt(i, matrices[i]);
  }
  inst.instanceMatrix.needsUpdate = true;
  return inst;
}

function buildPerimeterWalls(root: THREE.Group): FenceSpan[] {
  const m = getMaterials();
  const wallH = 3.2;
  const wallT = 0.7;

  // Batched pilasters every 10m across all outer WORLD_BOUNDS masonry walls
  const outerPilasterMatrices: THREE.Matrix4[] = [];
  const outerCollarMatrices: THREE.Matrix4[] = [];
  const outerCapMatrices: THREE.Matrix4[] = [];
  const tmpObj = new THREE.Object3D();

  const buildOuterMasonrySpan = (
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number,
    label: string
  ): void => {
    const sx = maxX - minX;
    const sz = maxZ - minZ;
    if (sx < 1 && sz < 1) return;
    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    const horiz = sx >= sz;

    // Dark terracotta masonry base plinth
    const plinth = new THREE.Mesh(
      new THREE.BoxGeometry(sx + (horiz ? 0 : 0.24), 0.44, sz + (horiz ? 0.24 : 0)),
      m.sandstoneDark
    );
    plinth.position.set(cx, 0.22, cz);
    plinth.receiveShadow = true;
    root.add(plinth);

    // Main 3.2m tall mustard-ochre sandstone masonry wall
    const wall = new THREE.Mesh(new THREE.BoxGeometry(sx, wallH, sz), m.sandstone);
    wall.position.set(cx, wallH * 0.5, cz);
    wall.receiveShadow = true;
    wall.castShadow = false;
    root.add(wall);

    // Layered white & dark Rajasthani coping crown
    const whiteBand = new THREE.Mesh(
      new THREE.BoxGeometry(sx + (horiz ? 0.14 : 0.22), 0.18, sz + (horiz ? 0.22 : 0.14)),
      m.whitePlaster
    );
    whiteBand.position.set(cx, wallH + 0.09, cz);
    whiteBand.receiveShadow = true;
    root.add(whiteBand);

    const darkCap = new THREE.Mesh(
      new THREE.BoxGeometry(sx + (horiz ? 0.24 : 0.32), 0.22, sz + (horiz ? 0.32 : 0.24)),
      m.sandstoneDark
    );
    darkCap.position.set(cx, wallH + 0.29, cz);
    darkCap.receiveShadow = true;
    root.add(darkCap);

    // Solid impenetrable wall-segment collider from @/engine/core/terrain
    if (horiz) {
      addWallSegment(minX, cz, maxX, cz, wallT * 0.5, 0, wallH + 0.5, label);
    } else {
      addWallSegment(cx, minZ, cx, maxZ, wallT * 0.5, 0, wallH + 0.5, label);
    }

    // Pilasters every 10m
    const len = horiz ? sx : sz;
    const step = 10;
    const count = Math.max(2, Math.round(len / step) + 1);
    for (let i = 0; i < count; i++) {
      const f = count === 1 ? 0.5 : i / (count - 1);
      const px = horiz ? minX + f * sx : cx;
      const pz = horiz ? cz : minZ + f * sz;
      tmpObj.rotation.set(0, 0, 0);
      tmpObj.scale.set(1, 1, 1);

      tmpObj.position.set(px, (wallH + 0.85) * 0.5, pz);
      tmpObj.updateMatrix();
      outerPilasterMatrices.push(tmpObj.matrix.clone());

      tmpObj.position.set(px, wallH + 0.88, pz);
      tmpObj.updateMatrix();
      outerCollarMatrices.push(tmpObj.matrix.clone());

      tmpObj.position.set(px, wallH + 1.24, pz);
      tmpObj.updateMatrix();
      outerCapMatrices.push(tmpObj.matrix.clone());
    }
  };

  // Solid continuous outer WORLD_BOUNDS masonry walls — zero open escape gaps near sports area or college edges!
  buildOuterMasonrySpan(
    WORLD_BOUNDS.minX,
    WORLD_BOUNDS.maxX,
    WORLD_BOUNDS.minZ - wallT * 0.5,
    WORLD_BOUNDS.minZ + wallT * 0.5,
    'North Perimeter Wall'
  );
  buildOuterMasonrySpan(
    WORLD_BOUNDS.minX,
    WORLD_BOUNDS.maxX,
    WORLD_BOUNDS.maxZ - wallT * 0.5,
    WORLD_BOUNDS.maxZ + wallT * 0.5,
    'South Perimeter Wall'
  );
  buildOuterMasonrySpan(
    WORLD_BOUNDS.minX - wallT * 0.5,
    WORLD_BOUNDS.minX + wallT * 0.5,
    WORLD_BOUNDS.minZ,
    WORLD_BOUNDS.maxZ,
    'West Perimeter Wall'
  );
  buildOuterMasonrySpan(
    WORLD_BOUNDS.maxX - wallT * 0.5,
    WORLD_BOUNDS.maxX + wallT * 0.5,
    WORLD_BOUNDS.minZ,
    WORLD_BOUNDS.maxZ,
    'East Perimeter Wall'
  );

  if (outerPilasterMatrices.length > 0) {
    const pGeo = new THREE.BoxGeometry(1.16, wallH + 0.85, 1.16);
    const colGeo = new THREE.BoxGeometry(1.36, 0.16, 1.36);
    const capGeo = new THREE.ConeGeometry(0.82, 0.58, 4);
    capGeo.rotateY(Math.PI / 4);
    root.add(
      createBatchedInstancedMesh(pGeo, m.sandstoneLight, outerPilasterMatrices, true, 'outer_wall_pilasters'),
      createBatchedInstancedMesh(colGeo, m.whitePlaster, outerCollarMatrices, true, 'outer_wall_collars'),
      createBatchedInstancedMesh(capGeo, m.sandstoneDark, outerCapMatrices, true, 'outer_wall_caps')
    );
  }

  // ---------------------------------------------------------------------------
  // Continuous MUJ Academic West, GHS Hostel East & SE Highway Roadside Fences
  // (1.2m ochre plinth + black wrought-iron spear fence w/ gold finials = 2.8m
  //  + ochre pilasters every 8m + solid addWallSegment colliders on every span)
  // ---------------------------------------------------------------------------
  const plinthMatrices: THREE.Matrix4[] = [];
  const plinthCapMatrices: THREE.Matrix4[] = [];
  const railMatrices: THREE.Matrix4[] = [];
  const picketMatrices: THREE.Matrix4[] = [];
  const finialMatrices: THREE.Matrix4[] = [];
  const pilasterMatrices: THREE.Matrix4[] = [];
  const pilasterBandMatrices: THREE.Matrix4[] = [];
  const pilasterCapMatrices: THREE.Matrix4[] = [];
  const placedPilasters: Array<[number, number]> = [];
  const allRoadsideSpans: FenceSpan[] = [];

  const isNearPlacedPilaster = (x: number, z: number): boolean => {
    for (let i = 0; i < placedPilasters.length; i++) {
      const dx = x - placedPilasters[i][0];
      const dz = z - placedPilasters[i][1];
      if (dx * dx + dz * dz < 0.36) return true;
    }
    return false;
  };

  const pushPilaster = (x: number, z: number, rotY: number): void => {
    if (isNearPlacedPilaster(x, z)) return;
    placedPilasters.push([x, z]);
    tmpObj.rotation.set(0, rotY, 0);
    tmpObj.scale.set(1, 1, 1);

    tmpObj.position.set(x, 1.475, z);
    tmpObj.updateMatrix();
    pilasterMatrices.push(tmpObj.matrix.clone());

    tmpObj.position.set(x, 2.98, z);
    tmpObj.updateMatrix();
    pilasterBandMatrices.push(tmpObj.matrix.clone());

    tmpObj.position.set(x, 3.24, z);
    tmpObj.updateMatrix();
    pilasterCapMatrices.push(tmpObj.matrix.clone());
  };

  const appendWroughtIronSpan = (
    ax: number,
    az: number,
    bx: number,
    bz: number,
    label: string
  ): void => {
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz);
    if (len < 0.35) return;

    allRoadsideSpans.push([[ax, az], [bx, bz]]);
    addWallSegment(ax, az, bx, bz, 0.34, 0, 3.2, label);

    const mx = (ax + bx) * 0.5;
    const mz = (az + bz) * 0.5;
    const rotY = -Math.atan2(dz, dx);

    // 1.2m high x 0.45m thick mustard-ochre masonry plinth
    tmpObj.rotation.set(0, rotY, 0);
    tmpObj.scale.set(len, 1, 1);
    tmpObj.position.set(mx, 0.6, mz);
    tmpObj.updateMatrix();
    plinthMatrices.push(tmpObj.matrix.clone());

    // White coping lip atop plinth
    tmpObj.position.set(mx, 1.24, mz);
    tmpObj.updateMatrix();
    plinthCapMatrices.push(tmpObj.matrix.clone());

    // Horizontal black wrought-iron rails
    for (const ry of [1.88, 2.48]) {
      tmpObj.position.set(mx, ry, mz);
      tmpObj.updateMatrix();
      railMatrices.push(tmpObj.matrix.clone());
    }

    // Pilasters every ~8m + at both endpoints
    const pilasterCount = Math.max(1, Math.round(len / 8));
    const pilasterDists: number[] = [];
    for (let i = 0; i <= pilasterCount; i++) {
      const f = i / pilasterCount;
      const d = f * len;
      pilasterDists.push(d);
      pushPilaster(ax + dx * f, az + dz * f, rotY);
    }

    // Vertical black wrought-iron spear pickets w/ gold finial caps (total height ~2.82m)
    const picketSpacing = 0.48;
    const picketSteps = Math.max(1, Math.floor(len / picketSpacing));
    tmpObj.scale.set(1, 1, 1);
    for (let i = 0; i <= picketSteps; i++) {
      const d = (i / picketSteps) * len;
      let blockedByPilaster = false;
      for (let j = 0; j < pilasterDists.length; j++) {
        if (Math.abs(d - pilasterDists[j]) < 0.44) {
          blockedByPilaster = true;
          break;
        }
      }
      if (blockedByPilaster) continue;

      const f = d / len;
      const px = ax + dx * f;
      const pz = az + dz * f;

      tmpObj.position.set(px, 1.96, pz);
      tmpObj.updateMatrix();
      picketMatrices.push(tmpObj.matrix.clone());

      tmpObj.position.set(px, 2.74, pz);
      tmpObj.updateMatrix();
      finialMatrices.push(tmpObj.matrix.clone());
    }
  };

  const connectingRoad = REAL_ROADS.find((r) => r.id === 758426673);
  if (connectingRoad && connectingRoad.points.length >= 2) {
    const offset = getEffectiveRoadWidth(connectingRoad) * 0.5 + 1.8;

    // 1. MUJ Academic West Roadside Fence (East side of road 758426673, z in [-340, 244.34])
    // Terminates South at z=244.34 to seal tightly against the South Campus Boundary Fence west of VIP Gate 1!
    const eastPoly = buildMiterOffsetPolyline(connectingRoad.points, 1, offset);
    const eastSpans = clipOffsetPolylineByZ(eastPoly, -340, 244.34, [
      [96, 118],       // Subway Academic Exit (-132, 108)
      [136.45, 175.8], // MUJ Main Gate 2 + North biometric pedestrian plaza & guard house (-125.81, 136.45)
    ]);
    for (const [a, b] of eastSpans) {
      appendWroughtIronSpan(a[0], a[1], b[0], b[1], 'MUJ West Roadside Perimeter Fence');
    }

    // Flush tie-in ONLY if gap > 0.35m to Gate 2's actual Guard House outer corner & South wing tip
    const g2NorthEnd = findSpanEndpointAtZ(eastSpans, 136.45);
    if (g2NorthEnd && Math.hypot(g2NorthEnd[0] + 125.81, g2NorthEnd[1] - 136.45) > 0.35) {
      appendWroughtIronSpan(
        g2NorthEnd[0],
        g2NorthEnd[1],
        -125.81,
        136.45,
        'MUJ Gate 2 North Guard House Connector Fence'
      );
    }

    const g2SouthEnd = findSpanEndpointAtZ(eastSpans, 175.8);
    if (g2SouthEnd && Math.hypot(g2SouthEnd[0] + 105.89, g2SouthEnd[1] - 175.68) > 0.35) {
      appendWroughtIronSpan(
        g2SouthEnd[0],
        g2SouthEnd[1],
        -105.89,
        175.68,
        'MUJ Gate 2 South Wing Connector Fence'
      );
    }

    // Flush tie-in from East fence south edge of Subway opening -> Academic Subway south side corner (-141.7, 117.3)
    const subEastSouthEnd = findSpanEndpointAtZ(eastSpans, 118);
    if (subEastSouthEnd) {
      appendWroughtIronSpan(
        subEastSouthEnd[0],
        subEastSouthEnd[1],
        -141.7,
        117.3,
        'MUJ Subway Exit South Connector Fence'
      );
    }

    // 2. GHS Hostel East Roadside Fence (West side of road 758426673, z in [-28, 410])
    const westPoly = buildMiterOffsetPolyline(connectingRoad.points, -1, offset);
    const westSpans = clipOffsetPolylineByZ(westPoly, -28, 410, [
      [110, 198], // Open GHS Subway + GHS Main Gate forecourt
    ]);
    for (const [a, b] of westSpans) {
      appendWroughtIronSpan(a[0], a[1], b[0], b[1], 'GHS East Roadside Perimeter Fence');
    }

    // Flush tie-in from West fence north edge -> GHS Subway north corner (-162.0, 112.6)
    const subWestNorthEnd = findSpanEndpointAtZ(westSpans, 110);
    if (subWestNorthEnd) {
      appendWroughtIronSpan(
        subWestNorthEnd[0],
        subWestNorthEnd[1],
        -162.0,
        112.6,
        'GHS Subway North Connector Fence'
      );
    }

    // Seal the 14.5m gap between GHS Subway south wall corner (-158.7, 122.4) and south connector fence (-166.5, 134.5)
    appendWroughtIronSpan(
      -158.7,
      122.4,
      -166.5,
      134.5,
      'GHS Subway South Flank Seal Fence'
    );

    // Flush tie-in from GHS Subway south corner -> GHS Main Gate north wing tip
    appendWroughtIronSpan(
      -166.5,
      134.5,
      -161.27,
      144.69,
      'GHS Subway South to Gate Connector Fence'
    );

    // Flush tie-in from GHS Main Gate south wing tip -> West fence south of forecourt
    const ghsSouthEnd = findSpanEndpointAtZ(westSpans, 198);
    if (ghsSouthEnd) {
      appendWroughtIronSpan(
        -146.33,
        174.11,
        ghsSouthEnd[0],
        ghsSouthEnd[1],
        'GHS Gate South Wing Connector Fence'
      );
    }

    // GHS North Perimeter Fence along z = -28 snugly behind B8-B10
    const ghsNorthEastEnd = findSpanEndpointAtZ(westSpans, -28) ?? [-226, -28];
    appendWroughtIronSpan(
      WORLD_BOUNDS.minX,
      -28,
      ghsNorthEastEnd[0],
      -28,
      'GHS North Perimeter Fence'
    );
  }

  // 3. SE Campus Highway Roadside Boundary Fence stopping flush at VIP Gate 1 East wing (140.05, 231.12)
  // Plus tightened MUJ South Campus Boundary Fence linking VIP Gate 1 West wing (98.50, 245.82) to Dehmi Kalan fence (-74.40, 244.34)!
  const seHighway = REAL_ROADS.find((r) => r.id === 160118929);
  if (seHighway && seHighway.points.length >= 2) {
    const seOffset = seHighway.width * 0.5 + 1.4;
    const sePoly = buildMiterOffsetPolyline(seHighway.points, -1, seOffset);
    const seSpans = clipOffsetPolylineByZ(sePoly, -78, 231.12, []);
    for (const [a, b] of seSpans) {
      appendWroughtIronSpan(a[0], a[1], b[0], b[1], 'SE Campus Perimeter Fence');
    }
    const seNorthEnd = findSpanEndpointAtZ(seSpans, -78);
    if (seNorthEnd && Math.abs(WORLD_BOUNDS.maxX - seNorthEnd[0]) > 0.35) {
      appendWroughtIronSpan(
        seNorthEnd[0],
        seNorthEnd[1],
        WORLD_BOUNDS.maxX,
        seNorthEnd[1],
        'SE Campus East Corner Seal Fence'
      );
    }
    const seSouthEnd = findSpanEndpointAtZ(seSpans, 231.12);
    if (seSouthEnd && Math.hypot(seSouthEnd[0] - 140.05, seSouthEnd[1] - 231.12) > 0.35) {
      appendWroughtIronSpan(
        seSouthEnd[0],
        seSouthEnd[1],
        140.05,
        231.12,
        'VIP Gate 1 East Wing Connector Fence'
      );
    }
  }

  let westSouthEndpoint: [number, number] = [-74.4, 244.34];
  if (connectingRoad && connectingRoad.points.length >= 2) {
    const westEastPoly = buildMiterOffsetPolyline(
      connectingRoad.points,
      1,
      getEffectiveRoadWidth(connectingRoad) * 0.5 + 1.8
    );
    const hit = clipOffsetPolylineByZ(westEastPoly, 243.5, 244.34, []);
    const found = findSpanEndpointAtZ(hit, 244.34, 1.0);
    if (found) westSouthEndpoint = found;
  }
  appendWroughtIronSpan(
    98.5,
    245.82,
    20.0,
    245.2,
    'MUJ South Campus Boundary Fence East'
  );
  appendWroughtIronSpan(
    20.0,
    245.2,
    westSouthEndpoint[0],
    westSouthEndpoint[1],
    'MUJ South Campus Boundary Fence West'
  );

  // Batch all wrought-iron roadside fence components into minimal InstancedMesh draw calls
  if (plinthMatrices.length > 0) {
    const finialGeo = new THREE.ConeGeometry(0.052, 0.22, 4);
    finialGeo.rotateY(Math.PI / 4);
    const pilCapGeo = new THREE.ConeGeometry(0.58, 0.36, 4);
    pilCapGeo.rotateY(Math.PI / 4);

    root.add(
      createBatchedInstancedMesh(new THREE.BoxGeometry(1, 1.2, 0.45), m.sandstone, plinthMatrices, true, 'roadside_fence_plinths'),
      createBatchedInstancedMesh(new THREE.BoxGeometry(1, 0.1, 0.56), m.whitePlaster, plinthCapMatrices, true, 'roadside_fence_copings'),
      createBatchedInstancedMesh(new THREE.BoxGeometry(1, 0.075, 0.075), m.darkMetal, railMatrices, false, 'roadside_fence_rails'),
      createBatchedInstancedMesh(new THREE.BoxGeometry(0.055, 1.36, 0.055), m.darkMetal, picketMatrices, false, 'roadside_fence_pickets'),
      createBatchedInstancedMesh(finialGeo, m.gold, finialMatrices, false, 'roadside_fence_finials'),
      createBatchedInstancedMesh(new THREE.BoxGeometry(0.76, 2.95, 0.76), m.sandstone, pilasterMatrices, true, 'roadside_fence_pilasters'),
      createBatchedInstancedMesh(new THREE.BoxGeometry(0.92, 0.16, 0.92), m.whitePlaster, pilasterBandMatrices, true, 'roadside_fence_pilaster_bands'),
      createBatchedInstancedMesh(pilCapGeo, m.sandstoneDark, pilasterCapMatrices, true, 'roadside_fence_pilaster_caps')
    );
  }

  return allRoadsideSpans;
}

// ---------------------------------------------------------------------------
// InstancedMesh geometry builders
// ---------------------------------------------------------------------------
function createPalmTrunkGeometry(): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.28, 2.2, 0.12),
    new THREE.Vector3(0.62, 4.9, 0.18),
    new THREE.Vector3(0.84, 7.6, 0.08),
    new THREE.Vector3(0.75, 9.8, 0.0),
  ]);
  const geo = new THREE.TubeGeometry(curve, 10, 0.24, 7, false);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const t = Math.max(0, Math.min(1, y / 9.8));
    const center = curve.getPoint(t);
    const scale = 1.38 - t * 0.62;
    pos.setXYZ(
      i,
      center.x + (pos.getX(i) - center.x) * scale,
      y,
      center.z + (pos.getZ(i) - center.z) * scale
    );
  }
  geo.computeVertexNormals();
  return geo;
}

function createPalmCrownGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const frondCount = 9;
  for (let i = 0; i < frondCount; i++) {
    const angle = (i / frondCount) * Math.PI * 2;
    const tilt = i % 2 === 0 ? 0.56 : 0.88;
    const length = i % 2 === 0 ? 4.4 : 3.9;
    const segs = 5;

    const verts: number[] = [];
    const widthProfile = [0.12, 0.48, 0.56, 0.36, 0.12, 0.0];
    const pts: Array<{ x: number; y: number; z: number; w: number }> = [];

    for (let s = 0; s <= segs; s++) {
      const f = s / segs;
      const dist = f * length;
      const droop = Math.sin(f * Math.PI * 0.72) * (1.5 - tilt * 0.85) - f * f * 1.95;
      pts.push({
        x: 0.75 + Math.cos(angle) * dist,
        y: 9.75 + droop,
        z: Math.sin(angle) * dist,
        w: widthProfile[s],
      });
    }

    const perpX = -Math.sin(angle);
    const perpZ = Math.cos(angle);

    for (let s = 0; s < segs; s++) {
      const a = pts[s];
      const b = pts[s + 1];
      const aL = [a.x + perpX * a.w, a.y - 0.12, a.z + perpZ * a.w];
      const aM = [a.x, a.y + 0.08, a.z];
      const aR = [a.x - perpX * a.w, a.y - 0.12, a.z - perpZ * a.w];
      const bL = [b.x + perpX * b.w, b.y - 0.12, b.z + perpZ * b.w];
      const bM = [b.x, b.y + 0.08, b.z];
      const bR = [b.x - perpX * b.w, b.y - 0.12, b.z - perpZ * b.w];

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
  return mergeBufferGeometries(parts);
}

function createAshokaTrunkGeometry(): THREE.BufferGeometry {
  const main = new THREE.CylinderGeometry(0.24, 0.42, 4.4, 7);
  main.translate(0, 2.2, 0);
  const b1 = new THREE.CylinderGeometry(0.11, 0.18, 2.3, 6);
  b1.rotateZ(0.48);
  b1.translate(-0.55, 4.2, 0.1);
  const b2 = new THREE.CylinderGeometry(0.1, 0.17, 2.1, 6);
  b2.rotateZ(-0.42);
  b2.rotateX(0.32);
  b2.translate(0.45, 4.1, -0.35);
  const b3 = new THREE.CylinderGeometry(0.1, 0.16, 2.0, 6);
  b3.rotateX(-0.46);
  b3.translate(0.1, 4.1, 0.48);
  return mergeBufferGeometries([main, b1, b2, b3]);
}

function createAshokaCanopyGeometry(accent = false): THREE.BufferGeometry {
  if (!accent) {
    const c1 = new THREE.IcosahedronGeometry(2.65, 1);
    c1.scale(1.12, 0.84, 1.08);
    c1.translate(0, 5.7, 0);
    const c2 = new THREE.IcosahedronGeometry(2.05, 1);
    c2.scale(1.05, 0.78, 1.0);
    c2.translate(-1.5, 5.1, 0.9);
    const c3 = new THREE.IcosahedronGeometry(1.95, 1);
    c3.scale(1.0, 0.82, 1.05);
    c3.translate(1.45, 5.25, -0.85);
    const c4 = new THREE.IcosahedronGeometry(1.85, 1);
    c4.translate(0.2, 7.15, 0.15);
    return mergeBufferGeometries([c1, c2, c3, c4]);
  }
  const t1 = new THREE.IcosahedronGeometry(1.55, 1);
  t1.translate(-0.6, 6.7, -0.8);
  const t2 = new THREE.IcosahedronGeometry(1.4, 1);
  t2.translate(1.5, 6.1, 0.95);
  return mergeBufferGeometries([t1, t2]);
}

function createPlanterBoxGeometry(): THREE.BufferGeometry {
  const base = new THREE.BoxGeometry(2.4, 0.52, 1.25);
  base.translate(0, 0.26, 0);
  const rim = new THREE.BoxGeometry(2.58, 0.1, 1.42);
  rim.translate(0, 0.55, 0);
  return mergeBufferGeometries([base, rim]);
}

function createHedgeGeometry(): THREE.BufferGeometry {
  const h1 = new THREE.BoxGeometry(2.15, 0.68, 0.98);
  h1.translate(0, 0.84, 0);
  const h2 = new THREE.DodecahedronGeometry(0.55, 0);
  h2.scale(1.25, 0.8, 0.85);
  h2.translate(-0.55, 1.15, 0);
  const h3 = new THREE.DodecahedronGeometry(0.5, 0);
  h3.scale(1.1, 0.78, 0.82);
  h3.translate(0.52, 1.12, 0.05);
  return mergeBufferGeometries([h1, h2, h3]);
}

function createBougainvilleaGeometry(): THREE.BufferGeometry {
  const b1 = new THREE.DodecahedronGeometry(0.42, 0);
  b1.translate(-0.68, 1.38, 0.28);
  const b2 = new THREE.DodecahedronGeometry(0.38, 0);
  b2.translate(0.05, 1.46, -0.18);
  const b3 = new THREE.DodecahedronGeometry(0.4, 0);
  b3.translate(0.72, 1.35, 0.22);
  const b4 = new THREE.DodecahedronGeometry(0.3, 0);
  b4.translate(-0.18, 1.18, 0.54);
  const b5 = new THREE.DodecahedronGeometry(0.28, 0);
  b5.translate(0.55, 1.08, -0.45);
  return mergeBufferGeometries([b1, b2, b3, b4, b5]);
}

function createLampSandstoneGeometry(): THREE.BufferGeometry {
  const plinth = new THREE.BoxGeometry(0.68, 0.35, 0.68);
  plinth.translate(0, 0.175, 0);
  const base = new THREE.CylinderGeometry(0.2, 0.29, 0.95, 8);
  base.translate(0, 0.82, 0);
  const ring = new THREE.CylinderGeometry(0.24, 0.24, 0.12, 8);
  ring.translate(0, 1.32, 0);
  const shaft = new THREE.CylinderGeometry(0.11, 0.16, 3.05, 8);
  shaft.translate(0, 2.86, 0);
  const cap = new THREE.CylinderGeometry(0.28, 0.14, 0.22, 8);
  cap.translate(0, 4.44, 0);
  return mergeBufferGeometries([plinth, base, ring, shaft, cap]);
}

function createLampMetalGeometry(): THREE.BufferGeometry {
  const holder = new THREE.CylinderGeometry(0.18, 0.12, 0.16, 6);
  holder.translate(0, 4.62, 0);
  const hat = new THREE.ConeGeometry(0.42, 0.28, 6);
  hat.translate(0, 5.26, 0);
  const finial = new THREE.SphereGeometry(0.08, 6, 5);
  finial.translate(0, 5.44, 0);
  const bar1 = new THREE.BoxGeometry(0.04, 0.52, 0.04);
  bar1.translate(0.2, 4.92, 0);
  const bar2 = new THREE.BoxGeometry(0.04, 0.52, 0.04);
  bar2.translate(-0.2, 4.92, 0);
  const bar3 = new THREE.BoxGeometry(0.04, 0.52, 0.04);
  bar3.translate(0, 4.92, 0.2);
  const bar4 = new THREE.BoxGeometry(0.04, 0.52, 0.04);
  bar4.translate(0, 4.92, -0.2);
  return mergeBufferGeometries([holder, hat, finial, bar1, bar2, bar3, bar4]);
}

function createBenchStoneGeometry(): THREE.BufferGeometry {
  const legL = new THREE.BoxGeometry(0.24, 0.44, 0.62);
  legL.translate(-0.85, 0.22, 0);
  const legR = new THREE.BoxGeometry(0.24, 0.44, 0.62);
  legR.translate(0.85, 0.22, 0);
  const backPostL = new THREE.BoxGeometry(0.14, 0.52, 0.12);
  backPostL.rotateX(-0.18);
  backPostL.translate(-0.85, 0.66, -0.28);
  const backPostR = new THREE.BoxGeometry(0.14, 0.52, 0.12);
  backPostR.rotateX(-0.18);
  backPostR.translate(0.85, 0.66, -0.28);
  return mergeBufferGeometries([legL, legR, backPostL, backPostR]);
}

function createBenchWoodGeometry(): THREE.BufferGeometry {
  const seat1 = new THREE.BoxGeometry(2.15, 0.07, 0.18);
  seat1.translate(0, 0.47, 0.18);
  const seat2 = new THREE.BoxGeometry(2.15, 0.07, 0.18);
  seat2.translate(0, 0.47, -0.02);
  const seat3 = new THREE.BoxGeometry(2.15, 0.07, 0.16);
  seat3.translate(0, 0.47, -0.22);
  const back1 = new THREE.BoxGeometry(2.12, 0.14, 0.06);
  back1.rotateX(-0.18);
  back1.translate(0, 0.72, -0.3);
  const back2 = new THREE.BoxGeometry(2.12, 0.14, 0.06);
  back2.rotateX(-0.18);
  back2.translate(0, 0.9, -0.33);
  return mergeBufferGeometries([seat1, seat2, seat3, back1, back2]);
}

// ---------------------------------------------------------------------------
// Instanced placement driven by REAL_ROADS & strict zero-clip polygon checks
// ---------------------------------------------------------------------------
function populateInstancedProps(
  root: THREE.Group,
  idx: SpatialIndex,
  fenceSpans: readonly FenceSpan[]
): void {
  const m = getMaterials();
  const rng = seededRandom(202607);
  const dummy = new THREE.Object3D();
  const tmpColor = new THREE.Color();

  const isClearOfFences = (x: number, z: number, pad = 1.6): boolean => {
    const padSq = pad * pad;
    for (let i = 0; i < fenceSpans.length; i++) {
      const [a, b] = fenceSpans[i];
      if (distToSegmentSq(x, z, a[0], a[1], b[0], b[1]) < padSq) {
        return false;
      }
    }
    return true;
  };

  const isTooClose = (
    x: number,
    z: number,
    list: Array<{ x: number; z: number }>,
    minDist: number
  ): boolean => {
    const minSq = minDist * minDist;
    for (let i = 0; i < list.length; i++) {
      const dx = x - list[i].x;
      const dz = z - list[i].z;
      if (dx * dx + dz * dz < minSq) return true;
    }
    return false;
  };

  // Sample road shoulders across all real roads, service roads & pedestrian ways
  interface ShoulderSpot {
    x: number;
    z: number;
    rotY: number;
    kind: string;
    halfW: number;
  }

  const sampleRoadShoulders = (
    kinds: Set<string>,
    stepDist: number,
    extraOffset: number,
    jitter = 0
  ): ShoulderSpot[] => {
    const spots: ShoulderSpot[] = [];
    for (const seg of idx.roadSegs) {
      if (!kinds.has(seg.kind)) continue;
      const dx = seg.bx - seg.ax;
      const dz = seg.bz - seg.az;
      const len = Math.hypot(dx, dz);
      if (len < stepDist * 0.6) continue;
      const ux = dx / len;
      const uz = dz / len;
      const nx = -uz;
      const nz = ux;
      const count = Math.max(1, Math.floor(len / stepDist));
      for (let i = 0; i < count; i++) {
        const d = (i + 0.5) * (len / count);
        const bx = seg.ax + ux * d;
        const bz = seg.az + uz * d;
        const offset = seg.halfW + extraOffset + (jitter > 0 ? rng() * jitter : 0);
        for (const side of [-1, 1]) {
          const sx = bx + nx * offset * side;
          const sz = bz + nz * offset * side;
          const rotY = Math.atan2(-nx * side, -nz * side);
          spots.push({ x: sx, z: sz, rotY, kind: seg.kind, halfW: seg.halfW });
        }
      }
    }
    return spots;
  };

  // ------------------------------------------------------------
  // 1. CURATED BOULEVARD PALM TREES (~110 instances along active shoulders)
  // ------------------------------------------------------------
  const palmSpots: Array<{ x: number; z: number; s: number }> = [];
  const palmCandidates = sampleRoadShoulders(new Set(['road', 'service', 'pedestrian']), 16, 4.1, 1.4);

  for (let i = 0; i < palmCandidates.length && palmSpots.length < 110; i++) {
    const c = palmCandidates[i];
    if (c.x < -360 || c.x > 170 || c.z < -220 || c.z > 310) continue;
    if (
      isClearOfStructures(idx, c.x, c.z, 4.8, 5.2) &&
      isClearOfRoads(idx, c.x, c.z, 2.8) &&
      isClearOfFences(c.x, c.z, 2.2) &&
      !isTooClose(c.x, c.z, palmSpots, 11.5)
    ) {
      palmSpots.push({ x: c.x, z: c.z, s: 0.85 + rng() * 0.34 });
    }
  }

  const palmTrunkGeo = createPalmTrunkGeometry();
  const palmCrownGeo = createPalmCrownGeometry();
  const palmTrunks = new THREE.InstancedMesh(palmTrunkGeo, m.trunk, palmSpots.length);
  const palmCrowns = new THREE.InstancedMesh(palmCrownGeo, m.foliage, palmSpots.length);
  palmTrunks.castShadow = false;
  palmTrunks.receiveShadow = true;
  palmCrowns.castShadow = false;
  palmCrowns.receiveShadow = true;

  for (let i = 0; i < palmSpots.length; i++) {
    const p = palmSpots[i];
    dummy.position.set(p.x, 0, p.z);
    dummy.rotation.set(0, rng() * Math.PI * 2, 0);
    dummy.scale.set(p.s, p.s * (0.94 + rng() * 0.16), p.s);
    dummy.updateMatrix();
    palmTrunks.setMatrixAt(i, dummy.matrix);
    palmCrowns.setMatrixAt(i, dummy.matrix);

    const shade = 0.85 + rng() * 0.3;
    tmpColor.setRGB(0.28 * shade, 0.56 * shade, 0.22 * shade);
    palmCrowns.setColorAt(i, tmpColor);
  }
  palmTrunks.instanceMatrix.needsUpdate = true;
  palmCrowns.instanceMatrix.needsUpdate = true;
  if (palmCrowns.instanceColor) palmCrowns.instanceColor.needsUpdate = true;
  root.add(palmTrunks, palmCrowns);

  // ------------------------------------------------------------
  // 2. CURATED ASHOKA / NEEM SHADE TREES (~75 instances along shoulders)
  // ------------------------------------------------------------
  const treeSpots: Array<{ x: number; z: number; s: number }> = [];
  const treeCandidates = sampleRoadShoulders(new Set(['road', 'service', 'pedestrian']), 28, 5.2, 1.0);

  for (let i = 0; i < treeCandidates.length && treeSpots.length < 75; i++) {
    const c = treeCandidates[i];
    if (c.x < -360 || c.x > 165 || c.z < -220 || c.z > 305) continue;
    if (
      isClearOfStructures(idx, c.x, c.z, 5.4, 5.8) &&
      isClearOfRoads(idx, c.x, c.z, 3.2) &&
      isClearOfFences(c.x, c.z, 2.6) &&
      !isTooClose(c.x, c.z, treeSpots, 15.0) &&
      !isTooClose(c.x, c.z, palmSpots, 6.5)
    ) {
      treeSpots.push({ x: c.x, z: c.z, s: 0.92 + rng() * 0.55 });
    }
  }

  const aTrunkGeo = createAshokaTrunkGeometry();
  const aCanopyGeo = createAshokaCanopyGeometry(false);
  const aAccentGeo = createAshokaCanopyGeometry(true);

  const aTrunks = new THREE.InstancedMesh(aTrunkGeo, m.trunk, treeSpots.length);
  const aCanopies = new THREE.InstancedMesh(aCanopyGeo, m.foliage, treeSpots.length);
  const aAccents = new THREE.InstancedMesh(aAccentGeo, m.foliageLight, treeSpots.length);
  aTrunks.castShadow = false;
  aTrunks.receiveShadow = true;
  aCanopies.castShadow = false;
  aCanopies.receiveShadow = true;
  aAccents.castShadow = false;
  aAccents.receiveShadow = true;

  for (let i = 0; i < treeSpots.length; i++) {
    const t = treeSpots[i];
    dummy.position.set(t.x, 0, t.z);
    dummy.rotation.set(0, rng() * Math.PI * 2, 0);
    dummy.scale.set(t.s, t.s * (0.9 + rng() * 0.24), t.s);
    dummy.updateMatrix();
    aTrunks.setMatrixAt(i, dummy.matrix);
    aCanopies.setMatrixAt(i, dummy.matrix);
    aAccents.setMatrixAt(i, dummy.matrix);

    const gShift = 0.85 + rng() * 0.3;
    tmpColor.setRGB(0.24 * gShift, 0.48 * gShift, 0.2 * gShift);
    aCanopies.setColorAt(i, tmpColor);
    tmpColor.setRGB(0.38 * gShift, 0.62 * gShift, 0.26 * gShift);
    aAccents.setColorAt(i, tmpColor);
  }
  aTrunks.instanceMatrix.needsUpdate = true;
  aCanopies.instanceMatrix.needsUpdate = true;
  aAccents.instanceMatrix.needsUpdate = true;
  if (aCanopies.instanceColor) aCanopies.instanceColor.needsUpdate = true;
  if (aAccents.instanceColor) aAccents.instanceColor.needsUpdate = true;
  root.add(aTrunks, aCanopies, aAccents);

  // ------------------------------------------------------------
  // 3. MAGENTA BOUGAINVILLEA & HEDGE PLANTERS (180+ instances)
  // ------------------------------------------------------------
  const planterSpots: Array<{ x: number; z: number; rotY: number }> = [];
  const planterCandidates = sampleRoadShoulders(new Set(['road', 'service', 'pedestrian', 'path']), 14, 1.9, 0.8);

  for (let i = 0; i < planterCandidates.length && planterSpots.length < 210; i++) {
    const c = planterCandidates[i];
    if (
      isClearOfStructures(idx, c.x, c.z, 4.6, 5.0) &&
      isClearOfRoads(idx, c.x, c.z, 0.9) &&
      isClearOfFences(c.x, c.z, 1.8) &&
      !isTooClose(c.x, c.z, planterSpots, 5.2)
    ) {
      planterSpots.push({ x: c.x, z: c.z, rotY: c.rotY });
    }
  }

  let planterAttempts = 0;
  while (planterSpots.length < 210 && planterAttempts < 2400) {
    planterAttempts++;
    const x = WORLD_BOUNDS.minX + 18 + rng() * (WORLD_BOUNDS.maxX - WORLD_BOUNDS.minX - 36);
    const z = WORLD_BOUNDS.minZ + 18 + rng() * (WORLD_BOUNDS.maxZ - WORLD_BOUNDS.minZ - 36);
    if (
      !isClearOfStructures(idx, x, z, 4.7, 5.0) ||
      !isClearOfRoads(idx, x, z, 1.8) ||
      !isClearOfFences(x, z, 1.8) ||
      isTooClose(x, z, planterSpots, 6.5)
    ) {
      continue;
    }
    planterSpots.push({ x, z, rotY: rng() * Math.PI * 2 });
  }

  const pBoxGeo = createPlanterBoxGeometry();
  const pHedgeGeo = createHedgeGeometry();
  const pFlwGeo = createBougainvilleaGeometry();

  const pBoxes = new THREE.InstancedMesh(pBoxGeo, m.sandstoneLight, planterSpots.length);
  const pHedges = new THREE.InstancedMesh(pHedgeGeo, m.foliage, planterSpots.length);
  const pFlowers = new THREE.InstancedMesh(pFlwGeo, m.bougainvillea, planterSpots.length);
  pBoxes.receiveShadow = true;
  pHedges.receiveShadow = true;

  for (let i = 0; i < planterSpots.length; i++) {
    const p = planterSpots[i];
    dummy.position.set(p.x, 0, p.z);
    dummy.rotation.set(0, p.rotY, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    pBoxes.setMatrixAt(i, dummy.matrix);
    pHedges.setMatrixAt(i, dummy.matrix);
    pFlowers.setMatrixAt(i, dummy.matrix);

    const bTone = 0.84 + rng() * 0.3;
    tmpColor.setRGB(0.88 * bTone, 0.22 * bTone, 0.56 * bTone);
    pFlowers.setColorAt(i, tmpColor);
  }
  pBoxes.instanceMatrix.needsUpdate = true;
  pHedges.instanceMatrix.needsUpdate = true;
  pFlowers.instanceMatrix.needsUpdate = true;
  if (pFlowers.instanceColor) pFlowers.instanceColor.needsUpdate = true;
  root.add(pBoxes, pHedges, pFlowers);

  // ------------------------------------------------------------
  // 4. ORNATE RAJASTHANI SANDSTONE LAMP POSTS (110+ instances)
  // ------------------------------------------------------------
  const lampSpots: Array<{ x: number; z: number }> = [];
  const lampCandidates = sampleRoadShoulders(new Set(['road', 'service', 'pedestrian']), 22, 1.5, 0.0);

  for (let i = 0; i < lampCandidates.length && lampSpots.length < 135; i++) {
    const c = lampCandidates[i];
    if (
      isClearOfStructures(idx, c.x, c.z, 4.55, 5.0) &&
      isClearOfRoads(idx, c.x, c.z, 0.75) &&
      isClearOfFences(c.x, c.z, 1.6) &&
      !isTooClose(c.x, c.z, lampSpots, 11.5) &&
      !isTooClose(c.x, c.z, planterSpots, 2.2)
    ) {
      lampSpots.push({ x: c.x, z: c.z });
    }
  }

  // Fallback along path shoulders if needed
  if (lampSpots.length < 120) {
    const extraLampCands = sampleRoadShoulders(new Set(['path']), 28, 1.4, 0.0);
    for (let i = 0; i < extraLampCands.length && lampSpots.length < 125; i++) {
      const c = extraLampCands[i];
      if (
        isClearOfStructures(idx, c.x, c.z, 4.55, 5.0) &&
        isClearOfRoads(idx, c.x, c.z, 0.75) &&
        isClearOfFences(c.x, c.z, 1.6) &&
        !isTooClose(c.x, c.z, lampSpots, 13.0)
      ) {
        lampSpots.push({ x: c.x, z: c.z });
      }
    }
  }

  const lampStoneGeo = createLampSandstoneGeometry();
  const lampMetalGeo = createLampMetalGeometry();
  const lampBulbGeo = new THREE.SphereGeometry(0.24, 10, 8);
  lampBulbGeo.translate(0, 4.92, 0);

  const lampStones = new THREE.InstancedMesh(lampStoneGeo, m.sandstone, lampSpots.length);
  const lampMetals = new THREE.InstancedMesh(lampMetalGeo, m.darkMetal, lampSpots.length);
  const lampBulbs = new THREE.InstancedMesh(lampBulbGeo, m.lampBulb, lampSpots.length);
  lampStones.receiveShadow = true;

  for (let i = 0; i < lampSpots.length; i++) {
    const l = lampSpots[i];
    dummy.position.set(l.x, 0, l.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    lampStones.setMatrixAt(i, dummy.matrix);
    lampMetals.setMatrixAt(i, dummy.matrix);
    lampBulbs.setMatrixAt(i, dummy.matrix);
  }
  lampStones.instanceMatrix.needsUpdate = true;
  lampMetals.instanceMatrix.needsUpdate = true;
  lampBulbs.instanceMatrix.needsUpdate = true;
  root.add(lampStones, lampMetals, lampBulbs);

  // ------------------------------------------------------------
  // 5. SANDSTONE & WOOD BENCHES (70+ instances)
  // ------------------------------------------------------------
  const benchSpots: Array<{ x: number; z: number; rotY: number }> = [];
  const benchCandidates = sampleRoadShoulders(new Set(['pedestrian', 'service', 'path']), 26, 1.9, 0.3);

  for (let i = 0; i < benchCandidates.length && benchSpots.length < 88; i++) {
    const c = benchCandidates[i];
    if (
      isClearOfStructures(idx, c.x, c.z, 4.6, 5.0) &&
      isClearOfRoads(idx, c.x, c.z, 0.85) &&
      isClearOfFences(c.x, c.z, 1.6) &&
      !isTooClose(c.x, c.z, benchSpots, 10.5) &&
      !isTooClose(c.x, c.z, planterSpots, 2.5) &&
      !isTooClose(c.x, c.z, lampSpots, 2.0)
    ) {
      benchSpots.push({ x: c.x, z: c.z, rotY: c.rotY });
    }
  }

  const bStoneGeo = createBenchStoneGeometry();
  const bWoodGeo = createBenchWoodGeometry();
  const bStones = new THREE.InstancedMesh(bStoneGeo, m.sandstoneLight, benchSpots.length);
  const bWoods = new THREE.InstancedMesh(bWoodGeo, m.wood, benchSpots.length);
  bStones.receiveShadow = true;
  bWoods.receiveShadow = true;

  for (let i = 0; i < benchSpots.length; i++) {
    const b = benchSpots[i];
    dummy.position.set(b.x, 0, b.z);
    dummy.rotation.set(0, b.rotY, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    bStones.setMatrixAt(i, dummy.matrix);
    bWoods.setMatrixAt(i, dummy.matrix);
  }
  bStones.instanceMatrix.needsUpdate = true;
  bWoods.instanceMatrix.needsUpdate = true;
  root.add(bStones, bWoods);
}

// ---------------------------------------------------------------------------
// 5 Crisp Directional Signposts at Real GPS Junctions
// ---------------------------------------------------------------------------
interface SignpostDef {
  x: number;
  z: number;
  rotY: number;
  heading: string;
  sub: string;
  blades: Array<{ label: string; sub: string; side: number; height: number }>;
}

function buildSignposts(root: THREE.Group): void {
  const m = getMaterials();
  const postDefs: SignpostDef[] = [
    {
      x: 106,
      z: 228,
      rotY: -0.34,
      heading: 'VIP GATE',
      sub: 'GATE NO. 1',
      blades: [
        { label: 'THE DOME ↑', sub: 'ADMIN & LIBRARY', side: 0, height: 2.78 },
        { label: '← SELFIE PLAZA', sub: 'AB1 • OLD MESS', side: -1, height: 2.28 },
      ],
    },
    {
      x: -18,
      z: 128,
      rotY: 0.35,
      heading: 'SELFIE PLAZA',
      sub: 'I ♥ MANIPAL',
      blades: [
        { label: 'DOME ATRIUM →', sub: 'CENTRAL LIBRARY', side: 1, height: 2.78 },
        { label: '← SUBWAY • GHS', sub: 'HOSTEL CITY', side: -1, height: 2.28 },
      ],
    },
    {
      x: 68,
      z: 72,
      rotY: -0.38,
      heading: 'GRAND STAIRS',
      sub: 'OLD MESS TERRACE',
      blades: [
        { label: 'OLD MESS ↑', sub: 'FOOD COURT', side: 0, height: 2.78 },
        { label: 'AB2 & AUD. →', sub: 'SHARDA • TMA PAI', side: 1, height: 2.28 },
      ],
    },
    {
      x: -100,
      z: 150,
      rotY: 1.2,
      heading: 'GATE NO. 2',
      sub: 'ACADEMIC ENTRY',
      blades: [
        { label: 'THE DOME • I ♥ MUJ →', sub: 'ADMIN & LIBRARY', side: 1, height: 2.78 },
        { label: 'AB1 • GRAND STAIRS ↑', sub: 'OLD MESS & AB2', side: 0, height: 2.28 },
      ],
    },
    {
      x: -238,
      z: 200,
      rotY: 0.36,
      heading: 'GHS STREET',
      sub: 'GOOD HOST SPACES',
      blades: [
        { label: '← BOYS B1–B10', sub: 'QUESS MESS & GYM', side: -1, height: 2.78 },
        { label: 'GIRLS G2–G4 →', sub: 'BLUEDOVE • POOL', side: 1, height: 2.28 },
      ],
    },
  ];

  const baseGeo = new THREE.BoxGeometry(0.66, 0.42, 0.66);
  const pillarGeo = new THREE.CylinderGeometry(0.11, 0.14, 3.2, 8);
  const capGeo = new THREE.ConeGeometry(0.24, 0.28, 8);
  const boardGeo = new THREE.BoxGeometry(2.15, 0.56, 0.08);
  const headerGeo = new THREE.BoxGeometry(1.5, 0.42, 0.12);

  for (const def of postDefs) {
    const g = new THREE.Group();
    g.position.set(def.x, 0, def.z);
    g.rotation.y = def.rotY;

    const base = new THREE.Mesh(baseGeo, m.sandstoneDark);
    base.position.y = 0.21;
    base.receiveShadow = true;
    g.add(base);

    const pillar = new THREE.Mesh(pillarGeo, m.darkMetal);
    pillar.position.y = 1.8;
    pillar.castShadow = false;
    g.add(pillar);

    const cap = new THREE.Mesh(capGeo, m.gold);
    cap.position.y = 3.52;
    g.add(cap);

    const hdrTex = createSignTexture(def.heading, def.sub, {
      bg: '#7d2f18',
      fg: '#fff2d8',
      accent: '#f6b85a',
      width: 512,
      height: 160,
    });
    const hdrMat = new THREE.MeshStandardMaterial({
      map: hdrTex,
      roughness: 0.45,
      metalness: 0.08,
    });
    const hdr = new THREE.Mesh(headerGeo, [
      m.sandstoneDark,
      m.sandstoneDark,
      m.sandstoneDark,
      m.sandstoneDark,
      hdrMat,
      hdrMat,
    ]);
    hdr.position.set(0, 3.16, 0);
    g.add(hdr);

    for (const blade of def.blades) {
      const tex = createSignTexture(blade.label, blade.sub, {
        bg: '#1f1816',
        fg: '#fff0d4',
        accent: '#e88b47',
        width: 640,
        height: 180,
      });
      const bMat = new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.42,
        metalness: 0.1,
      });
      const board = new THREE.Mesh(boardGeo, [
        m.darkMetal,
        m.darkMetal,
        m.darkMetal,
        m.darkMetal,
        bMat,
        bMat,
      ]);
      board.position.set(blade.side * 0.92, blade.height, 0);
      board.castShadow = false;
      g.add(board);
    }

    root.add(g);
  }
}

// ---------------------------------------------------------------------------
// Authentic Black-and-White Painted Jaipur Road Curbs (m.curbStripe)
// Lining MUJ–GHS Connecting Road (z in [70,225]) & GHS Central Street
// ---------------------------------------------------------------------------
function addCurbBoxSegment(
  target: THREE.BufferGeometry[],
  ax: number,
  az: number,
  bx: number,
  bz: number,
  height = 0.22,
  width = 0.28,
  uvStart = 0
): number {
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz);
  if (len < 0.4) return uvStart;

  const geo = new THREE.BoxGeometry(len, height, width);
  // Scale U in world meters so repeatX=10 yields crisp ~0.6m black / ~0.6m white stripes
  const uv = geo.attributes.uv;
  const pos = geo.attributes.position;
  const cycleLen = 12;
  for (let i = 0; i < uv.count; i++) {
    const lx = pos.getX(i) + len * 0.5;
    uv.setX(i, (uvStart + lx) / cycleLen);
  }
  geo.rotateY(-Math.atan2(dz, dx));
  geo.translate((ax + bx) * 0.5, height * 0.5, (az + bz) * 0.5);
  target.push(geo);
  return uvStart + len;
}

function buildStripedCurbs(root: THREE.Group): void {
  const m = getMaterials();
  const curbGeos: THREE.BufferGeometry[] = [];
  const targetRoadIds = new Set<number>([758426673, 1159998433, 1154145951]);

  for (const road of REAL_ROADS) {
    if (!targetRoadIds.has(road.id)) continue;
    const isGhsMain = road.id === 1154145951;
    const offset = getEffectiveRoadWidth(road) * 0.5 + 0.16;

    for (const side of [-1, 1]) {
      let uvCursor = 0;
      for (let i = 0; i < road.points.length - 1; i++) {
        const a = road.points[i];
        const b = road.points[i + 1];
        // Subdivide every road segment into <= 3m chunks so NO long curb ever bridges across
        // Gate 2, GHS Main Gate, Subway ramps, Bus Shelter, or Food Trolli openings!
        const dx = b[0] - a[0];
        const dz = b[1] - a[1];
        const len = Math.hypot(dx, dz);
        if (len < 0.8) continue;
        const nx = (-dz / len) * offset * side;
        const nz = (dx / len) * offset * side;
        const steps = Math.max(1, Math.ceil(len / 3.0));

        for (let s = 0; s < steps; s++) {
          const t0 = s / steps;
          const t1 = (s + 1) / steps;
          const sx = a[0] + dx * t0;
          const sz = a[1] + dz * t0;
          const ex = a[0] + dx * t1;
          const ez = a[1] + dz * t1;
          const mx = (sx + ex) * 0.5;
          const mz = (sz + ez) * 0.5;

          if (!isGhsMain && (mz < 66 || mz > 232)) continue;
          if (isInsideSubwayRampCutout(mx, mz, 3.0)) continue;
          if (mx >= -170 && mx <= -96 && mz >= 140 && mz <= 198) continue;
          if (Math.hypot(mx + 258, mz - 224) < 15.5) continue;
          if (isGhsMain && mx < -338) continue;
          if (mz >= 208 && mz <= 226 && mx >= -134 && mx <= -80) continue;

          uvCursor = addCurbBoxSegment(
            curbGeos,
            sx + nx,
            sz + nz,
            ex + nx,
            ez + nz,
            0.22,
            0.28,
            uvCursor
          );
        }
      }
    }
  }

  if (curbGeos.length === 0) return;
  const curbMesh = new THREE.Mesh(mergeBufferGeometries(curbGeos), m.curbStripe);
  curbMesh.name = 'jaipur_striped_curbs';
  curbMesh.receiveShadow = true;
  curbMesh.castShadow = false;
  root.add(curbMesh);
}

// ---------------------------------------------------------------------------
// Roadside Details Outside Gate 2 (Dehmi Kalan Road — YouTube tour verified)
// 1. MUJ Bus/Auto Waiting Shelter at (-85, 0, 218), rotY = -1.101
// 2. Roadside "FOOD TROLLI" Tapri Dhaba at (-128, 0, 214), rotY = 2.041
// ---------------------------------------------------------------------------
function buildGate2RoadsideDetails(root: THREE.Group): void {
  const m = getMaterials();

  const localToWorldXZ = (
    gx: number,
    gz: number,
    rotY: number,
    lx: number,
    lz: number
  ): [number, number] => {
    const c = Math.cos(rotY);
    const s = Math.sin(rotY);
    return [gx + lx * c + lz * s, gz - lx * s + lz * c];
  };

  const addRotatedBoxCollider = (
    gx: number,
    gz: number,
    rotY: number,
    lx: number,
    ly: number,
    lz: number,
    sx: number,
    sy: number,
    sz: number,
    label: string
  ): void => {
    const [wx, wz] = localToWorldXZ(gx, gz, rotY, lx, lz);
    const absC = Math.abs(Math.cos(rotY));
    const absS = Math.abs(Math.sin(rotY));
    addBoxCollider(wx, ly, wz, sx * absC + sz * absS, sy, sx * absS + sz * absC, label);
  };

  const yellowSteelMat = new THREE.MeshStandardMaterial({
    color: 0xeab308,
    roughness: 0.38,
    metalness: 0.45,
  });
  const redFasciaMat = new THREE.MeshStandardMaterial({
    color: 0xb91c1c,
    roughness: 0.42,
    metalness: 0.25,
  });
  const whiteRoofMat = new THREE.MeshStandardMaterial({
    color: 0xf4f4f5,
    roughness: 0.55,
    metalness: 0.2,
  });
  const benchRedMat = new THREE.MeshStandardMaterial({
    color: 0x991b1b,
    roughness: 0.65,
    metalness: 0.08,
  });
  const backGlassMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.25,
    metalness: 0.5,
    transparent: true,
    opacity: 0.55,
  });

  // ---- 1. MUJ Bus / Auto Waiting Shelter at (-85, 0, 218), rotY = -1.101 ----
  const shelterX = -85;
  const shelterZ = 218;
  const shelterRotY = -1.101;
  const shelter = new THREE.Group();
  shelter.name = 'muj_bus_waiting_shelter';
  shelter.position.set(shelterX, 0, shelterZ);
  shelter.rotation.y = shelterRotY;

  const sPlinth = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.16, 3.0), m.concrete);
  sPlinth.position.y = 0.08;
  sPlinth.receiveShadow = true;
  shelter.add(sPlinth);

  // Subtle striped front curb lip
  const sLip = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.18, 0.22), m.curbStripe);
  sLip.position.set(0, 0.09, 1.5);
  shelter.add(sLip);

  // 4 front & 4 back yellow tubular steel poles
  const poleXs = [-3.1, -1.05, 1.05, 3.1];
  const backPoleGeo = new THREE.CylinderGeometry(0.08, 0.08, 2.75, 10);
  const frontPoleGeo = new THREE.CylinderGeometry(0.08, 0.08, 3.0, 10);
  const basePlateGeo = new THREE.BoxGeometry(0.28, 0.06, 0.28);

  for (const px of poleXs) {
    const bp = new THREE.Mesh(backPoleGeo, yellowSteelMat);
    bp.position.set(px, 0.16 + 1.375, -1.18);
    shelter.add(bp);
    const bpBase = new THREE.Mesh(basePlateGeo, m.darkMetal);
    bpBase.position.set(px, 0.19, -1.18);
    shelter.add(bpBase);

    if (px === -3.1 || px === 3.1) {
      const fp = new THREE.Mesh(frontPoleGeo, yellowSteelMat);
      fp.position.set(px, 0.16 + 1.5, 1.15);
      shelter.add(fp);
      const fpBase = new THREE.Mesh(basePlateGeo, m.darkMetal);
      fpBase.position.set(px, 0.19, 1.15);
      shelter.add(fpBase);
    }
  }

  // Back wind screen & horizontal rails
  const backPanel = new THREE.Mesh(new THREE.BoxGeometry(6.1, 1.65, 0.06), backGlassMat);
  backPanel.position.set(0, 1.28, -1.18);
  shelter.add(backPanel);
  const railLow = new THREE.Mesh(new THREE.BoxGeometry(6.3, 0.08, 0.12), yellowSteelMat);
  railLow.position.set(0, 0.45, -1.18);
  const railTop = railLow.clone();
  railTop.position.y = 2.12;
  shelter.add(railLow, railTop);

  // Sloped red-and-white metal canopy roof
  const roofGroup = new THREE.Group();
  roofGroup.position.set(0, 3.06, 0.02);
  roofGroup.rotation.x = -0.11; // higher toward front (+Z)
  const roofDeck = new THREE.Mesh(new THREE.BoxGeometry(7.8, 0.14, 3.4), whiteRoofMat);
  roofDeck.castShadow = true;
  roofDeck.receiveShadow = true;
  roofGroup.add(roofDeck);
  const roofStripe = new THREE.Mesh(new THREE.BoxGeometry(7.84, 0.18, 0.6), redFasciaMat);
  roofStripe.position.set(0, 0.06, 1.44);
  roofGroup.add(roofStripe);
  shelter.add(roofGroup);

  // Front fascia sign: "MANIPAL UNIVERSITY JAIPUR"
  const shelterSignTex = createSignTexture(
    'MANIPAL UNIVERSITY JAIPUR',
    'BUS & AUTO WAITING SHELTER  •  GATE NO. 2',
    {
      bg: '#b91c1c',
      fg: '#ffffff',
      accent: '#fde047',
      width: 1024,
      height: 192,
    }
  );
  const shelterSignMat = new THREE.MeshStandardMaterial({
    map: shelterSignTex,
    roughness: 0.4,
    metalness: 0.08,
  });
  const fascia = new THREE.Mesh(new THREE.BoxGeometry(7.8, 0.56, 0.14), [
    redFasciaMat,
    redFasciaMat,
    redFasciaMat,
    redFasciaMat,
    shelterSignMat,
    whiteRoofMat,
  ]);
  fascia.position.set(0, 3.24, 1.66);
  shelter.add(fascia);

  // 2 red slatted wooden benches inside shelter
  for (const bx of [-1.75, 1.75]) {
    const bench = new THREE.Group();
    bench.position.set(bx, 0.16, -0.42);
    for (const lx of [-0.95, 0.95]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.45, 0.54), m.darkMetal);
      leg.position.set(lx, 0.225, 0);
      bench.add(leg);
      const backLeg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.48, 0.08), m.darkMetal);
      backLeg.position.set(lx, 0.68, -0.24);
      backLeg.rotation.x = -0.16;
      bench.add(backLeg);
    }
    for (const sz of [-0.17, 0, 0.17]) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.06, 0.14), benchRedMat);
      slat.position.set(0, 0.46, sz);
      bench.add(slat);
    }
    for (const by of [0.68, 0.86]) {
      const bSlat = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.13, 0.05), benchRedMat);
      bSlat.position.set(0, by, -0.26);
      bSlat.rotation.x = -0.16;
      bench.add(bSlat);
    }
    shelter.add(bench);
  }

  root.add(shelter);

  // Rotated world-space colliders for shelter back wall, benches & front poles
  const [swA_x, swA_z] = localToWorldXZ(shelterX, shelterZ, shelterRotY, -3.05, -1.18);
  const [swB_x, swB_z] = localToWorldXZ(shelterX, shelterZ, shelterRotY, 3.05, -1.18);
  addWallSegment(swA_x, swA_z, swB_x, swB_z, 0.18, 0.1, 2.9, 'Bus Shelter Back Wall');
  addRotatedBoxCollider(shelterX, shelterZ, shelterRotY, -1.75, 0.55, -0.42, 2.4, 0.95, 0.72, 'Bus Shelter Bench N');
  addRotatedBoxCollider(shelterX, shelterZ, shelterRotY, 1.75, 0.55, -0.42, 2.4, 0.95, 0.72, 'Bus Shelter Bench S');
  addRotatedBoxCollider(shelterX, shelterZ, shelterRotY, -3.1, 1.6, 1.15, 0.3, 3.0, 0.3, 'Bus Shelter Pole N');
  addRotatedBoxCollider(shelterX, shelterZ, shelterRotY, 3.1, 1.6, 1.15, 0.3, 3.0, 0.3, 'Bus Shelter Pole S');

  // ---- 2. Roadside "FOOD TROLLI" Tapri Dhaba at (-128, 0, 214), rotY = 2.041 ----
  const dhabaX = -128;
  const dhabaZ = 214;
  const dhabaRotY = 2.041;
  const dhaba = new THREE.Group();
  dhaba.name = 'food_trolli_tapri_dhaba';
  dhaba.position.set(dhabaX, 0, dhabaZ);
  dhaba.rotation.y = dhabaRotY;

  const kioskCreamMat = new THREE.MeshStandardMaterial({ color: 0xf7e7c1, roughness: 0.72 });
  const corrugatedMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.52, metalness: 0.62 });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.28, metalness: 0.85 });
  const coolerMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.6, metalness: 0.22 });
  const potMat = new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.88 });

  // Ground plinth
  const dPlinth = new THREE.Mesh(new THREE.BoxGeometry(7.8, 0.14, 4.4), m.concrete);
  dPlinth.position.set(0, 0.07, 0.2);
  dPlinth.receiveShadow = true;
  dhaba.add(dPlinth);

  // Main tapri stall body (back & enclosed lower counter)
  const stallBody = new THREE.Mesh(new THREE.BoxGeometry(5.6, 2.35, 2.1), kioskCreamMat);
  stallBody.position.set(-0.3, 1.32, -0.75);
  stallBody.castShadow = true;
  stallBody.receiveShadow = true;
  dhaba.add(stallBody);

  // Mustard accent lower skirt band
  const stallSkirt = new THREE.Mesh(new THREE.BoxGeometry(5.68, 0.95, 2.18), yellowSteelMat);
  stallSkirt.position.set(-0.3, 0.62, -0.75);
  dhaba.add(stallSkirt);

  // Open service window & stainless counter ledge facing West (+Z local)
  const counterBack = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.95, 0.12), m.darkMetal);
  counterBack.position.set(-0.3, 1.68, 0.28);
  dhaba.add(counterBack);
  const counterLedge = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.09, 0.65), steelMat);
  counterLedge.position.set(-0.3, 1.15, 0.45);
  dhaba.add(counterLedge);

  // Tea urn & glass snack display box on counter
  const teaUrn = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 0.48, 12), steelMat);
  teaUrn.position.set(-1.6, 1.43, 0.42);
  dhaba.add(teaUrn);
  const snackCase = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.46, 0.42), backGlassMat);
  snackCase.position.set(0.85, 1.42, 0.45);
  dhaba.add(snackCase);

  // Sloped corrugated-metal awning roof overhanging counter & front seating
  const awning = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.08, 3.8), corrugatedMat);
  awning.position.set(-0.1, 2.78, 0.2);
  awning.rotation.x = 0.16;
  awning.castShadow = true;
  awning.receiveShadow = true;
  dhaba.add(awning);

  // Slim iron awning support struts
  for (const ax of [-3.3, 3.1]) {
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 2.48, 8), m.darkMetal);
    strut.position.set(ax, 1.38, 1.9);
    dhaba.add(strut);
  }

  // Prominent mustard-yellow signboard: "FOOD TROLLI • CHAI & MAGGI"
  const trolliSignTex = createSignTexture(
    'FOOD TROLLI',
    'CHAI  •  MAGGI  •  PARATHA  •  COLD DRINKS',
    {
      bg: '#eab308',
      fg: '#1c1917',
      accent: '#b91c1c',
      width: 896,
      height: 192,
    }
  );
  const trolliSignMat = new THREE.MeshStandardMaterial({
    map: trolliSignTex,
    roughness: 0.42,
    metalness: 0.06,
  });
  const trolliSign = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.86, 0.14), [
    redFasciaMat,
    redFasciaMat,
    redFasciaMat,
    redFasciaMat,
    trolliSignMat,
    yellowSteelMat,
  ]);
  trolliSign.position.set(-0.1, 2.98, 2.04);
  dhaba.add(trolliSign);

  // Warm hanging bulb under the tapri awning
  const dBulb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), m.lampBulb);
  dBulb.position.set(-0.3, 2.48, 0.92);
  dhaba.add(dBulb);

  // Desert air cooler box on the side of the kiosk
  const coolerStand = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.55, 0.85), m.darkMetal);
  coolerStand.position.set(3.05, 0.42, -0.8);
  const coolerBox = new THREE.Mesh(new THREE.BoxGeometry(0.92, 1.12, 0.92), coolerMat);
  coolerBox.position.set(3.05, 1.25, -0.8);
  const coolerVent = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.62, 0.08), m.darkMetal);
  coolerVent.position.set(3.05, 1.32, -0.32);
  dhaba.add(coolerStand, coolerBox, coolerVent);

  // 2 outdoor benches + low wooden chai table in front of counter
  for (const bx of [-1.85, 1.15]) {
    const oBench = new THREE.Group();
    oBench.position.set(bx, 0.14, 1.65);
    const seat = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.08, 0.42), m.wood);
    seat.position.y = 0.44;
    const legA = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.44, 0.36), m.darkMetal);
    legA.position.set(-0.7, 0.22, 0);
    const legB = legA.clone();
    legB.position.x = 0.7;
    oBench.add(seat, legA, legB);
    dhaba.add(oBench);
  }

  // 3 terracotta potted plants flanking corners
  for (const [px, pz] of [[-3.55, 2.05], [3.45, 2.05], [-3.45, -1.45]]) {
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.2, 0.48, 8), potMat);
    pot.position.set(px, 0.38, pz);
    const shrub = new THREE.Mesh(new THREE.DodecahedronGeometry(0.36, 0), m.foliage);
    shrub.position.set(px, 0.78, pz);
    dhaba.add(pot, shrub);
  }

  root.add(dhaba);

  // Solid rotated world-space colliders for Food Trolli kiosk, cooler & outdoor benches
  const [dkA_x, dkA_z] = localToWorldXZ(dhabaX, dhabaZ, dhabaRotY, -2.05, -0.75);
  const [dkB_x, dkB_z] = localToWorldXZ(dhabaX, dhabaZ, dhabaRotY, 1.45, -0.75);
  addWallSegment(dkA_x, dkA_z, dkB_x, dkB_z, 1.12, 0.05, 2.65, 'Food Trolli Kiosk');
  addRotatedBoxCollider(dhabaX, dhabaZ, dhabaRotY, 3.05, 0.95, -0.8, 1.05, 1.9, 1.05, 'Food Trolli Cooler');
  addRotatedBoxCollider(dhabaX, dhabaZ, dhabaRotY, -1.85, 0.45, 1.65, 1.85, 0.68, 0.52, 'Food Trolli Bench N');
  addRotatedBoxCollider(dhabaX, dhabaZ, dhabaRotY, 1.15, 0.45, 1.65, 1.85, 0.68, 0.52, 'Food Trolli Bench S');
}

// ---------------------------------------------------------------------------
// Authentic Open Grand Staircase Plaza at (58, 0, 92) — YouTube step_689_shot_3
// Patterned gray-and-terracotta stone circular deck (r=22m, y=0.032) +
// 2 low circular sandstone planter islands (r=3.2m) on outer flanks only.
// ---------------------------------------------------------------------------
function createGrandPlazaTexture(): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return new THREE.CanvasTexture(canvas);
  }
  const cx = size * 0.5;
  const cy = size * 0.5;
  const maxR = size * 0.5;

  const drawRing = (rIn: number, rOut: number, fill: string): void => {
    ctx.beginPath();
    ctx.arc(cx, cy, rOut * maxR, 0, Math.PI * 2);
    ctx.arc(cx, cy, rIn * maxR, 0, Math.PI * 2, true);
    ctx.fillStyle = fill;
    ctx.fill();
  };

  const drawRadialJoints = (rIn: number, rOut: number, count: number, phase = 0, lw = 2): void => {
    ctx.strokeStyle = 'rgba(42, 34, 30, 0.42)';
    ctx.lineWidth = lw;
    for (let i = 0; i < count; i++) {
      const a = phase + (i / count) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * rIn * maxR, cy + Math.sin(a) * rIn * maxR);
      ctx.lineTo(cx + Math.cos(a) * rOut * maxR, cy + Math.sin(a) * rOut * maxR);
      ctx.stroke();
    }
  };

  // Base warm stone fill
  ctx.fillStyle = '#8b867f';
  ctx.fillRect(0, 0, size, size);

  // Concentric gray-and-terracotta stone bands
  drawRing(0.94, 1.0, '#57534e'); // outer dark Kota rim
  drawRing(0.86, 0.94, '#b85438'); // warm Jaipur terracotta band
  drawRing(0.72, 0.86, '#8d8a84'); // cool gray granite ring
  drawRing(0.66, 0.72, '#dfd1b7'); // cream sandstone inlay

  // Mid alternating gray-and-terracotta radial wedges (24 blocks)
  const wedges = 24;
  for (let i = 0; i < wedges; i++) {
    const a0 = (i / wedges) * Math.PI * 2;
    const a1 = ((i + 1) / wedges) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 0.66 * maxR, a0, a1);
    ctx.arc(cx, cy, 0.48 * maxR, a1, a0, true);
    ctx.closePath();
    ctx.fillStyle = i % 2 === 0 ? '#a94b31' : '#96928b';
    ctx.fill();
  }

  drawRing(0.43, 0.48, '#dfd1b7'); // inner cream ring
  drawRing(0.24, 0.43, '#898680'); // inner gray stone plaza court
  drawRing(0.19, 0.24, '#b9472e'); // terracotta collar

  // Central 16-ray Rajasthani compass medallion
  ctx.beginPath();
  ctx.arc(cx, cy, 0.19 * maxR, 0, Math.PI * 2);
  ctx.fillStyle = '#e8d7bc';
  ctx.fill();

  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const spread = Math.PI / 16;
    const tipR = (i % 2 === 0 ? 0.175 : 0.13) * maxR;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a - spread * 0.65) * 0.055 * maxR, cy + Math.sin(a - spread * 0.65) * 0.055 * maxR);
    ctx.lineTo(cx + Math.cos(a) * tipR, cy + Math.sin(a) * tipR);
    ctx.lineTo(cx + Math.cos(a + spread * 0.65) * 0.055 * maxR, cy + Math.sin(a + spread * 0.65) * 0.055 * maxR);
    ctx.closePath();
    ctx.fillStyle = i % 2 === 0 ? '#b9472e' : '#57534e';
    ctx.fill();
  }
  ctx.beginPath();
  ctx.arc(cx, cy, 0.042 * maxR, 0, Math.PI * 2);
  ctx.fillStyle = '#e8d7bc';
  ctx.fill();
  ctx.strokeStyle = '#57534e';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Subtle concentric & staggered ashlar mortar seams
  for (const r of [0.94, 0.86, 0.79, 0.72, 0.66, 0.48, 0.43, 0.335, 0.24, 0.19]) {
    ctx.beginPath();
    ctx.arc(cx, cy, r * maxR, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(42, 34, 30, 0.45)';
    ctx.lineWidth = r > 0.85 ? 2.5 : 2;
    ctx.stroke();
  }
  drawRadialJoints(0.86, 1.0, 48, 0, 2);
  drawRadialJoints(0.79, 0.86, 40, Math.PI / 40, 1.8);
  drawRadialJoints(0.72, 0.79, 36, 0, 1.8);
  drawRadialJoints(0.48, 0.66, 24, 0, 2.2);
  drawRadialJoints(0.335, 0.43, 28, Math.PI / 28, 1.8);
  drawRadialJoints(0.24, 0.335, 20, 0, 1.8);

  // Subtle mineral stone speckle for close-up realism
  const rng = seededRandom(68903);
  for (let i = 0; i < 6500; i++) {
    const rx = rng() * size;
    const ry = rng() * size;
    const alpha = 0.04 + rng() * 0.06;
    ctx.fillStyle = rng() > 0.5 ? `rgba(255,248,236,${alpha})` : `rgba(28,22,18,${alpha})`;
    ctx.fillRect(rx, ry, 2, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function buildGrandStaircasePlaza(root: THREE.Group): void {
  const m = getMaterials();
  const plazaX = 58;
  const plazaZ = 92;
  const plazaGroup = new THREE.Group();
  plazaGroup.name = 'grand_staircase_open_plaza';
  plazaGroup.position.set(plazaX, 0, plazaZ);
  root.add(plazaGroup);

  // Outer beveled terracotta-stone skirt cylinder under the circular plaza deck
  const skirt = new THREE.Mesh(
    new THREE.CylinderGeometry(22.0, 22.45, 0.062, 72),
    m.sandstoneDark
  );
  skirt.position.y = 0.0;
  skirt.receiveShadow = true;
  plazaGroup.add(skirt);

  // Patterned gray-and-terracotta stone circular plaza deck (r=22m, y=0.032)
  const plazaTex = createGrandPlazaTexture();
  const plazaMat = new THREE.MeshStandardMaterial({
    map: plazaTex,
    roughness: 0.84,
    metalness: 0.03,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
  });
  const deck = new THREE.Mesh(new THREE.CircleGeometry(21.96, 72), plazaMat);
  deck.rotation.x = -Math.PI / 2;
  deck.position.y = 0.032;
  deck.receiveShadow = true;
  plazaGroup.add(deck);

  // Sightline toward Grand Staircase center (47.5, 56)
  const dirX = 47.5 - plazaX;
  const dirZ = 56 - plazaZ;
  const dirLen = Math.hypot(dirX, dirZ) || 1;
  // Perpendicular flank unit vector (keeps central 22m stair approach 100% open!)
  const flankUX = -dirZ / dirLen;
  const flankUZ = dirX / dirLen;
  const flankDist = 14.2;

  const palmTrunkGeo = createPalmTrunkGeometry();
  const palmCrownGeo = createPalmCrownGeometry();

  for (const side of [-1, 1] as const) {
    const ix = side * flankUX * flankDist;
    const iz = side * flankUZ * flankDist;
    const island = new THREE.Group();
    island.position.set(ix, 0, iz);

    // Base terracotta molding ring (r=3.28m)
    const molding = new THREE.Mesh(
      new THREE.CylinderGeometry(3.26, 3.34, 0.14, 32),
      m.sandstoneDark
    );
    molding.position.y = 0.07;
    molding.receiveShadow = true;
    island.add(molding);

    // Low circular sandstone planter wall (r=3.2m)
    const wall = new THREE.Mesh(
      new THREE.CylinderGeometry(3.2, 3.22, 0.56, 32),
      m.sandstone
    );
    wall.position.y = 0.28;
    wall.receiveShadow = true;
    wall.castShadow = true;
    island.add(wall);

    // Projecting light-sandstone seat-wall coping lip
    const coping = new THREE.Mesh(
      new THREE.CylinderGeometry(3.36, 3.34, 0.12, 32),
      m.sandstoneLight
    );
    coping.position.y = 0.62;
    coping.receiveShadow = true;
    island.add(coping);

    // Inner lush turf soil bed
    const turf = new THREE.Mesh(
      new THREE.CylinderGeometry(2.76, 2.76, 0.16, 28),
      m.grass
    );
    turf.position.y = 0.56;
    turf.receiveShadow = true;
    island.add(turf);

    // Ring of ornamental foliage shrubs + magenta bougainvillea clusters
    for (let s = 0; s < 8; s++) {
      const a = (s / 8) * Math.PI * 2 + side * 0.25;
      const sr = 1.65 + (s % 2) * 0.25;
      const sx = Math.cos(a) * sr;
      const sz = Math.sin(a) * sr;
      const shrub = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.68 + (s % 2) * 0.12, 0),
        s % 2 === 0 ? m.foliage : m.foliageLight
      );
      shrub.scale.set(1.15, 0.78, 1.15);
      shrub.position.set(sx, 0.88, sz);
      shrub.receiveShadow = true;
      island.add(shrub);

      if (s % 2 === 0) {
        const bloom = new THREE.Mesh(
          new THREE.DodecahedronGeometry(0.32, 0),
          m.bougainvillea
        );
        bloom.position.set(sx * 0.92, 1.18, sz * 0.92);
        island.add(bloom);
      }
    }

    // Graceful ornamental courtyard palm anchored in center of each outer planter island
    const palm = new THREE.Group();
    palm.position.set(0, 0.54, 0);
    palm.rotation.y = side > 0 ? 1.1 : -2.1;
    palm.scale.setScalar(0.8);
    const trunk = new THREE.Mesh(palmTrunkGeo, m.trunk);
    const crown = new THREE.Mesh(palmCrownGeo, m.foliage);
    trunk.receiveShadow = true;
    crown.receiveShadow = true;
    palm.add(trunk, crown);
    island.add(palm);

    plazaGroup.add(island);

    // Orthogonal overlapping box colliders matching circular r=3.2m planter rim closely
    const wx = plazaX + ix;
    const wz = plazaZ + iz;
    addBoxCollider(wx, 0.6, wz, 5.8, 1.2, 3.8, `Grand Plaza Planter ${side < 0 ? 'W' : 'E'} A`);
    addBoxCollider(wx, 0.6, wz, 3.8, 1.2, 5.8, `Grand Plaza Planter ${side < 0 ? 'W' : 'E'} B`);
  }
}

function buildJoggersParkAndSidewalks(root: THREE.Group): void {
  const m = getMaterials();

  // 1. Exterior Raised Pedestrian Sidewalks along BOTH sides of Dehmi Kalan Road (758426673)
  const mainRoad = REAL_ROADS.find((r) => r.id === 758426673);
  if (mainRoad && mainRoad.points.length >= 2) {
    const sidewalkMat = new THREE.MeshStandardMaterial({
      color: 0xd8cec0,
      roughness: 0.88,
      metalness: 0.02,
    });
    const walkGeos: THREE.BufferGeometry[] = [];
    const sideOffset = getEffectiveRoadWidth(mainRoad) * 0.5 + 1.15; // right outside asphalt edge (8.25m) to fence (10.05m)
    for (const side of [-1, 1] as const) {
      const poly = buildMiterOffsetPolyline(mainRoad.points, side, sideOffset);
      const gaps: [number, number][] =
        side === 1
          ? [
              [96, 128],  // Subway exit cutout
              [136, 196], // Gate 2 biometric plaza + Guard House + Forecourt apron
            ]
          : [
              [96, 128],  // Subway exit cutout
              [142, 196], // GHS Main Gate forecourt apron
            ];
      const spans = clipOffsetPolylineByZ(poly, -320, side === 1 ? 245 : 340, gaps);
      for (const [a, b] of spans) {
        const segGeo = createRibbonGeometry([a, b], 2.2, 0.08);
        if (segGeo.attributes.position && segGeo.attributes.position.count > 0) {
          walkGeos.push(segGeo);
        } else {
          segGeo.dispose();
        }
      }
    }
    if (walkGeos.length > 0) {
      const walkMesh = new THREE.Mesh(mergeBufferGeometries(walkGeos), sidewalkMat);
      walkMesh.name = 'dehmi_kalan_exterior_sidewalks';
      walkMesh.receiveShadow = true;
      walkMesh.castShadow = false;
      root.add(walkMesh);
    }
  }

  // 2. Authentic Jogger's Park inside the real OSM Jogging Track oval (-164, 0, 319)
  const park = new THREE.Group();
  park.name = 'joggers_park';
  const px = -164;
  const pz = 319;
  park.position.set(px, 0, pz);
  park.rotation.y = -0.355; // aligned cleanly with OSM Jogging Track axis

  // Lush manicured inner grass lawn inside track loop
  const lawnGeo = new THREE.ShapeGeometry(
    (() => {
      const s = new THREE.Shape();
      s.absellipse(0, 0, 50, 14, 0, Math.PI * 2, false, 0);
      return s;
    })(),
    36
  );
  lawnGeo.rotateX(-Math.PI / 2);
  const lawnMesh = new THREE.Mesh(lawnGeo, m.grass);
  lawnMesh.position.y = 0.015;
  lawnMesh.receiveShadow = true;
  park.add(lawnMesh);

  // Inner stone promenade walkway & central flowerbed gazebo circle
  const pathGeo = new THREE.BoxGeometry(92, 0.04, 2.8);
  const pathMesh = new THREE.Mesh(pathGeo, m.paver);
  pathMesh.position.y = 0.025;
  pathMesh.receiveShadow = true;
  park.add(pathMesh);

  const hubDisc = new THREE.Mesh(new THREE.CylinderGeometry(5.2, 5.4, 0.24, 24), m.sandstoneLight);
  hubDisc.position.y = 0.12;
  hubDisc.receiveShadow = true;
  park.add(hubDisc);
  const hubFlower = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.4, 0.42, 20), m.foliage);
  hubFlower.position.y = 0.28;
  const hubTop = new THREE.Mesh(new THREE.DodecahedronGeometry(1.4, 1), m.bougainvillea);
  hubTop.scale.set(1.8, 0.65, 1.8);
  hubTop.position.y = 0.85;
  park.add(hubFlower, hubTop);

  // 6 wooden park benches facing inner lawn
  const benchPositions: Array<[number, number, number]> = [
    [-34, -8.5, 0],
    [-16, -8.5, 0],
    [16, -8.5, 0],
    [34, -8.5, 0],
    [-20, 8.5, Math.PI],
    [20, 8.5, Math.PI],
  ];
  for (const [bx, bz, brot] of benchPositions) {
    const b = new THREE.Group();
    b.position.set(bx, 0, bz);
    b.rotation.y = brot;
    const seat = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.09, 0.6), m.wood);
    seat.position.y = 0.48;
    const back = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.45, 0.08), m.wood);
    back.position.set(0, 0.78, -0.26);
    const l1 = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.48, 0.56), m.darkMetal);
    l1.position.set(-0.98, 0.24, 0);
    const l2 = l1.clone();
    l2.position.x = 0.98;
    b.add(seat, back, l1, l2);
    park.add(b);
  }

  // 6 glowing park lamp posts along the central walkway
  for (const lx of [-38, -22, -7, 7, 22, 38]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 3.6, 8), m.darkMetal);
    post.position.set(lx, 1.8, -2.1);
    const globe = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), m.lampBulb);
    globe.position.set(lx, 3.72, -2.1);
    park.add(post, globe);
  }

  // Entrance signboard arch at North edge of Jogger's Park
  const archG = new THREE.Group();
  archG.position.set(0, 0, -14.8);
  for (const ax of [-3.2, 3.2]) {
    const col = new THREE.Mesh(new THREE.BoxGeometry(0.55, 3.8, 0.55), m.sandstone);
    col.position.set(ax, 1.9, 0);
    archG.add(col);
  }
  const archTop = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.85, 0.55), m.sandstoneDark);
  archTop.position.set(0, 3.85, 0);
  archG.add(archTop);
  const parkSignTex = createSignTexture("JOGGER'S PARK", 'WALKING TRACK • GARDENS • FITNESS', {
    bg: '#14532d',
    fg: '#ecfdf5',
    accent: '#4ade80',
    width: 640,
    height: 120,
  });
  const parkSignMat = new THREE.MeshStandardMaterial({ map: parkSignTex, roughness: 0.45, side: THREE.DoubleSide });
  const parkSign = new THREE.Mesh(new THREE.PlaneGeometry(6.6, 0.72), parkSignMat);
  parkSign.position.set(0, 3.85, 0.3);
  const parkSignBack = parkSign.clone();
  parkSignBack.position.z = -0.3;
  parkSignBack.rotation.y = Math.PI;
  archG.add(parkSign, parkSignBack);
  park.add(archG);

  root.add(park);
}

export function buildLandscape(scene: THREE.Scene): void {
  const root = new THREE.Group();
  root.name = 'campus_landscape';

  const spatialIdx = buildSpatialIndex();
  buildGroundAndSubwayCutouts(root);
  buildJoggersParkAndSidewalks(root);
  buildRealRoads(root);
  buildStripedCurbs(root);
  buildGrandStaircasePlaza(root);
  const fenceSpans = buildPerimeterWalls(root);
  populateInstancedProps(root, spatialIdx, fenceSpans);
  buildGate2RoadsideDetails(root);
  buildSignposts(root);

  scene.add(root);
}
