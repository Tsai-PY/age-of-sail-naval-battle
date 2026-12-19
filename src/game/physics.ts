import { WaveComponent, sampleOceanHeight } from './ocean';

export interface WindSailResult {
  efficiency: number; // -0.15 (in irons) to 1.08 (broad reach)
  pointOfSail: string;
  heelSign: number; // -1 or +1 depending on which side wind hits
  relativeWindRad: number; // -PI to +PI, 0 = wind blowing straight from ahead (headwind)
}

/**
 * Normalize angle to [-PI, PI]
 */
export function normalizeAngle(a: number): number {
  let r = a % (Math.PI * 2);
  if (r > Math.PI) r -= Math.PI * 2;
  if (r < -Math.PI) r += Math.PI * 2;
  return r;
}

/**
 * Normalize degrees to [0, 360)
 */
export function normalizeDeg(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

/**
 * Heading convention:
 * heading = 0 => North (0, 0, -1)
 * heading = PI/2 => East (+1, 0, 0)
 * forward vector = (sin(heading), 0, -cos(heading))
 * starboard (right) vector = (cos(heading), 0, sin(heading))
 *
 * Wind convention:
 * windDirRad = direction wind is blowing TOWARD (same convention as heading).
 * So if heading == windDirRad, ship is sailing DEAD DOWNWIND (Running, 180 deg off wind eye).
 * If heading == windDirRad + PI, ship is sailing DEAD INTO THE WIND (In Irons, 0 deg off wind eye).
 */
export function evaluatePointOfSail(
  headingRad: number,
  windDirRad: number
): WindSailResult {
  // Angle from where the wind comes FROM (windEye = windDirRad + PI)
  const windFromRad = windDirRad + Math.PI;
  const rel = normalizeAngle(headingRad - windFromRad);
  const absDeg = Math.abs((rel * 180) / Math.PI); // 0 = dead into wind, 180 = dead downwind
  const heelSign = rel >= 0 ? 1 : -1;

  if (absDeg < 34) {
    // In Irons (頂風失速)
    const t = absDeg / 34;
    return {
      efficiency: -0.14 + t * 0.24,
      pointOfSail: '頂風失速',
      heelSign,
      relativeWindRad: rel,
    };
  }
  if (absDeg < 68) {
    // Close Hauled (搶風航行)
    const t = (absDeg - 34) / 34;
    return {
      efficiency: 0.45 + t * 0.35,
      pointOfSail: '搶風航行',
      heelSign,
      relativeWindRad: rel,
    };
  }
  if (absDeg < 115) {
    // Beam Reach (正橫受風)
    const t = (absDeg - 68) / 47;
    return {
      efficiency: 0.85 + Math.sin(t * Math.PI) * 0.17,
      pointOfSail: '正橫受風',
      heelSign,
      relativeWindRad: rel,
    };
  }
  if (absDeg < 155) {
    // Broad Reach (側順風 - fastest for square-rigged warships!)
    const t = (absDeg - 115) / 40;
    return {
      efficiency: 1.08 - t * 0.12,
      pointOfSail: '側順風',
      heelSign,
      relativeWindRad: rel,
    };
  }
  // Running (正順風 - fore sails partially blanket main sails)
  const t = (absDeg - 155) / 25;
  return {
    efficiency: 0.94 - t * 0.14,
    pointOfSail: '正順風',
    heelSign,
    relativeWindRad: rel,
  };
}

export interface BuoyancyPose {
  y: number;
  pitch: number; // positive = bow up
  roll: number; // positive = starboard down
}

/**
 * 4-point hull buoyancy sampler inspired by Ocean_Community_Next_Gen Buoyancy.cs
 */
export function computeHullBuoyancy(
  x: number,
  z: number,
  headingRad: number,
  time: number,
  waves: WaveComponent[],
  halfLength: number,
  halfBeam: number,
  windHeelRad: number,
  floodingRatio: number, // 0..1
  sinkDepth: number
): BuoyancyPose {
  const fwdX = Math.sin(headingRad);
  const fwdZ = -Math.cos(headingRad);
  const rightX = Math.cos(headingRad);
  const rightZ = Math.sin(headingRad);

  const hBow = sampleOceanHeight(x + fwdX * halfLength, z + fwdZ * halfLength, time, waves);
  const hStern = sampleOceanHeight(x - fwdX * halfLength, z - fwdZ * halfLength, time, waves);
  const hPort = sampleOceanHeight(x - rightX * halfBeam, z - rightZ * halfBeam, time, waves);
  const hStbd = sampleOceanHeight(x + rightX * halfBeam, z + rightZ * halfBeam, time, waves);

  const avgY = (hBow + hStern + hPort + hStbd) * 0.25;
  const pitch = Math.atan2(hBow - hStern, halfLength * 2) * 0.78;
  const waveRoll = Math.atan2(hPort - hStbd, halfBeam * 2) * 0.85;

  // Flooding pulls the ship deeper into the water and adds a heavy list
  const floodSink = floodingRatio * 1.45 + sinkDepth;
  const damageList = floodingRatio * 0.22 + Math.min(sinkDepth * 0.14, 0.72);

  return {
    y: avgY - floodSink,
    pitch: pitch - Math.min(sinkDepth * 0.08, 0.35),
    roll: waveRoll + windHeelRad + damageList,
  };
}
