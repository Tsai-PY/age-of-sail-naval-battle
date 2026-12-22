import * as THREE from 'three';
import { SeaStateId, SeaStatePreset } from './types';

// Volumetric Cloud & Atmospheric Sky Shader
// Adapted from shader-skills (MIT): volumetric-clouds.glsl & ocean.glsl
// Features: limb-darkened sun disk, Cornette-Shanks Mie halo, 3D raymarched FBM cloud slab,
// dual-lobe Henyey-Greenstein phase, Beer-Powder self-shadowing, wind-driven drift.

const SKY_VERTEX_SHADER = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform float uTime;
  uniform vec3 uTopColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uSunColor;
  uniform vec3 uSunDir;
  uniform vec2 uWindDir;
  uniform float uWindSpeed;
  uniform float uCloudCoverage;
  uniform float uCloudDensity;
  uniform vec3 uCloudAmbient;

  varying vec3 vDir;

  const float PI = 3.14159265359;

  // Compact 3D value-gradient hash (fast on mobile & desktop WebGL)
  float hash31(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  float noise3(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    // Quintic fade from shader-skills noise library
    vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);

    float n000 = hash31(i + vec3(0.0, 0.0, 0.0));
    float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
    float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
    float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
    float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
    float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
    float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
    float n111 = hash31(i + vec3(1.0, 1.0, 1.0));

    float nx00 = mix(n000, n100, u.x);
    float nx10 = mix(n010, n110, u.x);
    float nx01 = mix(n001, n101, u.x);
    float nx11 = mix(n011, n111, u.x);
    float nxy0 = mix(nx00, nx10, u.y);
    float nxy1 = mix(nx01, nx11, u.y);
    return mix(nxy0, nxy1, u.z);
  }

  float fbmCloud(vec3 p) {
    float v = 0.0;
    float a = 0.52;
    for (int i = 0; i < 4; i++) {
      v += a * noise3(p);
      p = p * 2.07 + vec3(17.1, 9.4, 23.7);
      a *= 0.48;
    }
    return v;
  }

  float fbmCloudCoarse(vec3 p) {
    float v = 0.55 * noise3(p);
    p = p * 2.1 + vec3(11.3, 5.7, 19.2);
    v += 0.30 * noise3(p);
    return v;
  }

  // Dual-lobe Henyey-Greenstein phase function (from shader-skills volume library)
  float phaseHG(float mu, float g) {
    float g2 = g * g;
    return (1.0 - g2) / (4.0 * PI * pow(max(1.0 + g2 - 2.0 * g * mu, 1e-4), 1.5));
  }

  float phaseDualHG(float mu, float gFwd, float gBack, float blend) {
    return mix(phaseHG(mu, gBack), phaseHG(mu, gFwd), blend);
  }

  // Beer-Powder approximation for cloud silver-lining & dark inner creases
  float beerPowder(float depth) {
    return 2.0 * exp(-depth) * (1.0 - exp(-2.0 * depth));
  }

  // Limb-darkened sun disk (from shader-skills atmosphere library)
  vec3 sunDisk(vec3 rd, vec3 sunDir, float angularRadius) {
    float ang = acos(clamp(dot(rd, sunDir), -1.0, 1.0));
    float edge = 1.0 - smoothstep(angularRadius * 0.85, angularRadius * 1.15, ang);
    float r = clamp(ang / angularRadius, 0.0, 1.0);
    float muLimb = sqrt(max(1.0 - r * r, 0.0));
    vec3 limb = pow(vec3(muLimb), vec3(0.397, 0.503, 0.652));
    return edge * limb;
  }

  float cloudDensity(vec3 p, bool coarse) {
    const float CLOUD_BOTTOM = 1.15;
    const float CLOUD_TOP = 2.65;
    float h = (p.y - CLOUD_BOTTOM) / (CLOUD_TOP - CLOUD_BOTTOM);
    if (h <= 0.0 || h >= 1.0) return 0.0;
    float profile = smoothstep(0.0, 0.16, h) * (1.0 - smoothstep(0.45, 1.0, h));
    if (profile <= 1.0 - uCloudCoverage) return 0.0;

    vec2 drift = uWindDir * (uTime * uWindSpeed * 0.011);
    vec3 q = vec3(p.x * 0.58 - drift.x, p.y * 0.85, p.z * 0.58 - drift.y);
    float n = coarse ? fbmCloudCoarse(q) : fbmCloud(q);
    float d = clamp((n * profile - (1.0 - uCloudCoverage)) / max(uCloudCoverage, 0.05), 0.0, 1.0);
    return d * uCloudDensity;
  }

  void main() {
    vec3 rd = normalize(vDir);
    vec3 sunDir = normalize(uSunDir);
    float mu = dot(rd, sunDir);
    float muPos = max(mu, 0.0);

    // 1. Atmospheric sky gradient + Mie sun halo + limb-darkened sun disk
    float elev = clamp(rd.y, 0.0, 1.0);
    vec3 sky = mix(uHorizonColor, uTopColor, pow(elev, 0.56));
    // Warm horizon atmospheric glow near sun azimuth
    sky += uSunColor * (0.16 * pow(muPos, 6.0) + 0.42 * pow(muPos, 48.0) + 1.1 * pow(muPos, 320.0));
    sky += uSunColor * 2.8 * sunDisk(rd, sunDir, 0.032);

    // 2. Raymarched 3D Volumetric Cloud Slab (only above horizon)
    if (rd.y > 0.025 && uCloudCoverage > 0.02) {
      const float CLOUD_BOTTOM = 1.15;
      const float CLOUD_TOP = 2.65;
      float t0 = CLOUD_BOTTOM / rd.y;
      float t1 = min(CLOUD_TOP / rd.y, 26.0);

      if (t1 > t0 && t0 < 23.0) {
        const int STEPS = 20;
        const int LIGHT_STEPS = 3;
        float dt = (t1 - t0) / float(STEPS);
        // Subtle screen-space jitter eliminates banding
        float jitter = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
        float t = t0 + dt * (0.35 + 0.3 * jitter);

        float phase = 4.0 * PI * phaseDualHG(mu, 0.66, -0.22, 0.68);
        vec3 radiance = vec3(0.0);
        float transmittance = 1.0;
        const float lightDt = 0.45;

        for (int i = 0; i < STEPS; i++) {
          vec3 p = rd * t;
          float sigma = cloudDensity(p, false);
          if (sigma > 0.004) {
            float h = clamp((p.y - CLOUD_BOTTOM) / (CLOUD_TOP - CLOUD_BOTTOM), 0.0, 1.0);
            // Light march toward the sun for realistic self-shadowing
            float depth = 0.0;
            for (int j = 0; j < LIGHT_STEPS; j++) {
              vec3 q = p + sunDir * ((float(j) + 0.5) * lightDt);
              depth += cloudDensity(q, true) * lightDt;
            }
            float atten = mix(exp(-depth * 1.45), beerPowder(depth * 1.2), 0.48 - 0.45 * mu);
            vec3 sunLight = uSunColor * (0.95 * phase * atten);
            vec3 ambLight = uCloudAmbient * (0.48 + 0.52 * h);

            float stepTau = sigma * dt;
            float stepT = exp(-stepTau);
            vec3 inScatter = sigma * (sunLight + ambLight);
            // Energy-conserving volume integration (shader-skills volumeStep)
            float weight = stepTau > 0.01 ? (1.0 - stepT) / stepTau : 1.0 - 0.5 * stepTau;
            radiance += transmittance * inScatter * dt * weight;
            transmittance *= stepT;
            if (transmittance < 0.02) break;
          }
          t += dt;
        }

        // Smooth aerial fade toward distant horizon so clouds blend seamlessly into ocean haze
        float fade = exp(-0.045 * t0) * (1.0 - smoothstep(10.0, 23.0, t0));
        vec3 cloudComposite = sky * transmittance + radiance;
        sky = mix(sky, cloudComposite, fade);
      }
    }

    gl_FragColor = vec4(sky, 1.0);
  }
`;

export class SkySystem {
  public mesh: THREE.Mesh;
  public material: THREE.ShaderMaterial;

  constructor(
    seaState: SeaStatePreset,
    sunDir: THREE.Vector3,
    windDirRad: number,
    windSpeedKnots: number
  ) {
    const cloudParams = this.getCloudParams(seaState.id);
    const geo = new THREE.SphereGeometry(1250, 32, 20);
    this.material = new THREE.ShaderMaterial({
      vertexShader: SKY_VERTEX_SHADER,
      fragmentShader: SKY_FRAGMENT_SHADER,
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uTopColor: { value: new THREE.Color(seaState.skyTopColor) },
        uHorizonColor: { value: new THREE.Color(seaState.skyHorizonColor) },
        uSunColor: { value: new THREE.Color(seaState.sunColor) },
        uSunDir: { value: sunDir.clone().normalize() },
        uWindDir: { value: new THREE.Vector2(Math.sin(windDirRad), -Math.cos(windDirRad)) },
        uWindSpeed: { value: windSpeedKnots },
        uCloudCoverage: { value: cloudParams.coverage },
        uCloudDensity: { value: cloudParams.density },
        uCloudAmbient: { value: new THREE.Color(cloudParams.ambient) },
      },
    });
    this.mesh = new THREE.Mesh(geo, this.material);
  }

  private getCloudParams(id: SeaStateId) {
    if (id === 'stormSwell') {
      return { coverage: 0.78, density: 1.55, ambient: '#465768' };
    }
    if (id === 'caribbeanGale') {
      return { coverage: 0.62, density: 1.28, ambient: '#7a96ab' };
    }
    return { coverage: 0.48, density: 1.05, ambient: '#9ec5de' };
  }

  public applyEnvironment(
    seaState: SeaStatePreset,
    windDirRad: number,
    windSpeedKnots: number
  ) {
    const u = this.material.uniforms;
    const cp = this.getCloudParams(seaState.id);
    u.uTopColor.value.set(seaState.skyTopColor);
    u.uHorizonColor.value.set(seaState.skyHorizonColor);
    u.uSunColor.value.set(seaState.sunColor);
    u.uWindDir.value.set(Math.sin(windDirRad), -Math.cos(windDirRad));
    u.uWindSpeed.value = windSpeedKnots;
    u.uCloudCoverage.value = cp.coverage;
    u.uCloudDensity.value = cp.density;
    u.uCloudAmbient.value.set(cp.ambient);
  }

  public update(time: number, camPos: THREE.Vector3, windDirRad: number, windSpeedKnots: number) {
    this.material.uniforms.uTime.value = time;
    this.material.uniforms.uWindDir.value.set(Math.sin(windDirRad), -Math.cos(windDirRad));
    this.material.uniforms.uWindSpeed.value = windSpeedKnots;
    this.mesh.position.set(camPos.x, 0, camPos.z);
  }
}
