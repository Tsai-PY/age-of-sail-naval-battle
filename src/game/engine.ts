import * as THREE from 'three';
import {
  AmmoType,
  CameraMode,
  CombatEvent,
  Difficulty,
  GamePhase,
  HudSnapshot,
  SEA_STATE_PRESETS,
  SeaStateId,
} from './types';
import { OceanSystem } from './ocean';
import { computeHullBuoyancy, evaluatePointOfSail, normalizeAngle, normalizeDeg } from './physics';
import {
  BROADSIDE_ARC_HALF_DEG,
  CANNON_RANGE,
  RELOAD_DURATION,
  VoxelShip,
} from './voxelShip';
import { EnemyCaptainAI } from './ai';
import { NavalAudio } from './audio';

interface Projectile {
  mesh: THREE.Object3D;
  owner: 'player' | 'enemy';
  ammo: AmmoType;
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
  target: VoxelShip;
  side: 'port' | 'starboard';
  ammo: AmmoType;
  cannonIndex: number;
}

export class NavalBattleEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private ocean: OceanSystem;
  private skyMesh: THREE.Mesh;
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;

  private player!: VoxelShip;
  private enemy!: VoxelShip;
  private ai = new EnemyCaptainAI();
  public audio = new NavalAudio();

  // Environment state
  private seaStateId: SeaStateId = 'tradeWinds';
  private difficulty: Difficulty = 'veteran';
  private windDirRad = (62 * Math.PI) / 180; // Blowing toward ENE
  private windSpeedKnots = 14;
  private currentDirRad = (155 * Math.PI) / 180; // Flowing toward SSE
  private currentSpeedKnots = 2.5;

  // Game state
  private phase: GamePhase = 'menu';
  private ammo: AmmoType = 'round';
  private cameraMode: CameraMode = 'follow';
  private elapsedSeconds = 0;
  private simTime = 0;
  private playerShotsFired = 0;
  private playerHits = 0;
  private events: CombatEvent[] = [];
  private nextEventId = 1;

  // Input state
  private keys = new Set<string>();
  private touchRudder = 0; // -1, 0, +1
  private orbitYaw = 0.25;
  private orbitPitch = 0.42;
  private orbitDist = 52;
  private isDragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;

  // Dynamic combat entities
  private projectiles: Projectile[] = [];
  private particles: Particle[] = [];
  private pendingShots: PendingShot[] = [];
  private recentHits: Record<'player' | 'enemy', number[]> = { player: [], enemy: [] };
  private flashLight: THREE.PointLight;
  private cameraShake = 0;
  private wakeTimer = 0;
  private hudEmitTimer = 0;
  private rafId = 0;
  private lastFrameMs = 0;
  private onHudUpdate: (snapshot: HudSnapshot) => void;

  // Shared geometries/materials for performance
  private roundBallGeo = new THREE.SphereGeometry(0.28, 8, 8);
  private roundBallMat = new THREE.MeshStandardMaterial({ color: 0x181a1f, metalness: 0.7, roughness: 0.4 });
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

    // Sky dome
    this.skyMesh = this.createSkyDome(preset.skyTopColor, preset.skyHorizonColor);
    this.scene.add(this.skyMesh);

    // Lights
    this.hemiLight = new THREE.HemisphereLight(0xcbeeff, 0x15405c, 0.95);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(preset.sunColor, 2.0);
    this.sunLight.position.set(140, 125, -220);
    this.scene.add(this.sunLight);

    this.flashLight = new THREE.PointLight(0xff9421, 0, 62);
    this.scene.add(this.flashLight);

    // Distant Caribbean islands for visual reference & horizon depth
    this.addHorizonIslands();

    // Ocean (Ocean Community Next Gen inspired shader + current drift particles)
    this.ocean = new OceanSystem(preset, this.windDirRad, this.currentDirRad);
    this.ocean.addToScene(this.scene);

    // Spawn ships
    this.spawnShips();

    // Bind events
    this.bindEvents();
    this.lastFrameMs = performance.now();
    this.emitHud();
    this.loop(this.lastFrameMs);
  }

  private createSkyDome(topHex: string, horizonHex: string): THREE.Mesh {
    const geo = new THREE.SphereGeometry(1250, 24, 16);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTop: { value: new THREE.Color(topHex) },
        uHorizon: { value: new THREE.Color(horizonHex) },
        uSunDir: { value: new THREE.Vector3(0.48, 0.42, -0.77).normalize() },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uTop;
        uniform vec3 uHorizon;
        uniform vec3 uSunDir;
        varying vec3 vDir;
        void main() {
          float h = clamp(vDir.y, 0.0, 1.0);
          vec3 col = mix(uHorizon, uTop, pow(h, 0.55));
          float sunDot = max(0.0, dot(normalize(vDir), uSunDir));
          col += vec3(1.0, 0.94, 0.78) * (pow(sunDot, 120.0) * 1.4 + pow(sunDot, 12.0) * 0.22);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    return new THREE.Mesh(geo, mat);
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

  private spawnShips() {
    if (this.player) this.scene.remove(this.player.root);
    if (this.enemy) this.scene.remove(this.enemy.root);

    this.player = new VoxelShip(
      'player',
      '皇家雙桅艦・無畏號',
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
      -52,
      26,
      (35 * Math.PI) / 180
    );

    this.enemy = new VoxelShip(
      'enemy',
      '海盜雙桅艦・復仇號',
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
      56,
      -34,
      (215 * Math.PI) / 180
    );

    this.scene.add(this.player.root);
    this.scene.add(this.enemy.root);
  }

  public startBattle(seaStateId?: SeaStateId, difficulty?: Difficulty) {
    this.audio.unlock();
    if (seaStateId) this.seaStateId = seaStateId;
    if (difficulty) this.difficulty = difficulty;

    // Randomize wind & current directions per battle for replayability
    this.windDirRad = Math.random() * Math.PI * 2;
    this.currentDirRad = this.windDirRad + (0.6 + Math.random() * 1.8) * (Math.random() < 0.5 ? 1 : -1);

    const preset = SEA_STATE_PRESETS[this.seaStateId];
    this.windSpeedKnots = preset.windSpeedKnots;
    this.currentSpeedKnots = preset.currentSpeedKnots;
    this.applySeaPresetVisuals();

    this.clearDynamicEntities();
    this.spawnShips();

    this.phase = 'playing';
    this.elapsedSeconds = 0;
    this.playerShotsFired = 0;
    this.playerHits = 0;
    this.events = [];
    this.pushEvent('海戰開始！注意風向與洋流，搶佔上風側舷射擊位置！', 'info');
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
    this.emitHud();
  }

  public cycleCameraMode() {
    const order: CameraMode[] = ['follow', 'tactical', 'deck'];
    const idx = order.indexOf(this.cameraMode);
    this.cameraMode = order[(idx + 1) % order.length];
    this.emitHud();
  }

  public setSailLevel(level: number) {
    if (this.player && !this.player.sinking) {
      this.player.sailLevel = THREE.MathUtils.clamp(level, 0, 1);
      this.emitHud();
    }
  }

  public adjustSailStep(delta: number) {
    const steps = [0, 0.33, 0.66, 1.0];
    let bestIdx = 0;
    let bestDist = 99;
    steps.forEach((v, i) => {
      const d = Math.abs(v - this.player.sailLevel);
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

  public firePlayerBroadside(side: 'port' | 'starboard' | 'auto') {
    if (this.phase !== 'playing' || this.player.sinking) return;
    this.audio.unlock();

    let chosen: 'port' | 'starboard' | null = null;
    if (side === 'auto') {
      if (this.player.portInRange && this.player.portReloadTimer <= 0) chosen = 'port';
      else if (this.player.starboardInRange && this.player.starboardReloadTimer <= 0) chosen = 'starboard';
      else if (this.player.portReloadTimer <= 0) chosen = 'port';
      else if (this.player.starboardReloadTimer <= 0) chosen = 'starboard';
    } else {
      if (side === 'port' && this.player.portReloadTimer <= 0) chosen = 'port';
      if (side === 'starboard' && this.player.starboardReloadTimer <= 0) chosen = 'starboard';
    }

    if (chosen) {
      this.queueBroadside(this.player, this.enemy, chosen, this.ammo);
    }
  }

  private applySeaPresetVisuals() {
    const preset = SEA_STATE_PRESETS[this.seaStateId];
    this.ocean.applyEnvironment(preset, this.windDirRad, this.currentDirRad, this.currentSpeedKnots);
    const skyUniforms = (this.skyMesh.material as THREE.ShaderMaterial).uniforms;
    skyUniforms.uTop.value.set(preset.skyTopColor);
    skyUniforms.uHorizon.value.set(preset.skyHorizonColor);
    this.sunLight.color.set(preset.sunColor);
  }

  private clearDynamicEntities() {
    for (const p of this.projectiles) this.scene.remove(p.mesh);
    for (const pt of this.particles) this.scene.remove(pt.mesh);
    this.projectiles = [];
    this.particles = [];
    this.pendingShots = [];
    this.recentHits = { player: [], enemy: [] };
    this.flashLight.intensity = 0;
    this.cameraShake = 0;
  }

  private pushEvent(text: string, tone: CombatEvent['tone']) {
    this.events.unshift({ id: this.nextEventId++, text, tone });
    if (this.events.length > 4) this.events.pop();
  }

  private queueBroadside(
    ship: VoxelShip,
    target: VoxelShip,
    side: 'port' | 'starboard',
    ammo: AmmoType
  ) {
    if (side === 'port') ship.portReloadTimer = RELOAD_DURATION;
    else ship.starboardReloadTimer = RELOAD_DURATION;

    for (let i = 0; i < 5; i++) {
      this.pendingShots.push({
        delay: i * 0.065 + Math.random() * 0.02,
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
    target: VoxelShip,
    side: 'port' | 'starboard',
    ammo: AmmoType,
    cannonIndex: number
  ) {
    const mounts = ship.getCannonWorldPositions(side);
    const origin = mounts[cannonIndex] ?? mounts[0];
    if (!origin) return;

    // Direction perpendicular to ship heading
    const sideSign = side === 'starboard' ? 1 : -1;
    let dirX = Math.cos(ship.heading) * sideSign;
    let dirZ = Math.sin(ship.heading) * sideSign;

    // Smart subtle horizontal aim & ballistic elevation if target is roughly in broadside arc
    const toTargetX = target.x - origin.x;
    const toTargetZ = target.z - origin.z;
    const horizDist = Math.hypot(toTargetX, toTargetZ);
    const muzzleSpeed = ammo === 'round' ? 56 : 48;
    const gravity = 16.5;

    let targetDist = Math.min(CANNON_RANGE * 0.82, 74);
    const inArc = side === 'port' ? ship.portInRange : ship.starboardInRange;
    if (inArc && horizDist > 8 && horizDist < CANNON_RANGE * 1.15) {
      // Lead target slightly based on flight time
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

    // Solve elevation angle for horizontal range: R = v^2 * sin(2*theta) / g
    const sin2Theta = THREE.MathUtils.clamp((targetDist * gravity) / (muzzleSpeed * muzzleSpeed), 0.06, 0.92);
    const elevRad = 0.5 * Math.asin(sin2Theta);

    // Smoothbore spread + wave roll perturbation
    const spreadYaw = (Math.random() - 0.5) * (ship.id === 'player' ? 0.055 : 0.085);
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
      // Chain shot: twin balls linked by a glowing iron chain bar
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
      owner: ship.id,
      ammo,
      pos: origin.clone(),
      vel,
      age: 0,
    });

    if (ship.id === 'player') this.playerShotsFired++;

    // Muzzle smoke + flash
    this.spawnSmokeBurst(origin, new THREE.Vector3(aimX * 4, 1.4, aimZ * 4));
    const camDist = this.camera.position.distanceTo(origin);
    this.audio.playCannonFire(Math.max(0.15, 1 - camDist / 240));
  }

  private spawnSmokeBurst(pos: THREE.Vector3, dirVel: THREE.Vector3) {
    // Dynamic warm muzzle flash illumination
    this.flashLight.position.copy(pos);
    this.flashLight.intensity = Math.max(this.flashLight.intensity, 18);

    // Bright white-yellow inner flash core + outer orange muzzle fireball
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

    // Expanding powder smoke puff drifting with wind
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

  /**
   * Impact explosion scaling dynamically with recent hit count on the target ship:
   * 1 hit = compact sparks & small blast; 2-5+ hits = massive multi-layered fireball,
   * shockwave ring, dense sparks shower, dark smoke plume & camera shake!
   */
  private spawnImpactExplosion(
    pos: THREE.Vector3,
    impactVel: THREE.Vector3,
    targetId: 'player' | 'enemy',
    hitHull: boolean
  ) {
    // Track rolling salvo hits within 1.35s window
    const list = this.recentHits[targetId].filter((t) => this.simTime - t < 1.35);
    list.push(this.simTime);
    this.recentHits[targetId] = list;
    const hitCount = list.length;

    // Scale intensity: 1 hit => ~0.72, 2 hits => ~1.14, 3 hits => ~1.56, 5 hits => ~2.4
    const baseMult = hitHull ? 1.0 : 0.72;
    const intensity = Math.min(2.6, (0.72 + (hitCount - 1) * 0.42) * baseMult);

    // Dynamic explosion light
    this.flashLight.position.copy(pos);
    this.flashLight.intensity = Math.max(this.flashLight.intensity, 18 * intensity);

    // Subtle camera shake when heavy hits land
    if (targetId === 'player' || hitCount >= 2) {
      const shakeBoost = (targetId === 'player' ? 0.32 : 0.16) * intensity;
      this.cameraShake = Math.min(1.4, this.cameraShake + shakeBoost);
    }

    // Play deep explosion boom on hull or multi-hit impacts
    const camDist = this.camera.position.distanceTo(pos);
    if (hitHull || hitCount >= 2) {
      this.audio.playExplosion(Math.max(0.15, 1 - camDist / 260), intensity);
    }

    // 1) Multi-layered fireball core (scales with hitCount)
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

    // 2) Glowing shockwave ring on multi-hit blasts (hitCount >= 2)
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

    // 3) Fiery sparks shower (more hits => dramatically larger & wider spark shower)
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

    // 4) Dark scorch blast smoke drifting with wind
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

    // 5) Spray jagged wooden splinters bursting out from the damaged hull!
    this.spawnWoodSplinters(pos, impactVel, hitCount);
  }

  private spawnWoodSplinters(
    pos: THREE.Vector3,
    impactVel: THREE.Vector3,
    hitCount: number
  ) {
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
    this.audio.playWaterSplash(Math.max(0.1, 1 - camDist / 240));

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
    const sternX = ship.x - Math.sin(ship.heading) * 8.2;
    const sternZ = ship.z + Math.cos(ship.heading) * 8.2;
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

  private updateShipPhysics(ship: VoxelShip, other: VoxelShip, dt: number) {
    // Cooldowns
    if (ship.portReloadTimer > 0) ship.portReloadTimer = Math.max(0, ship.portReloadTimer - dt);
    if (ship.starboardReloadTimer > 0)
      ship.starboardReloadTimer = Math.max(0, ship.starboardReloadTimer - dt);

    // Flooding gradually drains hull if severe
    if (!ship.sinking && ship.flooding > 25) {
      ship.hullHp = Math.max(0, ship.hullHp - (ship.flooding - 25) * 0.022 * dt);
    }

    if (ship.hullHp <= 0 && !ship.sinking) {
      ship.sinking = true;
      ship.sailLevel = 0;
      if (ship.id === 'enemy') {
        this.phase = 'victory';
        this.pushEvent('敵艦進水傾覆！我方贏得這場帆船海戰勝利！', 'hit');
      } else {
        this.phase = 'defeat';
        this.pushEvent('無畏號船體重創沉沒！重整旗鼓再戰一場！', 'danger');
      }
      this.emitHud();
    }

    if (ship.sinking) {
      ship.sinkDepth += dt * 1.45;
      ship.waterSpeed *= Math.max(0, 1 - dt * 1.5);
    }

    // Wind evaluation (Point of Sail polar curve)
    const windRes = evaluatePointOfSail(ship.heading, this.windDirRad);
    ship.pointOfSail = windRes.pointOfSail;
    ship.windEfficiency = windRes.efficiency;

    // Effective sail thrust depends on wind speed, polar efficiency, sail trim, and sail integrity
    const sailHealthFactor = 0.28 + 0.72 * (ship.sailHp / ship.maxSailHp);
    const floodDragFactor = 1 - (ship.flooding / 100) * 0.32;
    const maxWaterSpeed = (this.windSpeedKnots * 0.56) * sailHealthFactor * floodDragFactor;
    const targetWaterSpeed = ship.sinking
      ? 0
      : maxWaterSpeed * ship.sailLevel * windRes.efficiency;

    // Inertia acceleration / water drag
    const accelRate = targetWaterSpeed > ship.waterSpeed ? 0.65 : 0.95;
    ship.waterSpeed += (targetWaterSpeed - ship.waterSpeed) * Math.min(1, dt * accelRate);

    // Rudder turning rate: depends on water flow past rudder + battle sails agility bonus
    const steerageFactor = THREE.MathUtils.clamp(Math.abs(ship.waterSpeed) / 3.8, 0.28, 1.15);
    const agilityBonus = ship.sailLevel <= 0.68 ? 1.15 : 0.92;
    const targetTurnVel = ship.sinking
      ? 0
      : ship.rudder * 0.58 * steerageFactor * agilityBonus;
    ship.turnVelocity += (targetTurnVel - ship.turnVelocity) * Math.min(1, dt * 3.2);
    ship.heading = normalizeAngle(ship.heading + ship.turnVelocity * dt);

    // Combine ship forward velocity through water + Ocean Current drift vector!
    const currentMs = this.currentSpeedKnots * 0.5144;
    const curVx = Math.sin(this.currentDirRad) * currentMs;
    const curVz = -Math.cos(this.currentDirRad) * currentMs;

    ship.vx = Math.sin(ship.heading) * ship.waterSpeed + curVx;
    ship.vz = -Math.cos(ship.heading) * ship.waterSpeed + curVz;

    ship.x += ship.vx * dt;
    ship.z += ship.vz * dt;

    // Keep within soft 360m battle arena radius so ships never drift to infinity
    const arenaLimit = 340;
    const distFromOrigin = Math.hypot(ship.x, ship.z);
    if (distFromOrigin > arenaLimit) {
      const pull = (distFromOrigin - arenaLimit) * 0.4;
      ship.x -= (ship.x / distFromOrigin) * pull * dt;
      ship.z -= (ship.z / distFromOrigin) * pull * dt;
    }

    // Simple elastic ship-to-ship collision avoidance
    const dx = ship.x - other.x;
    const dz = ship.z - other.z;
    const sep = Math.hypot(dx, dz);
    if (sep > 0.01 && sep < 15.5) {
      const push = (15.5 - sep) * 0.5;
      ship.x += (dx / sep) * push;
      ship.z += (dz / sep) * push;
    }

    // 4-point Ocean Buoyancy (from Ocean_Community_Next_Gen Buoyancy.cs)
    const beamWindStrength = Math.abs(Math.sin(windRes.relativeWindRad));
    const windHeelRad =
      windRes.heelSign * beamWindStrength * ship.sailLevel * (this.windSpeedKnots / 30) * 0.16;

    const pose = computeHullBuoyancy(
      ship.x,
      ship.z,
      ship.heading,
      this.simTime,
      this.ocean.waves,
      7.2,
      2.6,
      windHeelRad,
      ship.flooding / 100,
      ship.sinkDepth
    );

    const lerp = Math.min(1, dt * 6.5);
    ship.smoothY += (pose.y - ship.smoothY) * lerp;
    ship.smoothPitch += (pose.pitch - ship.smoothPitch) * lerp;
    ship.smoothRoll += (pose.roll - ship.smoothRoll) * lerp;

    // Check if `other` is within Port or Starboard broadside firing arcs
    const toOtherX = other.x - ship.x;
    const toOtherZ = other.z - ship.z;
    const distToOther = Math.hypot(toOtherX, toOtherZ);
    const bearingToOther = Math.atan2(toOtherX, -toOtherZ);
    const relBearingDeg = (normalizeAngle(bearingToOther - ship.heading) * 180) / Math.PI;

    ship.starboardInRange =
      !other.sinking &&
      distToOther <= CANNON_RANGE &&
      Math.abs(relBearingDeg - 90) <= BROADSIDE_ARC_HALF_DEG;
    ship.portInRange =
      !other.sinking &&
      distToOther <= CANNON_RANGE &&
      Math.abs(relBearingDeg + 90) <= BROADSIDE_ARC_HALF_DEG;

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

      // Check hit against opposing ship
      const target = p.owner === 'player' ? this.enemy : this.player;
      if (!target.sinking) {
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
          if (p.owner === 'player') this.playerHits++;

          const camDist = this.camera.position.distanceTo(p.pos);
          this.audio.playWoodHit(Math.max(0.15, 1 - camDist / 240));
          this.spawnImpactExplosion(p.pos, p.vel, target.id, hitHull);

          if (p.ammo === 'round') {
            const dmg = hitHull ? 5.8 : 2.6;
            target.hullHp = Math.max(0, target.hullHp - dmg);
            target.sailHp = Math.max(10, target.sailHp - (hitSails ? 3.5 : 0.8));
            const broken = target.applyBlockDamage(p.pos, hitHull ? 3 : 1);
            this.spawnWoodDebris(broken);
            if (p.owner === 'player' && hitHull && Math.random() < 0.35) {
              this.pushEvent(`實心彈貫穿敵艦船體！木塊碎裂進水`, 'hit');
            }
          } else {
            // Chain shot shreds sails
            target.sailHp = Math.max(10, target.sailHp - (hitSails ? 9.5 : 5.5));
            target.hullHp = Math.max(0, target.hullHp - 1.8);
            const broken = target.applyBlockDamage(p.pos, 1);
            this.spawnWoodDebris(broken);
            if (p.owner === 'player' && Math.random() < 0.4) {
              this.pushEvent(`鏈彈撕裂敵艦風帆！敵船航速下降`, 'hit');
            }
          }

          this.scene.remove(p.mesh);
          this.projectiles.splice(i, 1);
          continue;
        }
      }

      // Check ocean surface splash
      const waterY = this.ocean.getHeight(p.pos.x, p.pos.z, this.simTime);
      if (p.pos.y <= waterY || p.age > 6.5) {
        if (p.pos.y <= waterY) {
          this.spawnWaterSplash(new THREE.Vector3(p.pos.x, waterY, p.pos.z));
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

    // Decay dynamic muzzle/explosion flash light
    if (this.flashLight.intensity > 0.05) {
      this.flashLight.intensity *= Math.max(0, 1 - dt * 16);
    } else {
      this.flashLight.intensity = 0;
    }
  }

  private updateCamera(dt: number) {
    if (!this.player) return;
    const targetPos = new THREE.Vector3(this.player.x, this.player.smoothY + 3.5, this.player.z);

    if (this.cameraMode === 'tactical') {
      // Elevated overview framing both ships
      const midX = (this.player.x + this.enemy.x) * 0.5;
      const midZ = (this.player.z + this.enemy.z) * 0.5;
      const sep = Math.hypot(this.player.x - this.enemy.x, this.player.z - this.enemy.z);
      const height = THREE.MathUtils.clamp(sep * 0.72 + 48, 65, 195);
      const desired = new THREE.Vector3(midX, height, midZ + height * 0.42);
      this.camera.position.lerp(desired, Math.min(1, dt * 4));
      this.camera.lookAt(midX, 2, midZ);
    } else if (this.cameraMode === 'deck') {
      // Dramatic quarterdeck captain perspective
      const backX = this.player.x - Math.sin(this.player.heading) * 14;
      const backZ = this.player.z + Math.cos(this.player.heading) * 14;
      const desired = new THREE.Vector3(backX, this.player.smoothY + 8.5, backZ);
      this.camera.position.lerp(desired, Math.min(1, dt * 6));
      const lookX = this.player.x + Math.sin(this.player.heading) * 38;
      const lookZ = this.player.z - Math.cos(this.player.heading) * 38;
      this.camera.lookAt(lookX, this.player.smoothY + 4, lookZ);
    } else {
      // Orbiting 3rd-person follow camera
      const yaw = this.player.heading + this.orbitYaw;
      const horiz = Math.cos(this.orbitPitch) * this.orbitDist;
      const desired = new THREE.Vector3(
        this.player.x - Math.sin(yaw) * horiz,
        Math.max(4, this.player.smoothY + Math.sin(this.orbitPitch) * this.orbitDist + 4),
        this.player.z + Math.cos(yaw) * horiz
      );
      this.camera.position.lerp(desired, Math.min(1, dt * 6));
      this.camera.lookAt(targetPos);
    }

    // Subtle explosion camera shake
    if (this.cameraShake > 0.01) {
      this.camera.position.x += (Math.random() - 0.5) * this.cameraShake;
      this.camera.position.y += (Math.random() - 0.5) * this.cameraShake * 0.8;
      this.camera.position.z += (Math.random() - 0.5) * this.cameraShake;
      this.cameraShake = Math.max(0, this.cameraShake - dt * 3.8);
    }
  }

  private handleInput(dt: number) {
    if (this.phase !== 'playing' || this.player.sinking) return;

    let rudderTarget = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft') || this.touchRudder < 0) rudderTarget -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight') || this.touchRudder > 0) rudderTarget += 1;

    if (rudderTarget !== 0) {
      this.player.rudder = THREE.MathUtils.clamp(this.player.rudder + rudderTarget * dt * 2.2, -1, 1);
    } else {
      // Smooth auto-center rudder gently
      this.player.rudder *= Math.max(0, 1 - dt * 2.8);
      if (Math.abs(this.player.rudder) < 0.02) this.player.rudder = 0;
    }
  }

  private loop = (nowMs: number) => {
    this.rafId = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, (nowMs - this.lastFrameMs) / 1000);
    this.lastFrameMs = nowMs;
    this.simTime += dt;

    if (this.phase === 'playing') {
      this.elapsedSeconds += dt;
      // Gentle realistic wind shift over time (+/- 0.8 deg/sec slow oscillation)
      this.windDirRad += Math.sin(this.simTime * 0.06) * 0.004 * dt;

      this.handleInput(dt);

      // Enemy AI
      const aiCmd = this.ai.decide(
        this.enemy,
        this.player,
        this.windDirRad,
        this.difficulty,
        dt
      );
      this.enemy.rudder += (aiCmd.rudder - this.enemy.rudder) * Math.min(1, dt * 3.0);
      this.enemy.sailLevel += (aiCmd.sailLevel - this.enemy.sailLevel) * Math.min(1, dt * 2.5);
      if (aiCmd.fireSide) {
        this.queueBroadside(this.enemy, this.player, aiCmd.fireSide, aiCmd.ammo);
      }
    } else {
      // Menu showcase gentle sailing orbit
      this.orbitYaw += dt * 0.14;
      this.player.sailLevel = 0.66;
      this.enemy.sailLevel = 0.66;
    }

    // Process staggered broadside cannon queue
    for (let i = this.pendingShots.length - 1; i >= 0; i--) {
      const s = this.pendingShots[i];
      s.delay -= dt;
      if (s.delay <= 0) {
        this.fireSingleCannon(s.ship, s.target, s.side, s.ammo, s.cannonIndex);
        this.pendingShots.splice(i, 1);
      }
    }

    this.updateShipPhysics(this.player, this.enemy, dt);
    this.updateShipPhysics(this.enemy, this.player, dt);
    this.updateProjectiles(dt);
    this.updateParticles(dt);

    // Spawn foamy ship wakes
    this.wakeTimer += dt;
    if (this.wakeTimer >= 0.16) {
      this.wakeTimer = 0;
      this.spawnWake(this.player);
      this.spawnWake(this.enemy);
    }

    const midX = (this.player.x + this.enemy.x) * 0.5;
    const midZ = (this.player.z + this.enemy.z) * 0.5;
    this.ocean.update(
      this.simTime,
      dt,
      midX,
      midZ,
      this.currentDirRad,
      this.currentSpeedKnots
    );
    this.skyMesh.position.set(this.camera.position.x, 0, this.camera.position.z);

    this.updateCamera(dt);
    this.renderer.render(this.scene, this.camera);

    // Emit HUD snapshot at ~12Hz to keep React ultra-smooth
    this.hudEmitTimer += dt;
    if (this.hudEmitTimer >= 0.08) {
      this.hudEmitTimer = 0;
      this.emitHud();
    }
  };

  private emitHud() {
    const dist = Math.round(Math.hypot(this.player.x - this.enemy.x, this.player.z - this.enemy.z));
    this.onHudUpdate({
      phase: this.phase,
      player: this.player.getTelemetry(),
      enemy: this.enemy.getTelemetry(),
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
    this.orbitDist = THREE.MathUtils.clamp(this.orbitDist + e.deltaY * 0.04, 24, 120);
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
