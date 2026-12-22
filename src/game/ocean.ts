import * as THREE from 'three';
import { SeaStatePreset } from './types';

export interface WaveComponent {
  dirX: number;
  dirZ: number;
  amplitude: number;
  wavelength: number;
  speed: number;
  steepness: number;
}

// 6 superimposed Gerstner waves aligned around wind direction + cross swell
// Shared identically between GPU Vertex Shader and CPU Buoyancy sampler
export function buildWaveComponents(
  seaState: SeaStatePreset,
  windDirRad: number
): WaveComponent[] {
  const h = seaState.waveHeight;
  const c = seaState.choppiness;
  const dirs = [
    windDirRad,
    windDirRad + 0.32,
    windDirRad - 0.28,
    windDirRad + 0.85,
    windDirRad - 0.72,
    windDirRad + 1.45,
  ];
  const specs = [
    { amp: 0.42 * h, wl: 68, spd: 1.05, stp: 0.36 * c },
    { amp: 0.26 * h, wl: 42, spd: 1.25, stp: 0.32 * c },
    { amp: 0.18 * h, wl: 26, spd: 1.48, stp: 0.28 * c },
    { amp: 0.11 * h, wl: 17, spd: 1.72, stp: 0.24 * c },
    { amp: 0.07 * h, wl: 11.5, spd: 2.05, stp: 0.20 * c },
    { amp: 0.045 * h, wl: 7.4, spd: 2.35, stp: 0.16 * c },
  ];
  return specs.map((s, idx) => ({
    dirX: Math.sin(dirs[idx]),
    dirZ: -Math.cos(dirs[idx]),
    amplitude: s.amp,
    wavelength: s.wl,
    speed: s.spd,
    steepness: s.stp,
  }));
}

export function sampleOceanHeight(
  x: number,
  z: number,
  time: number,
  waves: WaveComponent[]
): number {
  let y = 0;
  for (let i = 0; i < waves.length; i++) {
    const w = waves[i];
    const k = (2 * Math.PI) / w.wavelength;
    const phase = k * (w.dirX * x + w.dirZ * z) - w.speed * time;
    y += Math.sin(phase) * w.amplitude;
  }
  return y;
}

const OCEAN_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform vec4 uWavesA[6]; // xy = dir, z = amplitude, w = wavelength
  uniform vec2 uWavesB[6]; // x = speed, y = steepness

  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying float vFoam;
  varying float vWaveHeight;

  void main() {
    vec4 worldBase = modelMatrix * vec4(position, 1.0);
    vec3 pos = worldBase.xyz;

    vec3 displaced = pos;
    vec3 tangent = vec3(1.0, 0.0, 0.0);
    vec3 binormal = vec3(0.0, 0.0, 1.0);
    float crestFoam = 0.0;

    for (int i = 0; i < 6; i++) {
      vec2 d = uWavesA[i].xy;
      float amp = uWavesA[i].z;
      float wl = uWavesA[i].w;
      float spd = uWavesB[i].x;
      float steep = uWavesB[i].y;

      float k = 6.2831853 / wl;
      float phase = k * dot(d, pos.xz) - spd * uTime;
      float s = sin(phase);
      float c = cos(phase);

      float qa = steep * amp;
      displaced.x += d.x * qa * c;
      displaced.z += d.y * qa * c;
      displaced.y += amp * s;

      float wa = k * amp;
      tangent += vec3(
        -d.x * d.x * steep * wa * s,
        d.x * wa * c,
        -d.x * d.y * steep * wa * s
      );
      binormal += vec3(
        -d.x * d.y * steep * wa * s,
        d.y * wa * c,
        -d.y * d.y * steep * wa * s
      );

      crestFoam += max(0.0, s) * steep * (amp / 1.3);
    }

    vWorldPos = displaced;
    vNormal = normalize(cross(binormal, tangent));
    vFoam = crestFoam;
    vWaveHeight = displaced.y;

    gl_Position = projectionMatrix * viewMatrix * vec4(displaced, 1.0);
  }
`;

// Physically-Based Ocean Fragment Shader
// Enhanced with shader-skills (MIT) ocean.glsl techniques:
// - Dispersive exp-sine wave detail with analytic slope & crest curvature
// - Distance-aware wave filtering handing vanished slope variance to GGX roughness
// - Microfacet GGX sun glitter (Trowbridge-Reitz D + Smith V + Schlick Fresnel f0=0.02)
// - Churning dual-octave capillary ripples + ocean current advection
// - Backlit emerald subsurface crest translucency + curvature-driven billow lace foam
// - Reflected sky + drifting cloud highlights + seamless aerial perspective
const OCEAN_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform float uTime;
  uniform vec3 uSurfaceColor;
  uniform vec3 uWaterColor;
  uniform vec3 uSkyHorizonColor;
  uniform vec3 uSkyTopColor;
  uniform vec3 uSunColor;
  uniform vec3 uSunDir;
  uniform float uFoamFactor;
  uniform float uTranslucency;
  uniform float uWaveHeight;
  uniform vec2 uWindDir;
  uniform float uWindSpeed;
  uniform vec2 uCurrentDir;
  uniform float uCurrentSpeed;
  uniform float uCloudCoverage;

  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying float vFoam;
  varying float vWaveHeight;

  const float PI = 3.14159265359;
  const float TAU = 6.28318530718;

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  vec3 hash32(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yxz + 33.33);
    return fract((p3.xxy + p3.yzz) * p3.zyx);
  }

  // Smooth C2 quintic value noise
  float valueNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    float a = hash12(i);
    float b = hash12(i + vec2(1.0, 0.0));
    float c = hash12(i + vec2(0.0, 1.0));
    float d = hash12(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  // Billow FBM for lacy sea foam filaments (from shader-skills ocean.glsl)
  float billowFbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 4; i++) {
      float n = valueNoise(p) * 2.0 - 1.0;
      v += a * (1.0 - abs(n));
      p = rot * p * 2.08 + vec2(13.7, 9.2);
      a *= 0.5;
    }
    return v;
  }

  // Schlick Fresnel (water f0 = 0.02)
  vec3 fresnelSchlick(float u, vec3 f0) {
    float m = clamp(1.0 - u, 0.0, 1.0);
    float m2 = m * m;
    return f0 + (1.0 - f0) * (m2 * m2 * m);
  }

  // GGX / Trowbridge-Reitz microfacet specular (from shader-skills shading library)
  float distributionGGX(float NoH, float alpha) {
    float a2 = alpha * alpha;
    float d = NoH * NoH * (a2 - 1.0) + 1.0;
    return a2 / (PI * d * d);
  }

  float visibilitySmithGGX(float NoV, float NoL, float alpha) {
    float a2 = alpha * alpha;
    float gv = NoL * sqrt(NoV * NoV * (1.0 - a2) + a2);
    float gl = NoV * sqrt(NoL * NoL * (1.0 - a2) + a2);
    return 0.5 / max(gv + gl, 1e-6);
  }

  vec3 specularGGX(vec3 n, vec3 v, vec3 l, float roughness, vec3 f0) {
    vec3 h = normalize(v + l);
    float NoL = clamp(dot(n, l), 0.0, 1.0);
    float NoV = max(dot(n, v), 1e-4);
    float NoH = clamp(dot(n, h), 0.0, 1.0);
    float VoH = clamp(dot(v, h), 0.0, 1.0);
    float alpha = max(roughness, 0.045);
    alpha *= alpha;
    return PI * distributionGGX(NoH, alpha) * visibilitySmithGGX(NoV, NoL, alpha) * fresnelSchlick(VoH, f0) * NoL;
  }

  // Dispersive exp-sine shading waves (from shader-skills ocean.glsl)
  // Computes analytic slope, crest curvature & distance-filtered lostSlope2 for GGX roughness
  void expSineDetail(
    vec2 xz,
    float footprint,
    float windAngle,
    out vec2 slope,
    out float lostSlope2,
    out float crest
  ) {
    const float CREST_SHARPNESS = 2.25;
    const float SLOPE_RMS = 0.435;
    slope = vec2(0.0);
    lostSlope2 = 0.0;
    crest = 0.0;
    float crestMax = 0.0;

    float baseAmp = 0.16 * uWaveHeight;
    float baseWl = 13.5;

    for (int i = 0; i < 10; i++) {
      float fi = float(i);
      vec3 h = hash32(vec2(fi, 17.0));
      float a = windAngle + mix(0.38, 1.35, min(fi / 9.0, 1.0)) * (2.0 * h.x - 1.0);
      vec2 dir = vec2(cos(a), sin(a));
      float wl = baseWl * pow(0.79, fi) * mix(0.86, 1.14, h.y);
      float k = TAU / wl;
      float amp = baseAmp * pow(0.74, fi);
      float phase = TAU * h.z;

      // Distance filter: smoothly fade waves approaching pixel footprint
      float keep = smoothstep(1.8, 5.5, wl / max(footprint, 0.01));

      // Deep-water dispersion: omega = sqrt(g * k)
      float theta = k * dot(dir, xz) - sqrt(9.81 * k) * uTime + phase;
      float sn = sin(theta);
      float cs = cos(theta);
      float e = exp(CREST_SHARPNESS * (sn - 1.0));
      float d1 = CREST_SHARPNESS * cs * e;
      float d2 = CREST_SHARPNESS * (CREST_SHARPNESS * cs * cs - sn) * e;

      slope += keep * amp * k * d1 * dir;
      float ak = amp * k * SLOPE_RMS;
      lostSlope2 += (1.0 - keep) * ak * ak;

      if (i < 5) {
        crest -= keep * amp * k * k * d2;
        crestMax += amp * k * k * CREST_SHARPNESS;
      }
    }
    crest = clamp(crest / max(crestMax, 1e-4), 0.0, 1.0);
  }

  // Approximate sky + cloud reflection matching SkySystem
  vec3 sampleReflectedSky(vec3 R, vec3 L) {
    float elev = clamp(R.y, 0.0, 1.0);
    vec3 sky = mix(uSkyHorizonColor, uSkyTopColor, pow(elev, 0.56));
    float muPos = max(dot(R, L), 0.0);
    sky += uSunColor * (0.14 * pow(muPos, 6.0) + 0.35 * pow(muPos, 48.0));

    // Subtle reflected drifting clouds on smooth water
    if (R.y > 0.04 && uCloudCoverage > 0.05) {
      vec2 cloudUv = (R.xz / max(R.y, 0.14)) * 0.48 - uWindDir * (uTime * uWindSpeed * 0.008);
      float cn = billowFbm(cloudUv);
      float cMask = smoothstep(1.05 - uCloudCoverage * 0.85, 1.12 - uCloudCoverage * 0.35, cn);
      cMask *= smoothstep(0.04, 0.28, R.y);
      vec3 cloudCol = mix(uSkyHorizonColor * 0.85, uSunColor * 1.1, 0.55 + 0.45 * muPos);
      sky = mix(sky, cloudCol, cMask * 0.52);
    }
    return sky;
  }

  void main() {
    vec3 viewVec = cameraPosition - vWorldPos;
    float dist = length(viewVec);
    vec3 V = viewVec / max(dist, 0.001);
    vec3 L = normalize(uSunDir);

    // Approximate pixel footprint on water surface (grows with distance and grazing angle)
    float grazing = max(V.y, 0.04);
    float footprint = (dist * 0.0022) / sqrt(grazing);

    // 1. Dispersive exp-sine micro-waves + crest curvature + roughness variance
    float windAngle = atan(uWindDir.y, uWindDir.x);
    vec2 detailSlope;
    float lostSlope2;
    float expCrest;
    expSineDetail(vWorldPos.xz, footprint, windAngle, detailSlope, lostSlope2, expCrest);

    // 2. Dual-octave churning capillary ripples advected by ocean current
    vec2 flowOffset = -uCurrentDir * (uCurrentSpeed * 0.2 * uTime);
    float keepRipple = smoothstep(1.6, 5.0, 0.75 / max(footprint, 0.01));
    if (keepRipple > 0.01) {
      vec2 p1 = vWorldPos.xz * 0.65 + flowOffset + vec2(uTime * 0.18, -uTime * 0.14);
      vec2 p2 = vWorldPos.xz * 1.55 + flowOffset * 1.3 + vec2(-uTime * 0.24, uTime * 0.21);
      float eps = 0.14;
      float r1 = valueNoise(p1);
      float r2 = valueNoise(p2);
      vec2 g1 = vec2(valueNoise(p1 + vec2(eps, 0.0)) - r1, valueNoise(p1 + vec2(0.0, eps)) - r1);
      vec2 g2 = vec2(valueNoise(p2 + vec2(eps, 0.0)) - r2, valueNoise(p2 + vec2(0.0, eps)) - r2);
      detailSlope += (g1 * 0.42 + g2 * 0.28) * keepRipple;
    }
    lostSlope2 += 0.008 * (1.0 - keepRipple);

    // Combine vertex Gerstner normal with fragment exp-sine & capillary slope
    vec3 N = normalize(vec3(vNormal.x - detailSlope.x, vNormal.y, vNormal.z - detailSlope.y));

    // 3. Schlick Fresnel & Sky + Cloud Reflection
    float NoV = max(dot(N, V), 0.001);
    vec3 F = fresnelSchlick(NoV, vec3(0.02));
    vec3 R = reflect(-V, N);
    R.y = abs(R.y); // Fold wave self-reflection back up to sky
    vec3 skyRefl = sampleReflectedSky(R, L);
    vec3 skyAmbient = mix(uSkyHorizonColor, uSkyTopColor, 0.65) * 0.45;

    // 4. Physically-based GGX Sun Glitter (roughness absorbs distance-filtered waves!)
    float ggxAlpha = sqrt(0.028 * 0.028 + 1.85 * lostSlope2);
    vec3 sunGlint = specularGGX(N, V, L, sqrt(ggxAlpha), vec3(0.02)) * uSunColor * 2.4;

    // 5. Water body scattering + emerald backlit crest translucency
    float NoL = max(dot(N, L), 0.0);
    float backlit = pow(clamp(dot(-V, L), 0.0, 1.0), 3.2) * 0.7 + 0.25;
    float thinCrest = smoothstep(-0.15, 1.15 * uWaveHeight, vWaveHeight);
    vec3 deepBody = mix(uWaterColor, uSurfaceColor, clamp(NoL * 0.58 + thinCrest * 0.38, 0.0, 1.0));
    vec3 sssGlow = vec3(0.05, 0.58, 0.54) * uSunColor * backlit * thinCrest * uTranslucency * 0.34;
    vec3 body = (1.0 - F) * (deepBody * (0.72 + skyAmbient + uSunColor * NoL * 0.38) + sssGlow);

    // 6. Curvature-driven Billow-Noise Lace Foam on wave crests
    float combinedCrest = clamp(vFoam * uFoamFactor * 0.58 + expCrest * 0.62, 0.0, 1.0);
    float foamCoverage = 0.76 * smoothstep(0.24, 0.72, combinedCrest);
    float foam = 0.0;
    if (foamCoverage > 0.005) {
      float lace = billowFbm(vWorldPos.xz * 0.42 + flowOffset * 1.4 + uWindDir * (uTime * 0.25));
      foam = foamCoverage * smoothstep(1.0 - foamCoverage, 1.18 - foamCoverage, lace);
      foam *= smoothstep(-0.1, 0.65 * uWaveHeight, vWaveHeight + 0.18);
      foam *= clamp(1.0 - dist / 480.0, 0.12, 1.0);
    }
    vec3 foamColor = vec3(0.92, 0.96, 0.98) * (0.62 + 0.48 * NoL + 0.22 * backlit);

    vec3 color = mix(F * skyRefl + sunGlint + body, foamColor, clamp(foam * 0.88, 0.0, 0.92));

    // 7. Seamless exponential aerial perspective matching sky horizon
    float fogFactor = 1.0 - exp(-pow(dist / 640.0, 1.65));
    color = mix(color, uSkyHorizonColor, clamp(fogFactor, 0.0, 1.0));

    gl_FragColor = vec4(color, 1.0);
  }
`;

export class OceanSystem {
  public mesh: THREE.Mesh;
  public material: THREE.ShaderMaterial;
  public waves: WaveComponent[] = [];
  private currentStreaks: THREE.Points;
  private streakPositions: Float32Array;
  private streakCount = 260;
  private arenaRadius = 240;

  constructor(
    seaState: SeaStatePreset,
    sunDir: THREE.Vector3,
    windDirRad: number,
    currentDirRad: number
  ) {
    this.waves = buildWaveComponents(seaState, windDirRad);

    const geo = new THREE.PlaneGeometry(1400, 1400, 168, 168);
    geo.rotateX(-Math.PI / 2);

    const wavesA = this.waves.map(
      (w) => new THREE.Vector4(w.dirX, w.dirZ, w.amplitude, w.wavelength)
    );
    const wavesB = this.waves.map((w) => new THREE.Vector2(w.speed, w.steepness));

    this.material = new THREE.ShaderMaterial({
      vertexShader: OCEAN_VERTEX_SHADER,
      fragmentShader: OCEAN_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uWavesA: { value: wavesA },
        uWavesB: { value: wavesB },
        uSurfaceColor: { value: new THREE.Vector3(...seaState.surfaceColor) },
        uWaterColor: { value: new THREE.Vector3(...seaState.waterColor) },
        uSkyHorizonColor: { value: new THREE.Color(seaState.skyHorizonColor) },
        uSkyTopColor: { value: new THREE.Color(seaState.skyTopColor) },
        uSunColor: { value: new THREE.Color(seaState.sunColor) },
        uSunDir: { value: sunDir.clone().normalize() },
        uFoamFactor: { value: seaState.foamFactor },
        uTranslucency: { value: seaState.translucency },
        uWaveHeight: { value: seaState.waveHeight },
        uWindDir: { value: new THREE.Vector2(Math.sin(windDirRad), -Math.cos(windDirRad)) },
        uWindSpeed: { value: seaState.windSpeedKnots },
        uCurrentDir: {
          value: new THREE.Vector2(Math.sin(currentDirRad), -Math.cos(currentDirRad)),
        },
        uCurrentSpeed: { value: seaState.currentSpeedKnots },
        uCloudCoverage: { value: this.getCloudCoverage(seaState.id) },
      },
    });

    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;

    // Floating foam flecks drifting with ocean current
    this.streakPositions = new Float32Array(this.streakCount * 3);
    for (let i = 0; i < this.streakCount; i++) {
      this.streakPositions[i * 3] = (Math.random() - 0.5) * this.arenaRadius * 2;
      this.streakPositions[i * 3 + 1] = 0.25;
      this.streakPositions[i * 3 + 2] = (Math.random() - 0.5) * this.arenaRadius * 2;
    }
    const streakGeo = new THREE.BufferGeometry();
    streakGeo.setAttribute('position', new THREE.BufferAttribute(this.streakPositions, 3));
    const streakMat = new THREE.PointsMaterial({
      color: 0xdff7ff,
      size: 1.15,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
    });
    this.currentStreaks = new THREE.Points(streakGeo, streakMat);
  }

  private getCloudCoverage(id: SeaStatePreset['id']): number {
    if (id === 'stormSwell') return 0.78;
    if (id === 'caribbeanGale') return 0.62;
    return 0.48;
  }

  public addToScene(scene: THREE.Scene) {
    scene.add(this.mesh);
    scene.add(this.currentStreaks);
  }

  public applyEnvironment(
    seaState: SeaStatePreset,
    windDirRad: number,
    currentDirRad: number,
    currentSpeedKnots: number
  ) {
    this.waves = buildWaveComponents(seaState, windDirRad);
    const u = this.material.uniforms;
    u.uWavesA.value = this.waves.map(
      (w) => new THREE.Vector4(w.dirX, w.dirZ, w.amplitude, w.wavelength)
    );
    u.uWavesB.value = this.waves.map((w) => new THREE.Vector2(w.speed, w.steepness));
    u.uSurfaceColor.value.set(...seaState.surfaceColor);
    u.uWaterColor.value.set(...seaState.waterColor);
    u.uSkyHorizonColor.value.set(seaState.skyHorizonColor);
    u.uSkyTopColor.value.set(seaState.skyTopColor);
    u.uSunColor.value.set(seaState.sunColor);
    u.uFoamFactor.value = seaState.foamFactor;
    u.uTranslucency.value = seaState.translucency;
    u.uWaveHeight.value = seaState.waveHeight;
    u.uWindDir.value.set(Math.sin(windDirRad), -Math.cos(windDirRad));
    u.uWindSpeed.value = seaState.windSpeedKnots;
    u.uCurrentDir.value.set(Math.sin(currentDirRad), -Math.cos(currentDirRad));
    u.uCurrentSpeed.value = currentSpeedKnots;
    u.uCloudCoverage.value = this.getCloudCoverage(seaState.id);
  }

  public update(
    time: number,
    dt: number,
    centerX: number,
    centerZ: number,
    windDirRad: number,
    windSpeedKnots: number,
    currentDirRad: number,
    currentSpeedKnots: number
  ) {
    const u = this.material.uniforms;
    u.uTime.value = time;
    u.uWindDir.value.set(Math.sin(windDirRad), -Math.cos(windDirRad));
    u.uWindSpeed.value = windSpeedKnots;

    // Keep ocean mesh centered smoothly under play area (snapped to grid step)
    const snap = 1400 / 168;
    this.mesh.position.x = Math.round(centerX / snap) * snap;
    this.mesh.position.z = Math.round(centerZ / snap) * snap;

    const driftSpeed = currentSpeedKnots * 0.72;
    const vx = Math.sin(currentDirRad) * driftSpeed;
    const vz = -Math.cos(currentDirRad) * driftSpeed;
    const r = this.arenaRadius;

    for (let i = 0; i < this.streakCount; i++) {
      let px = this.streakPositions[i * 3] + vx * dt;
      let pz = this.streakPositions[i * 3 + 2] + vz * dt;

      if (px - centerX > r) px -= r * 2;
      if (px - centerX < -r) px += r * 2;
      if (pz - centerZ > r) pz -= r * 2;
      if (pz - centerZ < -r) pz += r * 2;

      const py = sampleOceanHeight(px, pz, time, this.waves) + 0.16;
      this.streakPositions[i * 3] = px;
      this.streakPositions[i * 3 + 1] = py;
      this.streakPositions[i * 3 + 2] = pz;
    }
    (this.currentStreaks.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }

  public getHeight(x: number, z: number, time: number): number {
    return sampleOceanHeight(x, z, time, this.waves);
  }
}
