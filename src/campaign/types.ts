import { Difficulty, SeaStateId, ShipClassId } from '../game/types';
import { AdmiralId } from './admirals';

/**
 * Appendix A — Centralized Tunable Campaign Configuration
 * All strategic thresholds live here rather than being hardcoded in simulation logic.
 */
export const CAMPAIGN_CONFIG = {
  stateVersion: 1,
  mapWidth: 1000,
  mapHeight: 640,
  /** Encounter trigger radius as fraction of mapWidth (6%) */
  encounterRadiusRatio: 0.06,
  /** Retreat travel distance as fraction of mapWidth (15%) */
  retreatDistanceRatio: 0.15,
  /** Retreat speed multiplier (+25%) */
  retreatSpeedBonus: 1.25,
  /** Cooldown (game minutes) after encounter/battle before re-triggering */
  encounterCooldownMinutes: 30,
  /** Cooldown (game minutes) after retreat during which being caught forces battle */
  retreatForcedWindowMinutes: 180,
  /** Player port hull repair rate (% of max HP per game day) */
  portRepairRatePlayer: 0.2,
  /** Neutral port hull repair rate (% of max HP per game day) */
  portRepairRateNeutral: 0.1,
  /** Sail repair rate multiplier relative to hull repair */
  portSailRepairMultiplier: 1.25,
  /** Crew recovery rate at player port (% of max crew per game day) */
  crewRecoverRatePlayer: 0.15,
  /** Crew recovery rate at neutral port (% of max crew per game day) */
  crewRecoverRateNeutral: 0.075,
  /** AI fleet total HP ratio below which it returns to port (35%) */
  aiRepairThreshold: 0.35,
  /** AI fleet repairs until reaching this HP ratio before sortieing */
  aiResumeThreshold: 0.82,
  /** AI detection radius as fraction of mapWidth (20%) */
  aiDetectRadiusRatio: 0.2,
  /** Shallow water hull damage per game hour (% of max HP) by ship class */
  shoalDamagePerHour: {
    small: 0.01,
    medium: 0.02,
    large: 0.03,
  } as Record<ShipClassId, number>,
  /** Maximum ships per fleet */
  maxShipsPerFleet: 4,
  /** Base strategic sailing speed (map units per game hour) */
  baseMapSpeedPerHour: 18,
  /** Game minutes elapsed per real second at 1x speed */
  gameMinutesPerRealSecond: 12,
  /** Auto-save to localStorage after every battle result */
  autoSaveDefault: true,
  storageKey: 'blocksail-duel-campaign-save-v1',
};

export type FleetStatus =
  | 'sailing'
  | 'idle'
  | 'returning'
  | 'repairing'
  | 'engaging'
  | 'retreating';

export interface CampaignShip {
  id: string;
  name: string;
  shipClass: ShipClassId;
  hullHp: number;
  maxHullHp: number;
  sailHp: number;
  maxSailHp: number;
  crew: number;
  maxCrew: number;
  isFlagship: boolean;
  fleetId: string;
}

export interface CampaignFleet {
  id: string;
  name: string;
  team: 'player' | 'enemy';
  x: number;
  y: number;
  headingDeg: number;
  destX: number | null;
  destY: number | null;
  targetPortId: string | null;
  dockedPortId: string | null;
  status: FleetStatus;
  shipIds: string[];
  cooldownMinutes: number;
  forcedEngageMinutes: number;
  inShoals: boolean;
}

export interface CampaignPort {
  id: string;
  name: string;
  team: 'player' | 'enemy' | 'neutral';
  x: number;
  y: number;
  /** Port supply level 0..100 (P1-4 merchant supply lines) */
  supply: number;
}

export interface MerchantConvoy {
  id: string;
  team: 'player' | 'enemy';
  fromPortId: string;
  toPortId: string;
  x: number;
  y: number;
  supplyCargo: number;
}

export interface MapCircleZone {
  id: string;
  name: string;
  x: number;
  y: number;
  radius: number;
}

export interface CampaignEventLog {
  id: number;
  day: number;
  timeText: string;
  text: string;
  tone: 'info' | 'warn' | 'battle' | 'victory';
}

export interface PendingEncounter {
  playerFleetId: string;
  enemyFleetId: string;
  forced: boolean;
  nearShoals: boolean;
  nearIsland: boolean;
}

export interface CampaignState {
  version: number;
  scenarioId: string;
  scenarioName: string;
  admiralId: AdmiralId;
  difficulty: Difficulty;
  seaState: SeaStateId;
  sinkFlagshipCountsAsWin: boolean;
  autoSave: boolean;
  /** Total elapsed game minutes since Day 1 06:00 */
  gameMinutes: number;
  timeScale: 0 | 1 | 2 | 4;
  windDirDeg: number;
  windSpeedKnots: number;
  currentDirDeg: number;
  currentSpeedKnots: number;
  ships: Record<string, CampaignShip>;
  fleets: CampaignFleet[];
  ports: CampaignPort[];
  merchants: MerchantConvoy[];
  merchantSpawnTimerMinutes: number;
  islands: MapCircleZone[];
  shoals: MapCircleZone[];
  selectedFleetId: string | null;
  pendingEncounter: PendingEncounter | null;
  outcome: 'ongoing' | 'victory' | 'defeat';
  stats: {
    battlesFought: number;
    shipsCaptured: number;
    shipsSunkEnemy: number;
    shipsLostPlayer: number;
    merchantsIntercepted: number;
  };
  events: CampaignEventLog[];
  nextEventId: number;
}

/**
 * Chapter 7 — Decoupled Interface between Strategic Layer and 3D Tactical Layer
 */
export interface BattleShipSnapshot {
  id: string;
  name: string;
  shipClass: ShipClassId;
  hullHp: number;
  maxHullHp: number;
  sailHp: number;
  maxSailHp: number;
  crew: number;
  maxCrew: number;
  isFlagship: boolean;
}

export interface BattleContext {
  version: number;
  battleId: string;
  playerFleetId: string;
  enemyFleetId: string;
  playerFleetName: string;
  enemyFleetName: string;
  playerShips: BattleShipSnapshot[];
  enemyShips: BattleShipSnapshot[];
  windDirDeg: number;
  windSpeedKnots: number;
  currentDirDeg: number;
  currentSpeedKnots: number;
  seaState: SeaStateId;
  terrain: {
    nearShoals: boolean;
    nearIsland: boolean;
  };
  difficulty: Difficulty;
  admiralId: AdmiralId;
  retreatAllowed: boolean;
}

export interface BattleShipOutcome {
  id: string;
  team: 'player' | 'enemy';
  hullHp: number;
  sailHp: number;
  crew: number;
  status: 'alive' | 'sunk' | 'captured';
}

export interface BattleResult {
  version: number;
  battleId: string;
  playerFleetId: string;
  enemyFleetId: string;
  outcome: 'player_win' | 'enemy_win' | 'retreat' | 'draw';
  shipResults: BattleShipOutcome[];
  capturedShipIds: string[];
  playerFlagshipLost: boolean;
  enemyFlagshipLost: boolean;
}
