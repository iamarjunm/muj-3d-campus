import * as THREE from 'three';

export interface SkySystem {
  setTimeOfDay: (hours: number) => void;
  getTimeOfDay: () => number;
  getNightFactor: () => number;
  update: (dt: number, elapsed: number, playerPos: { x: number; y: number; z: number }) => void;
  dispose: () => void;
}

interface SkyKeyframe {
  hour: number;
  zenith: THREE.Color;
  horizon: THREE.Color;
  ground: THREE.Color;
  sunGlow: THREE.Color;
  sunColor: THREE.Color;
  sunIntensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  cloudTint: THREE.Color;
  hillTint: THREE.Color;
  fogDensity: number;
  nightFactor: number;
}

const KEYFRAMES: SkyKeyframe[] = [
  {
    hour: 0.0,
    zenith: new THREE.Color(0x050916),
    horizon: new THREE.Color(0x131d36),
    ground: new THREE.Color(0x080b14),
    sunGlow: new THREE.Color(0x283e6e),
    sunColor: new THREE.Color(0x88abed),
    sunIntensity: 0.32,
    hemiSky: new THREE.Color(0x20315c),
    hemiGround: new THREE.Color(0x161218),
    hemiIntensity: 0.36,
    cloudTint: new THREE.Color(0x1f2842),
    hillTint: new THREE.Color(0x1f2033),
    fogDensity: 0.0016,
    nightFactor: 1.0,
  },
  {
    hour: 6.4,
    zenith: new THREE.Color(0x2e3f73),
    horizon: new THREE.Color(0xf09d78),
    ground: new THREE.Color(0x402f2b),
    sunGlow: new THREE.Color(0xffcf9e),
    sunColor: new THREE.Color(0xffbe86),
    sunIntensity: 1.25,
    hemiSky: new THREE.Color(0xcfa0a8),
    hemiGround: new THREE.Color(0x4f3528),
    hemiIntensity: 0.65,
    cloudTint: new THREE.Color(0xffc9ae),
    hillTint: new THREE.Color(0x9b665d),
    fogDensity: 0.0014,
    nightFactor: 0.34,
  },
  {
    hour: 10.2, // Bright crisp sunlit Jaipur morning/day (Default — matches YouTube tours)
    zenith: new THREE.Color(0x2c72cc),
    horizon: new THREE.Color(0xdbeaf7),
    ground: new THREE.Color(0x94806a),
    sunGlow: new THREE.Color(0xfff5de),
    sunColor: new THREE.Color(0xfff6e5),
    sunIntensity: 2.55,
    hemiSky: new THREE.Color(0xc6e2ff),
    hemiGround: new THREE.Color(0x967658),
    hemiIntensity: 0.92,
    cloudTint: new THREE.Color(0xfdfaf4),
    hillTint: new THREE.Color(0xc29c8a),
    fogDensity: 0.00095,
    nightFactor: 0.0,
  },
  {
    hour: 12.8,
    zenith: new THREE.Color(0x1e66bf),
    horizon: new THREE.Color(0xcde2f5),
    ground: new THREE.Color(0x9c8872),
    sunGlow: new THREE.Color(0xfff7e6),
    sunColor: new THREE.Color(0xfffaf0),
    sunIntensity: 2.75,
    hemiSky: new THREE.Color(0xc7e0ff),
    hemiGround: new THREE.Color(0x9c7b5c),
    hemiIntensity: 0.95,
    cloudTint: new THREE.Color(0xffffff),
    hillTint: new THREE.Color(0xc69f8c),
    fogDensity: 0.00088,
    nightFactor: 0.0,
  },
  {
    hour: 17.3, // Pink-City Golden Hour
    zenith: new THREE.Color(0x3d558a),
    horizon: new THREE.Color(0xf4a476),
    ground: new THREE.Color(0x7c513e),
    sunGlow: new THREE.Color(0xffc982),
    sunColor: new THREE.Color(0xffbe73),
    sunIntensity: 2.45,
    hemiSky: new THREE.Color(0xf2b596),
    hemiGround: new THREE.Color(0x734a36),
    hemiIntensity: 0.82,
    cloudTint: new THREE.Color(0xffc89e),
    hillTint: new THREE.Color(0xb87660),
    fogDensity: 0.00125,
    nightFactor: 0.14,
  },
  {
    hour: 18.8,
    zenith: new THREE.Color(0x1f254f),
    horizon: new THREE.Color(0xd16868),
    ground: new THREE.Color(0x2d1e24),
    sunGlow: new THREE.Color(0xff8659),
    sunColor: new THREE.Color(0xff9266),
    sunIntensity: 0.85,
    hemiSky: new THREE.Color(0x7c5980),
    hemiGround: new THREE.Color(0x362224),
    hemiIntensity: 0.5,
    cloudTint: new THREE.Color(0xd97d7e),
    hillTint: new THREE.Color(0x6b4049),
    fogDensity: 0.0015,
    nightFactor: 0.68,
  },
  {
    hour: 21.5,
    zenith: new THREE.Color(0x060b1c),
    horizon: new THREE.Color(0x16203b),
    ground: new THREE.Color(0x090c15),
    sunGlow: new THREE.Color(0x283e6e),
    sunColor: new THREE.Color(0x88abed),
    sunIntensity: 0.34,
    hemiSky: new THREE.Color(0x20315c),
    hemiGround: new THREE.Color(0x161218),
    hemiIntensity: 0.38,
    cloudTint: new THREE.Color(0x1f2842),
    hillTint: new THREE.Color(0x222338),
    fogDensity: 0.0016,
    nightFactor: 1.0,
  },
  {
    hour: 24.0,
    zenith: new THREE.Color(0x050916),
    horizon: new THREE.Color(0x131d36),
    ground: new THREE.Color(0x080b14),
    sunGlow: new THREE.Color(0x283e6e),
    sunColor: new THREE.Color(0x88abed),
    sunIntensity: 0.32,
    hemiSky: new THREE.Color(0x20315c),
    hemiGround: new THREE.Color(0x161218),
    hemiIntensity: 0.36,
    cloudTint: new THREE.Color(0x1f2842),
    hillTint: new THREE.Color(0x1f2033),
    fogDensity: 0.0016,
    nightFactor: 1.0,
  },
];

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function normalizeHour(h: number): number {
  const m = h % 24;
  return m < 0 ? m + 24 : m;
}

function createRadialGlowTexture(
  innerColor: string,
  midColor: string,
  outerColor: string
): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  grad.addColorStop(0.0, innerColor);
  grad.addColorStop(0.28, midColor);
  grad.addColorStop(1.0, outerColor);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface CloudEntry {
  group: THREE.Group;
  baseY: number;
  baseZ: number;
  speed: number;
  bobPhase: number;
}

const CAMPUS_CENTER_X = -90;
const CAMPUS_CENTER_Z = 35;

function buildAravalliHills(): {
  mesh: THREE.Mesh;
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
} {
  const segments = 112;
  const innerR = 580;
  const midR = 700;
  const outerR = 820;
  const baseY = -20;

  const positions: number[] = [];
  const colors: number[] = [];
  const tmpColor = new THREE.Color();
  const cBase = new THREE.Color(0x9a6d5d);
  const cMid = new THREE.Color(0xc48b70);
  const cPeak = new THREE.Color(0xdca386);
  const cBack = new THREE.Color(0x885c4e);

  const ridgeHeights: number[] = [];
  const innerRadii: number[] = [];
  const midRadii: number[] = [];
  const outerRadii: number[] = [];

  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const h =
      52 +
      Math.sin(a * 3.0 + 0.4) * 24 +
      Math.sin(a * 7.0 + 1.8) * 16 +
      Math.cos(a * 11.0 - 0.6) * 13 +
      Math.sin(a * 19.0 + 2.5) * 9 +
      Math.abs(Math.cos(a * 5.0 + 0.9)) * 18;
    ridgeHeights.push(Math.max(36, h));
    innerRadii.push(innerR + Math.sin(a * 6.0 + 0.5) * 28 + Math.cos(a * 13.0) * 12);
    midRadii.push(midR + Math.cos(a * 5.0 - 0.7) * 34 + Math.sin(a * 10.0) * 16);
    outerRadii.push(outerR + Math.sin(a * 4.0 + 1.2) * 28);
  }

  const pushTri = (
    ax: number,
    ay: number,
    az: number,
    ac: THREE.Color,
    bx: number,
    by: number,
    bz: number,
    bc: THREE.Color,
    cx: number,
    cy: number,
    cz: number,
    cc: THREE.Color
  ): void => {
    positions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    colors.push(ac.r, ac.g, ac.b, bc.r, bc.g, bc.b, cc.r, cc.g, cc.b);
  };

  for (let i = 0; i < segments; i++) {
    const j = (i + 1) % segments;
    const a0 = (i / segments) * Math.PI * 2;
    const a1 = (j / segments) * Math.PI * 2;

    const ca0 = Math.cos(a0);
    const sa0 = Math.sin(a0);
    const ca1 = Math.cos(a1);
    const sa1 = Math.sin(a1);

    const i0x = ca0 * innerRadii[i];
    const i0z = sa0 * innerRadii[i];
    const i1x = ca1 * innerRadii[j];
    const i1z = sa1 * innerRadii[j];

    const m0x = ca0 * midRadii[i];
    const m0z = sa0 * midRadii[i];
    const m1x = ca1 * midRadii[j];
    const m1z = sa1 * midRadii[j];

    const o0x = ca0 * outerRadii[i];
    const o0z = sa0 * outerRadii[i];
    const o1x = ca1 * outerRadii[j];
    const o1z = sa1 * outerRadii[j];

    const h0 = ridgeHeights[i];
    const h1 = ridgeHeights[j];
    const s0 = h0 * 0.44 + Math.sin(a0 * 14.0) * 2.5;
    const s1 = h1 * 0.44 + Math.sin(a1 * 14.0) * 2.5;

    const sr0 = innerRadii[i] * 0.62 + midRadii[i] * 0.38;
    const sr1 = innerRadii[j] * 0.62 + midRadii[j] * 0.38;
    const s0x = ca0 * sr0;
    const s0z = sa0 * sr0;
    const s1x = ca1 * sr1;
    const s1z = sa1 * sr1;

    // Lower front slope (inner -> shoulder)
    const shade0 = 0.92 + Math.sin(a0 * 9.0) * 0.08;
    const shade1 = 0.92 + Math.sin(a1 * 9.0) * 0.08;
    tmpColor.copy(cMid).multiplyScalar(shade0);
    const sc0 = tmpColor.clone();
    tmpColor.copy(cMid).multiplyScalar(shade1);
    const sc1 = tmpColor.clone();
    const pc0 = cPeak.clone().multiplyScalar(0.88 + Math.min(0.24, h0 / 160));
    const pc1 = cPeak.clone().multiplyScalar(0.88 + Math.min(0.24, h1 / 160));

    // Front lower band
    pushTri(i0x, baseY, i0z, cBase, s0x, s0, s0z, sc0, i1x, baseY, i1z, cBase);
    pushTri(i1x, baseY, i1z, cBase, s0x, s0, s0z, sc0, s1x, s1, s1z, sc1);

    // Front upper band (shoulder -> peak ridge)
    pushTri(s0x, s0, s0z, sc0, m0x, h0, m0z, pc0, s1x, s1, s1z, sc1);
    pushTri(s1x, s1, s1z, sc1, m0x, h0, m0z, pc0, m1x, h1, m1z, pc1);

    // Outer back slope
    pushTri(m0x, h0, m0z, pc0, o0x, baseY, o0z, cBack, m1x, h1, m1z, pc1);
    pushTri(m1x, h1, m1z, pc1, o0x, baseY, o0z, cBack, o1x, baseY, o1z, cBack);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();

  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.96,
    metalness: 0.0,
    flatShading: true,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'aravalli_hills';
  mesh.position.set(CAMPUS_CENTER_X, 0, CAMPUS_CENTER_Z);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return { mesh, geometry, material };
}

export function createSkySystem(
  scene: THREE.Scene,
  sunLight: THREE.DirectionalLight,
  hemiLight: THREE.HemisphereLight
): SkySystem {
  const skyGroup = new THREE.Group();
  skyGroup.name = 'sky_system';
  scene.add(skyGroup);

  // Configure crisp shadow frustum on sunLight
  sunLight.castShadow = true;
  sunLight.shadow.camera.left = -95;
  sunLight.shadow.camera.right = 95;
  sunLight.shadow.camera.top = 95;
  sunLight.shadow.camera.bottom = -95;
  sunLight.shadow.camera.near = 10;
  sunLight.shadow.camera.far = 420;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.04;
  sunLight.shadow.camera.updateProjectionMatrix();
  if (!sunLight.target.parent) {
    scene.add(sunLight.target);
  }

  // Fog synced to horizon color (default bright sunlit Jaipur day)
  const fog = new THREE.FogExp2(0xdbeaf7, 0.00095);
  scene.fog = fog;

  // Custom GLSL sky dome (expanded for 730m x 800m real campus)
  const skyGeo = new THREE.SphereGeometry(1050, 36, 24);
  const skyUniforms = {
    uZenith: { value: new THREE.Color(0x2c72cc) },
    uHorizon: { value: new THREE.Color(0xdbeaf7) },
    uGround: { value: new THREE.Color(0x94806a) },
    uSunGlow: { value: new THREE.Color(0xfff5de) },
    uSunDir: { value: new THREE.Vector3(0.45, 0.78, 0.42).normalize() },
    uNightFactor: { value: 0.0 },
  };

  const skyMat = new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uZenith;
      uniform vec3 uHorizon;
      uniform vec3 uGround;
      uniform vec3 uSunGlow;
      uniform vec3 uSunDir;
      uniform float uNightFactor;
      varying vec3 vWorldDir;

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = dir.y;

        vec3 col;
        if (h >= 0.0) {
          float t = pow(clamp(h, 0.0, 1.0), 0.52);
          col = mix(uHorizon, uZenith, t);
        } else {
          float tg = pow(clamp(-h * 3.0, 0.0, 1.0), 0.65);
          col = mix(uHorizon, uGround, tg);
        }

        // Horizon atmospheric haze band
        float hazeBand = exp(-abs(h) * 8.5);
        col = mix(col, uHorizon, hazeBand * 0.45);

        // Directional sun glow & Mie halo
        float sunAmt = max(dot(dir, normalize(uSunDir)), 0.0);
        float dayVisibility = clamp(1.0 - uNightFactor * 0.85, 0.15, 1.0);
        col += uSunGlow * pow(sunAmt, 10.0) * 0.38 * dayVisibility;
        col += uSunGlow * pow(sunAmt, 96.0) * 0.55 * dayVisibility;

        // Warm Pink-City horizon scattering on the sun side
        float horizonSun = pow(sunAmt, 3.0) * exp(-abs(h - 0.04) * 6.0);
        col += uSunGlow * horizonSun * 0.22 * (1.0 - uNightFactor * 0.7);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  skyDome.name = 'sky_dome';
  skyDome.renderOrder = -10;
  skyGroup.add(skyDome);

  // Sun disc + soft additive halo billboard
  const sunGeo = new THREE.SphereGeometry(28, 18, 14);
  const sunMat = new THREE.MeshBasicMaterial({
    color: 0xfff3cf,
    fog: false,
    depthWrite: false,
  });
  const sunDisc = new THREE.Mesh(sunGeo, sunMat);
  sunDisc.name = 'sun_disc';
  skyGroup.add(sunDisc);

  const sunHaloTex = createRadialGlowTexture(
    'rgba(255,244,210,0.95)',
    'rgba(255,196,120,0.42)',
    'rgba(255,150,80,0.0)'
  );
  const sunHaloMat = new THREE.SpriteMaterial({
    map: sunHaloTex,
    color: 0xffd194,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    fog: false,
    opacity: 0.85,
  });
  const sunHalo = new THREE.Sprite(sunHaloMat);
  sunHalo.scale.set(250, 250, 1);
  skyGroup.add(sunHalo);

  // Glowing Moon disc + soft halo
  const moonGeo = new THREE.SphereGeometry(20, 16, 12);
  const moonMat = new THREE.MeshBasicMaterial({
    color: 0xe6efff,
    transparent: true,
    opacity: 0.15,
    fog: false,
    depthWrite: false,
  });
  const moonDisc = new THREE.Mesh(moonGeo, moonMat);
  moonDisc.name = 'moon_disc';
  skyGroup.add(moonDisc);

  const moonHaloTex = createRadialGlowTexture(
    'rgba(220,234,255,0.65)',
    'rgba(155,186,255,0.22)',
    'rgba(100,130,220,0.0)'
  );
  const moonHaloMat = new THREE.SpriteMaterial({
    map: moonHaloTex,
    color: 0xc8ddff,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    fog: false,
    opacity: 0.15,
  });
  const moonHalo = new THREE.Sprite(moonHaloMat);
  moonHalo.scale.set(135, 135, 1);
  skyGroup.add(moonHalo);

  // 1,200 twinkling stars
  const starCount = 1200;
  const starRng = seededRandom(9001);
  const starPositions = new Float32Array(starCount * 3);
  const starPhases = new Float32Array(starCount);
  const starSizes = new Float32Array(starCount);
  const starColors = new Float32Array(starCount * 3);

  const starPalette = [
    new THREE.Color(0xffffff),
    new THREE.Color(0xdbeafe),
    new THREE.Color(0xfef3c7),
    new THREE.Color(0xffe4d6),
  ];

  for (let i = 0; i < starCount; i++) {
    const theta = starRng() * Math.PI * 2;
    const u = 0.08 + starRng() * 0.92;
    const phi = Math.acos(u);
    const r = 880 + starRng() * 80;

    starPositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    starPositions[i * 3 + 1] = r * Math.cos(phi);
    starPositions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

    starPhases[i] = starRng() * Math.PI * 2;
    starSizes[i] = 1.6 + starRng() * 2.8;

    const c = starPalette[Math.floor(starRng() * starPalette.length)];
    starColors[i * 3] = c.r;
    starColors[i * 3 + 1] = c.g;
    starColors[i * 3 + 2] = c.b;
  }

  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
  starGeo.setAttribute('aPhase', new THREE.BufferAttribute(starPhases, 1));
  starGeo.setAttribute('aSize', new THREE.BufferAttribute(starSizes, 1));
  starGeo.setAttribute('color', new THREE.BufferAttribute(starColors, 3));

  const starUniforms = {
    uTime: { value: 0 },
    uOpacity: { value: 0 },
  };
  const starMat = new THREE.ShaderMaterial({
    uniforms: starUniforms,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
    vertexShader: /* glsl */ `
      attribute float aPhase;
      attribute float aSize;
      varying vec3 vColor;
      varying float vTwinkle;
      uniform float uTime;

      void main() {
        vColor = color;
        vTwinkle = 0.62 + 0.38 * sin(uTime * 1.9 + aPhase * 6.2831);
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * (0.85 + 0.3 * vTwinkle);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vTwinkle;
      uniform float uOpacity;

      void main() {
        vec2 c = gl_PointCoord - vec2(0.5);
        float d = length(c);
        if (d > 0.5) discard;
        float glow = smoothstep(0.5, 0.04, d);
        gl_FragColor = vec4(vColor, glow * vTwinkle * uOpacity);
      }
    `,
  });
  const stars = new THREE.Points(starGeo, starMat);
  stars.name = 'sky_stars';
  skyGroup.add(stars);

  // Panoramic Aravalli Hills ridge ring (stays anchored to world origin)
  const hills = buildAravalliHills();
  scene.add(hills.mesh);

  // 18 drifting low-poly cloud clusters
  const cloudGroupRoot = new THREE.Group();
  cloudGroupRoot.name = 'cloud_clusters';
  scene.add(cloudGroupRoot);

  const cloudRng = seededRandom(4242);
  const cloudMat = new THREE.MeshStandardMaterial({
    color: 0xfdfaf4,
    roughness: 0.92,
    metalness: 0.0,
    flatShading: true,
    transparent: true,
    opacity: 0.86,
  });
  const puffGeo = new THREE.IcosahedronGeometry(1, 1);
  const clouds: CloudEntry[] = [];

  for (let i = 0; i < 18; i++) {
    const cluster = new THREE.Group();
    const puffCount = 3 + Math.floor(cloudRng() * 3);
    for (let p = 0; p < puffCount; p++) {
      const puff = new THREE.Mesh(puffGeo, cloudMat);
      const sx = 9 + cloudRng() * 14;
      const sy = 3.2 + cloudRng() * 3.8;
      const sz = 6 + cloudRng() * 9;
      puff.scale.set(sx, sy, sz);
      puff.position.set(
        (p - (puffCount - 1) * 0.5) * (9 + cloudRng() * 5),
        (cloudRng() - 0.35) * 3.6,
        (cloudRng() - 0.5) * 6.5
      );
      puff.rotation.y = cloudRng() * Math.PI * 2;
      puff.castShadow = false;
      puff.receiveShadow = false;
      cluster.add(puff);
    }

    const angle = (i / 18) * Math.PI * 2 + (cloudRng() - 0.5) * 0.25;
    const radius = 260 + cloudRng() * 400;
    const baseY = 135 + cloudRng() * 75;
    const x = CAMPUS_CENTER_X + Math.cos(angle) * radius;
    const z = CAMPUS_CENTER_Z + Math.sin(angle) * radius;
    cluster.position.set(x, baseY, z);
    cluster.scale.setScalar(1.35 + cloudRng() * 1.15);
    cloudGroupRoot.add(cluster);

    clouds.push({
      group: cluster,
      baseY,
      baseZ: z,
      speed: 1.6 + cloudRng() * 2.8,
      bobPhase: cloudRng() * Math.PI * 2,
    });
  }

  // State & scratch vectors (default 10.2h bright sunlit Jaipur morning)
  let currentHour = 10.2;
  let nightFactor = 0.0;
  const sunDir = new THREE.Vector3(0.45, 0.78, 0.42).normalize();
  const moonDir = new THREE.Vector3(0.86, 0.42, -0.32).normalize();
  const lightDir = new THREE.Vector3(0.45, 0.78, 0.42).normalize();

  const lerpColor = (a: THREE.Color, b: THREE.Color, t: number, out: THREE.Color): void => {
    out.copy(a).lerp(b, t);
  };

  const applyTimeOfDay = (hours: number): void => {
    currentHour = normalizeHour(hours);

    let k0 = KEYFRAMES[0];
    let k1 = KEYFRAMES[KEYFRAMES.length - 1];
    for (let i = 0; i < KEYFRAMES.length - 1; i++) {
      if (currentHour >= KEYFRAMES[i].hour && currentHour <= KEYFRAMES[i + 1].hour) {
        k0 = KEYFRAMES[i];
        k1 = KEYFRAMES[i + 1];
        break;
      }
    }
    const span = Math.max(0.0001, k1.hour - k0.hour);
    const t = Math.max(0, Math.min(1, (currentHour - k0.hour) / span));
    const smoothT = t * t * (3 - 2 * t);

    lerpColor(k0.zenith, k1.zenith, smoothT, skyUniforms.uZenith.value);
    lerpColor(k0.horizon, k1.horizon, smoothT, skyUniforms.uHorizon.value);
    lerpColor(k0.ground, k1.ground, smoothT, skyUniforms.uGround.value);
    lerpColor(k0.sunGlow, k1.sunGlow, smoothT, skyUniforms.uSunGlow.value);

    nightFactor = THREE.MathUtils.lerp(k0.nightFactor, k1.nightFactor, smoothT);
    skyUniforms.uNightFactor.value = nightFactor;

    // Sync scene fog
    fog.color.copy(skyUniforms.uHorizon.value);
    fog.density = THREE.MathUtils.lerp(k0.fogDensity, k1.fogDensity, smoothT);

    // Sync lights
    lerpColor(k0.sunColor, k1.sunColor, smoothT, sunLight.color);
    sunLight.intensity = THREE.MathUtils.lerp(k0.sunIntensity, k1.sunIntensity, smoothT);
    lerpColor(k0.hemiSky, k1.hemiSky, smoothT, hemiLight.color);
    lerpColor(k0.hemiGround, k1.hemiGround, smoothT, hemiLight.groundColor);
    hemiLight.intensity = THREE.MathUtils.lerp(k0.hemiIntensity, k1.hemiIntensity, smoothT);

    // Tint clouds & Aravalli Hills to match atmosphere
    lerpColor(k0.cloudTint, k1.cloudTint, smoothT, cloudMat.color);
    lerpColor(k0.hillTint, k1.hillTint, smoothT, hills.material.color);

    // Compute Sun arc (rises East +X at 6h, high South-ish sky at 12h, sets West -X at 18.5h)
    const dayArc = (currentHour - 6.0) / 12.5; // 0 at 6h, 0.5 at 12.25h, 1.0 at 18.5h
    const elevAngle = Math.sin(dayArc * Math.PI) * 1.18; // radians, peaks ~68 deg
    const azimuth = (dayArc - 0.5) * Math.PI * 0.96; // east to west sweeping across south (+Z)

    if (dayArc >= -0.08 && dayArc <= 1.08) {
      const clampedElev = Math.max(-0.18, elevAngle);
      const horiz = Math.cos(clampedElev);
      sunDir.set(
        -Math.sin(azimuth) * horiz,
        Math.sin(clampedElev),
        Math.cos(azimuth) * horiz * 0.72 + 0.28
      );
      sunDir.normalize();
    } else {
      // Below horizon during deep night
      sunDir.set(-0.6, -0.45, 0.35).normalize();
    }
    skyUniforms.uSunDir.value.copy(sunDir);

    // Sun visual position
    sunDisc.position.copy(sunDir).multiplyScalar(940);
    sunHalo.position.copy(sunDir).multiplyScalar(915);
    const sunFade = THREE.MathUtils.clamp((sunDir.y + 0.06) * 5.0, 0, 1);
    sunDisc.visible = sunFade > 0.01;
    sunHalo.visible = sunFade > 0.01;
    sunHaloMat.color.copy(skyUniforms.uSunGlow.value);
    sunHaloMat.opacity = sunFade * 0.85;
    sunMat.color.copy(skyUniforms.uSunGlow.value).lerp(new THREE.Color(0xffffff), 0.55);

    // Moon arc opposite sun
    const moonPhase = ((currentHour + 12) % 24 - 6.0) / 12.5;
    const moonElev = Math.max(0.18, Math.sin(THREE.MathUtils.clamp(moonPhase, 0.05, 0.95) * Math.PI) * 0.85);
    const moonAz = (moonPhase - 0.5) * Math.PI * 0.85;
    moonDir.set(
      -Math.sin(moonAz) * Math.cos(moonElev),
      Math.sin(moonElev),
      -0.45 * Math.cos(moonElev) - 0.22
    ).normalize();
    moonDisc.position.copy(moonDir).multiplyScalar(920);
    moonHalo.position.copy(moonDir).multiplyScalar(900);

    const moonAlpha = THREE.MathUtils.smoothstep(nightFactor, 0.12, 0.75);
    moonDisc.visible = moonAlpha > 0.01;
    moonHalo.visible = moonAlpha > 0.01;
    moonMat.opacity = moonAlpha * 0.96;
    moonHaloMat.opacity = moonAlpha * 0.62;

    // Stars opacity
    starUniforms.uOpacity.value = THREE.MathUtils.smoothstep(nightFactor, 0.22, 0.88);
    stars.visible = starUniforms.uOpacity.value > 0.005;

    // Choose directional shadow-casting light vector (sun by day, moon by night)
    if (nightFactor < 0.65 && sunDir.y > 0.05) {
      lightDir.copy(sunDir);
    } else {
      lightDir.copy(moonDir);
    }
    if (lightDir.y < 0.22) {
      lightDir.y = 0.22;
      lightDir.normalize();
    }
  };

  applyTimeOfDay(currentHour);

  const update = (
    dt: number,
    elapsed: number,
    playerPos: { x: number; y: number; z: number }
  ): void => {
    // Keep sky dome, sun, moon, and stars centered on player horizontally
    skyGroup.position.set(playerPos.x, 0, playerPos.z);

    // Snap directional shadow camera target to 2m grid around playerPos
    const snapX = Math.round(playerPos.x / 2) * 2;
    const snapZ = Math.round(playerPos.z / 2) * 2;
    sunLight.target.position.set(snapX, 0, snapZ);
    sunLight.target.updateMatrixWorld();
    sunLight.position.set(
      snapX + lightDir.x * 165,
      lightDir.y * 165,
      snapZ + lightDir.z * 165
    );

    // Animate twinkling stars
    starUniforms.uTime.value = elapsed;

    // Drift cloud clusters gently across the sky around campus center
    for (let i = 0; i < clouds.length; i++) {
      const c = clouds[i];
      c.group.position.x += c.speed * dt;
      if (c.group.position.x > CAMPUS_CENTER_X + 700) {
        c.group.position.x = CAMPUS_CENTER_X - 700;
      }
      c.group.position.y = c.baseY + Math.sin(elapsed * 0.22 + c.bobPhase) * 1.8;
    }
  };

  const dispose = (): void => {
    scene.remove(skyGroup);
    scene.remove(hills.mesh);
    scene.remove(cloudGroupRoot);

    skyGeo.dispose();
    skyMat.dispose();
    sunGeo.dispose();
    sunMat.dispose();
    sunHaloTex.dispose();
    sunHaloMat.dispose();
    moonGeo.dispose();
    moonMat.dispose();
    moonHaloTex.dispose();
    moonHaloMat.dispose();
    starGeo.dispose();
    starMat.dispose();
    hills.geometry.dispose();
    hills.material.dispose();
    puffGeo.dispose();
    cloudMat.dispose();
  };

  return {
    setTimeOfDay: applyTimeOfDay,
    getTimeOfDay: () => currentHour,
    getNightFactor: () => nightFactor,
    update,
    dispose,
  };
}
