import * as THREE from 'three';
import { ShipTelemetry } from './types';

export interface ShipColors {
  hullDark: number;
  hullMid: number;
  hullLight: number;
  trimStripe: number;
  sailPrimary: number;
  sailAccent: number;
  flagColor: number;
}

export interface HullBlock {
  index: number;
  localPos: THREE.Vector3;
  color: number;
  intact: boolean;
  isWaterline: boolean;
}

export interface CannonMount {
  side: 'port' | 'starboard';
  localPos: THREE.Vector3;
}

export const CANNON_RANGE = 128;
export const BROADSIDE_ARC_HALF_DEG = 26;
export const RELOAD_DURATION = 4.6;

export class VoxelShip {
  public readonly id: 'player' | 'enemy';
  public readonly name: string;
  public readonly root: THREE.Group;
  public readonly hullGroup: THREE.Group;

  // Physics state
  public x: number;
  public z: number;
  public heading: number; // radians, 0 = North (-Z), PI/2 = East (+X)
  public waterSpeed = 0; // m/s forward through water
  public vx = 0; // ground velocity X (m/s)
  public vz = 0; // ground velocity Z (m/s)
  public rudder = 0; // -1 (Port) to +1 (Starboard)
  public sailLevel = 0.66; // 0, 0.33, 0.66, 1.0
  public turnVelocity = 0;

  // Smoothed visual pose
  public smoothY = 0;
  public smoothPitch = 0;
  public smoothRoll = 0;

  // Combat & damage state
  public maxHullHp = 100;
  public hullHp = 100;
  public maxSailHp = 100;
  public sailHp = 100;
  public flooding = 0; // 0..100
  public sinkDepth = 0;
  public sinking = false;

  public portReloadTimer = 0; // 0 = ready
  public starboardReloadTimer = 0;
  public portInRange = false;
  public starboardInRange = false;
  public pointOfSail = '正橫受風';
  public windEfficiency = 0.85;

  // Voxel geometry & animations
  private hullMesh!: THREE.InstancedMesh;
  public hullBlocks: HullBlock[] = [];
  public cannons: CannonMount[] = [];
  private yardGroups: THREE.Group[] = [];
  private sailMeshes: THREE.Mesh[] = [];
  private pennantMeshes: THREE.Mesh[] = [];
  private portArcMesh?: THREE.Mesh;
  private stbdArcMesh?: THREE.Mesh;

  private readonly blockSize = 0.85;
  private readonly dummy = new THREE.Object3D();

  constructor(
    id: 'player' | 'enemy',
    name: string,
    colors: ShipColors,
    startX: number,
    startZ: number,
    startHeading: number
  ) {
    this.id = id;
    this.name = name;
    this.x = startX;
    this.z = startZ;
    this.heading = startHeading;

    this.root = new THREE.Group();
    this.hullGroup = new THREE.Group();
    this.root.add(this.hullGroup);

    this.buildVoxelHull(colors);
    this.buildCannons();
    this.buildMastsAndSails(colors);

    if (id === 'player') {
      this.buildAimingArcs();
    }

    this.root.position.set(this.x, 0, this.z);
    this.root.rotation.y = -this.heading;
  }

  private buildVoxelHull(colors: ShipColors) {
    const s = this.blockSize;
    const blocks: { x: number; y: number; z: number; color: number; waterline: boolean }[] = [];

    // Ship local coords: -Z is Bow (forward), +Z is Stern (aft), +X is Starboard, -X is Port
    // Length: z from -9 to +8 (18 blocks ~ 15.3m), Beam: x from -3 to +3 (7 blocks ~ 6m)
    for (let iz = -9; iz <= 8; iz++) {
      // Taper width at bow and stern
      let halfW = 3;
      if (iz <= -8) halfW = 0;
      else if (iz === -7) halfW = 1;
      else if (iz === -6) halfW = 2;
      else if (iz === 8) halfW = 2;

      for (let iy = -1; iy <= 3; iy++) {
        // Stern castle rises higher
        if (iy === 3 && iz < 4 && iz > -6) continue;
        // Forecastle deck at bow
        if (iy === 3 && iz <= -7) continue;

        const layerW = iy === -1 ? Math.max(0, halfW - 1) : halfW;

        for (let ix = -layerW; ix <= layerW; ix++) {
          const isEdge = Math.abs(ix) === layerW || iz === -9 || iz === 8;
          const isDeck = iy === 1 && !isEdge;
          const isKeel = iy === -1;

          // Keep interior hollow above main deck for authentic open waist & gun deck
          if (iy >= 2 && !isEdge) {
            if (!(iy === 2 && (iz >= 4 || iz <= -5))) continue;
          }
          if (iy === 0 && !isEdge) continue;

          // Gunport cutouts on iy === 2 along midship
          if (
            iy === 2 &&
            Math.abs(ix) === layerW &&
            iz >= -4 &&
            iz <= 4 &&
            iz % 2 === 0
          ) {
            continue;
          }

          let color = colors.hullMid;
          if (isKeel) color = colors.hullDark;
          else if (iy === 0) color = colors.hullDark;
          else if (iy === 1 && isEdge) color = colors.trimStripe;
          else if (isDeck) color = colors.hullLight;
          else if (iy === 2 && isEdge) color = colors.hullMid;
          else if (iy === 3) color = colors.trimStripe;

          // Stern cabin golden lantern windows
          if (iz === 8 && iy === 2 && Math.abs(ix) <= 1) {
            color = 0xffd166;
          }

          blocks.push({
            x: ix * s,
            y: iy * s,
            z: iz * s,
            color,
            waterline: iy <= 1,
          });
        }
      }
    }

    // Bowsprit blocks extending forward
    for (let i = 1; i <= 5; i++) {
      blocks.push({
        x: 0,
        y: (2.2 + i * 0.42) * s,
        z: (-8.5 - i * 0.85) * s,
        color: colors.hullDark,
        waterline: false,
      });
    }

    const geo = new THREE.BoxGeometry(s * 0.98, s * 0.98, s * 0.98);
    const mat = new THREE.MeshStandardMaterial({
      roughness: 0.78,
      metalness: 0.08,
    });

    this.hullMesh = new THREE.InstancedMesh(geo, mat, blocks.length);
    this.hullMesh.castShadow = true;
    this.hullMesh.receiveShadow = true;

    const c = new THREE.Color();
    this.hullBlocks = blocks.map((b, idx) => {
      this.dummy.position.set(b.x, b.y, b.z);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.hullMesh.setMatrixAt(idx, this.dummy.matrix);
      c.setHex(b.color);
      this.hullMesh.setColorAt(idx, c);

      return {
        index: idx,
        localPos: new THREE.Vector3(b.x, b.y, b.z),
        color: b.color,
        intact: true,
        isWaterline: b.waterline,
      };
    });

    this.hullMesh.instanceMatrix.needsUpdate = true;
    if (this.hullMesh.instanceColor) this.hullMesh.instanceColor.needsUpdate = true;
    this.hullGroup.add(this.hullMesh);
  }

  private buildCannons() {
    const s = this.blockSize;
    const barrelGeo = new THREE.CylinderGeometry(0.14, 0.19, 1.35, 8);
    barrelGeo.rotateZ(Math.PI / 2);
    const barrelMat = new THREE.MeshStandardMaterial({
      color: 0x22262b,
      roughness: 0.42,
      metalness: 0.78,
    });

    const zPositions = [-4, -2, 0, 2, 4];
    for (const iz of zPositions) {
      // Port (-X)
      const portMesh = new THREE.Mesh(barrelGeo, barrelMat);
      const px = -3.1 * s;
      const py = 2.0 * s;
      const pz = iz * s;
      portMesh.position.set(px, py, pz);
      this.hullGroup.add(portMesh);
      this.cannons.push({ side: 'port', localPos: new THREE.Vector3(px - 0.65, py, pz) });

      // Starboard (+X)
      const stbdMesh = new THREE.Mesh(barrelGeo, barrelMat);
      const sx = 3.1 * s;
      stbdMesh.position.set(sx, py, pz);
      this.hullGroup.add(stbdMesh);
      this.cannons.push({ side: 'starboard', localPos: new THREE.Vector3(sx + 0.65, py, pz) });
    }
  }

  private buildMastsAndSails(colors: ShipColors) {
    const s = this.blockSize;
    const mastMat = new THREE.MeshStandardMaterial({ color: 0x5c3a21, roughness: 0.85 });
    const sailMat = new THREE.MeshStandardMaterial({
      color: colors.sailPrimary,
      roughness: 0.9,
      side: THREE.DoubleSide,
    });
    const stripeMat = new THREE.MeshStandardMaterial({
      color: colors.sailAccent,
      roughness: 0.9,
      side: THREE.DoubleSide,
    });
    const flagMat = new THREE.MeshStandardMaterial({
      color: colors.flagColor,
      roughness: 0.7,
      side: THREE.DoubleSide,
    });

    const mastSpecs = [
      { z: -4.2 * s, height: 11.2, width: 5.4, tiers: 2 }, // Foremast
      { z: 0.3 * s, height: 14.2, width: 6.8, tiers: 2 }, // Mainmast
      { z: 4.6 * s, height: 9.6, width: 4.4, tiers: 1 }, // Mizzenmast
    ];

    for (const m of mastSpecs) {
      // Mast pole (square voxel timber)
      const pole = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, m.height, 0.42),
        mastMat
      );
      pole.position.set(0, 1.2 + m.height * 0.5, m.z);
      pole.castShadow = true;
      this.hullGroup.add(pole);

      // Crow's nest
      const nest = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.45, 1.15), mastMat);
      nest.position.set(0, 1.2 + m.height * 0.66, m.z);
      this.hullGroup.add(nest);

      // Rotating yardarm assembly
      const yardGroup = new THREE.Group();
      yardGroup.position.set(0, 1.2 + m.height * 0.46, m.z);
      this.hullGroup.add(yardGroup);
      this.yardGroups.push(yardGroup);

      // Lower & Upper square sails
      for (let t = 0; t < m.tiers; t++) {
        const yOff = t === 0 ? 0 : m.height * 0.28;
        const w = t === 0 ? m.width : m.width * 0.76;
        const h = t === 0 ? 3.9 : 2.9;

        // Horizontal yard spar
        const spar = new THREE.Mesh(new THREE.BoxGeometry(w + 0.9, 0.24, 0.24), mastMat);
        spar.position.set(0, yOff + h * 0.5, 0);
        yardGroup.add(spar);

        // Gently curved billowing sail plane
        const sailGeo = new THREE.PlaneGeometry(w, h, 6, 4);
        const posAttr = sailGeo.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < posAttr.count; i++) {
          const vx = posAttr.getX(i);
          const vy = posAttr.getY(i);
          const nx = vx / (w * 0.5);
          const ny = vy / (h * 0.5);
          const billow = (1 - ny * ny) * (1 - nx * nx * 0.35) * -0.78;
          posAttr.setZ(i, billow);
        }
        sailGeo.computeVertexNormals();

        const sail = new THREE.Mesh(sailGeo, t === 0 ? sailMat.clone() : stripeMat.clone());
        sail.position.set(0, yOff, -0.25);
        sail.castShadow = true;
        yardGroup.add(sail);
        this.sailMeshes.push(sail);
      }

      // Masthead pennant flag pointing in apparent wind
      const flagGeo = new THREE.PlaneGeometry(2.2, 0.55);
      flagGeo.translate(1.1, 0, 0);
      const pennant = new THREE.Mesh(flagGeo, flagMat);
      pennant.position.set(0, 1.2 + m.height + 0.15, m.z);
      this.hullGroup.add(pennant);
      this.pennantMeshes.push(pennant);
    }
  }

  private buildAimingArcs() {
    const arcRad = (BROADSIDE_ARC_HALF_DEG * Math.PI) / 180;

    // Port sector (-X direction = PI angle in XY plane after rotateX)
    const makeSector = (centerAngle: number) => {
      const geo = new THREE.RingGeometry(10, CANNON_RANGE, 28, 1, centerAngle - arcRad, arcRad * 2);
      geo.rotateX(-Math.PI / 2);
      const mat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.14,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.y = 0.55;
      return mesh;
    };

    // In Three.js RingGeometry rotated -PI/2 around X:
    // angle 0 => +X (Starboard), angle PI => -X (Port)
    this.stbdArcMesh = makeSector(0);
    this.portArcMesh = makeSector(Math.PI);
    this.root.add(this.stbdArcMesh);
    this.root.add(this.portArcMesh);
  }

  public updateVisuals(
    dt: number,
    windDirRad: number,
    time: number
  ) {
    this.root.position.set(this.x, this.smoothY, this.z);
    this.root.rotation.y = -this.heading;

    this.hullGroup.rotation.x = this.smoothPitch;
    this.hullGroup.rotation.z = -this.smoothRoll;

    // Rotate yardarms to catch wind optimally
    const relWind = Math.atan2(
      Math.sin(windDirRad - this.heading),
      Math.cos(windDirRad - this.heading)
    );
    const targetYardRot = THREE.MathUtils.clamp(-relWind * 0.42, -0.62, 0.62);
    for (const yg of this.yardGroups) {
      yg.rotation.y += (targetYardRot - yg.rotation.y) * Math.min(1, dt * 3.5);
    }

    // Scale sails by sailLevel & billow by windEfficiency
    const sailHealthScale = 0.35 + 0.65 * (this.sailHp / this.maxSailHp);
    const unfurl = Math.max(0.08, this.sailLevel);
    const billow = 0.35 + Math.max(0, this.windEfficiency) * 0.95;

    for (const sm of this.sailMeshes) {
      sm.scale.y += (unfurl * sailHealthScale - sm.scale.y) * Math.min(1, dt * 4.5);
      sm.scale.z += (billow - sm.scale.z) * Math.min(1, dt * 4.0);
    }

    // Pennants point in direction wind blows toward, fluttering
    const pennantAngle = -(windDirRad - this.heading) + Math.PI / 2;
    for (let i = 0; i < this.pennantMeshes.length; i++) {
      const flutter = Math.sin(time * 9 + i * 1.7) * 0.14;
      this.pennantMeshes[i].rotation.y = pennantAngle + flutter;
    }

    // Update aiming arc colors for player
    if (this.portArcMesh) {
      const mat = this.portArcMesh.material as THREE.MeshBasicMaterial;
      if (this.portReloadTimer > 0) {
        mat.color.setHex(0xf59e0b);
        mat.opacity = 0.08;
      } else if (this.portInRange) {
        mat.color.setHex(0x22c55e);
        mat.opacity = 0.24;
      } else {
        mat.color.setHex(0x38bdf8);
        mat.opacity = 0.13;
      }
    }
    if (this.stbdArcMesh) {
      const mat = this.stbdArcMesh.material as THREE.MeshBasicMaterial;
      if (this.starboardReloadTimer > 0) {
        mat.color.setHex(0xf59e0b);
        mat.opacity = 0.08;
      } else if (this.starboardInRange) {
        mat.color.setHex(0x22c55e);
        mat.opacity = 0.24;
      } else {
        mat.color.setHex(0x38bdf8);
        mat.opacity = 0.13;
      }
    }
  }

  /**
   * Destroys voxel hull blocks nearest to the world impact point (Blocksail-style!)
   * Returns world positions & colors of knocked-off blocks to spawn flying wood splinters.
   */
  public applyBlockDamage(
    worldImpact: THREE.Vector3,
    blocksToBreak: number
  ): { pos: THREE.Vector3; color: number }[] {
    const localImpact = this.hullGroup.worldToLocal(worldImpact.clone());
    const candidates = this.hullBlocks
      .filter((b) => b.intact)
      .map((b) => ({ block: b, distSq: b.localPos.distanceToSquared(localImpact) }))
      .sort((a, b) => a.distSq - b.distSq)
      .slice(0, blocksToBreak);

    const destroyed: { pos: THREE.Vector3; color: number }[] = [];
    for (const item of candidates) {
      item.block.intact = false;
      this.dummy.position.set(0, -999, 0);
      this.dummy.scale.set(0, 0, 0);
      this.dummy.updateMatrix();
      this.hullMesh.setMatrixAt(item.block.index, this.dummy.matrix);

      const worldPos = this.hullGroup.localToWorld(item.block.localPos.clone());
      destroyed.push({ pos: worldPos, color: item.block.color });

      if (item.block.isWaterline) {
        this.flooding = Math.min(100, this.flooding + 2.8);
      }
    }
    this.hullMesh.instanceMatrix.needsUpdate = true;
    return destroyed;
  }

  public getCannonWorldPositions(side: 'port' | 'starboard'): THREE.Vector3[] {
    return this.cannons
      .filter((c) => c.side === side)
      .map((c) => this.hullGroup.localToWorld(c.localPos.clone()));
  }

  public getTelemetry(): ShipTelemetry {
    const intact = this.hullBlocks.filter((b) => b.intact).length;
    const groundSpeedMs = Math.hypot(this.vx, this.vz);
    return {
      name: this.name,
      hullHp: Math.max(0, Math.round(this.hullHp)),
      maxHullHp: this.maxHullHp,
      sailHp: Math.max(0, Math.round(this.sailHp)),
      maxSailHp: this.maxSailHp,
      flooding: Math.round(this.flooding),
      speedKnots: Math.round(groundSpeedMs * 1.94384 * 10) / 10,
      waterSpeedKnots: Math.round(this.waterSpeed * 1.94384 * 10) / 10,
      headingDeg: Math.round((((this.heading * 180) / Math.PI) % 360 + 360) % 360),
      rudder: this.rudder,
      sailLevel: this.sailLevel,
      portReload: Math.max(0, Math.min(1, 1 - this.portReloadTimer / RELOAD_DURATION)),
      starboardReload: Math.max(0, Math.min(1, 1 - this.starboardReloadTimer / RELOAD_DURATION)),
      portInRange: this.portInRange,
      starboardInRange: this.starboardInRange,
      pointOfSail: this.pointOfSail,
      windEfficiency: this.windEfficiency,
      blocksIntact: intact,
      blocksTotal: this.hullBlocks.length,
      sinking: this.sinking,
    };
  }
}
