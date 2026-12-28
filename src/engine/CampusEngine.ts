import * as THREE from 'three';
import type {
  HudSnapshot,
  InteractableItem,
  InteractionContext,
  LoadingProgress,
  PlayerMode,
  StartPreset,
  SurfaceType,
  ToastData,
} from '@/types/campus';
import { getMaterials, resetMaterials, updateNightMaterials } from '@/engine/core/materials';
import { clearColliders, clearInteriorZones, getZoneName } from '@/engine/core/terrain';
import { clearTextureCache } from '@/engine/core/textures';
import { CampusAudio } from '@/engine/core/audio';
import { LANDMARKS } from '@/engine/systems/landmarks';
import { PlayerController } from '@/engine/systems/player';
import { createSkySystem, type SkySystem } from '@/engine/world/sky';
import { buildLandscape } from '@/engine/world/landscape';
import { buildAcademicZone } from '@/engine/world/academic';
import { buildStudentLife } from '@/engine/world/studentLife';
import { buildGhsHostels } from '@/engine/world/ghsHostels';
import { buildWalkableInteriors } from '@/engine/world/interiors';
import { createLivingCampus } from '@/engine/world/livingCampus';

const DEFAULT_TIME_OF_DAY = 10.2;
const HUD_UPDATE_INTERVAL = 1 / 15;
const TOAST_DURATION = 4.6;

export interface CampusEngineHooks {
  onToggleDrawer?: () => void;
  onTogglePhotoMode?: () => void;
  onLoadProgress?: (progress: LoadingProgress) => void;
}

interface AcademicHandle {
  interactables: InteractableItem[];
  update: (dt: number, elapsed: number, playerPos: { x: number; y: number; z: number }) => void;
}

interface StudentLifeHandle {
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

interface LivingCampusHandle {
  update: (dt: number, elapsed: number, nightFactor: number, concertMode: boolean) => void;
}

function yieldToPaint(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        window.setTimeout(resolve, 16);
      });
    });
  });
}

export class CampusEngine {
  private readonly canvas: HTMLCanvasElement;
  private readonly onHudUpdate: (snapshot: HudSnapshot) => void;
  private readonly hooks?: CampusEngineHooks;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly sunLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly player: PlayerController;
  private readonly audio: CampusAudio;

  private sky: SkySystem | null = null;
  private academic: AcademicHandle | null = null;
  private studentLife: StudentLifeHandle | null = null;
  private livingCampus: LivingCampusHandle | null = null;
  private readonly interactables: InteractableItem[] = [];
  private activeInteractable: InteractableItem | null = null;
  private readonly lightAnchors: Array<{
    x: number;
    y: number;
    z: number;
    color: number;
    intensity: number;
    distance: number;
    decay: number;
  }> = [];
  private readonly pooledLights: THREE.PointLight[] = [];
  private lastShadowX = 1e9;
  private lastShadowZ = 1e9;
  private shadowDirty = true;

  private rafId: number | null = null;
  private readyTimer: number | null = null;
  private disposed = false;
  private worldReady = false;
  private started = false;
  private inputPaused = false;
  private externalCamera = false;
  private concertMode = false;
  private medallionsFound = 0;
  private totalMedallions = 8;
  private hoopsScore = 0;

  private elapsed = 0;
  private lastFrameTime = 0;
  private hudAccum = 0;
  private fpsAccum = 0;
  private fpsFrames = 0;
  private currentFps = 60;
  private lastNightFactor = -1;

  private toast: ToastData | null = null;
  private toastRemaining = 0;
  private toastCounter = 1;

  constructor(
    canvas: HTMLCanvasElement,
    onHudUpdate: (snapshot: HudSnapshot) => void,
    hooks?: CampusEngineHooks
  ) {
    this.canvas = canvas;
    this.onHudUpdate = onHudUpdate;
    this.hooks = hooks;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0xe6be9e, 0.002);

    const width = canvas.clientWidth || window.innerWidth;
    const height = canvas.clientHeight || window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(60, Math.max(0.1, width / Math.max(1, height)), 0.15, 1600);
    this.renderer.setSize(width, height, false);

    this.hemiLight = new THREE.HemisphereLight(0xffdfba, 0x7b563c, 0.85);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xffca8b, 2.2);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 420;
    const d = 96;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.04;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    const fillLight = new THREE.DirectionalLight(0xaac8f0, 0.35);
    fillLight.position.set(-80, 40, -100);
    this.scene.add(fillLight);

    this.audio = new CampusAudio();

    this.player = new PlayerController({
      camera: this.camera,
      canvas: this.canvas,
      onPointerLockChange: () => this.emitHud(),
      onModeChange: () => this.emitHud(),
      onUserGesture: () => this.audio.unlock(),
    });
    this.player.setStartPreset('stairs');

    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('resize', this.resize);

    void this.initializeWorld();
  }

  private optimizeScenePerformance(): void {
    this.scene.updateMatrixWorld(true);
    const toRemove: THREE.PointLight[] = [];
    const tmpPos = new THREE.Vector3();

    const hasAncestorNamed = (obj: THREE.Object3D, names: string[]): boolean => {
      let cur: THREE.Object3D | null = obj;
      while (cur) {
        if (names.includes(cur.name)) return true;
        cur = cur.parent;
      }
      return false;
    };

    this.scene.traverse((obj) => {
      if (obj instanceof THREE.PointLight) {
        const keepDynamic =
          hasAncestorNamed(obj, ['oneiros_concert_stage', 'stadium_glow']) ||
          obj.name === 'stadium_glow';
        if (!keepDynamic && hasAncestorNamed(obj, ['WalkableInteriors', 'student_life_real_world', 'real_hero_subway', 'old_mess_food_hub'])) {
          obj.getWorldPosition(tmpPos);
          this.lightAnchors.push({
            x: tmpPos.x,
            y: tmpPos.y,
            z: tmpPos.z,
            color: obj.color.getHex(),
            intensity: obj.intensity,
            distance: obj.distance || 30,
            decay: obj.decay || 1.2,
          });
          toRemove.push(obj);
        }
      } else if (
        obj instanceof THREE.Mesh &&
        hasAncestorNamed(obj, ['WalkableInteriors', 'campus_landscape'])
      ) {
        obj.matrixAutoUpdate = false;
      }
    });

    for (const light of toRemove) {
      light.parent?.remove(light);
    }

    for (let i = 0; i < 3; i++) {
      const pl = new THREE.PointLight(0xfff1dc, 0, 32, 1.2);
      pl.castShadow = false;
      this.scene.add(pl);
      this.pooledLights.push(pl);
    }
  }

  private updatePooledLights(focusPos: { x: number; y: number; z: number }): void {
    if (this.pooledLights.length === 0 || this.lightAnchors.length === 0) return;

    let best0 = -1;
    let best1 = -1;
    let best2 = -1;
    let dist0 = Infinity;
    let dist1 = Infinity;
    let dist2 = Infinity;

    for (let i = 0; i < this.lightAnchors.length; i++) {
      const a = this.lightAnchors[i];
      const d = Math.hypot(focusPos.x - a.x, focusPos.y - a.y, focusPos.z - a.z);
      if (d > a.distance + 18) continue;
      if (d < dist0) {
        dist2 = dist1;
        best2 = best1;
        dist1 = dist0;
        best1 = best0;
        dist0 = d;
        best0 = i;
      } else if (d < dist1) {
        dist2 = dist1;
        best2 = best1;
        dist1 = d;
        best1 = i;
      } else if (d < dist2) {
        dist2 = d;
        best2 = i;
      }
    }

    const picked = [best0, best1, best2];
    const dists = [dist0, dist1, dist2];
    for (let i = 0; i < this.pooledLights.length; i++) {
      const pl = this.pooledLights[i];
      const idx = picked[i];
      if (idx < 0) {
        pl.intensity = 0;
        continue;
      }
      const a = this.lightAnchors[idx];
      const fade = THREE.MathUtils.clamp(1 - Math.max(0, dists[i] - a.distance) / 18, 0, 1);
      pl.position.set(a.x, a.y, a.z);
      pl.color.setHex(a.color);
      pl.distance = a.distance;
      pl.decay = a.decay;
      pl.intensity = a.intensity * fade;
    }
  }

  private emitProgress(percent: number, stage: string, ready = false): void {
    if (this.disposed) return;
    this.hooks?.onLoadProgress?.({ percent, stage, ready });
  }

  private async initializeWorld(): Promise<void> {
    clearColliders();
    clearInteriorZones();

    this.emitProgress(8, 'Preparing Procedural Textures & Materials…');
    await yieldToPaint();
    if (this.disposed) return;
    getMaterials();

    this.emitProgress(18, 'Initializing WebGL Renderer & Jaipur Sky…');
    await yieldToPaint();
    if (this.disposed) return;
    this.sky = createSkySystem(this.scene, this.sunLight, this.hemiLight);

    this.emitProgress(32, 'Paving 195 Real OSM Roads, Plazas & Boundaries…');
    await yieldToPaint();
    if (this.disposed) return;
    buildLandscape(this.scene);

    this.emitProgress(48, 'Constructing Saffron Dome, Grand Stairs & Academic Blocks…');
    await yieldToPaint();
    if (this.disposed) return;
    this.academic = buildAcademicZone(this.scene);

    this.emitProgress(62, 'Building AB2 Amphitheatre, Subway & Sports Arenas…');
    await yieldToPaint();
    if (this.disposed) return;
    this.studentLife = buildStudentLife(this.scene);
    this.totalMedallions = this.studentLife.totalMedallions;

    this.emitProgress(76, 'Building GHS Hostels, TEDx Chowk, Blue Spring & Blue Dove…');
    await yieldToPaint();
    if (this.disposed) return;
    const ghs = buildGhsHostels(this.scene);

    this.emitProgress(86, 'Furnishing Walkable Interiors (Dome, Library, Knowledge & Messes)…');
    await yieldToPaint();
    if (this.disposed) return;
    const interiors = buildWalkableInteriors(this.scene);

    this.emitProgress(92, 'Spawning Living Campus (Students, Vehicles & Lighting)…');
    await yieldToPaint();
    if (this.disposed) return;
    this.livingCampus = createLivingCampus(this.scene);

    this.interactables.push(
      ...this.academic.interactables,
      ...this.studentLife.interactables,
      ...ghs.interactables,
      ...interiors.interactables
    );

    this.emitProgress(93, 'Optimizing Lighting Pool & Compiling Shaders…');
    await yieldToPaint();
    if (this.disposed) return;

    this.optimizeScenePerformance();
    this.player.setStartPreset('stairs');
    this.setTimeOfDay(DEFAULT_TIME_OF_DAY);
    this.shadowDirty = true;
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.compile(this.scene, this.camera);

    // Pre-warm GPU textures, shadows, and pipelines across 5 campus sightlines while loader stays visible
    const warmupViews: Array<{ pos: [number, number, number]; look: [number, number, number]; pct: number; label: string }> = [
      { pos: [60, 10, 110], look: [92, 16, 152], pct: 94, label: 'Pre-warming Dome & Library Shaders…' },
      { pos: [146, 8, 71], look: [178, 8, 61], pct: 96, label: 'Pre-warming New Knowledge Centre Atrium…' },
      { pos: [-136, 12, 174], look: [-153.8, 5, 159.4], pct: 97, label: 'Pre-warming Gates, GHS & Mess Textures…' },
      { pos: [-305, 8, 250], look: [-325, 4, 240], pct: 98, label: 'Pre-warming Blue Spring & Blue Dove Halls…' },
      { pos: [148, 12, 42], look: [114, 2, -24], pct: 99, label: 'Finalizing AB2 Amphitheatre & Lighting…' },
    ];
    for (const v of warmupViews) {
      this.emitProgress(v.pct, v.label);
      this.camera.position.set(v.pos[0], v.pos[1], v.pos[2]);
      this.camera.lookAt(v.look[0], v.look[1], v.look[2]);
      this.camera.updateMatrixWorld();
      this.updatePooledLights({ x: v.pos[0], y: v.pos[1], z: v.pos[2] });
      this.renderer.render(this.scene, this.camera);
      await yieldToPaint();
      if (this.disposed) return;
    }

    // Set final landing orbit camera and warm 2 more frames before lifting loader
    this.updateOrbitCamera(0);
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.render(this.scene, this.camera);
    await yieldToPaint();
    if (this.disposed) return;
    this.renderer.render(this.scene, this.camera);

    this.worldReady = true;
    this.emitHud();
    this.emitProgress(100, 'Campus Pre-Warmed — Ready to Explore!', false);

    this.lastFrameTime = performance.now();
    this.rafId = requestAnimationFrame(this.loop);

    this.readyTimer = window.setTimeout(() => {
      if (!this.disposed) {
        this.emitProgress(100, 'Campus Ready', true);
      }
    }, 1050);
  }

  private readonly handleKeyDown = (e: KeyboardEvent): void => {
    if (!this.worldReady) return;
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
    ) {
      return;
    }

    if (e.repeat) return;

    switch (e.code) {
      case 'KeyM':
        this.toggleMute();
        break;
      case 'KeyB':
        this.toggleChillMusic();
        break;
      case 'KeyT':
        if (this.started && this.hooks?.onToggleDrawer) {
          this.hooks.onToggleDrawer();
        }
        break;
      case 'KeyP':
        if (this.started && this.hooks?.onTogglePhotoMode) {
          this.hooks.onTogglePhotoMode();
        }
        break;
      case 'KeyV':
        if (this.started && !this.inputPaused) {
          this.audio.unlock();
          const mode = this.player.toggleDrone();
          this.showToast(
            mode === 'drone' ? 'Aerial Mode' : 'Ground Mode',
            mode === 'drone' ? 'Drone Camera Activated' : 'Back on Campus Ground',
            mode === 'drone'
              ? 'WASD to fly • Space/E ascend • Q/Shift descend'
              : 'Press V anytime for aerial drone flight'
          );
          this.emitHud();
        }
        break;
      case 'KeyF':
        if (this.started && !this.inputPaused) {
          this.audio.unlock();
          const mode = this.player.toggleScooter();
          this.showToast(
            mode === 'scooter' ? 'Campus Mobility' : 'On Foot',
            mode === 'scooter' ? 'E-Scooter Cruise ON' : 'Walking Mode',
            mode === 'scooter'
              ? '2.4× speed across the vistas & GHS street'
              : 'Press F anytime to hop back on your E-Scooter'
          );
          this.emitHud();
        }
        break;
      case 'KeyE':
        if (this.started && !this.inputPaused && this.player.mode !== 'drone') {
          this.triggerInteract();
        }
        break;
      default:
        break;
    }
  };

  private createInteractionContext(): InteractionContext {
    return {
      toggleConcertMode: () => this.toggleConcertMode(),
      grantSpeedBoost: (seconds: number, reason: string) => {
        this.player.grantSpeedBoost(seconds, reason);
        this.emitHud();
      },
      showToast: (kicker: string, title: string, body: string) => {
        this.showToast(kicker, title, body);
      },
      playChime: (high = false) => {
        this.audio.unlock();
        this.audio.playChime(high);
      },
      recordHoopsScore: () => {
        this.hoopsScore += 1;
        this.audio.unlock();
        this.audio.playSwish();
        this.emitHud();
        return this.hoopsScore;
      },
    };
  }

  private showToast(kicker: string, title: string, body: string): void {
    this.toast = {
      id: this.toastCounter++,
      kicker,
      title,
      body,
    };
    this.toastRemaining = TOAST_DURATION;
    this.emitHud();
  }

  private findActiveInteractable(): InteractableItem | null {
    if (!this.started || this.player.mode === 'drone') return null;

    let best: InteractableItem | null = null;
    let bestDist = Infinity;
    const px = this.player.position.x;
    const py = this.player.position.y;
    const pz = this.player.position.z;

    for (let i = 0; i < this.interactables.length; i++) {
      const item = this.interactables[i];
      if (item.radius <= 0) continue;
      const dx = px - item.position.x;
      const dy = py - item.position.y;
      const dz = pz - item.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= item.radius && Math.abs(dy) <= 3.6 && dist < bestDist) {
        best = item;
        bestDist = dist;
      }
    }

    return best;
  }

  private updateOrbitCamera(elapsed: number): void {
    const targetX = 42;
    const targetY = 10;
    const targetZ = 148;
    const angle = elapsed * 0.12 - 0.55;
    const radius = 112 + Math.sin(elapsed * 0.08) * 10;
    const camX = targetX + Math.sin(angle) * radius;
    const camZ = targetZ + Math.cos(angle) * radius;
    const camY = 44 + Math.sin(elapsed * 0.15) * 8;

    this.camera.position.set(camX, camY, camZ);
    this.camera.lookAt(targetX, targetY, targetZ);
  }

  private readonly loop = (now: number): void => {
    if (this.disposed || !this.worldReady || !this.sky || !this.academic || !this.studentLife || !this.livingCampus) {
      return;
    }

    const rawDt = (now - this.lastFrameTime) / 1000;
    this.lastFrameTime = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
    this.elapsed += dt;

    this.fpsAccum += rawDt;
    this.fpsFrames += 1;
    if (this.fpsAccum >= 0.5) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsAccum);
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }

    if (this.toastRemaining > 0) {
      this.toastRemaining -= dt;
      if (this.toastRemaining <= 0) {
        this.toast = null;
        this.toastRemaining = 0;
      }
    }

    let speed = 0;
    let onGround = true;
    let sprinting = false;
    let surface: SurfaceType = 'stone';

    if (this.externalCamera) {
      // External cinematic camera drives position/lookAt directly
    } else if (this.started) {
      const res = this.player.update(dt);
      speed = res.speed;
      onGround = res.onGround;
      sprinting = res.sprinting;
      surface = res.surface;

      if (res.newlyDiscovered.length > 0) {
        const lm = res.newlyDiscovered[0];
        this.audio.playChime(true);
        this.showToast('Landmark Discovered', lm.name, lm.description);
      }
    } else {
      this.updateOrbitCamera(this.elapsed);
    }

    const focusPos = this.externalCamera
      ? { x: this.camera.position.x, y: this.camera.position.y, z: this.camera.position.z }
      : this.started
        ? { x: this.player.position.x, y: this.player.position.y, z: this.player.position.z }
        : { x: 0, y: 12, z: -12 };
    this.sky.update(dt, this.elapsed, focusPos);

    const nightFactor = this.sky.getNightFactor();
    if (Math.abs(nightFactor - this.lastNightFactor) > 0.005) {
      updateNightMaterials(nightFactor);
      this.lastNightFactor = nightFactor;
    }

    this.academic.update(dt, this.elapsed, focusPos);
    this.studentLife.update(
      dt,
      this.elapsed,
      nightFactor,
      this.concertMode,
      focusPos,
      this.started
        ? (title, found, total) => {
            this.medallionsFound = found;
            this.totalMedallions = total;
            this.audio.unlock();
            this.audio.playMedallionChime();
            this.showToast(
              `MUJ MEDALLION ${found} / ${total}`,
              title,
              found === total
                ? 'Incredible! You collected every Golden MUJ Medallion across campus & GHS!'
                : 'Keep exploring iconic campus spots to collect all Golden Medallions!'
            );
          }
        : undefined
    );
    this.livingCampus.update(dt, this.elapsed, nightFactor, this.concertMode);

    this.activeInteractable = this.findActiveInteractable();

    if (this.started) {
      this.audio.update(
        dt,
        focusPos,
        nightFactor,
        this.concertMode,
        speed,
        surface,
        sprinting,
        onGround
      );
    }

    this.updatePooledLights(focusPos);
    if (
      this.shadowDirty ||
      Math.hypot(focusPos.x - this.lastShadowX, focusPos.z - this.lastShadowZ) > 12
    ) {
      this.renderer.shadowMap.needsUpdate = true;
      this.lastShadowX = focusPos.x;
      this.lastShadowZ = focusPos.z;
      this.shadowDirty = false;
    }

    this.renderer.render(this.scene, this.camera);

    this.hudAccum += dt;
    if (this.hudAccum >= HUD_UPDATE_INTERVAL) {
      this.hudAccum = 0;
      this.emitHud();
    }

    this.rafId = requestAnimationFrame(this.loop);
  };

  private emitHud(): void {
    const { headingDeg, headingLabel } = this.player.getHeadingInfo();
    const px = this.started ? this.player.position.x : this.camera.position.x;
    const py = this.started ? this.player.position.y : this.camera.position.y;
    const pz = this.started ? this.player.position.z : this.camera.position.z;

    this.onHudUpdate({
      zoneName: getZoneName(px, py, pz),
      playerX: px,
      playerY: py,
      playerZ: pz,
      yaw: this.started ? this.player.yaw : Math.atan2(-(58 - px), -(126 - pz)),
      headingDeg,
      headingLabel,
      mode: this.player.mode,
      timeOfDay: this.sky ? this.sky.getTimeOfDay() : DEFAULT_TIME_OF_DAY,
      nightFactor: this.sky ? this.sky.getNightFactor() : 0,
      concertMode: this.concertMode,
      chillMusicOn: this.audio.chillMusicOn,
      muted: this.audio.muted,
      pointerLocked: this.player.pointerLocked,
      speedBoostRemaining: this.player.getSpeedBoostRemaining(),
      discoveredIds: this.player.getDiscoveredIds(),
      totalLandmarks: LANDMARKS.length,
      medallionsFound: this.medallionsFound,
      totalMedallions: this.totalMedallions,
      hoopsScore: this.hoopsScore,
      activePrompt: this.activeInteractable ? this.activeInteractable.label : null,
      toast: this.toast,
      started: this.started,
      fps: this.currentFps,
    });
  }

  public startExploring(preset: StartPreset): void {
    if (!this.worldReady) return;
    this.audio.unlock();
    this.audio.playChime(true);
    if (!this.audio.muted && !this.audio.chillMusicOn) {
      this.audio.toggleChillMusic();
    }
    this.started = true;
    this.player.setStartPreset(preset);
    this.player.enabled = !this.inputPaused;

    const welcomeMsg =
      preset === 'drone'
        ? 'WASD to fly • Space/E ascend • Q/Shift descend • V to land'
        : preset === 'gate'
          ? 'Walk east through aligned Main Gate 2 straight past I ♥ MANIPAL toward the Dome'
          : 'Climb the twin terracotta-runner Grand Staircase up to the open chhatri rooftop terrace';

    this.showToast(
      'Welcome to MUJ',
      preset === 'drone'
        ? 'Aerial Campus Overview'
        : preset === 'gate'
          ? 'MUJ Main Gate 2'
          : 'The Grand Staircase Plaza',
      welcomeMsg
    );
    this.emitHud();
  }

  public setInputPaused(paused: boolean): void {
    this.inputPaused = paused;
    this.player.enabled = this.worldReady && this.started && !paused;
    if (paused) {
      this.player.clearKeys();
      this.player.exitPointerLock();
    }
  }

  public teleportTo(landmarkId: string): void {
    if (!this.worldReady) return;
    const lm = LANDMARKS.find((item) => item.id === landmarkId);
    if (!lm) return;

    this.audio.unlock();
    if (!this.started) {
      this.started = true;
      this.player.enabled = !this.inputPaused;
    }

    this.player.teleportTo(lm);
    const newlyFound = this.player.markDiscovered(lm.id);
    this.audio.playChime(newlyFound);
    this.showToast(
      newlyFound ? 'Landmark Discovered' : 'Fast Traveled',
      lm.name,
      lm.description
    );
    this.emitHud();
  }

  public setTimeOfDay(hours: number): void {
    if (!this.sky) return;
    const normalized = ((hours % 24) + 24) % 24;
    this.sky.setTimeOfDay(normalized);
    const nf = this.sky.getNightFactor();
    updateNightMaterials(nf);
    this.lastNightFactor = nf;
    this.shadowDirty = true;
    this.emitHud();
  }

  public setMode(mode: PlayerMode): void {
    if (!this.worldReady) return;
    this.audio.unlock();
    this.player.setMode(mode);
    this.emitHud();
  }

  public toggleConcertMode(): boolean {
    this.audio.unlock();
    this.concertMode = !this.concertMode;
    this.shadowDirty = true;
    this.audio.playChime(this.concertMode);
    if (this.concertMode) {
      if (this.sky && this.sky.getTimeOfDay() > 7.5 && this.sky.getTimeOfDay() < 18.5) {
        this.setTimeOfDay(21.2);
      }
      this.showToast(
        'Oneiros Fest Live',
        'Grand Staircase Plaza Stage',
        'Concert lights & festival beats are live! Head to Grand Stairs Plaza.'
      );
    } else {
      this.showToast('Oneiros Stage', 'Concert Mode Hidden', 'Grand Stairs Plaza restored.');
    }
    this.emitHud();
    return this.concertMode;
  }

  public toggleChillMusic(): boolean {
    this.audio.unlock();
    const on = this.audio.toggleChillMusic();
    this.showToast(
      'Campus Ambience',
      on ? 'Chill Campus Music ON' : 'Chill Campus Music OFF',
      on ? 'Warm ambient chords playing softly (press B to toggle).' : 'Back to natural Jaipur breeze & birdsong.'
    );
    this.emitHud();
    return on;
  }

  public toggleMute(): boolean {
    this.audio.unlock();
    const muted = this.audio.toggleMute();
    this.emitHud();
    return muted;
  }

  public triggerInteract(): void {
    if (!this.activeInteractable) return;
    this.audio.unlock();
    this.activeInteractable.onInteract(this.createInteractionContext());
    this.emitHud();
  }

  public isWorldReady(): boolean {
    return this.worldReady;
  }

  public getCanvas(): HTMLCanvasElement {
    return this.canvas;
  }

  public getAudioStream(): MediaStream | null {
    return this.audio.getCaptureStream();
  }

  public setExternalCamera(active: boolean): void {
    this.externalCamera = active;
  }

  public setCinematicCamera(
    px: number,
    py: number,
    pz: number,
    lx: number,
    ly: number,
    lz: number,
    snapShadow = false
  ): void {
    this.externalCamera = true;
    this.camera.position.set(px, py, pz);
    this.camera.lookAt(lx, ly, lz);
    this.camera.updateMatrixWorld();
    if (snapShadow) {
      this.shadowDirty = true;
      this.renderer.shadowMap.needsUpdate = true;
      this.updatePooledLights({ x: px, y: py, z: pz });
    }
  }

  public resize = (): void => {
    if (this.disposed) return;
    const width = this.canvas.clientWidth || window.innerWidth;
    const height = this.canvas.clientHeight || window.innerHeight;
    if (width <= 0 || height <= 0) return;

    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
    this.renderer.setSize(width, height, false);
  };

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.readyTimer !== null) {
      clearTimeout(this.readyTimer);
      this.readyTimer = null;
    }

    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('resize', this.resize);

    this.player.dispose();
    this.audio.dispose();
    this.sky?.dispose();

    const paletteSet = new Set<THREE.Material>(Object.values(getMaterials()));
    const disposedGeos = new Set<THREE.BufferGeometry>();
    const disposedMats = new Set<THREE.Material>();

    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.InstancedMesh || obj instanceof THREE.Line || obj instanceof THREE.Points) {
        if (obj.geometry && !disposedGeos.has(obj.geometry)) {
          obj.geometry.dispose();
          disposedGeos.add(obj.geometry);
        }
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const mat of mats) {
          if (mat && !paletteSet.has(mat) && !disposedMats.has(mat)) {
            mat.dispose();
            disposedMats.add(mat);
          }
        }
      }
    });

    resetMaterials();
    clearTextureCache();
    clearColliders();
    clearInteriorZones();
    this.interactables.length = 0;
    this.renderer.dispose();
  }
}
