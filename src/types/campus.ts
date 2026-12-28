export type SurfaceType = 'stone' | 'grass' | 'asphalt' | 'marble' | 'underpass' | 'wood';

export interface GroundInfo {
  y: number;
  surface: SurfaceType;
}

export interface ColliderBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  label: string;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface InteractableItem {
  id: string;
  label: string;
  position: Vec3;
  radius: number;
  onInteract: (ctx: InteractionContext) => void;
}

export interface InteractionContext {
  toggleConcertMode: () => boolean;
  grantSpeedBoost: (seconds: number, reason: string) => void;
  showToast: (kicker: string, title: string, body: string) => void;
  playChime: (high?: boolean) => void;
  recordHoopsScore: () => number;
}

export interface LoadingProgress {
  percent: number;
  stage: string;
  ready: boolean;
}

export type LandmarkCategory =
  | 'Entrance'
  | 'Iconic'
  | 'Academic'
  | 'Culture'
  | 'Food'
  | 'Transit'
  | 'Hostels'
  | 'Sports';

export interface LandmarkDef {
  id: string;
  name: string;
  shortName: string;
  category: LandmarkCategory;
  color: string;
  position: Vec3;
  yaw: number;
  pitch: number;
  discoverCenter: Vec3;
  discoverRadius: number;
  description: string;
  aerial?: boolean;
}

export type PlayerMode = 'walk' | 'scooter' | 'drone';

export type StartPreset = 'gate' | 'stairs' | 'drone';

export interface ToastData {
  id: number;
  kicker: string;
  title: string;
  body: string;
}

export interface HudSnapshot {
  zoneName: string;
  playerX: number;
  playerY: number;
  playerZ: number;
  yaw: number;
  headingDeg: number;
  headingLabel: string;
  mode: PlayerMode;
  timeOfDay: number;
  nightFactor: number;
  concertMode: boolean;
  chillMusicOn: boolean;
  muted: boolean;
  pointerLocked: boolean;
  speedBoostRemaining: number;
  discoveredIds: string[];
  totalLandmarks: number;
  medallionsFound: number;
  totalMedallions: number;
  hoopsScore: number;
  activePrompt: string | null;
  toast: ToastData | null;
  started: boolean;
  fps: number;
}

export interface CampusUiState {
  drawerOpen: boolean;
  photoMode: boolean;
}
