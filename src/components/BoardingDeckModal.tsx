import React, { useEffect, useRef, useState } from 'react';
import { Crosshair, Shield, Swords } from 'lucide-react';
import { BoardingState } from '../game/types';

interface DeckUnit {
  id: number;
  team: 'player' | 'enemy';
  role: 'swordsman' | 'musketeer';
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  cooldown: number;
}

interface Tracer {
  id: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  ttl: number;
}

interface BoardingDeckModalProps {
  boarding: BoardingState;
  onComplete: (playerWon: boolean, remainingAttackerCrew: number, remainingDefenderCrew: number) => void;
}

type DeckStance = 'charge' | 'hold';

function createInitialUnits(boarding: BoardingState): DeckUnit[] {
  const units: DeckUnit[] = [];
  let id = 1;

  // Map crew + hull integrity into 6..18 visible deck fighters per side
  const pCount = Math.max(5, Math.min(16, Math.round(boarding.attackerCrew / 8)));
  const eCount = Math.max(5, Math.min(16, Math.round(boarding.defenderCrew / 8)));
  const pHpBase = 75 + boarding.attackerHullPct * 0.45;
  const eHpBase = 75 + boarding.defenderHullPct * 0.45;

  const spawnTeam = (team: 'player' | 'enemy', count: number, hpBase: number) => {
    const musketeers = Math.max(2, Math.round(count * 0.35));
    const swordsmen = count - musketeers;

    for (let i = 0; i < swordsmen; i++) {
      const row = (i + 0.5) / swordsmen;
      units.push({
        id: id++,
        team,
        role: 'swordsman',
        x: team === 'player' ? 125 + Math.random() * 28 : 475 - Math.random() * 28,
        y: 38 + row * 184,
        hp: hpBase * 1.15,
        maxHp: hpBase * 1.15,
        cooldown: Math.random() * 0.5,
      });
    }
    for (let i = 0; i < musketeers; i++) {
      const row = (i + 0.5) / musketeers;
      units.push({
        id: id++,
        team,
        role: 'musketeer',
        x: team === 'player' ? 58 + Math.random() * 20 : 542 - Math.random() * 20,
        y: 44 + row * 172,
        hp: hpBase * 0.85,
        maxHp: hpBase * 0.85,
        cooldown: 0.4 + Math.random() * 0.8,
      });
    }
  };

  spawnTeam('player', pCount, pHpBase);
  spawnTeam('enemy', eCount, eHpBase);
  return units;
}

export const BoardingDeckModal: React.FC<BoardingDeckModalProps> = ({ boarding, onComplete }) => {
  const [units, setUnits] = useState<DeckUnit[]>(() => createInitialUnits(boarding));
  const [tracers, setTracers] = useState<Tracer[]>([]);
  const [stance, setStance] = useState<DeckStance>('charge');
  const [volleyCooldown, setVolleyCooldown] = useState(0);

  const unitsRef = useRef(units);
  const tracersRef = useRef<Tracer[]>([]);
  const stanceRef = useRef<DeckStance>(stance);
  const finishedRef = useRef(false);
  const initialCountsRef = useRef({
    p: units.filter((u) => u.team === 'player').length,
    e: units.filter((u) => u.team === 'enemy').length,
  });
  const nextTracerId = useRef(1);

  useEffect(() => {
    stanceRef.current = stance;
  }, [stance]);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();

    const tick = (now: number) => {
      if (finishedRef.current) return;
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;

      setVolleyCooldown((c) => Math.max(0, c - dt));

      const list = unitsRef.current.map((u) => ({ ...u }));
      const newTracers = tracersRef.current
        .map((t) => ({ ...t, ttl: t.ttl - dt }))
        .filter((t) => t.ttl > 0);

      const aliveP = list.filter((u) => u.team === 'player' && u.hp > 0);
      const aliveE = list.filter((u) => u.team === 'enemy' && u.hp > 0);

      if (aliveP.length === 0 || aliveE.length === 0) {
        finishedRef.current = true;
        const playerWon = aliveP.length > 0;
        const remP = Math.round(
          (aliveP.length / Math.max(1, initialCountsRef.current.p)) * boarding.attackerCrew
        );
        const remE = Math.round(
          (aliveE.length / Math.max(1, initialCountsRef.current.e)) * boarding.defenderCrew
        );
        onComplete(playerWon, remP, remE);
        return;
      }

      const pStance = stanceRef.current;

      for (const u of list) {
        if (u.hp <= 0) continue;
        u.cooldown = Math.max(0, u.cooldown - dt);
        const enemies = u.team === 'player' ? aliveE : aliveP;
        if (enemies.length === 0) continue;

        // Find nearest opposing fighter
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
        const range = isSword ? 22 : 210;

        if (bestDist > range) {
          const baseSpeed = isSword ? 62 : 26;
          const speed =
            u.team === 'player' && pStance === 'charge'
              ? baseSpeed * 1.25
              : u.team === 'player' && pStance === 'hold'
                ? baseSpeed * 0.55
                : baseSpeed;
          const dx = (nearest.x - u.x) / bestDist;
          const dy = (nearest.y - u.y) / bestDist;
          u.x = Math.max(30, Math.min(570, u.x + dx * speed * dt));
          u.y = Math.max(24, Math.min(236, u.y + dy * speed * dt));
        } else if (u.cooldown <= 0) {
          let dmg = isSword ? 22 + Math.random() * 10 : 18 + Math.random() * 9;
          if (u.team === 'player' && pStance === 'charge' && isSword) dmg *= 1.35;
          if (u.team === 'enemy' && pStance === 'hold') dmg *= 0.68;

          const targetObj = list.find((t) => t.id === nearest.id);
          if (targetObj) {
            targetObj.hp -= dmg;
          }
          u.cooldown = isSword ? 0.65 + Math.random() * 0.25 : 1.55 + Math.random() * 0.45;
          if (!isSword) {
            newTracers.push({
              id: nextTracerId.current++,
              x1: u.x,
              y1: u.y,
              x2: nearest.x,
              y2: nearest.y,
              ttl: 0.16,
            });
          }
        }
      }

      unitsRef.current = list;
      tracersRef.current = newTracers;
      setUnits(list);
      setTracers(newTracers);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [boarding.attackerCrew, boarding.defenderCrew, onComplete]);

  const handleMusketVolley = () => {
    if (volleyCooldown > 0 || finishedRef.current) return;
    setVolleyCooldown(3.2);

    const list = unitsRef.current.map((u) => ({ ...u }));
    const enemies = list.filter((u) => u.team === 'enemy' && u.hp > 0);
    const musketeers = list.filter(
      (u) => u.team === 'player' && u.role === 'musketeer' && u.hp > 0
    );
    const added: Tracer[] = [];

    for (const m of musketeers) {
      if (enemies.length === 0) break;
      const t = enemies[Math.floor(Math.random() * enemies.length)];
      t.hp -= 34;
      added.push({
        id: nextTracerId.current++,
        x1: m.x,
        y1: m.y,
        x2: t.x,
        y2: t.y,
        ttl: 0.24,
      });
    }
    unitsRef.current = list;
    tracersRef.current = [...tracersRef.current, ...added];
    setUnits(list);
    setTracers(tracersRef.current);
  };

  const pAlive = units.filter((u) => u.team === 'player' && u.hp > 0).length;
  const eAlive = units.filter((u) => u.team === 'enemy' && u.hp > 0).length;

  return (
    <div className="modal-backdrop">
      <div className="modal-card" style={{ maxWidth: 660 }} role="dialog" aria-modal="true" aria-label="登船甲板戰">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 8,
          }}
        >
          <h2 className="modal-title" style={{ margin: 0, fontSize: 20 }}>
            <Swords size={22} /> 登船甲板白刃戰
          </h2>
          <span style={{ fontSize: 12, color: '#fde047', fontWeight: 700 }}>
            預估勝率 {boarding.winChancePct}%
          </span>
        </div>

        <div className="boarding-vs-grid" style={{ marginBottom: 8 }}>
          <div className="boarding-side">
            <strong style={{ color: '#7dd3fc' }}>{boarding.attackerName}</strong>
            <span>
              戰力存活：{pAlive} 小隊（{boarding.attackerClassLabel} · 船體 {boarding.attackerHullPct}%）
            </span>
          </div>
          <div style={{ fontWeight: 900, color: '#f0c96e' }}>VS</div>
          <div className="boarding-side boarding-side-right">
            <strong style={{ color: '#fca5a5' }}>{boarding.defenderName}</strong>
            <span>
              戰力存活：{eAlive} 小隊（{boarding.defenderClassLabel} · 船體 {boarding.defenderHullPct}%）
            </span>
          </div>
        </div>

        {/* Wooden Ship Deck Battlefield */}
        <svg
          viewBox="0 0 600 260"
          style={{
            width: '100%',
            height: 'auto',
            borderRadius: 14,
            border: '2px solid rgba(240, 201, 110, 0.55)',
            background: '#6e472b',
            display: 'block',
          }}
        >
          {/* Wooden deck planks */}
          {[32, 64, 96, 128, 160, 192, 224].map((y) => (
            <line key={y} x1="0" y1={y} x2="600" y2={y} stroke="rgba(40,22,10,0.35)" strokeWidth="2" />
          ))}
          {/* Grappling bridge planks in center */}
          <rect x="280" y="0" width="40" height="260" fill="rgba(14, 52, 84, 0.72)" />
          {[55, 130, 205].map((y) => (
            <rect key={`br-${y}`} x="272" y={y - 16} width="56" height="32" rx="4" fill="#a87d51" stroke="#4a311d" strokeWidth="2" />
          ))}

          {/* Musket shot tracers */}
          {tracers.map((t) => (
            <line
              key={t.id}
              x1={t.x1}
              y1={t.y1}
              x2={t.x2}
              y2={t.y2}
              stroke="#fde047"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
          ))}

          {/* Fighters: Circles = Swordsmen, Squares = Musketeers */}
          {units.map((u) => {
            if (u.hp <= 0) return null;
            const fill = u.team === 'player' ? '#38bdf8' : '#f87171';
            const stroke = u.role === 'swordsman' ? '#fef08a' : '#ffffff';
            return (
              <g key={u.id} transform={`translate(${u.x}, ${u.y})`}>
                {u.role === 'swordsman' ? (
                  <circle r="8.5" fill={fill} stroke={stroke} strokeWidth="2" />
                ) : (
                  <rect x="-7.5" y="-7.5" width="15" height="15" rx="3" fill={fill} stroke={stroke} strokeWidth="2" />
                )}
                <rect x="-8" y="-13" width="16" height="3" fill="rgba(0,0,0,0.5)" />
                <rect
                  x="-8"
                  y="-13"
                  width={Math.max(1, 16 * (u.hp / u.maxHp))}
                  height="3"
                  fill={u.team === 'player' ? '#4ade80' : '#fb7185'}
                />
              </g>
            );
          })}
        </svg>

        {/* Live Deck Tactical Orders */}
        <div className="option-grid" style={{ marginTop: 12 }}>
          <button
            type="button"
            className={`nautical-btn ${stance === 'charge' ? 'active' : ''}`}
            onClick={() => setStance('charge')}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Swords size={15} /> 全軍衝鋒
            </span>
            <span className="sub-hint">劍士近戰傷害 +35%</span>
          </button>
          <button
            type="button"
            className={`nautical-btn ${stance === 'hold' ? 'active' : ''}`}
            onClick={() => setStance('hold')}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Shield size={15} /> 穩守甲板
            </span>
            <span className="sub-hint">承受傷害降低 32%</span>
          </button>
          <button
            type="button"
            className={`nautical-btn ${volleyCooldown <= 0 ? 'fire-btn in-range' : 'reloading'}`}
            style={{ minWidth: 0, minHeight: 46 }}
            disabled={volleyCooldown > 0}
            onClick={handleMusketVolley}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Crosshair size={15} /> 火槍齊射
            </span>
            <span className="sub-hint">
              {volleyCooldown > 0 ? `冷卻 ${volleyCooldown.toFixed(1)}s` : '全體火槍手集火！'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
