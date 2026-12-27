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
} from './types';

export function formatCampaignClock(gameMinutes: number): { day: number; timeText: string } {
  const total = Math.floor(gameMinutes);
  const day = Math.floor(total / 1440) + 1;
  const minsOfDay = total % 1440;
  const hh = String(Math.floor(minsOfDay / 60)).padStart(2, '0');
  const mm = String(minsOfDay % 60).padStart(2, '0');
  return { day, timeText: `${hh}:${mm}` };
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

  scenario.fleets.forEach((fDef, fIdx) => {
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
      headingDeg: fDef.team === 'player' ? 55 : 235,
      destX: fDef.team === 'enemy' ? Math.max(120, fDef.x - 90 + fIdx * 12) : null,
      destY: fDef.team === 'enemy' ? Math.max(90, Math.min(540, fDef.y + (fIdx % 2 === 0 ? 25 : -25))) : null,
      targetPortId: null,
      dockedPortId: null,
      status: fDef.team === 'enemy' ? 'sailing' : 'idle',
      shipIds,
      cooldownMinutes: 0,
      forcedEngageMinutes: 0,
      inShoals: false,
    });
  });

  const firstPlayerFleet = fleets.find((f) => f.team === 'player')?.id ?? null;

  const state: CampaignState = {
    version: CAMPAIGN_CONFIG.stateVersion,
    scenarioId: scenario.id,
    scenarioName: scenario.name,
    admiralId: chosenAdmiral,
    difficulty,
    seaState: chosenSea,
    sinkFlagshipCountsAsWin,
    autoSave: CAMPAIGN_CONFIG.autoSaveDefault,
    gameMinutes: 360, // Day 1, 06:00
    timeScale: 1,
    windDirDeg: 68,
    windSpeedKnots: preset.windSpeedKnots,
    currentDirDeg: 152,
    currentSpeedKnots: preset.currentSpeedKnots,
    ships,
    fleets,
    ports: scenario.ports.map((p) => ({ ...p, supply: p.supply ?? 75 })),
    merchants: [],
    merchantSpawnTimerMinutes: 240,
    islands: scenario.islands.map((i) => ({ ...i })),
    shoals: scenario.shoals.map((s) => ({ ...s })),
    selectedFleetId: firstPlayerFleet,
    pendingEncounter: null,
    outcome: 'ongoing',
    stats: {
      battlesFought: 0,
      shipsCaptured: 0,
      shipsSunkEnemy: 0,
      shipsLostPlayer: 0,
      merchantsIntercepted: 0,
    },
    events: [],
    nextEventId: 1,
  };

  const adm = ADMIRAL_PROFILES[chosenAdmiral];
  addEvent(
    state,
    `「${scenario.name}」展開！敵方統帥為 ${adm.name}（${adm.styleTag}），攔截商船可奪取港口補給！`,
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

function getFleetSpeedPerHour(state: CampaignState, fleet: CampaignFleet, headingRad: number): number {
  const list = getFleetShips(state, fleet);
  if (list.length === 0) return 0;

  let slowest = 999;
  for (const s of list) {
    const sp = SHIP_CLASS_SPECS[s.shipClass];
    const sailFactor = 0.45 + 0.55 * (s.sailHp / s.maxSailHp);
    const spd = sp.speedMult * sailFactor;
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

  fleet.destX = Math.max(24, Math.min(CAMPAIGN_CONFIG.mapWidth - 24, destX));
  fleet.destY = Math.max(24, Math.min(CAMPAIGN_CONFIG.mapHeight - 24, destY));
  fleet.targetPortId = null;
  fleet.dockedPortId = null;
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
  fleet.status = 'returning';
  addEvent(next, `${fleet.name} 奉命駛往 ${target.name} 維修補給。`, 'info');
  return next;
}

/**
 * P1-1: Split off a non-flagship ship (or last ship) into a new independent fleet
 */
export function splitFleet(state: CampaignState, fleetId: string): CampaignState {
  const next = structuredClone(state);
  const fleet = next.fleets.find((f) => f.id === fleetId && f.team === 'player');
  if (!fleet || fleet.shipIds.length < 2) return state;

  // Prefer splitting off a non-flagship ship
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
    x: Math.min(CAMPAIGN_CONFIG.mapWidth - 30, fleet.x + 28),
    y: Math.min(CAMPAIGN_CONFIG.mapHeight - 30, fleet.y + 22),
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
  };
  next.fleets.push(newFleet);
  next.selectedFleetId = newId;
  addEvent(next, `分艦完成！${splitShip?.name} 已獨立編為「${newFleet.name}」。`, 'info');
  return next;
}

/**
 * P1-1: Find a nearby allied fleet that can merge with `fleetId`
 */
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

/**
 * P1-4: Spawn & move Merchant Supply Convoys + Interception
 */
function updateMerchantConvoys(state: CampaignState, deltaGameMinutes: number, deltaGameHours: number) {
  state.merchantSpawnTimerMinutes -= deltaGameMinutes;
  if (state.merchantSpawnTimerMinutes <= 0 && state.merchants.length < 4) {
    state.merchantSpawnTimerMinutes = 420; // Spawn every ~7 game hours
    const pPorts = state.ports.filter((p) => p.team === 'player');
    const ePorts = state.ports.filter((p) => p.team === 'enemy');
    const nPorts = state.ports.filter((p) => p.team === 'neutral');

    // Player merchant: Port A -> Port B or Neutral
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
    // Enemy merchant: Enemy Port -> Neutral Port (or reverse)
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

    // Check interception by opposing fleets!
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
            `💰 ${f.name} 成功攔截敵方補給商船！奪取 +${m.supplyCargo} 補給送往 ${nearestPort?.name ?? '友港'}！`,
            'victory'
          );
        } else {
          addEvent(state, `⚠️ 我方商船遭到 ${f.name} 攔截掠奪！`, 'warn');
        }
        break;
      }
    }
    if (intercepted) {
      state.merchants.splice(i, 1);
    }
  }
}

function updateEnemyStrategicAI(state: CampaignState) {
  const admiral = ADMIRAL_PROFILES[state.admiralId] ?? ADMIRAL_PROFILES.blackbeard;
  const diffMult = state.difficulty === 'admiral' ? 1.2 : state.difficulty === 'novice' ? 0.8 : 1.0;
  const detectRadius =
    CAMPAIGN_CONFIG.mapWidth * CAMPAIGN_CONFIG.aiDetectRadiusRatio * admiral.detectMult * diffMult;

  // Caution shifts the HP threshold at which the Admiral returns to port!
  const repairThreshold = CAMPAIGN_CONFIG.aiRepairThreshold + (admiral.caution - 0.35) * 0.35;

  const playerFleets = state.fleets.filter(
    (f) => f.team === 'player' && f.shipIds.length > 0 && f.status !== 'repairing'
  );

  for (const ef of state.fleets) {
    if (ef.team !== 'enemy' || ef.shipIds.length === 0) continue;

    const hpRatio = getFleetHpRatio(state, ef);

    if (ef.status === 'repairing') {
      if (hpRatio >= CAMPAIGN_CONFIG.aiResumeThreshold) {
        ef.status = 'sailing';
        ef.dockedPortId = null;
        ef.targetPortId = null;
        ef.destX = 350 + Math.random() * 450;
        ef.destY = 120 + Math.random() * 420;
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

    // Score nearby player fleets (Nelson prioritizes player's flagship fleet!)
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

    if (ef.status === 'idle' || ef.destX === null || ef.destY === null) {
      for (let attempt = 0; attempt < 8; attempt++) {
        const wx = 180 + Math.random() * 720;
        const wy = 90 + Math.random() * 460;
        const hitsHazard =
          state.islands.some((isl) => Math.hypot(wx - isl.x, wy - isl.y) < isl.radius + 26) ||
          state.shoals.some((sh) => Math.hypot(wx - sh.x, wy - sh.y) < sh.radius + 18);
        if (!hitsHazard) {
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

  for (const fleet of next.fleets) {
    if (fleet.shipIds.length === 0) continue;

    if (fleet.cooldownMinutes > 0) {
      fleet.cooldownMinutes = Math.max(0, fleet.cooldownMinutes - deltaGameMinutes);
    }
    if (fleet.forcedEngageMinutes > 0) {
      fleet.forcedEngageMinutes = Math.max(0, fleet.forcedEngageMinutes - deltaGameMinutes);
    }

    // Port Repairing (P0-3 + P1-4 supply constraint)
    if (fleet.status === 'repairing' && fleet.dockedPortId) {
      const port = next.ports.find((p) => p.id === fleet.dockedPortId);
      const isOwnPort = port?.team === fleet.team;
      const hasSupply = !port || port.supply > 5;
      const supplyFactor = hasSupply ? 1.0 : 0.25;

      const hullRate =
        (isOwnPort
          ? CAMPAIGN_CONFIG.portRepairRatePlayer
          : CAMPAIGN_CONFIG.portRepairRateNeutral) * supplyFactor;
      const crewRate =
        (isOwnPort
          ? CAMPAIGN_CONFIG.crewRecoverRatePlayer
          : CAMPAIGN_CONFIG.crewRecoverRateNeutral) * supplyFactor;

      let allFull = true;
      let anyRepaired = false;
      for (const sid of fleet.shipIds) {
        const s = next.ships[sid];
        if (!s) continue;
        const prevHp = s.hullHp;
        const prevCrew = s.crew;
        s.hullHp = Math.min(s.maxHullHp, s.hullHp + s.maxHullHp * hullRate * deltaGameDays);
        s.sailHp = Math.min(
          s.maxSailHp,
          s.sailHp + s.maxSailHp * hullRate * CAMPAIGN_CONFIG.portSailRepairMultiplier * deltaGameDays
        );
        s.crew = Math.min(s.maxCrew, s.crew + s.maxCrew * crewRate * deltaGameDays);
        if (s.hullHp > prevHp + 0.01 || s.crew > prevCrew + 0.01) anyRepaired = true;
        if (s.hullHp < s.maxHullHp - 0.5 || s.crew < s.maxCrew - 0.5 || s.sailHp < s.maxSailHp - 0.5) {
          allFull = false;
        }
      }
      if (anyRepaired && port && port.supply > 0) {
        port.supply = Math.max(0, port.supply - 14 * deltaGameDays);
      }
      if (allFull && fleet.team === 'player') {
        addEvent(next, `${fleet.name} 在港口維修補給完畢，已恢復滿編戰力！`, 'info');
        fleet.status = 'idle';
      }
      continue;
    }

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

      if (dist <= 6) {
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
            addEvent(next, `${fleet.name} 抵達 ${p?.name ?? '港口'} 開始維修補給${lowWarn}。`, 'info');
          }
        } else {
          fleet.status = 'idle';
        }
      } else {
        const headingRad = Math.atan2(dx, -dy);
        fleet.headingDeg = Math.round(((headingRad * 180) / Math.PI + 360) % 360);
        const speed = getFleetSpeedPerHour(next, fleet, headingRad);
        const stepDist = Math.min(dist, speed * deltaGameHours);
        let nx = fleet.x + (dx / dist) * stepDist;
        let ny = fleet.y + (dy / dist) * stepDist;

        for (const isl of next.islands) {
          const ix = nx - isl.x;
          const iy = ny - isl.y;
          const idist = Math.hypot(ix, iy);
          const minR = isl.radius + 12;
          if (idist < minR && idist > 0.01) {
            nx = isl.x + (ix / idist) * minR;
            ny = isl.y + (iy / idist) * minR;
          }
        }

        fleet.x = Math.max(18, Math.min(CAMPAIGN_CONFIG.mapWidth - 18, nx));
        fleet.y = Math.max(18, Math.min(CAMPAIGN_CONFIG.mapHeight - 18, ny));
      }
    }

    const nowInShoals = next.shoals.some(
      (sh) => Math.hypot(fleet.x - sh.x, fleet.y - sh.y) < sh.radius
    );
    if (nowInShoals && !fleet.inShoals && fleet.team === 'player') {
      addEvent(next, `⚠️ 警告：${fleet.name} 駛入淺灘危險水域！大型戰艦船體正加速受損！`, 'warn');
    }
    fleet.inShoals = nowInShoals;

    if (nowInShoals) {
      for (const sid of fleet.shipIds) {
        const s = next.ships[sid];
        if (!s) continue;
        const rate = CAMPAIGN_CONFIG.shoalDamagePerHour[s.shipClass];
        s.hullHp = Math.max(12, s.hullHp - s.maxHullHp * rate * deltaGameHours);
      }
    }
  }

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
        const nearShoals = next.shoals.some((s) => Math.hypot(midX - s.x, midY - s.y) < s.radius + 45);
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
    // Migrate older saves missing P1 fields cleanly
    if (!parsed.merchants) parsed.merchants = [];
    if (typeof parsed.merchantSpawnTimerMinutes !== 'number') parsed.merchantSpawnTimerMinutes = 240;
    if (!parsed.admiralId) parsed.admiralId = 'blackbeard';
    if (!parsed.scenarioId) parsed.scenarioId = 'caribbean-pirates';
    if (parsed.ports) {
      parsed.ports = parsed.ports.map((p) => ({ ...p, supply: p.supply ?? 75 }));
    }
    if (parsed.stats && typeof parsed.stats.merchantsIntercepted !== 'number') {
      parsed.stats.merchantsIntercepted = 0;
    }
    return parsed;
  } catch {
    return null;
  }
}
