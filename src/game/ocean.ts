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
  uniform vec2 uCurrentDir;
  uniform float uCurrentSpeed;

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

      crestFoam += max(0.0, s) * steep * (amp / 1.4);
    }

    vWorldPos = displaced;
    vNormal = normalize(cross(binormal, tangent));
    vFoam = crestFoam;
    vWaveHeight = displaced.y;

    gl_Position = projectionMatrix * viewMatrix * vec4(displaced, 1.0);
  }
`;

// Fragment shader inspired by Ocean_Community_Next_Gen Ocean.shader:
// SurfaceColor, WaterColor, Translucency, Dual-layer micro bump, Fresnel reflection, Sun Specularity, Crest Foam
const OCEAN_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform vec3 uSurfaceColor;
  uniform vec3 uWaterColor;
  uniform vec3 uSkyHorizonColor;
  uniform vec3 uSkyTopColor;
  uniform vec3 uSunColor;
  uniform vec3 uSunDir;
  uniform float uFoamFactor;
  uniform float uTranslucency;
  uniform vec2 uCurrentDir;
  uniform float uCurrentSpeed;

  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying float vFoam;
  varying float vWaveHeight;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 3; i++) {
      v += a * noise(p);
      p = p * 2.04 + vec2(13.7, 9.2);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 viewVec = cameraPosition - vWorldPos;
    float dist = length(viewVec);
    vec3 V = viewVec / max(dist, 0.001);
    vec3 L = normalize(uSunDir);

    // Dual-layer animated surface micro-ripples (Ocean.shader buv pattern) + ocean current advection
    vec2 flowOffset = -uCurrentDir * (uCurrentSpeed * 0.18 * uTime);
    vec2 uv1 = vWorldPos.xz * 0.09 + flowOffset + vec2(uTime * 0.07, uTime * 0.05);
    vec2 uv2 = vWorldPos.xz * 0.17 + flowOffset * 1.25 + vec2(-uTime * 0.06, uTime * 0.09);

    float n1 = fbm(uv1);
    float n2 = fbm(uv2);
    float eps = 0.18;
    float nx = (fbm(uv1 + vec2(eps, 0.0)) - n1) + (fbm(uv2 + vec2(eps, 0.0)) - n2) * 0.6;
    float nz = (fbm(uv1 + vec2(0.0, eps)) - n1) + (fbm(uv2 + vec2(0.0, eps)) - n2) * 0.6;

    float detailFade = clamp(1.0 - dist / 460.0, 0.12, 1.0);
    vec3 N = normalize(vNormal + vec3(nx, 0.0, nz) * 0.42 * detailFade);

    // Fresnel term
    float ndotv = clamp(dot(N, V), 0.0, 1.0);
    float fresnel = 0.04 + 0.96 * pow(1.0 - ndotv, 4.2);

    // Subsurface translucency through wave crests (from Ocean_Community_Next_Gen _Translucency)
    float backScatter = pow(max(0.0, dot(V, -L)), 3.0) * 0.5 + 0.25;
    float crestMask = smoothstep(-0.3, 1.4, vWaveHeight);
    vec3 sssColor = vec3(0.06, 0.68, 0.62) * crestMask * backScatter * uTranslucency * 0.28;

    // Diffuse & refracted water color
    float ndotl = max(0.0, dot(N, L));
    vec3 baseWater = mix(uWaterColor, uSurfaceColor, clamp(ndotl * 0.65 + crestMask * 0.35, 0.0, 1.0));
    baseWater += sssColor;

    // Sky reflection
    vec3 R = reflect(-V, N);
    float skyGrad = clamp(R.y * 0.75 + 0.25, 0.0, 1.0);
    vec3 skyRefl = mix(uSkyHorizonColor, uSkyTopColor, pow(skyGrad, 0.7));

    vec3 color = mix(baseWater, skyRefl, clamp(fresnel * 0.85, 0.0, 0.88));

    // Specular sun glint
    vec3 H = normalize(L + V);
    float specBroad = pow(max(0.0, dot(N, H)), 64.0) * 0.45;
    float specSharp = pow(max(0.0, dot(N, H)), 380.0) * 1.9;
    color += uSunColor * (specBroad + specSharp);

    // Whitecap foam on steep crests (from Ocean.shader _FoamFactor)
    float foamNoise = fbm(vWorldPos.xz * 0.28 + flowOffset * 1.5);
    float foamMask = smoothstep(0.42, 0.82, vFoam * uFoamFactor * 0.65 + foamNoise * 0.45 - 0.15);
    foamMask *= smoothstep(0.05, 0.85, vWaveHeight + 0.2);
    vec3 foamColor = mix(vec3(0.86, 0.93, 0.96), vec3(1.0), ndotl);
    color = mix(color, foamColor, clamp(foamMask * 0.75 * detailFade, 0.0, 0.85));

    // Distance atmospheric horizon fog
    float fogFactor = smoothstep(220.0, 920.0, dist);
    color = mix(color, uSkyHorizonColor, fogFactor);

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

  constructor(seaState: SeaStatePreset, windDirRad: number, currentDirRad: number) {
    this.waves = buildWaveComponents(seaState, windDirRad);

    const geo = new THREE.PlaneGeometry(1400, 1400, 160, 160);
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
        uSunDir: { value: new THREE.Vector3(0.48, 0.42, -0.77).normalize() },
        uFoamFactor: { value: seaState.foamFactor },
        uTranslucency: { value: seaState.translucency },
        uCurrentDir: {
          value: new THREE.Vector2(Math.sin(currentDirRad), -Math.cos(currentDirRad)),
        },
        uCurrentSpeed: { value: seaState.currentSpeedKnots },
      },
    });

    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;

    // Floating foam flecks drifting with ocean current so the player sees the current visually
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
      size: 1.25,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });
    this.currentStreaks = new THREE.Points(streakGeo, streakMat);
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
    u.uCurrentDir.value.set(Math.sin(currentDirRad), -Math.cos(currentDirRad));
    u.uCurrentSpeed.value = currentSpeedKnots;
  }

  public update(
    time: number,
    dt: number,
    centerX: number,
    centerZ: number,
    currentDirRad: number,
    currentSpeedKnots: number
  ) {
    this.material.uniforms.uTime.value = time;
    // Keep ocean mesh centered smoothly under play area (snapped to grid step to prevent vertex swimming)
    const snap = 1400 / 160;
    this.mesh.position.x = Math.round(centerX / snap) * snap;
    this.mesh.position.z = Math.round(centerZ / snap) * snap;

    // Move floating current particles along the ocean current vector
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
