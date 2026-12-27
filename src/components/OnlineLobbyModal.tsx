import React, { useState } from 'react';
import { Check, Copy, Link2, Radio, Swords, Tablet, Wifi, X } from 'lucide-react';
import {
  FLEET_MODES,
  FleetModeId,
  SEA_STATE_PRESETS,
  SHIP_CLASS_SPECS,
  SeaStateId,
  ShipClassId,
} from '../game/types';
import { NetConnectionStatus, NetMatchConfig, NetRole } from '../game/multiplayer';

interface OnlineLobbyModalProps {
  role: NetRole;
  status: NetConnectionStatus;
  roomCode: string;
  errorMsg: string;
  initialJoinCode?: string;
  defaultConfig: NetMatchConfig;
  onHostRoom: () => void;
  onJoinRoom: (code: string) => void;
  onStartMatch: (config: NetMatchConfig) => void;
  onDisconnect: () => void;
  onClose: () => void;
}

const FLEET_LIST: FleetModeId[] = ['1v1', '2v2', '2v1', '1v2'];
const CLASS_LIST: ShipClassId[] = ['small', 'medium', 'large'];

export const OnlineLobbyModal: React.FC<OnlineLobbyModalProps> = ({
  role,
  status,
  roomCode,
  errorMsg,
  initialJoinCode,
  defaultConfig,
  onHostRoom,
  onJoinRoom,
  onStartMatch,
  onDisconnect,
  onClose,
}) => {
  const [joinInput, setJoinInput] = useState(initialJoinCode ?? '');
  const [config, setConfig] = useState<NetMatchConfig>(defaultConfig);
  const [copied, setCopied] = useState(false);

  const inviteUrl = roomCode
    ? `${window.location.origin}${window.location.pathname}?join=${roomCode}`
    : '';

  const copyInvite = () => {
    if (!inviteUrl) return;
    navigator.clipboard?.writeText(inviteUrl).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const isConnected = status === 'connected';

  return (
    <div className="modal-backdrop">
      <div
        className="modal-card modal-card-wide"
        style={{ maxWidth: 860 }}
        role="dialog"
        aria-modal="true"
        aria-label="線上雙人對戰大廳"
      >
        <div className="modal-header-row">
          <h2 className="modal-title" style={{ margin: 0, fontSize: 20 }}>
            <Wifi size={22} color="#38bdf8" />
            線上雙人對戰（支援 iPad / iPhone / 電腦跨裝置即時連線）
          </h2>
          <button
            type="button"
            className="icon-btn"
            aria-label="關閉連線大廳"
            onClick={() => {
              onDisconnect();
              onClose();
            }}
          >
            <X size={18} />
          </button>
        </div>

        <div className="setup-columns">
          {/* LEFT: HOST OR JOIN CONNECTION */}
          <div className="setup-col">
            <div className="encounter-box" style={{ gap: 10 }}>
              <div className="option-label" style={{ marginBottom: 0 }}>
                方式一：建立對戰房間（房主・指揮藍金皇家艦隊）
              </div>
              {role !== 'host' || status === 'idle' || status === 'error' ? (
                <button
                  type="button"
                  className="primary-cta"
                  style={{ marginTop: 0, minHeight: 46, fontSize: 15 }}
                  onClick={onHostRoom}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Radio size={17} /> 建立線上房間（產生 4 碼房號）
                  </span>
                </button>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '10px 14px',
                      borderRadius: 12,
                      background: 'rgba(56, 189, 248, 0.14)',
                      border: '1px solid rgba(56, 189, 248, 0.5)',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 11, color: '#bae6fd' }}>房間代碼（在 iPad 輸入此 4 碼）</div>
                      <div
                        style={{
                          fontSize: 30,
                          fontWeight: 900,
                          letterSpacing: '0.18em',
                          color: '#fef08a',
                        }}
                      >
                        {roomCode}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="nautical-btn"
                      style={{ minHeight: 44 }}
                      onClick={copyInvite}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                        {copied ? <Check size={15} color="#4ade80" /> : <Copy size={15} />}
                        {copied ? '已複製' : '複製邀請連結'}
                      </span>
                    </button>
                  </div>
                  <div style={{ fontSize: 12, color: isConnected ? '#86efac' : '#fde047', fontWeight: 700 }}>
                    {status === 'creating' && '⏳ 正在向連線伺服器註冊房間…'}
                    {status === 'waiting' && `🟡 等待 iPad 對手加入房間 ${roomCode}…`}
                    {status === 'connected' && '🟢 對手已連線就緒！點擊下方即可開戰！'}
                  </div>
                </div>
              )}
            </div>

            <div className="encounter-box" style={{ gap: 10 }}>
              <div className="option-label" style={{ marginBottom: 0 }}>
                方式二：加入房間（iPad / 訪客・指揮紅黑海盜艦隊）
              </div>
              <div className="control-row">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={4}
                  value={joinInput}
                  onChange={(e) => setJoinInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="輸入 4 碼房號"
                  style={{
                    flex: 1,
                    minHeight: 48,
                    padding: '8px 14px',
                    borderRadius: 12,
                    border: '1px solid rgba(240, 201, 110, 0.45)',
                    background: 'rgba(0, 0, 0, 0.4)',
                    color: '#fef08a',
                    fontSize: 20,
                    fontWeight: 800,
                    letterSpacing: '0.16em',
                    textAlign: 'center',
                  }}
                />
                <button
                  type="button"
                  className="nautical-btn active"
                  style={{ minHeight: 48, padding: '0 18px' }}
                  disabled={joinInput.length < 4 || status === 'connecting'}
                  onClick={() => onJoinRoom(joinInput)}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <Link2 size={16} />
                    {status === 'connecting' ? '連線中…' : '加入房間'}
                  </span>
                </button>
              </div>
              {role === 'guest' && isConnected && (
                <div style={{ fontSize: 13, color: '#86efac', fontWeight: 700 }}>
                  🟢 已連上房間 {roomCode}！等待房主點擊「開始線上對戰」…
                </div>
              )}
            </div>

            {errorMsg && (
              <div
                style={{
                  padding: '8px 12px',
                  borderRadius: 10,
                  background: 'rgba(220, 38, 38, 0.2)',
                  border: '1px solid rgba(248, 113, 113, 0.6)',
                  color: '#fecaca',
                  fontSize: 12,
                  fontWeight: 700,
                }}
              >
                ⚠️ {errorMsg}
              </div>
            )}
          </div>

          {/* RIGHT: MATCH CONFIGURATION (HOST) */}
          <div className="setup-col">
            <div className="option-group">
              <div className="option-label">對戰艦數（房主 vs iPad 對手）</div>
              <div className="option-grid-4">
                {FLEET_LIST.map((fid) => (
                  <button
                    key={fid}
                    type="button"
                    className={`nautical-btn ${config.fleetMode === fid ? 'active' : ''}`}
                    onClick={() => setConfig({ ...config, fleetMode: fid })}
                  >
                    <span>{FLEET_MODES[fid].label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="option-group">
              <div className="option-label">房主艦種（藍金皇家艦隊）</div>
              <div className="option-grid">
                {CLASS_LIST.map((cid) => (
                  <button
                    key={cid}
                    type="button"
                    className={`nautical-btn ${config.hostClass === cid ? 'active' : ''}`}
                    onClick={() => setConfig({ ...config, hostClass: cid })}
                  >
                    <span>{SHIP_CLASS_SPECS[cid].label}</span>
                    <span className="sub-hint">{SHIP_CLASS_SPECS[cid].cannonsPerSide}砲</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="option-group">
              <div className="option-label">對手艦種（紅黑海盜艦隊）</div>
              <div className="option-grid">
                {CLASS_LIST.map((cid) => (
                  <button
                    key={cid}
                    type="button"
                    className={`nautical-btn ${config.guestClass === cid ? 'active' : ''}`}
                    onClick={() => setConfig({ ...config, guestClass: cid })}
                  >
                    <span>{SHIP_CLASS_SPECS[cid].label}</span>
                    <span className="sub-hint">{SHIP_CLASS_SPECS[cid].cannonsPerSide}砲</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="option-group">
              <div className="option-label">對戰海象</div>
              <div className="option-grid">
                {(Object.keys(SEA_STATE_PRESETS) as SeaStateId[]).map((sid) => (
                  <button
                    key={sid}
                    type="button"
                    className={`nautical-btn ${config.seaState === sid ? 'active' : ''}`}
                    onClick={() => setConfig({ ...config, seaState: sid })}
                  >
                    <span>{SEA_STATE_PRESETS[sid].label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="tips-box" style={{ marginTop: 2, padding: '8px 10px', fontSize: 11.5 }}>
              <Tablet size={13} style={{ verticalAlign: '-2px' }} /> <strong>iPad 對戰步驟：</strong>
              任一方先建立房間取得 4 碼房號，另一台 iPad 開啟同一網址並輸入房號（或直接點擊複製的邀請連結），連線後即採 WebRTC 點對點即時同步 3D 海戰！
            </div>
          </div>
        </div>

        {/* FOOTER */}
        <div className="setup-footer-row">
          {role === 'host' && isConnected ? (
            <button
              type="button"
              className="primary-cta"
              style={{ flex: 1, marginTop: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}
              onClick={() => onStartMatch(config)}
            >
              <Swords size={19} />
              立即開始線上雙人海戰！
            </button>
          ) : (
            <div style={{ flex: 1, fontSize: 13, color: 'var(--text-muted)' }}>
              {role === 'guest' && isConnected
                ? '已連線成功！等待房主啟動對戰…'
                : '建立或加入房間完成連線後即可開戰'}
            </div>
          )}
          <button
            type="button"
            className="nautical-btn"
            style={{ minHeight: 48, padding: '0 16px' }}
            onClick={() => {
              onDisconnect();
              onClose();
            }}
          >
            取消返回
          </button>
        </div>
      </div>
    </div>
  );
};
