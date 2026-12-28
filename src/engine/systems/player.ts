import * as THREE from 'three';
import type { LandmarkDef, PlayerMode, StartPreset, SurfaceType } from '@/types/campus';
import { getGroundInfo, resolveCollisions, WORLD_BOUNDS } from '@/engine/core/terrain';
import { LANDMARKS } from '@/engine/systems/landmarks';

const WALK_SPEED = 8.4;
const SPRINT_SPEED = 14.5;
const SCOOTER_MULT = 2.4;
const DRONE_SPEED = 26;
const DRONE_FAST_MULT = 1.65;
const GRAVITY = 24;
const JUMP_SPEED = 8.6;
const WALK_EYE_HEIGHT = 1.72;
const SCOOTER_EYE_HEIGHT = 2.02;
const PLAYER_RADIUS = 0.55;
const PLAYER_HEIGHT = 1.7;
const MAX_PITCH = 1.38;
const MIN_PITCH = -1.32;
const MAX_DRONE_Y = 240;
const DRONE_BOUNDS_PAD = 60;

export interface PlayerUpdateResult {
  speed: number;
  surface: SurfaceType;
  sprinting: boolean;
  onGround: boolean;
  newlyDiscovered: LandmarkDef[];
}

export interface PlayerControllerOptions {
  camera: THREE.PerspectiveCamera;
  canvas: HTMLCanvasElement;
  onPointerLockChange?: (locked: boolean) => void;
  onModeChange?: (mode: PlayerMode) => void;
  onUserGesture?: () => void;
}

export class PlayerController {
  public mode: PlayerMode = 'walk';
  public position = new THREE.Vector3(0, 0, 33);
  public yaw = 0;
  public pitch = 0.2;
  public pointerLocked = false;
  public enabled = false;

  private readonly camera: THREE.PerspectiveCamera;
  private readonly canvas: HTMLCanvasElement;
  private readonly onPointerLockChange?: (locked: boolean) => void;
  private readonly onModeChange?: (mode: PlayerMode) => void;
  private readonly onUserGesture?: () => void;

  private readonly keys = new Set<string>();
  private readonly velocity = new THREE.Vector3();
  private readonly forwardVec = new THREE.Vector3();
  private readonly rightVec = new THREE.Vector3();
  private readonly moveVec = new THREE.Vector3();

  private onGround = true;
  private currentSurface: SurfaceType = 'stone';
  private bobPhase = 0;
  private currentBobX = 0;
  private currentBobY = 0;
  private currentEyeHeight = WALK_EYE_HEIGHT;
  private scooterRoll = 0;
  private renderYaw = 0;
  private renderPitch = 0.2;
  private renderY = 0;
  private boostTimer = 0;
  private boostReason = '';
  private readonly discovered = new Set<string>();

  private isDragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private dragDistance = 0;
  private disposed = false;

  constructor(opts: PlayerControllerOptions) {
    this.camera = opts.camera;
    this.canvas = opts.canvas;
    this.onPointerLockChange = opts.onPointerLockChange;
    this.onModeChange = opts.onModeChange;
    this.onUserGesture = opts.onUserGesture;

    this.camera.rotation.order = 'YXZ';
    this.bindEvents();
    this.syncCamera(0, 0, 0);
  }

  private bindEvents(): void {
    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointermove', this.handlePointerMove);
    this.canvas.addEventListener('pointerdown', this.handlePointerDown);
    document.addEventListener('pointerlockchange', this.handlePointerLockChange);
    document.addEventListener('pointerlockerror', this.handlePointerLockError);
  }

  private readonly handleKeyDown = (e: KeyboardEvent): void => {
    const code = e.code;
    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Space'
    ) {
      if (this.enabled) {
        e.preventDefault();
      }
    }
    this.keys.add(code);
    if (this.enabled && this.onUserGesture) {
      this.onUserGesture();
    }
  };

  private readonly handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private readonly handleBlur = (): void => {
    this.keys.clear();
    this.isDragging = false;
  };

  private readonly handlePointerDown = (e: PointerEvent): void => {
    if (!this.enabled || e.button !== 0) return;
    if (this.onUserGesture) this.onUserGesture();
    this.isDragging = true;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.dragDistance = 0;
  };

  private readonly handlePointerMove = (e: PointerEvent): void => {
    if (!this.enabled) return;

    if (this.pointerLocked) {
      const sens = 0.0022;
      this.yaw -= e.movementX * sens;
      this.pitch = THREE.MathUtils.clamp(this.pitch - e.movementY * sens, MIN_PITCH, MAX_PITCH);
      return;
    }

    if (!this.isDragging) return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.dragDistance += Math.hypot(dx, dy);

    const dragSens = 0.0046;
    this.yaw -= dx * dragSens;
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy * dragSens, MIN_PITCH, MAX_PITCH);
  };

  private readonly handlePointerUp = (): void => {
    if (!this.isDragging) return;
    const wasClick = this.dragDistance < 4;
    this.isDragging = false;

    if (wasClick && this.enabled && !this.pointerLocked) {
      this.tryRequestPointerLock();
    }
  };

  private tryRequestPointerLock(): void {
    try {
      const el = this.canvas as HTMLCanvasElement & {
        requestPointerLock?: () => Promise<void> | void;
      };
      if (typeof el.requestPointerLock === 'function') {
        const result = el.requestPointerLock();
        if (result && typeof result.catch === 'function') {
          result.catch(() => undefined);
        }
      }
    } catch {
      // Embedded browsers may block pointer lock; drag-look remains active.
    }
  }

  private readonly handlePointerLockChange = (): void => {
    this.pointerLocked = document.pointerLockElement === this.canvas;
    if (this.onPointerLockChange) {
      this.onPointerLockChange(this.pointerLocked);
    }
  };

  private readonly handlePointerLockError = (): void => {
    this.pointerLocked = false;
    if (this.onPointerLockChange) {
      this.onPointerLockChange(false);
    }
  };

  public exitPointerLock(): void {
    try {
      if (document.pointerLockElement === this.canvas && typeof document.exitPointerLock === 'function') {
        document.exitPointerLock();
      }
    } catch {
      // Ignore pointer lock exit errors
    }
  }

  public setMode(next: PlayerMode, announce = true): void {
    if (this.mode === next) return;
    const prev = this.mode;
    this.mode = next;

    if (next === 'drone') {
      if (prev !== 'drone') {
        const ground = getGroundInfo(this.position.x, this.position.z, this.position.y);
        this.position.y = Math.max(this.position.y + this.currentEyeHeight + 1.5, ground.y + 8);
      }
      this.velocity.set(0, 0, 0);
      this.onGround = false;
    } else if (prev === 'drone') {
      const ground = getGroundInfo(this.position.x, this.position.z, this.position.y);
      this.position.y = ground.y;
      this.velocity.y = 0;
      this.onGround = true;
      this.currentSurface = ground.surface;
    }

    if (announce && this.onModeChange) {
      this.onModeChange(next);
    }
  }

  public toggleScooter(): PlayerMode {
    const next: PlayerMode = this.mode === 'scooter' ? 'walk' : 'scooter';
    this.setMode(next);
    return next;
  }

  public toggleDrone(): PlayerMode {
    const next: PlayerMode = this.mode === 'drone' ? 'walk' : 'drone';
    this.setMode(next);
    return next;
  }

  public grantSpeedBoost(seconds: number, reason: string): void {
    this.boostTimer = Math.max(this.boostTimer, seconds);
    this.boostReason = reason;
  }

  public getSpeedBoostRemaining(): number {
    return Math.max(0, this.boostTimer);
  }

  public getSpeedBoostReason(): string {
    return this.boostReason;
  }

  public getDiscoveredIds(): string[] {
    return Array.from(this.discovered);
  }

  public markDiscovered(id: string): boolean {
    if (this.discovered.has(id)) return false;
    this.discovered.add(id);
    return true;
  }

  public clearKeys(): void {
    this.keys.clear();
    this.isDragging = false;
  }

  public teleportTo(landmark: LandmarkDef): void {
    this.position.set(landmark.position.x, landmark.position.y, landmark.position.z);
    this.yaw = landmark.yaw;
    this.pitch = landmark.pitch;
    this.velocity.set(0, 0, 0);
    this.scooterRoll = 0;

    if (landmark.aerial) {
      this.setMode('drone');
      this.position.y = Math.max(landmark.position.y, 18);
    } else {
      if (this.mode === 'drone') {
        this.setMode('walk');
      }
      const ground = getGroundInfo(this.position.x, this.position.z, this.position.y);
      this.position.y = ground.y;
      this.currentSurface = ground.surface;
      this.onGround = true;
    }

    this.renderYaw = this.yaw;
    this.renderPitch = this.pitch;
    this.renderY = this.position.y;
    this.currentBobX = 0;
    this.currentBobY = 0;
    this.syncCamera(0, 0, 0);
  }

  public setStartPreset(preset: StartPreset): void {
    this.velocity.set(0, 0, 0);
    this.scooterRoll = 0;
    this.keys.clear();

    if (preset === 'gate') {
      this.setMode('walk', false);
      const ground = getGroundInfo(-134, 170, 0);
      this.position.set(-134, ground.y, 170);
      this.yaw = -1.116;
      this.pitch = 0.05;
      this.currentSurface = ground.surface;
      this.onGround = true;
    } else if (preset === 'drone') {
      this.setMode('drone', false);
      this.position.set(-60, 185, 290);
      this.yaw = -0.18;
      this.pitch = -0.58;
      this.onGround = false;
    } else {
      this.setMode('walk', false);
      const ground = getGroundInfo(60, 88, 0);
      this.position.set(60, ground.y, 88);
      this.yaw = 0.36;
      this.pitch = 0.12;
      this.currentSurface = ground.surface;
      this.onGround = true;
    }

    this.currentEyeHeight = this.mode === 'scooter' ? SCOOTER_EYE_HEIGHT : WALK_EYE_HEIGHT;
    this.renderYaw = this.yaw;
    this.renderPitch = this.pitch;
    this.renderY = this.position.y;
    this.currentBobX = 0;
    this.currentBobY = 0;
    this.syncCamera(0, 0, 0);
  }

  public getHeadingInfo(): { headingDeg: number; headingLabel: string } {
    const raw = ((-this.yaw * 180) / Math.PI) % 360;
    const deg = raw < 0 ? raw + 360 : raw;
    const labels = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    const idx = Math.round(deg / 45) % 8;
    return { headingDeg: Math.round(deg) % 360, headingLabel: labels[idx] };
  }

  public update(dt: number): PlayerUpdateResult {
    const clampedDt = Math.min(dt, 0.05);

    if (this.boostTimer > 0) {
      this.boostTimer = Math.max(0, this.boostTimer - clampedDt);
      if (this.boostTimer === 0) {
        this.boostReason = '';
      }
    }

    const forwardInput =
      (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
      (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    const rightInput =
      (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) -
      (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);
    const sprinting = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');

    this.forwardVec.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this.rightVec.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    this.moveVec.set(0, 0, 0);
    this.moveVec.addScaledVector(this.forwardVec, forwardInput);
    this.moveVec.addScaledVector(this.rightVec, rightInput);
    if (this.moveVec.lengthSq() > 1) {
      this.moveVec.normalize();
    }

    let speed = 0;

    if (this.mode === 'drone') {
      const ascend =
        (this.keys.has('Space') || this.keys.has('KeyE') ? 1 : 0) -
        (this.keys.has('KeyQ') || this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.keys.has('KeyC')
          ? 1
          : 0);

      const flySpeed = DRONE_SPEED * (this.boostTimer > 0 ? DRONE_FAST_MULT : 1);
      const targetVx = this.moveVec.x * flySpeed;
      const targetVz = this.moveVec.z * flySpeed;
      const targetVy = ascend * 18;

      const lerp = 1 - Math.exp(-6.5 * clampedDt);
      this.velocity.x = THREE.MathUtils.lerp(this.velocity.x, targetVx, lerp);
      this.velocity.z = THREE.MathUtils.lerp(this.velocity.z, targetVz, lerp);
      this.velocity.y = THREE.MathUtils.lerp(this.velocity.y, targetVy, lerp);

      this.position.addScaledVector(this.velocity, clampedDt);

      // Keep drone camera from clipping through solid building walls when flying low
      resolveCollisions(this.position, PLAYER_RADIUS, 0.5);

      this.position.x = THREE.MathUtils.clamp(
        this.position.x,
        WORLD_BOUNDS.minX - DRONE_BOUNDS_PAD,
        WORLD_BOUNDS.maxX + DRONE_BOUNDS_PAD
      );
      this.position.z = THREE.MathUtils.clamp(
        this.position.z,
        WORLD_BOUNDS.minZ - DRONE_BOUNDS_PAD,
        WORLD_BOUNDS.maxZ + DRONE_BOUNDS_PAD
      );

      const ground = getGroundInfo(this.position.x, this.position.z, this.position.y);
      this.position.y = THREE.MathUtils.clamp(this.position.y, ground.y + 1.8, MAX_DRONE_Y);
      this.currentSurface = ground.surface;
      this.onGround = false;
      speed = Math.hypot(this.velocity.x, this.velocity.z);

      const targetRoll = THREE.MathUtils.clamp(-rightInput * 0.045, -0.06, 0.06);
      this.scooterRoll = THREE.MathUtils.lerp(this.scooterRoll, targetRoll, 1 - Math.exp(-7 * clampedDt));
      const lookLerp = 1 - Math.exp(-26 * clampedDt);
      this.renderYaw = THREE.MathUtils.lerp(this.renderYaw, this.yaw, lookLerp);
      this.renderPitch = THREE.MathUtils.lerp(this.renderPitch, this.pitch, lookLerp);
      this.renderY = THREE.MathUtils.lerp(this.renderY, this.position.y, 1 - Math.exp(-18 * clampedDt));
      this.currentBobX = THREE.MathUtils.lerp(this.currentBobX, 0, 1 - Math.exp(-12 * clampedDt));
      this.currentBobY = THREE.MathUtils.lerp(this.currentBobY, 0, 1 - Math.exp(-12 * clampedDt));
      this.syncCamera(this.currentBobX, this.currentBobY, this.scooterRoll);
    } else {
      const boostMult = this.boostTimer > 0 ? 1.48 : 1;
      const baseSpeed = this.mode === 'scooter' ? WALK_SPEED * SCOOTER_MULT : WALK_SPEED;
      const targetSpeed =
        (sprinting ? (this.mode === 'scooter' ? baseSpeed * 1.25 : SPRINT_SPEED) : baseSpeed) * boostMult;

      const accel = this.onGround ? (this.moveVec.lengthSq() > 0.01 ? 9.5 : 11.5) : 4.5;
      const lerp = 1 - Math.exp(-accel * clampedDt);
      this.velocity.x = THREE.MathUtils.lerp(this.velocity.x, this.moveVec.x * targetSpeed, lerp);
      this.velocity.z = THREE.MathUtils.lerp(this.velocity.z, this.moveVec.z * targetSpeed, lerp);

      if (this.onGround && this.keys.has('Space')) {
        this.velocity.y = JUMP_SPEED;
        this.onGround = false;
      }

      this.velocity.y -= GRAVITY * clampedDt;

      // Sub-stepped continuous collision resolution prevents tunneling through walls at ANY speed!
      const dx = this.velocity.x * clampedDt;
      const dz = this.velocity.z * clampedDt;
      const horizDist = Math.hypot(dx, dz);
      const steps = Math.max(1, Math.min(14, Math.ceil(horizDist / 0.22)));
      for (let s = 0; s < steps; s++) {
        this.position.x += dx / steps;
        this.position.z += dz / steps;
        resolveCollisions(this.position, PLAYER_RADIUS, PLAYER_HEIGHT);
      }

      this.position.y += this.velocity.y * clampedDt;
      resolveCollisions(this.position, PLAYER_RADIUS, PLAYER_HEIGHT);

      const ground = getGroundInfo(this.position.x, this.position.z, this.position.y);
      this.currentSurface = ground.surface;

      if (this.position.y <= ground.y) {
        this.position.y = ground.y;
        this.velocity.y = 0;
        this.onGround = true;
      } else if (this.onGround && this.position.y - ground.y <= 0.72) {
        // Smooth step-down on Grand Staircase, Amphitheatre tiers, and Underpass ramps
        this.position.y = THREE.MathUtils.lerp(this.position.y, ground.y, 1 - Math.exp(-22 * clampedDt));
        this.velocity.y = 0;
      } else if (this.position.y - ground.y > 0.72) {
        this.onGround = false;
      }

      speed = Math.hypot(this.velocity.x, this.velocity.z);

      // Smooth eye height bump between walk & scooter
      const desiredEye = this.mode === 'scooter' ? SCOOTER_EYE_HEIGHT : WALK_EYE_HEIGHT;
      this.currentEyeHeight = THREE.MathUtils.lerp(this.currentEyeHeight, desiredEye, 1 - Math.exp(-9 * clampedDt));

      // Subtle damped walking head-bob & scooter turn lean
      let targetBobY = 0;
      let targetBobX = 0;
      if (this.onGround && speed > 0.8 && this.mode === 'walk') {
        const freq = sprinting ? 11.0 : 8.0;
        this.bobPhase += clampedDt * freq * Math.min(1.25, speed / WALK_SPEED);
        const amp = sprinting ? 0.045 : 0.028;
        targetBobY = Math.sin(this.bobPhase) * amp;
        targetBobX = Math.cos(this.bobPhase * 0.5) * amp * 0.35;
      } else if (this.onGround && speed > 1.2 && this.mode === 'scooter') {
        this.bobPhase += clampedDt * 13;
        targetBobY = Math.sin(this.bobPhase) * 0.008;
      }
      const bobLerp = 1 - Math.exp(-12 * clampedDt);
      this.currentBobX = THREE.MathUtils.lerp(this.currentBobX, targetBobX, bobLerp);
      this.currentBobY = THREE.MathUtils.lerp(this.currentBobY, targetBobY, bobLerp);

      const lookLerp = 1 - Math.exp(-26 * clampedDt);
      this.renderYaw = THREE.MathUtils.lerp(this.renderYaw, this.yaw, lookLerp);
      this.renderPitch = THREE.MathUtils.lerp(this.renderPitch, this.pitch, lookLerp);
      this.renderY = THREE.MathUtils.lerp(this.renderY, this.position.y, 1 - Math.exp(-18 * clampedDt));

      const targetRoll =
        this.mode === 'scooter' && speed > 1.5 ? THREE.MathUtils.clamp(-rightInput * 0.068, -0.08, 0.08) : 0;
      this.scooterRoll = THREE.MathUtils.lerp(this.scooterRoll, targetRoll, 1 - Math.exp(-8 * clampedDt));

      this.syncCamera(this.currentBobX, this.currentBobY, this.scooterRoll);
    }

    const newlyDiscovered = this.checkLandmarkDiscovery();
    return {
      speed,
      surface: this.currentSurface,
      sprinting: sprinting && speed > 1.0,
      onGround: this.onGround,
      newlyDiscovered,
    };
  }

  private checkLandmarkDiscovery(): LandmarkDef[] {
    const found: LandmarkDef[] = [];
    for (let i = 0; i < LANDMARKS.length; i++) {
      const lm = LANDMARKS[i];
      if (this.discovered.has(lm.id)) continue;

      const dx = this.position.x - lm.discoverCenter.x;
      const dz = this.position.z - lm.discoverCenter.z;
      const dy = this.position.y - lm.discoverCenter.y;
      const horizDist = Math.hypot(dx, dz);

      if (horizDist <= lm.discoverRadius && Math.abs(dy) <= (this.mode === 'drone' ? 28 : 9)) {
        this.discovered.add(lm.id);
        found.push(lm);
      }
    }
    return found;
  }

  private syncCamera(bobX: number, bobY: number, roll: number): void {
    const eyeOffset = this.mode === 'drone' ? 0 : this.currentEyeHeight + bobY;
    this.camera.position.set(
      this.position.x + Math.cos(this.renderYaw) * bobX,
      this.renderY + eyeOffset,
      this.position.z - Math.sin(this.renderYaw) * bobX
    );
    this.camera.rotation.set(this.renderPitch, this.renderYaw, roll, 'YXZ');
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.exitPointerLock();
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointermove', this.handlePointerMove);
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    document.removeEventListener('pointerlockchange', this.handlePointerLockChange);
    document.removeEventListener('pointerlockerror', this.handlePointerLockError);
    this.keys.clear();
  }
}
