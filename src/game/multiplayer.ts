import Peer, { DataConnection } from 'peerjs';
import { AmmoType, FleetModeId, GamePhase, SeaStateId, ShipClassId } from './types';

export type NetRole = 'offline' | 'host' | 'guest';
export type NetConnectionStatus = 'idle' | 'creating' | 'waiting' | 'connecting' | 'connected' | 'error';

export interface NetMatchConfig {
  seaState: SeaStateId;
  fleetMode: FleetModeId;
  hostClass: ShipClassId;
  guestClass: ShipClassId;
}

export interface NetShipSync {
  uid: string;
  team: 'player' | 'enemy';
  x: number;
  z: number;
  vx: number;
  vz: number;
  heading: number;
  waterSpeed: number;
  rudder: number;
  sailLevel: number;
  hullHp: number;
  sailHp: number;
  crew: number;
  flooding: number;
  portReloadTimer: number;
  starboardReloadTimer: number;
  sinking: boolean;
  sinkDepth: number;
}

export interface NetVfxEvent {
  type: 'fire' | 'hit' | 'splash';
  x: number;
  y: number;
  z: number;
  dx?: number;
  dy?: number;
  dz?: number;
  targetUid?: string;
  hitHull?: boolean;
}

export interface NetDeckUnit {
  id: number;
  side: 'host' | 'guest';
  role: 'swordsman' | 'musketeer';
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  facing: number; // 1 = right/down, -1 = left/up
  attackAnim: number;
}

export interface NetDeckTracer {
  id: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  ttl: number;
  isVolley?: boolean;
}

export interface NetDeckSlash {
  id: number;
  x: number;
  y: number;
  ttl: number;
}

export type NetPacket =
  | {
      kind: 'match_start';
      config: NetMatchConfig;
      windDirRad: number;
      currentDirRad: number;
    }
  | {
      kind: 'state';
      simTime: number;
      elapsedSeconds: number;
      phase: GamePhase;
      windDirRad: number;
      windSpeedKnots: number;
      currentDirRad: number;
      currentSpeedKnots: number;
      ships: NetShipSync[];
      vfx: NetVfxEvent[];
      eventText?: string;
      eventTone?: 'hit' | 'danger' | 'info';
    }
  | {
      kind: 'guest_input';
      rudderTarget: number; // -1, 0, +1
      sailLevel?: number;
      sailStepDelta?: number;
      fireSide?: 'port' | 'starboard' | 'auto';
      ammo?: AmmoType;
      switchShipIndex?: number;
      switchShipNext?: boolean;
      initiateBoarding?: boolean;
    }
  | {
      kind: 'boarding_start';
      hostShipUid: string;
      guestShipUid: string;
      winChancePct: number;
    }
  | {
      kind: 'boarding_order';
      stance?: 'charge' | 'hold';
      volley?: boolean;
    }
  | {
      kind: 'boarding_sync';
      units: NetDeckUnit[];
      tracers: NetDeckTracer[];
      slashes: NetDeckSlash[];
      hostStance: 'charge' | 'hold';
      guestStance: 'charge' | 'hold';
      hostVolleyCd: number;
      guestVolleyCd: number;
      speed2x: boolean;
    }
  | {
      kind: 'boarding_result';
      winnerSide: 'host' | 'guest';
      hostRemCrew: number;
      guestRemCrew: number;
    }
  | {
      kind: 'boarding_choice';
      choice: 'capture' | 'scuttle';
    }
  | {
      kind: 'rematch_request';
    };

const PEER_PREFIX = 'blocksail-duel-room-';

export function generateRoomCode(): string {
  return String(Math.floor(1000 + Math.random() * 9000));
}

export class OnlineMultiplayerManager {
  private peer: Peer | null = null;
  private conn: DataConnection | null = null;
  public role: NetRole = 'offline';
  public roomCode = '';
  public status: NetConnectionStatus = 'idle';
  public errorMsg = '';

  private onStatusChange: (status: NetConnectionStatus, roomCode: string, errorMsg?: string) => void;
  private onPacket: (packet: NetPacket) => void;

  constructor(
    onStatusChange: (status: NetConnectionStatus, roomCode: string, errorMsg?: string) => void,
    onPacket: (packet: NetPacket) => void
  ) {
    this.onStatusChange = onStatusChange;
    this.onPacket = onPacket;
  }

  private setStatus(status: NetConnectionStatus, errorMsg = '') {
    this.status = status;
    this.errorMsg = errorMsg;
    this.onStatusChange(status, this.roomCode, errorMsg);
  }

  public hostRoom(preferredCode?: string) {
    this.disconnect();
    this.role = 'host';
    this.roomCode = preferredCode ?? generateRoomCode();
    this.setStatus('creating');

    const peerId = `${PEER_PREFIX}${this.roomCode}`;
    const peer = new Peer(peerId, { debug: 0 });
    this.peer = peer;

    peer.on('open', () => {
      this.setStatus('waiting');
    });

    peer.on('connection', (connection) => {
      if (this.conn) {
        connection.close();
        return;
      }
      this.bindConnection(connection);
    });

    peer.on('error', (err) => {
      if (err.type === 'unavailable-id') {
        // Retry with another random 4-digit code
        this.hostRoom(generateRoomCode());
        return;
      }
      this.setStatus('error', `連線服務異常：${err.message || err.type}`);
    });
  }

  public joinRoom(code: string) {
    const clean = code.replace(/\D/g, '').slice(0, 6);
    if (clean.length < 4) {
      this.setStatus('error', '請輸入 4 位數房間代碼');
      return;
    }
    this.disconnect();
    this.role = 'guest';
    this.roomCode = clean;
    this.setStatus('connecting');

    const peer = new Peer({ debug: 0 });
    this.peer = peer;

    peer.on('open', () => {
      const targetId = `${PEER_PREFIX}${clean}`;
      const connection = peer.connect(targetId, { reliable: true });
      this.bindConnection(connection);
    });

    peer.on('error', (err) => {
      const msg =
        err.type === 'peer-unavailable'
          ? `找不到房間 ${clean}，請確認房主已建立房間且代碼正確`
          : `連線失敗：${err.message || err.type}`;
      this.setStatus('error', msg);
    });
  }

  private bindConnection(connection: DataConnection) {
    this.conn = connection;

    connection.on('open', () => {
      this.setStatus('connected');
    });

    connection.on('data', (raw) => {
      if (raw && typeof raw === 'object' && 'kind' in raw) {
        this.onPacket(raw as NetPacket);
      }
    });

    connection.on('close', () => {
      this.conn = null;
      this.setStatus('error', '對手已離開房間或連線中斷');
    });

    connection.on('error', () => {
      this.setStatus('error', '資料通道連線異常');
    });
  }

  public send(packet: NetPacket) {
    if (this.conn && this.conn.open) {
      this.conn.send(packet);
    }
  }

  public isConnected(): boolean {
    return this.status === 'connected' && !!this.conn?.open;
  }

  public disconnect() {
    if (this.conn) {
      try {
        this.conn.close();
      } catch {
        // ignore
      }
      this.conn = null;
    }
    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // ignore
      }
      this.peer = null;
    }
    this.role = 'offline';
    this.roomCode = '';
    this.setStatus('idle');
  }
}
