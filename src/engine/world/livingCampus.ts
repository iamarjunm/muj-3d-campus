import * as THREE from 'three';
import {
  getGroundInfo,
  projectOnSubway,
  SUBWAY_START,
  SUBWAY_END,
} from '@/engine/core/terrain';
import { REAL_ROADS } from '@/engine/data/mujRealMap';

export interface LivingCampusHandle {
  update: (dt: number, elapsed: number, nightFactor: number, concertMode: boolean) => void;
}

interface StudentActor {
  root: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  waypoints: [number, number][];
  wpIndex: number;
  x: number;
  y: number;
  z: number;
  speed: number;
  phase: number;
  inSubway: boolean;
  concertFan: boolean;
  baseYaw: number;
}

interface RoadTrack {
  pts: [number, number][];
  cumLen: number[];
  totalLen: number;
}

interface VehicleActor {
  root: THREE.Group;
  wheels: THREE.Object3D[];
  track: RoadTrack;
  dist: number;
  dir: 1 | -1;
  speed: number;
  laneOffset: number;
  wheelRadius: number;
}

interface BirdActor {
  root: THREE.Group;
  leftWing: THREE.Group;
  rightWing: THREE.Group;
  centerX: number;
  centerY: number;
  centerZ: number;
  radiusX: number;
  radiusZ: number;
  angularSpeed: number;
  angle: number;
  bobAmp: number;
  bobFreq: number;
  flapPhase: number;
}

const SKIN_TONES = [0xd8a175, 0xc68658, 0xb06d42, 0xe0b28c, 0x9b5d36];
const SHIRT_COLORS = [
  0xea580c,
  0x1d4ed8,
  0x0f766e,
  0xd97706,
  0x9f1239,
  0x15803d,
  0x6d28d9,
  0xf1f5f9,
  0x0284c7,
  0xbe185d,
];
const PANTS_COLORS = [0x1e293b, 0x334155, 0x27272a, 0x1e3a5f, 0x3f3f46];
const BAG_COLORS = [0x18181b, 0x7c2d12, 0x1e3a8a, 0x365314, 0x52525b];

function buildRoadTrack(points: readonly [number, number][]): RoadTrack {
  const pts: [number, number][] = points.map(([x, z]) => [x, z]);
  const cumLen: number[] = [0];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    cumLen.push(total);
  }
  return { pts, cumLen, totalLen: Math.max(1, total) };
}

function sampleTrack(
  track: RoadTrack,
  dist: number,
  laneOffset: number
): { x: number; z: number; yaw: number } {
  const d = Math.max(0, Math.min(track.totalLen, dist));
  const { pts, cumLen } = track;
  let seg = 0;
  for (let i = 0; i < cumLen.length - 1; i++) {
    if (d <= cumLen[i + 1]) {
      seg = i;
      break;
    }
    seg = i;
  }
  const s0 = cumLen[seg];
  const s1 = cumLen[seg + 1] ?? s0 + 1;
  const t = Math.max(0, Math.min(1, (d - s0) / Math.max(0.001, s1 - s0)));
  const a = pts[seg];
  const b = pts[seg + 1] ?? a;
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const len = Math.hypot(dx, dz) || 1;
  const nx = -dz / len;
  const nz = dx / len;
  return {
    x: a[0] + dx * t + nx * laneOffset,
    z: a[1] + dz * t + nz * laneOffset,
    yaw: Math.atan2(-dz, dx), // local +X aligned along tangent in right-handed XZ
  };
}

function buildStudentRig(
  idx: number,
  shared: {
    headGeo: THREE.BufferGeometry;
    hairGeo: THREE.BufferGeometry;
    torsoGeo: THREE.BufferGeometry;
    bagGeo: THREE.BufferGeometry;
    armGeo: THREE.BufferGeometry;
    legGeo: THREE.BufferGeometry;
    shoeGeo: THREE.BufferGeometry;
    hairMat: THREE.MeshStandardMaterial;
    shoeMat: THREE.MeshStandardMaterial;
  }
): {
  root: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
} {
  const root = new THREE.Group();
  const skinMat = new THREE.MeshStandardMaterial({
    color: SKIN_TONES[idx % SKIN_TONES.length],
    roughness: 0.78,
  });
  const shirtMat = new THREE.MeshStandardMaterial({
    color: SHIRT_COLORS[(idx * 3) % SHIRT_COLORS.length],
    roughness: 0.82,
  });
  const pantsMat = new THREE.MeshStandardMaterial({
    color: PANTS_COLORS[idx % PANTS_COLORS.length],
    roughness: 0.88,
  });
  const bagMat = new THREE.MeshStandardMaterial({
    color: BAG_COLORS[(idx * 2) % BAG_COLORS.length],
    roughness: 0.75,
  });

  const torso = new THREE.Mesh(shared.torsoGeo, shirtMat);
  torso.position.y = 1.08;
  root.add(torso);

  const bag = new THREE.Mesh(shared.bagGeo, bagMat);
  bag.position.set(0, 1.1, -0.19);
  root.add(bag);

  const head = new THREE.Mesh(shared.headGeo, skinMat);
  head.position.y = 1.54;
  root.add(head);

  const hair = new THREE.Mesh(shared.hairGeo, shared.hairMat);
  hair.position.set(0, 1.6, -0.02);
  root.add(hair);

  const leftArm = new THREE.Group();
  leftArm.position.set(-0.24, 1.32, 0);
  const laMesh = new THREE.Mesh(shared.armGeo, shirtMat);
  laMesh.position.y = -0.22;
  leftArm.add(laMesh);
  root.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.position.set(0.24, 1.32, 0);
  const raMesh = new THREE.Mesh(shared.armGeo, shirtMat);
  raMesh.position.y = -0.22;
  rightArm.add(raMesh);
  root.add(rightArm);

  const leftLeg = new THREE.Group();
  leftLeg.position.set(-0.1, 0.78, 0);
  const llMesh = new THREE.Mesh(shared.legGeo, pantsMat);
  llMesh.position.y = -0.35;
  const lShoe = new THREE.Mesh(shared.shoeGeo, shared.shoeMat);
  lShoe.position.set(0, -0.73, 0.04);
  leftLeg.add(llMesh, lShoe);
  root.add(leftLeg);

  const rightLeg = new THREE.Group();
  rightLeg.position.set(0.1, 0.78, 0);
  const rlMesh = new THREE.Mesh(shared.legGeo, pantsMat);
  rlMesh.position.y = -0.35;
  const rShoe = new THREE.Mesh(shared.shoeGeo, shared.shoeMat);
  rShoe.position.set(0, -0.73, 0.04);
  rightLeg.add(rlMesh, rShoe);
  root.add(rightLeg);

  return { root, leftArm, rightArm, leftLeg, rightLeg };
}

function buildStudents(parent: THREE.Group): StudentActor[] {
  const shared = {
    headGeo: new THREE.SphereGeometry(0.155, 8, 8),
    hairGeo: new THREE.SphereGeometry(0.16, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.58),
    torsoGeo: new THREE.BoxGeometry(0.38, 0.56, 0.24),
    bagGeo: new THREE.BoxGeometry(0.28, 0.38, 0.14),
    armGeo: new THREE.BoxGeometry(0.11, 0.46, 0.11),
    legGeo: new THREE.BoxGeometry(0.14, 0.7, 0.14),
    shoeGeo: new THREE.BoxGeometry(0.14, 0.09, 0.22),
    hairMat: new THREE.MeshStandardMaterial({ color: 0x181312, roughness: 0.92 }),
    shoeMat: new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.7 }),
  };

  interface RoutePlan {
    waypoints: [number, number][];
    startIdx: number;
    speed: number;
    inSubway?: boolean;
    concertFan?: boolean;
    baseYaw?: number;
  }

  const sx0 = SUBWAY_START[0];
  const sz0 = SUBWAY_START[1];
  const sx1 = SUBWAY_END[0];
  const sz1 = SUBWAY_END[1];

  const plans: RoutePlan[] = [
    // --- 10 Central Dome / I ♥ Manipal Selfie Plaza / VIP Gate approach walkers ---
    { waypoints: [[112, 232], [96, 198], [76, 196], [63, 187], [112, 232]], startIdx: 0, speed: 1.9 },
    { waypoints: [[126, 224], [108, 192], [86, 188], [134, 188], [126, 224]], startIdx: 1, speed: 1.75 },
    { waypoints: [[10, 192], [35, 190], [63, 187], [34, 196], [10, 192]], startIdx: 0, speed: 1.65 },
    { waypoints: [[-20, 125], [26, 107], [45, 115], [-15, 138], [-20, 125]], startIdx: 0, speed: 1.8 },
    { waypoints: [[-15, 138], [40, 103], [84, 86], [45, 115], [-15, 138]], startIdx: 2, speed: 1.7 },
    { waypoints: [[-45, 136], [-22, 128], [-15, 138], [-45, 152]], startIdx: 1, speed: 1.65 },
    { waypoints: [[154, 72], [160, 85], [103, 126], [83, 125], [66, 134], [154, 72]], startIdx: 0, speed: 1.8 },
    { waypoints: [[182, 128], [132, 166], [142, 194], [182, 128]], startIdx: 0, speed: 1.75 },
    { waypoints: [[88, 100], [68, 108], [44, 116], [88, 100]], startIdx: 1, speed: 1.6 },
    { waypoints: [[-80, 156], [-45, 144], [-18, 138], [-80, 156]], startIdx: 0, speed: 1.85 },

    // --- 8 Climbing/descending the real angled Grand Staircase (52, 68) <-> (43, 44) ---
    { waypoints: [[48, 72], [40, 42]], startIdx: 0, speed: 1.65 },
    { waypoints: [[41, 43], [49, 71]], startIdx: 0, speed: 1.7 },
    { waypoints: [[52, 69], [44, 42]], startIdx: 0, speed: 1.55 },
    { waypoints: [[45, 42], [53, 70]], startIdx: 0, speed: 1.8 },
    { waypoints: [[56, 68], [47, 41]], startIdx: 0, speed: 1.6 },
    { waypoints: [[49, 41], [58, 67]], startIdx: 0, speed: 1.75 },
    { waypoints: [[60, 66], [51, 40]], startIdx: 0, speed: 1.68 },
    { waypoints: [[53, 40], [61, 66]], startIdx: 0, speed: 1.62 },

    // --- 8 Academic Core walkers (AB1, AB2, Old Mess, AB3/LHC) ---
    { waypoints: [[-100, 72], [-72, 62], [-34, 48], [-12, 34], [-100, 72]], startIdx: 0, speed: 1.8 },
    { waypoints: [[22, 78], [44, 70], [62, 63], [83, 54], [22, 78]], startIdx: 1, speed: 1.7 },
    { waypoints: [[91, 73], [146, 52], [154, 72], [91, 73]], startIdx: 0, speed: 1.85 },
    { waypoints: [[37, -59], [90, -90], [152, -114], [94, -82], [37, -59]], startIdx: 0, speed: 1.9 },
    { waypoints: [[-24, -46], [33, -68], [90, -90], [33, -68], [-24, -46]], startIdx: 1, speed: 1.75 },
    { waypoints: [[-140, 2], [-110, -32], [-33, -62], [-110, -32], [-140, 2]], startIdx: 0, speed: 1.85 },
    { waypoints: [[0, 22], [60, -2], [73, -8], [60, -2], [0, 22]], startIdx: 0, speed: 1.68 },
    { waypoints: [[-86, -198], [-33, -62], [-23, -46], [-33, -62]], startIdx: 0, speed: 1.95 },

    // --- 4 Real Angled Subway Walkers ((-124,105) <-> (-180,125) through y=-4.2 tunnel!) ---
    { waypoints: [[sx0 + 7, sz0 - 2.5], [sx1 - 7, sz1 + 2.5]], startIdx: 0, speed: 1.95, inSubway: true },
    { waypoints: [[sx1 - 7, sz1 + 2.5], [sx0 + 7, sz0 - 2.5]], startIdx: 0, speed: 1.85, inSubway: true },
    { waypoints: [[sx0 + 4, sz0 - 1], [sx1 - 4, sz1 + 1]], startIdx: 0, speed: 1.78, inSubway: true },
    { waypoints: [[sx1 - 5, sz1 + 1.5], [sx0 + 5, sz0 - 1.5]], startIdx: 0, speed: 2.05, inSubway: true },

    // --- 10 GHS Central Street walkers (B1–B7, Quess, G2–G4, BlueDove) ---
    { waypoints: [[-189, 193], [-222, 205], [-262, 221], [-315, 241], [-350, 254]], startIdx: 0, speed: 1.8 },
    { waypoints: [[-350, 254], [-315, 241], [-262, 221], [-222, 205], [-189, 193]], startIdx: 1, speed: 1.75 },
    { waypoints: [[-184, 208], [-216, 221], [-256, 235], [-310, 255], [-345, 268]], startIdx: 0, speed: 1.72 },
    { waypoints: [[-345, 268], [-310, 255], [-256, 235], [-216, 221], [-184, 208]], startIdx: 2, speed: 1.85 },
    { waypoints: [[-321, 167], [-312, 199], [-300, 235], [-312, 199]], startIdx: 0, speed: 1.68 },
    { waypoints: [[-282, 152], [-274, 171], [-256, 218], [-274, 171]], startIdx: 1, speed: 1.7 },
    { waypoints: [[-240, 294], [-256, 247], [-306, 266], [-290, 310]], startIdx: 0, speed: 1.75 },
    { waypoints: [[-202, 248], [-222, 256], [-212, 283], [-240, 295]], startIdx: 1, speed: 1.65 },
    { waypoints: [[-308, 366], [-326, 320], [-345, 268], [-326, 320]], startIdx: 0, speed: 1.8 },
    { waypoints: [[-196, 62], [-206, 74], [-182, 114], [-162, 156]], startIdx: 0, speed: 1.75 },

    // --- 8 Oneiros Grand Stairs Plaza Crowd at (58, 76) facing Stage (58, 92) ---
    ...([
      [51.5, 76.0],
      [53.8, 75.2],
      [56.0, 74.8],
      [58.2, 74.8],
      [60.5, 75.2],
      [62.8, 76.0],
      [55.0, 78.2],
      [60.8, 78.2],
    ] as [number, number][]).map(([ax, az]) => ({
      waypoints: [[ax, az]] as [number, number][],
      startIdx: 0,
      speed: 0,
      concertFan: true,
      baseYaw: Math.atan2(58 - ax, 92 - az), // face Oneiros Stage at (58, 92)
    })),
  ];

  const actors: StudentActor[] = [];
  plans.forEach((plan, idx) => {
    const rig = buildStudentRig(idx, shared);
    const startWp = plan.waypoints[plan.startIdx % plan.waypoints.length];
    const startX = startWp[0];
    const startZ = startWp[1];

    const sub = projectOnSubway(startX, startZ);
    const queryY = plan.inSubway && sub.s >= 9 && sub.s <= 33 ? -4.2 : 0;
    const gInfo = getGroundInfo(startX, startZ, queryY);

    rig.root.position.set(startX, gInfo.y, startZ);
    const yaw = plan.baseYaw ?? 0;
    rig.root.rotation.y = yaw;
    parent.add(rig.root);

    actors.push({
      root: rig.root,
      leftArm: rig.leftArm,
      rightArm: rig.rightArm,
      leftLeg: rig.leftLeg,
      rightLeg: rig.rightLeg,
      waypoints: plan.waypoints,
      wpIndex: (plan.startIdx + 1) % plan.waypoints.length,
      x: startX,
      y: gInfo.y,
      z: startZ,
      speed: plan.speed,
      phase: idx * 0.87,
      inSubway: Boolean(plan.inSubway),
      concertFan: Boolean(plan.concertFan),
      baseYaw: yaw,
    });
  });

  return actors;
}

function buildVehicles(parent: THREE.Group): {
  vehicles: VehicleActor[];
  headlightMat: THREE.MeshStandardMaterial;
  taillightMat: THREE.MeshStandardMaterial;
} {
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.92 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xd1d5db, roughness: 0.35, metalness: 0.7 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.16, metalness: 0.65 });
  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xfff8dc,
    emissive: new THREE.Color(0xffe9a8),
    emissiveIntensity: 0.35,
    roughness: 0.2,
  });
  const taillightMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: new THREE.Color(0xff2a2a),
    emissiveIntensity: 0.4,
    roughness: 0.25,
  });

  const makeWheel = (radius: number, width: number): THREE.Group => {
    const wg = new THREE.Group();
    const tire = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, width, 12), wheelMat);
    tire.rotation.x = Math.PI / 2;
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.52, radius * 0.52, width + 0.02, 8), rimMat);
    hub.rotation.x = Math.PI / 2;
    wg.add(tire, hub);
    return wg;
  };

  const makeBus = (): { root: THREE.Group; wheels: THREE.Object3D[]; wheelRadius: number } => {
    const g = new THREE.Group();
    const saffron = new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.45, metalness: 0.18 });
    const white = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4, metalness: 0.12 });
    const r = 0.52;

    const lower = new THREE.Mesh(new THREE.BoxGeometry(9.6, 1.05, 2.55), saffron);
    lower.position.y = r + 0.56;
    lower.castShadow = false;
    const upper = new THREE.Mesh(new THREE.BoxGeometry(9.55, 1.65, 2.5), white);
    upper.position.y = r + 1.88;
    upper.castShadow = false;
    const winStrip = new THREE.Mesh(new THREE.BoxGeometry(8.9, 0.92, 2.56), glassMat);
    winStrip.position.y = r + 1.92;
    const frontGlass = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.25, 2.28), glassMat);
    frontGlass.position.set(4.78, r + 1.85, 0);
    const ac1 = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.28, 1.3), white);
    ac1.position.set(-1.6, r + 2.84, 0);
    const ac2 = ac1.clone();
    ac2.position.x = 1.7;
    g.add(lower, upper, winStrip, frontGlass, ac1, ac2);

    for (const lz of [-0.9, 0.9]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.22, 0.36), headlightMat);
      hl.position.set(4.82, r + 0.42, lz);
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.28, 0.32), taillightMat);
      tl.position.set(-4.82, r + 0.52, lz);
      g.add(hl, tl);
    }

    const wheels: THREE.Object3D[] = [];
    for (const wx of [-3.1, 3.0]) {
      for (const wz of [-1.25, 1.25]) {
        const w = makeWheel(r, 0.34);
        w.position.set(wx, r, wz);
        g.add(w);
        wheels.push(w);
      }
    }
    return { root: g, wheels, wheelRadius: r };
  };

  const makeAuto = (): { root: THREE.Group; wheels: THREE.Object3D[]; wheelRadius: number } => {
    const g = new THREE.Group();
    const green = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.48, metalness: 0.12 });
    const yellow = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.55, metalness: 0.08 });
    const r = 0.28;

    const base = new THREE.Mesh(new THREE.BoxGeometry(2.75, 0.72, 1.38), green);
    base.position.y = r + 0.4;
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(2.25, 0.95, 1.36), yellow);
    canopy.position.set(-0.22, r + 1.22, 0);
    const shield = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.72, 1.18), glassMat);
    shield.position.set(0.95, r + 1.12, 0);
    shield.rotation.z = 0.22;
    const cowl = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.68, 1.02), green);
    cowl.position.set(1.22, r + 0.42, 0);
    g.add(base, canopy, shield, cowl);

    const hl = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.12, 10), headlightMat);
    hl.rotation.z = Math.PI / 2;
    hl.position.set(1.54, r + 0.48, 0);
    g.add(hl);
    for (const lz of [-0.52, 0.52]) {
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.16, 0.18), taillightMat);
      tl.position.set(-1.39, r + 0.46, lz);
      g.add(tl);
    }

    const wheels: THREE.Object3D[] = [];
    const fw = makeWheel(r, 0.18);
    fw.position.set(1.12, r, 0);
    g.add(fw);
    wheels.push(fw);
    for (const wz of [-0.7, 0.7]) {
      const rw = makeWheel(r, 0.18);
      rw.position.set(-0.88, r, wz);
      g.add(rw);
      wheels.push(rw);
    }
    return { root: g, wheels, wheelRadius: r };
  };

  const makeSedan = (color: number): { root: THREE.Group; wheels: THREE.Object3D[]; wheelRadius: number } => {
    const g = new THREE.Group();
    const paint = new THREE.MeshStandardMaterial({ color, roughness: 0.28, metalness: 0.55 });
    const r = 0.36;

    const body = new THREE.Mesh(new THREE.BoxGeometry(4.45, 0.68, 1.88), paint);
    body.position.y = r + 0.38;
    body.castShadow = false;
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.62, 1.64), paint);
    cabin.position.set(-0.18, r + 1.0, 0);
    const glass = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.48, 1.68), glassMat);
    glass.position.set(-0.18, r + 0.98, 0);
    g.add(body, cabin, glass);

    for (const lz of [-0.66, 0.66]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.18, 0.34), headlightMat);
      hl.position.set(2.24, r + 0.42, lz);
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.18, 0.36), taillightMat);
      tl.position.set(-2.24, r + 0.44, lz);
      g.add(hl, tl);
    }

    const wheels: THREE.Object3D[] = [];
    for (const wx of [-1.42, 1.42]) {
      for (const wz of [-0.96, 0.96]) {
        const w = makeWheel(r, 0.24);
        w.position.set(wx, r, wz);
        g.add(w);
        wheels.push(w);
      }
    }
    return { root: g, wheels, wheelRadius: r };
  };

  // Real OpenStreetMap arterial roads:
  // East Perimeter Road (VIP Gate side, id=160118929) & West Spine / Subway Arterial Road (id=758426673)
  const eastRoad = REAL_ROADS.find((r) => r.id === 160118929);
  const westRoad = REAL_ROADS.find((r) => r.id === 758426673);

  const eastTrack = buildRoadTrack(
    eastRoad?.points ?? [
      [23, 477],
      [114, 303],
      [178, 166],
      [228, 49],
      [297, -111],
      [320, -174],
    ]
  );
  const westTrack = buildRoadTrack(
    westRoad?.points ?? [
      [23, 477],
      [-50, 316],
      [-122, 166],
      [-178, 56],
      [-225, -49],
      [-271, -262],
      [-284, -377],
    ]
  );

  interface VehiclePlan {
    kind: 'bus' | 'auto' | 'sedan';
    color?: number;
    track: RoadTrack;
    frac: number;
    dir: 1 | -1;
    speed: number;
  }

  // Exact 14 vehicles: 2 MUJ Shuttle Buses, 4 Jaipur Auto-Rickshaws, 8 sleek sedans
  const plans: VehiclePlan[] = [
    // West Spine / Subway Arterial Road (7 vehicles separating Academic & GHS!)
    { kind: 'bus', track: westTrack, frac: 0.14, dir: 1, speed: 15.2 },
    { kind: 'auto', track: westTrack, frac: 0.34, dir: 1, speed: 11.8 },
    { kind: 'sedan', color: 0xf1f5f9, track: westTrack, frac: 0.56, dir: 1, speed: 22.4 },
    { kind: 'sedan', color: 0xb91c1c, track: westTrack, frac: 0.78, dir: 1, speed: 24.0 },
    { kind: 'auto', track: westTrack, frac: 0.28, dir: -1, speed: 12.1 },
    { kind: 'sedan', color: 0x1d4ed8, track: westTrack, frac: 0.5, dir: -1, speed: 23.2 },
    { kind: 'sedan', color: 0x64748b, track: westTrack, frac: 0.85, dir: -1, speed: 21.5 },

    // East Perimeter / VIP Gate Arterial Road (7 vehicles!)
    { kind: 'bus', track: eastTrack, frac: 0.42, dir: -1, speed: 14.8 },
    { kind: 'auto', track: eastTrack, frac: 0.18, dir: 1, speed: 12.5 },
    { kind: 'sedan', color: 0xd1d5db, track: eastTrack, frac: 0.36, dir: 1, speed: 25.0 },
    { kind: 'sedan', color: 0x0f766e, track: eastTrack, frac: 0.68, dir: 1, speed: 23.6 },
    { kind: 'auto', track: eastTrack, frac: 0.74, dir: -1, speed: 11.9 },
    { kind: 'sedan', color: 0x334155, track: eastTrack, frac: 0.22, dir: -1, speed: 24.5 },
    { kind: 'sedan', color: 0xd97706, track: eastTrack, frac: 0.62, dir: -1, speed: 22.0 },
  ];

  const vehicles: VehicleActor[] = plans.map((p) => {
    const built =
      p.kind === 'bus'
        ? makeBus()
        : p.kind === 'auto'
          ? makeAuto()
          : makeSedan(p.color ?? 0xf1f5f9);
    const dist = p.frac * p.track.totalLen;
    const laneOffset = p.dir > 0 ? 2.4 : -2.4;
    const pose = sampleTrack(p.track, dist, laneOffset);
    built.root.position.set(pose.x, 0, pose.z);
    built.root.rotation.y = p.dir > 0 ? pose.yaw : pose.yaw + Math.PI;
    parent.add(built.root);
    return {
      root: built.root,
      wheels: built.wheels,
      track: p.track,
      dist,
      dir: p.dir,
      speed: p.speed,
      laneOffset,
      wheelRadius: built.wheelRadius,
    };
  });

  return { vehicles, headlightMat, taillightMat };
}

function buildBirds(parent: THREE.Group): BirdActor[] {
  const bodyGeo = new THREE.ConeGeometry(0.13, 0.76, 5);
  bodyGeo.rotateX(Math.PI / 2);
  const wingGeo = new THREE.BoxGeometry(1.05, 0.03, 0.3);
  const birdMat = new THREE.MeshStandardMaterial({ color: 0x1f242c, roughness: 0.75 });

  // 18 birds circling high above real Dome, AB3, Cricket Stadium, GHS & Aravalli horizon
  const orbits: [number, number, number, number, number, number][] = [
    // Dome (88, 146)
    [88, 42, 146, 36, 30, 0.24],
    [88, 48, 146, 44, 38, -0.2],
    [88, 38, 146, 28, 24, 0.28],
    [88, 52, 146, 54, 42, 0.17],
    // AB3 (-98, -112) & LHC
    [-98, 46, -112, 46, 38, 0.21],
    [-98, 52, -112, 56, 44, -0.18],
    [-60, 40, -140, 38, 32, 0.25],
    // Cricket Stadium (-82, -280)
    [-82, 44, -280, 58, 46, 0.2],
    [-82, 54, -280, 72, 58, -0.16],
    [-82, 38, -280, 48, 40, 0.26],
    [-60, 49, -260, 62, 48, 0.19],
    // GHS Hostels & Horizon
    [-280, 48, 180, 64, 52, 0.17],
    [-290, 56, 240, 70, 56, -0.15],
    [-240, 44, 100, 54, 44, 0.21],
    [20, 64, -20, 96, 78, 0.12],
    [140, 58, 40, 68, 56, -0.14],
    [-160, 68, 320, 82, 66, 0.13],
    [60, 62, -200, 74, 60, 0.15],
  ];

  return orbits.map(([cx, cy, cz, rx, rz, angSpeed], idx) => {
    const root = new THREE.Group();
    const body = new THREE.Mesh(bodyGeo, birdMat);
    body.castShadow = false;
    root.add(body);

    const leftWing = new THREE.Group();
    const lwMesh = new THREE.Mesh(wingGeo, birdMat);
    lwMesh.position.x = -0.5;
    lwMesh.castShadow = false;
    leftWing.add(lwMesh);
    root.add(leftWing);

    const rightWing = new THREE.Group();
    const rwMesh = new THREE.Mesh(wingGeo, birdMat);
    rwMesh.position.x = 0.5;
    rwMesh.castShadow = false;
    rightWing.add(rwMesh);
    root.add(rightWing);

    const angle = (idx * Math.PI * 2) / orbits.length;
    root.position.set(cx + Math.cos(angle) * rx, cy, cz + Math.sin(angle) * rz);
    parent.add(root);

    return {
      root,
      leftWing,
      rightWing,
      centerX: cx,
      centerY: cy,
      centerZ: cz,
      radiusX: rx,
      radiusZ: rz,
      angularSpeed: angSpeed,
      angle,
      bobAmp: 1.3 + (idx % 3) * 0.5,
      bobFreq: 0.52 + (idx % 4) * 0.11,
      flapPhase: idx * 0.95,
    };
  });
}

export function createLivingCampus(scene: THREE.Scene): LivingCampusHandle {
  const root = new THREE.Group();
  root.name = 'living_campus_real_osm';

  const students = buildStudents(root);
  const { vehicles, headlightMat, taillightMat } = buildVehicles(root);
  const birds = buildBirds(root);

  scene.add(root);

  const update = (dt: number, elapsed: number, nightFactor: number, concertMode: boolean): void => {
    const safeDt = Math.min(dt, 0.05);
    const nf = Math.max(0, Math.min(1, nightFactor));

    headlightMat.emissiveIntensity = 0.25 + nf * 2.8;
    taillightMat.emissiveIntensity = 0.35 + nf * 2.4;

    // 1. Update 48 Animated MUJ Students
    for (let i = 0; i < students.length; i++) {
      const s = students[i];

      if (s.concertFan) {
        const gInfo = getGroundInfo(s.x, s.z, 0);
        if (concertMode) {
          const beat = elapsed * 12.8 + s.phase;
          const bounce = Math.abs(Math.sin(beat)) * 0.26;
          s.root.position.set(s.x, gInfo.y + bounce, s.z);
          s.root.rotation.y = s.baseYaw + Math.sin(elapsed * 2.4 + s.phase) * 0.16;
          const wave = Math.sin(elapsed * 9.5 + s.phase) * 0.45;
          s.leftArm.rotation.x = -2.65 + wave * 0.35;
          s.leftArm.rotation.z = 0.35 + wave * 0.45;
          s.rightArm.rotation.x = -2.65 - wave * 0.35;
          s.rightArm.rotation.z = -0.35 + wave * 0.45;
          s.leftLeg.rotation.x = Math.sin(beat) * 0.14;
          s.rightLeg.rotation.x = -Math.sin(beat) * 0.14;
        } else {
          s.root.position.set(s.x, gInfo.y, s.z);
          s.root.rotation.y = s.baseYaw + Math.sin(elapsed * 0.7 + s.phase) * 0.12;
          s.leftArm.rotation.x = Math.sin(elapsed * 1.3 + s.phase) * 0.08;
          s.leftArm.rotation.z = 0.06;
          s.rightArm.rotation.x = -Math.sin(elapsed * 1.3 + s.phase) * 0.08;
          s.rightArm.rotation.z = -0.06;
          s.leftLeg.rotation.x = 0;
          s.rightLeg.rotation.x = 0;
        }
        continue;
      }

      const target = s.waypoints[s.wpIndex];
      const dx = target[0] - s.x;
      const dz = target[1] - s.z;
      const dist = Math.hypot(dx, dz);

      if (dist < 0.4) {
        s.wpIndex = (s.wpIndex + 1) % s.waypoints.length;
      } else {
        const step = Math.min(dist, s.speed * safeDt);
        s.x += (dx / dist) * step;
        s.z += (dz / dist) * step;
        s.root.rotation.y = Math.atan2(dx, dz);
      }

      // Snap cleanly to Grand Stairs, Dome marble floor, or angled Subway tunnel!
      const sub = s.inSubway ? projectOnSubway(s.x, s.z) : null;
      const queryY = sub && sub.s >= 9 && sub.s <= 33 ? -4.2 : s.y;
      const ground = getGroundInfo(s.x, s.z, queryY);
      s.y = ground.y;
      s.root.position.set(s.x, s.y, s.z);

      const swing = Math.sin(elapsed * s.speed * 4.2 + s.phase) * 0.56;
      s.leftArm.rotation.x = swing;
      s.leftArm.rotation.z = 0.05;
      s.rightArm.rotation.x = -swing;
      s.rightArm.rotation.z = -0.05;
      s.leftLeg.rotation.x = -swing * 0.92;
      s.rightLeg.rotation.x = swing * 0.92;
    }

    // 2. Update 14 Animated Highway Vehicles along real OSM arterial roads
    for (let i = 0; i < vehicles.length; i++) {
      const v = vehicles[i];
      v.dist += v.dir * v.speed * safeDt;
      if (v.dist > v.track.totalLen) v.dist -= v.track.totalLen;
      if (v.dist < 0) v.dist += v.track.totalLen;

      const pose = sampleTrack(v.track, v.dist, v.laneOffset);
      v.root.position.set(pose.x, 0, pose.z);
      v.root.rotation.y = v.dir > 0 ? pose.yaw : pose.yaw + Math.PI;

      const spinDelta = (v.speed * safeDt) / v.wheelRadius;
      for (let w = 0; w < v.wheels.length; w++) {
        v.wheels[w].rotation.z -= spinDelta;
      }
    }

    // 3. Update 18 Soaring Campus Birds
    for (let i = 0; i < birds.length; i++) {
      const b = birds[i];
      b.angle += b.angularSpeed * safeDt;
      const nx = b.centerX + Math.cos(b.angle) * b.radiusX;
      const nz = b.centerZ + Math.sin(b.angle) * b.radiusZ;
      const ny = b.centerY + Math.sin(elapsed * b.bobFreq + b.flapPhase) * b.bobAmp;

      const tx = -Math.sin(b.angle) * b.radiusX * b.angularSpeed;
      const tz = Math.cos(b.angle) * b.radiusZ * b.angularSpeed;
      b.root.position.set(nx, ny, nz);
      b.root.rotation.y = Math.atan2(tx, tz);
      b.root.rotation.z = b.angularSpeed > 0 ? 0.24 : -0.24;

      const cycle = (elapsed + b.flapPhase) % 4.2;
      const flap =
        cycle < 1.3 ? Math.sin(cycle * 14.5) * 0.55 : 0.14 + Math.sin(elapsed * 2.1 + b.flapPhase) * 0.05;
      b.leftWing.rotation.z = -flap;
      b.rightWing.rotation.z = flap;
    }
  };

  return { update };
}
