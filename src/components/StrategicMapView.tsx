import React, { useState } from 'react';
import {
  Anchor,
  Compass,
  Crown,
  FastForward,
  FolderOpen,
  GitMerge,
  Home,
  Layers,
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
  onOrderSiegePort: (fleetId: string, portId: string) => void;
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
  sieging: '攻港交火中',
};

export const StrategicMapView: React.FC<StrategicMapViewProps> = ({
  campaign,
  hasSave,
  onSelectFleet,
  onOrderMove,
  onOrderReturnPort,
  onOrderSiegePort,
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
  const [showHydroLayer, setShowHydroLayer] = useState(true);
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
  const latestAlert = campaign.events[0];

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
    const stroke = isSelected ? '#facc15' : '#0f172a';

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
        {isSelected && (
          <circle
            r={encounterRadius}
            fill="rgba(250, 204, 21, 0.08)"
            stroke="rgba(250, 204, 21, 0.65)"
            strokeWidth="1.6"
            strokeDasharray="6 5"
          />
        )}

        <circle
          r={isSelected ? 18 : 15}
          fill={isPlayer ? 'rgba(37, 99, 235, 0.25)' : 'rgba(220, 38, 38, 0.22)'}
          stroke={stroke}
          strokeWidth={isSelected ? 2.8 : 1.5}
        />
        <polygon points="0,-12 10,7 0,3 -10,7" fill={fill} stroke="#fef3c7" strokeWidth="1.2" />

        {hasFlag && (
          <text x="0" y="-17" textAnchor="middle" fontSize="14" fontWeight="900" fill="#facc15">
            👑
          </text>
        )}

        <circle cx="13" cy="-10" r="8.5" fill="#0f172a" stroke="#f0c96e" strokeWidth="1.2" />
        <text x="13" y="-6.5" textAnchor="middle" fontSize="10" fontWeight="800" fill="#fef3c7">
          {fleet.shipIds.length}
        </text>

        <rect x="-15" y="13" width="30" height="4" rx="2" fill="rgba(15,23,42,0.65)" />
        <rect
          x="-15"
          y="13"
          width={Math.max(2, 30 * hpRatio)}
          height="4"
          rx="2"
          fill={hpRatio < 0.35 ? '#ef4444' : isPlayer ? '#38bdf8' : '#f87171'}
        />

        <rect
          x="-46"
          y="19"
          width="92"
          height="14"
          rx="4"
          fill="rgba(255, 251, 235, 0.86)"
          stroke={isPlayer ? '#1d4ed8' : '#b91c1c'}
          strokeWidth="0.8"
        />
        <text
          x="0"
          y="29"
          textAnchor="middle"
          fontSize="9.5"
          fontWeight="800"
          fill={isPlayer ? '#1e3a8a' : '#7f1d1d'}
        >
          {fleet.name.length > 10 ? `${fleet.name.slice(0, 10)}…` : fleet.name}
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
              {campaign.windSpeedKnots}kt）｜敵帥：{admiral.name}（{admiral.styleTag}）｜已佔港：
              {campaign.stats.portsCaptured}
            </div>
          </div>
        </div>

        {/* Time Scale & Utility Controls */}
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

          <button
            type="button"
            className={`nautical-btn ${showHydroLayer ? 'active' : ''}`}
            style={{ minHeight: 44, padding: '4px 10px', fontSize: 12 }}
            onClick={() => setShowHydroLayer((v) => !v)}
            title="開關淺灘、暗礁與深水航道圖層（不影響水文判定）"
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <Layers size={14} /> 水文圖層
            </span>
          </button>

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
            style={{ minHeight: 44, padding: '4px 10px', fontSize: 12 }}
            onClick={() => setDrawerOpen((v) => !v)}
          >
            {drawerOpen ? '收合面板' : '艦隊面板'}
          </button>
        </div>
      </header>

      {saveToast && <div className="save-toast">{saveToast}</div>}

      {/* MAIN BODY: v1.2 OVERHEAD STRATEGIC SEA CHART + INSPECTOR DRAWER */}
      <div className="campaign-body">
        <div className="parchment-stage" style={{ position: 'relative', flexDirection: 'column' }}>
          <svg
            viewBox={`0 0 ${CAMPAIGN_CONFIG.mapWidth} ${CAMPAIGN_CONFIG.mapHeight}`}
            className="parchment-svg"
            onClick={handleSvgClick}
          >
            <defs>
              <linearGradient id="seaChartBg" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#6ea8c9" />
                <stop offset="50%" stopColor="#5894b8" />
                <stop offset="100%" stopColor="#457fa3" />
              </linearGradient>
              <linearGradient id="landFill" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#e5d4aa" />
                <stop offset="100%" stopColor="#cbb27c" />
              </linearGradient>
              <pattern
                id="shoalHatch"
                width="10"
                height="10"
                patternUnits="userSpaceOnUse"
                patternTransform="rotate(35)"
              >
                <line x1="0" y1="0" x2="0" y2="10" stroke="rgba(255,255,255,0.28)" strokeWidth="2" />
              </pattern>
            </defs>

            {/* Ocean chart background (Fig 9 style) */}
            <rect width={CAMPAIGN_CONFIG.mapWidth} height={CAMPAIGN_CONFIG.mapHeight} fill="url(#seaChartBg)" />

            {/* Subtle nautical lat/lon grid */}
            {[128, 256, 384, 512].map((y) => (
              <line
                key={`lat-${y}`}
                x1="0"
                y1={y}
                x2={CAMPAIGN_CONFIG.mapWidth}
                y2={y}
                stroke="rgba(255, 255, 255, 0.14)"
                strokeDasharray="4 6"
              />
            ))}
            {[200, 400, 600, 800].map((x) => (
              <line
                key={`lon-${x}`}
                x1={x}
                y1="0"
                x2={x}
                y2={CAMPAIGN_CONFIG.mapHeight}
                stroke="rgba(255, 255, 255, 0.14)"
                strokeDasharray="4 6"
              />
            ))}

            {/* HYDROGRAPHY LAYER (Toggleable: Shallow Waters, Reefs, Deep Channels) */}
            {showHydroLayer && (
              <g>
                {/* Light-blue Shallow Water Zones (4-7m) */}
                {campaign.shoals.map((sh) => (
                  <g key={sh.id}>
                    <circle
                      cx={sh.x}
                      cy={sh.y}
                      r={sh.radius}
                      fill="rgba(186, 230, 253, 0.45)"
                      stroke="rgba(224, 242, 254, 0.78)"
                      strokeWidth="1.5"
                      strokeDasharray="5 4"
                    />
                    <circle cx={sh.x} cy={sh.y} r={sh.radius} fill="url(#shoalHatch)" />
                    <text
                      x={sh.x}
                      y={sh.y + 4}
                      textAnchor="middle"
                      fontSize="10"
                      fontWeight="800"
                      fill="#0c4a6e"
                    >
                      {sh.name}
                    </text>
                  </g>
                ))}

                {/* White Dashed Deep-Water Shipping Channels */}
                {campaign.channels.map((ch) => (
                  <g key={ch.id}>
                    <polyline
                      fill="none"
                      stroke="rgba(255, 255, 255, 0.85)"
                      strokeWidth="2.4"
                      strokeDasharray="9 7"
                      points={ch.points.map((pt) => pt.join(',')).join(' ')}
                    />
                    {ch.label && ch.points.length >= 2 && (
                      <text
                        x={ch.points[Math.floor(ch.points.length / 2)][0]}
                        y={ch.points[Math.floor(ch.points.length / 2)][1] - 8}
                        textAnchor="middle"
                        fontSize="10"
                        fontWeight="700"
                        fill="#f0f9ff"
                      >
                        {ch.label}
                      </text>
                    )}
                  </g>
                ))}

                {/* Anchor-Marked Rocky Reef Hazards (<4m) */}
                {campaign.reefs.map((rf) => (
                  <g key={rf.id} transform={`translate(${rf.x}, ${rf.y})`}>
                    <circle
                      r={rf.radius}
                      fill="rgba(127, 29, 29, 0.16)"
                      stroke="rgba(248, 113, 113, 0.78)"
                      strokeWidth="1.5"
                      strokeDasharray="3 3"
                    />
                    <text x="0" y="4" textAnchor="middle" fontSize="14" fontWeight="900" fill="#1e293b">
                      ⚓
                    </text>
                    <text x="0" y="18" textAnchor="middle" fontSize="9.5" fontWeight="800" fill="#fef2f2">
                      {rf.name}
                    </text>
                  </g>
                ))}
              </g>
            )}

            {/* Coastline Landmass Polygons (v1.2 Fig 4-8) */}
            {campaign.landPolygons.map((poly) => (
              <polygon
                key={poly.id}
                points={poly.points.map((pt) => pt.join(',')).join(' ')}
                fill="url(#landFill)"
                stroke="#6b542c"
                strokeWidth="2.5"
                strokeLinejoin="round"
              />
            ))}

            {/* Circular Islands (if any in scenario/editor) */}
            {campaign.islands.map((isl) => (
              <g key={isl.id}>
                <circle
                  cx={isl.x}
                  cy={isl.y}
                  r={isl.radius}
                  fill="url(#landFill)"
                  stroke="#6b542c"
                  strokeWidth="2.5"
                />
                <text
                  x={isl.x}
                  y={isl.y + 4}
                  textAnchor="middle"
                  fontSize="11"
                  fontWeight="800"
                  fill="#3b2c12"
                >
                  {isl.name}
                </text>
              </g>
            ))}

            {/* Geographic Place Labels */}
            {campaign.mapLabels.map((lb) => (
              <text
                key={lb.id}
                x={lb.x}
                y={lb.y}
                textAnchor="middle"
                fontSize={lb.kind === 'land' ? '15' : '11.5'}
                fontWeight="800"
                fill={lb.kind === 'land' ? '#4a3719' : 'rgba(240, 249, 255, 0.85)'}
                letterSpacing="0.06em"
                style={{ pointerEvents: 'none' }}
              >
                {lb.text}
              </text>
            ))}

            {/* Ports & Fortified Ports ('港' vs '堡', clickable to Repair or Siege!) */}
            {campaign.ports.map((port) => {
              const color =
                port.team === 'player'
                  ? '#1d4ed8'
                  : port.team === 'neutral'
                    ? '#475569'
                    : '#b91c1c';
              const isEnemy = port.team === 'enemy';
              const capProg = Math.round(port.captureProgress ?? 0);
              const hasRepairing = campaign.fleets.some(
                (f) => f.status === 'repairing' && f.dockedPortId === port.id
              );

              return (
                <g
                  key={port.id}
                  transform={`translate(${port.x}, ${port.y})`}
                  style={{ cursor: 'pointer' }}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!selectedFleet || selectedFleet.team !== 'player') return;
                    if (isEnemy) {
                      onOrderSiegePort(selectedFleet.id, port.id);
                    } else {
                      onOrderReturnPort(selectedFleet.id, port.id);
                    }
                  }}
                >
                  {port.isFort ? (
                    <rect
                      x="-14"
                      y="-14"
                      width="28"
                      height="28"
                      rx="4"
                      fill="#fef3c7"
                      stroke={color}
                      strokeWidth="3"
                    />
                  ) : (
                    <circle r="13.5" fill="#fef3c7" stroke={color} strokeWidth="3" />
                  )}
                  <text x="0" y="4.5" textAnchor="middle" fontSize="12" fontWeight="900" fill={color}>
                    {port.isFort ? '堡' : '港'}
                  </text>

                  {hasRepairing && (
                    <text x="16" y="-8" fontSize="11">
                      🔧
                    </text>
                  )}

                  {/* Port name pill */}
                  <rect
                    x="-48"
                    y="16"
                    width="96"
                    height="14"
                    rx="4"
                    fill="rgba(255,251,235,0.9)"
                    stroke={color}
                    strokeWidth="0.8"
                  />
                  <text x="0" y="26" textAnchor="middle" fontSize="9.5" fontWeight="800" fill={color}>
                    {port.name.split(' ')[0]} · 補{Math.round(port.supply)}%
                  </text>

                  {/* Siege Capture Progress Bar (when under attack) */}
                  {capProg > 0 && (
                    <g transform="translate(0, 34)">
                      <rect x="-24" y="0" width="48" height="6" rx="3" fill="rgba(15,23,42,0.8)" />
                      <rect x="-24" y="0" width={48 * (capProg / 100)} height="6" rx="3" fill="#facc15" />
                      <text x="0" y="15" textAnchor="middle" fontSize="9" fontWeight="900" fill="#fef08a">
                        佔領 {capProg}%
                      </text>
                    </g>
                  )}
                </g>
              );
            })}

            {/* Merchant Supply Convoys */}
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

            {/* Player Route Lines */}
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
                    stroke={f.siegePortId ? '#ef4444' : '#facc15'}
                    strokeWidth="2.2"
                    strokeDasharray="7 5"
                  />
                  <circle cx={f.destX} cy={f.destY} r="4.5" fill={f.siegePortId ? '#ef4444' : '#facc15'} />
                </g>
              );
            })}

            {/* Fleet Tokens */}
            {campaign.fleets.map(renderFleetToken)}

            {/* Top-Right Wind Compass Rose (Fig 4-9) */}
            <g transform="translate(932, 62)">
              <circle r="38" fill="rgba(245, 230, 196, 0.9)" stroke="#6b542c" strokeWidth="2" />
              <text x="0" y="-24" textAnchor="middle" fontSize="10" fontWeight="800" fill="#78350f">
                N
              </text>
              <g transform={`rotate(${campaign.windDirDeg})`}>
                <line x1="0" y1="19" x2="0" y2="-19" stroke="#0284c7" strokeWidth="3" />
                <polygon points="0,-24 -5.5,-13 5.5,-13" fill="#0284c7" />
              </g>
              <text x="0" y="32" textAnchor="middle" fontSize="8.5" fontWeight="800" fill="#573d1d">
                風 {campaign.windSpeedKnots}kt
              </text>
            </g>

            {/* Bottom-Right Map Legend (Fig 4-8) */}
            <g transform="translate(748, 560)">
              <rect
                x="0"
                y="0"
                width="242"
                height="70"
                rx="8"
                fill="rgba(255, 251, 235, 0.9)"
                stroke="#785c34"
                strokeWidth="1.5"
              />
              <text x="10" y="16" fontSize="9.5" fontWeight="900" fill="#451a03">
                圖例：藍=我方港 · 紅=敵港(點選可攻港) · 灰=中立
              </text>
              <text x="10" y="33" fontSize="9.5" fontWeight="800" fill="#0c4a6e">
                淺藍=淺灘(4-7m) · ⚓=暗礁(&lt;4m擱淺) · 虛線=深水
              </text>
              <text x="10" y="50" fontSize="9.5" fontWeight="800" fill="#78350f">
                堡=要塞港(砲台強/4泊位) · 👑=旗艦 · 商=補給船
              </text>
              <text x="10" y="64" fontSize="8.5" fontWeight="700" fill="#64748b">
                吃水：小型3m / 中型5m / 大型7m（大型艦勿入淺水）
              </text>
            </g>
          </svg>

          {/* BOTTOM ALERT BAR (Chapter 21.5 Fig 9) */}
          {latestAlert && (
            <div className={`alert-strip alert-strip-${latestAlert.tone}`}>
              <span style={{ fontWeight: 900 }}>警訊 ALERT：</span>
              <span>
                [D{latestAlert.day} {latestAlert.timeText}] {latestAlert.text}
              </span>
            </div>
          )}
        </div>

        {/* RIGHT INSPECTOR & EVENT DRAWER */}
        {drawerOpen && (
          <aside className="campaign-sidebar glass-panel">
            <div className="sidebar-section">
              <div className="option-label">我方艦隊（點艦隊→點海圖航行／點敵港攻佔）</div>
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
                          {alive
                            ? `${f.shipIds.length}艘 · HP ${hpPct}% · ${STATUS_LABELS[f.status]}`
                            : '全滅'}
                        </span>
                      </button>
                    );
                  })}
              </div>
            </div>

            {selectedFleet && (
              <div className="sidebar-section">
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 6,
                    gap: 4,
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

                {(selectedFleet.inShoals || selectedFleet.inReef) && (
                  <div className="shoal-alert">
                    <ShieldAlert size={14} />{' '}
                    {selectedFleet.inReef
                      ? '暗礁擱淺重創中！請立刻駛往深水航道！'
                      : '正處於淺灘水域，大型艦減速並持續扣損！'}
                  </div>
                )}

                <div className="roster-list">
                  {getFleetShips(campaign, selectedFleet).map((s) => {
                    const sp = SHIP_CLASS_SPECS[s.shipClass];
                    const hpPct = Math.round((s.hullHp / s.maxHullHp) * 100);
                    const sailPct = Math.round((s.sailHp / s.maxSailHp) * 100);
                    return (
                      <div key={s.id} className="roster-item">
                        <div className="ship-header">
                          <span>
                            {s.isFlagship ? '👑 ' : ''}
                            {s.name} ({sp.shortLabel}·吃水{sp.draftM}m)
                          </span>
                          <span>
                            HP {Math.round(s.hullHp)}/{s.maxHullHp} · 員{Math.round(s.crew)}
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

            <div
              className="sidebar-section"
              style={{ flex: 1, minHeight: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}
            >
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

      {/* ENCOUNTER MODAL */}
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
              {campaign.pendingEncounter.nearShoals ? ' · ⚠️ 鄰近淺灘暗礁' : ''}
            </div>

            <div className="choice-grid-2">
              <button type="button" className="choice-btn-scuttle" onClick={onEngageEncounter}>
                <Swords size={22} />
                <span style={{ fontSize: 16 }}>下令迎戰</span>
                <span className="sub-hint" style={{ color: '#fecaca' }}>
                  切入 3D 上帝視角海戰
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

      {/* CAMPAIGN VICTORY / DEFEAT MODAL */}
      {campaign.outcome !== 'ongoing' && (
        <div className="modal-backdrop">
          <div className="modal-card" role="dialog" aria-modal="true" aria-label="戰役結算">
            <h1 className="modal-title">
              <Crown size={26} />
              {campaign.outcome === 'victory' ? '戰役大捷！稱霸海域' : '旗艦失守 — 戰役敗北'}
            </h1>
            <p className="modal-subtitle">
              歷時 <strong>{clk.day} 天</strong>｜經歷 <strong>{campaign.stats.battlesFought}</strong>{' '}
              場海戰｜俘獲敵艦 <strong>{campaign.stats.shipsCaptured}</strong> 艘｜攻佔敵港{' '}
              <strong>{campaign.stats.portsCaptured}</strong> 座｜擊沉敵艦{' '}
              <strong>{campaign.stats.shipsSunkEnemy}</strong> 艘。
            </p>
            <div className="control-row">
              <button
                type="button"
                className="primary-cta"
                style={{ flex: 1, marginTop: 0 }}
                onClick={onRestartCampaign}
              >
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
