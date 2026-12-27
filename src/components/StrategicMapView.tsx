import React, { useState } from 'react';
import {
  Anchor,
  Compass,
  Crown,
  FastForward,
  FolderOpen,
  GitMerge,
  Home,
  Pause,
  Play,
  RotateCcw,
  Save,
  Scissors,
  ShieldAlert,
  Swords,
  Wind,
} from 'lucide-react';
import {
  CAMPAIGN_CONFIG,
  CampaignFleet,
  CampaignState,
  FleetStatus,
} from '../campaign/types';
import { ADMIRAL_PROFILES } from '../campaign/admirals';
import {
  findMergeableFleet,
  fleetHasFlagship,
  formatCampaignClock,
  getFleetHpRatio,
  getFleetShips,
  getFleetTotalCrew,
} from '../campaign/simulation';
import { SEA_STATE_PRESETS, SHIP_CLASS_SPECS } from '../game/types';

interface StrategicMapViewProps {
  campaign: CampaignState;
  hasSave: boolean;
  onSelectFleet: (fleetId: string) => void;
  onOrderMove: (fleetId: string, x: number, y: number) => void;
  onOrderReturnPort: (fleetId: string, portId?: string) => void;
  onSplitFleet: (fleetId: string) => void;
  onMergeFleets: (primaryId: string, secondaryId: string) => void;
  onSetTimeScale: (scale: 0 | 1 | 2 | 4) => void;
  onEngageEncounter: () => void;
  onRetreatEncounter: () => void;
  onSave: () => void;
  onLoad: () => void;
  onRestartCampaign: () => void;
  onExitToMenu: () => void;
}

const STATUS_LABELS: Record<FleetStatus, string> = {
  sailing: '航行中',
  idle: '待命',
  returning: '回港中',
  repairing: '港口維修中',
  engaging: '交戰中',
  retreating: '撤退中',
};

export const StrategicMapView: React.FC<StrategicMapViewProps> = ({
  campaign,
  hasSave,
  onSelectFleet,
  onOrderMove,
  onOrderReturnPort,
  onSplitFleet,
  onMergeFleets,
  onSetTimeScale,
  onEngageEncounter,
  onRetreatEncounter,
  onSave,
  onLoad,
  onRestartCampaign,
  onExitToMenu,
}) => {
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [saveToast, setSaveToast] = useState<string | null>(null);

  const clk = formatCampaignClock(campaign.gameMinutes);
  const admiral = ADMIRAL_PROFILES[campaign.admiralId] ?? ADMIRAL_PROFILES.blackbeard;
  const selectedFleet =
    campaign.fleets.find((f) => f.id === campaign.selectedFleetId && f.shipIds.length > 0) ??
    campaign.fleets.find((f) => f.team === 'player' && f.shipIds.length > 0) ??
    null;
  const mergeCandidate =
    selectedFleet && selectedFleet.team === 'player'
      ? findMergeableFleet(campaign, selectedFleet.id)
      : null;

  const encounterPlayerFleet = campaign.pendingEncounter
    ? campaign.fleets.find((f) => f.id === campaign.pendingEncounter!.playerFleetId) ?? null
    : null;
  const encounterEnemyFleet = campaign.pendingEncounter
    ? campaign.fleets.find((f) => f.id === campaign.pendingEncounter!.enemyFleetId) ?? null
    : null;

  const encounterRadius = CAMPAIGN_CONFIG.mapWidth * CAMPAIGN_CONFIG.encounterRadiusRatio;

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (campaign.pendingEncounter || campaign.outcome !== 'ongoing') return;
    if (!selectedFleet || selectedFleet.team !== 'player') return;
    const svg = e.currentTarget;
    const rect = svg.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * CAMPAIGN_CONFIG.mapWidth;
    const y = ((e.clientY - rect.top) / rect.height) * CAMPAIGN_CONFIG.mapHeight;
    onOrderMove(selectedFleet.id, x, y);
  };

  const triggerSave = () => {
    onSave();
    setSaveToast('已儲存戰役進度');
    setTimeout(() => setSaveToast(null), 2000);
  };

  const triggerLoad = () => {
    onLoad();
    setSaveToast('已讀取戰役存檔');
    setTimeout(() => setSaveToast(null), 2000);
  };

  const renderFleetToken = (fleet: CampaignFleet) => {
    if (fleet.shipIds.length === 0) return null;
    const isPlayer = fleet.team === 'player';
    const isSelected = fleet.id === selectedFleet?.id;
    const hasFlag = fleetHasFlagship(campaign, fleet);
    const hpRatio = getFleetHpRatio(campaign, fleet);
    const fill = isPlayer ? '#1d4ed8' : '#b91c1c';
    const stroke = isSelected ? '#f59e0b' : '#1e293b';

    return (
      <g
        key={fleet.id}
        transform={`translate(${fleet.x}, ${fleet.y})`}
        style={{ cursor: isPlayer ? 'pointer' : 'default' }}
        onClick={(e) => {
          e.stopPropagation();
          onSelectFleet(fleet.id);
        }}
      >
        {/* Encounter radius preview ring on selected fleet */}
        {isSelected && (
          <circle
            r={encounterRadius}
            fill="rgba(245, 158, 11, 0.08)"
            stroke="rgba(217, 119, 6, 0.55)"
            strokeWidth="1.5"
            strokeDasharray="6 5"
          />
        )}

        {/* Fleet ship hull + sail token */}
        <circle
          r={isSelected ? 19 : 16}
          fill={isPlayer ? 'rgba(29, 78, 216, 0.16)' : 'rgba(185, 28, 28, 0.14)'}
          stroke={stroke}
          strokeWidth={isSelected ? 3 : 1.5}
        />
        <polygon points="0,-12 10,7 0,3 -10,7" fill={fill} stroke="#fef3c7" strokeWidth="1.2" />

        {/* Flagship Golden Crown Marker */}
        {hasFlag && (
          <text x="0" y="-17" textAnchor="middle" fontSize="14" fontWeight="900" fill="#b45309">
            👑
          </text>
        )}

        {/* Ship count badge */}
        <circle cx="13" cy="-10" r="8.5" fill="#0f172a" stroke="#f0c96e" strokeWidth="1.2" />
        <text x="13" y="-6.5" textAnchor="middle" fontSize="10" fontWeight="800" fill="#fef3c7">
          {fleet.shipIds.length}
        </text>

        {/* Mini HP bar */}
        <rect x="-15" y="13" width="30" height="4" rx="2" fill="rgba(15,23,42,0.55)" />
        <rect
          x="-15"
          y="13"
          width={Math.max(2, 30 * hpRatio)}
          height="4"
          rx="2"
          fill={hpRatio < 0.35 ? '#ef4444' : isPlayer ? '#38bdf8' : '#f87171'}
        />

        {/* Fleet label */}
        <text
          x="0"
          y="29"
          textAnchor="middle"
          fontSize="11"
          fontWeight="800"
          fill={isPlayer ? '#1e3a8a' : '#7f1d1d'}
        >
          {fleet.name}
        </text>
      </g>
    );
  };

  return (
    <div className="campaign-shell">
      {/* TOP BAR */}
      <header className="campaign-header">
        <div className="campaign-title-group">
          <button
            type="button"
            className="icon-btn"
            aria-label="返回主選單"
            title="返回主選單"
            onClick={onExitToMenu}
          >
            <Home size={19} />
          </button>
          <div>
            <div className="campaign-title">
              {campaign.scenarioName} · 第 {clk.day} 日 {clk.timeText}
            </div>
            <div className="campaign-sub">
              <Wind size={12} style={{ verticalAlign: '-2px' }} />{' '}
              {SEA_STATE_PRESETS[campaign.seaState].label}（風 {Math.round(campaign.windDirDeg)}° ·{' '}
              {campaign.windSpeedKnots}kt）｜敵帥：{admiral.name}（{admiral.styleTag}）
            </div>
          </div>
        </div>

        {/* Time Scale Controls (Pause / 1x / 2x / 4x) */}
        <div className="campaign-controls">
          <div className="speed-group">
            {([0, 1, 2, 4] as const).map((spd) => (
              <button
                key={spd}
                type="button"
                className={`nautical-btn speed-btn ${campaign.timeScale === spd ? 'active' : ''}`}
                onClick={() => onSetTimeScale(spd)}
                aria-label={spd === 0 ? '暫停' : `${spd}倍速`}
              >
                {spd === 0 ? (
                  <Pause size={15} />
                ) : spd === 1 ? (
                  <Play size={15} />
                ) : (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                    <FastForward size={13} />
                    {spd}×
                  </span>
                )}
              </button>
            ))}
          </div>

          <button type="button" className="icon-btn" title="手動存檔" onClick={triggerSave}>
            <Save size={18} />
          </button>
          {hasSave && (
            <button type="button" className="icon-btn" title="讀取存檔" onClick={triggerLoad}>
              <FolderOpen size={18} />
            </button>
          )}
          <button
            type="button"
            className="nautical-btn"
            style={{ minHeight: 44 }}
            onClick={() => setDrawerOpen((v) => !v)}
          >
            {drawerOpen ? '收合面板' : '艦隊面板'}
          </button>
        </div>
      </header>

      {saveToast && <div className="save-toast">{saveToast}</div>}

      {/* MAIN BODY: PARCHMENT NAUTICAL CHART + INSPECTOR DRAWER */}
      <div className="campaign-body">
        <div className="parchment-stage">
          <svg
            viewBox={`0 0 ${CAMPAIGN_CONFIG.mapWidth} ${CAMPAIGN_CONFIG.mapHeight}`}
            className="parchment-svg"
            onClick={handleSvgClick}
          >
            <defs>
              <radialGradient id="parchmentBg" cx="50%" cy="48%" r="72%">
                <stop offset="0%" stopColor="#f5e6c4" />
                <stop offset="68%" stopColor="#e8d2a2" />
                <stop offset="100%" stopColor="#d4b882" />
              </radialGradient>
              <pattern id="shoalHatch" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
                <line x1="0" y1="0" x2="0" y2="10" stroke="rgba(14, 116, 144, 0.36)" strokeWidth="2.5" />
              </pattern>
            </defs>

            {/* Parchment sea background */}
            <rect width={CAMPAIGN_CONFIG.mapWidth} height={CAMPAIGN_CONFIG.mapHeight} fill="url(#parchmentBg)" />

            {/* Lat/Lon graticule lines */}
            {[160, 320, 480].map((y) => (
              <line
                key={`lat-${y}`}
                x1="0"
                y1={y}
                x2={CAMPAIGN_CONFIG.mapWidth}
                y2={y}
                stroke="rgba(120, 92, 52, 0.18)"
                strokeDasharray="6 6"
              />
            ))}
            {[200, 400, 600, 800].map((x) => (
              <line
                key={`lon-${x}`}
                x1={x}
                y1="0"
                x2={x}
                y2={CAMPAIGN_CONFIG.mapHeight}
                stroke="rgba(120, 92, 52, 0.18)"
                strokeDasharray="6 6"
              />
            ))}

            {/* Shallow Hazard Waters */}
            {campaign.shoals.map((sh) => (
              <g key={sh.id}>
                <circle
                  cx={sh.x}
                  cy={sh.y}
                  r={sh.radius}
                  fill="url(#shoalHatch)"
                  stroke="rgba(14, 116, 144, 0.55)"
                  strokeWidth="1.5"
                  strokeDasharray="5 4"
                />
                <text
                  x={sh.x}
                  y={sh.y + 4}
                  textAnchor="middle"
                  fontSize="11"
                  fontWeight="700"
                  fill="#0e7490"
                >
                  {sh.name}（淺灘）
                </text>
              </g>
            ))}

            {/* Islands (impassable land) */}
            {campaign.islands.map((isl) => (
              <g key={isl.id}>
                <circle
                  cx={isl.x}
                  cy={isl.y}
                  r={isl.radius + 5}
                  fill="rgba(56, 189, 248, 0.16)"
                />
                <circle
                  cx={isl.x}
                  cy={isl.y}
                  r={isl.radius}
                  fill="#a69c6d"
                  stroke="#6b5e35"
                  strokeWidth="2.5"
                />
                <circle
                  cx={isl.x - 6}
                  cy={isl.y - 6}
                  r={isl.radius * 0.62}
                  fill="#878d57"
                />
                <text
                  x={isl.x}
                  y={isl.y + 4}
                  textAnchor="middle"
                  fontSize="12"
                  fontWeight="800"
                  fill="#292519"
                >
                  {isl.name}
                </text>
              </g>
            ))}

            {/* 4 Ports */}
            {campaign.ports.map((port) => {
              const color =
                port.team === 'player'
                  ? '#1d4ed8'
                  : port.team === 'neutral'
                    ? '#0f766e'
                    : '#b91c1c';
              const canDock = port.team === 'player' || port.team === 'neutral';
              return (
                <g
                  key={port.id}
                  transform={`translate(${port.x}, ${port.y})`}
                  style={{ cursor: canDock ? 'pointer' : 'default' }}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (canDock && selectedFleet && selectedFleet.team === 'player') {
                      onOrderReturnPort(selectedFleet.id, port.id);
                    }
                  }}
                >
                  <circle r="15" fill="#fef3c7" stroke={color} strokeWidth="3" />
                  <text x="0" y="4" textAnchor="middle" fontSize="12" fontWeight="900" fill={color}>
                    港
                  </text>
                  <text x="0" y="29" textAnchor="middle" fontSize="11" fontWeight="800" fill={color}>
                    {port.name}
                  </text>
                  <text x="0" y="41" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#475569">
                    補給 {Math.round(port.supply)}%
                  </text>
                </g>
              );
            })}

            {/* P1-4: Merchant Supply Convoys */}
            {campaign.merchants.map((mc) => (
              <g key={mc.id} transform={`translate(${mc.x}, ${mc.y})`}>
                <rect
                  x="-7"
                  y="-7"
                  width="14"
                  height="14"
                  rx="3"
                  fill={mc.team === 'player' ? '#0284c7' : '#d97706'}
                  stroke="#fef3c7"
                  strokeWidth="1.5"
                />
                <text x="0" y="3.5" textAnchor="middle" fontSize="9" fontWeight="900" fill="#fff">
                  商
                </text>
              </g>
            ))}

            {/* Active Sailing Route Lines */}
            {campaign.fleets.map((f) => {
              if (f.shipIds.length === 0 || f.destX === null || f.destY === null) return null;
              if (f.team !== 'player') return null;
              return (
                <g key={`route-${f.id}`}>
                  <line
                    x1={f.x}
                    y1={f.y}
                    x2={f.destX}
                    y2={f.destY}
                    stroke="#1d4ed8"
                    strokeWidth="2"
                    strokeDasharray="7 5"
                  />
                  <circle cx={f.destX} cy={f.destY} r="4.5" fill="#1d4ed8" />
                </g>
              );
            })}

            {/* Fleet Tokens */}
            {campaign.fleets.map(renderFleetToken)}

            {/* Wind Compass Rose on Bottom-Right of Chart */}
            <g transform="translate(918, 565)">
              <circle r="42" fill="rgba(245, 230, 196, 0.88)" stroke="#785c34" strokeWidth="2" />
              <text x="0" y="-27" textAnchor="middle" fontSize="11" fontWeight="800" fill="#78350f">
                N
              </text>
              <g transform={`rotate(${campaign.windDirDeg})`}>
                <line x1="0" y1="22" x2="0" y2="-22" stroke="#0284c7" strokeWidth="3" />
                <polygon points="0,-28 -6,-16 6,-16" fill="#0284c7" />
              </g>
              <text x="0" y="55" textAnchor="middle" fontSize="11" fontWeight="800" fill="#573d1d">
                風向羅盤
              </text>
            </g>
          </svg>
        </div>

        {/* RIGHT INSPECTOR & EVENT DRAWER */}
        {drawerOpen && (
          <aside className="campaign-sidebar glass-panel">
            {/* Player Fleet Quick Tabs */}
            <div className="sidebar-section">
              <div className="option-label">我方艦隊（點選後點擊海圖下令）</div>
              <div className="fleet-tab-list">
                {campaign.fleets
                  .filter((f) => f.team === 'player')
                  .map((f) => {
                    const alive = f.shipIds.length > 0;
                    const hpPct = Math.round(getFleetHpRatio(campaign, f) * 100);
                    return (
                      <button
                        key={f.id}
                        type="button"
                        disabled={!alive}
                        className={`nautical-btn fleet-tab-btn ${
                          selectedFleet?.id === f.id ? 'active' : ''
                        }`}
                        onClick={() => onSelectFleet(f.id)}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          {fleetHasFlagship(campaign, f) && <Crown size={13} color="#facc15" />}
                          {f.name}
                        </span>
                        <span className="sub-hint">
                          {alive ? `${f.shipIds.length}艘 · HP ${hpPct}% · ${STATUS_LABELS[f.status]}` : '全滅'}
                        </span>
                      </button>
                    );
                  })}
              </div>
            </div>

            {/* Selected Fleet Roster */}
            {selectedFleet && (
              <div className="sidebar-section">
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 6,
                  }}
                >
                  <span className="option-label" style={{ marginBottom: 0 }}>
                    {selectedFleet.name}（{STATUS_LABELS[selectedFleet.status]}）
                  </span>
                  {selectedFleet.team === 'player' && (
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="nautical-btn"
                        style={{ minHeight: 36, padding: '4px 8px', fontSize: 11 }}
                        onClick={() => onOrderReturnPort(selectedFleet.id)}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                          <Anchor size={12} /> 回港
                        </span>
                      </button>
                      {selectedFleet.shipIds.length >= 2 && (
                        <button
                          type="button"
                          className="nautical-btn"
                          style={{ minHeight: 36, padding: '4px 8px', fontSize: 11 }}
                          onClick={() => onSplitFleet(selectedFleet.id)}
                        >
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                            <Scissors size={12} /> 分艦
                          </span>
                        </button>
                      )}
                      {mergeCandidate && (
                        <button
                          type="button"
                          className="nautical-btn active"
                          style={{ minHeight: 36, padding: '4px 8px', fontSize: 11 }}
                          onClick={() => onMergeFleets(selectedFleet.id, mergeCandidate.id)}
                        >
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                            <GitMerge size={12} /> 合併
                          </span>
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {selectedFleet.inShoals && (
                  <div className="shoal-alert">
                    <ShieldAlert size={14} /> 正處於淺灘危險水域，船體持續扣損！
                  </div>
                )}

                <div className="roster-list">
                  {getFleetShips(campaign, selectedFleet).map((s) => {
                    const hpPct = Math.round((s.hullHp / s.maxHullHp) * 100);
                    const sailPct = Math.round((s.sailHp / s.maxSailHp) * 100);
                    return (
                      <div key={s.id} className="roster-item">
                        <div className="ship-header">
                          <span>
                            {s.isFlagship ? '👑 ' : ''}
                            {s.name} ({SHIP_CLASS_SPECS[s.shipClass].shortLabel})
                          </span>
                          <span>
                            HP {Math.round(s.hullHp)}/{s.maxHullHp} · 船員 {Math.round(s.crew)}
                          </span>
                        </div>
                        <div className="stat-row">
                          <span>船體</span>
                          <div className="bar-track">
                            <div
                              className={`bar-fill ${
                                selectedFleet.team === 'player'
                                  ? 'bar-hull-player'
                                  : 'bar-hull-enemy'
                              }`}
                              style={{ width: `${hpPct}%` }}
                            />
                          </div>
                          <span>帆 {sailPct}%</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Strategic Event Log */}
            <div className="sidebar-section" style={{ flex: 1, minHeight: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
              <div className="option-label">戰區航行日誌</div>
              <div className="campaign-log-list">
                {campaign.events.map((ev) => (
                  <div key={ev.id} className={`log-item log-${ev.tone}`}>
                    <span className="log-time">
                      D{ev.day} {ev.timeText}
                    </span>{' '}
                    {ev.text}
                  </div>
                ))}
              </div>
            </div>
          </aside>
        )}
      </div>

      {/* ENCOUNTER MODAL (Chapter 6) */}
      {campaign.pendingEncounter && encounterPlayerFleet && encounterEnemyFleet && (
        <div className="modal-backdrop">
          <div className="modal-card" role="dialog" aria-modal="true" aria-label="艦隊遭遇戰">
            <h2 className="modal-title">
              <Swords size={24} />
              海上正面遭遇！
            </h2>
            <p className="modal-subtitle">
              {campaign.pendingEncounter.forced
                ? '⚠️ 我方撤退冷卻期間再度被敵艦追上，被迫強制迎戰！'
                : '雙方艦隊已進入交戰判定圈，請評估戰力決定迎戰或撤退：'}
            </p>

            <div className="boarding-vs-grid" style={{ marginBottom: 14 }}>
              <div className="encounter-box">
                <strong style={{ color: '#7dd3fc' }}>
                  {fleetHasFlagship(campaign, encounterPlayerFleet) ? '👑 ' : ''}
                  {encounterPlayerFleet.name}
                </strong>
                <div>戰船：{encounterPlayerFleet.shipIds.length} 艘</div>
                <div>總耐久：{Math.round(getFleetHpRatio(campaign, encounterPlayerFleet) * 100)}%</div>
                <div>總船員：{getFleetTotalCrew(campaign, encounterPlayerFleet)} 人</div>
              </div>
              <div style={{ fontWeight: 900, color: '#f0c96e', fontSize: 18 }}>VS</div>
              <div className="encounter-box">
                <strong style={{ color: '#fca5a5' }}>
                  {fleetHasFlagship(campaign, encounterEnemyFleet) ? '👑 ' : ''}
                  {encounterEnemyFleet.name}
                </strong>
                <div>戰船：{encounterEnemyFleet.shipIds.length} 艘</div>
                <div>總耐久：{Math.round(getFleetHpRatio(campaign, encounterEnemyFleet) * 100)}%</div>
                <div>總船員：{getFleetTotalCrew(campaign, encounterEnemyFleet)} 人</div>
              </div>
            </div>

            <div className="tips-box" style={{ marginTop: 0, marginBottom: 14 }}>
              <Compass size={13} style={{ verticalAlign: '-2px' }} /> 戰場海況：
              {SEA_STATE_PRESETS[campaign.seaState].label}（風向 {Math.round(campaign.windDirDeg)}° ·
              風速 {campaign.windSpeedKnots} kt）
              {campaign.pendingEncounter.nearShoals ? ' · ⚠️ 鄰近淺灘' : ''}
            </div>

            <div className="choice-grid-2">
              <button
                type="button"
                className="choice-btn-scuttle"
                onClick={onEngageEncounter}
              >
                <Swords size={22} />
                <span style={{ fontSize: 16 }}>下令迎戰</span>
                <span className="sub-hint" style={{ color: '#fecaca' }}>
                  切入 3D 戰術海戰（損傷延續）
                </span>
              </button>
              <button
                type="button"
                className="choice-btn-capture"
                disabled={campaign.pendingEncounter.forced}
                style={{ opacity: campaign.pendingEncounter.forced ? 0.45 : 1 }}
                onClick={onRetreatEncounter}
              >
                <RotateCcw size={22} />
                <span style={{ fontSize: 16 }}>
                  {campaign.pendingEncounter.forced ? '無法撤退' : '戰略撤退'}
                </span>
                <span className="sub-hint" style={{ color: '#bae6fd' }}>
                  {campaign.pendingEncounter.forced
                    ? '撤退冷卻中強制迎戰'
                    : '全速拉開距離（+25% 航速）'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CAMPAIGN VICTORY / DEFEAT MODAL (Chapter 11) */}
      {campaign.outcome !== 'ongoing' && (
        <div className="modal-backdrop">
          <div className="modal-card" role="dialog" aria-modal="true" aria-label="戰役結算">
            <h1 className="modal-title">
              <Crown size={26} />
              {campaign.outcome === 'victory' ? '戰役大捷！稱霸加勒比海' : '旗艦失守 — 戰役敗北'}
            </h1>
            <p className="modal-subtitle">
              歷時 <strong>{clk.day} 天</strong>｜經歷{' '}
              <strong>{campaign.stats.battlesFought}</strong> 場海戰｜俘獲敵艦{' '}
              <strong>{campaign.stats.shipsCaptured}</strong> 艘｜擊沉敵艦{' '}
              <strong>{campaign.stats.shipsSunkEnemy}</strong> 艘｜我方損失{' '}
              <strong>{campaign.stats.shipsLostPlayer}</strong> 艘。
            </p>
            <div className="control-row">
              <button type="button" className="primary-cta" style={{ flex: 1, marginTop: 0 }} onClick={onRestartCampaign}>
                重新展開新戰役
              </button>
              <button type="button" className="nautical-btn" style={{ minHeight: 52 }} onClick={onExitToMenu}>
                返回主選單
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
