import type { ColliderBox, GroundInfo } from '@/types/campus';

// Real-world GPS-aligned bounds of Manipal University Jaipur (Origin: 26.8430°N, 75.5650°E)
// +X = East, -Z = North
export const WORLD_BOUNDS = {
  minX: -455,
  maxX: 275,
  minZ: -365,
  maxZ: 435,
};

// Exact Subway underpass geometry connecting Academic Campus (East) <-> GHS Hostels (West)
export const SUBWAY_START: readonly [number, number] = [-132, 108];
export const SUBWAY_END: readonly [number, number] = [-172, 122];
export const SUBWAY_LEN = Math.hypot(SUBWAY_END[0] - SUBWAY_START[0], SUBWAY_END[1] - SUBWAY_START[1]); // ~42.38m
export const SUBWAY_UX = (SUBWAY_END[0] - SUBWAY_START[0]) / SUBWAY_LEN;
export const SUBWAY_UZ = (SUBWAY_END[1] - SUBWAY_START[1]) / SUBWAY_LEN;
export const SUBWAY_HALF_WIDTH = 4.8;
export const SUBWAY_DEPTH = -4.2;

// Exact angled Grand Staircase rising over the 2-story Old Mess to elevated y=10.4m rooftop platform
export const STAIRS_START: readonly [number, number] = [54, 73];
export const STAIRS_END: readonly [number, number] = [43, 44];
export const STAIRS_LEN = Math.hypot(STAIRS_END[0] - STAIRS_START[0], STAIRS_END[1] - STAIRS_START[1]); // ~31.02m
export const STAIRS_UX = (STAIRS_END[0] - STAIRS_START[0]) / STAIRS_LEN;
export const STAIRS_UZ = (STAIRS_END[1] - STAIRS_START[1]) / STAIRS_LEN;
export const STAIRS_HALF_WIDTH = 22.0;
export const STAIRS_TOP_Y = 10.4;

interface WallSegment {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  halfThick: number;
  minY: number;
  maxY: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  label: string;
}

interface SolidPolygon {
  poly: readonly [number, number][];
  minY: number;
  maxY: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  label: string;
}

const colliders: ColliderBox[] = [];
const wallSegments: WallSegment[] = [];
const solidPolygons: SolidPolygon[] = [];

export function clearColliders(): void {
  colliders.length = 0;
  wallSegments.length = 0;
  solidPolygons.length = 0;
}

export function addCollider(
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  minZ: number,
  maxZ: number,
  label = ''
): void {
  colliders.push({
    minX: Math.min(minX, maxX),
    maxX: Math.max(minX, maxX),
    minY: Math.min(minY, maxY),
    maxY: Math.max(minY, maxY),
    minZ: Math.min(minZ, maxZ),
    maxZ: Math.max(minZ, maxZ),
    label,
  });
}

export function addBoxCollider(
  cx: number,
  cy: number,
  cz: number,
  sx: number,
  sy: number,
  sz: number,
  label = ''
): void {
  addCollider(
    cx - sx / 2,
    cx + sx / 2,
    cy - sy / 2,
    cy + sy / 2,
    cz - sz / 2,
    cz + sz / 2,
    label
  );
}

/**
 * Registers an impenetrable thick wall segment between (ax, az) and (bx, bz)
 * with exact circle-vs-capsule sliding collision at any orientation angle.
 */
export function addWallSegment(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  halfThick: number,
  minY: number,
  maxY: number,
  label = ''
): void {
  const pad = Math.max(0.08, halfThick);
  wallSegments.push({
    ax,
    az,
    bx,
    bz,
    halfThick: pad,
    minY: Math.min(minY, maxY),
    maxY: Math.max(minY, maxY),
    minX: Math.min(ax, bx) - pad,
    maxX: Math.max(ax, bx) + pad,
    minZ: Math.min(az, bz) - pad,
    maxZ: Math.max(az, bz) + pad,
    label,
  });
}

/**
 * Registers a mathematically solid polygon building: blocks ALL perimeter edges
 * AND immediately ejects any point found inside outward along the closest edge normal.
 */
export function addSolidPolygon(
  poly: readonly [number, number][],
  minY: number,
  maxY: number,
  label = ''
): void {
  if (poly.length < 3) return;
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
  solidPolygons.push({
    poly,
    minY: Math.min(minY, maxY),
    maxY: Math.max(minY, maxY),
    minX,
    maxX,
    minZ,
    maxZ,
    label,
  });
}

function insidePoly(x: number, z: number, poly: readonly [number, number][]): boolean {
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

function closestPointOnSegment(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): [number, number, number] {
  const abx = bx - ax;
  const abz = bz - az;
  const lenSq = abx * abx + abz * abz;
  if (lenSq < 1e-8) {
    const dx = px - ax;
    const dz = pz - az;
    return [ax, az, dx * dx + dz * dz];
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / lenSq));
  const cx = ax + abx * t;
  const cz = az + abz * t;
  const dx = px - cx;
  const dz = pz - cz;
  return [cx, cz, dx * dx + dz * dz];
}

export function getColliders(): readonly ColliderBox[] {
  return colliders;
}

export function resolveCollisions(
  pos: { x: number; y: number; z: number },
  radius = 0.55,
  height = 1.7
): void {
  pos.x = Math.max(WORLD_BOUNDS.minX + radius, Math.min(WORLD_BOUNDS.maxX - radius, pos.x));
  pos.z = Math.max(WORLD_BOUNDS.minZ + radius, Math.min(WORLD_BOUNDS.maxZ - radius, pos.z));

  const footY = pos.y + 0.35;
  const headY = pos.y + height;

  for (let iter = 0; iter < 3; iter++) {
    // 1. Axis-aligned boxes (gates, pillars, desks, furniture)
    for (let i = 0; i < colliders.length; i++) {
      const b = colliders[i];
      if (headY <= b.minY || footY >= b.maxY) continue;

      const closestX = Math.max(b.minX, Math.min(pos.x, b.maxX));
      const closestZ = Math.max(b.minZ, Math.min(pos.z, b.maxZ));
      const dx = pos.x - closestX;
      const dz = pos.z - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < radius * radius) {
        if (distSq > 0.00001) {
          const dist = Math.sqrt(distSq);
          const overlap = radius - dist;
          pos.x += (dx / dist) * overlap;
          pos.z += (dz / dist) * overlap;
        } else {
          const left = pos.x - b.minX;
          const right = b.maxX - pos.x;
          const front = pos.z - b.minZ;
          const back = b.maxZ - pos.z;
          const m = Math.min(left, right, front, back);
          if (m === left) pos.x = b.minX - radius;
          else if (m === right) pos.x = b.maxX + radius;
          else if (m === front) pos.z = b.minZ - radius;
          else pos.z = b.maxZ + radius;
        }
      }
    }

    // 2. Oriented thick wall segments (rooms, corridors, subway walls, fences)
    for (let i = 0; i < wallSegments.length; i++) {
      const w = wallSegments[i];
      if (headY <= w.minY || footY >= w.maxY) continue;
      if (
        pos.x < w.minX - radius ||
        pos.x > w.maxX + radius ||
        pos.z < w.minZ - radius ||
        pos.z > w.maxZ + radius
      ) {
        continue;
      }

      const [cx, cz, distSq] = closestPointOnSegment(pos.x, pos.z, w.ax, w.az, w.bx, w.bz);
      const minDist = radius + w.halfThick;
      if (distSq < minDist * minDist) {
        if (distSq > 1e-6) {
          const dist = Math.sqrt(distSq);
          const overlap = minDist - dist;
          pos.x += ((pos.x - cx) / dist) * overlap;
          pos.z += ((pos.z - cz) / dist) * overlap;
        } else {
          // Exactly on centerline: eject perpendicular
          const abx = w.bx - w.ax;
          const abz = w.bz - w.az;
          const len = Math.hypot(abx, abz) || 1;
          pos.x += (-abz / len) * minDist;
          pos.z += (abx / len) * minDist;
        }
      }
    }

    // 3. Solid building polygons (zero pass-through, even on diagonals!)
    for (let i = 0; i < solidPolygons.length; i++) {
      const sp = solidPolygons[i];
      if (headY <= sp.minY || footY >= sp.maxY) continue;
      if (
        pos.x < sp.minX - radius ||
        pos.x > sp.maxX + radius ||
        pos.z < sp.minZ - radius ||
        pos.z > sp.maxZ + radius
      ) {
        continue;
      }

      const poly = sp.poly;
      const n = poly.length;
      const isInside = insidePoly(pos.x, pos.z, poly);

      if (isInside) {
        // Find closest edge and push cleanly outside + radius
        let bestDistSq = Infinity;
        let bestCx = pos.x;
        let bestCz = pos.z;
        for (let e = 0; e < n; e++) {
          const a = poly[e];
          const b = poly[(e + 1) % n];
          const [cx, cz, dSq] = closestPointOnSegment(pos.x, pos.z, a[0], a[1], b[0], b[1]);
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestCx = cx;
            bestCz = cz;
          }
        }
        const dx = bestCx - pos.x;
        const dz = bestCz - pos.z;
        const dist = Math.sqrt(bestDistSq);
        if (dist > 1e-4) {
          const push = dist + radius + 0.08;
          pos.x += (dx / dist) * push;
          pos.z += (dz / dist) * push;
        } else {
          pos.x += radius + 0.1;
        }
      } else {
        // Outside: push away from any edge closer than radius
        const rSq = radius * radius;
        for (let e = 0; e < n; e++) {
          const a = poly[e];
          const b = poly[(e + 1) % n];
          const [cx, cz, dSq] = closestPointOnSegment(pos.x, pos.z, a[0], a[1], b[0], b[1]);
          if (dSq < rSq && dSq > 1e-6) {
            const dist = Math.sqrt(dSq);
            const overlap = radius - dist;
            pos.x += ((pos.x - cx) / dist) * overlap;
            pos.z += ((pos.z - cz) / dist) * overlap;
          }
        }
      }
    }
  }
}

export function projectOnSubway(x: number, z: number): { s: number; t: number } {
  const dx = x - SUBWAY_START[0];
  const dz = z - SUBWAY_START[1];
  const s = dx * SUBWAY_UX + dz * SUBWAY_UZ;
  const t = -dx * SUBWAY_UZ + dz * SUBWAY_UX;
  return { s, t };
}

export function projectOnStairs(x: number, z: number): { s: number; t: number } {
  const dx = x - STAIRS_START[0];
  const dz = z - STAIRS_START[1];
  const s = dx * STAIRS_UX + dz * STAIRS_UZ;
  const t = -dx * STAIRS_UZ + dz * STAIRS_UX;
  return { s, t };
}

// Interior floor rectangles & oriented polygons populated cleanly to match src/engine/world/interiors.ts
export interface InteriorFloorZone {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  y: number;
  surface: GroundInfo['surface'];
  label: string;
}

export interface InteriorPolyZone {
  poly: readonly [number, number][];
  y: number;
  surface: GroundInfo['surface'];
  label: string;
}

const interiorZones: InteriorFloorZone[] = [];
const interiorPolyZones: InteriorPolyZone[] = [];

export function clearInteriorZones(): void {
  interiorZones.length = 0;
  interiorPolyZones.length = 0;
}

export function registerInteriorZone(zone: InteriorFloorZone): void {
  interiorZones.push(zone);
}

export function registerInteriorPolyZone(zone: InteriorPolyZone): void {
  interiorPolyZones.push(zone);
}

export function getGroundInfo(x: number, z: number, currentY = 0): GroundInfo {
  // 1. Real Walkable Subway (Underpass) between Academic side (-132,108) and GHS (-172,122)
  const sub = projectOnSubway(x, z);
  if (Math.abs(sub.t) <= SUBWAY_HALF_WIDTH && sub.s >= 0 && sub.s <= SUBWAY_LEN) {
    if (sub.s < 12) {
      return { y: SUBWAY_DEPTH * (sub.s / 12), surface: 'underpass' };
    }
    if (sub.s > 30) {
      const rem = (SUBWAY_LEN - sub.s) / (SUBWAY_LEN - 30);
      return { y: SUBWAY_DEPTH * Math.max(0, Math.min(1, rem)), surface: 'underpass' };
    }
    if (currentY < -1.0) {
      return { y: SUBWAY_DEPTH, surface: 'underpass' };
    }
    return { y: 0, surface: 'asphalt' };
  }

  // 2. Real Angled Grand Staircase (44 steps -> y=10.4m) over the 2-Story Old Mess beneath!
  const st = projectOnStairs(x, z);
  if (Math.abs(st.t) <= STAIRS_HALF_WIDTH && st.s >= 0 && st.s <= STAIRS_LEN) {
    return { y: STAIRS_TOP_Y * (st.s / STAIRS_LEN), surface: 'stone' };
  }
  // Elevated Grand Staircase Rooftop Platform (s in (STAIRS_LEN, 88], t in [-20.5, 24.5], y = 10.4m)
  if (
    st.s > STAIRS_LEN &&
    st.s <= 88.0 &&
    st.t >= -20.5 &&
    st.t <= 24.5 &&
    (currentY >= 8.0 || st.s <= STAIRS_LEN + 3.0)
  ) {
    // Central raised viewing dais (s in [52, 64], |t| <= 10) -> y = STAIRS_TOP_Y + 1.0 (11.4m)
    if (st.s >= 52.0 && st.s <= 64.0 && Math.abs(st.t) <= 10.0) {
      return { y: STAIRS_TOP_Y + 1.0, surface: 'stone' };
    }
    // 2m transition steps framing the central dais
    if (st.s >= 50.0 && st.s <= 66.0 && Math.abs(st.t) <= 12.0) {
      const ds = Math.max(0, 52.0 - st.s, st.s - 64.0);
      const dt = Math.max(0, Math.abs(st.t) - 10.0);
      const f = 1 - Math.max(ds, dt) / 2.0;
      return { y: STAIRS_TOP_Y + Math.max(0, Math.min(1, f)) * 1.0, surface: 'stone' };
    }
    return { y: STAIRS_TOP_Y, surface: 'stone' };
  }
  // 2-Story Old Mess DIRECTLY BENEATH the Grand Staircase Platform (s in [34, 86], t in [-19.5, 24.5], currentY < 8.0)
  if (st.s >= 34.0 && st.s <= 86.0 && st.t >= -19.5 && st.t <= 24.5 && currentY < 8.0) {
    const onLeftStair = st.t >= -17.4 && st.t <= -14.2;
    const onRightStair = st.t >= 19.8 && st.t <= 23.0;
    if (st.s >= 42.0 && st.s <= 58.0 && (onLeftStair || onRightStair)) {
      const f = Math.max(0, Math.min(1, (st.s - 42.0) / 16.0));
      return { y: 5.2 * f, surface: 'stone' };
    }
    if (currentY >= 3.0) {
      return { y: 5.2, surface: 'marble' };
    }
    return { y: 0, surface: 'marble' };
  }

  // 2b. Walkable interior stairs & mezzanines for Knowledge Centre, Blue Spring & Blue Dove
  {
    const kcRot = Math.atan2(-0.948, 0.316);
    const kcCos = Math.cos(kcRot);
    const kcSin = Math.sin(kcRot);
    const kdx = x - 177.5;
    const kdz = z - 61.0;
    const klx = kdx * kcCos - kdz * kcSin;
    const klz = kdx * kcSin + kdz * kcCos;
    if (Math.abs(klx) <= 27 && Math.abs(klz) <= 28) {
      if (klx >= 9.2 && klx <= 12.6 && klz >= -5.8 && klz <= 6.2) {
        const t = Math.max(0, Math.min(1, (6.2 - klz) / 12.0));
        return { y: 0.25 + 4.35 * t, surface: 'marble' };
      }
      if (currentY >= 2.6 && Math.hypot((klx + 3.0) / 9.5, klz / 10.5) >= 1.0) {
        const kcZone = interiorPolyZones.find((pz) => pz.label === 'New Knowledge Centre');
        if (kcZone && insidePoly(x, z, kcZone.poly)) {
          return { y: 4.6, surface: 'marble' };
        }
      }
    }
  }
  {
    const bsRot = Math.atan2(0.341, 0.940);
    const bsCos = Math.cos(bsRot);
    const bsSin = Math.sin(bsRot);
    const bdx = x + 338.65;
    const bdz = z - 195.45;
    const blx = bdx * bsCos - bdz * bsSin;
    const blz = bdx * bsSin + bdz * bsCos;
    if (blx >= 13.0 && blx <= 16.6 && blz >= -20.0 && blz <= -7.0) {
      const t = Math.max(0, Math.min(1, (-7.0 - blz) / 13.0));
      return { y: 0.25 + 5.15 * t, surface: 'marble' };
    }
    if (currentY >= 3.2) {
      const bsZone = interiorPolyZones.find((pz) => pz.label === 'Blue Spring Mess & Gym');
      if (bsZone && insidePoly(x, z, bsZone.poly)) {
        return { y: 5.4, surface: 'marble' };
      }
    }
  }
  {
    const bdRot = Math.atan2(0.937, -0.350);
    const bdCos = Math.cos(bdRot);
    const bdSin = Math.sin(bdRot);
    const ddx = x + 318.1;
    const ddz = z - 289.1;
    const dlx = ddx * bdCos - ddz * bdSin;
    const dlz = ddx * bdSin + ddz * bdCos;
    if (dlx >= 14.6 && dlx <= 18.0 && dlz >= -12.6 && dlz <= -1.6) {
      const t = Math.max(0, Math.min(1, (-1.6 - dlz) / 11.0));
      return { y: 0.25 + 5.15 * t, surface: 'marble' };
    }
    if (currentY >= 3.2) {
      const bdZone = interiorPolyZones.find((pz) => pz.label === 'Blue Dove Mess & Gym');
      if (bdZone && insidePoly(x, z, bdZone.poly)) {
        return { y: 5.4, surface: 'marble' };
      }
    }
  }

  // 3. Registered furnished interior rooms (rectangular & rotated OSM polygons)
  for (let i = 0; i < interiorPolyZones.length; i++) {
    const pz = interiorPolyZones[i];
    if (insidePoly(x, z, pz.poly)) {
      return { y: pz.y, surface: pz.surface };
    }
  }
  for (let i = 0; i < interiorZones.length; i++) {
    const zInfo = interiorZones[i];
    if (x >= zInfo.minX && x <= zInfo.maxX && z >= zInfo.minZ && z <= zInfo.maxZ) {
      return { y: zInfo.y, surface: zInfo.surface };
    }
  }

  // 4. Dome Building Exterior Steps (front North, VIP South, right-side East), Raised Plinth (y=1.2), & Atrium Balcony (y=5.45)
  if (x >= 85 && x <= 99 && z >= 128 && z <= 134) {
    return { y: 1.2 * ((z - 128) / 6), surface: 'stone' };
  }
  if (x >= 86 && x <= 98 && z >= 170 && z <= 176) {
    return { y: 1.2 * ((176 - z) / 6), surface: 'stone' };
  }
  if (x >= 110.5 && x <= 117.5 && z >= 126 && z <= 134) {
    return { y: 1.2 * ((z - 126) / 8), surface: 'stone' };
  }
  if (x >= 110.5 && x <= 117.5 && z >= 134 && z <= 146) {
    return { y: 1.2, surface: 'stone' };
  }
  if (x >= 74 && x <= 110 && z >= 134 && z <= 170) {
    // East grand marble staircase climbing from y=1.2 (z=159) up to y=5.45 (z=143)
    if (x >= 104.5 && x <= 109.2 && z >= 143 && z <= 159) {
      const t = (159 - z) / 16;
      return { y: 1.2 + (5.45 - 1.2) * t, surface: 'marble' };
    }
    // 2nd-floor circular atrium balcony ring when player is upstairs
    if (currentY >= 3.4 && Math.hypot(x - 92, z - 152) >= 8.2) {
      return { y: 5.45, surface: 'marble' };
    }
    return { y: 1.2, surface: 'marble' };
  }
  if (Math.hypot(x - 92, z - 152) < 18.5) {
    return { y: 1.2, surface: 'marble' };
  }
  if (x >= 10 && x <= 74 && z >= 150 && z <= 178) {
    return { y: 1.2, surface: 'marble' };
  }

  // 4b. Dr. Ramdas Pai Open-Air Amphitheatre in AB2 Courtyard (center 114, -24, yaw -0.38)
  {
    const dx = x - 114;
    const dz = z + 24;
    const r = Math.hypot(dx, dz);
    if (r <= 19.2) {
      const c = Math.cos(-0.38);
      const s = Math.sin(-0.38);
      const lz = dx * s + dz * c;
      if (r <= 7.4) {
        return { y: 0.45, surface: 'stone' };
      }
      if (lz <= 4.0) {
        const tier = Math.min(6, Math.floor((r - 7.4) / 1.65));
        return { y: (tier + 1) * 0.34, surface: 'stone' };
      }
    }
  }

  // 5. Real Cricket Ground & Soccer Field turf
  if (Math.hypot(x + 84, z + 283) < 76) {
    return { y: 0, surface: 'grass' };
  }
  if (x >= 6 && x <= 54 && z >= -186 && z <= -134) {
    return { y: 0, surface: 'grass' };
  }

  // 6. Dehmi Kalan / MUJ Connecting Road
  if (x < -120 && x > -220 && z > 60 && z < 230) {
    return { y: 0, surface: 'asphalt' };
  }

  return { y: 0, surface: 'stone' };
}

export function getZoneName(x: number, y: number, z: number): string {
  // Subway check
  const sub = projectOnSubway(x, z);
  if (Math.abs(sub.t) <= 6.5 && sub.s >= -3 && sub.s <= SUBWAY_LEN + 3 && y < -0.9) {
    return 'Student Subway (Underpass)';
  }

  // Registered interior rooms first (exact room name, with mezzanine labels when upstairs!)
  for (let i = interiorPolyZones.length - 1; i >= 0; i--) {
    const pz = interiorPolyZones[i];
    if (insidePoly(x, z, pz.poly) && Math.abs(y - pz.y) < 12.0) {
      if (pz.label === 'New Knowledge Centre' && y >= 3.2) {
        return 'New Knowledge Centre — Level 1 Atrium';
      }
      if (pz.label === 'Blue Spring Mess & Gym' && y >= 3.2) {
        return 'Blue Spring Mess — Open 1st Floor & Gym';
      }
      if (pz.label === 'Blue Dove Mess & Gym' && y >= 3.2) {
        return 'Blue Dove Mess — Open 1st Floor & Gym';
      }
      return pz.label;
    }
  }
  for (let i = interiorZones.length - 1; i >= 0; i--) {
    const zi = interiorZones[i];
    if (x >= zi.minX && x <= zi.maxX && z >= zi.minZ && z <= zi.maxZ && Math.abs(y - zi.y) < 4.5) {
      return zi.label;
    }
  }

  // Stacked Grand Staircase (y>=8.0) & 2-Story Old Mess directly beneath (s∈[34,88])
  const st = projectOnStairs(x, z);
  if (st.s >= 34.0 && st.s <= 88.0 && st.t >= -20.5 && st.t <= 24.5) {
    if (y >= 8.0) return 'Grand Staircase Rooftop Terrace';
    return y >= 3.2 ? 'Old Mess — 1st Floor Food Court' : 'Old Mess — Ground (Nescafé & CCD)';
  }
  if (Math.abs(st.t) <= 24 && st.s >= -6 && st.s <= STAIRS_LEN + 4) {
    return 'The Grand Staircase';
  }

  // GHS Residential Campus (West side of Dehmi Kalan Connecting Road)
  if (x < -158) {
    if (Math.hypot(x + 154, z - 159) < 16) return 'GHS Main Gate (Good Host Spaces)';
    if (Math.hypot(x + 258, z - 224) < 18) return 'TEDx Chowk (GHS)';
    if (Math.hypot(x + 338.6, z - 195.5) < 28) return 'Blue Spring Mess & Gym';
    if (Math.hypot(x + 318.1, z - 289.1) < 28) return 'Blue Dove Mess & Gym';
    if (z > 235) return 'GHS Girls’ Hostels (G2–G4)';
    if (x < -340 && z > 85 && z < 165) return 'B7 Boys’ Hostel & Futsal';
    if (z > 15 && z < 65 && x < -230) return 'Hostel Blocks B8–B10';
    if (z < 20 && x > -225) return 'BABA Food Court & NBC';
    if (z > 65 && z < 190) return 'GHS Boys’ Hostels (B1–B6)';
    return 'GHS Hostel Central Street';
  }

  // Dehmi Kalan Connecting Road & Roadside Tapris
  if (x >= -158 && x <= -122 && z >= 60 && z <= 220) {
    return 'MUJ–GHS Connecting Road';
  }

  if (z > 315) return 'Faculty Apartments & Courts';

  if (z < -215) {
    if (x < -10) return 'MUJ Cricket Ground & Track';
    if (x > 75) return 'Boxing & MMA Arena';
    return 'Tennis, Volleyball & Badminton';
  }

  if (Math.hypot(x - 120, z - 243) < 28) return 'VIP Gate (Gate No. 1)';
  if (Math.hypot(x - 92, z - 152) < 22) return 'Dome Building Atrium & Cafe';
  if (x >= 4 && x <= 70 && z >= 146 && z <= 184) return 'Knowledge Centre Library';
  if (x >= -2 && x <= 178 && z >= 96 && z <= 192) return 'Administrative Block (Dome)';
  if (Math.hypot(x + 27, z - 137) < 20) return 'I ♥ MANIPAL Selfie Plaza';
  if (Math.hypot(x + 118, z - 164) < 24) return 'MUJ Main Gate 2';
  if (x >= -15 && x <= 76 && z >= -64 && z <= 55) return 'Old Mess & Breezeway';
  if (x >= -112 && x <= 16 && z >= -34 && z <= 116) return 'Academic Block 1 (AB1)';
  if (Math.hypot(x - 114, z + 24) < 22) return 'Dr. Ramdas Pai Amphitheatre (AB2)';
  if (Math.hypot(x - 74, z + 37) < 26) return 'Smt. Sharda Pai Auditorium';
  if (Math.hypot(x - 155, z + 33) < 28) return 'Dr. TMA Pai Auditorium';
  if (Math.hypot(x - 177, z - 61) < 28 || (x >= 165 && z >= 30 && z <= 95)) return 'New Knowledge Centre';
  if (x >= 165 && z >= -110 && z <= -20) return 'Workshop Building';
  if (x >= 50 && x <= 188 && z >= -98 && z <= 52) return 'Academic Block 2 (AB2)';
  if (x >= -160 && x <= -50 && z >= -190 && z <= -45) return 'Academic Block 3 (AB3)';
  if (x >= -80 && x <= 25 && z >= -220 && z <= -75) return 'Lecture Hall Complex (LHC)';
  if (x >= -255 && x <= -135 && z >= -220 && z <= -10) return 'New Building Complex (NBC)';
  return 'MUJ Academic Campus';
}
