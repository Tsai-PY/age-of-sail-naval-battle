export type AmmoType = 'round' | 'chain';
export type Difficulty = 'novice' | 'veteran' | 'admiral';
export type SeaStateId = 'tradeWinds' | 'caribbeanGale' | 'stormSwell';
export type CameraMode = 'follow' | 'tactical' | 'deck';
export type GamePhase = 'menu' | 'playing' | 'victory' | 'defeat';
export type ShipClassId = 'small' | 'medium' | 'large';
export type FleetModeId = '1v1' | '2v2' | '2v1' | '1v2';
export type WingmanOrder = 'engage' | 'follow' | 'hold_fire' | 'board_target';

export interface ShipClassSpec {
  id: ShipClassId;
  label: string;
  shortLabel: string;
  description: string;
  scale: number;
  maxHullHp: number;
  maxSailHp: number;
  maxCrew: number;
  /** Ship draft in meters (Chapter 21.3.2: Small 3m / Medium 5m / Large 7m) */
  draftM: number;
  reloadDuration: number; // seconds (2x slower than original 4.6s)
  cannonsPerSide: number;
  cannonRange: number;
  damageMult: number;
  speedMult: number;
  turnMult: number;
  collisionRadius: number;
}

export const SHIP_CLASS_SPECS: Record<ShipClassId, ShipClassSpec> = {
  small: {
    id: 'small',
    label: '小型輕快艦',
    shortLabel: '小型',
    description: '高機動、吃水淺(3m)、每舷 3 砲',
    scale: 0.78,
    maxHullHp: 150,
    maxSailHp: 160,
    maxCrew: 45,
    draftM: 3,
    reloadDuration: 7.8,
    cannonsPerSide: 3,
    cannonRange: 114,
    damageMult: 0.85,
    speedMult: 1.22,
    turnMult: 1.42,
    collisionRadius: 12.5,
  },
  medium: {
    id: 'medium',
    label: '中型雙桅艦',
    shortLabel: '中型',
    description: '均衡火力、吃水 5m、每舷 5 砲',
    scale: 1.0,
    maxHullHp: 200,
    maxSailHp: 200,
    maxCrew: 80,
    draftM: 5,
    reloadDuration: 9.2,
    cannonsPerSide: 5,
    cannonRange: 128,
    damageMult: 1.0,
    speedMult: 1.0,
    turnMult: 1.0,
    collisionRadius: 15.5,
  },
  large: {
    id: 'large',
    label: '大型重裝艦',
    shortLabel: '大型',
    description: '重砲火力、吃水深(7m)、每舷 8 砲',
    scale: 1.24,
    maxHullHp: 280,
    maxSailHp: 240,
    maxCrew: 135,
    draftM: 7,
    reloadDuration: 10.8,
    cannonsPerSide: 8,
    cannonRange: 146,
    damageMult: 1.22,
    speedMult: 0.85,
    turnMult: 0.74,
    collisionRadius: 19.0,
  },
};

export interface FleetModeSpec {
  id: FleetModeId;
  label: string;
  playerCount: number;
  enemyCount: number;
}

export const FLEET_MODES: Record<FleetModeId, FleetModeSpec> = {
  '1v1': { id: '1v1', label: '1 對 1', playerCount: 1, enemyCount: 1 },
  '2v2': { id: '2v2', label: '2 對 2', playerCount: 2, enemyCount: 2 },
  '2v1': { id: '2v1', label: '2 對 1', playerCount: 2, enemyCount: 1 },
  '1v2': { id: '1v2', label: '1 對 2', playerCount: 1, enemyCount: 2 },
};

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
  uid: string;
  team: 'player' | 'enemy';
  name: string;
  shipClass: ShipClassId;
  classLabel: string;
  hullHp: number;
  maxHullHp: number;
  sailHp: number;
  maxSailHp: number;
  crew: number;
  maxCrew: number;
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
  captured?: boolean;
  isFlagship?: boolean;
}

export interface MinimapShipDot {
  uid: string;
  team: 'player' | 'enemy';
  x: number;
  z: number;
  headingDeg: number;
  isFlagship: boolean;
  isActive: boolean;
  sinking: boolean;
}

export interface BoardingCandidate {
  targetUid: string;
  targetName: string;
  targetClassLabel: string;
  distance: number;
  winChancePct: number;
}

export interface BoardingState {
  status: 'fighting' | 'victory_choice';
  attackerName: string;
  attackerClassLabel: string;
  attackerCrew: number;
  attackerMaxCrew: number;
  attackerHullPct: number;
  defenderUid: string;
  defenderName: string;
  defenderClassLabel: string;
  defenderCrew: number;
  defenderMaxCrew: number;
  defenderHullPct: number;
  winChancePct: number;
  progress: number; // 0..1 during fighting
  /** In PvP, 'host' controls the left (blue/gold) ship and 'guest' controls the right (crimson) ship */
  mySide: 'host' | 'guest';
  /** In PvP victory_choice, indicates which side won the boarding fight and gets Capture/Scuttle choice */
  winnerSide?: 'host' | 'guest';
  isOnlinePvp?: boolean;
}

export interface CombatEvent {
  id: number;
  text: string;
  tone: 'hit' | 'danger' | 'info';
}

export interface HudSnapshot {
  phase: GamePhase;
  fleetMode: FleetModeId;
  playerClass: ShipClassId;
  enemyClass: ShipClassId;
  activePlayerIndex: number;
  player: ShipTelemetry; // currently controlled player ship
  playerShips: ShipTelemetry[];
  enemyShips: ShipTelemetry[];
  boardingCandidate: BoardingCandidate | null;
  boarding: BoardingState | null;
  capturedCount: number;
  tacticalTimeScale: 0 | 1 | 2;
  wingmanOrder: WingmanOrder;
  netRole: 'offline' | 'host' | 'guest';
  isCampaignBattle: boolean;
  retreatAllowed: boolean;
  minimapShips: MinimapShipDot[];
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
