import React, { useEffect, useRef, useState } from 'react';
import { Crosshair, FastForward, Shield, Swords } from 'lucide-react';
import { BoardingState } from '../game/types';
import {
  NetDeckSlash,
  NetDeckTracer,
  NetDeckUnit,
  NetPacket,
  NetRole,
} from '../game/multiplayer';

interface BoardingDeckModalProps {
  boarding: BoardingState;
  netRole: NetRole;
  remoteSync: Extract<NetPacket, { kind: 'boarding_sync' }> | null;
  remoteOrder: { seq: number; stance?: 'charge' | 'hold'; volley?: boolean } | null;
  onSendNetPacket?: (packet: NetPacket) => void;
  onComplete: (hostWon: boolean, remainingHostCrew: number, remainingGuestCrew: number) => void;
}

type DeckStance = 'charge' | 'hold';

interface SimUnit extends NetDeckUnit {
  cooldown: number;
}

/**
 * 受傷越輕的船可以戰鬥的人數越多：
 * 船體完整度 (hullPct) 直接決定可出戰的刀兵與槍兵總人數。
 */
export function computeDeckTroopCounts(crew: number, hullPct: number): {
  total: number;
  swordsmen: number;
  musketeers: number;
} {
  const clampedHull = Math.max(5, Math.min(100, hullPct));
  const integrityFactor = 0.28 + 0.72 * (clampedHull / 100);
  const total = Math.max(4, Math.min(22, Math.round((crew * integrityFactor) / 5.2)));
  const swordsmen = Math.max(2, Math.round(total * 0.58));
  const musketeers = Math.max(2, total - swordsmen);
  return { total: swordsmen + musketeers, swordsmen, musketeers };
}

/**
 * Spawn fighters along the two diagonal isometric ships:
 * - Host ship (upper-left): runs from (110, 235) to (540, 80)
 * - Guest ship (lower-right): runs from (395, 405) to (825, 220)
 */
function createInitialUnits(boarding: BoardingState): SimUnit[] {
  const units: SimUnit[] = [];
  let id = 1;

  const hostCounts = computeDeckTroopCounts(boarding.attackerCrew, boarding.attackerHullPct);
  const guestCounts = computeDeckTroopCounts(boarding.defenderCrew, boarding.defenderHullPct);
  const hostHpBase = 76 + boarding.attackerHullPct * 0.48;
  const guestHpBase = 76 + boarding.defenderHullPct * 0.48;

  const spawnShip = (
    side: 'host' | 'guest',
    counts: { swordsmen: number; musketeers: number },
    hpBase: number
  ) => {
    for (let i = 0; i < counts.swordsmen; i++) {
      const t = (i + 0.5) / counts.swordsmen;
      const baseX = side === 'host' ? 185 + t * 290 : 455 + t * 270;
      const baseY = side === 'host' ? 238 - t * 110 : 352 - t * 116;
      const jitterX = (Math.random() - 0.5) * 26;
      const jitterY = (Math.random() - 0.5) * 22;
      units.push({
        id: id++,
        side,
        role: 'swordsman',
        x: baseX + jitterX,
        y: baseY + jitterY,
        hp: hpBase * 1.18,
        maxHp: hpBase * 1.18,
        facing: side === 'host' ? 1 : -1,
        attackAnim: 0,
        cooldown: 0.25 + Math.random() * 0.45,
      });
    }

    for (let i = 0; i < counts.musketeers; i++) {
      const t = (i + 0.5) / counts.musketeers;
      const baseX = side === 'host' ? 140 + t * 295 : 505 + t * 280;
      const baseY = side === 'host' ? 195 - t * 108 : 395 - t * 118;
      const jitterX = (Math.random() - 0.5) * 20;
      const jitterY = (Math.random() - 0.5) * 18;
      units.push({
        id: id++,
        side,
        role: 'musketeer',
        x: baseX + jitterX,
        y: baseY + jitterY,
        hp: hpBase * 0.86,
        maxHp: hpBase * 0.86,
        facing: side === 'host' ? 1 : -1,
        attackAnim: 0,
        cooldown: 0.35 + Math.random() * 0.75,
      });
    }
  };

  spawnShip('host', hostCounts, hostHpBase);
  spawnShip('guest', guestCounts, guestHpBase);
  return units;
}

export const BoardingDeckModal: React.FC<BoardingDeckModalProps> = ({
  boarding,
  netRole,
  remoteSync,
  remoteOrder,
  onSendNetPacket,
  onComplete,
}) => {
  const isGuest = netRole === 'guest';
  const mySide: 'host' | 'guest' = isGuest ? 'guest' : 'host';

  const [units, setUnits] = useState<NetDeckUnit[]>(() => createInitialUnits(boarding));
  const [tracers, setTracers] = useState<NetDeckTracer[]>([]);
  const [slashes, setSlashes] = useState<NetDeckSlash[]>([]);
  const [hostStance, setHostStance] = useState<DeckStance>('charge');
  const [guestStance, setGuestStance] = useState<DeckStance>('charge');
  const [hostVolleyCd, setHostVolleyCd] = useState(0);
  const [guestVolleyCd, setGuestVolleyCd] = useState(0);
  const [speed2x, setSpeed2x] = useState(false);

  const unitsRef = useRef<SimUnit[]>(createInitialUnits(boarding));
  const tracersRef = useRef<NetDeckTracer[]>([]);
  const slashesRef = useRef<NetDeckSlash[]>([]);
  const hostStanceRef = useRef<DeckStance>('charge');
  const guestStanceRef = useRef<DeckStance>('charge');
  const hostVolleyCdRef = useRef(0);
  const guestVolleyCdRef = useRef(0);
  const speed2xRef = useRef(false);
  const finishedRef = useRef(false);
  const lastSyncSentRef = useRef(0);
  const lastOrderSeqRef = useRef(0);
  const nextFxId = useRef(1);

  const initialHostCount = useRef(
    unitsRef.current.filter((u) => u.side === 'host').length
  );
  const initialGuestCount = useRef(
    unitsRef.current.filter((u) => u.side === 'guest').length
  );

  useEffect(() => {
    hostStanceRef.current = hostStance;
  }, [hostStance]);

  useEffect(() => {
    guestStanceRef.current = guestStance;
  }, [guestStance]);

  useEffect(() => {
    speed2xRef.current = speed2x;
  }, [speed2x]);

  // Helper: fire a synchronized musket volley for either side (Host authoritative)
  const triggerVolleyAuthoritative = (side: 'host' | 'guest') => {
    if (finishedRef.current) return;
    if (side === 'host' && hostVolleyCdRef.current > 0) return;
    if (side === 'guest' && guestVolleyCdRef.current > 0) return;

    if (side === 'host') {
      hostVolleyCdRef.current = 3.4;
      setHostVolleyCd(3.4);
    } else {
      guestVolleyCdRef.current = 3.4;
      setGuestVolleyCd(3.4);
    }

    const list = unitsRef.current.map((u) => ({ ...u }));
    const enemies = list.filter((u) => u.side !== side && u.hp > 0);
    const musketeers = list.filter(
      (u) => u.side === side && u.role === 'musketeer' && u.hp > 0
    );
    const added: NetDeckTracer[] = [];

    for (const m of musketeers) {
      if (enemies.length === 0) break;
      const target = enemies[Math.floor(Math.random() * enemies.length)];
      target.hp -= 36;
      m.attackAnim = 0.25;
      added.push({
        id: nextFxId.current++,
        x1: m.x,
        y1: m.y - 6,
        x2: target.x,
        y2: target.y - 4,
        ttl: 0.28,
        isVolley: true,
      });
    }
    unitsRef.current = list;
    tracersRef.current = [...tracersRef.current, ...added];
    setUnits(list);
    setTracers(tracersRef.current);
  };

  // Host receives Guest's live tactical order from iPad
  useEffect(() => {
    if (netRole !== 'host' || !remoteOrder) return;
    if (remoteOrder.seq === lastOrderSeqRef.current) return;
    lastOrderSeqRef.current = remoteOrder.seq;
    if (remoteOrder.stance) {
      guestStanceRef.current = remoteOrder.stance;
      setGuestStance(remoteOrder.stance);
    }
    if (remoteOrder.volley) {
      triggerVolleyAuthoritative('guest');
    }
  }, [netRole, remoteOrder]);

  // Guest applies authoritative state synced from Host (Laptop)
  useEffect(() => {
    if (!isGuest || !remoteSync) return;
    setUnits(remoteSync.units);
    setTracers(remoteSync.tracers);
    setSlashes(remoteSync.slashes);
    setHostStance(remoteSync.hostStance);
    setGuestStance(remoteSync.guestStance);
    setHostVolleyCd(remoteSync.hostVolleyCd);
    setGuestVolleyCd(remoteSync.guestVolleyCd);
    setSpeed2x(remoteSync.speed2x);
  }, [isGuest, remoteSync]);

  // Authoritative simulation loop (runs on Offline & Host)
  useEffect(() => {
    if (isGuest) return;
    let raf = 0;
    let last = performance.now();

    const tick = (now: number) => {
      if (finishedRef.current) return;
      raf = requestAnimationFrame(tick);
      const rawDt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const dt = rawDt * (speed2xRef.current ? 1.8 : 1.0);

      hostVolleyCdRef.current = Math.max(0, hostVolleyCdRef.current - dt);
      guestVolleyCdRef.current = Math.max(0, guestVolleyCdRef.current - dt);
      setHostVolleyCd(hostVolleyCdRef.current);
      setGuestVolleyCd(guestVolleyCdRef.current);

      const list = unitsRef.current.map((u) => ({
        ...u,
        attackAnim: Math.max(0, u.attackAnim - dt),
      }));
      const newTracers = tracersRef.current
        .map((t) => ({ ...t, ttl: t.ttl - dt }))
        .filter((t) => t.ttl > 0);
      const newSlashes = slashesRef.current
        .map((s) => ({ ...s, ttl: s.ttl - dt }))
        .filter((s) => s.ttl > 0);

      const aliveHost = list.filter((u) => u.side === 'host' && u.hp > 0);
      const aliveGuest = list.filter((u) => u.side === 'guest' && u.hp > 0);

      if (aliveHost.length === 0 || aliveGuest.length === 0) {
        finishedRef.current = true;
        const hostWon = aliveHost.length > 0;
        const remHost = Math.round(
          (aliveHost.length / Math.max(1, initialHostCount.current)) * boarding.attackerCrew
        );
        const remGuest = Math.round(
          (aliveGuest.length / Math.max(1, initialGuestCount.current)) * boarding.defenderCrew
        );
        onComplete(hostWon, remHost, remGuest);
        return;
      }

      const hStance = hostStanceRef.current;
      const gStance = guestStanceRef.current;

      for (const u of list) {
        if (u.hp <= 0) continue;
        u.cooldown = Math.max(0, u.cooldown - dt);
        const enemies = u.side === 'host' ? aliveGuest : aliveHost;
        if (enemies.length === 0) continue;

        let nearest = enemies[0];
        let bestDist = Math.hypot(nearest.x - u.x, nearest.y - u.y);
        for (let i = 1; i < enemies.length; i++) {
          const d = Math.hypot(enemies[i].x - u.x, enemies[i].y - u.y);
          if (d < bestDist) {
            bestDist = d;
            nearest = enemies[i];
          }
        }

        const isSword = u.role === 'swordsman';
        const range = isSword ? 26 : 330;
        const ownStance = u.side === 'host' ? hStance : gStance;
        const enemyStance = u.side === 'host' ? gStance : hStance;
        u.facing = nearest.x >= u.x ? 1 : -1;

        if (bestDist > range) {
          const baseSpeed = isSword ? 74 : 24;
          const speed =
            ownStance === 'charge'
              ? baseSpeed * 1.24
              : ownStance === 'hold'
                ? baseSpeed * 0.56
                : baseSpeed;
          const dx = (nearest.x - u.x) / bestDist;
          const dy = (nearest.y - u.y) / bestDist;
          u.x = Math.max(105, Math.min(820, u.x + dx * speed * dt));
          u.y = Math.max(72, Math.min(408, u.y + dy * speed * dt));
        } else if (u.cooldown <= 0) {
          let dmg = isSword ? 23 + Math.random() * 11 : 17 + Math.random() * 9;
          if (ownStance === 'charge' && isSword) dmg *= 1.35;
          if (enemyStance === 'hold') dmg *= 0.68;

          const targetObj = list.find((t) => t.id === nearest.id);
          if (targetObj) {
            targetObj.hp -= dmg;
          }
          u.attackAnim = 0.22;
          u.cooldown = isSword ? 0.62 + Math.random() * 0.24 : 1.45 + Math.random() * 0.45;
          if (isSword) {
            newSlashes.push({
              id: nextFxId.current++,
              x: (u.x + nearest.x) * 0.5,
              y: (u.y + nearest.y) * 0.5 - 6,
              ttl: 0.2,
            });
          } else {
            newTracers.push({
              id: nextFxId.current++,
              x1: u.x,
              y1: u.y - 6,
              x2: nearest.x,
              y2: nearest.y - 4,
              ttl: 0.2,
            });
          }
        }
      }

      unitsRef.current = list;
      tracersRef.current = newTracers;
      slashesRef.current = newSlashes;
      setUnits(list);
      setTracers(newTracers);
      setSlashes(newSlashes);

      // Broadcast live deck snapshot to Guest iPad at ~15Hz
      if (netRole === 'host' && now - lastSyncSentRef.current >= 65) {
        lastSyncSentRef.current = now;
        onSendNetPacket?.({
          kind: 'boarding_sync',
          units: list.map(({ cooldown: _c, ...rest }) => rest),
          tracers: newTracers,
          slashes: newSlashes,
          hostStance: hostStanceRef.current,
          guestStance: guestStanceRef.current,
          hostVolleyCd: hostVolleyCdRef.current,
          guestVolleyCd: guestVolleyCdRef.current,
          speed2x: speed2xRef.current,
        });
      }
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isGuest, netRole, boarding.attackerCrew, boarding.defenderCrew, onComplete, onSendNetPacket]);

  const handleSetStance = (nextStance: DeckStance) => {
    if (isGuest) {
      setGuestStance(nextStance);
      onSendNetPacket?.({ kind: 'boarding_order', stance: nextStance });
    } else {
      setHostStance(nextStance);
    }
  };

  const handleVolleyClick = () => {
    if (isGuest) {
      if (guestVolleyCd > 0) return;
      onSendNetPacket?.({ kind: 'boarding_order', volley: true });
    } else {
      triggerVolleyAuthoritative('host');
    }
  };

  const hostAlive = units.filter((u) => u.side === 'host' && u.hp > 0);
  const guestAlive = units.filter((u) => u.side === 'guest' && u.hp > 0);
  const hostSwords = hostAlive.filter((u) => u.role === 'swordsman').length;
  const hostMuskets = hostAlive.filter((u) => u.role === 'musketeer').length;
  const guestSwords = guestAlive.filter((u) => u.role === 'swordsman').length;
  const guestMuskets = guestAlive.filter((u) => u.role === 'musketeer').length;

  const myStance = mySide === 'host' ? hostStance : guestStance;
  const myVolleyCd = mySide === 'host' ? hostVolleyCd : guestVolleyCd;
  const hostRatio = hostAlive.length / Math.max(1, initialHostCount.current);
  const guestRatio = guestAlive.length / Math.max(1, initialGuestCount.current);

  return (
    <div className="modal-backdrop">
      <div
        className="modal-card modal-card-wide boarding-arena-modal"
        style={{ maxWidth: 980 }}
        role="dialog"
        aria-modal="true"
        aria-label="接船甲板近戰"
      >
        {/* TOP CAPTAIN HUD BAR (Matching Reference Photo) */}
        <div className="boarding-top-hud">
          {/* Left Captain: Host / Royal Blue Fleet */}
          <div className={`captain-hud-card ${mySide === 'host' ? 'captain-hud-mine' : ''}`}>
            <div className="captain-avatar captain-avatar-blue" aria-hidden="true">
              <svg viewBox="0 0 48 48" width="42" height="42">
                <circle cx="24" cy="24" r="23" fill="#1e3a5f" stroke="#f0c96e" strokeWidth="2" />
                <path d="M9 19 Q24 6 39 19 L36 22 Q24 16 12 22 Z" fill="#0f172a" />
                <circle cx="24" cy="25" r="8" fill="#f1c29b" />
                <path d="M16 28 Q24 38 32 28 L31 35 Q24 40 17 35 Z" fill="#3b2616" />
                <circle cx="21" cy="24" r="1.3" fill="#0f172a" />
                <circle cx="27" cy="24" r="1.3" fill="#0f172a" />
              </svg>
            </div>
            <div className="captain-bars">
              <div className="captain-name-row">
                <strong style={{ color: '#7dd3fc' }}>
                  {boarding.attackerName}
                  {mySide === 'host' ? '（我方）' : ''}
                </strong>
                <span className="troop-count-badge">
                  刀 {hostSwords} · 槍 {hostMuskets}
                </span>
              </div>
              <div className="captain-bar-track">
                <div className="captain-bar-crew" style={{ width: `${Math.round(hostRatio * 100)}%` }} />
              </div>
              <div className="captain-bar-track">
                <div
                  className="captain-bar-hull"
                  style={{ width: `${boarding.attackerHullPct}%` }}
                />
              </div>
              <div className="captain-meta-text">
                船體完整 {boarding.attackerHullPct}% → 可戰 {hostAlive.length}/{initialHostCount.current} 人
              </div>
            </div>
          </div>

          {/* Center Clash Badge */}
          <div className="boarding-vs-center">
            <div className="boarding-vs-title">
              <Swords size={18} /> 接船近戰
            </div>
            <div className="boarding-vs-score">
              <span style={{ color: '#7dd3fc' }}>{hostAlive.length}</span>
              <span style={{ color: '#f0c96e', fontSize: 13 }}>VS</span>
              <span style={{ color: '#fca5a5' }}>{guestAlive.length}</span>
            </div>
            <div className="boarding-vs-hint">受傷越輕・可戰人數越多</div>
          </div>

          {/* Right Captain: Guest / Crimson Pirate Fleet */}
          <div className={`captain-hud-card captain-hud-right ${mySide === 'guest' ? 'captain-hud-mine' : ''}`}>
            <div className="captain-bars">
              <div className="captain-name-row">
                <span className="troop-count-badge">
                  刀 {guestSwords} · 槍 {guestMuskets}
                </span>
                <strong style={{ color: '#fca5a5' }}>
                  {boarding.defenderName}
                  {mySide === 'guest' ? '（我方）' : ''}
                </strong>
              </div>
              <div className="captain-bar-track">
                <div className="captain-bar-crew" style={{ width: `${Math.round(guestRatio * 100)}%` }} />
              </div>
              <div className="captain-bar-track">
                <div
                  className="captain-bar-hull"
                  style={{ width: `${boarding.defenderHullPct}%` }}
                />
              </div>
              <div className="captain-meta-text" style={{ textAlign: 'right' }}>
                船體完整 {boarding.defenderHullPct}% → 可戰 {guestAlive.length}/{initialGuestCount.current} 人
              </div>
            </div>
            <div className="captain-avatar captain-avatar-red" aria-hidden="true">
              <svg viewBox="0 0 48 48" width="42" height="42">
                <circle cx="24" cy="24" r="23" fill="#4c1122" stroke="#f87171" strokeWidth="2" />
                <path d="M8 20 Q24 5 40 20 L37 23 Q24 17 11 23 Z" fill="#5b1428" />
                <circle cx="24" cy="26" r="8" fill="#f7cfb0" />
                <path d="M15 24 Q14 35 19 39 M33 24 Q34 35 29 39" stroke="#7c3aed" strokeWidth="3" fill="none" />
                <circle cx="21" cy="25" r="1.3" fill="#0f172a" />
                <circle cx="27" cy="25" r="1.3" fill="#0f172a" />
              </svg>
            </div>
          </div>
        </div>

        {/* ISOMETRIC TWO-SHIP DECK ARENA (Inspired by Reference Photo) */}
        <div className="modal-scroll-body">
          <svg
            viewBox="0 0 920 460"
            className="boarding-arena-svg"
            aria-label="雙船接舷甲板白刃戰畫面"
          >
            <defs>
              <linearGradient id="arenaOcean" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#0a4a78" />
                <stop offset="48%" stopColor="#0f699c" />
                <stop offset="100%" stopColor="#073b61" />
              </linearGradient>
              <linearGradient id="deckOak" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#d8b272" />
                <stop offset="55%" stopColor="#c49a57" />
                <stop offset="100%" stopColor="#a77d42" />
              </linearGradient>
              <linearGradient id="hostHull" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#312e81" />
                <stop offset="50%" stopColor="#4338ca" />
                <stop offset="100%" stopColor="#1e3a8a" />
              </linearGradient>
              <linearGradient id="guestHull" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#7f1d1d" />
                <stop offset="50%" stopColor="#b91c1c" />
                <stop offset="100%" stopColor="#5c1111" />
              </linearGradient>
              <filter id="tracerGlow" x="-40%" y="-40%" width="180%" height="180%">
                <feGaussianBlur stdDeviation="3" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {/* Ocean Base + Diagonal Wake Streaks */}
            <rect width="920" height="460" fill="url(#arenaOcean)" />
            <g stroke="rgba(186, 230, 253, 0.24)" strokeWidth="2.5" strokeLinecap="round">
              <line x1="20" y1="90" x2="150" y2="32" />
              <line x1="650" y1="75" x2="860" y2="12" />
              <line x1="60" y1="415" x2="270" y2="325" />
              <line x1="740" y1="445" x2="900" y2="375" />
            </g>

            {/* Foaming Sea Channel between the two ships */}
            <path
              d="M 190 320 Q 410 245 645 115"
              fill="none"
              stroke="rgba(224, 242, 254, 0.55)"
              strokeWidth="22"
              strokeLinecap="round"
              strokeDasharray="18 14"
            />
            <path
              d="M 245 330 Q 450 250 660 135"
              fill="none"
              stroke="rgba(255, 255, 255, 0.72)"
              strokeWidth="7"
              strokeLinecap="round"
              strokeDasharray="10 12"
            />

            {/* ===== LEFT / UPPER-LEFT SHIP (HOST — ROYAL NAVY BLUE/GOLD) ===== */}
            <g>
              {/* Hull shadow in water */}
              <path
                d="M 48 258 L 128 318 L 490 165 L 620 42 L 560 22 L 430 62 L 60 200 Z"
                fill="rgba(3, 18, 36, 0.42)"
              />
              {/* Outer hull timber */}
              <path
                d="M 45 236 L 118 296 L 478 148 L 605 32 L 538 22 L 415 58 L 58 188 Z"
                fill="url(#hostHull)"
                stroke="#0f172a"
                strokeWidth="3.5"
                strokeLinejoin="round"
              />
              {/* Inner oak planked deck */}
              <path
                d="M 68 225 L 128 274 L 465 135 L 570 42 L 520 38 L 415 74 L 78 194 Z"
                fill="url(#deckOak)"
                stroke="#5c3d1e"
                strokeWidth="2.4"
              />
              {/* Deck plank lines */}
              <g stroke="rgba(92, 61, 30, 0.35)" strokeWidth="1.4">
                <line x1="95" y1="242" x2="528" y2="58" />
                <line x1="112" y1="258" x2="545" y2="74" />
                <line x1="82" y1="218" x2="508" y2="46" />
              </g>
              {/* Stern Helm & Quarterdeck Rail */}
              <path
                d="M 105 245 Q 152 215 170 255"
                fill="none"
                stroke="#6b4423"
                strokeWidth="6"
                strokeLinecap="round"
              />
              {/* Wooden Crates & Deck Cannons */}
              <rect x="448" y="64" width="22" height="16" rx="2" fill="#92400e" stroke="#451a03" strokeWidth="1.5" transform="rotate(-22 459 72)" />
              <rect x="285" y="168" width="22" height="10" rx="3" fill="#334155" stroke="#0f172a" strokeWidth="1.4" transform="rotate(24 296 173)" />
              <rect x="355" y="140" width="22" height="10" rx="3" fill="#334155" stroke="#0f172a" strokeWidth="1.4" transform="rotate(24 366 145)" />
            </g>

            {/* ===== RIGHT / LOWER-RIGHT SHIP (GUEST — CRIMSON PIRATE) ===== */}
            <g>
              {/* Hull shadow in water */}
              <path
                d="M 332 438 L 448 456 L 835 288 L 892 146 L 826 158 L 732 208 L 325 385 Z"
                fill="rgba(3, 18, 36, 0.45)"
              />
              {/* Outer crimson hull */}
              <path
                d="M 326 418 L 438 446 L 822 276 L 882 130 L 818 148 L 725 198 L 318 370 Z"
                fill="url(#guestHull)"
                stroke="#0f172a"
                strokeWidth="3.5"
                strokeLinejoin="round"
              />
              {/* Inner oak planked deck */}
              <path
                d="M 352 406 L 442 428 L 802 264 L 855 152 L 806 164 L 720 212 L 348 374 Z"
                fill="url(#deckOak)"
                stroke="#5c3d1e"
                strokeWidth="2.4"
              />
              {/* Deck plank lines */}
              <g stroke="rgba(92, 61, 30, 0.35)" strokeWidth="1.4">
                <line x1="378" y1="395" x2="820" y2="195" />
                <line x1="402" y1="412" x2="832" y2="218" />
                <line x1="365" y1="382" x2="808" y2="178" />
              </g>
              {/* Red Stern Awning Roof (like reference photo!) */}
              <polygon
                points="358,395 452,356 502,388 415,432"
                fill="#b91c1c"
                stroke="#450a0a"
                strokeWidth="2.2"
              />
              <line x1="386" y1="412" x2="475" y2="372" stroke="#fca5a5" strokeWidth="1.4" opacity="0.6" />
              {/* Deck Cannons facing Host Ship */}
              <rect x="572" y="274" width="22" height="10" rx="3" fill="#334155" stroke="#0f172a" strokeWidth="1.4" transform="rotate(-155 583 279)" />
              <rect x="646" y="242" width="22" height="10" rx="3" fill="#334155" stroke="#0f172a" strokeWidth="1.4" transform="rotate(-155 657 247)" />
            </g>

            {/* ===== 3 WOODEN BOARDING PLANKS & GRAPPLING ROPES ===== */}
            {[
              { x1: 278, y1: 222, x2: 438, y2: 332 },
              { x1: 382, y1: 178, x2: 542, y2: 288 },
              { x1: 486, y1: 132, x2: 646, y2: 242 },
            ].map((br, idx) => (
              <g key={`plank-${idx}`}>
                {/* Grappling rope */}
                <line
                  x1={br.x1 - 12}
                  y1={br.y1 + 6}
                  x2={br.x2 - 12}
                  y2={br.y2 + 6}
                  stroke="#e5c799"
                  strokeWidth="2.2"
                  strokeDasharray="5 3"
                />
                {/* Wooden gangplank */}
                <line
                  x1={br.x1}
                  y1={br.y1}
                  x2={br.x2}
                  y2={br.y2}
                  stroke="#8b5a2b"
                  strokeWidth="16"
                  strokeLinecap="round"
                />
                <line
                  x1={br.x1}
                  y1={br.y1}
                  x2={br.x2}
                  y2={br.y2}
                  stroke="#c8965a"
                  strokeWidth="11"
                  strokeLinecap="round"
                />
              </g>
            ))}

            {/* ===== FIGHTER SPRITES (刀兵 Swordsmen & 槍兵 Musketeers) ===== */}
            {units.map((u) => {
              if (u.hp <= 0) return null;
              const isHost = u.side === 'host';
              const bodyFill = isHost ? '#2563eb' : '#dc2626';
              const hatFill = isHost ? '#0f172a' : '#450a0a';
              const trim = isHost ? '#facc15' : '#fda4af';
              const swingAngle = u.attackAnim > 0 ? u.facing * 42 : 0;

              return (
                <g key={u.id} transform={`translate(${u.x}, ${u.y})`}>
                  {/* Ground shadow */}
                  <ellipse cx="0" cy="8" rx="10" ry="4.5" fill="rgba(0,0,0,0.38)" />

                  {/* Torso */}
                  <ellipse cx="0" cy="1" rx="8" ry="9" fill={bodyFill} stroke="#0f172a" strokeWidth="1.5" />

                  {/* Head */}
                  <circle cx="0" cy="-10" r="5.5" fill="#f3c6a0" stroke="#0f172a" strokeWidth="1.2" />

                  {u.role === 'swordsman' ? (
                    /* 刀兵：海盜頭巾＋彎刀 Cutlass */
                    <g>
                      <path d="M -6 -12 Q 0 -17 6 -12 Z" fill={trim} stroke="#0f172a" strokeWidth="1" />
                      <g transform={`rotate(${swingAngle})`}>
                        <path
                          d={
                            u.facing >= 0
                              ? 'M 6 0 Q 17 -6 21 -14 L 18 -15 Q 14 -8 5 -3 Z'
                              : 'M -6 0 Q -17 -6 -21 -14 L -18 -15 Q -14 -8 -5 -3 Z'
                          }
                          fill="#e2e8f0"
                          stroke="#334155"
                          strokeWidth="1"
                        />
                      </g>
                    </g>
                  ) : (
                    /* 槍兵：三角帽＋燧發長槍 Flintlock Musket */
                    <g>
                      <path d="M -9 -12 Q 0 -20 9 -12 L 7 -10 L -7 -10 Z" fill={hatFill} stroke={trim} strokeWidth="1" />
                      <line
                        x1={u.facing >= 0 ? 2 : -2}
                        y1="-1"
                        x2={u.facing >= 0 ? 20 : -20}
                        y2="-4"
                        stroke="#78350f"
                        strokeWidth="3.2"
                        strokeLinecap="round"
                      />
                      <line
                        x1={u.facing >= 0 ? 10 : -10}
                        y1="-2.5"
                        x2={u.facing >= 0 ? 23 : -23}
                        y2="-4.6"
                        stroke="#cbd5e1"
                        strokeWidth="2"
                        strokeLinecap="round"
                      />
                      {u.attackAnim > 0 && (
                        <circle
                          cx={u.facing >= 0 ? 25 : -25}
                          cy="-5"
                          r="5"
                          fill="#fef08a"
                          opacity="0.9"
                        />
                      )}
                    </g>
                  )}

                  {/* Overhead mini HP bar */}
                  <rect x="-11" y="-23" width="22" height="3.8" rx="1.8" fill="rgba(15,23,42,0.85)" />
                  <rect
                    x="-11"
                    y="-23"
                    width={Math.max(1.5, 22 * (u.hp / u.maxHp))}
                    height="3.8"
                    rx="1.8"
                    fill={isHost ? '#4ade80' : '#f87171'}
                  />
                </g>
              );
            })}

            {/* ===== GLOWING MUSKET TRACERS (Matching Reference Photo!) ===== */}
            {tracers.map((t) => (
              <g key={t.id} filter="url(#tracerGlow)">
                <line
                  x1={t.x1}
                  y1={t.y1}
                  x2={t.x2}
                  y2={t.y2}
                  stroke={t.isVolley ? '#fb923c' : '#fde047'}
                  strokeWidth={t.isVolley ? 4.2 : 2.6}
                  strokeLinecap="round"
                />
                <line
                  x1={t.x1}
                  y1={t.y1}
                  x2={t.x2}
                  y2={t.y2}
                  stroke="#ffffff"
                  strokeWidth={t.isVolley ? 1.8 : 1.1}
                  strokeLinecap="round"
                />
                <circle cx={t.x2} cy={t.y2} r={t.isVolley ? 5.5 : 3.5} fill="#fef08a" />
              </g>
            ))}

            {/* ===== SWORD CLASH SLASH SPARKS ===== */}
            {slashes.map((s) => (
              <g key={s.id} transform={`translate(${s.x}, ${s.y})`}>
                <line x1="-9" y1="-9" x2="9" y2="9" stroke="#fef08a" strokeWidth="2.8" strokeLinecap="round" />
                <line x1="9" y1="-9" x2="-9" y2="9" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" />
              </g>
            ))}
          </svg>
        </div>

        {/* BOTTOM TACTICAL COMMAND BAR (3-Device Standard: Sticky, 48-52px buttons) */}
        <div className="setup-footer-row boarding-cmd-bar">
          <button
            type="button"
            className={`nautical-btn ${myStance === 'charge' ? 'active' : ''}`}
            style={{ flex: 1, minHeight: 52 }}
            onClick={() => handleSetStance('charge')}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Swords size={16} /> 刀兵全軍衝鋒
            </span>
            <span className="sub-hint">近戰傷害 +35%</span>
          </button>

          <button
            type="button"
            className={`nautical-btn ${myStance === 'hold' ? 'active' : ''}`}
            style={{ flex: 1, minHeight: 52 }}
            onClick={() => handleSetStance('hold')}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Shield size={16} /> 穩守甲板防禦
            </span>
            <span className="sub-hint">減傷 32%</span>
          </button>

          <button
            type="button"
            className={`nautical-btn ${myVolleyCd <= 0 ? 'fire-btn in-range' : 'reloading'}`}
            style={{ flex: 1.2, minWidth: 0, minHeight: 52 }}
            disabled={myVolleyCd > 0}
            onClick={handleVolleyClick}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Crosshair size={16} /> 槍兵火槍齊射
            </span>
            <span className="sub-hint">
              {myVolleyCd > 0 ? `裝填冷卻 ${myVolleyCd.toFixed(1)}s` : '全體槍兵集火！'}
            </span>
          </button>

          {!isGuest && (
            <button
              type="button"
              className={`nautical-btn ${speed2x ? 'active' : ''}`}
              style={{ minWidth: 64, minHeight: 52 }}
              onClick={() => setSpeed2x((v) => !v)}
              title="切換 2 倍速"
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <FastForward size={15} /> 2×
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
