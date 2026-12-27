import { AmmoType, Difficulty, WingmanOrder } from './types';
import { AdmiralProfile } from '../campaign/admirals';
import { normalizeAngle } from './physics';
import { VoxelShip } from './voxelShip';

export interface AiDecision {
  rudder: number;
  sailLevel: number;
  fireSide: 'port' | 'starboard' | null;
  ammo: AmmoType;
}

export interface ShoalHazard {
  x: number;
  z: number;
  radius: number;
}

export class EnemyCaptainAI {
  private tackSide = 1;
  private tackCooldown = 0;

  public decide(
    ai: VoxelShip,
    target: VoxelShip,
    windDirRad: number,
    difficulty: Difficulty,
    dt: number,
    options?: {
      admiral?: AdmiralProfile;
      wingmanOrder?: WingmanOrder;
      leader?: VoxelShip;
      shoals?: ShoalHazard[];
    }
  ): AiDecision {
    if (ai.sinking) {
      return { rudder: 0, sailLevel: 0, fireSide: null, ammo: 'round' };
    }

    this.tackCooldown = Math.max(0, this.tackCooldown - dt);
    const admiral = options?.admiral;
    const order = options?.wingmanOrder;

    // P1-1: Wingman "Follow Flagship" formation order
    let desiredHeading: number;
    let dist = Math.hypot(target.x - ai.x, target.z - ai.z);

    if (order === 'follow' && options?.leader && !options.leader.sinking) {
      const ldr = options.leader;
      const rightX = Math.cos(ldr.heading);
      const rightZ = Math.sin(ldr.heading);
      const formX = ldr.x + rightX * 28 - Math.sin(ldr.heading) * 10;
      const formZ = ldr.z + rightZ * 28 + Math.cos(ldr.heading) * 10;
      const fdx = formX - ai.x;
      const fdz = formZ - ai.z;
      const fDist = Math.hypot(fdx, fdz);
      desiredHeading = fDist > 14 ? Math.atan2(fdx, -fdz) : ldr.heading;
    } else {
      const dx = target.x - ai.x;
      const dz = target.z - ai.z;
      const bearingToTarget = Math.atan2(dx, -dz);

      // P1-2: Admiral preferred range & boarding bias!
      const prefRange =
        order === 'board_target'
          ? 24
          : admiral
            ? admiral.preferredRange
            : 72;
      const closeThreshold = order === 'board_target' ? 18 : Math.max(30, prefRange - 24);
      const farThreshold = prefRange + 24;

      if (dist > farThreshold) {
        desiredHeading = bearingToTarget + 0.18 * this.tackSide;
      } else if (dist < closeThreshold) {
        desiredHeading = bearingToTarget + Math.PI * 0.72 * this.tackSide;
      } else {
        const relBearing = normalizeAngle(bearingToTarget - ai.heading);
        const circleSign = relBearing >= 0 ? -1 : 1;
        desiredHeading = bearingToTarget + (Math.PI / 2) * circleSign;
      }
    }

    // P1-3: Steer away from 3D shallow hazard zones
    if (options?.shoals && options.shoals.length > 0) {
      for (const sh of options.shoals) {
        const sx = ai.x - sh.x;
        const sz = ai.z - sh.z;
        const sDist = Math.hypot(sx, sz);
        if (sDist < sh.radius + 26) {
          desiredHeading = Math.atan2(sx, -sz);
          break;
        }
      }
    }

    // Wind awareness: avoid getting stuck in irons
    const windFrom = windDirRad + Math.PI;
    const angleToWindEye = normalizeAngle(desiredHeading - windFrom);
    const minTackAngle = (44 * Math.PI) / 180;
    if (Math.abs(angleToWindEye) < minTackAngle) {
      if (this.tackCooldown <= 0) {
        this.tackSide = angleToWindEye >= 0 ? 1 : -1;
        this.tackCooldown = 6.5;
      }
      desiredHeading = windFrom + this.tackSide * minTackAngle;
    }

    const headingErr = normalizeAngle(desiredHeading - ai.heading);
    const rudderGain = difficulty === 'admiral' ? 2.4 : difficulty === 'veteran' ? 1.85 : 1.35;
    const rudder = Math.max(-1, Math.min(1, headingErr * rudderGain));

    let sailLevel = 0.66;
    if (order === 'follow' && options?.leader) {
      sailLevel = options.leader.sailLevel;
    } else if (dist > 105 || order === 'board_target') {
      sailLevel = 1.0;
    } else if (Math.abs(headingErr) > 1.05 && dist < 80) {
      sailLevel = 0.33;
    }

    // Broadside firing decision (respects P1-1 Hold Fire order!)
    let fireSide: 'port' | 'starboard' | null = null;
    if (order !== 'hold_fire') {
      const fireThresholdDist =
        difficulty === 'novice' ? ai.cannonRange * 0.85 : ai.cannonRange * 0.96;

      if (dist <= fireThresholdDist) {
        if (ai.starboardInRange && ai.starboardReloadTimer <= 0) {
          fireSide = 'starboard';
        } else if (ai.portInRange && ai.portReloadTimer <= 0) {
          fireSide = 'port';
        }
      }

      if (fireSide && difficulty === 'novice' && Math.random() < 0.04) {
        fireSide = null;
      }
    }

    let ammo: AmmoType = 'round';
    const targetSailPct = target.sailHp / target.maxSailHp;
    if (
      (difficulty === 'admiral' || (admiral && admiral.boardingBias > 0.7)) &&
      targetSailPct > 0.55 &&
      dist > 70
    ) {
      ammo = 'chain';
    } else if (difficulty === 'veteran' && targetSailPct > 0.75 && dist > 85 && Math.random() < 0.4) {
      ammo = 'chain';
    }

    return { rudder, sailLevel, fireSide, ammo };
  }
}
