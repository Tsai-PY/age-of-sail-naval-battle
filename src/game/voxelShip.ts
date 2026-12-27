import * as THREE from 'three';
import { SHIP_CLASS_SPECS, ShipClassId, ShipClassSpec, ShipTelemetry } from './types';

export interface ShipColors {
  hullDark: number;
  hullMid: number;
  hullLight: number;
  trimStripe: number;
  bowAccent: number;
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
export const RELOAD_DURATION = 9.2;

/**
 * Creates a smooth curved billowing triangular sail mesh between 3 points (A, B, C)
 */
function createBillowingTriangleSail(
  a: THREE.Vector3,
  b: THREE.Vector3,
  c: THREE.Vector3,
  billowDir: THREE.Vector3,
  billowAmount: number,
  mat: THREE.Material
): THREE.Mesh {
  const segs = 6;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // Build barycentric grid on triangle (u >= 0, v >= 0, u + v <= 1)
  const gridIdx: number[][] = [];
  let vertCount = 0;
  for (let i = 0; i <= segs; i++) {
    gridIdx[i] = [];
    for (let j = 0; j <= segs - i; j++) {
      const u = i / segs;
      const v = j / segs;
      const w = 1 - u - v;
      const p = new THREE.Vector3()
        .addScaledVector(a, w)
        .addScaledVector(b, u)
        .addScaledVector(c, v);

      // Smooth belly bulge peaking in the interior of the triangle
      const bulge = Math.sin(u * Math.PI) * Math.sin(v * Math.PI) * 1.35 + u * v * w * 14;
      p.addScaledVector(billowDir, bulge * billowAmount);

      positions.push(p.x, p.y, p.z);
      uvs.push(u, v);
      gridIdx[i][j] = vertCount++;
    }
  }

  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < segs - i; j++) {
      const v0 = gridIdx[i][j];
      const v1 = gridIdx[i + 1][j];
      const v2 = gridIdx[i][j + 1];
      indices.push(v0, v1, v2);
      if (j < segs - i - 1) {
        const v3 = gridIdx[i + 1][j + 1];
        indices.push(v1, v3, v2);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  return mesh;
}

/**
 * Creates a smooth curved billowing quad/trapezoid sail (e.g., Gaff Spanker)
 * Corners: bl (bottom-luff), br (bottom-leech), tl (top-luff), tr (top-leech)
 */
function createBillowingQuadSail(
  bl: THREE.Vector3,
  br: THREE.Vector3,
  tl: THREE.Vector3,
  tr: THREE.Vector3,
  billowDir: THREE.Vector3,
  billowAmount: number,
  mat: THREE.Material
): THREE.Mesh {
  const segU = 8;
  const segV = 6;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV;
    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const bot = new THREE.Vector3().lerpVectors(bl, br, u);
      const top = new THREE.Vector3().lerpVectors(tl, tr, u);
      const p = new THREE.Vector3().lerpVectors(bot, top, v);
      const bulge = Math.sin(u * Math.PI) * Math.sin(v * Math.PI);
      p.addScaledVector(billowDir, bulge * billowAmount);
      positions.push(p.x, p.y, p.z);
      uvs.push(u, v);
    }
  }

  const stride = segU + 1;
  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * stride + iu;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  return mesh;
}

export class VoxelShip {
  public readonly uid: string;
  public team: 'player' | 'enemy';
  public name: string;
  public readonly shipClass: ShipClassId;
  public readonly spec: ShipClassSpec;
  public readonly root: THREE.Group;
  public readonly hullGroup: THREE.Group;
  public captured = false;
  public isFlagship = false;
  public readonly originalTeam: 'player' | 'enemy';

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
  public maxHullHp: number;
  public hullHp: number;
  public maxSailHp: number;
  public sailHp: number;
  public maxCrew: number;
  public crew: number;
  public reloadDuration: number;
  public cannonRange: number;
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
  private squareSailMeshes: THREE.Mesh[] = [];
  private foreAftSailMeshes: THREE.Mesh[] = [];
  private spankerPivot?: THREE.Group;
  private mastFlagMesh?: THREE.Mesh;
  private portArcMesh?: THREE.Mesh;
  private stbdArcMesh?: THREE.Mesh;
  private showAimingArcs = false;

  // Fine voxel scale matching the graceful reference Brigantine hull
  private readonly blockSize = 0.36;
  private readonly dummy = new THREE.Object3D();

  constructor(
    uid: string,
    team: 'player' | 'enemy',
    name: string,
    shipClass: ShipClassId,
    colors: ShipColors,
    startX: number,
    startZ: number,
    startHeading: number
  ) {
    this.uid = uid;
    this.team = team;
    this.originalTeam = team;
    this.name = name;
    this.shipClass = shipClass;
    this.spec = SHIP_CLASS_SPECS[shipClass];

    this.maxHullHp = this.spec.maxHullHp;
    this.hullHp = this.spec.maxHullHp;
    this.maxSailHp = this.spec.maxSailHp;
    this.sailHp = this.spec.maxSailHp;
    this.maxCrew = this.spec.maxCrew;
    this.crew = this.spec.maxCrew;
    this.reloadDuration = this.spec.reloadDuration;
    this.cannonRange = this.spec.cannonRange;

    this.x = startX;
    this.z = startZ;
    this.heading = startHeading;

    this.root = new THREE.Group();
    this.hullGroup = new THREE.Group();
    this.hullGroup.scale.setScalar(this.spec.scale);
    this.root.add(this.hullGroup);

    this.buildFineVoxelHull(colors);
    this.buildDeckDetailsAndCannons(colors);
    this.buildBrigantineRiggingAndSails(colors);

    if (team === 'player') {
      this.buildAimingArcs();
    }

    this.root.position.set(this.x, 0, this.z);
    this.root.rotation.y = -this.heading;
  }

  public setShowAimingArcs(show: boolean) {
    this.showAimingArcs = show;
    if (show && (!this.portArcMesh || !this.stbdArcMesh)) {
      this.buildAimingArcs();
    }
    if (this.portArcMesh) this.portArcMesh.visible = show;
    if (this.stbdArcMesh) this.stbdArcMesh.visible = show;
  }

  /**
   * Computes boarding combat strength: larger ships (more crew) & less damaged ships
   * have a significantly higher chance to win boarding actions.
   */
  public getBoardingStrength(): number {
    const hullRatio = Math.max(0.15, this.hullHp / this.maxHullHp);
    const sizeFactor = this.shipClass === 'large' ? 1.25 : this.shipClass === 'medium' ? 1.0 : 0.82;
    return Math.max(8, this.crew * (0.45 + 0.55 * hullRatio) * sizeFactor);
  }

  /**
   * Converts a defeated enemy ship into a captured Player prize ship!
   */
  public convertToCapturedPlayerShip() {
    this.team = 'player';
    this.captured = true;
    if (!this.name.startsWith('俘獲・')) {
      this.name = `俘獲・${this.name}`;
    }
    // Emergency patch & prize crew transfer
    this.hullHp = Math.min(this.maxHullHp, Math.max(this.hullHp + this.maxHullHp * 0.22, this.maxHullHp * 0.35));
    this.flooding = Math.max(0, this.flooding - 35);
    this.crew = Math.max(Math.round(this.maxCrew * 0.48), this.crew);

    // Hoist Royal Navy Sky-Blue Flag on captured ship
    if (this.mastFlagMesh) {
      const mat = this.mastFlagMesh.material as THREE.MeshStandardMaterial;
      mat.color.setHex(0x38bdf8);
    }

    // Add pink broadside aiming arcs so player can command this captured ship
    if (!this.portArcMesh || !this.stbdArcMesh) {
      this.buildAimingArcs();
    }
    this.setShowAimingArcs(false);
  }

  /**
   * Fine-grain curved naval hull inspired by the reference Brigantine:
   * - White/cream waterline hull bottom
   * - Sleek dark charcoal/ebony outer hull with gentle sheer curve
   * - Ornate bow headrails (blue/crimson + twin gold stripes) & figurehead
   * - Red inner bulwarks & warm cedar open deck waist
   * - Ornate golden-framed stern quarter-gallery windows
   */
  private buildFineVoxelHull(colors: ShipColors) {
    const s = this.blockSize;
    const blocks: { x: number; y: number; z: number; color: number; waterline: boolean }[] = [];

    // iz: -24 (bow) to +22 (stern) => ~16.9m hull length
    const zMin = -24;
    const zMax = 22;
    const redBulwark = 0x8c2a22;
    const whiteBottom = 0xe8e5dc;
    const caprailColor = 0xa87d51;
    const windowGlass = 0x2a456b;

    // Helper: hull half-beam at longitudinal coordinate iz and vertical layer iy
    const getHalfBeam = (iz: number, iy: number): number => {
      // Normalized t: 0 at bow (-24), 1 at stern (+22)
      const t = (iz - zMin) / (zMax - zMin);
      let baseW: number;
      if (t < 0.32) {
        // Sharp graceful clipper bow curve
        const u = t / 0.32;
        baseW = 7.2 * Math.pow(Math.sin(u * Math.PI * 0.5), 0.78);
      } else if (t < 0.74) {
        // Full midship hull
        baseW = 7.2;
      } else {
        // Gentle stern taper to transom
        const u = (t - 0.74) / 0.26;
        baseW = 7.2 - u * u * 2.1;
      }

      // Vertical cross-section: narrower at keel, widest at waterline/mid, slight tumblehome at top
      let vertScale = 1.0;
      if (iy <= -2) vertScale = 0.45;
      else if (iy === -1) vertScale = 0.74;
      else if (iy === 0) vertScale = 0.92;
      else if (iy >= 4) vertScale = 0.96 - (iy - 4) * 0.03;

      // Slight bow flare at upper levels
      if (t < 0.2 && iy >= 3) vertScale += 0.14;

      return Math.max(0, Math.round(baseW * vertScale));
    };

    // Helper: graceful sheer line (top bulwark height) — dips at waist, rises at bow & stern
    const getTopLayer = (iz: number): number => {
      const t = (iz - zMin) / (zMax - zMin);
      if (t < 0.22) {
        // Rising forecastle / beakhead
        const u = 1 - t / 0.22;
        return Math.round(5.2 + u * 1.6);
      }
      if (t > 0.7) {
        // Rising quarterdeck / stern
        const u = (t - 0.7) / 0.3;
        return Math.round(5.0 + u * 1.9);
      }
      return 5; // Open waist
    };

    const gunportZ = [-10, -5, 0, 5, 10];

    for (let iz = zMin; iz <= zMax; iz++) {
      const topY = getTopLayer(iz);
      const deckY = iz > 12 ? 4 : 3;

      for (let iy = -2; iy <= topY; iy++) {
        const halfW = getHalfBeam(iz, iy);
        if (halfW === 0 && iz > zMin + 1) continue;

        for (let ix = -halfW; ix <= halfW; ix++) {
          const isOuterSide = Math.abs(ix) === halfW;
          const isBowTip = iz <= zMin + 1;
          const isSternFace = iz === zMax;
          const isOuterShell = isOuterSide || isBowTip || isSternFace;
          const isKeelBottom = iy === -2;
          const isDeck = iy === deckY && !isOuterShell;

          // Keep interior hollow except keel bottom & deck
          if (!isOuterShell && !isKeelBottom && !isDeck) continue;

          // Gunport openings on iy === 4 along midship
          if (
            iy === 4 &&
            isOuterSide &&
            gunportZ.some((gz) => Math.abs(iz - gz) <= 0.6)
          ) {
            continue;
          }

          let color = colors.hullDark;

          if (iy === -2) {
            color = whiteBottom;
          } else if (iy === -1 && isOuterShell) {
            // Crisp white anti-fouling waterline stripe
            color = whiteBottom;
          } else if (isDeck) {
            // Subtle cedar plank striping on deck
            color = (ix + iz) % 2 === 0 ? colors.hullLight : 0x9e7144;
          } else if (iy === topY && isOuterShell) {
            // Wooden caprail / gunwale trim
            color = caprailColor;
          } else if (iy >= deckY && !isOuterShell) {
            color = redBulwark;
          } else if (isOuterShell) {
            // Subtle dark hull timber shading
            color = (iz + iy) % 4 === 0 ? colors.hullMid : colors.hullDark;
          }

          // Bow beakhead cheeks: blue/crimson panel + twin golden headrail stripes (matching image!)
          if (iz <= -16 && isOuterSide && iy >= 2) {
            if (iy === 3 || iy === 5) {
              color = colors.trimStripe;
            } else if (iy >= 4) {
              color = colors.bowAccent;
            }
          }

          // Ornate Golden Stern Quarter Gallery Windows (sides & rear transom!)
          if (iz >= 16 && iz <= 20 && isOuterSide && iy >= 2 && iy <= 4) {
            const isFrame = iy === 2 || iy === 4 || iz === 16 || iz === 20 || iz === 18;
            color = isFrame ? colors.trimStripe : windowGlass;
          }
          if (isSternFace && iy >= 3 && iy <= 5 && Math.abs(ix) <= 3) {
            const isFrame = iy === 3 || iy === 5 || Math.abs(ix) === 3 || Math.abs(ix) === 1;
            color = isFrame ? colors.trimStripe : windowGlass;
          }

          blocks.push({
            x: ix * s,
            y: iy * s,
            z: iz * s,
            color,
            waterline: iy <= 1,
          });

          // Add red-painted inner bulwark lining just inside the upper hull wall
          if (isOuterSide && iy >= deckY + 1 && iy < topY && Math.abs(ix) >= 2 && iz > -17 && iz < 21) {
            const innerX = ix > 0 ? ix - 1 : ix + 1;
            blocks.push({
              x: innerX * s,
              y: iy * s,
              z: iz * s,
              color: redBulwark,
              waterline: false,
            });
          }
        }
      }
    }

    const geo = new THREE.BoxGeometry(s * 0.99, s * 0.99, s * 0.99);
    const mat = new THREE.MeshStandardMaterial({
      roughness: 0.76,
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

  private buildDeckDetailsAndCannons(colors: ShipColors) {
    const s = this.blockSize;
    const barrelGeo = new THREE.CylinderGeometry(0.11, 0.16, 1.25, 8);
    barrelGeo.rotateZ(Math.PI / 2);
    const barrelMat = new THREE.MeshStandardMaterial({
      color: 0x1e2228,
      roughness: 0.38,
      metalness: 0.82,
    });
    const carriageMat = new THREE.MeshStandardMaterial({ color: 0x8c2a22, roughness: 0.8 });
    const lidMat = new THREE.MeshStandardMaterial({ color: 0x8c2a22, roughness: 0.78 });
    const woodDarkMat = new THREE.MeshStandardMaterial({ color: 0x4a311d, roughness: 0.85 });
    const goldMat = new THREE.MeshStandardMaterial({
      color: colors.trimStripe,
      roughness: 0.4,
      metalness: 0.55,
    });

    const gunportZ =
      this.shipClass === 'small'
        ? [-7, 0, 7]
        : this.shipClass === 'large'
          ? [-12, -8, -4, 0, 4, 8, 12, 15]
          : [-10, -5, 0, 5, 10];
    for (const iz of gunportZ) {
      const zWorld = iz * s;
      const yCannon = 4.0 * s;

      for (const side of ['port', 'starboard'] as const) {
        const sign = side === 'starboard' ? 1 : -1;
        const xHull = sign * 7.0 * s;

        const barrel = new THREE.Mesh(barrelGeo, barrelMat);
        barrel.position.set(xHull + sign * 0.28, yCannon, zWorld);
        this.hullGroup.add(barrel);

        const carriage = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.32, 0.46), carriageMat);
        carriage.position.set(xHull - sign * 0.35, yCannon - 0.14, zWorld);
        this.hullGroup.add(carriage);

        // Open red-lined gunport lid tilted upward
        const lid = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.44, 0.48), lidMat);
        lid.position.set(xHull + sign * 0.22, yCannon + 0.36, zWorld);
        lid.rotation.z = sign * 1.15;
        this.hullGroup.add(lid);

        this.cannons.push({
          side,
          localPos: new THREE.Vector3(xHull + sign * 0.95, yCannon, zWorld),
        });
      }
    }

    // Wooden hull channels & deadeyes under Foremast (z = -2.2) and Mainmast (z = +3.3)
    const channelGeo = new THREE.BoxGeometry(0.45, 0.14, 2.35);
    const deadeyeGeo = new THREE.BoxGeometry(0.1, 0.95, 0.08);
    const ironMat = new THREE.MeshStandardMaterial({ color: 0x20242a, metalness: 0.7, roughness: 0.5 });

    for (const cz of [-2.0, 3.6]) {
      for (const sign of [-1, 1]) {
        const ch = new THREE.Mesh(channelGeo, woodDarkMat);
        ch.position.set(sign * (7.2 * s + 0.18), 3.6 * s, cz);
        this.hullGroup.add(ch);

        // 5 vertical chainplates descending along the hull side (visible in reference image!)
        for (let k = -2; k <= 2; k++) {
          const plate = new THREE.Mesh(deadeyeGeo, ironMat);
          plate.position.set(sign * (7.2 * s + 0.12), 2.3 * s, cz + k * 0.46);
          this.hullGroup.add(plate);
        }
      }
    }

    // Golden bow anchors hung at port & starboard bow cheeks
    for (const sign of [-1, 1]) {
      const anchorGrp = new THREE.Group();
      const shank = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.9, 0.1), goldMat);
      const stock = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.55), woodDarkMat);
      stock.position.y = 0.34;
      const fluke = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, 0.62), goldMat);
      fluke.position.y = -0.36;
      anchorGrp.add(shank, stock, fluke);
      anchorGrp.position.set(sign * 4.4 * s, 3.2 * s, -18.2 * s);
      anchorGrp.rotation.y = sign * 0.45;
      this.hullGroup.add(anchorGrp);
    }

    // Stern golden lantern on taffrail
    const lanternPost = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.65, 0.12), goldMat);
    lanternPost.position.set(0, 7.2 * s, 21.6 * s);
    const lanternGlow = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.42, 0.32),
      new THREE.MeshBasicMaterial({ color: 0xffe082 })
    );
    lanternGlow.position.set(0, 7.65 * s, 21.6 * s);
    this.hullGroup.add(lanternPost, lanternGlow);

    // Center deck hatches & helm wheel
    const hatch1 = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.25, 1.8), woodDarkMat);
    hatch1.position.set(0, 3.6 * s, 0.4);
    const hatch2 = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.22, 1.3), woodDarkMat);
    hatch2.position.set(0, 3.6 * s, -4.4);
    this.hullGroup.add(hatch1, hatch2);
  }

  /**
   * Authentic Two-Masted Brigantine Sail Plan & Standing Rigging (matching the reference image):
   * - Angled Bowsprit + Jibboom + 3 Triangular Jibs (Flying Jib, Outer Jib, Fore Staysail)
   * - Foremast with 3 stacked curved white square sails (Course, Topsail, Topgallant)
   * - Main Staysail between Foremast and Mainmast
   * - Mainmast with upper Square Topsail + large Trapezoidal Gaff Spanker (Boom + Gaff) + Top Flag
   * - Full dark standing rigging, stays, shroud ratline ladders & tan running rigging
   */
  private buildBrigantineRiggingAndSails(colors: ShipColors) {
    const sparMat = new THREE.MeshStandardMaterial({ color: 0xc29b67, roughness: 0.78 });
    const darkBandMat = new THREE.MeshStandardMaterial({ color: 0x262930, roughness: 0.6 });
    const sailPrimaryMat = new THREE.MeshStandardMaterial({
      color: colors.sailPrimary,
      roughness: 0.88,
      side: THREE.DoubleSide,
    });
    const sailAccentMat = new THREE.MeshStandardMaterial({
      color: colors.sailAccent,
      roughness: 0.88,
      side: THREE.DoubleSide,
    });
    const flagMat = new THREE.MeshStandardMaterial({
      color: colors.flagColor,
      roughness: 0.65,
      side: THREE.DoubleSide,
    });

    const foreZ = -2.2;
    const mainZ = 3.5;
    const deckBaseY = 1.2;
    const foreTopY = 17.6;
    const mainTopY = 20.4;

    // --- 1. Angled Bowsprit & Jibboom ---
    const bowspritStart = new THREE.Vector3(0, 2.0, -7.2);
    const bowspritEnd = new THREE.Vector3(0, 6.2, -16.2);
    const bowspritVec = new THREE.Vector3().subVectors(bowspritEnd, bowspritStart);
    const bowspritLen = bowspritVec.length();
    const bowspritGeo = new THREE.CylinderGeometry(0.11, 0.24, bowspritLen, 8);
    const bowspritMesh = new THREE.Mesh(bowspritGeo, sparMat);
    bowspritMesh.position.copy(bowspritStart).addScaledVector(bowspritVec, 0.5);
    bowspritMesh.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      bowspritVec.clone().normalize()
    );
    this.hullGroup.add(bowspritMesh);

    // --- 2. Foremast & Mainmast (tapered cylinders with fighting tops) ---
    const buildMast = (zPos: number, height: number, topPlatformY: number) => {
      const mast = new THREE.Mesh(
        new THREE.CylinderGeometry(0.1, 0.28, height, 10),
        sparMat
      );
      mast.position.set(0, deckBaseY + height * 0.5, zPos);
      mast.castShadow = true;
      this.hullGroup.add(mast);

      // Fighting top platform (crow's nest)
      const platform = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.18, 1.25), darkBandMat);
      platform.position.set(0, topPlatformY, zPos);
      this.hullGroup.add(platform);

      // Upper crosstrees
      const crosstree = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.12, 0.22), darkBandMat);
      crosstree.position.set(0, topPlatformY + 4.0, zPos);
      this.hullGroup.add(crosstree);
    };

    buildMast(foreZ, foreTopY - deckBaseY, 10.6);
    buildMast(mainZ, mainTopY - deckBaseY, 11.6);

    // --- 3. Foremast 3-Tier Square Sails (Course, Topsail, Topgallant) ---
    const foreYardGroup = new THREE.Group();
    foreYardGroup.position.set(0, 0, foreZ);
    this.hullGroup.add(foreYardGroup);
    this.yardGroups.push(foreYardGroup);

    const addSquareSail = (
      parent: THREE.Group,
      yCenter: number,
      widthTop: number,
      widthBot: number,
      height: number,
      mat: THREE.Material
    ) => {
      // Yard spar at top
      const spar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.08, 0.11, widthTop + 1.0, 8),
        sparMat
      );
      spar.rotation.z = Math.PI / 2;
      spar.position.set(0, yCenter + height * 0.5, -0.18);
      parent.add(spar);

      // Tapered curved square sail
      const geo = new THREE.PlaneGeometry(1, height, 8, 6);
      const pos = geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const ux = pos.getX(i); // -0.5 to 0.5
        const vy = pos.getY(i); // -h/2 to +h/2
        const vNorm = (vy + height * 0.5) / height; // 0 at bottom, 1 at top
        const wAtY = THREE.MathUtils.lerp(widthBot, widthTop, vNorm);
        const nx = ux * 2;
        const ny = vNorm * 2 - 1;
        const billow = (1 - ny * ny) * (1 - nx * nx * 0.28) * -0.92;
        pos.setXYZ(i, ux * wAtY, vy, billow);
      }
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(0, yCenter, -0.22);
      mesh.castShadow = true;
      parent.add(mesh);
      this.squareSailMeshes.push(mesh);
    };

    // Fore Course (bottom), Fore Topsail (mid), Fore Topgallant (top)
    addSquareSail(foreYardGroup, 5.4, 6.2, 6.8, 4.6, sailPrimaryMat);
    addSquareSail(foreYardGroup, 10.6, 4.8, 6.0, 4.4, sailPrimaryMat);
    addSquareSail(foreYardGroup, 14.9, 3.2, 4.4, 3.1, sailAccentMat);

    // --- 4. Mainmast Upper Square Topsail ---
    const mainYardGroup = new THREE.Group();
    mainYardGroup.position.set(0, 0, mainZ);
    this.hullGroup.add(mainYardGroup);
    this.yardGroups.push(mainYardGroup);
    addSquareSail(mainYardGroup, 11.4, 4.9, 6.1, 4.8, sailPrimaryMat);

    // --- 5. Three Triangular Headsails (Jibs) from Bowsprit to Foremast ---
    const sideBillow = new THREE.Vector3(1, 0, 0);
    const jib1 = createBillowingTriangleSail(
      new THREE.Vector3(0, 6.0, -15.8),
      new THREE.Vector3(0, 6.4, -10.5),
      new THREE.Vector3(0, 16.5, foreZ - 0.2),
      sideBillow,
      0.52,
      sailPrimaryMat
    );
    const jib2 = createBillowingTriangleSail(
      new THREE.Vector3(0, 4.6, -13.0),
      new THREE.Vector3(0, 4.6, -7.8),
      new THREE.Vector3(0, 12.6, foreZ - 0.2),
      sideBillow,
      0.48,
      sailPrimaryMat
    );
    const jib3 = createBillowingTriangleSail(
      new THREE.Vector3(0, 2.7, -9.2),
      new THREE.Vector3(0, 2.7, -5.2),
      new THREE.Vector3(0, 8.2, foreZ - 0.2),
      sideBillow,
      0.36,
      sailAccentMat
    );
    this.hullGroup.add(jib1, jib2, jib3);
    this.foreAftSailMeshes.push(jib1, jib2, jib3);

    // --- 6. Main Staysail between Foremast and Mainmast ---
    const staysail = createBillowingTriangleSail(
      new THREE.Vector3(0, 2.4, foreZ + 0.6),
      new THREE.Vector3(0, 2.4, mainZ - 0.6),
      new THREE.Vector3(0, 8.4, mainZ - 0.3),
      sideBillow,
      0.34,
      sailPrimaryMat
    );
    this.hullGroup.add(staysail);
    this.foreAftSailMeshes.push(staysail);

    // --- 7. Large Trapezoidal Gaff Spanker Sail + Boom & Gaff Spars on Mainmast ---
    this.spankerPivot = new THREE.Group();
    this.spankerPivot.position.set(0, 0, mainZ);
    this.hullGroup.add(this.spankerPivot);

    const boomLen = 7.4;
    const boom = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.11, boomLen, 8),
      sparMat
    );
    boom.rotation.x = Math.PI / 2;
    boom.position.set(0, 3.0, boomLen * 0.5 + 0.2);
    this.spankerPivot.add(boom);

    const gaffStart = new THREE.Vector3(0, 9.6, 0.2);
    const gaffEnd = new THREE.Vector3(0, 13.0, 6.2);
    const gaffVec = new THREE.Vector3().subVectors(gaffEnd, gaffStart);
    const gaff = new THREE.Mesh(
      new THREE.CylinderGeometry(0.07, 0.1, gaffVec.length(), 8),
      sparMat
    );
    gaff.position.copy(gaffStart).addScaledVector(gaffVec, 0.5);
    gaff.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), gaffVec.clone().normalize());
    this.spankerPivot.add(gaff);

    const spanker = createBillowingQuadSail(
      new THREE.Vector3(0, 3.1, 0.35),
      new THREE.Vector3(0, 3.1, boomLen),
      new THREE.Vector3(0, 9.5, 0.35),
      new THREE.Vector3(0, 12.85, 6.1),
      sideBillow,
      0.65,
      sailPrimaryMat
    );
    this.spankerPivot.add(spanker);
    this.foreAftSailMeshes.push(spanker);

    // --- 8. Large Rectangular Naval Flag at Top of Mainmast (matching reference image!) ---
    const flagGeo = new THREE.PlaneGeometry(2.7, 1.45, 5, 2);
    flagGeo.translate(1.35, 0, 0);
    this.mastFlagMesh = new THREE.Mesh(flagGeo, flagMat);
    this.mastFlagMesh.position.set(0, mainTopY - 0.55, mainZ);
    this.hullGroup.add(this.mastFlagMesh);

    // --- 9. Dark Standing Rigging + Shroud Ratline Ladders ---
    const darkLines: number[] = [];
    const tanLines: number[] = [];
    const pushLine = (arr: number[], a: THREE.Vector3, b: THREE.Vector3) => {
      arr.push(a.x, a.y, a.z, b.x, b.y, b.z);
    };

    // Stays (headstays, bobstay, triatic stays, backstays)
    pushLine(darkLines, new THREE.Vector3(0, 1.3, -8.3), new THREE.Vector3(0, 5.2, -14.0)); // bobstay
    pushLine(darkLines, bowspritEnd, new THREE.Vector3(0, foreTopY - 0.6, foreZ)); // flying jib stay
    pushLine(darkLines, new THREE.Vector3(0, 4.6, -13.0), new THREE.Vector3(0, 13.0, foreZ)); // outer jib stay
    pushLine(darkLines, new THREE.Vector3(0, 2.7, -9.2), new THREE.Vector3(0, 8.8, foreZ)); // fore staysail stay
    pushLine(darkLines, new THREE.Vector3(0, foreTopY - 0.5, foreZ), new THREE.Vector3(0, mainTopY - 1.6, mainZ)); // triatic stay
    pushLine(darkLines, new THREE.Vector3(0, 10.6, foreZ), new THREE.Vector3(0, 14.8, mainZ));
    pushLine(darkLines, new THREE.Vector3(0, 2.5, foreZ + 0.5), new THREE.Vector3(0, 10.0, mainZ)); // main staysail stay

    // Backstays to stern quarters
    for (const sign of [-1, 1]) {
      pushLine(darkLines, new THREE.Vector3(0, foreTopY - 0.6, foreZ), new THREE.Vector3(sign * 2.55, 1.6, foreZ + 2.8));
      pushLine(darkLines, new THREE.Vector3(0, mainTopY - 1.2, mainZ), new THREE.Vector3(sign * 2.35, 1.9, 7.6));
      pushLine(darkLines, new THREE.Vector3(0, 15.0, mainZ), new THREE.Vector3(sign * 2.45, 1.8, 6.2));
    }

    // Shroud Ratline Ladders on both Port & Starboard for Foremast and Mainmast!
    const buildShrouds = (mastZ: number, topY: number, channelZ: number) => {
      const topHalfX = 0.72;
      const botHalfX = 2.68;
      const botY = 1.4;
      const shroudCount = 5;
      const rungs = 13;

      for (const sign of [-1, 1]) {
        const botPts: THREE.Vector3[] = [];
        const topPts: THREE.Vector3[] = [];
        for (let i = 0; i < shroudCount; i++) {
          const t = i / (shroudCount - 1) - 0.5;
          const b = new THREE.Vector3(sign * botHalfX, botY, channelZ + t * 2.1);
          const tp = new THREE.Vector3(sign * topHalfX, topY, mastZ + t * 0.55);
          botPts.push(b);
          topPts.push(tp);
          pushLine(darkLines, b, tp);
        }
        // Horizontal ratline rungs across shrouds
        for (let r = 1; r <= rungs; r++) {
          const f = r / (rungs + 1);
          const pLeft = new THREE.Vector3().lerpVectors(botPts[0], topPts[0], f);
          const pRight = new THREE.Vector3().lerpVectors(
            botPts[shroudCount - 1],
            topPts[shroudCount - 1],
            f
          );
          pushLine(darkLines, pLeft, pRight);
        }
      }
    };

    buildShrouds(foreZ, 10.6, -2.0);
    buildShrouds(mainZ, 11.6, 3.6);

    // Tan running rigging (braces, peak halyards, vangs)
    pushLine(tanLines, new THREE.Vector3(0, foreTopY - 0.8, foreZ), new THREE.Vector3(0, 14.0, mainZ));
    pushLine(tanLines, new THREE.Vector3(0, 13.5, foreZ), new THREE.Vector3(0, 14.6, mainZ));
    pushLine(tanLines, new THREE.Vector3(0, 15.8, mainZ), new THREE.Vector3(0, 13.0, mainZ + 6.2)); // gaff peak halyard
    pushLine(tanLines, new THREE.Vector3(0, 13.0, mainZ + 6.2), new THREE.Vector3(0, 3.0, mainZ + 7.4)); // leech line
    pushLine(tanLines, new THREE.Vector3(0, 13.0, mainZ + 6.2), new THREE.Vector3(1.8, 2.1, 7.6)); // vang starboard
    pushLine(tanLines, new THREE.Vector3(0, 13.0, mainZ + 6.2), new THREE.Vector3(-1.8, 2.1, 7.6)); // vang port

    const darkGeo = new THREE.BufferGeometry();
    darkGeo.setAttribute('position', new THREE.Float32BufferAttribute(darkLines, 3));
    const darkRig = new THREE.LineSegments(
      darkGeo,
      new THREE.LineBasicMaterial({ color: 0x1b1f26, transparent: true, opacity: 0.88 })
    );
    this.hullGroup.add(darkRig);

    const tanGeo = new THREE.BufferGeometry();
    tanGeo.setAttribute('position', new THREE.Float32BufferAttribute(tanLines, 3));
    const tanRig = new THREE.LineSegments(
      tanGeo,
      new THREE.LineBasicMaterial({ color: 0xc9ab7e, transparent: true, opacity: 0.78 })
    );
    this.hullGroup.add(tanRig);
  }

  private buildAimingArcs() {
    const arcRad = (BROADSIDE_ARC_HALF_DEG * Math.PI) / 180;

    const makeSector = (centerAngle: number) => {
      const geo = new THREE.RingGeometry(
        10,
        this.cannonRange,
        28,
        1,
        centerAngle - arcRad,
        arcRad * 2
      );
      geo.rotateX(-Math.PI / 2);
      const mat = new THREE.MeshBasicMaterial({
        color: 0xf472b6,
        transparent: true,
        opacity: 0.2,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.y = 0.55;
      mesh.visible = this.showAimingArcs;
      return mesh;
    };

    this.stbdArcMesh = makeSector(0);
    this.portArcMesh = makeSector(Math.PI);
    this.root.add(this.stbdArcMesh);
    this.root.add(this.portArcMesh);
  }

  public updateVisuals(dt: number, windDirRad: number, time: number) {
    this.root.position.set(this.x, this.smoothY, this.z);
    this.root.rotation.y = -this.heading;

    this.hullGroup.rotation.x = this.smoothPitch;
    this.hullGroup.rotation.z = -this.smoothRoll;

    // Rotate square-sail yardarms to catch the wind
    const relWind = Math.atan2(
      Math.sin(windDirRad - this.heading),
      Math.cos(windDirRad - this.heading)
    );
    const targetYardRot = THREE.MathUtils.clamp(-relWind * 0.42, -0.58, 0.58);
    for (const yg of this.yardGroups) {
      yg.rotation.y += (targetYardRot - yg.rotation.y) * Math.min(1, dt * 3.5);
    }

    // Swing gaff spanker boom gently leeward of the wind
    if (this.spankerPivot) {
      const targetSpankerRot = THREE.MathUtils.clamp(Math.sin(relWind) * 0.42, -0.45, 0.45);
      this.spankerPivot.rotation.y +=
        (targetSpankerRot - this.spankerPivot.rotation.y) * Math.min(1, dt * 3.0);
    }

    // Unfurl / reef sails dynamically with sailLevel & sailHp
    const sailHealthScale = 0.38 + 0.62 * (this.sailHp / this.maxSailHp);
    const unfurl = Math.max(0.08, this.sailLevel);
    const billow = 0.4 + Math.max(0, this.windEfficiency) * 0.9;

    for (const sm of this.squareSailMeshes) {
      sm.scale.y += (unfurl * sailHealthScale - sm.scale.y) * Math.min(1, dt * 4.5);
      sm.scale.z += (billow - sm.scale.z) * Math.min(1, dt * 4.0);
    }

    // Headsails & spanker scale smoothly (furled down when sailLevel == 0)
    const foreAftVisible = this.sailLevel > 0.05;
    for (const fm of this.foreAftSailMeshes) {
      fm.visible = foreAftVisible;
      if (foreAftVisible) {
        const targetX = (0.45 + Math.max(0, this.windEfficiency) * 0.85) * (relWind >= 0 ? 1 : -1);
        fm.scale.x += (targetX - fm.scale.x) * Math.min(1, dt * 3.5);
      }
    }

    // Mainmast rectangular flag points with apparent wind and flutters
    if (this.mastFlagMesh) {
      const flagAngle = -(windDirRad - this.heading) + Math.PI / 2;
      const flutter = Math.sin(time * 8.5) * 0.14;
      this.mastFlagMesh.rotation.y = flagAngle + flutter;
    }

    // Update aiming arc colors for player (Pink broadside sector)
    if (this.portArcMesh) {
      const mat = this.portArcMesh.material as THREE.MeshBasicMaterial;
      if (this.portReloadTimer > 0) {
        mat.color.setHex(0xf9a8d4);
        mat.opacity = 0.1;
      } else if (this.portInRange) {
        mat.color.setHex(0xff3b9a);
        mat.opacity = 0.36;
      } else {
        mat.color.setHex(0xf472b6);
        mat.opacity = 0.2;
      }
    }
    if (this.stbdArcMesh) {
      const mat = this.stbdArcMesh.material as THREE.MeshBasicMaterial;
      if (this.starboardReloadTimer > 0) {
        mat.color.setHex(0xf9a8d4);
        mat.opacity = 0.1;
      } else if (this.starboardInRange) {
        mat.color.setHex(0xff3b9a);
        mat.opacity = 0.36;
      } else {
        mat.color.setHex(0xf472b6);
        mat.opacity = 0.2;
      }
    }
  }

  /**
   * Destroys fine voxel hull blocks nearest to the world impact point (Blocksail-style!)
   */
  public applyBlockDamage(
    worldImpact: THREE.Vector3,
    blocksToBreak: number
  ): { pos: THREE.Vector3; color: number }[] {
    // Scale up fine blocks knocked off per hit for dramatic visible holes!
    const count = blocksToBreak * 3;
    const localImpact = this.hullGroup.worldToLocal(worldImpact.clone());
    const candidates = this.hullBlocks
      .filter((b) => b.intact)
      .map((b) => ({ block: b, distSq: b.localPos.distanceToSquared(localImpact) }))
      .sort((a, b) => a.distSq - b.distSq)
      .slice(0, count);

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
        this.flooding = Math.min(100, this.flooding + 1.2);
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
      uid: this.uid,
      team: this.team,
      name: this.name,
      shipClass: this.shipClass,
      classLabel: this.spec.shortLabel,
      hullHp: Math.max(0, Math.round(this.hullHp)),
      maxHullHp: this.maxHullHp,
      sailHp: Math.max(0, Math.round(this.sailHp)),
      maxSailHp: this.maxSailHp,
      crew: Math.max(0, Math.round(this.crew)),
      maxCrew: this.maxCrew,
      flooding: Math.round(this.flooding),
      speedKnots: Math.round(groundSpeedMs * 1.94384 * 10) / 10,
      waterSpeedKnots: Math.round(this.waterSpeed * 1.94384 * 10) / 10,
      headingDeg: Math.round((((this.heading * 180) / Math.PI) % 360 + 360) % 360),
      rudder: this.rudder,
      sailLevel: this.sailLevel,
      portReload: Math.max(0, Math.min(1, 1 - this.portReloadTimer / this.reloadDuration)),
      starboardReload: Math.max(0, Math.min(1, 1 - this.starboardReloadTimer / this.reloadDuration)),
      portInRange: this.portInRange,
      starboardInRange: this.starboardInRange,
      pointOfSail: this.pointOfSail,
      windEfficiency: this.windEfficiency,
      blocksIntact: intact,
      blocksTotal: this.hullBlocks.length,
      sinking: this.sinking,
      captured: this.captured,
      isFlagship: this.isFlagship,
    };
  }
}
