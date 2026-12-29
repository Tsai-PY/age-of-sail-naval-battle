import React, { useState } from 'react';
import { Copy, Play, Trash2, Upload, X } from 'lucide-react';
import { ADMIRAL_LIST, ADMIRAL_PROFILES, AdmiralId } from '../campaign/admirals';
import { BUILTIN_SCENARIOS, CampaignScenario } from '../campaign/scenarios';
import { CAMPAIGN_CONFIG } from '../campaign/types';
import { SEA_STATE_PRESETS, SeaStateId } from '../game/types';

type EditorTool =
  | 'island'
  | 'shoal'
  | 'port_player'
  | 'port_enemy'
  | 'port_neutral'
  | 'fleet_player'
  | 'fleet_enemy'
  | 'erase';

interface ScenarioEditorModalProps {
  onPlayScenario: (scenario: CampaignScenario) => void;
  onClose: () => void;
}

const TOOL_OPTIONS: { id: EditorTool; label: string }[] = [
  { id: 'island', label: '🏝️ 島嶼' },
  { id: 'shoal', label: '🌊 淺灘' },
  { id: 'port_player', label: '⚓ 我方港' },
  { id: 'port_enemy', label: '🏴 敵方港' },
  { id: 'port_neutral', label: '🏳️ 中立港' },
  { id: 'fleet_player', label: '⛵ 我方艦隊' },
  { id: 'fleet_enemy', label: '☠️ 敵方艦隊' },
  { id: 'erase', label: '🧹 擦除' },
];

export const ScenarioEditorModal: React.FC<ScenarioEditorModalProps> = ({
  onPlayScenario,
  onClose,
}) => {
  const [scenario, setScenario] = useState<CampaignScenario>(() =>
    structuredClone(BUILTIN_SCENARIOS[0])
  );
  const [tool, setTool] = useState<EditorTool>('island');
  const [jsonText, setJsonText] = useState('');
  const [showJson, setShowJson] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const flash = (msg: string) => {
    setStatusMsg(msg);
    setTimeout(() => setStatusMsg(null), 2200);
  };

  const handleCanvasClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.round(((e.clientX - rect.left) / rect.width) * CAMPAIGN_CONFIG.mapWidth);
    const y = Math.round(((e.clientY - rect.top) / rect.height) * CAMPAIGN_CONFIG.mapHeight);

    setScenario((prev) => {
      const next = structuredClone(prev);
      const idSuffix = Date.now().toString(36).slice(-4);

      if (tool === 'erase') {
        next.islands = next.islands.filter((i) => Math.hypot(i.x - x, i.y - y) > i.radius + 12);
        next.shoals = next.shoals.filter((s) => Math.hypot(s.x - x, s.y - y) > s.radius + 12);
        next.ports = next.ports.filter((p) => Math.hypot(p.x - x, p.y - y) > 26);
        next.fleets = next.fleets.filter((f) => Math.hypot(f.x - x, f.y - y) > 28);
      } else if (tool === 'island') {
        next.islands.push({ id: `isl-${idSuffix}`, name: `自訂島嶼`, x, y, radius: 46 });
      } else if (tool === 'shoal') {
        next.shoals.push({ id: `sh-${idSuffix}`, name: `自訂淺灘`, x, y, radius: 52 });
      } else if (tool === 'port_player' || tool === 'port_enemy' || tool === 'port_neutral') {
        const team = tool === 'port_player' ? 'player' : tool === 'port_enemy' ? 'enemy' : 'neutral';
        next.ports.push({
          id: `port-${idSuffix}`,
          name: team === 'player' ? '我方自訂港' : team === 'enemy' ? '敵方自訂港' : '中立自訂港',
          team,
          x,
          y,
          supply: 80,
        });
      } else if (tool === 'fleet_player' || tool === 'fleet_enemy') {
        const team = tool === 'fleet_player' ? 'player' : 'enemy';
        const hasFlag = next.fleets
          .filter((f) => f.team === team)
          .some((f) => f.ships.some((s) => s.isFlagship));
        next.fleets.push({
          id: `${team === 'player' ? 'pf' : 'ef'}-${idSuffix}`,
          name: team === 'player' ? '我方自訂艦隊' : '敵方自訂艦隊',
          team,
          x,
          y,
          ships: [
            {
              name: !hasFlag
                ? team === 'player'
                  ? '我方旗艦'
                  : '敵方旗艦'
                : team === 'player'
                  ? '巡防艦'
                  : '海盜艦',
              shipClass: !hasFlag ? 'large' : 'medium',
              isFlagship: !hasFlag,
            },
            { name: team === 'player' ? '護衛艇' : '快艇', shipClass: 'small' },
          ],
        });
      }
      return next;
    });
  };

  const handleExportJson = () => {
    const str = JSON.stringify(scenario, null, 2);
    setJsonText(str);
    setShowJson(true);
    navigator.clipboard?.writeText(str).catch(() => {});
    flash('已匯出情境 JSON（並複製至剪貼簿）');
  };

  const handleImportJson = () => {
    try {
      const parsed = JSON.parse(jsonText) as CampaignScenario;
      if (!parsed.name || !Array.isArray(parsed.fleets) || !Array.isArray(parsed.ports)) {
        flash('JSON 格式不符：缺少 name / fleets / ports');
        return;
      }
      setScenario(parsed);
      setShowJson(false);
      flash('已成功載入 JSON 情境！');
    } catch {
      flash('JSON 解析失敗，請檢查語法');
    }
  };

  const canPlay =
    scenario.fleets.some((f) => f.team === 'player' && f.ships.length > 0) &&
    scenario.fleets.some((f) => f.team === 'enemy' && f.ships.length > 0);

  return (
    <div
      className="modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card" style={{ maxWidth: 820 }} role="dialog" aria-modal="true" aria-label="戰役情境編輯器">
        <div className="modal-header-row">
          <h2 className="modal-title" style={{ margin: 0, fontSize: 20 }}>
            🗺️ 戰役情境編輯器
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="關閉編輯器">
            <X size={20} />
          </button>
        </div>

        <div className="modal-scroll-body">

        {/* Scenario Metadata Row */}
        <div className="control-row" style={{ flexWrap: 'wrap', marginBottom: 10 }}>
          <input
            type="text"
            value={scenario.name}
            onChange={(e) => setScenario({ ...scenario, name: e.target.value })}
            placeholder="情境名稱"
            style={{
              flex: 1,
              minWidth: 160,
              padding: '8px 12px',
              borderRadius: 10,
              border: '1px solid rgba(255,255,255,0.2)',
              background: 'rgba(0,0,0,0.35)',
              color: '#fff',
            }}
          />
          <select
            value={scenario.defaultAdmiral}
            onChange={(e) =>
              setScenario({ ...scenario, defaultAdmiral: e.target.value as AdmiralId })
            }
            style={{
              padding: '8px 10px',
              borderRadius: 10,
              border: '1px solid rgba(255,255,255,0.2)',
              background: '#0b2238',
              color: '#fff',
            }}
          >
            {ADMIRAL_LIST.map((aid) => (
              <option key={aid} value={aid}>
                敵帥：{ADMIRAL_PROFILES[aid].name}
              </option>
            ))}
          </select>
          <select
            value={scenario.defaultSeaState}
            onChange={(e) =>
              setScenario({ ...scenario, defaultSeaState: e.target.value as SeaStateId })
            }
            style={{
              padding: '8px 10px',
              borderRadius: 10,
              border: '1px solid rgba(255,255,255,0.2)',
              background: '#0b2238',
              color: '#fff',
            }}
          >
            {(Object.keys(SEA_STATE_PRESETS) as SeaStateId[]).map((sid) => (
              <option key={sid} value={sid}>
                海象：{SEA_STATE_PRESETS[sid].label}
              </option>
            ))}
          </select>
        </div>

        {/* Tool Palette */}
        <div className="control-row" style={{ flexWrap: 'wrap', marginBottom: 8 }}>
          {TOOL_OPTIONS.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`nautical-btn ${tool === t.id ? 'active' : ''}`}
              style={{ minHeight: 48, padding: '6px 10px', fontSize: 14 }}
              onClick={() => setTool(t.id)}
            >
              {t.label}
            </button>
          ))}
          <button
            type="button"
            className="nautical-btn"
            style={{ minHeight: 48, padding: '6px 10px', fontSize: 14 }}
            onClick={() =>
              setScenario({
                ...scenario,
                landPolygons: [],
                channels: [],
                mapLabels: [],
                islands: [],
                shoals: [],
                reefs: [],
                ports: [],
                fleets: [],
              })
            }
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <Trash2 size={13} /> 清空地圖
            </span>
          </button>
        </div>

        {/* Interactive Mini Parchment Editor Canvas */}
        <svg
          viewBox={`0 0 ${CAMPAIGN_CONFIG.mapWidth} ${CAMPAIGN_CONFIG.mapHeight}`}
          onClick={handleCanvasClick}
          style={{
            width: '100%',
            maxHeight: 320,
            borderRadius: 12,
            border: '2px solid rgba(240,201,110,0.55)',
            background: '#ead4a4',
            cursor: 'crosshair',
            display: 'block',
          }}
        >
          {scenario.shoals.map((s) => (
            <circle
              key={s.id}
              cx={s.x}
              cy={s.y}
              r={s.radius}
              fill="rgba(14,116,144,0.22)"
              stroke="#0e7490"
              strokeWidth="2"
              strokeDasharray="6 4"
            />
          ))}
          {scenario.islands.map((i) => (
            <circle key={i.id} cx={i.x} cy={i.y} r={i.radius} fill="#9c9362" stroke="#574e2c" strokeWidth="2.5" />
          ))}
          {scenario.ports.map((p) => (
            <g key={p.id} transform={`translate(${p.x}, ${p.y})`}>
              <circle
                r="14"
                fill="#fef3c7"
                stroke={p.team === 'player' ? '#1d4ed8' : p.team === 'enemy' ? '#b91c1c' : '#0f766e'}
                strokeWidth="3"
              />
              <text x="0" y="4" textAnchor="middle" fontSize="11" fontWeight="900" fill="#1e293b">
                港
              </text>
            </g>
          ))}
          {scenario.fleets.map((f) => (
            <g key={f.id} transform={`translate(${f.x}, ${f.y})`}>
              <polygon
                points="0,-13 11,8 0,4 -11,8"
                fill={f.team === 'player' ? '#1d4ed8' : '#b91c1c'}
                stroke="#fef3c7"
                strokeWidth="1.5"
              />
            </g>
          ))}
        </svg>

        {statusMsg && (
          <div style={{ marginTop: 8, fontSize: 12, color: '#86efac', fontWeight: 700 }}>{statusMsg}</div>
        )}

        {showJson && (
          <div style={{ marginTop: 10 }}>
            <textarea
              rows={5}
              value={jsonText}
              onChange={(e) => setJsonText(e.target.value)}
              placeholder="在此貼上情境 JSON..."
              style={{
                width: '100%',
                borderRadius: 10,
                padding: 8,
                background: 'rgba(0,0,0,0.45)',
                color: '#e2e8f0',
                border: '1px solid rgba(255,255,255,0.2)',
                fontSize: 16,
                fontFamily: 'monospace',
              }}
            />
            <button
              type="button"
              className="nautical-btn"
              style={{ marginTop: 8, minHeight: 48 }}
              onClick={handleImportJson}
            >
              套用此 JSON 情境
            </button>
          </div>
        )}
        </div>

        <div className="setup-footer-row" style={{ flexWrap: 'wrap' }}>
          <button
            type="button"
            className="primary-cta"
            style={{ flex: 1, marginTop: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
            disabled={!canPlay}
            onClick={() => onPlayScenario(scenario)}
          >
            <Play size={18} />
            {canPlay ? '立即載入此情境開戰' : '請至少放置雙方各 1 支艦隊'}
          </button>
          <button type="button" className="nautical-btn" style={{ minHeight: 52 }} onClick={handleExportJson}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Copy size={15} /> 匯出 JSON
            </span>
          </button>
          <button
            type="button"
            className="nautical-btn"
            style={{ minHeight: 52 }}
            onClick={() => setShowJson((v) => !v)}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Upload size={15} /> 匯入 JSON
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
