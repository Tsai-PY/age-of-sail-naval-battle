export type AmmoType = 'round' | 'chain';
export type Difficulty = 'novice' | 'veteran' | 'admiral';
export type SeaStateId = 'tradeWinds' | 'caribbeanGale' | 'stormSwell';
export type CameraMode = 'follow' | 'tactical' | 'deck';
export type GamePhase = 'menu' | 'playing' | 'victory' | 'defeat';

export interface SeaStatePreset {
  id: SeaStateId;
  label: string;
  description: string;
  windSpeedKnots: number;
  currentSpeedKnots: number;
  waveHeight: number;
  choppiness: number;
  surfaceColor: [number, number, number];
  waterColor: [number, number, number];
  skyTopColor: string;
  skyHorizonColor: string;
  sunColor: string;
  foamFactor: number;
  translucency: number;
}

export const SEA_STATE_PRESETS: Record<SeaStateId, SeaStatePreset> = {
  tradeWinds: {
    id: 'tradeWinds',
    label: '加勒比信風',
    description: '晴朗藍綠海面、穩定信風與溫和洋流',
    windSpeedKnots: 14,
    currentSpeedKnots: 2.5,
    waveHeight: 1.05,
    choppiness: 0.55,
    surfaceColor: [0.08, 0.56, 0.62],
    waterColor: [0.02, 0.16, 0.28],
    skyTopColor: '#1b649c',
    skyHorizonColor: '#9ed8eb',
    sunColor: '#fff5d6',
    foamFactor: 1.35,
    translucency: 2.6,
  },
  caribbeanGale: {
    id: 'caribbeanGale',
    label: '強勁季風',
    description: '波濤洶湧、強風高速航行與明顯洋流偏移',
    windSpeedKnots: 22,
    currentSpeedKnots: 4.2,
    waveHeight: 1.75,
    choppiness: 0.78,
    surfaceColor: [0.07, 0.44, 0.52],
    waterColor: [0.02, 0.12, 0.22],
    skyTopColor: '#1d4466',
    skyHorizonColor: '#7ea6ba',
    sunColor: '#ffebc2',
    foamFactor: 1.85,
    translucency: 2.2,
  },
  stormSwell: {
    id: 'stormSwell',
    label: '暴風湧浪',
    description: '高浪起伏考驗射擊時機，考驗極限操船',
    windSpeedKnots: 30,
    currentSpeedKnots: 5.5,
    waveHeight: 2.45,
    choppiness: 0.95,
    surfaceColor: [0.09, 0.28, 0.34],
    waterColor: [0.02, 0.08, 0.14],
    skyTopColor: '#182636',
    skyHorizonColor: '#546b78',
    sunColor: '#d9e3eb',
    foamFactor: 2.35,
    translucency: 1.6,
  },
};

export interface ShipTelemetry {
  name: string;
  hullHp: number;
  maxHullHp: number;
  sailHp: number;
  maxSailHp: number;
  flooding: number; // 0 to 100
  speedKnots: number;
  waterSpeedKnots: number;
  headingDeg: number; // 0 = North (-Z), 90 = East (+X)
  rudder: number; // -1 (Port) to +1 (Starboard)
  sailLevel: number; // 0, 0.33, 0.66, 1.0
  portReload: number; // 0 to 1 (1 = ready)
  starboardReload: number; // 0 to 1 (1 = ready)
  portInRange: boolean;
  starboardInRange: boolean;
  pointOfSail: string;
  windEfficiency: number; // -0.2 to 1.1
  blocksIntact: number;
  blocksTotal: number;
  sinking: boolean;
}

export interface CombatEvent {
  id: number;
  text: string;
  tone: 'hit' | 'danger' | 'info';
}

export interface HudSnapshot {
  phase: GamePhase;
  player: ShipTelemetry;
  enemy: ShipTelemetry;
  windDirDeg: number; // direction wind blows TOWARD (0 = North, 90 = East)
  windSpeedKnots: number;
  currentDirDeg: number; // direction current flows TOWARD
  currentSpeedKnots: number;
  ammo: AmmoType;
  cameraMode: CameraMode;
  distanceMeters: number;
  elapsedSeconds: number;
  playerShotsFired: number;
  playerHits: number;
  events: CombatEvent[];
}
