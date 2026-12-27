import { Difficulty, SEA_STATE_PRESETS, SHIP_CLASS_SPECS, SeaStateId, ShipClassId } from '../game/types';
import { ADMIRAL_PROFILES, AdmiralId } from './admirals';
import { BUILTIN_SCENARIOS, CampaignScenario } from './scenarios';
import {
  BattleContext,
  BattleResult,
  CAMPAIGN_CONFIG,
  CampaignFleet,
  CampaignPort,
  CampaignShip,
  CampaignState,
  HydroQueryResult,
} from './types';

export function formatCampaignClock(gameMinutes: number): { day: number; timeText: string } {
  const total = Math.floor(gameMinutes);
  const day = Math.floor(total / 1440) + 1;
  const minsOfDay = total % 1440;
  const hh = String(Math.floor(minsOfDay / 60)).padStart(2, '0');
  const mm = String(minsOfDay % 60).padStart(2, '0');
  return { day, timeText: `${hh}:${mm}` };
}

/**
 * Ray-casting point-in-polygon check for realistic v1.2 coastlines
 */
export function pointInPolygon(x: number, y: number, pts: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0];
    const yi = pts[i][1];
    const xj = pts[j][0];
    const yj = pts[j][1];
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-6) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Chapter 21.3.1 — Unified Hydrography Query
 */
export function queryHydro(state: CampaignState, x: number, y: number): HydroQueryResult {
  // Ports sit on coastlines so check port basin first!
  for (const p of state.ports) {
    if (Math.hypot(x - p.x, y - p.y) <= 26) {
      return { waterType: 'port', depthM: 12, label: p.name };
    }
  }
  for (const poly of state.landPolygons) {
    if (pointInPolygon(x, y, poly.points)) {
      return { waterType: 'land', depthM: 0, label: poly.name };
    }
  }
  for (const isl of state.islands) {
    if (Math.hypot(x - isl.x, y - isl.y) < isl.radius) {
      return { waterType: 'land', depthM: 0, label: isl.name };
    }
  }
  for (const rf of state.reefs) {
    if (Math.hypot(x - rf.x, y - rf.y) < rf.radius) {
      return { waterType: 'reef', depthM: 2.8, label: rf.name };
    }
  }
  for (const sh of state.shoals) {
    if (Math.hypot(x - sh.x, y - sh.y) < sh.radius) {
      return { waterType: 'shoal', depthM: 5.2, label: sh.name };
    }
  }
  return { waterType: 'deep', depthM: 22, label: '深水海域' };
}

function makeShip(
  id: string,
  name: string,
  shipClass: ShipClassId,
  fleetId: string,
  isFlagship = false
): CampaignShip {
  const sp = SHIP_CLASS_SPECS[shipClass];
  return {
    id,
    name,
    shipClass,
    hullHp: sp.maxHullHp,
    maxHullHp: sp.maxHullHp,
    sailHp: sp.maxSailHp,
    maxSailHp: sp.maxSailHp,
    crew: sp.maxCrew,
    maxCrew: sp.maxCrew,
    isFlagship,
    fleetId,
  };
}

function addEvent(
  state: CampaignState,
  text: string,
  tone: 'info' | 'warn' | 'battle' | 'victory'
) {
  const clk = formatCampaignClock(state.gameMinutes);
  state.events.unshift({
    id: state.nextEventId++,
    day: clk.day,
    timeText: clk.timeText,
    text,
    tone,
  });
  if (state.events.length > 28) state.events.pop();
}

export function createInitialCampaign(
  difficulty: Difficulty = 'veteran',
  seaState?: SeaStateId,
  sinkFlagshipCountsAsWin = true,
  scenario: CampaignScenario = BUILTIN_SCENARIOS[0],
  admiralId?: AdmiralId
): CampaignState {
  const chosenSea = seaState ?? scenario.defaultSeaState;
  const chosenAdmiral = admiralId ?? scenario.defaultAdmiral;
  const preset = SEA_STATE_PRESETS[chosenSea];

  const ships: Record<string, CampaignShip> = {};
  const fleets: CampaignFleet[] = [];

  scenario.fleets.forEach((fDef) => {
    const shipIds: string[] = [];
    fDef.ships.forEach((sDef, sIdx) => {
      const sid = `${fDef.id}-s${sIdx}`;
      ships[sid] = makeShip(sid, sDef.name, sDef.shipClass, fDef.id, !!sDef.isFlagship);
      shipIds.push(sid);
    });
    fleets.push({
      id: fDef.id,
      name: fDef.name,
      team: fDef.team,
      x: fDef.x,
      y: fDef.y,
      headingDeg: fDef.team === 'player' ? 65 : 245,
      destX: null,
      destY: null,
      targetPortId: null,
      dockedPortId: null,
      status: 'idle',
      shipIds,
      cooldownMinutes: 0,
      forcedEngageMinutes: 0,
      inShoals: false,
      inReef: false,
      siegePortId: null,
    });
  });

  const firstPlayerFleet = fleets.find((f) => f.team === 'player')?.id ?? null;

  const state: CampaignState = {
    version: CAMPAIGN_CONFIG.stateVersion,
    scenarioId: scenario.id,
    scenarioName: scenario.name,
    mapImage: scenario.mapImage,
    admiralId: chosenAdmiral,
    difficulty,
    seaState: chosenSea,
    sinkFlagshipCountsAsWin,
    autoSave: CAMPAIGN_CONFIG.autoSaveDefault,
    gameMinutes: 360, // Day 1, 06:00
    timeScale: 1,
    windDirDeg: scenario.defaultWindDirDeg ?? 68,
    windSpeedKnots: preset.windSpeedKnots,
    currentDirDeg: ((scenario.defaultWindDirDeg ?? 68) + 45) % 360,
    currentSpeedKnots: preset.currentSpeedKnots,
    ships,
    fleets,
    ports: scenario.ports.map((p) => ({
      ...p,
      supply: p.supply ?? 75,
      garrison: p.garrison ?? (p.isFort ? 95 : 55),
      fortFirepower: p.fortFirepower ?? (p.isFort ? 18 : 8),
      captureProgress: p.captureProgress ?? 0,
      berthCapacity: p.berthCapacity ?? (p.isFort ? 4 : 2),
      stabilizeUntilMinutes: p.stabilizeUntilMinutes ?? 0,
    })),
    merchants: [],
    merchantSpawnTimerMinutes: 240,
    landPolygons: (scenario.landPolygons ?? []).map((lp) => ({
      ...lp,
      points: lp.points.map((pt) => [pt[0], pt[1]] as [number, number]),
    })),
    channels: (scenario.channels ?? []).map((ch) => ({
      ...ch,
      points: ch.points.map((pt) => [pt[0], pt[1]] as [number, number]),
    })),
    mapLabels: (scenario.mapLabels ?? []).map((lb) => ({ ...lb })),
    islands: scenario.islands.map((i) => ({ ...i })),
    shoals: scenario.shoals.map((s) => ({ ...s })),
    reefs: (scenario.reefs ?? []).map((r) => ({ ...r })),
    selectedFleetId: firstPlayerFleet,
    pendingEncounter: null,
    outcome: 'ongoing',
    stats: {
      battlesFought: 0,
      shipsCaptured: 0,
      shipsSunkEnemy: 0,
      shipsLostPlayer: 0,
      merchantsIntercepted: 0,
      portsCaptured: 0,
    },
    events: [],
    nextEventId: 1,
  };

  const adm = ADMIRAL_PROFILES[chosenAdmiral];
  addEvent(
    state,
    `「${scenario.name}」展開！敵帥 ${adm.name}（${adm.styleTag}）。大型艦吃水 7m 須走深水航道，點選敵港可發動攻港佔領！`,
    'info'
  );
  return state;
}

export function getFleetShips(state: CampaignState, fleet: CampaignFleet): CampaignShip[] {
  return fleet.shipIds.map((id) => state.ships[id]).filter(Boolean);
}

export function getFleetHpRatio(state: CampaignState, fleet: CampaignFleet): number {
  const list = getFleetShips(state, fleet);
  if (list.length === 0) return 0;
  let hp = 0;
  let max = 0;
  for (const s of list) {
    hp += s.hullHp;
    max += s.maxHullHp;
  }
  return max > 0 ? hp / max : 0;
}

export function getFleetTotalCrew(state: CampaignState, fleet: CampaignFleet): number {
  return getFleetShips(state, fleet).reduce((acc, s) => acc + Math.round(s.crew), 0);
}

export function fleetHasFlagship(state: CampaignState, fleet: CampaignFleet): boolean {
  return getFleetShips(state, fleet).some((s) => s.isFlagship);
}

/**
 * Chapter 21.3.2: Speed governed by slowest ship, sail health, wind alignment, AND water depth vs draft!
 */
function getFleetSpeedPerHour(
  state: CampaignState,
  fleet: CampaignFleet,
  headingRad: number,
  hydro: HydroQueryResult
): number {
  const list = getFleetShips(state, fleet);
  if (list.length === 0) return 0;

  let slowest = 999;
  for (const s of list) {
    const sp = SHIP_CLASS_SPECS[s.shipClass];
    const sailFactor = 0.45 + 0.55 * (s.sailHp / s.maxSailHp);
    let hydroMult = 1.0;

    if (hydro.waterType === 'shoal') {
      hydroMult = s.shipClass === 'small' ? 0.9 : s.shipClass === 'medium' ? 0.6 : 0.3;
    } else if (hydro.waterType === 'reef') {
      // Medium & Large ships ground heavily on reefs (crawling at 14% to extricate!)
      hydroMult = s.shipClass === 'small' ? 0.6 : 0.14;
    }

    const spd = sp.speedMult * sailFactor * hydroMult;
    if (spd < slowest) slowest = spd;
  }

  const windRad = (state.windDirDeg * Math.PI) / 180;
  const cosDiff = Math.cos(headingRad - windRad);
  const windFactor = 0.72 + 0.38 * ((cosDiff + 1) * 0.5);

  const retreatMult = fleet.status === 'retreating' ? CAMPAIGN_CONFIG.retreatSpeedBonus : 1.0;
  return CAMPAIGN_CONFIG.baseMapSpeedPerHour * slowest * windFactor * retreatMult;
}

export function orderFleetMove(
  state: CampaignState,
  fleetId: string,
  destX: number,
  destY: number
): CampaignState {
  const next = structuredClone(state);
  const fleet = next.fleets.find((f) => f.id === fleetId && f.team === 'player');
  if (!fleet || fleet.shipIds.length === 0) return state;

  fleet.destX = Math.max(20, Math.min(CAMPAIGN_CONFIG.mapWidth - 20, destX));
  fleet.destY = Math.max(20, Math.min(CAMPAIGN_CONFIG.mapHeight - 20, destY));
  fleet.targetPortId = null;
  fleet.dockedPortId = null;
  fleet.siegePortId = null;
  fleet.status = 'sailing';
  return next;
}

export function orderFleetReturnToPort(
  state: CampaignState,
  fleetId: string,
  explicitPortId?: string
): CampaignState {
  const next = structuredClone(state);
  const fleet = next.fleets.find((f) => f.id === fleetId && f.team === 'player');
  if (!fleet || fleet.shipIds.length === 0) return state;

  const validPorts = next.ports.filter((p) => p.team === 'player' || p.team === 'neutral');
  let target = explicitPortId ? validPorts.find((p) => p.id === explicitPortId) : undefined;
  if (!target && validPorts.length > 0) {
    target = validPorts.reduce((best, cur) =>
      Math.hypot(cur.x - fleet.x, cur.y - fleet.y) < Math.hypot(best.x - fleet.x, best.y - fleet.y)
        ? cur
        : best
    );
  }
  if (!target) return state;

  fleet.destX = target.x;
  fleet.destY = target.y;
  fleet.targetPortId = target.id;
  fleet.dockedPortId = null;
  fleet.siegePortId = null;
  fleet.status = 'returning';
  addEvent(next, `${fleet.name} 奉命駛往 ${target.name} 維修補員。`, 'info');
  return next;
}

/**
 * Chapter 21.4.2 (P1-7): Order player fleet to sail to & besiege an enemy port!
 */
export function orderFleetSiegePort(
  state: CampaignState,
  fleetId: string,
  portId: string
): CampaignState {
  const next = structuredClone(state);
  const fleet = next.fleets.find((f) => f.id === fleetId && f.team === 'player');
  const port = next.ports.find((p) => p.id === portId && p.team !== 'player');
  if (!fleet || !port || fleet.shipIds.length === 0) return state;

  fleet.destX = port.x;
  fleet.destY = port.y;
  fleet.targetPortId = port.id;
  fleet.dockedPortId = null;
  fleet.siegePortId = port.id;
  fleet.status = 'sailing';
  addEvent(
    next,
    `⚔️ ${fleet.name} 奉命進攻 ${port.name}（守軍 ${Math.round(port.garrison ?? 60)}，${port.isFort ? '要塞砲台強' : '一般港口'}）！`,
    'battle'
  );
  return next;
}

export function splitFleet(state: CampaignState, fleetId: string): CampaignState {
  const next = structuredClone(state);
  const fleet = next.fleets.find((f) => f.id === fleetId && f.team === 'player');
  if (!fleet || fleet.shipIds.length < 2) return state;

  const shipIdToSplit =
    fleet.shipIds.find((id) => !next.ships[id]?.isFlagship) ?? fleet.shipIds[fleet.shipIds.length - 1];
  fleet.shipIds = fleet.shipIds.filter((id) => id !== shipIdToSplit);

  const newId = `pf-split-${Date.now().toString(36).slice(-4)}`;
  const splitShip = next.ships[shipIdToSplit];
  if (splitShip) splitShip.fleetId = newId;

  const newFleet: CampaignFleet = {
    id: newId,
    name: `${splitShip?.name ?? '分遣艦'} 分遣隊`,
    team: 'player',
    x: Math.min(CAMPAIGN_CONFIG.mapWidth - 30, fleet.x + 24),
    y: Math.min(CAMPAIGN_CONFIG.mapHeight - 30, fleet.y + 18),
    headingDeg: fleet.headingDeg,
    destX: null,
    destY: null,
    targetPortId: null,
    dockedPortId: null,
    status: 'idle',
    shipIds: [shipIdToSplit],
    cooldownMinutes: 0,
    forcedEngageMinutes: 0,
    inShoals: false,
    inReef: false,
    siegePortId: null,
  };
  next.fleets.push(newFleet);
  next.selectedFleetId = newId;
  addEvent(next, `分艦完成！${splitShip?.name} 已獨立編為「${newFleet.name}」。`, 'info');
  return next;
}

export function findMergeableFleet(state: CampaignState, fleetId: string): CampaignFleet | null {
  const fleet = state.fleets.find((f) => f.id === fleetId && f.team === 'player');
  if (!fleet || fleet.shipIds.length === 0) return null;
  for (const other of state.fleets) {
    if (other.id === fleet.id || other.team !== 'player' || other.shipIds.length === 0) continue;
    if (fleet.shipIds.length + other.shipIds.length > CAMPAIGN_CONFIG.maxShipsPerFleet) continue;
    if (Math.hypot(other.x - fleet.x, other.y - fleet.y) <= 85) {
      return other;
    }
  }
  return null;
}

export function mergeFleets(
  state: CampaignState,
  primaryFleetId: string,
  secondaryFleetId: string
): CampaignState {
  const next = structuredClone(state);
  const a = next.fleets.find((f) => f.id === primaryFleetId && f.team === 'player');
  const b = next.fleets.find((f) => f.id === secondaryFleetId && f.team === 'player');
  if (!a || !b || a.shipIds.length + b.shipIds.length > CAMPAIGN_CONFIG.maxShipsPerFleet) {
    return state;
  }

  for (const sid of b.shipIds) {
    a.shipIds.push(sid);
    if (next.ships[sid]) next.ships[sid].fleetId = a.id;
  }
  b.shipIds = [];
  next.fleets = next.fleets.filter((f) => f.id !== b.id);
  next.selectedFleetId = a.id;
  addEvent(next, `艦隊合併完成！${b.name} 已併入 ${a.name}（現有 ${a.shipIds.length} 艘）。`, 'info');
  return next;
}

function findNearestFriendlyPort(state: CampaignState, fleet: CampaignFleet): CampaignPort | null {
  const valid = state.ports.filter((p) => p.team === fleet.team || p.team === 'neutral');
  if (valid.length === 0) return null;
  return valid.reduce((best, cur) =>
    Math.hypot(cur.x - fleet.x, cur.y - fleet.y) < Math.hypot(best.x - fleet.x, best.y - fleet.y)
      ? cur
      : best
  );
}

function updateMerchantConvoys(state: CampaignState, deltaGameMinutes: number, deltaGameHours: number) {
  state.merchantSpawnTimerMinutes -= deltaGameMinutes;
  if (state.merchantSpawnTimerMinutes <= 0 && state.merchants.length < 4) {
    state.merchantSpawnTimerMinutes = 420;
    const pPorts = state.ports.filter((p) => p.team === 'player');
    const ePorts = state.ports.filter((p) => p.team === 'enemy');
    const nPorts = state.ports.filter((p) => p.team === 'neutral');

    if (pPorts.length >= 2 && !state.merchants.some((m) => m.team === 'player')) {
      state.merchants.push({
        id: `mc-p-${Date.now().toString(36).slice(-4)}`,
        team: 'player',
        fromPortId: pPorts[0].id,
        toPortId: pPorts[1].id,
        x: pPorts[0].x,
        y: pPorts[0].y,
        supplyCargo: 32,
      });
    }
    if (ePorts.length >= 1 && nPorts.length >= 1 && !state.merchants.some((m) => m.team === 'enemy')) {
      state.merchants.push({
        id: `mc-e-${Date.now().toString(36).slice(-4)}`,
        team: 'enemy',
        fromPortId: nPorts[0].id,
        toPortId: ePorts[0].id,
        x: nPorts[0].x,
        y: nPorts[0].y,
        supplyCargo: 32,
      });
    }
  }

  for (let i = state.merchants.length - 1; i >= 0; i--) {
    const m = state.merchants[i];
    const dest = state.ports.find((p) => p.id === m.toPortId);
    if (!dest) {
      state.merchants.splice(i, 1);
      continue;
    }

    const dx = dest.x - m.x;
    const dy = dest.y - m.y;
    const dist = Math.hypot(dx, dy);
    const speed = CAMPAIGN_CONFIG.baseMapSpeedPerHour * 0.68;

    if (dist <= 10) {
      dest.supply = Math.min(100, dest.supply + m.supplyCargo);
      if (m.team === 'player') {
        addEvent(state, `📦 我方商船抵達 ${dest.name}，補給提升至 ${Math.round(dest.supply)}%！`, 'info');
      }
      state.merchants.splice(i, 1);
      continue;
    }

    m.x += (dx / dist) * Math.min(dist, speed * deltaGameHours);
    m.y += (dy / dist) * Math.min(dist, speed * deltaGameHours);

    const opposingFleets = state.fleets.filter(
      (f) => f.team !== m.team && f.shipIds.length > 0 && f.status !== 'repairing'
    );
    let intercepted = false;
    for (const f of opposingFleets) {
      if (Math.hypot(f.x - m.x, f.y - m.y) <= 34) {
        intercepted = true;
        const nearestPort = findNearestFriendlyPort(state, f);
        if (nearestPort) {
          nearestPort.supply = Math.min(100, nearestPort.supply + m.supplyCargo);
        }
        if (f.team === 'player') {
          state.stats.merchantsIntercepted += 1;
          addEvent(
            state,
            `💰 ${f.name} 成功攔截敵方商船！奪取 +${m.supplyCargo} 補給送往 ${nearestPort?.name ?? '友港'}！`,
            'victory'
          );
        } else {
          addEvent(state, `⚠️ 我方商船遭到 ${f.name} 攔截掠奪！`, 'warn');
        }
        break;
      }
    }
    if (intercepted) state.merchants.splice(i, 1);
  }
}

function updateEnemyStrategicAI(state: CampaignState) {
  const admiral = ADMIRAL_PROFILES[state.admiralId] ?? ADMIRAL_PROFILES.blackbeard;
  const diffMult = state.difficulty === 'admiral' ? 1.2 : state.difficulty === 'novice' ? 0.8 : 1.0;
  const detectRadius =
    CAMPAIGN_CONFIG.mapWidth * CAMPAIGN_CONFIG.aiDetectRadiusRatio * admiral.detectMult * diffMult;
  const repairThreshold = CAMPAIGN_CONFIG.aiRepairThreshold + (admiral.caution - 0.35) * 0.35;

  const playerFleets = state.fleets.filter(
    (f) => f.team === 'player' && f.shipIds.length > 0 && f.status !== 'repairing'
  );

  for (const ef of state.fleets) {
    if (ef.team !== 'enemy' || ef.shipIds.length === 0) continue;

    const hpRatio = getFleetHpRatio(state, ef);

    if (ef.status === 'repairing') {
      if (hpRatio >= CAMPAIGN_CONFIG.aiResumeThreshold) {
        ef.status = 'idle';
        ef.dockedPortId = null;
        ef.targetPortId = null;
        addEvent(state, `${ef.name} 維修完畢，再度出港巡弋！`, 'warn');
      }
      continue;
    }

    if (hpRatio < repairThreshold && ef.status !== 'returning') {
      const port = findNearestFriendlyPort(state, ef);
      if (port) {
        ef.status = 'returning';
        ef.targetPortId = port.id;
        ef.destX = port.x;
        ef.destY = port.y;
      }
      continue;
    }

    if (ef.status === 'returning' || ef.status === 'retreating') continue;

    let bestTarget: CampaignFleet | null = null;
    let bestScore = -1;
    for (const pf of playerFleets) {
      const d = Math.hypot(pf.x - ef.x, pf.y - ef.y);
      if (d > detectRadius) continue;
      const flagBonus = fleetHasFlagship(state, pf) ? 1 + admiral.flagshipFocus * 0.9 : 1;
      const score = ((detectRadius - d) / detectRadius) * flagBonus;
      if (score > bestScore) {
        bestScore = score;
        bestTarget = pf;
      }
    }

    if (bestTarget) {
      const myStrength = getFleetHpRatio(state, ef) * ef.shipIds.length;
      const theirStrength = getFleetHpRatio(state, bestTarget) * bestTarget.shipIds.length;
      const engageRatio = 1.05 - admiral.aggression * 0.45;
      if (myStrength >= theirStrength * engageRatio) {
        ef.destX = bestTarget.x;
        ef.destY = bestTarget.y;
        ef.status = 'sailing';
        continue;
      }
    }

    // Patrol along deep-water waypoints (avoiding land, shoals & reefs!)
    if (ef.status === 'idle' || ef.destX === null || ef.destY === null) {
      for (let attempt = 0; attempt < 12; attempt++) {
        const wx = 120 + Math.random() * 760;
        const wy = 90 + Math.random() * 460;
        const h = queryHydro(state, wx, wy);
        if (h.waterType === 'deep') {
          ef.destX = wx;
          ef.destY = wy;
          ef.status = 'sailing';
          break;
        }
      }
    }
  }
}

export function stepCampaign(state: CampaignState, realDt: number): CampaignState {
  if (state.outcome !== 'ongoing' || state.timeScale === 0 || state.pendingEncounter) {
    return state;
  }

  const next = structuredClone(state);
  const deltaGameMinutes = realDt * CAMPAIGN_CONFIG.gameMinutesPerRealSecond * next.timeScale;
  const deltaGameHours = deltaGameMinutes / 60;
  const deltaGameDays = deltaGameHours / 24;

  next.gameMinutes += deltaGameMinutes;
  next.windDirDeg = (next.windDirDeg + deltaGameHours * 2.2 + 360) % 360;

  updateMerchantConvoys(next, deltaGameMinutes, deltaGameHours);
  updateEnemyStrategicAI(next);

  // Track which ports are actively besieged this tick
  const besiegedPortIds = new Set<string>();
  const siegeRadius = CAMPAIGN_CONFIG.mapWidth * CAMPAIGN_CONFIG.portSiegeRadiusRatio;

  for (const fleet of next.fleets) {
    if (fleet.shipIds.length === 0) continue;

    if (fleet.cooldownMinutes > 0) {
      fleet.cooldownMinutes = Math.max(0, fleet.cooldownMinutes - deltaGameMinutes);
    }
    if (fleet.forcedEngageMinutes > 0) {
      fleet.forcedEngageMinutes = Math.max(0, fleet.forcedEngageMinutes - deltaGameMinutes);
    }

    // Chapter 21.4.2: Port Siege & Capture Progression
    if (fleet.status === 'sieging' && fleet.siegePortId) {
      const port = next.ports.find((p) => p.id === fleet.siegePortId);
      if (!port || port.team === fleet.team) {
        fleet.status = 'idle';
        fleet.siegePortId = null;
        continue;
      }
      besiegedPortIds.add(port.id);

      const fleetCrew = getFleetTotalCrew(next, fleet);
      const firePower = fleet.shipIds.length * 14 + fleetCrew * 0.14;
      const fortPower = port.fortFirepower ?? (port.isFort ? 18 : 8);

      // Fort batteries damage attacking ships
      for (const sid of fleet.shipIds) {
        const s = next.ships[sid];
        if (!s) continue;
        s.hullHp = Math.max(8, s.hullHp - (fortPower / Math.max(1, fleet.shipIds.length)) * deltaGameHours * 0.55);
      }

      // Fleet suppresses garrison & builds capture progress
      port.garrison = Math.max(0, (port.garrison ?? 60) - firePower * deltaGameHours * 0.55);
      const capRate = port.garrison <= 25 ? 28 : 11;
      port.captureProgress = Math.min(100, (port.captureProgress ?? 0) + capRate * deltaGameHours);

      if (port.captureProgress >= 100 && port.garrison <= 15) {
        port.team = fleet.team;
        port.captureProgress = 0;
        port.garrison = 45;
        port.stabilizeUntilMinutes = next.gameMinutes + CAMPAIGN_CONFIG.portStabilizeMinutes;
        fleet.status = 'repairing';
        fleet.dockedPortId = port.id;
        fleet.siegePortId = null;
        if (fleet.team === 'player') {
          next.stats.portsCaptured += 1;
          addEvent(
            next,
            `🚩 攻港成功！${fleet.name} 佔領了 ${port.name}！現已轉為我方修船補員據點（整備期 1 日）！`,
            'victory'
          );
        } else {
          addEvent(next, `⚠️ ${port.name} 遭到敵軍攻陷！`, 'warn');
        }
      }
      continue;
    }

    // Chapter 21.4.1: Port Repairing (berthCapacity + supply + stabilization period)
    if (fleet.status === 'repairing' && fleet.dockedPortId) {
      const port = next.ports.find((p) => p.id === fleet.dockedPortId);
      const isOwnPort = port?.team === fleet.team;
      const hasSupply = !port || port.supply > 5;
      const supplyFactor = hasSupply ? 1.0 : 0.25;
      const stabilizeFactor =
        port && (port.stabilizeUntilMinutes ?? 0) > next.gameMinutes ? 0.5 : 1.0;
      const berthLimit = port?.berthCapacity ?? 2;

      const hullRate =
        (isOwnPort
          ? CAMPAIGN_CONFIG.portRepairRatePlayer
          : CAMPAIGN_CONFIG.portRepairRateNeutral) *
        supplyFactor *
        stabilizeFactor;
      const crewRate =
        (isOwnPort
          ? CAMPAIGN_CONFIG.crewRecoverRatePlayer
          : CAMPAIGN_CONFIG.crewRecoverRateNeutral) *
        supplyFactor *
        stabilizeFactor;

      let allFull = true;
      let anyRepaired = false;
      let repairingCount = 0;
      for (const sid of fleet.shipIds) {
        const s = next.ships[sid];
        if (!s) continue;
        const needsWork =
          s.hullHp < s.maxHullHp - 0.5 ||
          s.crew < s.maxCrew - 0.5 ||
          s.sailHp < s.maxSailHp - 0.5;
        if (!needsWork) continue;
        allFull = false;
        if (repairingCount >= berthLimit) continue; // Queued waiting for berth!
        repairingCount++;
        s.hullHp = Math.min(s.maxHullHp, s.hullHp + s.maxHullHp * hullRate * deltaGameDays);
        s.sailHp = Math.min(
          s.maxSailHp,
          s.sailHp + s.maxSailHp * hullRate * CAMPAIGN_CONFIG.portSailRepairMultiplier * deltaGameDays
        );
        s.crew = Math.min(s.maxCrew, s.crew + s.maxCrew * crewRate * deltaGameDays);
        anyRepaired = true;
      }
      if (anyRepaired && port && port.supply > 0) {
        port.supply = Math.max(0, port.supply - 14 * deltaGameDays);
      }
      if (allFull && fleet.team === 'player') {
        addEvent(next, `${fleet.name} 在 ${port?.name ?? '港口'} 維修補員完畢，已恢復滿編！`, 'info');
        fleet.status = 'idle';
      }
      continue;
    }

    // Sailing / Returning / Retreating movement
    if (
      (fleet.status === 'sailing' ||
        fleet.status === 'returning' ||
        fleet.status === 'retreating') &&
      fleet.destX !== null &&
      fleet.destY !== null
    ) {
      const dx = fleet.destX - fleet.x;
      const dy = fleet.destY - fleet.y;
      const dist = Math.hypot(dx, dy);

      // Check if arriving at siege target port
      if (fleet.siegePortId && dist <= siegeRadius * 0.72) {
        fleet.status = 'sieging';
        fleet.destX = null;
        fleet.destY = null;
        continue;
      }

      if (dist <= 8) {
        fleet.x = fleet.destX;
        fleet.y = fleet.destY;
        fleet.destX = null;
        fleet.destY = null;

        if (fleet.status === 'returning' && fleet.targetPortId) {
          fleet.status = 'repairing';
          fleet.dockedPortId = fleet.targetPortId;
          if (fleet.team === 'player') {
            const p = next.ports.find((pt) => pt.id === fleet.targetPortId);
            const lowWarn = p && p.supply <= 10 ? '（⚠️ 補給偏低，維修速率受限）' : '';
            addEvent(next, `${fleet.name} 進入 ${p?.name ?? '港口'} 開始修船與補充船員${lowWarn}。`, 'info');
          }
        } else {
          fleet.status = 'idle';
        }
      } else {
        const curHydro = queryHydro(next, fleet.x, fleet.y);
        const headingRad = Math.atan2(dx, -dy);
        fleet.headingDeg = Math.round(((headingRad * 180) / Math.PI + 360) % 360);
        const speed = getFleetSpeedPerHour(next, fleet, headingRad, curHydro);
        const stepDist = Math.min(dist, speed * deltaGameHours);
        const candX = Math.max(16, Math.min(CAMPAIGN_CONFIG.mapWidth - 16, fleet.x + (dx / dist) * stepDist));
        const candY = Math.max(16, Math.min(CAMPAIGN_CONFIG.mapHeight - 16, fleet.y + (dy / dist) * stepDist));

        // Coastline polygon & island collision check (never sail through land!)
        const nextHydro = queryHydro(next, candX, candY);
        if (nextHydro.waterType !== 'land') {
          fleet.x = candX;
          fleet.y = candY;
        } else {
          // Try sliding along X or Y tangent to skirt the coastline smoothly
          if (queryHydro(next, candX, fleet.y).waterType !== 'land') {
            fleet.x = candX;
          } else if (queryHydro(next, fleet.x, candY).waterType !== 'land') {
            fleet.y = candY;
          } else {
            // Blocked directly by coastline
            fleet.destX = null;
            fleet.destY = null;
            fleet.status = 'idle';
          }
        }
      }
    }

    // Chapter 21.3.2: Hydrography hazard check (Shoals & Reefs)
    const h = queryHydro(next, fleet.x, fleet.y);
    const nowInShoals = h.waterType === 'shoal';
    const nowInReef = h.waterType === 'reef';

    if (nowInReef && !fleet.inReef && fleet.team === 'player') {
      addEvent(
        next,
        `🚨 暗礁擱淺警報：${fleet.name} 闖入「${h.label}」（水深 <4m），中大型艦擱淺重創！請立刻下令駛向深水航道！`,
        'warn'
      );
    } else if (nowInShoals && !fleet.inShoals && fleet.team === 'player') {
      addEvent(
        next,
        `⚠️ 淺灘警報：${fleet.name} 進入「${h.label}」（水深 4–7m），大型艦（吃水 7m）減速並持續扣損！`,
        'warn'
      );
    }
    fleet.inShoals = nowInShoals;
    fleet.inReef = nowInReef;

    if (nowInShoals || nowInReef) {
      const mult = nowInReef ? CAMPAIGN_CONFIG.reefDamageMultiplier : 1.0;
      for (const sid of fleet.shipIds) {
        const s = next.ships[sid];
        if (!s) continue;
        const rate = CAMPAIGN_CONFIG.shoalDamagePerHour[s.shipClass] * mult;
        s.hullHp = Math.max(10, s.hullHp - s.maxHullHp * rate * deltaGameHours);
      }
    }
  }

  // Decay capture progress slowly on un-besieged ports
  for (const port of next.ports) {
    if (!besiegedPortIds.has(port.id) && (port.captureProgress ?? 0) > 0) {
      port.captureProgress = Math.max(0, (port.captureProgress ?? 0) - 12 * deltaGameDays);
    }
  }

  // Encounter detection
  const encounterRadius = CAMPAIGN_CONFIG.mapWidth * CAMPAIGN_CONFIG.encounterRadiusRatio;
  const pFleets = next.fleets.filter((f) => f.team === 'player' && f.shipIds.length > 0);
  const eFleets = next.fleets.filter((f) => f.team === 'enemy' && f.shipIds.length > 0);

  outer: for (const pf of pFleets) {
    if (pf.status === 'repairing' || pf.cooldownMinutes > 0) continue;
    for (const ef of eFleets) {
      if (ef.status === 'repairing' || ef.cooldownMinutes > 0) continue;
      const dist = Math.hypot(pf.x - ef.x, pf.y - ef.y);
      if (dist <= encounterRadius) {
        const midX = (pf.x + ef.x) * 0.5;
        const midY = (pf.y + ef.y) * 0.5;
        const nearShoals =
          next.shoals.some((s) => Math.hypot(midX - s.x, midY - s.y) < s.radius + 45) ||
          next.reefs.some((r) => Math.hypot(midX - r.x, midY - r.y) < r.radius + 45);
        const nearIsland = next.islands.some((i) => Math.hypot(midX - i.x, midY - i.y) < i.radius + 55);
        next.timeScale = 0;
        next.pendingEncounter = {
          playerFleetId: pf.id,
          enemyFleetId: ef.id,
          forced: pf.forcedEngageMinutes > 0,
          nearShoals,
          nearIsland,
        };
        addEvent(next, `⚔️ 相遇！${pf.name} 與 ${ef.name} 在海域正面遭遇！`, 'battle');
        break outer;
      }
    }
  }

  return next;
}

export function retreatFromEncounter(state: CampaignState): CampaignState {
  const enc = state.pendingEncounter;
  if (!enc || enc.forced) return state;

  const next = structuredClone(state);
  const pf = next.fleets.find((f) => f.id === enc.playerFleetId);
  const ef = next.fleets.find((f) => f.id === enc.enemyFleetId);
  if (pf && ef) {
    let dx = pf.x - ef.x;
    let dy = pf.y - ef.y;
    const len = Math.hypot(dx, dy);
    if (len < 0.01) {
      dx = -1;
      dy = 0;
    } else {
      dx /= len;
      dy /= len;
    }
    const retreatDist = CAMPAIGN_CONFIG.mapWidth * CAMPAIGN_CONFIG.retreatDistanceRatio;
    pf.destX = Math.max(24, Math.min(CAMPAIGN_CONFIG.mapWidth - 24, pf.x + dx * retreatDist));
    pf.destY = Math.max(24, Math.min(CAMPAIGN_CONFIG.mapHeight - 24, pf.y + dy * retreatDist));
    pf.status = 'retreating';
    pf.cooldownMinutes = CAMPAIGN_CONFIG.encounterCooldownMinutes;
    pf.forcedEngageMinutes = CAMPAIGN_CONFIG.retreatForcedWindowMinutes;
    ef.cooldownMinutes = CAMPAIGN_CONFIG.encounterCooldownMinutes;
    addEvent(next, `${pf.name} 選擇戰略撤退，全速拉開距離！`, 'warn');
  }
  next.pendingEncounter = null;
  next.timeScale = 1;
  return next;
}

export function buildBattleContext(state: CampaignState): BattleContext | null {
  const enc = state.pendingEncounter;
  if (!enc) return null;
  const pf = state.fleets.find((f) => f.id === enc.playerFleetId);
  const ef = state.fleets.find((f) => f.id === enc.enemyFleetId);
  if (!pf || !ef) return null;

  return {
    version: CAMPAIGN_CONFIG.stateVersion,
    battleId: `battle-${Date.now()}`,
    playerFleetId: pf.id,
    enemyFleetId: ef.id,
    playerFleetName: pf.name,
    enemyFleetName: ef.name,
    playerShips: getFleetShips(state, pf).map((s) => ({
      id: s.id,
      name: s.name,
      shipClass: s.shipClass,
      hullHp: Math.round(s.hullHp),
      maxHullHp: s.maxHullHp,
      sailHp: Math.round(s.sailHp),
      maxSailHp: s.maxSailHp,
      crew: Math.round(s.crew),
      maxCrew: s.maxCrew,
      isFlagship: s.isFlagship,
    })),
    enemyShips: getFleetShips(state, ef).map((s) => ({
      id: s.id,
      name: s.name,
      shipClass: s.shipClass,
      hullHp: Math.round(s.hullHp),
      maxHullHp: s.maxHullHp,
      sailHp: Math.round(s.sailHp),
      maxSailHp: s.maxSailHp,
      crew: Math.round(s.crew),
      maxCrew: s.maxCrew,
      isFlagship: s.isFlagship,
    })),
    windDirDeg: state.windDirDeg,
    windSpeedKnots: state.windSpeedKnots,
    currentDirDeg: state.currentDirDeg,
    currentSpeedKnots: state.currentSpeedKnots,
    seaState: state.seaState,
    terrain: {
      nearShoals: enc.nearShoals,
      nearIsland: enc.nearIsland,
    },
    difficulty: state.difficulty,
    admiralId: state.admiralId,
    retreatAllowed: !enc.forced,
  };
}

export function applyBattleResult(state: CampaignState, result: BattleResult): CampaignState {
  const next = structuredClone(state);
  const pf = next.fleets.find((f) => f.id === result.playerFleetId);
  const ef = next.fleets.find((f) => f.id === result.enemyFleetId);

  next.pendingEncounter = null;
  next.stats.battlesFought += 1;

  for (const sr of result.shipResults) {
    const ship = next.ships[sr.id];
    if (!ship) continue;

    if (sr.status === 'sunk') {
      if (pf) pf.shipIds = pf.shipIds.filter((id) => id !== sr.id);
      if (ef) ef.shipIds = ef.shipIds.filter((id) => id !== sr.id);
      delete next.ships[sr.id];
      if (sr.team === 'enemy') next.stats.shipsSunkEnemy += 1;
      else next.stats.shipsLostPlayer += 1;
    } else if (sr.status === 'captured') {
      if (ef) ef.shipIds = ef.shipIds.filter((id) => id !== sr.id);
      if (pf && !pf.shipIds.includes(sr.id)) {
        pf.shipIds.push(sr.id);
      }
      ship.fleetId = pf?.id ?? ship.fleetId;
      ship.hullHp = Math.max(10, sr.hullHp);
      ship.sailHp = Math.max(10, sr.sailHp);
      ship.crew = Math.max(10, sr.crew);
      ship.isFlagship = false;
      if (!ship.name.startsWith('俘獲・')) ship.name = `俘獲・${ship.name}`;
      next.stats.shipsCaptured += 1;
    } else {
      ship.hullHp = Math.max(1, sr.hullHp);
      ship.sailHp = Math.max(10, sr.sailHp);
      ship.crew = Math.max(5, sr.crew);
    }
  }

  if (pf && ef) {
    let dx = pf.x - ef.x;
    let dy = pf.y - ef.y;
    const len = Math.hypot(dx, dy);
    if (len < 0.01) {
      dx = -1;
      dy = 0;
    } else {
      dx /= len;
      dy /= len;
    }
    const minSep = CAMPAIGN_CONFIG.mapWidth * CAMPAIGN_CONFIG.encounterRadiusRatio * 1.45;
    if (len < minSep) {
      const push = (minSep - len) * 0.55;
      pf.x = Math.max(24, Math.min(CAMPAIGN_CONFIG.mapWidth - 24, pf.x + dx * push));
      pf.y = Math.max(24, Math.min(CAMPAIGN_CONFIG.mapHeight - 24, pf.y + dy * push));
      ef.x = Math.max(24, Math.min(CAMPAIGN_CONFIG.mapWidth - 24, ef.x - dx * push));
      ef.y = Math.max(24, Math.min(CAMPAIGN_CONFIG.mapHeight - 24, ef.y - dy * push));
    }
    pf.cooldownMinutes = CAMPAIGN_CONFIG.encounterCooldownMinutes;
    ef.cooldownMinutes = CAMPAIGN_CONFIG.encounterCooldownMinutes;
    if (result.outcome === 'retreat') {
      pf.forcedEngageMinutes = CAMPAIGN_CONFIG.retreatForcedWindowMinutes;
    }
  }

  const playerFlagshipsRemaining = next.fleets
    .filter((f) => f.team === 'player')
    .some((f) => fleetHasFlagship(next, f));
  const enemyFlagshipsRemaining = next.fleets
    .filter((f) => f.team === 'enemy')
    .some((f) => fleetHasFlagship(next, f));
  const anyPlayerShips = next.fleets
    .filter((f) => f.team === 'player')
    .some((f) => f.shipIds.length > 0);
  const anyEnemyShips = next.fleets
    .filter((f) => f.team === 'enemy')
    .some((f) => f.shipIds.length > 0);

  if (!playerFlagshipsRemaining || !anyPlayerShips) {
    next.outcome = 'defeat';
    next.timeScale = 0;
    addEvent(next, '💀 我方旗艦已失守！戰役宣告敗北。', 'warn');
  } else if (!enemyFlagshipsRemaining || !anyEnemyShips) {
    next.outcome = 'victory';
    next.timeScale = 0;
    addEvent(next, '🏆 敵方旗艦已全數瓦解！我方贏得戰役大捷！', 'victory');
  } else {
    next.timeScale = 0;
    const summary =
      result.outcome === 'player_win'
        ? `戰術海戰勝利！俘獲 ${result.capturedShipIds.length} 艘敵艦，損傷已延續回戰略海圖。`
        : result.outcome === 'retreat'
          ? '我方自戰術海域撤退，損傷已記錄。'
          : '戰術海戰結束，損傷已延續回戰略海圖，建議重傷艦隊回港維修！';
    addEvent(next, summary, result.outcome === 'player_win' ? 'victory' : 'warn');
  }

  if (next.autoSave) {
    saveCampaignToStorage(next);
  }
  return next;
}

export function saveCampaignToStorage(state: CampaignState): boolean {
  try {
    localStorage.setItem(CAMPAIGN_CONFIG.storageKey, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function hasSavedCampaign(): boolean {
  try {
    return localStorage.getItem(CAMPAIGN_CONFIG.storageKey) !== null;
  } catch {
    return false;
  }
}

export function loadCampaignFromStorage(): CampaignState | null {
  try {
    const raw = localStorage.getItem(CAMPAIGN_CONFIG.storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CampaignState;
    if (!parsed || typeof parsed.version !== 'number') return null;
    // Migrate older saves seamlessly to v1.2
    if (!parsed.merchants) parsed.merchants = [];
    if (typeof parsed.merchantSpawnTimerMinutes !== 'number') parsed.merchantSpawnTimerMinutes = 240;
    if (!parsed.admiralId) parsed.admiralId = 'blackbeard';
    if (!parsed.scenarioId) parsed.scenarioId = 'spanish-armada-1588';
    if (!parsed.mapImage) {
      const matched = BUILTIN_SCENARIOS.find((s) => s.id === parsed.scenarioId);
      if (matched?.mapImage) parsed.mapImage = matched.mapImage;
    }
    if (!parsed.landPolygons) parsed.landPolygons = [];
    if (!parsed.channels) parsed.channels = [];
    if (!parsed.mapLabels) parsed.mapLabels = [];
    if (!parsed.reefs) parsed.reefs = [];
    if (parsed.ports) {
      parsed.ports = parsed.ports.map((p) => ({
        ...p,
        supply: p.supply ?? 75,
        garrison: p.garrison ?? 55,
        fortFirepower: p.fortFirepower ?? (p.isFort ? 18 : 8),
        captureProgress: p.captureProgress ?? 0,
        berthCapacity: p.berthCapacity ?? (p.isFort ? 4 : 2),
        stabilizeUntilMinutes: p.stabilizeUntilMinutes ?? 0,
      }));
    }
    if (parsed.fleets) {
      parsed.fleets = parsed.fleets.map((f) => ({
        ...f,
        inReef: f.inReef ?? false,
        siegePortId: f.siegePortId ?? null,
      }));
    }
    if (parsed.stats) {
      if (typeof parsed.stats.merchantsIntercepted !== 'number') parsed.stats.merchantsIntercepted = 0;
      if (typeof parsed.stats.portsCaptured !== 'number') parsed.stats.portsCaptured = 0;
    }
    return parsed;
  } catch {
    return null;
  }
}
