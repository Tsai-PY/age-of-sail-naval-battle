import * as THREE from 'three';
import {
  AmmoType,
  BoardingCandidate,
  BoardingState,
  CameraMode,
  CombatEvent,
  Difficulty,
  FLEET_MODES,
  FleetModeId,
  GamePhase,
  HudSnapshot,
  SEA_STATE_PRESETS,
  SHIP_CLASS_SPECS,
  SeaStateId,
  ShipClassId,
  WingmanOrder,
} from './types';
import { BattleContext, BattleResult, CAMPAIGN_CONFIG } from '../campaign/types';
import { ADMIRAL_PROFILES } from '../campaign/admirals';
import { OceanSystem } from './ocean';
import { SkySystem } from './sky';
import { computeHullBuoyancy, evaluatePointOfSail, normalizeAngle, normalizeDeg } from './physics';
import { BROADSIDE_ARC_HALF_DEG, ShipColors, VoxelShip } from './voxelShip';
import { EnemyCaptainAI, ShoalHazard } from './ai';
import { NavalAudio } from './audio';
import {
  NetMatchConfig,
  NetPacket,
  NetRole,
  NetShipSync,
  NetVfxEvent,
} from './multiplayer';

interface Projectile {
  mesh: THREE.Object3D;
  ownerTeam: 'player' | 'enemy';
  ownerUid: string;
  ammo: AmmoType;
  damageMult: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
}

interface Particle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  age: number;
  maxAge: number;
  gravity: number;
  growRate: number;
  baseOpacity?: number;
  alignToVelocity?: boolean;
}

interface PendingShot {
  delay: number;
  ship: VoxelShip;
  target: VoxelShip | null;
  side: 'port' | 'starboard';
  ammo: AmmoType;
  cannonIndex: number;
}

interface ActiveBoarding {
  status: 'fighting' | 'victory_choice';
  attacker: VoxelShip;
  defender: VoxelShip;
  winChance: number; // 0..1
  willPlayerWin: boolean;
  elapsed: number;
  duration: number;
  fxTimer: number;
  startAttackerCrew: number;
  startDefenderCrew: number;
  winnerSide?: 'host' | 'guest';
}

const BOARDING_RANGE = 40;

const PLAYER_PALETTES: ShipColors[] = [
  {
    hullDark: 0x262a26,
    hullMid: 0x333832,
    hullLight: 0xb68b5a,
    trimStripe: 0xeab308,
    bowAccent: 0x455073,
    sailPrimary: 0xf7f5ef,
    sailAccent: 0xeeebe1,
    flagColor: 0xf8fafc,
  },
  {
    hullDark: 0x1e293b,
    hullMid: 0x2d3c52,
    hullLight: 0xbe9362,
    trimStripe: 0x38bdf8,
    bowAccent: 0x1d4ed8,
    sailPrimary: 0xf1f5f9,
    sailAccent: 0xdbeafe,
    flagColor: 0x38bdf8,
  },
];

const ENEMY_PALETTES: ShipColors[] = [
  {
    hullDark: 0x241a18,
    hullMid: 0x3a2420,
    hullLight: 0x9c7048,
    trimStripe: 0xd97706,
    bowAccent: 0x8f1d1d,
    sailPrimary: 0xefe6d8,
    sailAccent: 0xc83737,
    flagColor: 0x18181b,
  },
  {
    hullDark: 0x291a24,
    hullMid: 0x432336,
    hullLight: 0x946a49,
    trimStripe: 0xf43f5e,
    bowAccent: 0x7f1d1d,
    sailPrimary: 0xf3e8e2,
    sailAccent: 0x991b1b,
    flagColor: 0xdc2626,
  },
];

export class NavalBattleEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private ocean: OceanSystem;
  private sky: SkySystem;
  private sunDir = new THREE.Vector3(0.42, 0.28, -0.86).normalize();
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;

  private playerShips: VoxelShip[] = [];
  private enemyShips: VoxelShip[] = [];
  private activePlayerIndex = 0;
  private aiControllers = new Map<string, EnemyCaptainAI>();
  public audio = new NavalAudio();

  // Environment & match setup state
  private seaStateId: SeaStateId = 'tradeWinds';
  private difficulty: Difficulty = 'veteran';
  private fleetMode: FleetModeId = '1v1';
  private playerClass: ShipClassId = 'medium';
  private enemyClass: ShipClassId = 'medium';
  private windDirRad = (62 * Math.PI) / 180;
  private windSpeedKnots = 14;
  private currentDirRad = (155 * Math.PI) / 180;
  private currentSpeedKnots = 2.5;

  // Game state
  private phase: GamePhase = 'menu';
  private ammo: AmmoType = 'round';
  private cameraMode: CameraMode = 'tactical';
  private tacticalZoom = 1.0;
  private elapsedSeconds = 0;
  private simTime = 0;
  private playerShotsFired = 0;
  private playerHits = 0;
  private capturedCount = 0;
  private tacticalTimeScale: 0 | 1 | 2 = 1;
  private wingmanOrder: WingmanOrder = 'engage';
  private netRole: NetRole = 'offline';
  private onNetSend: ((packet: NetPacket) => void) | null = null;
  private activeGuestIndex = 0;
  private remoteGuestRudder = 0;
  private remoteGuestAmmo: AmmoType = 'round';
  private netSyncTimer = 0;
  private lastSentGuestRudder = 0;
  private pendingVfx: NetVfxEvent[] = [];
  private latestNetEvent: { text: string; tone: 'hit' | 'danger' | 'info' } | null = null;
  private activeBattleContext: BattleContext | null = null;
  private tacticalShoals: ShoalHazard[] = [];
  private shoalMeshes: THREE.Mesh[] = [];
  private shipInShoals = new Set<string>();
  private activeBoarding: ActiveBoarding | null = null;
  private grapplingLines: THREE.LineSegments | null = null;
  private events: CombatEvent[] = [];
  private nextEventId = 1;

  // Input state
  private keys = new Set<string>();
  private touchRudder = 0;
  private orbitYaw = 0.25;
  private orbitPitch = 0.42;
  private orbitDist = 56;
  private isDragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;

  // Dynamic combat entities
  private projectiles: Projectile[] = [];
  private particles: Particle[] = [];
  private pendingShots: PendingShot[] = [];
  private recentHits = new Map<string, number[]>();
  private flashLight: THREE.PointLight;
  private cameraShake = 0;
  private wakeTimer = 0;
  private hudEmitTimer = 0;
  private rafId = 0;
  private lastFrameMs = 0;
  private onHudUpdate: (snapshot: HudSnapshot) => void;

  // Shared geometries/materials for performance
  private roundBallGeo = new THREE.SphereGeometry(0.28, 8, 8);
  private roundBallMat = new THREE.MeshStandardMaterial({
    color: 0x181a1f,
    metalness: 0.7,
    roughness: 0.4,
  });
  private smokeGeo = new THREE.SphereGeometry(0.65, 7, 7);
  private splashGeo = new THREE.SphereGeometry(0.55, 7, 7);
  private woodGeo = new THREE.BoxGeometry(0.36, 0.36, 0.36);
  private splinterGeo = new THREE.BoxGeometry(0.14, 0.08, 0.96);
  private sparkGeo = new THREE.BoxGeometry(0.11, 0.11, 0.72);
  private ringGeo = new THREE.RingGeometry(0.45, 0.92, 18);
  private wakeGeo = new THREE.PlaneGeometry(2.6, 2.6);

  constructor(container: HTMLElement, onHudUpdate: (snapshot: HudSnapshot) => void) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();

    this.camera = new THREE.PerspectiveCamera(
      52,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.5,
      1800
    );

    const preset = SEA_STATE_PRESETS[this.seaStateId];
    this.windSpeedKnots = preset.windSpeedKnots;
    this.currentSpeedKnots = preset.currentSpeedKnots;

    this.sky = new SkySystem(preset, this.sunDir, this.windDirRad, this.windSpeedKnots);
    this.scene.add(this.sky.mesh);

    this.hemiLight = new THREE.HemisphereLight(0xcbeeff, 0x15405c, 0.95);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(preset.sunColor, 2.1);
    this.sunLight.position.copy(this.sunDir).multiplyScalar(280);
    this.scene.add(this.sunLight);

    this.flashLight = new THREE.PointLight(0xff9421, 0, 62);
    this.scene.add(this.flashLight);

    this.addHorizonIslands();

    this.ocean = new OceanSystem(preset, this.sunDir, this.windDirRad, this.currentDirRad);
    this.ocean.addToScene(this.scene);

    this.spawnFleets();

    this.bindEvents();
    this.lastFrameMs = performance.now();
    this.emitHud();
    this.loop(this.lastFrameMs);
  }

  private get activePlayer(): VoxelShip {
    if (this.netRole === 'guest') {
      return this.enemyShips[this.activeGuestIndex] ?? this.enemyShips[0] ?? this.playerShips[0];
    }
    return this.playerShips[this.activePlayerIndex] ?? this.playerShips[0];
  }

  private get activeGuestShip(): VoxelShip | undefined {
    return this.enemyShips[this.activeGuestIndex] ?? this.enemyShips[0];
  }

  private get allShips(): VoxelShip[] {
    return [...this.playerShips, ...this.enemyShips];
  }

  private addHorizonIslands() {
    const islandData = [
      { x: -380, z: -420, r: 95, h: 36 },
      { x: 450, z: -360, r: 120, h: 48 },
      { x: 340, z: 460, r: 85, h: 28 },
    ];
    const sandMat = new THREE.MeshStandardMaterial({ color: 0xd8c394, roughness: 0.95 });
    const greenMat = new THREE.MeshStandardMaterial({ color: 0x3b6e4c, roughness: 0.92 });

    for (const isl of islandData) {
      const grp = new THREE.Group();
      const base = new THREE.Mesh(new THREE.CylinderGeometry(isl.r * 0.65, isl.r, 6, 9), sandMat);
      base.position.y = 1.5;
      const peak = new THREE.Mesh(new THREE.ConeGeometry(isl.r * 0.58, isl.h, 8), greenMat);
      peak.position.y = 4 + isl.h * 0.45;
      grp.add(base, peak);
      grp.position.set(isl.x, 0, isl.z);
      this.scene.add(grp);
    }
  }

  private spawnFleets() {
    for (const s of this.allShips) {
      this.scene.remove(s.root);
    }
    this.playerShips = [];
    this.enemyShips = [];
    this.aiControllers.clear();

    const mode = FLEET_MODES[this.fleetMode];
    const pNames = ['皇家一號・無畏號', '皇家二號・勇氣號'];
    const eNames = ['海盜一號・復仇號', '海盜二號・黑珍珠號'];

    const playerSpawns =
      mode.playerCount === 1
        ? [{ x: -54, z: 24, h: (35 * Math.PI) / 180 }]
        : [
            { x: -64, z: 34, h: (35 * Math.PI) / 180 },
            { x: -40, z: 54, h: (35 * Math.PI) / 180 },
          ];

    const enemySpawns =
      mode.enemyCount === 1
        ? [{ x: 58, z: -34, h: (215 * Math.PI) / 180 }]
        : [
            { x: 64, z: -26, h: (215 * Math.PI) / 180 },
            { x: 40, z: -56, h: (215 * Math.PI) / 180 },
          ];

    for (let i = 0; i < mode.playerCount; i++) {
      const sp = playerSpawns[i];
      const uid = `player-${i}`;
      const ship = new VoxelShip(
        uid,
        'player',
        pNames[i],
        this.playerClass,
        PLAYER_PALETTES[i % PLAYER_PALETTES.length],
        sp.x,
        sp.z,
        sp.h
      );
      this.playerShips.push(ship);
      this.scene.add(ship.root);
      this.aiControllers.set(uid, new EnemyCaptainAI());
    }

    for (let i = 0; i < mode.enemyCount; i++) {
      const sp = enemySpawns[i];
      const uid = `enemy-${i}`;
      const ship = new VoxelShip(
        uid,
        'enemy',
        eNames[i],
        this.enemyClass,
        ENEMY_PALETTES[i % ENEMY_PALETTES.length],
        sp.x,
        sp.z,
        sp.h
      );
      this.enemyShips.push(ship);
      this.scene.add(ship.root);
      this.aiControllers.set(uid, new EnemyCaptainAI());
    }

    this.activePlayerIndex = 0;
    this.syncAimingArcVisibility();
  }

  private syncAimingArcVisibility() {
    if (this.netRole === 'guest') {
      this.playerShips.forEach((s) => s.setShowAimingArcs(false));
      this.enemyShips.forEach((s, idx) => {
        s.setShowAimingArcs(idx === this.activeGuestIndex && !s.sinking);
      });
    } else {
      this.enemyShips.forEach((s) => s.setShowAimingArcs(false));
      this.playerShips.forEach((s, idx) => {
        s.setShowAimingArcs(idx === this.activePlayerIndex && !s.sinking);
      });
    }
  }

  /**
   * Online Versus (Host): Authoritative 3D match synced over WebRTC DataChannel
   */
  public startOnlineHostBattle(config: NetMatchConfig, sendFn: (packet: NetPacket) => void) {
    this.audio.unlock();
    this.netRole = 'host';
    this.onNetSend = sendFn;
    this.activeBattleContext = null;
    this.clearTacticalShoals();

    this.seaStateId = config.seaState;
    this.fleetMode = config.fleetMode;
    this.playerClass = config.hostClass;
    this.enemyClass = config.guestClass;
    this.windDirRad = Math.random() * Math.PI * 2;
    this.currentDirRad =
      this.windDirRad + (0.6 + Math.random() * 1.8) * (Math.random() < 0.5 ? 1 : -1);

    const preset = SEA_STATE_PRESETS[this.seaStateId];
    this.windSpeedKnots = preset.windSpeedKnots;
    this.currentSpeedKnots = preset.currentSpeedKnots;
    this.applySeaPresetVisuals();

    this.clearDynamicEntities();
    this.spawnFleets();
    this.activeGuestIndex = 0;
    this.remoteGuestRudder = 0;
    this.remoteGuestAmmo = 'round';
    this.pendingVfx = [];
    this.latestNetEvent = null;

    this.phase = 'playing';
    this.cameraMode = 'tactical';
    this.tacticalTimeScale = 1;
    this.elapsedSeconds = 0;
    this.playerShotsFired = 0;
    this.playerHits = 0;
    this.capturedCount = 0;
    this.clearBoarding();
    this.events = [];

    sendFn({
      kind: 'match_start',
      config,
      windDirRad: this.windDirRad,
      currentDirRad: this.currentDirRad,
    });

    this.pushEvent('🌐 線上對戰開始！你指揮藍金皇家艦隊，對手（iPad/遠端）指揮紅黑海盜艦隊！', 'info');
    this.emitHud();
  }

  /**
   * Online Versus (Guest): Renders live 3D battle & sends iPad/Desktop inputs to Host
   */
  public startOnlineGuestBattle(
    config: NetMatchConfig,
    windDirRad: number,
    currentDirRad: number,
    sendFn: (packet: NetPacket) => void
  ) {
    this.audio.unlock();
    this.netRole = 'guest';
    this.onNetSend = sendFn;
    this.activeBattleContext = null;
    this.clearTacticalShoals();

    this.seaStateId = config.seaState;
    this.fleetMode = config.fleetMode;
    this.playerClass = config.hostClass;
    this.enemyClass = config.guestClass;
    this.windDirRad = windDirRad;
    this.currentDirRad = currentDirRad;

    const preset = SEA_STATE_PRESETS[this.seaStateId];
    this.windSpeedKnots = preset.windSpeedKnots;
    this.currentSpeedKnots = preset.currentSpeedKnots;
    this.applySeaPresetVisuals();

    this.clearDynamicEntities();
    this.spawnFleets();
    this.activeGuestIndex = 0;
    this.lastSentGuestRudder = 0;
    this.syncAimingArcVisibility();

    this.phase = 'playing';
    this.cameraMode = 'tactical';
    this.tacticalTimeScale = 1;
    this.elapsedSeconds = 0;
    this.playerShotsFired = 0;
    this.playerHits = 0;
    this.capturedCount = 0;
    this.clearBoarding();
    this.events = [];

    this.pushEvent('🌐 已加入線上對戰！你指揮紅黑海盜艦隊，瞄準粉紅射界擊沉房主艦隊！', 'info');
    this.emitHud();
  }

  public setOfflineMode() {
    this.netRole = 'offline';
    this.onNetSend = null;
    this.syncAimingArcVisibility();
  }

  public receiveNetPacket(packet: NetPacket) {
    if (packet.kind === 'guest_input' && this.netRole === 'host') {
      const gShip = this.activeGuestShip;
      this.remoteGuestRudder = packet.rudderTarget;
      if (packet.ammo) this.remoteGuestAmmo = packet.ammo;
      if (typeof packet.switchShipIndex === 'number') {
        const cand = this.enemyShips[packet.switchShipIndex];
        if (cand && !cand.sinking) this.activeGuestIndex = packet.switchShipIndex;
      } else if (packet.switchShipNext && this.enemyShips.length > 1) {
        const nextIdx = (this.activeGuestIndex + 1) % this.enemyShips.length;
        if (!this.enemyShips[nextIdx]?.sinking) this.activeGuestIndex = nextIdx;
      }
      if (gShip && !gShip.sinking) {
        if (typeof packet.sailLevel === 'number') {
          gShip.sailLevel = THREE.MathUtils.clamp(packet.sailLevel, 0, 1);
        } else if (typeof packet.sailStepDelta === 'number') {
          const steps = [0, 0.33, 0.66, 1.0];
          let bestIdx = 0;
          let bestD = 99;
          steps.forEach((v, i) => {
            if (Math.abs(v - gShip.sailLevel) < bestD) {
              bestD = Math.abs(v - gShip.sailLevel);
              bestIdx = i;
            }
          });
          gShip.sailLevel = steps[Math.max(0, Math.min(3, bestIdx + packet.sailStepDelta))];
        }
        if (packet.fireSide) {
          let chosen: 'port' | 'starboard' | null = null;
          if (packet.fireSide === 'auto') {
            if (gShip.portInRange && gShip.portReloadTimer <= 0) chosen = 'port';
            else if (gShip.starboardInRange && gShip.starboardReloadTimer <= 0) chosen = 'starboard';
            else if (gShip.portReloadTimer <= 0) chosen = 'port';
            else if (gShip.starboardReloadTimer <= 0) chosen = 'starboard';
          } else {
            if (packet.fireSide === 'port' && gShip.portReloadTimer <= 0) chosen = 'port';
            if (packet.fireSide === 'starboard' && gShip.starboardReloadTimer <= 0) chosen = 'starboard';
          }
          if (chosen) {
            const target = this.findBestBroadsideTarget(gShip, chosen);
            this.queueBroadside(gShip, target, chosen, this.remoteGuestAmmo);
          }
        }
      }
      if (packet.initiateBoarding && !this.activeBoarding && gShip && !gShip.sinking) {
        let bestHost: { ship: VoxelShip; dist: number } | null = null;
        for (const pShip of this.playerShips) {
          if (pShip.sinking) continue;
          const d = Math.hypot(pShip.x - gShip.x, pShip.z - gShip.z);
          if (d <= BOARDING_RANGE + 8 && (!bestHost || d < bestHost.dist)) {
            bestHost = { ship: pShip, dist: d };
          }
        }
        if (bestHost) {
          this.startBoardingPair(bestHost.ship, gShip, 'guest');
        }
      }
      return;
    }

    if (packet.kind === 'boarding_start' && this.netRole === 'guest') {
      const hostShip = this.allShips.find((s) => s.uid === packet.hostShipUid);
      const guestShip = this.allShips.find((s) => s.uid === packet.guestShipUid);
      if (hostShip && guestShip && !this.activeBoarding) {
        this.activeBoarding = {
          status: 'fighting',
          attacker: hostShip,
          defender: guestShip,
          winChance: packet.winChancePct / 100,
          willPlayerWin: false,
          elapsed: 0,
          duration: 3.4,
          fxTimer: 0,
          startAttackerCrew: hostShip.crew,
          startDefenderCrew: guestShip.crew,
        };
        hostShip.sailLevel = 0;
        guestShip.sailLevel = 0;
        this.createGrapplingLines();
        this.pushEvent(`雙艦接舷！${hostShip.name} 與 ${guestShip.name} 展開刀槍甲板戰！`, 'info');
        this.emitHud();
      }
      return;
    }

    if (packet.kind === 'boarding_result' && this.netRole === 'guest') {
      const b = this.activeBoarding;
      if (b) {
        b.attacker.crew = Math.max(0, Math.round(packet.hostRemCrew));
        b.defender.crew = Math.max(0, Math.round(packet.guestRemCrew));
        b.status = 'victory_choice';
        b.winnerSide = packet.winnerSide;
        this.pushEvent(
          packet.winnerSide === 'guest'
            ? `接船近戰大捷！請選擇佔領或炸沉 ${b.attacker.name}！`
            : `甲板戰失利！等待對手處置 ${b.defender.name}…`,
          packet.winnerSide === 'guest' ? 'hit' : 'danger'
        );
        this.emitHud();
      }
      return;
    }

    if (packet.kind === 'boarding_choice') {
      this.executeBoardingChoice(packet.choice);
      return;
    }

    if (packet.kind === 'state' && this.netRole === 'guest') {
      this.simTime = packet.simTime;
      this.elapsedSeconds = packet.elapsedSeconds;
      this.windDirRad = packet.windDirRad;
      this.windSpeedKnots = packet.windSpeedKnots;
      this.currentDirRad = packet.currentDirRad;
      this.currentSpeedKnots = packet.currentSpeedKnots;

      // Flip host victory/defeat to Guest's perspective
      if (packet.phase === 'victory') this.phase = 'defeat';
      else if (packet.phase === 'defeat') this.phase = 'victory';
      else this.phase = packet.phase;

      for (const sData of packet.ships) {
        const ship = this.allShips.find((s) => s.uid === sData.uid);
        if (!ship) continue;
        // Smoothly snap/lerp position & heading from Host
        ship.x += (sData.x - ship.x) * 0.55;
        ship.z += (sData.z - ship.z) * 0.55;
        ship.vx = sData.vx;
        ship.vz = sData.vz;
        ship.heading = sData.heading;
        ship.waterSpeed = sData.waterSpeed;
        ship.rudder = sData.rudder;
        ship.sailLevel = sData.sailLevel;
        ship.hullHp = sData.hullHp;
        ship.sailHp = sData.sailHp;
        ship.crew = sData.crew;
        ship.flooding = sData.flooding;
        ship.portReloadTimer = sData.portReloadTimer;
        ship.starboardReloadTimer = sData.starboardReloadTimer;
        ship.sinking = sData.sinking;
        ship.sinkDepth = sData.sinkDepth;
      }

      // Replay VFX & audio synced from Host
      for (const v of packet.vfx) {
        const pos = new THREE.Vector3(v.x, v.y, v.z);
        if (v.type === 'fire') {
          this.spawnSmokeBurst(pos, new THREE.Vector3(v.dx ?? 1, v.dy ?? 1, v.dz ?? 0));
          const camDist = this.camera.position.distanceTo(pos);
          this.audio.playCannonFire(Math.max(0.15, 1 - camDist / 260));
        } else if (v.type === 'splash') {
          this.spawnWaterSplash(pos);
        } else if (v.type === 'hit') {
          const target = this.allShips.find((s) => s.uid === v.targetUid);
          if (target) {
            this.spawnImpactExplosion(
              pos,
              new THREE.Vector3(v.dx ?? 0, v.dy ?? -1, v.dz ?? 0),
              target,
              !!v.hitHull
            );
            const broken = target.applyBlockDamage(pos, v.hitHull ? 2 : 1);
            this.spawnWoodDebris(broken);
          }
          const camDist = this.camera.position.distanceTo(pos);
          this.audio.playWoodHit(Math.max(0.15, 1 - camDist / 260));
        }
      }

      if (packet.eventText) {
        this.pushEvent(packet.eventText, packet.eventTone ?? 'info');
      }
    }
  }

  public startBattle(
    seaStateId?: SeaStateId,
    difficulty?: Difficulty,
    fleetMode?: FleetModeId,
    playerClass?: ShipClassId,
    enemyClass?: ShipClassId
  ) {
    this.audio.unlock();
    if (seaStateId) this.seaStateId = seaStateId;
    if (difficulty) this.difficulty = difficulty;
    if (fleetMode) this.fleetMode = fleetMode;
    if (playerClass) this.playerClass = playerClass;
    if (enemyClass) this.enemyClass = enemyClass;

    this.windDirRad = Math.random() * Math.PI * 2;
    this.currentDirRad =
      this.windDirRad + (0.6 + Math.random() * 1.8) * (Math.random() < 0.5 ? 1 : -1);

    const preset = SEA_STATE_PRESETS[this.seaStateId];
    this.windSpeedKnots = preset.windSpeedKnots;
    this.currentSpeedKnots = preset.currentSpeedKnots;
    this.applySeaPresetVisuals();

    this.clearDynamicEntities();
    this.spawnFleets();

    this.phase = 'playing';
    this.netRole = 'offline';
    this.onNetSend = null;
    this.cameraMode = 'tactical';
    this.activeBattleContext = null;
    this.clearTacticalShoals();
    this.tacticalTimeScale = 1;
    this.wingmanOrder = 'engage';
    this.elapsedSeconds = 0;
    this.playerShotsFired = 0;
    this.playerHits = 0;
    this.capturedCount = 0;
    this.clearBoarding();
    this.events = [];

    const pSpec = SHIP_CLASS_SPECS[this.playerClass];
    const modeSpec = FLEET_MODES[this.fleetMode];
    const switchHint =
      modeSpec.playerCount > 1 ? '按 Tab 或點擊船艦卡片可隨時切換兩艘戰艦！' : '掌握風向與洋流搶佔射界！';
    this.pushEvent(`海戰開始（${modeSpec.label}・${pSpec.label}）！${switchHint}`, 'info');
    this.emitHud();
  }

  public setTacticalTimeScale(scale: 0 | 1 | 2) {
    this.tacticalTimeScale = scale;
    this.emitHud();
  }

  public setWingmanOrder(order: WingmanOrder) {
    this.wingmanOrder = order;
    const labels: Record<WingmanOrder, string> = {
      engage: '自由交戰',
      follow: '跟隨旗艦編隊',
      hold_fire: '停火省彈',
      board_target: '全速接舷登船',
    };
    this.pushEvent(`僚艦命令更新：${labels[order]}`, 'info');
    this.emitHud();
  }

  private clearTacticalShoals() {
    for (const m of this.shoalMeshes) {
      this.scene.remove(m);
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
    this.shoalMeshes = [];
    this.tacticalShoals = [];
    this.shipInShoals.clear();
  }

  private spawnTacticalShoals() {
    this.clearTacticalShoals();
    const spots: ShoalHazard[] = [
      { x: 0, z: -72, radius: 34 },
      { x: -18, z: 78, radius: 30 },
    ];
    for (const sp of spots) {
      this.tacticalShoals.push(sp);
      const geo = new THREE.CircleGeometry(sp.radius, 28);
      geo.rotateX(-Math.PI / 2);
      const mat = new THREE.MeshBasicMaterial({
        color: 0x38d9c0,
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(sp.x, 0.35, sp.z);
      this.scene.add(mesh);
      this.shoalMeshes.push(mesh);
    }
  }

  /**
   * Chapter 7 — Start a 3D Tactical Battle from a Strategic Layer BattleContext
   */
  public startFromBattleContext(ctx: BattleContext) {
    this.audio.unlock();
    this.activeBattleContext = ctx;
    this.seaStateId = ctx.seaState;
    this.difficulty = ctx.difficulty;
    this.windDirRad = (ctx.windDirDeg * Math.PI) / 180;
    this.windSpeedKnots = ctx.windSpeedKnots;
    this.currentDirRad = (ctx.currentDirDeg * Math.PI) / 180;
    this.currentSpeedKnots = ctx.currentSpeedKnots;
    this.applySeaPresetVisuals();

    this.clearDynamicEntities();
    this.clearTacticalShoals();
    if (ctx.terrain.nearShoals) {
      this.spawnTacticalShoals();
    }
    for (const s of this.allShips) this.scene.remove(s.root);
    this.playerShips = [];
    this.enemyShips = [];
    this.aiControllers.clear();

    // Spawn player fleet ships in line-ahead / echelon formation with exact strategic HP/sail/crew
    ctx.playerShips.forEach((snap, idx) => {
      const offset = (idx - (ctx.playerShips.length - 1) * 0.5) * 34;
      const ship = new VoxelShip(
        snap.id,
        'player',
        snap.name,
        snap.shipClass,
        PLAYER_PALETTES[idx % PLAYER_PALETTES.length],
        -60 + offset * 0.45,
        28 + offset * 0.85,
        (35 * Math.PI) / 180
      );
      ship.hullHp = Math.max(10, Math.min(ship.maxHullHp, snap.hullHp));
      ship.sailHp = Math.max(15, Math.min(ship.maxSailHp, snap.sailHp));
      ship.crew = Math.max(8, Math.min(ship.maxCrew, snap.crew));
      ship.isFlagship = snap.isFlagship;
      this.playerShips.push(ship);
      this.scene.add(ship.root);
      this.aiControllers.set(ship.uid, new EnemyCaptainAI());
    });

    // Spawn enemy fleet ships with exact strategic HP/sail/crew
    ctx.enemyShips.forEach((snap, idx) => {
      const offset = (idx - (ctx.enemyShips.length - 1) * 0.5) * 34;
      const ship = new VoxelShip(
        snap.id,
        'enemy',
        snap.name,
        snap.shipClass,
        ENEMY_PALETTES[idx % ENEMY_PALETTES.length],
        62 + offset * 0.45,
        -32 + offset * 0.85,
        (215 * Math.PI) / 180
      );
      ship.hullHp = Math.max(10, Math.min(ship.maxHullHp, snap.hullHp));
      ship.sailHp = Math.max(15, Math.min(ship.maxSailHp, snap.sailHp));
      ship.crew = Math.max(8, Math.min(ship.maxCrew, snap.crew));
      ship.isFlagship = snap.isFlagship;
      this.enemyShips.push(ship);
      this.scene.add(ship.root);
      this.aiControllers.set(ship.uid, new EnemyCaptainAI());
    });

    this.activePlayerIndex = 0;
    this.syncAimingArcVisibility();

    this.phase = 'playing';
    this.cameraMode = 'tactical';
    this.tacticalTimeScale = 1;
    this.wingmanOrder = 'engage';
    this.elapsedSeconds = 0;
    this.playerShotsFired = 0;
    this.playerHits = 0;
    this.capturedCount = 0;
    this.clearBoarding();
    this.events = [];

    this.pushEvent(
      `戰役交戰！${ctx.playerFleetName}（${ctx.playerShips.length} 艘）對決 ${ctx.enemyFleetName}（${ctx.enemyShips.length} 艘）！`,
      'info'
    );
    this.emitHud();
  }

  /**
   * Chapter 7 — Export ship-by-ship BattleResult back to Strategic Layer
   */
  public exportBattleResult(
    overrideOutcome?: BattleResult['outcome']
  ): BattleResult | null {
    const ctx = this.activeBattleContext;
    if (!ctx) return null;

    const all = this.allShips;
    const shipResults = all.map((s) => {
      let status: 'alive' | 'sunk' | 'captured' = 'alive';
      if (s.sinking || s.hullHp <= 0) status = 'sunk';
      else if (s.captured) status = 'captured';
      return {
        id: s.uid,
        team: s.originalTeam,
        hullHp: Math.max(0, Math.round(s.hullHp)),
        sailHp: Math.max(0, Math.round(s.sailHp)),
        crew: Math.max(0, Math.round(s.crew)),
        status,
      };
    });

    const capturedShipIds = shipResults.filter((r) => r.status === 'captured').map((r) => r.id);
    const playerFlagshipLost = all.some(
      (s) => s.originalTeam === 'player' && s.isFlagship && (s.sinking || s.hullHp <= 0)
    );
    const enemyFlagshipLost = all.some(
      (s) => s.originalTeam === 'enemy' && s.isFlagship && (s.sinking || s.hullHp <= 0 || s.captured)
    );

    const outcome: BattleResult['outcome'] =
      overrideOutcome ??
      (this.phase === 'victory'
        ? 'player_win'
        : this.phase === 'defeat'
          ? 'enemy_win'
          : 'draw');

    return {
      version: CAMPAIGN_CONFIG.stateVersion,
      battleId: ctx.battleId,
      playerFleetId: ctx.playerFleetId,
      enemyFleetId: ctx.enemyFleetId,
      outcome,
      shipResults,
      capturedShipIds,
      playerFlagshipLost,
      enemyFlagshipLost,
    };
  }

  public previewSetup(fleetMode: FleetModeId, playerClass: ShipClassId, enemyClass: ShipClassId) {
    this.fleetMode = fleetMode;
    this.playerClass = playerClass;
    this.enemyClass = enemyClass;
    if (this.phase === 'menu') {
      this.spawnFleets();
      this.emitHud();
    }
  }

  public switchPlayerShip(targetIndex?: number) {
    if (this.netRole === 'guest') {
      if (this.enemyShips.length <= 1) return;
      const nextIdx =
        typeof targetIndex === 'number'
          ? targetIndex
          : (this.activeGuestIndex + 1) % this.enemyShips.length;
      if (nextIdx < 0 || nextIdx >= this.enemyShips.length) return;
      if (this.enemyShips[nextIdx].sinking) return;
      this.activeGuestIndex = nextIdx;
      this.syncAimingArcVisibility();
      this.onNetSend?.({
        kind: 'guest_input',
        rudderTarget: this.getLocalRudderInput(),
        switchShipIndex: nextIdx,
      });
      this.emitHud();
      return;
    }

    if (this.playerShips.length <= 1) return;

    let nextIdx: number;
    if (typeof targetIndex === 'number') {
      if (targetIndex < 0 || targetIndex >= this.playerShips.length) return;
      if (this.playerShips[targetIndex].sinking) return;
      nextIdx = targetIndex;
    } else {
      const candidate = (this.activePlayerIndex + 1) % this.playerShips.length;
      if (this.playerShips[candidate].sinking) return;
      nextIdx = candidate;
    }

    if (nextIdx === this.activePlayerIndex) return;
    this.activePlayerIndex = nextIdx;
    this.syncAimingArcVisibility();
    this.pushEvent(`已切換指揮：${this.activePlayer.name}`, 'info');
    this.emitHud();
  }

  public setSeaState(id: SeaStateId) {
    this.seaStateId = id;
    const preset = SEA_STATE_PRESETS[id];
    this.windSpeedKnots = preset.windSpeedKnots;
    this.currentSpeedKnots = preset.currentSpeedKnots;
    this.applySeaPresetVisuals();
    this.pushEvent(`海象切換為「${preset.label}」`, 'info');
    this.emitHud();
  }

  public setDifficulty(diff: Difficulty) {
    this.difficulty = diff;
  }

  public setAmmo(ammo: AmmoType) {
    this.ammo = ammo;
    if (this.netRole === 'guest') {
      this.onNetSend?.({
        kind: 'guest_input',
        rudderTarget: this.getLocalRudderInput(),
        ammo,
      });
    }
    this.emitHud();
  }

  public cycleCameraMode() {
    const order: CameraMode[] = ['follow', 'tactical', 'deck'];
    const idx = order.indexOf(this.cameraMode);
    this.cameraMode = order[(idx + 1) % order.length];
    this.emitHud();
  }

  public setSailLevel(level: number) {
    if (this.netRole === 'guest') {
      this.onNetSend?.({
        kind: 'guest_input',
        rudderTarget: this.getLocalRudderInput(),
        sailLevel: THREE.MathUtils.clamp(level, 0, 1),
      });
    }
    const ship = this.activePlayer;
    if (ship && !ship.sinking) {
      ship.sailLevel = THREE.MathUtils.clamp(level, 0, 1);
      this.emitHud();
    }
  }

  public adjustSailStep(delta: number) {
    const ship = this.activePlayer;
    if (!ship) return;
    const steps = [0, 0.33, 0.66, 1.0];
    let bestIdx = 0;
    let bestDist = 99;
    steps.forEach((v, i) => {
      const d = Math.abs(v - ship.sailLevel);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    });
    const nextIdx = Math.max(0, Math.min(steps.length - 1, bestIdx + delta));
    this.setSailLevel(steps[nextIdx]);
  }

  public setTouchRudder(dir: number) {
    this.touchRudder = dir;
  }

  private computeBoardingWinChance(attacker: VoxelShip, defender: VoxelShip): number {
    const aStr = attacker.getBoardingStrength();
    const dStr = defender.getBoardingStrength();
    const aPow = Math.pow(aStr, 1.35);
    const dPow = Math.pow(dStr, 1.35);
    return THREE.MathUtils.clamp(aPow / (aPow + dPow), 0.08, 0.94);
  }

  private getBoardingCandidate(): BoardingCandidate | null {
    if (this.phase !== 'playing' || this.activeBoarding) return null;
    const isGuest = this.netRole === 'guest';
    const ship = isGuest ? this.activeGuestShip : this.activePlayer;
    const targets = isGuest ? this.playerShips : this.enemyShips;
    if (!ship || ship.sinking) return null;

    let best: { target: VoxelShip; dist: number } | null = null;
    for (const enemy of targets) {
      if (enemy.sinking) continue;
      const dist = Math.hypot(enemy.x - ship.x, enemy.z - ship.z);
      if (dist <= BOARDING_RANGE && (!best || dist < best.dist)) {
        best = { target: enemy, dist };
      }
    }
    if (!best) return null;

    const winChance = this.computeBoardingWinChance(ship, best.target);
    return {
      targetUid: best.target.uid,
      targetName: best.target.name,
      targetClassLabel: best.target.spec.shortLabel,
      distance: Math.round(best.dist),
      winChancePct: Math.round(winChance * 100),
    };
  }

  private startBoardingPair(
    hostShip: VoxelShip,
    guestShip: VoxelShip,
    initiator: 'host' | 'guest' = 'host'
  ) {
    this.audio.unlock();
    const winChance = this.computeBoardingWinChance(hostShip, guestShip);
    const willPlayerWin = Math.random() < winChance;

    this.activeBoarding = {
      status: 'fighting',
      attacker: hostShip,
      defender: guestShip,
      winChance,
      willPlayerWin,
      elapsed: 0,
      duration: 3.4,
      fxTimer: 0,
      startAttackerCrew: hostShip.crew,
      startDefenderCrew: guestShip.crew,
    };

    hostShip.sailLevel = 0;
    guestShip.sailLevel = 0;

    this.createGrapplingLines();
    if (this.netRole === 'host') {
      this.onNetSend?.({
        kind: 'boarding_start',
        hostShipUid: hostShip.uid,
        guestShipUid: guestShip.uid,
        winChancePct: Math.round(winChance * 100),
      });
    }
    const initiatorName = initiator === 'guest' ? guestShip.name : hostShip.name;
    const targetName = initiator === 'guest' ? hostShip.name : guestShip.name;
    this.pushEvent(`拋出登船鉤索！${initiatorName} 強行接舷 ${targetName}，展開刀槍甲板戰！`, 'info');
    this.emitHud();
  }

  public initiateBoarding() {
    if (this.phase !== 'playing' || this.activeBoarding) return;
    const candidate = this.getBoardingCandidate();
    if (!candidate) return;

    if (this.netRole === 'guest') {
      this.audio.unlock();
      this.onNetSend?.({
        kind: 'guest_input',
        rudderTarget: 0,
        initiateBoarding: true,
      });
      return;
    }

    const attacker = this.activePlayer;
    const defender = this.enemyShips.find((s) => s.uid === candidate.targetUid && !s.sinking);
    if (!attacker || !defender) return;

    this.startBoardingPair(attacker, defender, 'host');
  }

  /**
   * P1-5 & Online PvP: Called by BoardingDeckModal when melee concludes
   */
  public finishDeckBattle(hostWon: boolean, remainingHostCrew: number, remainingGuestCrew: number) {
    const b = this.activeBoarding;
    if (!b || b.status !== 'fighting') return;

    const { attacker, defender } = b;
    attacker.crew = Math.max(hostWon ? 8 : 0, Math.round(remainingHostCrew));
    defender.crew = Math.max(hostWon ? 0 : 8, Math.round(remainingGuestCrew));

    if (this.netRole === 'host') {
      const winnerSide: 'host' | 'guest' = hostWon ? 'host' : 'guest';
      b.status = 'victory_choice';
      b.winnerSide = winnerSide;
      this.onNetSend?.({
        kind: 'boarding_result',
        winnerSide,
        hostRemCrew: attacker.crew,
        guestRemCrew: defender.crew,
      });
      this.pushEvent(
        hostWon
          ? `接船近戰大捷！${defender.name} 投降，請選擇佔領或炸沉！`
          : `甲板戰失利！等待對手處置 ${attacker.name}…`,
        hostWon ? 'hit' : 'danger'
      );
      this.emitHud();
      return;
    }

    if (hostWon) {
      defender.crew = 0;
      b.status = 'victory_choice';
      b.winnerSide = 'host';
      this.pushEvent(`甲板白刃戰大捷！${defender.name} 投降，請選擇佔領或炸沉！`, 'hit');
      this.emitHud();
    } else {
      attacker.hullHp = Math.max(15, attacker.hullHp - attacker.maxHullHp * 0.14);
      this.pushShipsApart(attacker, defender, 26);
      this.clearBoarding();
      this.pushEvent(`甲板戰失利！我方突擊隊被 ${defender.name} 擊退！`, 'danger');
      this.emitHud();
    }
  }

  public resolveBoardingChoice(choice: 'capture' | 'scuttle') {
    const b = this.activeBoarding;
    if (!b || b.status !== 'victory_choice') return;
    if (this.netRole !== 'offline') {
      this.onNetSend?.({ kind: 'boarding_choice', choice });
    }
    this.executeBoardingChoice(choice);
  }

  private executeBoardingChoice(choice: 'capture' | 'scuttle') {
    const b = this.activeBoarding;
    if (!b || b.status !== 'victory_choice') return;

    const winnerSide = b.winnerSide ?? 'host';
    const winnerShip = winnerSide === 'host' ? b.attacker : b.defender;
    const loserShip = winnerSide === 'host' ? b.defender : b.attacker;
    this.clearBoarding();

    if (choice === 'capture') {
      if (winnerSide === 'host') {
        this.enemyShips = this.enemyShips.filter((s) => s.uid !== loserShip.uid);
        loserShip.convertToCapturedPlayerShip();
        this.playerShips.push(loserShip);
        this.capturedCount++;
      } else {
        this.playerShips = this.playerShips.filter((s) => s.uid !== loserShip.uid);
        loserShip.team = 'enemy';
        loserShip.hullHp = Math.max(loserShip.maxHullHp * 0.35, loserShip.hullHp);
        loserShip.flooding = 0;
        loserShip.crew = Math.max(20, Math.round(loserShip.maxCrew * 0.45));
        this.enemyShips.push(loserShip);
      }

      this.pushShipsApart(winnerShip, loserShip, 19);

      const remainingEnemies = this.enemyShips.filter((s) => !s.sinking).length;
      const remainingPlayers = this.playerShips.filter((s) => !s.sinking).length;
      if (remainingEnemies === 0) {
        this.phase = this.netRole === 'guest' ? 'defeat' : 'victory';
        this.pushEvent(`成功佔領 ${loserShip.name}！敵方艦隊已全數瓦解！`, 'hit');
      } else if (remainingPlayers === 0) {
        this.phase = this.netRole === 'guest' ? 'victory' : 'defeat';
        this.pushEvent(`${loserShip.name} 遭對手佔領！`, 'danger');
      } else {
        this.pushEvent(`成功佔領 ${loserShip.name}！已編入獲勝方艦隊！`, 'hit');
      }
    } else {
      this.pushShipsApart(winnerShip, loserShip, 24);
      const fwdX = Math.sin(loserShip.heading);
      const fwdZ = -Math.cos(loserShip.heading);

      for (let k = -1.5; k <= 1.5; k += 1.0) {
        const blastPos = new THREE.Vector3(
          loserShip.x + fwdX * k * 4.5,
          loserShip.smoothY + 2.4 + Math.random() * 1.4,
          loserShip.z + fwdZ * k * 4.5
        );
        this.recentHits.set(loserShip.uid, [
          this.simTime,
          this.simTime,
          this.simTime,
          this.simTime,
        ]);
        this.spawnImpactExplosion(blastPos, new THREE.Vector3(0, -1, 0), loserShip, true);
        const broken = loserShip.applyBlockDamage(blastPos, 4);
        this.spawnWoodDebris(broken);
      }

      loserShip.crew = 0;
      loserShip.flooding = 100;
      loserShip.hullHp = 0;
      this.pushEvent(`引爆彈藥庫！${loserShip.name} 在烈焰爆炸中沉沒！`, 'hit');
    }

    this.emitHud();
  }

  private pushShipsApart(a: VoxelShip, b: VoxelShip, targetDist: number) {
    let dx = b.x - a.x;
    let dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.01) {
      dx = 1;
      dz = 0;
    } else {
      dx /= len;
      dz /= len;
    }
    const push = Math.max(0, (targetDist - len) * 0.5);
    a.x -= dx * push;
    a.z -= dz * push;
    b.x += dx * push;
    b.z += dz * push;
  }

  private createGrapplingLines() {
    this.removeGrapplingLines();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(18), 3));
    const mat = new THREE.LineBasicMaterial({ color: 0xe6c79c, linewidth: 2 });
    this.grapplingLines = new THREE.LineSegments(geo, mat);
    this.scene.add(this.grapplingLines);
  }

  private removeGrapplingLines() {
    if (this.grapplingLines) {
      this.scene.remove(this.grapplingLines);
      this.grapplingLines.geometry.dispose();
      (this.grapplingLines.material as THREE.Material).dispose();
      this.grapplingLines = null;
    }
  }

  private clearBoarding() {
    this.activeBoarding = null;
    this.removeGrapplingLines();
  }

  private updateBoarding(dt: number) {
    const b = this.activeBoarding;
    if (!b) return;

    const { attacker, defender } = b;
    if (attacker.sinking || defender.sinking) {
      this.clearBoarding();
      return;
    }

    // Keep the two ships grappled side-by-side smoothly
    const dx = defender.x - attacker.x;
    const dz = defender.z - attacker.z;
    const dist = Math.hypot(dx, dz);
    const idealDist = (attacker.spec.collisionRadius + defender.spec.collisionRadius) * 0.45;
    if (dist > 0.1) {
      const pull = (dist - idealDist) * Math.min(1, dt * 3.0);
      const nx = dx / dist;
      const nz = dz / dist;
      attacker.x += nx * pull * 0.45;
      attacker.z += nz * pull * 0.45;
      defender.x -= nx * pull * 0.55;
      defender.z -= nz * pull * 0.55;
    }
    attacker.waterSpeed *= Math.max(0, 1 - dt * 4);
    defender.waterSpeed *= Math.max(0, 1 - dt * 4);
    attacker.sailLevel = 0;
    defender.sailLevel = 0;

    // Update 3D grappling rope lines between decks
    if (this.grapplingLines) {
      const posAttr = this.grapplingLines.geometry.attributes.position as THREE.BufferAttribute;
      const aFwdX = Math.sin(attacker.heading);
      const aFwdZ = -Math.cos(attacker.heading);
      const dFwdX = Math.sin(defender.heading);
      const dFwdZ = -Math.cos(defender.heading);
      const offsets = [-4.2, 0, 4.2];
      for (let i = 0; i < 3; i++) {
        const off = offsets[i];
        posAttr.setXYZ(i * 2, attacker.x + aFwdX * off, attacker.smoothY + 2.5, attacker.z + aFwdZ * off);
        posAttr.setXYZ(
          i * 2 + 1,
          defender.x + dFwdX * off,
          defender.smoothY + 2.5,
          defender.z + dFwdZ * off
        );
      }
      posAttr.needsUpdate = true;
    }

    if (b.status === 'victory_choice') return;

    // Spawn deck musket flashes, blade sparks & smoke while interactive Deck Battle runs!
    b.fxTimer += dt;
    if (b.fxTimer >= 0.34) {
      b.fxTimer = 0;
      const midPos = new THREE.Vector3(
        (attacker.x + defender.x) * 0.5 + (Math.random() - 0.5) * 4,
        Math.max(attacker.smoothY, defender.smoothY) + 2.6 + Math.random() * 1.2,
        (attacker.z + defender.z) * 0.5 + (Math.random() - 0.5) * 4
      );
      this.spawnBoardingClashFx(midPos);
      this.audio.playBoardingClash();
    }
  }

  private spawnBoardingClashFx(pos: THREE.Vector3) {
    const sparkColors = [0xfff3b0, 0xffd166, 0xff9f1c];
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: sparkColors[i % sparkColors.length],
        transparent: true,
        opacity: 1.0,
      });
      const sp = new THREE.Mesh(this.sparkGeo, mat);
      sp.position.copy(pos);
      sp.scale.setScalar(0.5 + Math.random() * 0.45);
      const sv = new THREE.Vector3(
        (Math.random() - 0.5) * 10,
        3.5 + Math.random() * 5.5,
        (Math.random() - 0.5) * 10
      );
      sp.lookAt(pos.clone().add(sv));
      this.scene.add(sp);
      this.particles.push({
        mesh: sp,
        vel: sv,
        rotVel: new THREE.Vector3(),
        age: 0,
        maxAge: 0.28 + Math.random() * 0.18,
        gravity: 18,
        growRate: -0.7,
        baseOpacity: 1.0,
        alignToVelocity: true,
      });
    }

    const smokeMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 1,
      transparent: true,
      opacity: 0.55,
    });
    const puff = new THREE.Mesh(this.smokeGeo, smokeMat);
    puff.position.copy(pos);
    puff.scale.setScalar(0.55);
    this.scene.add(puff);
    this.particles.push({
      mesh: puff,
      vel: new THREE.Vector3((Math.random() - 0.5) * 1.5, 2.2, (Math.random() - 0.5) * 1.5),
      rotVel: new THREE.Vector3(),
      age: 0,
      maxAge: 0.9,
      gravity: -0.3,
      growRate: 1.8,
      baseOpacity: 0.55,
    });
  }

  public firePlayerBroadside(side: 'port' | 'starboard' | 'auto') {
    if (this.phase !== 'playing') return;
    this.audio.unlock();

    if (this.netRole === 'guest') {
      this.onNetSend?.({
        kind: 'guest_input',
        rudderTarget: this.getLocalRudderInput(),
        fireSide: side,
        ammo: this.ammo,
      });
      return;
    }

    const ship = this.activePlayer;
    if (!ship || ship.sinking) return;

    let chosen: 'port' | 'starboard' | null = null;
    if (side === 'auto') {
      if (ship.portInRange && ship.portReloadTimer <= 0) chosen = 'port';
      else if (ship.starboardInRange && ship.starboardReloadTimer <= 0) chosen = 'starboard';
      else if (ship.portReloadTimer <= 0) chosen = 'port';
      else if (ship.starboardReloadTimer <= 0) chosen = 'starboard';
    } else {
      if (side === 'port' && ship.portReloadTimer <= 0) chosen = 'port';
      if (side === 'starboard' && ship.starboardReloadTimer <= 0) chosen = 'starboard';
    }

    if (chosen) {
      const target = this.findBestBroadsideTarget(ship, chosen);
      this.queueBroadside(ship, target, chosen, this.ammo);
    }
  }

  private getOpponents(ship: VoxelShip): VoxelShip[] {
    return (ship.team === 'player' ? this.enemyShips : this.playerShips).filter((s) => !s.sinking);
  }

  private findNearestOpponent(ship: VoxelShip): VoxelShip | null {
    const opps = this.getOpponents(ship);
    if (opps.length === 0) return null;
    let best = opps[0];
    let bestDist = Math.hypot(best.x - ship.x, best.z - ship.z);
    for (let i = 1; i < opps.length; i++) {
      const d = Math.hypot(opps[i].x - ship.x, opps[i].z - ship.z);
      if (d < bestDist) {
        bestDist = d;
        best = opps[i];
      }
    }
    return best;
  }

  private isTargetInSideArc(ship: VoxelShip, target: VoxelShip, side: 'port' | 'starboard'): boolean {
    if (target.sinking) return false;
    const dx = target.x - ship.x;
    const dz = target.z - ship.z;
    const dist = Math.hypot(dx, dz);
    if (dist > ship.cannonRange) return false;
    const bearing = Math.atan2(dx, -dz);
    const relDeg = (normalizeAngle(bearing - ship.heading) * 180) / Math.PI;
    const centerDeg = side === 'starboard' ? 90 : -90;
    return Math.abs(relDeg - centerDeg) <= BROADSIDE_ARC_HALF_DEG;
  }

  private findBestBroadsideTarget(ship: VoxelShip, side: 'port' | 'starboard'): VoxelShip | null {
    const opps = this.getOpponents(ship);
    const inArc = opps.filter((t) => this.isTargetInSideArc(ship, t, side));
    const pool = inArc.length > 0 ? inArc : opps;
    if (pool.length === 0) return null;
    return pool.reduce((best, cur) =>
      Math.hypot(cur.x - ship.x, cur.z - ship.z) < Math.hypot(best.x - ship.x, best.z - ship.z)
        ? cur
        : best
    );
  }

  private applySeaPresetVisuals() {
    const preset = SEA_STATE_PRESETS[this.seaStateId];
    this.ocean.applyEnvironment(preset, this.windDirRad, this.currentDirRad, this.currentSpeedKnots);
    this.sky.applyEnvironment(preset, this.windDirRad, this.windSpeedKnots);
    this.sunLight.color.set(preset.sunColor);
  }

  private clearDynamicEntities() {
    for (const p of this.projectiles) this.scene.remove(p.mesh);
    for (const pt of this.particles) this.scene.remove(pt.mesh);
    this.projectiles = [];
    this.particles = [];
    this.pendingShots = [];
    this.recentHits.clear();
    this.flashLight.intensity = 0;
    this.cameraShake = 0;
  }

  private pushEvent(text: string, tone: CombatEvent['tone']) {
    this.events.unshift({ id: this.nextEventId++, text, tone });
    if (this.events.length > 4) this.events.pop();
  }

  private queueBroadside(
    ship: VoxelShip,
    target: VoxelShip | null,
    side: 'port' | 'starboard',
    ammo: AmmoType
  ) {
    if (side === 'port') ship.portReloadTimer = ship.reloadDuration;
    else ship.starboardReloadTimer = ship.reloadDuration;

    const count = ship.spec.cannonsPerSide;
    for (let i = 0; i < count; i++) {
      this.pendingShots.push({
        delay: i * 0.06 + Math.random() * 0.02,
        ship,
        target,
        side,
        ammo,
        cannonIndex: i,
      });
    }
  }

  private fireSingleCannon(
    ship: VoxelShip,
    target: VoxelShip | null,
    side: 'port' | 'starboard',
    ammo: AmmoType,
    cannonIndex: number
  ) {
    if (ship.sinking) return;
    const mounts = ship.getCannonWorldPositions(side);
    const origin = mounts[cannonIndex] ?? mounts[0];
    if (!origin) return;

    const sideSign = side === 'starboard' ? 1 : -1;
    let dirX = Math.cos(ship.heading) * sideSign;
    let dirZ = Math.sin(ship.heading) * sideSign;

    const muzzleSpeed = ammo === 'round' ? 58 : 50;
    const gravity = 16.5;

    let targetDist = Math.min(ship.cannonRange * 0.8, 78);
    if (target && !target.sinking && this.isTargetInSideArc(ship, target, side)) {
      const horizDist = Math.hypot(target.x - origin.x, target.z - origin.z);
      if (horizDist > 8 && horizDist < ship.cannonRange * 1.15) {
        const flightT = horizDist / muzzleSpeed;
        const leadX = target.x + target.vx * flightT * 0.65 - origin.x;
        const leadZ = target.z + target.vz * flightT * 0.65 - origin.z;
        const leadLen = Math.hypot(leadX, leadZ);
        if (leadLen > 1) {
          dirX = leadX / leadLen;
          dirZ = leadZ / leadLen;
          targetDist = leadLen;
        }
      }
    }

    const sin2Theta = THREE.MathUtils.clamp(
      (targetDist * gravity) / (muzzleSpeed * muzzleSpeed),
      0.06,
      0.92
    );
    const elevRad = 0.5 * Math.asin(sin2Theta);

    const spreadYaw = (Math.random() - 0.5) * (ship.team === 'player' ? 0.055 : 0.085);
    const spreadElev = (Math.random() - 0.5) * 0.038 + ship.smoothRoll * 0.12 * sideSign;

    const cosY = Math.cos(spreadYaw);
    const sinY = Math.sin(spreadYaw);
    const aimX = dirX * cosY - dirZ * sinY;
    const aimZ = dirX * sinY + dirZ * cosY;

    const finalElev = THREE.MathUtils.clamp(elevRad + spreadElev, 0.04, 0.55);
    const vHoriz = muzzleSpeed * Math.cos(finalElev);
    const vY = muzzleSpeed * Math.sin(finalElev);

    const vel = new THREE.Vector3(
      aimX * vHoriz + ship.vx * 0.35,
      vY,
      aimZ * vHoriz + ship.vz * 0.35
    );

    let mesh: THREE.Object3D;
    if (ammo === 'round') {
      mesh = new THREE.Mesh(this.roundBallGeo, this.roundBallMat);
    } else {
      const grp = new THREE.Group();
      const b1 = new THREE.Mesh(this.roundBallGeo, this.roundBallMat);
      const b2 = new THREE.Mesh(this.roundBallGeo, this.roundBallMat);
      b1.scale.setScalar(0.75);
      b2.scale.setScalar(0.75);
      b1.position.x = -0.45;
      b2.position.x = 0.45;
      const bar = new THREE.Mesh(
        new THREE.BoxGeometry(0.9, 0.1, 0.1),
        new THREE.MeshBasicMaterial({ color: 0xfbbf24 })
      );
      grp.add(b1, b2, bar);
      mesh = grp;
    }
    mesh.position.copy(origin);
    this.scene.add(mesh);

    this.projectiles.push({
      mesh,
      ownerTeam: ship.team,
      ownerUid: ship.uid,
      ammo,
      damageMult: ship.spec.damageMult,
      pos: origin.clone(),
      vel,
      age: 0,
    });

    if (ship.team === 'player') this.playerShotsFired++;

    this.spawnSmokeBurst(origin, new THREE.Vector3(aimX * 4, 1.4, aimZ * 4));
    if (this.netRole === 'host') {
      this.pendingVfx.push({
        type: 'fire',
        x: origin.x,
        y: origin.y,
        z: origin.z,
        dx: aimX * 4,
        dy: 1.4,
        dz: aimZ * 4,
      });
    }
    const camDist = this.camera.position.distanceTo(origin);
    this.audio.playCannonFire(Math.max(0.15, 1 - camDist / 260));
  }

  private spawnSmokeBurst(pos: THREE.Vector3, dirVel: THREE.Vector3) {
    this.flashLight.position.copy(pos);
    this.flashLight.intensity = Math.max(this.flashLight.intensity, 18);

    const coreMat = new THREE.MeshBasicMaterial({ color: 0xfff8d6, transparent: true, opacity: 1.0 });
    const core = new THREE.Mesh(this.smokeGeo, coreMat);
    core.position.copy(pos);
    core.scale.setScalar(0.55);
    this.scene.add(core);
    this.particles.push({
      mesh: core,
      vel: dirVel.clone().multiplyScalar(0.45),
      rotVel: new THREE.Vector3(),
      age: 0,
      maxAge: 0.11,
      gravity: 0,
      growRate: 3.8,
      baseOpacity: 1.0,
    });

    const flashMat = new THREE.MeshBasicMaterial({ color: 0xff8c00, transparent: true, opacity: 0.92 });
    const flash = new THREE.Mesh(this.smokeGeo, flashMat);
    flash.position.copy(pos);
    flash.scale.setScalar(0.85);
    this.scene.add(flash);
    this.particles.push({
      mesh: flash,
      vel: dirVel.clone().multiplyScalar(0.35),
      rotVel: new THREE.Vector3(),
      age: 0,
      maxAge: 0.17,
      gravity: 0,
      growRate: 4.2,
      baseOpacity: 0.92,
    });

    // Muzzle sparks spraying forward out of the barrel
    const forwardDir = dirVel.clone().normalize();
    const sparkColors = [0xfff3b0, 0xffd166, 0xff9f1c, 0xff5400];
    const sparkCount = 11;
    for (let i = 0; i < sparkCount; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: sparkColors[i % sparkColors.length],
        transparent: true,
        opacity: 1.0,
      });
      const spark = new THREE.Mesh(this.sparkGeo, mat);
      spark.position.copy(pos);
      spark.scale.setScalar(0.65 + Math.random() * 0.65);

      const speed = 13 + Math.random() * 16;
      const sv = new THREE.Vector3(
        forwardDir.x * speed + (Math.random() - 0.5) * 9,
        forwardDir.y * speed * 0.4 + 1.5 + Math.random() * 6,
        forwardDir.z * speed + (Math.random() - 0.5) * 9
      );
      spark.lookAt(pos.clone().add(sv));
      this.scene.add(spark);
      this.particles.push({
        mesh: spark,
        vel: sv,
        rotVel: new THREE.Vector3(),
        age: 0,
        maxAge: 0.28 + Math.random() * 0.24,
        gravity: 20,
        growRate: -0.9,
        baseOpacity: 1.0,
        alignToVelocity: true,
      });
    }

    const windVx = Math.sin(this.windDirRad) * this.windSpeedKnots * 0.25;
    const windVz = -Math.cos(this.windDirRad) * this.windSpeedKnots * 0.25;
    for (let i = 0; i < 2; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        roughness: 1,
        transparent: true,
        opacity: 0.65,
      });
      const puff = new THREE.Mesh(this.smokeGeo, mat);
      puff.position.copy(pos);
      puff.scale.setScalar(0.6 + i * 0.35);
      this.scene.add(puff);
      this.particles.push({
        mesh: puff,
        vel: new THREE.Vector3(
          dirVel.x * 0.5 + windVx + (Math.random() - 0.5) * 1.5,
          1.4 + Math.random() * 1.2,
          dirVel.z * 0.5 + windVz + (Math.random() - 0.5) * 1.5
        ),
        rotVel: new THREE.Vector3(),
        age: 0,
        maxAge: 1.4 + Math.random() * 0.5,
        gravity: -0.4,
        growRate: 2.2,
        baseOpacity: 0.65,
      });
    }
  }

  private spawnImpactExplosion(
    pos: THREE.Vector3,
    impactVel: THREE.Vector3,
    target: VoxelShip,
    hitHull: boolean
  ) {
    const prev = this.recentHits.get(target.uid) ?? [];
    const list = prev.filter((t) => this.simTime - t < 1.35);
    list.push(this.simTime);
    this.recentHits.set(target.uid, list);
    const hitCount = list.length;

    const baseMult = hitHull ? 1.0 : 0.72;
    const intensity = Math.min(2.6, (0.72 + (hitCount - 1) * 0.42) * baseMult);

    this.flashLight.position.copy(pos);
    this.flashLight.intensity = Math.max(this.flashLight.intensity, 18 * intensity);

    if (target.uid === this.activePlayer?.uid || hitCount >= 2) {
      const shakeBoost = (target.uid === this.activePlayer?.uid ? 0.32 : 0.16) * intensity;
      this.cameraShake = Math.min(1.4, this.cameraShake + shakeBoost);
    }

    const camDist = this.camera.position.distanceTo(pos);
    if (hitHull || hitCount >= 2) {
      this.audio.playExplosion(Math.max(0.15, 1 - camDist / 260), intensity);
    }

    const fireColors = [0xfff8d6, 0xffb703, 0xfb5607, 0xd62828];
    const fireballLayers = Math.min(5, 1 + Math.floor(hitCount * 0.85));
    for (let i = 0; i < fireballLayers; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: fireColors[i % fireColors.length],
        transparent: true,
        opacity: 0.96,
      });
      const fb = new THREE.Mesh(this.smokeGeo, mat);
      fb.position.set(
        pos.x + (Math.random() - 0.5) * 0.9 * intensity,
        pos.y + (Math.random() - 0.5) * 0.7 * intensity,
        pos.z + (Math.random() - 0.5) * 0.9 * intensity
      );
      fb.scale.setScalar((0.55 + Math.random() * 0.45) * intensity);
      this.scene.add(fb);
      this.particles.push({
        mesh: fb,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * 3.5 * intensity,
          1.8 + Math.random() * 2.5 * intensity,
          (Math.random() - 0.5) * 3.5 * intensity
        ),
        rotVel: new THREE.Vector3(),
        age: 0,
        maxAge: 0.2 + 0.08 * intensity + Math.random() * 0.12,
        gravity: -1.5,
        growRate: 4.5 * intensity,
        baseOpacity: 0.96,
      });
    }

    if (hitCount >= 2) {
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xffc300,
        transparent: true,
        opacity: 0.82,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(this.ringGeo, ringMat);
      ring.position.copy(pos);
      ring.lookAt(this.camera.position);
      ring.scale.setScalar(0.55 * intensity);
      this.scene.add(ring);
      this.particles.push({
        mesh: ring,
        vel: new THREE.Vector3(),
        rotVel: new THREE.Vector3(),
        age: 0,
        maxAge: 0.28 + 0.06 * intensity,
        gravity: 0,
        growRate: 13 * intensity,
        baseOpacity: 0.82,
      });
    }

    const sparkCount = Math.min(34, Math.round(7 + hitCount * 6));
    const sparkPalette = [0xfff5c0, 0xffd166, 0xff9f1c, 0xf95738];
    const bounceDir = impactVel.clone().normalize().multiplyScalar(-0.4);
    for (let i = 0; i < sparkCount; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: sparkPalette[i % sparkPalette.length],
        transparent: true,
        opacity: 1.0,
      });
      const sp = new THREE.Mesh(this.sparkGeo, mat);
      sp.position.copy(pos);
      sp.scale.setScalar((0.55 + Math.random() * 0.65) * Math.min(1.8, 0.75 + intensity * 0.45));

      const spreadSpeed = (9 + Math.random() * 14) * (0.75 + intensity * 0.35);
      const sv = new THREE.Vector3(
        (Math.random() - 0.5 + bounceDir.x) * spreadSpeed,
        4 + Math.random() * 11 * (0.7 + intensity * 0.35),
        (Math.random() - 0.5 + bounceDir.z) * spreadSpeed
      );
      sp.lookAt(pos.clone().add(sv));
      this.scene.add(sp);
      this.particles.push({
        mesh: sp,
        vel: sv,
        rotVel: new THREE.Vector3(),
        age: 0,
        maxAge: 0.42 + Math.random() * 0.45,
        gravity: 22,
        growRate: -0.65,
        baseOpacity: 1.0,
        alignToVelocity: true,
      });
    }

    const windVx = Math.sin(this.windDirRad) * this.windSpeedKnots * 0.22;
    const windVz = -Math.cos(this.windDirRad) * this.windSpeedKnots * 0.22;
    const smokeCount = Math.min(6, 2 + Math.floor(hitCount * 0.8));
    for (let i = 0; i < smokeCount; i++) {
      const shade = i % 2 === 0 ? 0x2b2d34 : 0x4b5563;
      const mat = new THREE.MeshStandardMaterial({
        color: shade,
        roughness: 1,
        transparent: true,
        opacity: 0.72,
      });
      const sm = new THREE.Mesh(this.smokeGeo, mat);
      sm.position.set(
        pos.x + (Math.random() - 0.5) * 1.2 * intensity,
        pos.y + 0.4,
        pos.z + (Math.random() - 0.5) * 1.2 * intensity
      );
      sm.scale.setScalar((0.65 + Math.random() * 0.5) * intensity);
      this.scene.add(sm);
      this.particles.push({
        mesh: sm,
        vel: new THREE.Vector3(
          windVx + (Math.random() - 0.5) * 2.5 * intensity,
          2.2 + Math.random() * 2.4 * intensity,
          windVz + (Math.random() - 0.5) * 2.5 * intensity
        ),
        rotVel: new THREE.Vector3(),
        age: 0,
        maxAge: 1.25 + Math.random() * 0.7,
        gravity: -0.6,
        growRate: 2.3 * Math.min(1.6, intensity),
        baseOpacity: 0.72,
      });
    }

    this.spawnWoodSplinters(pos, impactVel, hitCount);
  }

  private spawnWoodSplinters(pos: THREE.Vector3, impactVel: THREE.Vector3, hitCount: number) {
    const splinterColors = [0x8c5a32, 0xb88b58, 0x5c3a21, 0xd4a373, 0x3b2618];
    const count = Math.min(26, 8 + hitCount * 4);
    const outDir = impactVel.clone().normalize().multiplyScalar(-0.35);

    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: splinterColors[i % splinterColors.length],
        roughness: 0.85,
      });
      const shard = new THREE.Mesh(this.splinterGeo, mat);
      shard.position.set(
        pos.x + (Math.random() - 0.5) * 1.2,
        pos.y + (Math.random() - 0.5) * 1.0,
        pos.z + (Math.random() - 0.5) * 1.2
      );
      shard.scale.set(
        0.6 + Math.random() * 0.9,
        0.6 + Math.random() * 0.8,
        0.55 + Math.random() * 1.2
      );
      shard.rotation.set(
        Math.random() * Math.PI,
        Math.random() * Math.PI,
        Math.random() * Math.PI
      );
      this.scene.add(shard);

      const speedBoost = 1 + Math.min(0.8, (hitCount - 1) * 0.2);
      this.particles.push({
        mesh: shard,
        vel: new THREE.Vector3(
          ((Math.random() - 0.5) * 16 + outDir.x * 8) * speedBoost,
          (4.5 + Math.random() * 9.5) * speedBoost,
          ((Math.random() - 0.5) * 16 + outDir.z * 8) * speedBoost
        ),
        rotVel: new THREE.Vector3(
          (Math.random() - 0.5) * 18,
          (Math.random() - 0.5) * 18,
          (Math.random() - 0.5) * 18
        ),
        age: 0,
        maxAge: 1.2 + Math.random() * 0.75,
        gravity: 21,
        growRate: 0,
      });
    }
  }

  private spawnWaterSplash(pos: THREE.Vector3) {
    const camDist = this.camera.position.distanceTo(pos);
    this.audio.playWaterSplash(Math.max(0.1, 1 - camDist / 260));

    for (let i = 0; i < 5; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: 0xe6f7ff,
        roughness: 0.6,
        transparent: true,
        opacity: 0.85,
      });
      const drop = new THREE.Mesh(this.splashGeo, mat);
      drop.position.set(pos.x, pos.y + 0.3, pos.z);
      drop.scale.setScalar(0.55 + Math.random() * 0.65);
      this.scene.add(drop);
      this.particles.push({
        mesh: drop,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * 5,
          6.5 + Math.random() * 5.5,
          (Math.random() - 0.5) * 5
        ),
        rotVel: new THREE.Vector3(),
        age: 0,
        maxAge: 0.95 + Math.random() * 0.3,
        gravity: 16,
        growRate: 1.6,
      });
    }
  }

  private spawnWoodDebris(blocks: { pos: THREE.Vector3; color: number }[]) {
    for (const b of blocks) {
      const mat = new THREE.MeshStandardMaterial({ color: b.color, roughness: 0.8 });
      const cube = new THREE.Mesh(this.woodGeo, mat);
      cube.position.copy(b.pos);
      this.scene.add(cube);
      this.particles.push({
        mesh: cube,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * 11,
          5 + Math.random() * 6,
          (Math.random() - 0.5) * 11
        ),
        rotVel: new THREE.Vector3(
          (Math.random() - 0.5) * 9,
          (Math.random() - 0.5) * 9,
          (Math.random() - 0.5) * 9
        ),
        age: 0,
        maxAge: 1.5,
        gravity: 18,
        growRate: -0.2,
      });
    }
  }

  private spawnWake(ship: VoxelShip) {
    if (ship.sinking || Math.abs(ship.waterSpeed) < 1.2) return;
    const sternDist = 8.2 * ship.spec.scale;
    const sternX = ship.x - Math.sin(ship.heading) * sternDist;
    const sternZ = ship.z + Math.cos(ship.heading) * sternDist;
    const y = this.ocean.getHeight(sternX, sternZ, this.simTime) + 0.14;

    const mat = new THREE.MeshBasicMaterial({
      color: 0xdff5ff,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const w = new THREE.Mesh(this.wakeGeo, mat);
    w.rotation.x = -Math.PI / 2;
    w.scale.setScalar(ship.spec.scale);
    w.position.set(sternX, y, sternZ);
    this.scene.add(w);
    this.particles.push({
      mesh: w,
      vel: new THREE.Vector3(0, 0, 0),
      rotVel: new THREE.Vector3(0, 0, 0),
      age: 0,
      maxAge: 2.2,
      gravity: 0,
      growRate: 1.7,
    });
  }

  private checkBattleEndAndSwitch(sunkShip: VoxelShip) {
    const alivePlayers = this.playerShips.filter((s) => !s.sinking);
    const aliveEnemies = this.enemyShips.filter((s) => !s.sinking);

    if (sunkShip.team === 'enemy') {
      if (aliveEnemies.length === 0) {
        this.phase = 'victory';
        this.pushEvent('敵方艦隊全滅！我方贏得這場帆船海戰勝利！', 'hit');
      } else {
        this.pushEvent(`擊沉 ${sunkShip.name}！尚餘 ${aliveEnemies.length} 艘敵艦！`, 'hit');
      }
    } else {
      if (alivePlayers.length === 0) {
        this.phase = 'defeat';
        this.pushEvent('我方戰艦全數沉沒！重整旗鼓再戰一場！', 'danger');
      } else {
        // Automatically switch control to surviving allied ship if active ship sank
        if (this.activePlayer.uid === sunkShip.uid) {
          const survivorIdx = this.playerShips.findIndex((s) => !s.sinking);
          if (survivorIdx >= 0) {
            this.activePlayerIndex = survivorIdx;
            this.syncAimingArcVisibility();
            this.pushEvent(
              `${sunkShip.name} 沉沒！自動接管指揮：${this.playerShips[survivorIdx].name}`,
              'danger'
            );
          }
        } else {
          this.pushEvent(`僚艦 ${sunkShip.name} 沉沒！`, 'danger');
        }
      }
    }
    this.emitHud();
  }

  private updateShipPhysics(ship: VoxelShip, allShips: VoxelShip[], dt: number) {
    if (ship.portReloadTimer > 0) ship.portReloadTimer = Math.max(0, ship.portReloadTimer - dt);
    if (ship.starboardReloadTimer > 0)
      ship.starboardReloadTimer = Math.max(0, ship.starboardReloadTimer - dt);

    if (!ship.sinking && ship.flooding > 25) {
      ship.hullHp = Math.max(0, ship.hullHp - (ship.flooding - 25) * 0.025 * dt);
    }

    if (ship.hullHp <= 0 && !ship.sinking) {
      ship.sinking = true;
      ship.sailLevel = 0;
      ship.setShowAimingArcs(false);
      this.checkBattleEndAndSwitch(ship);
    }

    if (ship.sinking) {
      ship.sinkDepth += dt * 1.45;
      ship.waterSpeed *= Math.max(0, 1 - dt * 1.5);
    }

    // Wind evaluation (Point of Sail polar curve)
    const windRes = evaluatePointOfSail(ship.heading, this.windDirRad);
    ship.pointOfSail = windRes.pointOfSail;
    ship.windEfficiency = windRes.efficiency;

    // Effective sail thrust scaled by ship class speedMult!
    const sailHealthFactor = 0.28 + 0.72 * (ship.sailHp / ship.maxSailHp);
    const floodDragFactor = 1 - (ship.flooding / 100) * 0.32;
    const maxWaterSpeed =
      this.windSpeedKnots * 0.56 * ship.spec.speedMult * sailHealthFactor * floodDragFactor;
    const targetWaterSpeed = ship.sinking ? 0 : maxWaterSpeed * ship.sailLevel * windRes.efficiency;

    const accelRate = (targetWaterSpeed > ship.waterSpeed ? 0.65 : 0.95) * ship.spec.turnMult;
    ship.waterSpeed += (targetWaterSpeed - ship.waterSpeed) * Math.min(1, dt * accelRate);

    // Rudder turning rate scaled by ship class turnMult (Small nimble, Large heavy)!
    const steerageFactor = THREE.MathUtils.clamp(Math.abs(ship.waterSpeed) / 3.8, 0.3, 1.15);
    const agilityBonus = ship.sailLevel <= 0.68 ? 1.15 : 0.92;
    const targetTurnVel = ship.sinking
      ? 0
      : ship.rudder * 0.58 * ship.spec.turnMult * steerageFactor * agilityBonus;
    ship.turnVelocity += (targetTurnVel - ship.turnVelocity) * Math.min(1, dt * 3.2);
    ship.heading = normalizeAngle(ship.heading + ship.turnVelocity * dt);

    const currentMs = this.currentSpeedKnots * 0.5144;
    const curVx = Math.sin(this.currentDirRad) * currentMs;
    const curVz = -Math.cos(this.currentDirRad) * currentMs;

    ship.vx = Math.sin(ship.heading) * ship.waterSpeed + curVx;
    ship.vz = -Math.cos(ship.heading) * ship.waterSpeed + curVz;

    ship.x += ship.vx * dt;
    ship.z += ship.vz * dt;

    const arenaLimit = 360;
    const distFromOrigin = Math.hypot(ship.x, ship.z);
    if (distFromOrigin > arenaLimit) {
      const pull = (distFromOrigin - arenaLimit) * 0.4;
      ship.x -= (ship.x / distFromOrigin) * pull * dt;
      ship.z -= (ship.z / distFromOrigin) * pull * dt;
    }

    // Ship-to-ship collision separation across all ships
    for (const other of allShips) {
      if (other.uid === ship.uid) continue;
      const dx = ship.x - other.x;
      const dz = ship.z - other.z;
      const sep = Math.hypot(dx, dz);
      const minSep = (ship.spec.collisionRadius + other.spec.collisionRadius) * 0.55;
      if (sep > 0.01 && sep < minSep) {
        const push = (minSep - sep) * 0.45;
        ship.x += (dx / sep) * push;
        ship.z += (dz / sep) * push;
      }
    }

    // 4-point Ocean Buoyancy
    const beamWindStrength = Math.abs(Math.sin(windRes.relativeWindRad));
    const windHeelRad =
      windRes.heelSign * beamWindStrength * ship.sailLevel * (this.windSpeedKnots / 30) * 0.16;

    const pose = computeHullBuoyancy(
      ship.x,
      ship.z,
      ship.heading,
      this.simTime,
      this.ocean.waves,
      7.2 * ship.spec.scale,
      2.6 * ship.spec.scale,
      windHeelRad,
      ship.flooding / 100,
      ship.sinkDepth
    );

    const lerp = Math.min(1, dt * 6.5);
    ship.smoothY += (pose.y - ship.smoothY) * lerp;
    ship.smoothPitch += (pose.pitch - ship.smoothPitch) * lerp;
    ship.smoothRoll += (pose.roll - ship.smoothRoll) * lerp;

    // P1-3: Tactical 3D Shallow Water Hazard Damage (1x Small / 2x Medium / 3x Large)
    if (!ship.sinking && this.tacticalShoals.length > 0) {
      const inShoal = this.tacticalShoals.some(
        (sh) => Math.hypot(ship.x - sh.x, ship.z - sh.z) < sh.radius
      );
      if (inShoal) {
        if (!this.shipInShoals.has(ship.uid)) {
          this.shipInShoals.add(ship.uid);
          if (ship.team === 'player') {
            this.pushEvent(`⚠️ ${ship.name} 駛入淺灘暗礁！大型艦船體正加速受損！`, 'danger');
          }
        }
        const mult = ship.shipClass === 'large' ? 3 : ship.shipClass === 'medium' ? 2 : 1;
        ship.hullHp = Math.max(0, ship.hullHp - 1.6 * mult * dt);
      } else if (this.shipInShoals.has(ship.uid)) {
        this.shipInShoals.delete(ship.uid);
      }
    }

    // Broadside arc check against ANY living opposing ship
    const opps = this.getOpponents(ship);
    ship.starboardInRange = opps.some((opp) => this.isTargetInSideArc(ship, opp, 'starboard'));
    ship.portInRange = opps.some((opp) => this.isTargetInSideArc(ship, opp, 'port'));

    ship.updateVisuals(dt, this.windDirRad, this.simTime);
  }

  private updateProjectiles(dt: number) {
    const gravity = 16.5;
    const windPushX = Math.sin(this.windDirRad) * this.windSpeedKnots * 0.04;
    const windPushZ = -Math.cos(this.windDirRad) * this.windSpeedKnots * 0.04;

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.age += dt;
      p.vel.y -= gravity * dt;
      p.vel.x += windPushX * dt;
      p.vel.z += windPushZ * dt;
      p.pos.addScaledVector(p.vel, dt);
      p.mesh.position.copy(p.pos);
      if (p.ammo === 'chain') {
        p.mesh.rotation.y += dt * 18;
        p.mesh.rotation.z += dt * 12;
      }

      // Check hit against all living opposing ships
      const targets = (p.ownerTeam === 'player' ? this.enemyShips : this.playerShips).filter(
        (s) => !s.sinking
      );
      let didHit = false;

      for (const target of targets) {
        const localPt = target.hullGroup.worldToLocal(p.pos.clone());
        const hitHull =
          Math.abs(localPt.x) < 3.4 &&
          Math.abs(localPt.z) < 8.6 &&
          localPt.y > -1.2 &&
          localPt.y < 4.0;
        const hitSails =
          Math.abs(localPt.x) < 4.5 &&
          Math.abs(localPt.z) < 9.5 &&
          localPt.y >= 3.2 &&
          localPt.y < 19.5;

        if (hitHull || hitSails) {
          didHit = true;
          if (p.ownerTeam === 'player') this.playerHits++;

          const camDist = this.camera.position.distanceTo(p.pos);
          this.audio.playWoodHit(Math.max(0.15, 1 - camDist / 260));
          this.spawnImpactExplosion(p.pos, p.vel, target, hitHull);
          if (this.netRole === 'host') {
            this.pendingVfx.push({
              type: 'hit',
              x: p.pos.x,
              y: p.pos.y,
              z: p.pos.z,
              dx: p.vel.x,
              dy: p.vel.y,
              dz: p.vel.z,
              targetUid: target.uid,
              hitHull,
            });
          }

          if (p.ammo === 'round') {
            const dmg = (hitHull ? 6.0 : 2.8) * p.damageMult;
            target.hullHp = Math.max(0, target.hullHp - dmg);
            target.sailHp = Math.max(10, target.sailHp - (hitSails ? 3.8 : 0.9) * p.damageMult);
            if (hitHull) {
              target.crew = Math.max(8, target.crew - (1.8 + Math.random() * 2.2) * p.damageMult);
            }
            const broken = target.applyBlockDamage(p.pos, hitHull ? 3 : 1);
            this.spawnWoodDebris(broken);
            if (p.ownerTeam === 'player' && hitHull && Math.random() < 0.25) {
              this.pushEvent(`實心彈命中 ${target.name}！木塊碎裂進水`, 'hit');
            }
          } else {
            target.sailHp = Math.max(10, target.sailHp - (hitSails ? 10.5 : 6.0) * p.damageMult);
            target.hullHp = Math.max(0, target.hullHp - 1.8 * p.damageMult);
            const broken = target.applyBlockDamage(p.pos, 1);
            this.spawnWoodDebris(broken);
            if (p.ownerTeam === 'player' && Math.random() < 0.28) {
              this.pushEvent(`鏈彈撕裂 ${target.name} 風帆！航速下降`, 'hit');
            }
          }
          break;
        }
      }

      if (didHit) {
        this.scene.remove(p.mesh);
        this.projectiles.splice(i, 1);
        continue;
      }

      const waterY = this.ocean.getHeight(p.pos.x, p.pos.z, this.simTime);
      if (p.pos.y <= waterY || p.age > 6.5) {
        if (p.pos.y <= waterY) {
          this.spawnWaterSplash(new THREE.Vector3(p.pos.x, waterY, p.pos.z));
          if (this.netRole === 'host') {
            this.pendingVfx.push({ type: 'splash', x: p.pos.x, y: waterY, z: p.pos.z });
          }
        }
        this.scene.remove(p.mesh);
        this.projectiles.splice(i, 1);
      }
    }
  }

  private updateParticles(dt: number) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.age += dt;
      if (pt.age >= pt.maxAge) {
        this.scene.remove(pt.mesh);
        const mat = pt.mesh.material as THREE.Material;
        if (mat !== this.roundBallMat) mat.dispose();
        this.particles.splice(i, 1);
        continue;
      }

      pt.vel.y -= pt.gravity * dt;
      pt.mesh.position.addScaledVector(pt.vel, dt);
      if (pt.alignToVelocity && pt.vel.lengthSq() > 0.05) {
        pt.mesh.lookAt(pt.mesh.position.clone().add(pt.vel));
      } else {
        pt.mesh.rotation.x += pt.rotVel.x * dt;
        pt.mesh.rotation.y += pt.rotVel.y * dt;
        pt.mesh.rotation.z += pt.rotVel.z * dt;
      }

      if (pt.growRate !== 0) {
        const s = Math.max(0.05, pt.mesh.scale.x + pt.growRate * dt);
        pt.mesh.scale.setScalar(s);
      }

      const mat = pt.mesh.material as THREE.MeshStandardMaterial;
      if (mat.transparent) {
        const base = pt.baseOpacity ?? 0.75;
        mat.opacity = Math.max(0, (1 - pt.age / pt.maxAge) * base);
      }
    }

    if (this.flashLight.intensity > 0.05) {
      this.flashLight.intensity *= Math.max(0, 1 - dt * 16);
    } else {
      this.flashLight.intensity = 0;
    }
  }

  private updateCamera(dt: number) {
    const focus = this.activePlayer;
    if (!focus) return;

    // Menu showcase uses gentle scenic orbit; active battle locks to rock-steady God-eye tactical view!
    const effectiveMode: CameraMode = this.phase === 'menu' ? 'follow' : this.cameraMode;

    if (effectiveMode === 'tactical') {
      const living = this.allShips.filter((s) => !s.sinking);
      const pool = living.length > 0 ? living : this.allShips;
      let sumX = 0;
      let sumZ = 0;
      for (const s of pool) {
        sumX += s.x;
        sumZ += s.z;
      }
      const midX = sumX / pool.length;
      const midZ = sumZ / pool.length;
      let maxSpread = 52;
      for (const s of pool) {
        maxSpread = Math.max(maxSpread, Math.hypot(s.x - midX, s.z - midZ) * 2);
      }
      // Rock-steady fixed North-Up God's-Eye view: zero rotation, zero wave bobbing, zero shake!
      const height = THREE.MathUtils.clamp((maxSpread * 0.68 + 64) * this.tacticalZoom, 72, 240);
      const desired = new THREE.Vector3(midX, height, midZ + height * 0.32);
      this.camera.position.lerp(desired, Math.min(1, dt * 3.5));
      this.camera.lookAt(midX, 0, midZ);
    } else if (effectiveMode === 'deck') {
      const distBack = 14 * focus.spec.scale;
      const backX = focus.x - Math.sin(focus.heading) * distBack;
      const backZ = focus.z + Math.cos(focus.heading) * distBack;
      const desired = new THREE.Vector3(backX, 9.5 * focus.spec.scale, backZ);
      this.camera.position.lerp(desired, Math.min(1, dt * 6));
      const lookX = focus.x + Math.sin(focus.heading) * 38;
      const lookZ = focus.z - Math.cos(focus.heading) * 38;
      this.camera.lookAt(lookX, 3.5, lookZ);
    } else {
      const targetPos = new THREE.Vector3(focus.x, 3.2, focus.z);
      const yaw = this.phase === 'menu' ? focus.heading + this.orbitYaw : this.orbitYaw;
      const scaledDist = this.orbitDist * (0.85 + focus.spec.scale * 0.15);
      const horiz = Math.cos(this.orbitPitch) * scaledDist;
      const desired = new THREE.Vector3(
        focus.x - Math.sin(yaw) * horiz,
        Math.max(6, Math.sin(this.orbitPitch) * scaledDist + 4),
        focus.z + Math.cos(yaw) * horiz
      );
      this.camera.position.lerp(desired, Math.min(1, dt * 5));
      this.camera.lookAt(targetPos);
    }
    this.cameraShake = 0;
  }

  private getLocalRudderInput(): number {
    let rudderTarget = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft') || this.touchRudder < 0) rudderTarget -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight') || this.touchRudder > 0) rudderTarget += 1;
    return rudderTarget;
  }

  private handleInput(dt: number) {
    if (this.phase !== 'playing') return;
    const rudderTarget = this.getLocalRudderInput();

    if (this.netRole === 'guest') {
      if (rudderTarget !== this.lastSentGuestRudder) {
        this.lastSentGuestRudder = rudderTarget;
        this.onNetSend?.({ kind: 'guest_input', rudderTarget });
      }
      return;
    }

    const ship = this.activePlayer;
    if (!ship || ship.sinking) return;

    if (rudderTarget !== 0) {
      ship.rudder = THREE.MathUtils.clamp(ship.rudder + rudderTarget * dt * 2.2, -1, 1);
    } else {
      ship.rudder *= Math.max(0, 1 - dt * 2.8);
      if (Math.abs(ship.rudder) < 0.02) ship.rudder = 0;
    }

    // Host also applies remote Guest rudder input smoothly to Guest's active ship!
    if (this.netRole === 'host') {
      const gShip = this.activeGuestShip;
      if (gShip && !gShip.sinking) {
        if (this.remoteGuestRudder !== 0) {
          gShip.rudder = THREE.MathUtils.clamp(
            gShip.rudder + this.remoteGuestRudder * dt * 2.2,
            -1,
            1
          );
        } else {
          gShip.rudder *= Math.max(0, 1 - dt * 2.8);
          if (Math.abs(gShip.rudder) < 0.02) gShip.rudder = 0;
        }
      }
    }
  }

  private runAiForShip(ship: VoxelShip, dt: number) {
    if (ship.sinking) return;
    if (
      this.activeBoarding &&
      (this.activeBoarding.attacker.uid === ship.uid ||
        this.activeBoarding.defender.uid === ship.uid)
    ) {
      return;
    }
    const ctrl = this.aiControllers.get(ship.uid);
    const admiral =
      ship.team === 'enemy' && this.activeBattleContext
        ? ADMIRAL_PROFILES[this.activeBattleContext.admiralId]
        : undefined;

    // P1-2: Admiral flagshipFocus prioritizes opposing flagship!
    const opps = this.getOpponents(ship);
    let target = this.findNearestOpponent(ship);
    if (admiral && admiral.flagshipFocus > 0.75) {
      const flag = opps.find((o) => o.isFlagship);
      if (flag) target = flag;
    }
    if (!ctrl || !target) return;

    const aiDiff: Difficulty = ship.team === 'player' ? 'veteran' : this.difficulty;
    const cmd = ctrl.decide(ship, target, this.windDirRad, aiDiff, dt, {
      admiral,
      wingmanOrder: ship.team === 'player' ? this.wingmanOrder : undefined,
      leader: ship.team === 'player' ? this.activePlayer : undefined,
      shoals: this.tacticalShoals,
    });
    ship.rudder += (cmd.rudder - ship.rudder) * Math.min(1, dt * 3.0);
    ship.sailLevel += (cmd.sailLevel - ship.sailLevel) * Math.min(1, dt * 2.5);
    if (cmd.fireSide) {
      const fireTarget = this.findBestBroadsideTarget(ship, cmd.fireSide);
      this.queueBroadside(ship, fireTarget, cmd.fireSide, cmd.ammo);
    }
  }

  private loop = (nowMs: number) => {
    this.rafId = requestAnimationFrame(this.loop);
    const rawDt = Math.min(0.05, (nowMs - this.lastFrameMs) / 1000);
    this.lastFrameMs = nowMs;

    const timeMult = this.phase === 'playing' ? this.tacticalTimeScale : 1;
    const dt = rawDt * timeMult;
    this.simTime += dt;

    const all = this.allShips;

    if (this.phase === 'playing' && dt > 0) {
      this.elapsedSeconds += dt;
      this.windDirRad += Math.sin(this.simTime * 0.06) * 0.004 * dt;

      this.handleInput(dt);
      this.updateBoarding(dt);

      // Inactive allied player ships are piloted by AI wingman!
      this.playerShips.forEach((s, idx) => {
        if (idx !== this.activePlayerIndex) {
          this.runAiForShip(s, dt);
        }
      });

      // All enemy ships piloted by enemy AI (except Guest's active human-controlled ship in Online Host mode!)
      this.enemyShips.forEach((e, idx) => {
        if (this.netRole === 'host' && idx === this.activeGuestIndex) return;
        this.runAiForShip(e, dt);
      });
    } else if (this.phase !== 'playing') {
      this.orbitYaw += rawDt * 0.14;
      for (const s of all) s.sailLevel = 0.66;
    }

    if (dt > 0) {
      if (this.netRole === 'guest') {
        // Guest smoothly integrates local motion + 4-point ocean buoyancy & particles at 60 FPS
        for (const s of all) {
          s.x += s.vx * dt;
          s.z += s.vz * dt;
          const windRes = evaluatePointOfSail(s.heading, this.windDirRad);
          s.pointOfSail = windRes.pointOfSail;
          s.windEfficiency = windRes.efficiency;
          const beamWind = Math.abs(Math.sin(windRes.relativeWindRad));
          const heel = windRes.heelSign * beamWind * s.sailLevel * (this.windSpeedKnots / 30) * 0.16;
          const pose = computeHullBuoyancy(
            s.x,
            s.z,
            s.heading,
            this.simTime,
            this.ocean.waves,
            7.2 * s.spec.scale,
            2.6 * s.spec.scale,
            heel,
            s.flooding / 100,
            s.sinkDepth
          );
          const lerp = Math.min(1, dt * 6.5);
          s.smoothY += (pose.y - s.smoothY) * lerp;
          s.smoothPitch += (pose.pitch - s.smoothPitch) * lerp;
          s.smoothRoll += (pose.roll - s.smoothRoll) * lerp;
          const opps = this.getOpponents(s);
          s.starboardInRange = opps.some((opp) => this.isTargetInSideArc(s, opp, 'starboard'));
          s.portInRange = opps.some((opp) => this.isTargetInSideArc(s, opp, 'port'));
          s.updateVisuals(dt, this.windDirRad, this.simTime);
        }
        this.updateParticles(dt);
      } else {
        // Authoritative simulation (Offline & Online Host)
        for (let i = this.pendingShots.length - 1; i >= 0; i--) {
          const s = this.pendingShots[i];
          s.delay -= dt;
          if (s.delay <= 0) {
            this.fireSingleCannon(s.ship, s.target, s.side, s.ammo, s.cannonIndex);
            this.pendingShots.splice(i, 1);
          }
        }

        for (const s of all) {
          this.updateShipPhysics(s, all, dt);
        }

        this.updateProjectiles(dt);
        this.updateParticles(dt);
      }

      this.wakeTimer += dt;
      if (this.wakeTimer >= 0.16) {
        this.wakeTimer = 0;
        for (const s of all) this.spawnWake(s);
      }

      // Host broadcasts authoritative state at 20Hz over WebRTC
      if (this.netRole === 'host' && this.onNetSend) {
        this.netSyncTimer += rawDt;
        if (this.netSyncTimer >= 0.05) {
          this.netSyncTimer = 0;
          const ships: NetShipSync[] = all.map((s) => ({
            uid: s.uid,
            team: s.team,
            x: s.x,
            z: s.z,
            vx: s.vx,
            vz: s.vz,
            heading: s.heading,
            waterSpeed: s.waterSpeed,
            rudder: s.rudder,
            sailLevel: s.sailLevel,
            hullHp: s.hullHp,
            sailHp: s.sailHp,
            crew: s.crew,
            flooding: s.flooding,
            portReloadTimer: s.portReloadTimer,
            starboardReloadTimer: s.starboardReloadTimer,
            sinking: s.sinking,
            sinkDepth: s.sinkDepth,
          }));
          this.onNetSend({
            kind: 'state',
            simTime: this.simTime,
            elapsedSeconds: this.elapsedSeconds,
            phase: this.phase,
            windDirRad: this.windDirRad,
            windSpeedKnots: this.windSpeedKnots,
            currentDirRad: this.currentDirRad,
            currentSpeedKnots: this.currentSpeedKnots,
            ships,
            vfx: this.pendingVfx.splice(0, this.pendingVfx.length),
            eventText: this.latestNetEvent?.text,
            eventTone: this.latestNetEvent?.tone,
          });
          this.latestNetEvent = null;
        }
      }
    }

    const focus = this.activePlayer;
    this.ocean.update(
      this.simTime,
      dt,
      focus?.x ?? 0,
      focus?.z ?? 0,
      this.windDirRad,
      this.windSpeedKnots,
      this.currentDirRad,
      this.currentSpeedKnots
    );
    this.updateCamera(rawDt);
    this.sky.update(this.simTime, this.camera.position, this.windDirRad, this.windSpeedKnots);
    this.renderer.render(this.scene, this.camera);

    this.hudEmitTimer += rawDt;
    if (this.hudEmitTimer >= 0.08) {
      this.hudEmitTimer = 0;
      this.emitHud();
    }
  };

  private emitHud() {
    const active = this.activePlayer;
    if (!active) return;
    const nearestEnemy = this.findNearestOpponent(active) ?? this.enemyShips[0];
    const dist = nearestEnemy
      ? Math.round(Math.hypot(active.x - nearestEnemy.x, active.z - nearestEnemy.z))
      : 0;

    const boardingState: BoardingState | null = this.activeBoarding
      ? {
          status: this.activeBoarding.status,
          attackerName: this.activeBoarding.attacker.name,
          attackerClassLabel: this.activeBoarding.attacker.spec.shortLabel,
          attackerCrew: Math.round(this.activeBoarding.attacker.crew),
          attackerMaxCrew: this.activeBoarding.attacker.maxCrew,
          attackerHullPct: Math.round(
            (this.activeBoarding.attacker.hullHp / this.activeBoarding.attacker.maxHullHp) * 100
          ),
          defenderUid: this.activeBoarding.defender.uid,
          defenderName: this.activeBoarding.defender.name,
          defenderClassLabel: this.activeBoarding.defender.spec.shortLabel,
          defenderCrew: Math.round(this.activeBoarding.defender.crew),
          defenderMaxCrew: this.activeBoarding.defender.maxCrew,
          defenderHullPct: Math.round(
            (this.activeBoarding.defender.hullHp / this.activeBoarding.defender.maxHullHp) * 100
          ),
          winChancePct: Math.round(this.activeBoarding.winChance * 100),
          progress: Math.min(1, this.activeBoarding.elapsed / this.activeBoarding.duration),
          mySide: this.netRole === 'guest' ? 'guest' : 'host',
          winnerSide: this.activeBoarding.winnerSide,
          isOnlinePvp: this.netRole !== 'offline',
        }
      : null;

    const myShips = this.netRole === 'guest' ? this.enemyShips : this.playerShips;
    const oppShips = this.netRole === 'guest' ? this.playerShips : this.enemyShips;
    const myActiveIdx = this.netRole === 'guest' ? this.activeGuestIndex : this.activePlayerIndex;

    this.onHudUpdate({
      phase: this.phase,
      fleetMode: this.fleetMode,
      playerClass: this.playerClass,
      enemyClass: this.enemyClass,
      activePlayerIndex: myActiveIdx,
      player: active.getTelemetry(),
      playerShips: myShips.map((s) => s.getTelemetry()),
      enemyShips: oppShips.map((s) => s.getTelemetry()),
      boardingCandidate: this.getBoardingCandidate(),
      boarding: boardingState,
      capturedCount: this.capturedCount,
      tacticalTimeScale: this.tacticalTimeScale,
      wingmanOrder: this.wingmanOrder,
      netRole: this.netRole,
      isCampaignBattle: this.activeBattleContext !== null,
      retreatAllowed: this.activeBattleContext?.retreatAllowed ?? false,
      minimapShips: this.allShips.map((s) => ({
        uid: s.uid,
        team: s.team,
        x: s.x,
        z: s.z,
        headingDeg: Math.round((((s.heading * 180) / Math.PI) % 360 + 360) % 360),
        isFlagship: s.isFlagship,
        isActive: s.uid === active.uid,
        sinking: s.sinking,
      })),
      windDirDeg: Math.round(normalizeDeg((this.windDirRad * 180) / Math.PI)),
      windSpeedKnots: Math.round(this.windSpeedKnots * 10) / 10,
      currentDirDeg: Math.round(normalizeDeg((this.currentDirRad * 180) / Math.PI)),
      currentSpeedKnots: Math.round(this.currentSpeedKnots * 10) / 10,
      ammo: this.ammo,
      cameraMode: this.cameraMode,
      distanceMeters: dist,
      elapsedSeconds: Math.floor(this.elapsedSeconds),
      playerShotsFired: this.playerShotsFired,
      playerHits: this.playerHits,
      events: [...this.events],
    });
  }

  private onKeyDown = (e: KeyboardEvent) => {
    this.keys.add(e.code);
    if (this.phase !== 'playing') return;
    if (e.code === 'KeyW' || e.code === 'ArrowUp') this.adjustSailStep(1);
    else if (e.code === 'KeyS' || e.code === 'ArrowDown') this.adjustSailStep(-1);
    else if (e.code === 'KeyQ') this.firePlayerBroadside('port');
    else if (e.code === 'KeyE') this.firePlayerBroadside('starboard');
    else if (e.code === 'Space') {
      e.preventDefault();
      this.firePlayerBroadside('auto');
    } else if (e.code === 'Tab') {
      e.preventDefault();
      this.switchPlayerShip();
    } else if (e.code === 'KeyB') {
      this.initiateBoarding();
    } else if (e.code === 'KeyP') {
      this.setTacticalTimeScale(this.tacticalTimeScale === 0 ? 1 : 0);
    } else if (e.code === 'Digit1') this.setAmmo('round');
    else if (e.code === 'Digit2') this.setAmmo('chain');
    else if (e.code === 'KeyC') this.cycleCameraMode();
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private onPointerDown = (e: PointerEvent) => {
    this.isDragging = true;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
  };

  private onPointerMove = (e: PointerEvent) => {
    if (!this.isDragging) return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.orbitYaw += dx * 0.006;
    this.orbitPitch = THREE.MathUtils.clamp(this.orbitPitch + dy * 0.005, 0.12, 1.25);
  };

  private onPointerUp = () => {
    this.isDragging = false;
  };

  private onWheel = (e: WheelEvent) => {
    if (this.cameraMode === 'tactical') {
      this.tacticalZoom = THREE.MathUtils.clamp(this.tacticalZoom + e.deltaY * 0.0008, 0.65, 1.55);
    } else {
      this.orbitDist = THREE.MathUtils.clamp(this.orbitDist + e.deltaY * 0.04, 24, 130);
    }
  };

  private onResize = () => {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private bindEvents() {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('resize', this.onResize);
    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    dom.addEventListener('wheel', this.onWheel, { passive: true });
  }

  public dispose() {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
