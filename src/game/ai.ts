import { AmmoType, Difficulty } from './types';
import { normalizeAngle } from './physics';
import { VoxelShip } from './voxelShip';

export interface AiDecision {
  rudder: number;
  sailLevel: number;
  fireSide: 'port' | 'starboard' | null;
  ammo: AmmoType;
}

export class EnemyCaptainAI {
  private tackSide = 1;
  private tackCooldown = 0;

  public decide(
    ai: VoxelShip,
    target: VoxelShip,
    windDirRad: number,
    difficulty: Difficulty,
    dt: number
  ): AiDecision {
    if (ai.sinking) {
      return { rudder: 0, sailLevel: 0, fireSide: null, ammo: 'round' };
    }

    this.tackCooldown = Math.max(0, this.tackCooldown - dt);

    const dx = target.x - ai.x;
    const dz = target.z - ai.z;
    const dist = Math.hypot(dx, dz);
    // Bearing from AI to target in our heading convention (0 = -Z, PI/2 = +X)
    const bearingToTarget = Math.atan2(dx, -dz);

    // Desired tactical distance: stay within effective broadside range (52m - 92m)
    let desiredHeading: number;
    if (dist > 98) {
      // Close in at a slight angle to stay off dead headwind
      desiredHeading = bearingToTarget + 0.22 * this.tackSide;
    } else if (dist < 42) {
      // Break away to avoid collision & re-establish broadside
      desiredHeading = bearingToTarget + Math.PI * 0.72 * this.tackSide;
    } else {
      // Circle at broadside angle (~90 deg from bearing to target)
      const relBearing = normalizeAngle(bearingToTarget - ai.heading);
      const circleSign = relBearing >= 0 ? -1 : 1; // keep target on starboard or port
      desiredHeading = bearingToTarget + (Math.PI / 2) * circleSign;
    }

    // Wind awareness: avoid pointing dead into the wind (windFrom = windDirRad + PI)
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

    // Sail trim management: full sails when chasing, battle sails (66%) in close combat for tighter turns
    let sailLevel = 0.66;
    if (dist > 105) sailLevel = 1.0;
    else if (Math.abs(headingErr) > 1.05 && dist < 80) sailLevel = 0.33;

    // Broadside firing decision
    let fireSide: 'port' | 'starboard' | null = null;
    const fireThresholdDist = difficulty === 'novice' ? ai.cannonRange * 0.85 : ai.cannonRange * 0.96;

    if (dist <= fireThresholdDist) {
      if (ai.starboardInRange && ai.starboardReloadTimer <= 0) {
        fireSide = 'starboard';
      } else if (ai.portInRange && ai.portReloadTimer <= 0) {
        fireSide = 'port';
      }
    }

    // Novice AI hesitates occasionally so beginners can enjoy learning
    if (fireSide && difficulty === 'novice' && Math.random() < 0.04) {
      fireSide = null;
    }

    // Ammo choice: Admiral uses chain shot when target sails are healthy & fast
    let ammo: AmmoType = 'round';
    const targetSailPct = target.sailHp / target.maxSailHp;
    if (difficulty === 'admiral' && targetSailPct > 0.55 && dist > 75) {
      ammo = 'chain';
    } else if (difficulty === 'veteran' && targetSailPct > 0.75 && dist > 85 && Math.random() < 0.4) {
      ammo = 'chain';
    }

    return { rudder, sailLevel, fireSide, ammo };
  }
}
