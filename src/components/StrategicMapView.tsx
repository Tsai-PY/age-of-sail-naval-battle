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
  const hasChartImage = Boolean(campaign.mapImage);
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [showHydroLayer, setShowHydroLayer] = useState(!hasChartImage);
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
    let x: number;
    let y: number;
    const ctm = svg.getScreenCTM();
    if (ctm) {
      const pt = svg.createSVGPoint();
      pt.x = e.clientX;
      pt.y = e.clientY;
      const svgPt = pt.matrixTransform(ctm.inverse());
      x = svgPt.x;
      y = svgPt.y;
    } else {
      const rect = svg.getBoundingClientRect();
      x = ((e.clientX - rect.left) / rect.width) * CAMPAIGN_CONFIG.mapWidth;
      y = ((e.clientY - rect.top) / rect.height) * CAMPAIGN_CONFIG.mapHeight;
    }
    x = Math.max(0, Math.min(CAMPAIGN_CONFIG.mapWidth, x));
    y = Math.max(0, Math.min(CAMPAIGN_CONFIG.mapHeight, y));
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
    const hullColor = isPlayer ? '#1e3a8a' : '#7f1d1d';
    const sailColor = isPlayer ? '#f8fafc' : '#fde2e2';
    const accent = isPlayer ? '#38bdf8' : '#ef4444';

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
            stroke="rgba(250, 204, 21, 0.75)"
            strokeWidth="1.6"
            strokeDasharray="6 5"
          />
        )}

        {/* Selection halo */}
        <circle
          r={isSelected ? 21 : 17}
          fill={isPlayer ? 'rgba(30, 64, 175, 0.22)' : 'rgba(185, 28, 28, 0.22)'}
          stroke={isSelected ? '#facc15' : accent}
          strokeWidth={isSelected ? 2.6 : 1.4}
        />

        {/* Detailed Tall-Ship Cartographic Silhouette */}
        <g transform="translate(0, 1)">
          {/* Hull */}
          <path d="M -11 4 L -8 9 L 8 9 L 11 4 Z" fill={hullColor} stroke="#0f172a" strokeWidth="1" />
          {/* Main & Fore billowing sails */}
          <path d="M -3 3 Q -9 -3 -3 -11 L 4 -11 Q 0 -3 4 3 Z" fill={sailColor} stroke="#1e293b" strokeWidth="0.9" />
          <path d="M 4 3 Q 9 -2 5 -8 L 10 -8 Q 7 -2 9 3 Z" fill={sailColor} stroke="#1e293b" strokeWidth="0.8" />
          {/* Masthead faction pennant */}
          <path d="M 0 -11 L 0 -15 L 7 -13.5 L 0 -12 Z" fill={accent} />
        </g>

        {/* Ornate Engraved Flagship Crown */}
        {hasFlag && (
          <g transform="translate(0, -21)">
            <path
              d="M -9 4 L -10 -4 L -4 0 L 0 -6 L 4 0 L 10 -4 L 9 4 Z"
              fill="#facc15"
              stroke="#78350f"
              strokeWidth="1.1"
            />
            <circle cx="0" cy="-6" r="1.4" fill="#fef08a" />
            <circle cx="-10" cy="-4" r="1.2" fill="#fef08a" />
            <circle cx="10" cy="-4" r="1.2" fill="#fef08a" />
          </g>
        )}

        {/* Ship count badge */}
        <circle cx="15" cy="-11" r="8.5" fill="#0f172a" stroke="#f0c96e" strokeWidth="1.3" />
        <text x="15" y="-7.5" textAnchor="middle" fontSize="10" fontWeight="900" fill="#fef3c7">
          {fleet.shipIds.length}
        </text>

        {/* Mini HP bar */}
        <rect x="-16" y="13" width="32" height="4" rx="2" fill="rgba(15,23,42,0.75)" />
        <rect
          x="-16"
          y="13"
          width={Math.max(2, 32 * hpRatio)}
          height="4"
          rx="2"
          fill={hpRatio < 0.35 ? '#ef4444' : isPlayer ? '#38bdf8' : '#f87171'}
        />

        {/* Fleet name ribbon */}
        <rect
          x="-48"
          y="19"
          width="96"
          height="14"
          rx="4"
          fill="rgba(255, 251, 235, 0.92)"
          stroke={isPlayer ? '#1d4ed8' : '#b91c1c'}
          strokeWidth="0.9"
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

  /**
   * Computes interior mountain peaks & river curves deterministically from each landPolygon
   * so every historical coastline has authentic engraved cartographic relief!
   */
  const renderLandRelief = (poly: { id: string; points: [number, number][] }) => {
    if (poly.points.length < 3) return null;
    let cx = 0;
    let cy = 0;
    let minX = 9999;
    let maxX = -9999;
    let minY = 9999;
    let maxY = -9999;
    for (const [x, y] of poly.points) {
      cx += x;
      cy += y;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    cx /= poly.points.length;
    cy /= poly.points.length;
    const w = maxX - minX;
    const h = maxY - minY;
    if (w < 85 || h < 55) return null;

    // Generate 3-5 classic shaded mountain peaks inside the polygon centroid region
    const peaks: [number, number, number][] = [
      [cx - w * 0.14, cy - h * 0.06, 1.0],
      [cx - w * 0.06, cy + h * 0.04, 0.82],
      [cx + w * 0.12, cy - h * 0.04, 0.95],
      [cx + w * 0.19, cy + h * 0.06, 0.78],
    ];
    return (
      <g key={`relief-${poly.id}`} clipPath={`url(#clip-${poly.id})`} style={{ pointerEvents: 'none' }}>
        {/* Subtle winding river */}
        <path
          d={`M ${cx - w * 0.1} ${cy - h * 0.08} Q ${cx} ${cy + h * 0.12} ${cx + w * 0.08} ${cy + h * 0.35}`}
          fill="none"
          stroke="rgba(56, 128, 176, 0.55)"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        {/* Engraved two-tone cartographic mountain peaks */}
        {peaks.map(([px, py, sc], idx) => (
          <g key={idx} transform={`translate(${px}, ${py}) scale(${sc})`}>
            {/* Lit left slope */}
            <polygon points="0,-13 -12,6 0,6" fill="#d9e2b6" stroke="#2c3a22" strokeWidth="1" />
            {/* Shaded right slope */}
            <polygon points="0,-13 12,6 0,6" fill="#5e7a47" stroke="#2c3a22" strokeWidth="1" />
            {/* Snow/sun ridge highlight */}
            <polygon points="0,-13 -4,-6 0,-7 3,-6" fill="#f8fafc" opacity="0.82" />
          </g>
        ))}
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
                className={`nautical-btn speed-btn ${spd === 4 ? 'desktop-ipad-only' : ''} ${campaign.timeScale === spd ? 'active' : ''}`}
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
            className={`nautical-btn desktop-ipad-only ${showHydroLayer ? 'active' : ''}`}
            style={{ minHeight: 48, padding: '4px 10px', fontSize: 14 }}
            onClick={() => setShowHydroLayer((v) => !v)}
            title="開關淺灘、暗礁與深水航道圖層（不影響水文判定）"
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <Layers size={14} /> 水文圖層
            </span>
          </button>

          <button type="button" className="icon-btn desktop-ipad-only" title="手動存檔" onClick={triggerSave}>
            <Save size={18} />
          </button>
          {hasSave && (
            <button type="button" className="icon-btn desktop-ipad-only" title="讀取存檔" onClick={triggerLoad}>
              <FolderOpen size={18} />
            </button>
          )}
          <button
            type="button"
            className="nautical-btn"
            style={{ minHeight: 48, padding: '4px 10px', fontSize: 14 }}
            onClick={() => setDrawerOpen((v) => !v)}
          >
            {drawerOpen ? '收合' : '艦隊'}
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
                <stop offset="0%" stopColor="#4f86b8" />
                <stop offset="50%" stopColor="#3c73a6" />
                <stop offset="100%" stopColor="#2c5f91" />
              </linearGradient>
              <linearGradient id="landFill" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#7fa162" />
                <stop offset="55%" stopColor="#65884d" />
                <stop offset="100%" stopColor="#4f703b" />
              </linearGradient>
              <pattern id="oceanWaveStipple" width="44" height="24" patternUnits="userSpaceOnUse">
                <path
                  d="M 4 10 Q 9 7 14 10 T 24 10"
                  fill="none"
                  stroke="rgba(224, 242, 254, 0.22)"
                  strokeWidth="1.2"
                  strokeLinecap="round"
                />
                <path
                  d="M 24 20 Q 29 17 34 20 T 44 20"
                  fill="none"
                  stroke="rgba(186, 230, 253, 0.18)"
                  strokeWidth="1.1"
                  strokeLinecap="round"
                />
                <circle cx="35" cy="7" r="0.9" fill="rgba(255,255,255,0.22)" />
                <circle cx="11" cy="19" r="0.9" fill="rgba(255,255,255,0.18)" />
              </pattern>
              <pattern
                id="shoalStipple"
                width="10"
                height="10"
                patternUnits="userSpaceOnUse"
              >
                <circle cx="2.5" cy="2.5" r="1.15" fill="rgba(255,255,255,0.52)" />
                <circle cx="7.5" cy="7.5" r="1.0" fill="rgba(14, 116, 144, 0.35)" />
              </pattern>
              {campaign.landPolygons.map((poly) => (
                <clipPath key={`clip-${poly.id}`} id={`clip-${poly.id}`}>
                  <polygon points={poly.points.map((pt) => pt.join(',')).join(' ')} />
                </clipPath>
              ))}
            </defs>

            {/* Base Map: High-Resolution Illustrated Sea Chart OR Procedural Vector Chart */}
            {hasChartImage ? (
              <image
                href={campaign.mapImage}
                x="0"
                y="0"
                width={CAMPAIGN_CONFIG.mapWidth}
                height={CAMPAIGN_CONFIG.mapHeight}
                preserveAspectRatio="xMidYMid slice"
              />
            ) : (
              <>
                {/* Ocean chart background + classic engraved wave stippling */}
                <rect width={CAMPAIGN_CONFIG.mapWidth} height={CAMPAIGN_CONFIG.mapHeight} fill="url(#seaChartBg)" />
                <rect width={CAMPAIGN_CONFIG.mapWidth} height={CAMPAIGN_CONFIG.mapHeight} fill="url(#oceanWaveStipple)" />

                {/* Antique Nautical Rhumb Lines radiating from chart center */}
                <g opacity="0.12" stroke="#fef3c7" strokeWidth="1">
                  {[0, 30, 60, 90, 120, 150].map((deg) => (
                    <line
                      key={`rhumb-${deg}`}
                      x1={500 - Math.cos((deg * Math.PI) / 180) * 650}
                      y1={353 - Math.sin((deg * Math.PI) / 180) * 650}
                      x2={500 + Math.cos((deg * Math.PI) / 180) * 650}
                      y2={353 + Math.sin((deg * Math.PI) / 180) * 650}
                    />
                  ))}
                </g>

                {/* Decorative Antique Cartographic Sea Serpent Ornament in corner open water */}
                <g transform="translate(88, 632) scale(0.85)" opacity="0.58" style={{ pointerEvents: 'none' }}>
                  <path
                    d="M 0 12 Q 12 -4 24 10 T 48 8 T 70 12 Q 78 6 84 12"
                    fill="none"
                    stroke="#c4b5fd"
                    strokeWidth="4.5"
                    strokeLinecap="round"
                  />
                  <path
                    d="M 4 8 L 8 2 L 12 8 M 28 7 L 32 1 L 36 7 M 52 8 L 56 2 L 60 8"
                    fill="none"
                    stroke="#fde047"
                    strokeWidth="1.6"
                  />
                  <circle cx="2" cy="10" r="2.2" fill="#f43f5e" />
                </g>

                {/* Subtle nautical lat/lon grid */}
                {[140, 280, 420, 560].map((y) => (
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
              </>
            )}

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
                      fill="rgba(186, 230, 253, 0.42)"
                      stroke="rgba(224, 242, 254, 0.78)"
                      strokeWidth="1.5"
                      strokeDasharray="5 4"
                    />
                    <circle cx={sh.x} cy={sh.y} r={sh.radius} fill="url(#shoalStipple)" />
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

            {/* Coastline Landmass Polygons & Place Labels (only for custom vector maps without illustrated chart image) */}
            {!hasChartImage &&
              campaign.landPolygons.map((poly) => {
                const pts = poly.points.map((pt) => pt.join(',')).join(' ');
                return (
                  <g key={poly.id}>
                    {/* Outer shallow coastal surf halo */}
                    <polygon
                      points={pts}
                      fill="none"
                      stroke="rgba(186, 230, 253, 0.42)"
                      strokeWidth="11"
                      strokeLinejoin="round"
                    />
                    {/* Sandy coastal beach rim */}
                    <polygon
                      points={pts}
                      fill="none"
                      stroke="#d9c38e"
                      strokeWidth="5"
                      strokeLinejoin="round"
                    />
                    {/* Lush antique-atlas highland terrain */}
                    <polygon
                      points={pts}
                      fill="url(#landFill)"
                      stroke="#24301b"
                      strokeWidth="2.2"
                      strokeLinejoin="round"
                    />
                    {renderLandRelief(poly)}
                  </g>
                );
              })}

            {/* Circular Islands (if any in scenario/editor) */}
            {!hasChartImage &&
              campaign.islands.map((isl) => (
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

            {/* Geographic Place Labels (only for custom vector maps) */}
            {!hasChartImage &&
              campaign.mapLabels.map((lb) => (
                <text
                  key={lb.id}
                  x={lb.x}
                  y={lb.y}
                  textAnchor="middle"
                  fontSize={lb.kind === 'land' ? '16' : '11.5'}
                  fontWeight="900"
                  fontFamily="Georgia, 'Noto Serif TC', serif"
                  fill={lb.kind === 'land' ? '#fef9e7' : 'rgba(224, 242, 254, 0.92)'}
                  stroke={lb.kind === 'land' ? '#24301b' : 'rgba(15, 23, 42, 0.5)'}
                  strokeWidth={lb.kind === 'land' ? '3.2' : '2'}
                  paintOrder="stroke"
                  letterSpacing="0.08em"
                  style={{ pointerEvents: 'none' }}
                >
                  {lb.text}
                </text>
              ))}

            {/* Architectural Coastal Town Ports ('港') & Walled Stone Fortresses ('堡') */}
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
                  {hasChartImage ? (
                    /* Clean interactive hotspot ring aligned over the printed chart's port/fort symbol */
                    <g>
                      <circle
                        r={port.isFort ? 22 : 17}
                        fill={
                          port.team === 'player'
                            ? 'rgba(29, 78, 216, 0.14)'
                            : port.team === 'enemy'
                              ? 'rgba(185, 28, 28, 0.14)'
                              : 'rgba(71, 85, 105, 0.12)'
                        }
                        stroke={color}
                        strokeWidth={port.isFort ? 2.6 : 2}
                        strokeDasharray={port.isFort ? '5 3' : undefined}
                      />
                      {hasRepairing && (
                        <text x="16" y="-10" fontSize="12">
                          🔧
                        </text>
                      )}
                      <rect
                        x="-24"
                        y="17"
                        width="48"
                        height="13"
                        rx="4"
                        fill="rgba(255,251,235,0.92)"
                        stroke={color}
                        strokeWidth="0.9"
                      />
                      <text x="0" y="26.5" textAnchor="middle" fontSize="8.8" fontWeight="900" fill={color}>
                        補{Math.round(port.supply)}%
                      </text>
                    </g>
                  ) : (
                    <>
                      {port.isFort ? (
                        /* Walled Stone Bastion Fortress with 4 corner towers */
                        <g>
                          <rect x="-17" y="-14" width="34" height="28" rx="3" fill="#e2d5b8" stroke="#1e293b" strokeWidth="2" />
                          <rect x="-20" y="-17" width="8" height="8" fill="#cbd5e1" stroke="#1e293b" strokeWidth="1.5" />
                          <rect x="12" y="-17" width="8" height="8" fill="#cbd5e1" stroke="#1e293b" strokeWidth="1.5" />
                          <rect x="-20" y="9" width="8" height="8" fill="#cbd5e1" stroke="#1e293b" strokeWidth="1.5" />
                          <rect x="12" y="9" width="8" height="8" fill="#cbd5e1" stroke="#1e293b" strokeWidth="1.5" />
                          <rect x="-10" y="-8" width="20" height="16" fill={color} opacity="0.22" stroke={color} strokeWidth="1.6" />
                          <text x="0" y="4.5" textAnchor="middle" fontSize="11.5" fontWeight="900" fill={color}>
                            堡
                          </text>
                        </g>
                      ) : (
                        /* Miniature Coastal Harbor Town Blocks */
                        <g>
                          <rect x="-16" y="-12" width="32" height="24" rx="5" fill="#f5e6c4" stroke={color} strokeWidth="2.4" />
                          <rect x="-11" y="-8" width="7" height="6" fill="#c2410c" stroke="#1e293b" strokeWidth="0.8" />
                          <rect x="4" y="-8" width="7" height="6" fill="#b45309" stroke="#1e293b" strokeWidth="0.8" />
                          <rect x="-11" y="2" width="6" height="6" fill="#64748b" stroke="#1e293b" strokeWidth="0.8" />
                          <rect x="5" y="2" width="6" height="6" fill="#c2410c" stroke="#1e293b" strokeWidth="0.8" />
                          <circle r="7.5" fill="#fef3c7" stroke={color} strokeWidth="1.4" />
                          <text x="0" y="3.8" textAnchor="middle" fontSize="10" fontWeight="900" fill={color}>
                            港
                          </text>
                        </g>
                      )}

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
                    </>
                  )}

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

            {/* Top-Right Dynamic Wind Compass Overlay */}
            {hasChartImage ? (
              <g transform="translate(918, 108)" style={{ pointerEvents: 'none' }}>
                <g transform={`rotate(${campaign.windDirDeg})`}>
                  <line x1="0" y1="18" x2="0" y2="-18" stroke="#0284c7" strokeWidth="3.2" strokeLinecap="round" />
                  <polygon points="0,-24 -5.5,-13 5.5,-13" fill="#0284c7" />
                </g>
                <rect x="-28" y="34" width="56" height="14" rx="4" fill="rgba(255, 251, 235, 0.92)" stroke="#785c34" strokeWidth="1" />
                <text x="0" y="44" textAnchor="middle" fontSize="9" fontWeight="900" fill="#451a03">
                  風 {campaign.windSpeedKnots}kt
                </text>
              </g>
            ) : (
              <>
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

                {/* Bottom-Right Map Legend (for custom vector maps) */}
                <g transform="translate(748, 626)">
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
              </>
            )}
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
                        style={{ minHeight: 48, padding: '6px 10px', fontSize: 14 }}
                        onClick={() => onOrderReturnPort(selectedFleet.id)}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <Anchor size={14} /> 回港
                        </span>
                      </button>
                      {selectedFleet.shipIds.length >= 2 && (
                        <button
                          type="button"
                          className="nautical-btn"
                          style={{ minHeight: 48, padding: '6px 10px', fontSize: 14 }}
                          onClick={() => onSplitFleet(selectedFleet.id)}
                        >
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <Scissors size={14} /> 分艦
                          </span>
                        </button>
                      )}
                      {mergeCandidate && (
                        <button
                          type="button"
                          className="nautical-btn active"
                          style={{ minHeight: 48, padding: '6px 10px', fontSize: 14 }}
                          onClick={() => onMergeFleets(selectedFleet.id, mergeCandidate.id)}
                        >
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <GitMerge size={14} /> 合併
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
