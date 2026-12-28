import * as THREE from 'three';
import {
  getSandstoneTextures,
  getDomeRibTexture,
  getJaliTexture,
  getMarbleFloorTexture,
  getPaverTexture,
  getGrassTexture,
  getAsphaltTexture,
  getGlassFacadeTextures,
  getHostelWallTextures,
  getConcreteTileTexture,
  getPoolWaterTexture,
  createAb1MuralTexture,
  createLhcWallTexture,
  getGhsCorridorWallTexture,
  getCurbStripeTexture,
} from './textures';

export interface MaterialsPalette {
  sandstone: THREE.MeshStandardMaterial;
  sandstoneLight: THREE.MeshStandardMaterial;
  sandstoneDark: THREE.MeshStandardMaterial;
  dome: THREE.MeshStandardMaterial;
  jali: THREE.MeshStandardMaterial;
  marble: THREE.MeshStandardMaterial;
  paver: THREE.MeshStandardMaterial;
  grass: THREE.MeshStandardMaterial;
  asphalt: THREE.MeshStandardMaterial;
  glassFacade: THREE.MeshStandardMaterial;
  hostelWarm: THREE.MeshStandardMaterial;
  hostelCool: THREE.MeshStandardMaterial;
  underpassTile: THREE.MeshStandardMaterial;
  ab1Mural: THREE.MeshStandardMaterial;
  lhcAccentWall: THREE.MeshStandardMaterial;
  ghsCorridorWall: THREE.MeshStandardMaterial;
  curbStripe: THREE.MeshStandardMaterial;
  creamCeiling: THREE.MeshStandardMaterial;
  mapleWood: THREE.MeshStandardMaterial;
  olivePinboard: THREE.MeshStandardMaterial;
  orangeLocker: THREE.MeshStandardMaterial;
  crimsonWall: THREE.MeshStandardMaterial;
  graniteDark: THREE.MeshStandardMaterial;
  concrete: THREE.MeshStandardMaterial;
  wood: THREE.MeshStandardMaterial;
  darkMetal: THREE.MeshStandardMaterial;
  gold: THREE.MeshStandardMaterial;
  whitePlaster: THREE.MeshStandardMaterial;
  water: THREE.MeshPhysicalMaterial;
  lampBulb: THREE.MeshStandardMaterial;
  stringLight: THREE.MeshStandardMaterial;
  fluorescent: THREE.MeshStandardMaterial;
  floodlight: THREE.MeshStandardMaterial;
  trunk: THREE.MeshStandardMaterial;
  foliage: THREE.MeshStandardMaterial;
  foliageLight: THREE.MeshStandardMaterial;
  bougainvillea: THREE.MeshStandardMaterial;
  solarPanel: THREE.MeshStandardMaterial;
}

let palette: MaterialsPalette | null = null;

export function getMaterials(): MaterialsPalette {
  if (palette) return palette;

  const ss = getSandstoneTextures(4, 2);
  const ssDark = getSandstoneTextures(3, 2);
  const domeTex = getDomeRibTexture();
  const glassTex = getGlassFacadeTextures(3, 2);
  // Real GHS colors verified from YouTube frames: warm mustard-yellow & soft coral-peach
  const hostelWarmTex = getHostelWallTextures('#ebb038');
  const hostelCoolTex = getHostelWallTextures('#f3c494');

  palette = {
    sandstone: new THREE.MeshStandardMaterial({
      map: ss.map,
      bumpMap: ss.bumpMap,
      bumpScale: 0.06,
      roughness: 0.84,
      metalness: 0.03,
      side: THREE.DoubleSide,
    }),
    sandstoneLight: new THREE.MeshStandardMaterial({
      color: 0xe9d8be,
      bumpMap: ss.bumpMap,
      bumpScale: 0.04,
      roughness: 0.8,
      metalness: 0.02,
      side: THREE.DoubleSide,
    }),
    sandstoneDark: new THREE.MeshStandardMaterial({
      color: 0xb9472e,
      bumpMap: ssDark.bumpMap,
      bumpScale: 0.08,
      roughness: 0.82,
      metalness: 0.03,
      side: THREE.DoubleSide,
    }),
    dome: new THREE.MeshStandardMaterial({
      map: domeTex.map,
      bumpMap: domeTex.bumpMap,
      bumpScale: 0.14,
      roughness: 0.5,
      metalness: 0.06,
      emissive: new THREE.Color(0x5a3c06),
      emissiveIntensity: 0.0,
    }),
    jali: new THREE.MeshStandardMaterial({
      map: getJaliTexture(4, 2),
      roughness: 0.78,
      metalness: 0.04,
      side: THREE.DoubleSide,
    }),
    marble: new THREE.MeshStandardMaterial({
      map: getMarbleFloorTexture(5, 5),
      roughness: 0.22,
      metalness: 0.08,
    }),
    paver: new THREE.MeshStandardMaterial({
      map: getPaverTexture(10, 10),
      roughness: 0.88,
      metalness: 0.02,
    }),
    grass: new THREE.MeshStandardMaterial({
      map: getGrassTexture(22, 22),
      roughness: 0.96,
      metalness: 0.0,
    }),
    asphalt: new THREE.MeshStandardMaterial({
      map: getAsphaltTexture(18, 1),
      roughness: 0.92,
      metalness: 0.04,
    }),
    glassFacade: new THREE.MeshStandardMaterial({
      map: glassTex.map,
      emissive: new THREE.Color(0xffd28a),
      emissiveMap: glassTex.emissiveMap,
      emissiveIntensity: 0.06,
      roughness: 0.18,
      metalness: 0.65,
      side: THREE.DoubleSide,
    }),
    hostelWarm: new THREE.MeshStandardMaterial({
      map: hostelWarmTex.map,
      emissive: new THREE.Color(0xffd28e),
      emissiveMap: hostelWarmTex.emissiveMap,
      emissiveIntensity: 0.05,
      roughness: 0.82,
      metalness: 0.03,
      side: THREE.DoubleSide,
    }),
    hostelCool: new THREE.MeshStandardMaterial({
      map: hostelCoolTex.map,
      emissive: new THREE.Color(0xffe2b8),
      emissiveMap: hostelCoolTex.emissiveMap,
      emissiveIntensity: 0.05,
      roughness: 0.82,
      metalness: 0.03,
      side: THREE.DoubleSide,
    }),
    underpassTile: new THREE.MeshStandardMaterial({
      map: getConcreteTileTexture(8, 2),
      roughness: 0.55,
      metalness: 0.05,
      side: THREE.DoubleSide,
    }),
    ab1Mural: new THREE.MeshStandardMaterial({
      map: createAb1MuralTexture(),
      roughness: 0.72,
      metalness: 0.02,
      side: THREE.DoubleSide,
    }),
    lhcAccentWall: new THREE.MeshStandardMaterial({
      map: createLhcWallTexture(),
      roughness: 0.68,
      metalness: 0.03,
      side: THREE.DoubleSide,
    }),
    ghsCorridorWall: new THREE.MeshStandardMaterial({
      map: getGhsCorridorWallTexture(2),
      roughness: 0.75,
      metalness: 0.02,
      side: THREE.DoubleSide,
    }),
    curbStripe: new THREE.MeshStandardMaterial({
      map: getCurbStripeTexture(10),
      roughness: 0.85,
      metalness: 0.02,
    }),
    creamCeiling: new THREE.MeshStandardMaterial({
      color: 0xf6f3ed,
      roughness: 0.88,
      metalness: 0.0,
      side: THREE.DoubleSide,
    }),
    mapleWood: new THREE.MeshStandardMaterial({
      color: 0xd9b382,
      roughness: 0.62,
      metalness: 0.04,
    }),
    olivePinboard: new THREE.MeshStandardMaterial({
      color: 0x6f8434,
      roughness: 0.94,
      metalness: 0.0,
    }),
    orangeLocker: new THREE.MeshStandardMaterial({
      color: 0xea6a14,
      roughness: 0.48,
      metalness: 0.08,
    }),
    crimsonWall: new THREE.MeshStandardMaterial({
      color: 0xb1232c,
      roughness: 0.72,
      metalness: 0.02,
      side: THREE.DoubleSide,
    }),
    graniteDark: new THREE.MeshStandardMaterial({
      color: 0x2c2a2a,
      roughness: 0.28,
      metalness: 0.14,
    }),
    concrete: new THREE.MeshStandardMaterial({
      color: 0xc2bbb0,
      roughness: 0.92,
      metalness: 0.02,
    }),
    wood: new THREE.MeshStandardMaterial({
      color: 0x8b5a34,
      roughness: 0.74,
      metalness: 0.04,
    }),
    darkMetal: new THREE.MeshStandardMaterial({
      color: 0x242830,
      roughness: 0.4,
      metalness: 0.78,
    }),
    gold: new THREE.MeshStandardMaterial({
      color: 0xf4c44e,
      roughness: 0.22,
      metalness: 0.88,
      emissive: new THREE.Color(0x3a2606),
      emissiveIntensity: 0.08,
    }),
    whitePlaster: new THREE.MeshStandardMaterial({
      color: 0xf6f3ee,
      roughness: 0.82,
      metalness: 0.02,
      side: THREE.DoubleSide,
    }),
    water: new THREE.MeshPhysicalMaterial({
      map: getPoolWaterTexture(),
      color: 0x20b9d6,
      roughness: 0.12,
      metalness: 0.08,
      transmission: 0.22,
      transparent: true,
      opacity: 0.88,
    }),
    lampBulb: new THREE.MeshStandardMaterial({
      color: 0xfff0cc,
      emissive: new THREE.Color(0xffbe66),
      emissiveIntensity: 0.35,
      roughness: 0.2,
    }),
    stringLight: new THREE.MeshStandardMaterial({
      color: 0xfff2d2,
      emissive: new THREE.Color(0xffc970),
      emissiveIntensity: 0.5,
      roughness: 0.25,
    }),
    fluorescent: new THREE.MeshStandardMaterial({
      color: 0xf5fbff,
      emissive: new THREE.Color(0xe6f4ff),
      emissiveIntensity: 1.75,
      roughness: 0.2,
    }),
    floodlight: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: new THREE.Color(0xdbeafe),
      emissiveIntensity: 0.22,
      roughness: 0.15,
    }),
    trunk: new THREE.MeshStandardMaterial({
      color: 0x6f523a,
      roughness: 0.94,
    }),
    foliage: new THREE.MeshStandardMaterial({
      color: 0x3d7830,
      roughness: 0.86,
    }),
    foliageLight: new THREE.MeshStandardMaterial({
      color: 0x5c9b40,
      roughness: 0.82,
    }),
    bougainvillea: new THREE.MeshStandardMaterial({
      color: 0xd93c8a,
      roughness: 0.78,
    }),
    solarPanel: new THREE.MeshStandardMaterial({
      color: 0x16294a,
      roughness: 0.2,
      metalness: 0.82,
    }),
  };

  return palette;
}

export function updateNightMaterials(nightFactor: number): void {
  const m = getMaterials();
  const nf = Math.max(0, Math.min(1, nightFactor));
  m.glassFacade.emissiveIntensity = 0.05 + nf * 1.15;
  m.hostelWarm.emissiveIntensity = 0.04 + nf * 1.05;
  m.hostelCool.emissiveIntensity = 0.04 + nf * 1.05;
  m.lampBulb.emissiveIntensity = 0.2 + nf * 2.4;
  m.stringLight.emissiveIntensity = 0.35 + nf * 2.1;
  m.floodlight.emissiveIntensity = 0.12 + nf * 2.6;
  m.dome.emissiveIntensity = nf * 0.28;
}

export function resetMaterials(): void {
  if (!palette) return;
  Object.values(palette).forEach((mat) => mat.dispose());
  palette = null;
}
