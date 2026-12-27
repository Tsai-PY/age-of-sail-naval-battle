import { Difficulty, SEA_STATE_PRESETS, SHIP_CLASS_SPECS, SeaStateId, ShipClassId } from '../game/types';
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
  if (state.events.length > 24) state.events.pop();
}

export function createInitialCampaign(
  difficulty: Difficulty = 'veteran',
  seaState: SeaStateId = 'tradeWinds',
  sinkFlagshipCountsAsWin = true
): CampaignState {
  const preset = SEA_STATE_PRESETS[seaState];

  const ships: Record<string, CampaignShip> = {};
  const register = (s: CampaignShip) => {
    ships[s.id] = s;
    return s.id;
  };

  // Player 3 Fleets (1 Flagship in Fleet 1)
  const pf1Ships = [
    register(makeShip('p-flag', '皇家旗艦・勝利號', 'large', 'pf-1', true)),
    register(makeShip('p-1b', '無畏號', 'medium', 'pf-1')),
  ];
  const pf2Ships = [
    register(makeShip('p-2a', '勇氣號', 'medium', 'pf-2')),
    register(makeShip('p-2b', '獵鷹號', 'small', 'pf-2')),
  ];
  const pf3Ships = [
    register(makeShip('p-3a', '疾風號', 'small', 'pf-3')),
    register(makeShip('p-3b', '海燕號', 'small', 'pf-3')),
  ];

  // Enemy 3 Fleets (1 Flagship in Enemy Fleet 1)
  const ef1Ships = [
    register(makeShip('e-flag', '海盜旗艦・安妮女王復仇號', 'large', 'ef-1', true)),
    register(makeShip('e-1b', '血帆號', 'medium', 'ef-1')),
  ];
  const ef2Ships = [
    register(makeShip('e-2a', '黑珍珠號', 'medium', 'ef-2')),
    register(makeShip('e-2b', '暗影號', 'small', 'ef-2')),
  ];
  const ef3Ships = [
    register(makeShip('e-3a', '掠奪者號', 'medium', 'ef-3')),
    register(makeShip('e-3b', '海蛇號', 'small', 'ef-3')),
  ];

  const ports: CampaignPort[] = [
    { id: 'port-a', name: '皇家港 (我方)', team: 'player', x: 145, y: 245 },
    { id: 'port-b', name: '金斯敦港 (我方)', team: 'player', x: 585, y: 315 },
    { id: 'port-c', name: '拿騷自由港 (中立)', team: 'neutral', x: 430, y: 118 },
    { id: 'port-d', name: '托爾圖加港 (敵方)', team: 'enemy', x: 855, y: 168 },
  ];

  const islands = [
    { id: 'isl-1', name: '牙買加西島', x: 245, y: 185, radius: 52 },
    { id: 'isl-2', name: '中海珊瑚礁島', x: 510, y: 240, radius: 56 },
    { id: 'isl-3', name: '巴哈馬北島', x: 410, y: 78, radius: 38 },
    { id: 'isl-4', name: '聖多明哥南岬', x: 765, y: 420, radius: 54 },
  ];

  const shoals = [
    { id: 'sh-1', name: '西礁淺灘', x: 355, y: 365, radius: 54 },
    { id: 'sh-2', name: '白沙淺灘', x: 575, y: 460, radius: 58 },
    { id: 'sh-3', name: '東北暗礁帶', x: 720, y: 215, radius: 46 },
  ];

  const fleets: CampaignFleet[] = [
    {
      id: 'pf-1',
      name: '我方第一艦隊 (旗艦)',
      team: 'player',
      x: 225,
      y: 335,
      headingDeg: 65,
      destX: null,
      destY: null,
      targetPortId: null,
      dockedPortId: null,
      status: 'idle',
      shipIds: pf1Ships,
      cooldownMinutes: 0,
      forcedEngageMinutes: 0,
      inShoals: false,
    },
    {
      id: 'pf-2',
      name: '我方第二艦隊',
      team: 'player',
      x: 540,
      y: 410,
      headingDeg: 35,
      destX: null,
      destY: null,
      targetPortId: null,
      dockedPortId: null,
      status: 'idle',
      shipIds: pf2Ships,
      cooldownMinutes: 0,
      forcedEngageMinutes: 0,
      inShoals: false,
    },
    {
      id: 'pf-3',
      name: '我方快速巡邏隊',
      team: 'player',
      x: 345,
      y: 515,
      headingDeg: 45,
      destX: null,
      destY: null,
      targetPortId: null,
      dockedPortId: null,
      status: 'idle',
      shipIds: pf3Ships,
      cooldownMinutes: 0,
      forcedEngageMinutes: 0,
      inShoals: false,
    },
    {
      id: 'ef-1',
      name: '敵方主力艦隊 (旗艦)',
      team: 'enemy',
      x: 725,
      y: 285,
      headingDeg: 240,
      destX: 650,
      destY: 310,
      targetPortId: null,
      dockedPortId: null,
      status: 'sailing',
      shipIds: ef1Ships,
      cooldownMinutes: 0,
      forcedEngageMinutes: 0,
      inShoals: false,
    },
    {
      id: 'ef-2',
      name: '敵方南方艦隊',
      team: 'enemy',
      x: 825,
      y: 510,
      headingDeg: 275,
      destX: 690,
      destY: 485,
      targetPortId: null,
      dockedPortId: null,
      status: 'sailing',
      shipIds: ef2Ships,
      cooldownMinutes: 0,
      forcedEngageMinutes: 0,
      inShoals: false,
    },
    {
      id: 'ef-3',
      name: '敵方北方突擊隊',
      team: 'enemy',
      x: 560,
      y: 120,
      headingDeg: 205,
      destX: 480,
      destY: 160,
      targetPortId: null,
      dockedPortId: null,
      status: 'sailing',
      shipIds: ef3Ships,
      cooldownMinutes: 0,
      forcedEngageMinutes: 0,
      inShoals: false,
    },
  ];

  const state: CampaignState = {
    version: CAMPAIGN_CONFIG.stateVersion,
    scenarioName: '加勒比海霸權戰役',
    difficulty,
    seaState,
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
    ports,
    islands,
    shoals,
    selectedFleetId: 'pf-1',
    pendingEncounter: null,
    outcome: 'ongoing',
    stats: {
      battlesFought: 0,
      shipsCaptured: 0,
      shipsSunkEnemy: 0,
      shipsLostPlayer: 0,
    },
    events: [],
    nextEventId: 1,
  };

  addEvent(
    state,
    '戰役開始！點選我方艦隊再點擊海圖下達航向，俘獲或擊沉敵方旗艦即可獲勝！',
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

  // Chapter 4.2: Fleet speed is governed by its slowest ship (damaged sails slow the fleet!)
  let slowest = 999;
  for (const s of list) {
    const sp = SHIP_CLASS_SPECS[s.shipClass];
    const sailFactor = 0.45 + 0.55 * (s.sailHp / s.maxSailHp);
    const spd = sp.speedMult * sailFactor;
    if (spd < slowest) slowest = spd;
  }

  // Wind alignment factor on strategic map (downwind faster, upwind slower)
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

function findNearestFriendlyPort(state: CampaignState, fleet: CampaignFleet): CampaignPort | null {
  const valid = state.ports.filter((p) => p.team === fleet.team || p.team === 'neutral');
  if (valid.length === 0) return null;
  return valid.reduce((best, cur) =>
    Math.hypot(cur.x - fleet.x, cur.y - fleet.y) < Math.hypot(best.x - fleet.x, best.y - fleet.y)
      ? cur
      : best
  );
}

function updateEnemyStrategicAI(state: CampaignState) {
  const detectRadius =
    CAMPAIGN_CONFIG.mapWidth *
    CAMPAIGN_CONFIG.aiDetectRadiusRatio *
    (state.difficulty === 'admiral' ? 1.25 : state.difficulty === 'novice' ? 0.8 : 1.0);

  const playerFleets = state.fleets.filter(
    (f) => f.team === 'player' && f.shipIds.length > 0 && f.status !== 'repairing'
  );

  for (const ef of state.fleets) {
    if (ef.team !== 'enemy' || ef.shipIds.length === 0) continue;

    const hpRatio = getFleetHpRatio(state, ef);

    // If currently repairing at port, stay until repaired above resume threshold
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

    // Chapter 10: Return to port when total HP < 35%
    if (hpRatio < CAMPAIGN_CONFIG.aiRepairThreshold && ef.status !== 'returning') {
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

    // Detect nearby player fleets
    let nearestTarget: CampaignFleet | null = null;
    let bestDist = detectRadius;
    for (const pf of playerFleets) {
      const d = Math.hypot(pf.x - ef.x, pf.y - ef.y);
      if (d < bestDist) {
        bestDist = d;
        nearestTarget = pf;
      }
    }

    if (nearestTarget) {
      const myStrength = getFleetHpRatio(state, ef) * ef.shipIds.length;
      const theirStrength = getFleetHpRatio(state, nearestTarget) * nearestTarget.shipIds.length;
      if (myStrength >= theirStrength * 0.72) {
        // Pursue!
        ef.destX = nearestTarget.x;
        ef.destY = nearestTarget.y;
        ef.status = 'sailing';
        continue;
      }
    }

    // Patrol random safe waypoint away from islands & shoals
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
  // Gentle realistic wind rotation over time
  next.windDirDeg = (next.windDirDeg + deltaGameHours * 2.2 + 360) % 360;

  updateEnemyStrategicAI(next);

  for (const fleet of next.fleets) {
    if (fleet.shipIds.length === 0) continue;

    if (fleet.cooldownMinutes > 0) {
      fleet.cooldownMinutes = Math.max(0, fleet.cooldownMinutes - deltaGameMinutes);
    }
    if (fleet.forcedEngageMinutes > 0) {
      fleet.forcedEngageMinutes = Math.max(0, fleet.forcedEngageMinutes - deltaGameMinutes);
    }

    // Port Repairing (Chapter 5)
    if (fleet.status === 'repairing' && fleet.dockedPortId) {
      const port = next.ports.find((p) => p.id === fleet.dockedPortId);
      const isOwnPort = port?.team === fleet.team;
      const hullRate = isOwnPort
        ? CAMPAIGN_CONFIG.portRepairRatePlayer
        : CAMPAIGN_CONFIG.portRepairRateNeutral;
      const crewRate = isOwnPort
        ? CAMPAIGN_CONFIG.crewRecoverRatePlayer
        : CAMPAIGN_CONFIG.crewRecoverRateNeutral;

      let allFull = true;
      for (const sid of fleet.shipIds) {
        const s = next.ships[sid];
        if (!s) continue;
        s.hullHp = Math.min(s.maxHullHp, s.hullHp + s.maxHullHp * hullRate * deltaGameDays);
        s.sailHp = Math.min(
          s.maxSailHp,
          s.sailHp + s.maxSailHp * hullRate * CAMPAIGN_CONFIG.portSailRepairMultiplier * deltaGameDays
        );
        s.crew = Math.min(s.maxCrew, s.crew + s.maxCrew * crewRate * deltaGameDays);
        if (s.hullHp < s.maxHullHp - 0.5 || s.crew < s.maxCrew - 0.5 || s.sailHp < s.maxSailHp - 0.5) {
          allFull = false;
        }
      }
      if (allFull && fleet.team === 'player') {
        addEvent(next, `${fleet.name} 在港口維修補給完畢，已恢復滿編戰力！`, 'info');
        fleet.status = 'idle';
      }
      continue;
    }

    // Fleet movement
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
            addEvent(next, `${fleet.name} 抵達 ${p?.name ?? '港口'}，開始維修與補充船員。`, 'info');
          }
        } else {
          fleet.status = 'idle';
        }
      } else {
        // Heading: 0 deg = North (-Y), 90 deg = East (+X)
        const headingRad = Math.atan2(dx, -dy);
        fleet.headingDeg = Math.round(((headingRad * 180) / Math.PI + 360) % 360);
        const speed = getFleetSpeedPerHour(next, fleet, headingRad);
        const stepDist = Math.min(dist, speed * deltaGameHours);
        let nx = fleet.x + (dx / dist) * stepDist;
        let ny = fleet.y + (dy / dist) * stepDist;

        // Island collision avoidance (Chapter 3: fleets cannot sail through islands)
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

    // Shallow hazard water check (Chapter 3 & Appendix A: 1%/2%/3% HP per game hour)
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

  // Encounter detection (Chapter 6)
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
        const nearShoals = next.shoals.some((s) => Math.hypot(midX - s.x, midY - s.y) < s.radius + 40);
        const nearIsland = next.islands.some((i) => Math.hypot(midX - i.x, midY - i.y) < i.radius + 55);
        next.timeScale = 0; // Auto-pause on encounter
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
      // Permanently remove sunk ship from its fleet
      if (pf) pf.shipIds = pf.shipIds.filter((id) => id !== sr.id);
      if (ef) ef.shipIds = ef.shipIds.filter((id) => id !== sr.id);
      delete next.ships[sr.id];
      if (sr.team === 'enemy') next.stats.shipsSunkEnemy += 1;
      else next.stats.shipsLostPlayer += 1;
    } else if (sr.status === 'captured') {
      // Transfer captured enemy ship into player fleet!
      if (ef) ef.shipIds = ef.shipIds.filter((id) => id !== sr.id);
      if (pf && !pf.shipIds.includes(sr.id)) {
        pf.shipIds.push(sr.id);
      }
      ship.fleetId = pf?.id ?? ship.fleetId;
      ship.hullHp = Math.max(10, sr.hullHp);
      ship.sailHp = Math.max(10, sr.sailHp);
      ship.crew = Math.max(10, sr.crew);
      ship.isFlagship = false; // Captured enemy flagship is now a prize ship
      if (!ship.name.startsWith('俘獲・')) ship.name = `俘獲・${ship.name}`;
      next.stats.shipsCaptured += 1;
    } else {
      ship.hullHp = Math.max(1, sr.hullHp);
      ship.sailHp = Math.max(10, sr.sailHp);
      ship.crew = Math.max(5, sr.crew);
    }
  }

  // Separate surviving fleets and apply encounter cooldown (Chapter 6.6)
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

  // Flagship Victory / Defeat Check (Chapter 11 & P0-2)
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
    addEvent(next, '🏆 敵方旗艦已全數瓦解！我方贏得加勒比海戰役大捷！', 'victory');
  } else {
    next.timeScale = 0; // Pause briefly after battle so player can inspect damage & decide next move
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
    return parsed;
  } catch {
    return null;
  }
}
