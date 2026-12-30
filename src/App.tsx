import { useEffect, useRef, useState } from 'react';
import {
  Anchor,
  ArrowLeftRight,
  Bomb,
  Camera,
  Compass,
  Crosshair,
  FastForward,
  Flag,
  Flame,
  FolderOpen,
  LogOut,
  Map as MapIcon,
  Pause,
  Play,
  RotateCcw,
  Settings2,
  Shield,
  Swords,
  Users,
  Volume2,
  VolumeX,
  Waves,
  Wifi,
  Wind,
  X,
} from 'lucide-react';
import { NavalBattleEngine } from './game/engine';
import {
  NetConnectionStatus,
  NetMatchConfig,
  NetPacket,
  NetRole,
  OnlineMultiplayerManager,
} from './game/multiplayer';
import {
  Difficulty,
  FLEET_MODES,
  FleetModeId,
  HudSnapshot,
  MinimapShipDot,
  SEA_STATE_PRESETS,
  SHIP_CLASS_SPECS,
  SeaStateId,
  ShipClassId,
  WingmanOrder,
} from './game/types';
import { CampaignState } from './campaign/types';
import { ADMIRAL_LIST, ADMIRAL_PROFILES, AdmiralId } from './campaign/admirals';
import { BUILTIN_SCENARIOS, CampaignScenario } from './campaign/scenarios';
import {
  applyBattleResult,
  buildBattleContext,
  createInitialCampaign,
  hasSavedCampaign,
  loadCampaignFromStorage,
  mergeFleets,
  orderFleetMove,
  orderFleetReturnToPort,
  orderFleetSiegePort,
  retreatFromEncounter,
  saveCampaignToStorage,
  splitFleet,
  stepCampaign,
} from './campaign/simulation';
import { StrategicMapView } from './components/StrategicMapView';
import { BoardingDeckModal } from './components/BoardingDeckModal';
import { ScenarioEditorModal } from './components/ScenarioEditorModal';
import { OnlineLobbyModal } from './components/OnlineLobbyModal';

function NauticalCompassRose({
  headingDeg,
  windDirDeg,
  currentDirDeg,
}: {
  headingDeg: number;
  windDirDeg: number;
  currentDirDeg: number;
}) {
  return (
    <svg width="78" height="78" viewBox="0 0 100 100" aria-label="羅盤與風向洋流儀">
      <circle
        cx="50"
        cy="50"
        r="46"
        fill="rgba(5, 20, 34, 0.85)"
        stroke="rgba(240, 201, 110, 0.55)"
        strokeWidth="2"
      />
      <circle cx="50" cy="50" r="34" fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="1" />
      <text x="50" y="15" textAnchor="middle" fill="#f0c96e" fontSize="11" fontWeight="800">
        N
      </text>
      <text x="88" y="54" textAnchor="middle" fill="#94a3b8" fontSize="10" fontWeight="700">
        E
      </text>
      <text x="50" y="93" textAnchor="middle" fill="#94a3b8" fontSize="10" fontWeight="700">
        S
      </text>
      <text x="12" y="54" textAnchor="middle" fill="#94a3b8" fontSize="10" fontWeight="700">
        W
      </text>

      {/* Ocean Current Arrow (Teal) */}
      <g transform={`rotate(${currentDirDeg} 50 50)`}>
        <line x1="50" y1="74" x2="50" y2="24" stroke="#2dd4bf" strokeWidth="2.5" strokeDasharray="4 3" />
        <polygon points="50,16 44,27 56,27" fill="#2dd4bf" />
      </g>

      {/* True Wind Arrow (Sky Cyan) */}
      <g transform={`rotate(${windDirDeg} 50 50)`}>
        <line x1="50" y1="78" x2="50" y2="22" stroke="#38bdf8" strokeWidth="3.2" />
        <polygon points="50,13 43,26 57,26" fill="#38bdf8" />
      </g>

      {/* Ship Heading Silhouette (Gold) */}
      <g transform={`rotate(${headingDeg} 50 50)`}>
        <polygon points="50,27 57,56 50,66 43,56" fill="#f0c96e" stroke="#0b1e2e" strokeWidth="1.5" />
      </g>
    </svg>
  );
}

function TacticalMinimap({
  ships,
  windDirDeg,
}: {
  ships: MinimapShipDot[];
  windDirDeg: number;
}) {
  const scale = 0.13; // Maps +-320m into ~84px
  return (
    <div className="glass-panel tactical-minimap" aria-label="戰術小地圖">
      <svg width="88" height="88" viewBox="-50 -50 100 100">
        <circle cx="0" cy="0" r="46" fill="rgba(5, 22, 38, 0.85)" stroke="rgba(240, 201, 110, 0.45)" strokeWidth="1.5" />
        <circle cx="0" cy="0" r="24" fill="none" stroke="rgba(255,255,255,0.1)" strokeDasharray="3 3" />
        <g transform={`rotate(${windDirDeg})`} opacity="0.45">
          <line x1="0" y1="36" x2="0" y2="-34" stroke="#38bdf8" strokeWidth="1.5" />
          <polygon points="0,-40 -4,-31 4,-31" fill="#38bdf8" />
        </g>
        {ships.map((s) => {
          if (s.sinking) return null;
          const mx = Math.max(-40, Math.min(40, s.x * scale));
          const mz = Math.max(-40, Math.min(40, s.z * scale));
          const fill = s.team === 'player' ? (s.isActive ? '#facc15' : '#38bdf8') : '#f87171';
          return (
            <g key={s.uid} transform={`translate(${mx}, ${mz}) rotate(${s.headingDeg})`}>
              <polygon points="0,-6 4,4 0,2 -4,4" fill={fill} stroke="#071e30" strokeWidth="0.8" />
              {s.isFlagship && <circle cx="0" cy="0" r="7" fill="none" stroke="#facc15" strokeWidth="1.1" />}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

const SAIL_STEPS = [
  { label: '收帆', val: 0 },
  { label: '戰帆', val: 0.33 },
  { label: '半帆', val: 0.66 },
  { label: '滿帆', val: 1.0 },
];

const DIFFICULTY_OPTIONS: { id: Difficulty; label: string; desc: string }[] = [
  { id: 'novice', label: '見習水手', desc: '敵艦節奏較慢' },
  { id: 'veteran', label: '資深船長', desc: '標準戰術對決' },
  { id: 'admiral', label: '傳奇提督', desc: '善用搶風與鏈彈' },
];

const SHIP_CLASS_LIST: ShipClassId[] = ['small', 'medium', 'large'];
const FLEET_MODE_LIST: FleetModeId[] = ['1v1', '2v2', '2v1', '1v2'];
const WINGMAN_ORDER_OPTIONS: { id: WingmanOrder; label: string }[] = [
  { id: 'engage', label: '自由交戰' },
  { id: 'follow', label: '跟隨旗艦' },
  { id: 'hold_fire', label: '停火省彈' },
  { id: 'board_target', label: '全速登船' },
];

export default function App() {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<NavalBattleEngine | null>(null);
  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [appMode, setAppMode] = useState<'quick' | 'campaign_map' | 'campaign_battle'>('quick');
  const [campaign, setCampaign] = useState<CampaignState | null>(null);
  const [hasSave, setHasSave] = useState<boolean>(() => hasSavedCampaign());
  const [seaState, setSeaState] = useState<SeaStateId>('tradeWinds');
  const [difficulty, setDifficulty] = useState<Difficulty>('veteran');
  const [fleetMode, setFleetMode] = useState<FleetModeId>('1v1');
  const [playerClass, setPlayerClass] = useState<ShipClassId>('medium');
  const [enemyClass, setEnemyClass] = useState<ShipClassId>('medium');
  const [selectedScenarioIdx, setSelectedScenarioIdx] = useState(0);
  const [selectedAdmiral, setSelectedAdmiral] = useState<AdmiralId>('blackbeard');
  const [showEditor, setShowEditor] = useState(false);
  const [showOnlineLobby, setShowOnlineLobby] = useState(false);
  const [netRole, setNetRole] = useState<NetRole>('offline');
  const [netStatus, setNetStatus] = useState<NetConnectionStatus>('idle');
  const [netRoomCode, setNetRoomCode] = useState('');
  const [netError, setNetError] = useState('');
  const [initialJoinCode, setInitialJoinCode] = useState<string | undefined>(undefined);
  const [boardingSyncPacket, setBoardingSyncPacket] = useState<
    Extract<NetPacket, { kind: 'boarding_sync' }> | null
  >(null);
  const [boardingOrderPacket, setBoardingOrderPacket] = useState<{
    seq: number;
    stance?: 'charge' | 'hold';
    volley?: boolean;
  } | null>(null);
  const boardingOrderSeqRef = useRef(1);
  const netRef = useRef<OnlineMultiplayerManager | null>(null);
  const lastOnlineConfigRef = useRef<NetMatchConfig | null>(null);
  const [muted, setMuted] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [isOffline, setIsOffline] = useState(!navigator.onLine);

  // Strategic Campaign real-time loop
  useEffect(() => {
    if (appMode !== 'campaign_map') return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.08, (now - last) / 1000);
      last = now;
      setCampaign((prev) => (prev ? stepCampaign(prev, dt) : prev));
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [appMode]);

  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    if (!hostRef.current) return;
    const engine = new NavalBattleEngine(hostRef.current, (snapshot) => {
      setHud(snapshot);
    });
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Initialize WebRTC P2P Online Multiplayer Manager & check ?join=XXXX deep link for iPad
  useEffect(() => {
    const mgr = new OnlineMultiplayerManager(
      (st, code, err) => {
        setNetStatus(st);
        setNetRoomCode(code);
        setNetRole(mgr.role);
        setNetError(err ?? '');
      },
      (packet: NetPacket) => {
        if (packet.kind === 'match_start') {
          setShowOnlineLobby(false);
          setShowSettings(false);
          setAppMode('quick');
          engineRef.current?.startOnlineGuestBattle(
            packet.config,
            packet.windDirRad,
            packet.currentDirRad,
            (out) => mgr.send(out)
          );
          return;
        }
        if (packet.kind === 'boarding_sync') {
          setBoardingSyncPacket(packet);
          return;
        }
        if (packet.kind === 'boarding_order') {
          setBoardingOrderPacket({
            seq: boardingOrderSeqRef.current++,
            stance: packet.stance,
            volley: packet.volley,
          });
          return;
        }
        if (packet.kind === 'boarding_start') {
          setBoardingSyncPacket(null);
          setBoardingOrderPacket(null);
        }
        if (packet.kind === 'rematch_request' && mgr.role === 'host' && lastOnlineConfigRef.current) {
          engineRef.current?.startOnlineHostBattle(lastOnlineConfigRef.current, (out) => mgr.send(out));
          return;
        }
        engineRef.current?.receiveNetPacket(packet);
      }
    );
    netRef.current = mgr;

    // Auto-open & join if opened from an iPad invite link (?join=1234)
    const params = new URLSearchParams(window.location.search);
    const joinParam = params.get('join');
    if (joinParam && /^\d{4,6}$/.test(joinParam)) {
      setInitialJoinCode(joinParam);
      setShowOnlineLobby(true);
      mgr.joinRoom(joinParam);
    }

    return () => {
      mgr.disconnect();
      netRef.current = null;
    };
  }, []);

  const handleStart = () => {
    setShowSettings(false);
    setAppMode('quick');
    if (hud?.netRole === 'host' && netRef.current?.isConnected() && lastOnlineConfigRef.current) {
      engineRef.current?.startOnlineHostBattle(lastOnlineConfigRef.current, (out) =>
        netRef.current?.send(out)
      );
      return;
    }
    if (hud?.netRole === 'guest' && netRef.current?.isConnected()) {
      netRef.current.send({ kind: 'rematch_request' });
      return;
    }
    engineRef.current?.startBattle(seaState, difficulty, fleetMode, playerClass, enemyClass);
  };

  const handleStartOnlineHost = (cfg: NetMatchConfig) => {
    const mgr = netRef.current;
    if (!mgr || !mgr.isConnected()) return;
    lastOnlineConfigRef.current = cfg;
    setShowOnlineLobby(false);
    setShowSettings(false);
    setAppMode('quick');
    engineRef.current?.startOnlineHostBattle(cfg, (out) => mgr.send(out));
  };

  const handleStartCampaign = (customScenario?: CampaignScenario) => {
    setShowSettings(false);
    setShowEditor(false);
    const scen = customScenario ?? BUILTIN_SCENARIOS[selectedScenarioIdx] ?? BUILTIN_SCENARIOS[0];
    const fresh = createInitialCampaign(
      difficulty,
      customScenario ? customScenario.defaultSeaState : seaState,
      true,
      scen,
      customScenario ? customScenario.defaultAdmiral : selectedAdmiral
    );
    setCampaign(fresh);
    setAppMode('campaign_map');
  };

  const handleLoadCampaign = () => {
    const loaded = loadCampaignFromStorage();
    if (loaded) {
      setCampaign(loaded);
      setShowSettings(false);
      setAppMode('campaign_map');
    }
  };

  const handleEngageEncounter = () => {
    if (!campaign) return;
    const ctx = buildBattleContext(campaign);
    if (!ctx) return;
    setAppMode('campaign_battle');
    engineRef.current?.startFromBattleContext(ctx);
  };

  const handleReturnToStrategicMap = (overrideOutcome?: 'retreat') => {
    if (!campaign) return;
    const result = engineRef.current?.exportBattleResult(overrideOutcome);
    if (result) {
      const updated = applyBattleResult(campaign, result);
      setCampaign(updated);
      setHasSave(hasSavedCampaign());
    }
    setAppMode('campaign_map');
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    engineRef.current?.audio.setMuted(next);
  };

  const handleSeaStateChange = (id: SeaStateId) => {
    setSeaState(id);
    engineRef.current?.setSeaState(id);
  };

  const handleDifficultyChange = (d: Difficulty) => {
    setDifficulty(d);
    engineRef.current?.setDifficulty(d);
  };

  const handleFleetModeChange = (mode: FleetModeId) => {
    setFleetMode(mode);
    engineRef.current?.previewSetup(mode, playerClass, enemyClass);
  };

  const handlePlayerClassChange = (cls: ShipClassId) => {
    setPlayerClass(cls);
    engineRef.current?.previewSetup(fleetMode, cls, enemyClass);
  };

  const handleEnemyClassChange = (cls: ShipClassId) => {
    setEnemyClass(cls);
    engineRef.current?.previewSetup(fleetMode, playerClass, cls);
  };

  const effClass =
    !hud
      ? 'sail-badge-mid'
      : hud.player.windEfficiency < 0.25
        ? 'sail-badge-warn'
        : hud.player.windEfficiency >= 0.8
          ? 'sail-badge-good'
          : 'sail-badge-mid';

  const accuracy =
    hud && hud.playerShotsFired > 0
      ? Math.round((hud.playerHits / hud.playerShotsFired) * 100)
      : 0;

  const canSwitchShip =
    hud && hud.playerShips.length > 1 && hud.playerShips.filter((s) => !s.sinking).length > 1;

  return (
    <div className="app-shell">
      <div ref={hostRef} className="canvas-host" />

      {isOffline && <div className="offline-banner">離線模式 — 本地海戰模擬運作中</div>}

      {/* STRATEGIC CAMPAIGN MAP OVERLAY (P0-1) */}
      {appMode === 'campaign_map' && campaign && (
        <StrategicMapView
          campaign={campaign}
          hasSave={hasSave}
          onSelectFleet={(fid) =>
            setCampaign((prev) => (prev ? { ...prev, selectedFleetId: fid } : prev))
          }
          onOrderMove={(fid, x, y) =>
            setCampaign((prev) => (prev ? orderFleetMove(prev, fid, x, y) : prev))
          }
          onOrderReturnPort={(fid, pid) =>
            setCampaign((prev) => (prev ? orderFleetReturnToPort(prev, fid, pid) : prev))
          }
          onOrderSiegePort={(fid, pid) =>
            setCampaign((prev) => (prev ? orderFleetSiegePort(prev, fid, pid) : prev))
          }
          onSplitFleet={(fid) => setCampaign((prev) => (prev ? splitFleet(prev, fid) : prev))}
          onMergeFleets={(a, b) => setCampaign((prev) => (prev ? mergeFleets(prev, a, b) : prev))}
          onSetTimeScale={(scale) =>
            setCampaign((prev) => (prev ? { ...prev, timeScale: scale } : prev))
          }
          onEngageEncounter={handleEngageEncounter}
          onRetreatEncounter={() =>
            setCampaign((prev) => (prev ? retreatFromEncounter(prev) : prev))
          }
          onSave={() => {
            if (campaign && saveCampaignToStorage(campaign)) setHasSave(true);
          }}
          onLoad={handleLoadCampaign}
          onRestartCampaign={handleStartCampaign}
          onExitToMenu={() => setAppMode('quick')}
        />
      )}

      {hud && appMode !== 'campaign_map' && (
        <div className="hud-layer">
          {/* TOP BAR */}
          <div className="hud-top">
            {/* Fleet Telemetry (Clickable to switch between player ships!) */}
            <div className="glass-panel ships-status">
              {hud.playerShips.map((ship, idx) => {
                const isActive = idx === hud.activePlayerIndex;
                const hullPct = Math.round((ship.hullHp / ship.maxHullHp) * 100);
                const sailPct = Math.round((ship.sailHp / ship.maxSailHp) * 100);
                const clickable = hud.playerShips.length > 1 && !ship.sinking;
                return (
                  <div
                    key={ship.uid}
                    className={`ship-card ${isActive ? 'ship-card-active' : ''} ${
                      clickable ? 'ship-card-clickable' : ''
                    } ${ship.sinking ? 'ship-card-sunk' : ''}`}
                    onClick={() => clickable && engineRef.current?.switchPlayerShip(idx)}
                    role={clickable ? 'button' : undefined}
                    title={clickable ? '點擊切換指揮此戰艦' : undefined}
                  >
                    <div className="ship-header">
                      <span className="ship-tag-player">
                        {ship.isFlagship ? '👑 ' : ''}
                        {ship.name}
                        {hud.playerShips.length > 1 && !ship.sinking && (
                          <span className={`ship-pill ${isActive ? '' : 'ship-pill-ai'}`}>
                            {isActive ? '操控中' : 'AI 僚艦'}
                          </span>
                        )}
                      </span>
                      <span>
                        {ship.hullHp}/{ship.maxHullHp} · <Users size={11} style={{ verticalAlign: '-1px' }} /> {ship.crew}
                      </span>
                    </div>
                    <div className="stat-row">
                      <span>{ship.classLabel}船體</span>
                      <div className="bar-track">
                        <div className="bar-fill bar-hull-player" style={{ width: `${hullPct}%` }} />
                      </div>
                    </div>
                    <div className="stat-row">
                      <span>風帆</span>
                      <div className="bar-track">
                        <div className="bar-fill bar-sail" style={{ width: `${sailPct}%` }} />
                      </div>
                    </div>
                    {ship.flooding > 0 && (
                      <div className="stat-row">
                        <span>進水</span>
                        <div className="bar-track">
                          <div className="bar-fill bar-flood" style={{ width: `${ship.flooding}%` }} />
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              {hud.enemyShips.map((ship) => {
                const hullPct = Math.round((ship.hullHp / ship.maxHullHp) * 100);
                const sailPct = Math.round((ship.sailHp / ship.maxSailHp) * 100);
                return (
                  <div
                    key={ship.uid}
                    className={`ship-card ${ship.sinking ? 'ship-card-sunk' : ''}`}
                  >
                    <div className="ship-header">
                      <span className="ship-tag-enemy">
                        {ship.isFlagship ? '👑 ' : ''}
                        {ship.name}
                      </span>
                      <span>
                        {ship.hullHp}/{ship.maxHullHp} · <Users size={11} style={{ verticalAlign: '-1px' }} /> {ship.crew}
                      </span>
                    </div>
                    <div className="stat-row">
                      <span>{ship.classLabel}船體</span>
                      <div className="bar-track">
                        <div className="bar-fill bar-hull-enemy" style={{ width: `${hullPct}%` }} />
                      </div>
                    </div>
                    <div className="stat-row">
                      <span>風帆</span>
                      <div className="bar-track">
                        <div className="bar-fill bar-sail" style={{ width: `${sailPct}%` }} />
                      </div>
                    </div>
                  </div>
                );
              })}

              <div className="meta-strip">
                <span>最近敵距 {hud.distanceMeters}m</span>
                <span>航速 {hud.player.speedKnots} 節</span>
              </div>
            </div>

            {/* Compass & Quick Actions */}
            <div className="hud-top-right">
              <div className="top-actions">
                {hud.netRole !== 'offline' && (
                  <div
                    className="icon-btn"
                    style={{
                      padding: '0 10px',
                      fontSize: 11,
                      fontWeight: 800,
                      color: netStatus === 'connected' ? '#86efac' : '#fca5a5',
                      borderColor: netStatus === 'connected' ? 'rgba(74,222,128,0.55)' : 'rgba(248,113,113,0.6)',
                      gap: 5,
                    }}
                  >
                    <Wifi size={14} />
                    <span>
                      {netStatus === 'connected'
                        ? `線上對戰(${hud.netRole === 'host' ? '房主' : 'iPad'}) #${netRoomCode}`
                        : '連線中斷'}
                    </span>
                  </div>
                )}
                {hud.phase === 'playing' && hud.netRole === 'offline' && (
                  <>
                    <button
                      type="button"
                      className={`icon-btn ${hud.tacticalTimeScale === 0 ? 'active' : ''}`}
                      aria-label={hud.tacticalTimeScale === 0 ? '繼續' : '暫停'}
                      title="戰術暫停 / 繼續 (P)"
                      onClick={() =>
                        engineRef.current?.setTacticalTimeScale(
                          hud.tacticalTimeScale === 0 ? 1 : 0
                        )
                      }
                    >
                      {hud.tacticalTimeScale === 0 ? <Play size={18} /> : <Pause size={18} />}
                    </button>
                    <button
                      type="button"
                      className={`icon-btn ${hud.tacticalTimeScale === 2 ? 'active' : ''}`}
                      aria-label="2倍速"
                      title="切換 1× / 2× 倍速"
                      onClick={() =>
                        engineRef.current?.setTacticalTimeScale(
                          hud.tacticalTimeScale === 2 ? 1 : 2
                        )
                      }
                    >
                      <FastForward size={18} />
                    </button>
                  </>
                )}
                {hud.isCampaignBattle && hud.retreatAllowed && hud.phase === 'playing' && (
                  <button
                    type="button"
                    className="icon-btn"
                    title="撤退回戰略海圖"
                    onClick={() => handleReturnToStrategicMap('retreat')}
                  >
                    <LogOut size={18} />
                  </button>
                )}
                {canSwitchShip && hud.phase === 'playing' && (
                  <button
                    type="button"
                    className="icon-btn switch-ship-btn"
                    aria-label="切換操控戰艦"
                    title="切換操控戰艦 (Tab)"
                    onClick={() => engineRef.current?.switchPlayerShip()}
                  >
                    <ArrowLeftRight size={17} />
                    <span>切換戰艦</span>
                  </button>
                )}
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="切換視角"
                  title="切換視角 (C)"
                  onClick={() => engineRef.current?.cycleCameraMode()}
                >
                  <Camera size={20} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="靜音切換"
                  title="靜音切換"
                  onClick={toggleMute}
                >
                  {muted ? <VolumeX size={20} /> : <Volume2 size={20} />}
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="海象與艦隊設定"
                  title="海象與艦隊設定"
                  onClick={() => setShowSettings((v) => !v)}
                >
                  <Settings2 size={20} />
                </button>
              </div>

              <div className="glass-panel compass-panel">
                <NauticalCompassRose
                  headingDeg={hud.player.headingDeg}
                  windDirDeg={hud.windDirDeg}
                  currentDirDeg={hud.currentDirDeg}
                />
                <div className="compass-metrics">
                  <div className="metric-line">
                    <span className="metric-label">
                      <Wind size={13} color="#38bdf8" />
                      風速
                    </span>
                    <span className="metric-val" style={{ color: '#7dd3fc' }}>
                      {hud.windSpeedKnots} kt
                    </span>
                  </div>
                  <div className="metric-line">
                    <span className="metric-label">
                      <Waves size={13} color="#2dd4bf" />
                      洋流
                    </span>
                    <span className="metric-val" style={{ color: '#5eead4' }}>
                      {hud.currentSpeedKnots} kt
                    </span>
                  </div>
                  <div className="metric-line">
                    <span className="metric-label">
                      <Compass size={13} color="#f0c96e" />
                      航向
                    </span>
                    <span className="metric-val">{hud.player.headingDeg}°</span>
                  </div>
                  <div className={`sail-badge ${effClass}`}>
                    {hud.player.pointOfSail} {Math.max(0, Math.round(hud.player.windEfficiency * 100))}%
                  </div>
                </div>
              </div>

              {hud.phase === 'playing' && (
                <TacticalMinimap ships={hud.minimapShips} windDirDeg={hud.windDirDeg} />
              )}
            </div>
          </div>

          {/* CENTER COMBAT EVENTS + BOARDING ACTION */}
          <div className="event-feed">
            {hud.events.slice(0, 2).map((ev) => (
              <div
                key={ev.id}
                className={`event-pill ${
                  ev.tone === 'hit'
                    ? 'event-pill-hit'
                    : ev.tone === 'danger'
                      ? 'event-pill-danger'
                      : ''
                }`}
              >
                {ev.text}
              </div>
            ))}

            {/* Proximity Boarding Button */}
            {hud.phase === 'playing' && hud.boardingCandidate && !hud.boarding && (
              <div className="boarding-cta-wrap" style={{ marginTop: 6 }}>
                <button
                  type="button"
                  className="boarding-cta-btn"
                  onClick={() => engineRef.current?.initiateBoarding()}
                >
                  <Swords size={20} />
                  <span>
                    登船作戰：{hud.boardingCandidate.targetName}（勝率{' '}
                    {hud.boardingCandidate.winChancePct}%）
                  </span>
                  <span style={{ fontSize: 11, opacity: 0.88 }}>[B]</span>
                </button>
              </div>
            )}

            {/* Live Boarding Melee handled by interactive BoardingDeckModal (P1-5) */}
          </div>

          {/* BOTTOM CONTROLS (Desktop + iPhone/iPad Touch) */}
          {hud.phase === 'playing' && (
            <div className="hud-bottom">
              {/* Left: Helm, Sails & P1-1 Wingman Formation Orders */}
              <div className="glass-panel helm-panel">
                {hud.playerShips.length > 1 && (
                  <div className="control-row">
                    {WINGMAN_ORDER_OPTIONS.map((ord) => (
                      <button
                        key={ord.id}
                        type="button"
                        className={`nautical-btn ${hud.wingmanOrder === ord.id ? 'active' : ''}`}
                        style={{ minHeight: 34, padding: '3px 7px', fontSize: 11 }}
                        onClick={() => engineRef.current?.setWingmanOrder(ord.id)}
                      >
                        <span>{ord.label}</span>
                      </button>
                    ))}
                  </div>
                )}
                <div className="control-row">
                  {SAIL_STEPS.map((step) => (
                    <button
                      key={step.label}
                      type="button"
                      className={`nautical-btn ${
                        Math.abs(hud.player.sailLevel - step.val) < 0.12 ? 'active' : ''
                      }`}
                      onClick={() => engineRef.current?.setSailLevel(step.val)}
                    >
                      <span>{step.label}</span>
                    </button>
                  ))}
                </div>

                <div className="rudder-indicator" aria-label="船舵角度">
                  <div
                    className="rudder-thumb"
                    style={{ left: `${41 + hud.player.rudder * 41}%` }}
                  />
                </div>

                <div className="control-row">
                  <button
                    type="button"
                    className="nautical-btn"
                    style={{ flex: 1 }}
                    onPointerDown={() => engineRef.current?.setTouchRudder(-1)}
                    onPointerUp={() => engineRef.current?.setTouchRudder(0)}
                    onPointerLeave={() => engineRef.current?.setTouchRudder(0)}
                    onPointerCancel={() => engineRef.current?.setTouchRudder(0)}
                  >
                    <span>◀ 左舵 (A)</span>
                  </button>
                  <button
                    type="button"
                    className="nautical-btn"
                    style={{ flex: 1 }}
                    onPointerDown={() => engineRef.current?.setTouchRudder(1)}
                    onPointerUp={() => engineRef.current?.setTouchRudder(0)}
                    onPointerLeave={() => engineRef.current?.setTouchRudder(0)}
                    onPointerCancel={() => engineRef.current?.setTouchRudder(0)}
                  >
                    <span>右舵 (D) ▶</span>
                  </button>
                </div>
              </div>

              {/* Right: Broadside Cannons & Ammo */}
              <div className="glass-panel weapons-panel">
                <div className="control-row">
                  <button
                    type="button"
                    className={`nautical-btn ${hud.ammo === 'round' ? 'active' : ''}`}
                    style={{ flex: 1 }}
                    onClick={() => engineRef.current?.setAmmo('round')}
                  >
                    <span>實心鐵彈</span>
                    <span className="sub-hint">破船體 (1)</span>
                  </button>
                  <button
                    type="button"
                    className={`nautical-btn ${hud.ammo === 'chain' ? 'active' : ''}`}
                    style={{ flex: 1 }}
                    onClick={() => engineRef.current?.setAmmo('chain')}
                  >
                    <span>雙球鏈彈</span>
                    <span className="sub-hint">撕風帆 (2)</span>
                  </button>
                </div>

                <div className="control-row">
                  <button
                    type="button"
                    className={`nautical-btn fire-btn ${
                      hud.player.portReload < 1
                        ? 'reloading'
                        : hud.player.portInRange
                          ? 'in-range'
                          : ''
                    }`}
                    onClick={() => engineRef.current?.firePlayerBroadside('port')}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <Flame size={15} />
                      左舷齊射
                    </span>
                    <span className="sub-hint">
                      {hud.player.portReload < 1
                        ? `裝填 ${Math.round(hud.player.portReload * 100)}%`
                        : hud.player.portInRange
                          ? '已鎖定射界 (Q)'
                          : '待命 (Q)'}
                    </span>
                    <div
                      className="reload-bar"
                      style={{ width: `${hud.player.portReload * 100}%` }}
                    />
                  </button>

                  <button
                    type="button"
                    className={`nautical-btn fire-btn ${
                      hud.player.starboardReload < 1
                        ? 'reloading'
                        : hud.player.starboardInRange
                          ? 'in-range'
                          : ''
                    }`}
                    onClick={() => engineRef.current?.firePlayerBroadside('starboard')}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <Crosshair size={15} />
                      右舷齊射
                    </span>
                    <span className="sub-hint">
                      {hud.player.starboardReload < 1
                        ? `裝填 ${Math.round(hud.player.starboardReload * 100)}%`
                        : hud.player.starboardInRange
                          ? '已鎖定射界 (E)'
                          : '待命 (E)'}
                    </span>
                    <div
                      className="reload-bar"
                      style={{ width: `${hud.player.starboardReload * 100}%` }}
                    />
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* P1-5 & ONLINE PVP INTERACTIVE BOARDING DECK BATTLE MODAL */}
      {hud?.boarding && hud.boarding.status === 'fighting' && (
        <BoardingDeckModal
          boarding={hud.boarding}
          netRole={hud.netRole}
          remoteSync={boardingSyncPacket}
          remoteOrder={boardingOrderPacket}
          onSendNetPacket={(pkt) => netRef.current?.send(pkt)}
          onComplete={(hostWon, remHost, remGuest) =>
            engineRef.current?.finishDeckBattle(hostWon, remHost, remGuest)
          }
        />
      )}

      {/* P1-6 SCENARIO EDITOR MODAL */}
      {showEditor && (
        <ScenarioEditorModal
          onPlayScenario={(sc) => handleStartCampaign(sc)}
          onClose={() => setShowEditor(false)}
        />
      )}

      {/* ONLINE VERSUS LOBBY MODAL (Desktop / iPad WebRTC P2P) */}
      {showOnlineLobby && (
        <OnlineLobbyModal
          role={netRole}
          status={netStatus}
          roomCode={netRoomCode}
          errorMsg={netError}
          initialJoinCode={initialJoinCode}
          defaultConfig={{
            seaState,
            fleetMode,
            hostClass: playerClass,
            guestClass: enemyClass,
          }}
          onHostRoom={() => netRef.current?.hostRoom()}
          onJoinRoom={(code) => netRef.current?.joinRoom(code)}
          onStartMatch={handleStartOnlineHost}
          onDisconnect={() => {
            netRef.current?.disconnect();
            engineRef.current?.setOfflineMode();
          }}
          onClose={() => setShowOnlineLobby(false)}
        />
      )}

      {/* BOARDING VICTORY CHOICE MODAL (CAPTURE OR SCUTTLE) */}
      {hud?.boarding && hud.boarding.status === 'victory_choice' && (() => {
        const b = hud.boarding;
        const winnerSide = b.winnerSide ?? 'host';
        const iWon = b.mySide === winnerSide;
        const defeatedShipName = winnerSide === 'host' ? b.defenderName : b.attackerName;
        const defeatedClassLabel = winnerSide === 'host' ? b.defenderClassLabel : b.attackerClassLabel;
        const defeatedHullPct = winnerSide === 'host' ? b.defenderHullPct : b.attackerHullPct;
        return (
          <div className="modal-backdrop">
            <div className="modal-card" role="dialog" aria-modal="true" aria-label="接船近戰結算">
              <h1 className="modal-title">
                <Swords size={26} />
                {iWon ? '接船近戰大捷！敵艦投降' : '甲板戰失守 — 等待對手處置'}
              </h1>
              <p className="modal-subtitle">
                {iWon ? (
                  <>
                    我方刀兵與槍兵已徹底控制{' '}
                    <strong style={{ color: '#fca5a5' }}>{defeatedShipName}</strong>（
                    {defeatedClassLabel}，船體完整度 {defeatedHullPct}%）。請決定如何處置這艘戰利品戰艦：
                  </>
                ) : (
                  <>
                    對手突擊隊已控制 <strong style={{ color: '#fca5a5' }}>{defeatedShipName}</strong>
                    ，正等待對方選擇「佔領戰船」或「炸沉敵艦」…
                  </>
                )}
              </p>
              {iWon && (
                <div className="choice-grid-2">
                  <button
                    type="button"
                    className="choice-btn-capture"
                    onClick={() => engineRef.current?.resolveBoardingChoice('capture')}
                  >
                    <Flag size={24} />
                    <span style={{ fontSize: 16 }}>佔領戰船</span>
                    <span className="sub-hint" style={{ color: '#bae6fd' }}>
                      緊急修補並編入我方艦隊（可切換指揮）
                    </span>
                  </button>
                  <button
                    type="button"
                    className="choice-btn-scuttle"
                    onClick={() => engineRef.current?.resolveBoardingChoice('scuttle')}
                  >
                    <Bomb size={24} />
                    <span style={{ fontSize: 16 }}>炸沉敵艦</span>
                    <span className="sub-hint" style={{ color: '#fecaca' }}>
                      點燃彈藥庫引發連鎖大爆炸沉沒
                    </span>
                  </button>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* START / VICTORY / DEFEAT / SETTINGS MODAL (Horizontal Landscape Layout) */}
      {appMode !== 'campaign_map' &&
        !showOnlineLobby &&
        (hud?.phase === 'menu' ||
          hud?.phase === 'victory' ||
          hud?.phase === 'defeat' ||
          showSettings) && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget && showSettings && hud?.phase === 'playing') {
              setShowSettings(false);
            }
          }}
        >
          <div className="modal-card modal-card-wide" role="dialog" aria-modal="true" aria-label="海戰指揮室">
            <div className="modal-header-row">
              <h1 className="modal-title" style={{ margin: 0, fontSize: 21 }}>
                <Anchor size={22} />
                {hud?.phase === 'victory'
                  ? '大獲全勝！擊沉敵方艦隊'
                  : hud?.phase === 'defeat'
                    ? '我方艦隊沉沒 — 敗北'
                    : showSettings && hud?.phase === 'playing'
                      ? '艦隊與海象設定'
                      : '風帆海戰模擬器'}
              </h1>
              <span className="modal-header-sub">
                {hud?.phase === 'victory'
                  ? `耗時 ${hud.elapsedSeconds} 秒｜發射 ${hud.playerShotsFired} 發｜命中率 ${accuracy}%`
                  : hud?.phase === 'defeat'
                    ? `命中率 ${accuracy}%｜調整艦種或戰術再戰！`
                    : '雙層即時戰略海圖＋3D 風力洋流海戰 · 登船甲板白刃戰 · 6 位歷史名將 AI'}
              </span>
              {showSettings && hud?.phase === 'playing' && (
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="關閉設定視窗"
                  onClick={() => setShowSettings(false)}
                >
                  <X size={20} />
                </button>
              )}
            </div>

            <div className="modal-scroll-body">
              <div className="setup-columns">
              {/* LEFT COLUMN: Campaign Scenario, Admiral AI, Sea State, Difficulty */}
              <div className="setup-col">
                <div className="option-group">
                  <div className="option-label">戰役歷史海圖（5 張精細海圖＋自訂編輯器）</div>
                  <div className="option-grid-5">
                    {BUILTIN_SCENARIOS.map((sc, idx) => (
                      <button
                        key={sc.id}
                        type="button"
                        className={`nautical-btn ${selectedScenarioIdx === idx ? 'active' : ''}`}
                        style={{ padding: '4px 5px', fontSize: 11 }}
                        onClick={() => {
                          setSelectedScenarioIdx(idx);
                          setSelectedAdmiral(sc.defaultAdmiral);
                          setSeaState(sc.defaultSeaState);
                        }}
                      >
                        <span>{sc.shortName}</span>
                        <span className="sub-hint">{ADMIRAL_PROFILES[sc.defaultAdmiral].styleTag}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="option-group">
                  <div className="option-label">敵方統帥名將 AI 性格</div>
                  <div className="option-grid">
                    {ADMIRAL_LIST.map((aid) => {
                      const adm = ADMIRAL_PROFILES[aid];
                      return (
                        <button
                          key={aid}
                          type="button"
                          className={`nautical-btn ${selectedAdmiral === aid ? 'active' : ''}`}
                          onClick={() => setSelectedAdmiral(aid)}
                        >
                          <span>{adm.name.split('・')[0]}</span>
                          <span className="sub-hint">{adm.styleTag}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="option-group">
                  <div className="option-label">海象與風浪預設</div>
                  <div className="option-grid">
                    {(Object.keys(SEA_STATE_PRESETS) as SeaStateId[]).map((id) => {
                      const p = SEA_STATE_PRESETS[id];
                      return (
                        <button
                          key={id}
                          type="button"
                          className={`nautical-btn ${seaState === id ? 'active' : ''}`}
                          onClick={() => handleSeaStateChange(id)}
                        >
                          <span>{p.label}</span>
                          <span className="sub-hint">
                            風 {p.windSpeedKnots}kt · 流 {p.currentSpeedKnots}kt
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="option-group">
                  <div className="option-label">敵艦 AI 船長難度</div>
                  <div className="option-grid">
                    {DIFFICULTY_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className={`nautical-btn ${difficulty === opt.id ? 'active' : ''}`}
                        onClick={() => handleDifficultyChange(opt.id)}
                      >
                        <span>{opt.label}</span>
                        <span className="sub-hint">{opt.desc}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* RIGHT COLUMN: Skirmish Fleet Count, Player/Enemy Ship Class, Quick Tips */}
              <div className="setup-col">
                <div className="option-group">
                  <div className="option-label">快速遭遇戰數量對陣（我方 vs 敵方）</div>
                  <div className="option-grid-4">
                    {FLEET_MODE_LIST.map((mId) => {
                      const m = FLEET_MODES[mId];
                      return (
                        <button
                          key={mId}
                          type="button"
                          className={`nautical-btn ${fleetMode === mId ? 'active' : ''}`}
                          onClick={() => handleFleetModeChange(mId)}
                        >
                          <span>{m.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="option-group">
                  <div className="option-label">我方戰艦級別（大火力強 · 小操舵靈活）</div>
                  <div className="option-grid">
                    {SHIP_CLASS_LIST.map((cid) => {
                      const sp = SHIP_CLASS_SPECS[cid];
                      return (
                        <button
                          key={cid}
                          type="button"
                          className={`nautical-btn ${playerClass === cid ? 'active' : ''}`}
                          onClick={() => handlePlayerClassChange(cid)}
                        >
                          <span>{sp.label}</span>
                          <span className="sub-hint">
                            HP {sp.maxHullHp} · {sp.maxCrew}人 · {sp.cannonsPerSide}砲
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="option-group">
                  <div className="option-label">敵方戰艦級別</div>
                  <div className="option-grid">
                    {SHIP_CLASS_LIST.map((cid) => {
                      const sp = SHIP_CLASS_SPECS[cid];
                      return (
                        <button
                          key={cid}
                          type="button"
                          className={`nautical-btn ${enemyClass === cid ? 'active' : ''}`}
                          onClick={() => handleEnemyClassChange(cid)}
                        >
                          <span>{sp.label}</span>
                          <span className="sub-hint">
                            HP {sp.maxHullHp} · {sp.cannonsPerSide}砲
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="tips-box">
                  <strong style={{ color: '#f0c96e', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <Shield size={14} /> 航海與艦隊指揮要訣
                  </strong>
                  <div>• 粉紅扇形射界亮起即可齊射；靠近敵艦 36m 按 B 發動登船甲板戰（可佔領或炸沉）。</div>
                  <div>• 鍵盤：W/S 調帆 · A/D 操舵 · Q/E 齊射 · B 登船 · Tab 切換戰艦 · P 暫停 · C 視角。</div>
                </div>
              </div>
            </div>
            </div>

            {/* HORIZONTAL ACTION FOOTER (Sticky on all viewports) */}
            <div className="setup-footer-row">
              {appMode === 'campaign_battle' &&
              (hud?.phase === 'victory' || hud?.phase === 'defeat') ? (
                <button
                  type="button"
                  className="primary-cta"
                  style={{ marginTop: 0 }}
                  onClick={() => handleReturnToStrategicMap()}
                >
                  結算戰果並返回戰略海圖
                </button>
              ) : showSettings && hud?.phase === 'playing' ? (
                <>
                  <button
                    type="button"
                    className="primary-cta"
                    style={{ flex: 1, marginTop: 0 }}
                    onClick={() => setShowSettings(false)}
                  >
                    繼續海戰
                  </button>
                  <button
                    type="button"
                    className="nautical-btn"
                    style={{ minHeight: 52, padding: '0 18px' }}
                    onClick={handleStart}
                  >
                    <RotateCcw size={17} />
                    <span className="sub-hint">套用並開戰</span>
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="primary-cta"
                    style={{
                      flex: 2,
                      marginTop: 0,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 8,
                    }}
                    onClick={() => handleStartCampaign()}
                  >
                    <MapIcon size={19} />
                    展開戰役（{BUILTIN_SCENARIOS[selectedScenarioIdx]?.shortName}）
                  </button>
                  <div className="setup-footer-secondary">
                    <button
                      type="button"
                      className="nautical-btn"
                      style={{ flex: 1, minHeight: 52 }}
                      onClick={handleStart}
                    >
                      <span>{hud?.phase === 'menu' ? '⚔️ 快速遭遇戰' : '⚔️ 再戰一局'}</span>
                    </button>
                    <button
                      type="button"
                      className="nautical-btn active"
                      style={{ minHeight: 52, padding: '0 14px', borderColor: 'rgba(56,189,248,0.7)' }}
                      onClick={() => setShowOnlineLobby(true)}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                        <Wifi size={16} color="#38bdf8" /> 線上雙人對戰
                      </span>
                    </button>
                    <button
                      type="button"
                      className="nautical-btn"
                      style={{ minHeight: 52, padding: '0 14px' }}
                      onClick={() => setShowEditor(true)}
                    >
                      <span>🗺️ 情境編輯器</span>
                    </button>
                    {hasSave && (
                      <button
                        type="button"
                        className="nautical-btn"
                        style={{ minHeight: 52, padding: '0 16px' }}
                        onClick={handleLoadCampaign}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                          <FolderOpen size={15} /> 讀取存檔
                        </span>
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
