import * as THREE from 'three';
import { PHYSICS_HZ, type SimulatedDieTrack } from '../../physics/fairPhysicsEngine';
import { canvasTexture, seeded } from '../shared/visualKit';
import { KRAKEN_LAYOUT as L, funnelY } from './layout';

/**
 * The living water of Audros Sūkurys: the whirlpool's funnel and the sea round it are shaded on the
 * GPU so the water flows (faster towards the eye, drifting down into it, foam churning at the rim),
 * and the dice throw up splashes where they hit it. Purely visual: the dice follow the physics swirl.
 */

/** How fast the water turns round the eye at radius `r` (rad/s, the swirl's own direction). */
function omegaAt(r: number): number {
  return 4.5 / Math.pow(Math.max(r, 1.2), 1.15);
}

/** Shared GLSL: the flow (matching `omegaAt`), periodic noise round the axis and the foam it carries. */
const FLOW_GLSL = /* glsl */ `
uniform float uTime;
varying vec3 vWhirl;
#define W_EYE_R ${L.eyeR.toFixed(3)}
#define W_RIM_R ${L.rimR.toFixed(3)}
#define W_TAU 6.2831853

float wOmega(float r) { return 4.5 / pow(max(r, 1.2), 1.15); }

float wHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

// Value noise that repeats every 'period' cells along x, so it wraps seamlessly round the axis
float wNoise(vec2 p, float period) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float x0 = mod(i.x, period);
  float x1 = mod(i.x + 1.0, period);
  float a = wHash(vec2(x0, i.y));
  float b = wHash(vec2(x1, i.y));
  float c = wHash(vec2(x0, i.y + 1.0));
  float d = wHash(vec2(x1, i.y + 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

// Waves along spiral arms that wind round and in towards the eye
float wRipple(float r, float phi, float t) {
  float lr = log(max(r, 0.5));
  return 0.65 * sin(7.0 * phi - 11.0 * lr - 3.1 * t) + 0.35 * sin(12.0 * phi - 17.0 * lr - 4.3 * t + 1.7);
}

// The ripple's slope across the water (x, z): worked out exactly, so the shading stays smooth
vec2 wRippleSlope(vec2 xz, float t) {
  float r = max(length(xz), 0.5);
  float phi = atan(xz.y, xz.x);
  float lr = log(r);
  float c1 = 0.65 * cos(7.0 * phi - 11.0 * lr - 3.1 * t);
  float c2 = 0.35 * cos(12.0 * phi - 17.0 * lr - 4.3 * t + 1.7);
  float dr = (-11.0 * c1 - 17.0 * c2) / r;
  float dArc = (7.0 * c1 + 12.0 * c2) / r;
  vec2 er = xz / r;
  vec2 ephi = vec2(-er.y, er.x);
  return dr * er + dArc * ephi;
}

// Tips the (view-space) shading normal by a slope across the water given in world x, z
vec3 wTilt(vec3 n, vec2 slope) {
  vec3 g = (viewMatrix * vec4(slope.x, 0.0, slope.y, 0.0)).xyz;
  return normalize(n - (g - dot(g, n) * n));
}

// Foam streaks carried by the flow, as coverage between 'lo' and 'hi'. Two copies of the pattern are
// each advected for one cycle, half a cycle apart, and cross-faded, so the shear (the inside turns
// faster) never smears them out; each copy is thresholded before the fade, so the foam never pulses.
float wFoam(float r, float phi, float t, float pull, float lo, float hi) {
  const float CYCLE = 2.4;
  float lr = log(max(r, 0.5));
  float om = wOmega(r) * pull;
  float foam = 0.0;
  for (int k = 0; k < 2; k++) {
    float cyc = t / CYCLE + float(k) * 0.5;
    float ph = fract(cyc);
    float wgt = 1.0 - abs(2.0 * ph - 1.0);
    float age = ph * CYCLE;
    float seed = mod(floor(cyc), 61.0);
    // Turns round the axis since the parcel set out, and how far out it started (it drifts inwards)
    float turns = (phi - om * age) / W_TAU;
    // Long thin streaks: few cells round the axis, many across it, skewed into a spiral
    vec2 p = vec2(turns * 10.0 + lr * 6.0 + seed * 3.1, lr * 18.0 + age * 2.2 * pull + seed * 5.3);
    float n = wNoise(p, 10.0) * 0.6 + wNoise(p * vec2(3.0, 1.6) + vec2(0.0, 11.0), 30.0) * 0.4;
    foam += smoothstep(lo, hi, n) * wgt;
  }
  return foam;
}
`;

const FOAM_RGB = 'vec3(0.78, 0.9, 0.93)';

/** One clock for every water material, in seconds; it only runs while the stage is animated. */
export interface WaterClock {
  uniform: { value: number };
}

export function createWaterClock(): WaterClock {
  return { uniform: { value: 0 } };
}

/**
 * The whirlpool's funnel: a fine lathe from the eye to the rim whose surface rides spiral waves, with
 * the water's colour deepening towards the eye and foam streaks swept round faster near it.
 */
export function createFunnel(clock: WaterClock): { mesh: THREE.Mesh; material: THREE.MeshStandardMaterial } {
  const pts: THREE.Vector2[] = [];
  const rings = 30;
  for (let k = 0; k <= rings; k++) {
    const r = L.eyeR + ((L.rimR - L.eyeR) * k) / rings;
    pts.push(new THREE.Vector2(r, funnelY(r)));
  }
  const geom = new THREE.LatheGeometry(pts, 112);
  const material = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.22, metalness: 0, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = clock.uniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${FLOW_GLSL}`)
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        vec3 transformed = vec3(position);
        float wr = length(position.xz);
        float wEdge = smoothstep(W_EYE_R, W_EYE_R + 0.5, wr) * (1.0 - smoothstep(W_RIM_R - 0.35, W_RIM_R, wr));
        transformed += objectNormal * (0.06 * wEdge * wRipple(wr, atan(position.z, position.x), uTime));
        vWhirl = transformed;
        `
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FLOW_GLSL}`)
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
        float wR = length(vWhirl.xz);
        float wPhi = atan(vWhirl.z, vWhirl.x);
        float wDepth = clamp((wR - W_EYE_R) / (W_RIM_R - W_EYE_R), 0.0, 1.0);
        float wF = wFoam(wR, wPhi, uTime, 1.0, 0.6, 0.82);
        float wRip = wRipple(wR, wPhi, uTime);
        vec3 wWater = mix(vec3(0.002, 0.012, 0.018), vec3(0.02, 0.085, 0.115), smoothstep(0.0, 1.0, wDepth));
        // Darker troughs and lighter crests along the spiral waves
        wWater *= 0.82 + 0.22 * wRip;
        float wFoamAmt = wF * (0.2 + 0.6 * wDepth);
        // Churning white water along the rim, where the sea pours in
        wFoamAmt = max(wFoamAmt, smoothstep(W_RIM_R - 0.7, W_RIM_R, wR) * wFoam(wR, wPhi, uTime, 1.0, 0.4, 0.7));
        diffuseColor.rgb *= mix(wWater, ${FOAM_RGB}, wFoamAmt);
        float wBump = 0.05 * smoothstep(W_EYE_R, W_EYE_R + 0.6, wR) * (1.0 - smoothstep(W_RIM_R - 0.3, W_RIM_R, wR));
        `
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.65, wFoamAmt);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = wTilt(normal, wBump * wRippleSlope(vWhirl.xz, uTime));');
  };
  const mesh = new THREE.Mesh(geom, material);
  mesh.position.set(L.whirlX, 0, L.whirlZ);
  mesh.receiveShadow = true;
  return { mesh, material };
}

/**
 * Makes the sea round the whirlpool flow into it: its texture is carried round the vortex (strongly
 * at the rim, not at all by the tub's walls) and foam churns along the rim where it pours in.
 * `uvPerUnit` is how far the sea texture's coordinates move per world unit along x and z.
 */
export function makeSeaSwirl(material: THREE.MeshStandardMaterial, clock: WaterClock, uvPerUnit: THREE.Vector2): void {
  const centre = new THREE.Vector3(L.whirlX, 0, L.whirlZ);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = clock.uniform;
    shader.uniforms.uWhirlCentre = { value: centre };
    shader.uniforms.uUvPerUnit = { value: uvPerUnit };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${FLOW_GLSL}\nuniform vec3 uWhirlCentre;`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWhirl = transformed - uWhirlCentre;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FLOW_GLSL}\nuniform vec2 uUvPerUnit;`)
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
        float wR = length(vWhirl.xz);
        float wPhi = atan(vWhirl.z, vWhirl.x);
        float wPull = 1.0 - smoothstep(W_RIM_R, W_RIM_R + 5.5, wR);
        vec4 wSea = vec4(0.0);
        for (int k = 0; k < 2; k++) {
          float ph = fract(uTime / 2.4 + float(k) * 0.5);
          float wgt = 1.0 - abs(2.0 * ph - 1.0);
          float age = ph * 2.4;
          float a = -wOmega(wR) * wPull * age;
          // Where this water was 'age' seconds ago: further back round the vortex, and a little further out
          vec2 back = mat2(cos(a), sin(a), -sin(a), cos(a)) * vWhirl.xz * (1.0 + 0.04 * age * wPull);
          vec2 uv = vMapUv + (back - vWhirl.xz) * uUvPerUnit + vec2(0.31, 0.17) * float(k);
          wSea += texture2D(map, uv) * wgt;
        }
        diffuseColor *= wSea;
        float wFoamAmt = (1.0 - smoothstep(W_RIM_R, W_RIM_R + 1.1, wR)) * wFoam(wR, wPhi, uTime, wPull, 0.48, 0.78) * 0.7;
        diffuseColor.rgb = mix(diffuseColor.rgb, ${FOAM_RGB}, wFoamAmt);
        `
      );
  };
}

/** A soft foam blot with a bright ring round it: one splash, seen from above. */
function splashTexture(): THREE.CanvasTexture {
  return canvasTexture(128, 128, (ctx, rnd, w, h) => {
    const c = w / 2;
    const blot = ctx.createRadialGradient(c, c, 0, c, c, c * 0.8);
    blot.addColorStop(0, 'rgba(240,250,252,0.8)');
    blot.addColorStop(0.6, 'rgba(230,246,250,0.4)');
    blot.addColorStop(1, 'rgba(225,244,248,0)');
    ctx.fillStyle = blot;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(245,252,255,0.95)';
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.arc(c, c, c * 0.84, 0, Math.PI * 2);
    ctx.stroke();
    for (let i = 0; i < 70; i++) {
      const a = rnd() * Math.PI * 2;
      const d = c * (0.55 + rnd() * 0.42);
      ctx.fillStyle = `rgba(250,253,255,${0.4 + rnd() * 0.5})`;
      ctx.beginPath();
      ctx.arc(c + Math.cos(a) * d, c + Math.sin(a) * d, 1 + rnd() * 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

/** A round, soft-edged droplet for the spray. */
function dropTexture(): THREE.CanvasTexture {
  return canvasTexture(32, 32, (ctx, _rnd, w) => {
    const c = w / 2;
    const g = ctx.createRadialGradient(c, c, 0, c, c, c);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.5, 'rgba(235,246,250,0.85)');
    g.addColorStop(1, 'rgba(235,246,250,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, w);
  });
}

/** Height of the water's surface at (x, z): the funnel inside the rim, the sea outside it. */
function surfaceYAt(x: number, z: number, seaSurfaceY: (x: number, z: number) => number): number {
  const r = Math.hypot(x - L.whirlX, z - L.whirlZ);
  return r <= L.rimR ? funnelY(r) : seaSurfaceY(x, z);
}

export interface SplashEvent {
  time: number;
  x: number;
  z: number;
  /** 0..1, from how fast the die came down onto the water. */
  strength: number;
}

/**
 * Where and when each die drops into the water along its pre-simulated path: every time it comes
 * down onto the surface from clear above it (with some hysteresis, so a die skidding round the
 * funnel never counts), at least a third of a second after its last splash.
 */
export function findSplashes(tracks: readonly SimulatedDieTrack[], seaSurfaceY: (x: number, z: number) => number): SplashEvent[] {
  const out: SplashEvent[] = [];
  const reach = L.rimR + 2.4;
  for (const track of tracks) {
    const p = track.positions;
    let inWater = false;
    let lastSplash = -1;
    for (let f = Math.max(1, Math.round(track.entryDelaySec * PHYSICS_HZ)); f < track.frameCount; f++) {
      const x = p[f * 3]!;
      const y = p[f * 3 + 1]!;
      const z = p[f * 3 + 2]!;
      const r = Math.hypot(x - L.whirlX, z - L.whirlZ);
      const height = r < reach && y > L.eyeY - 0.2 ? y - surfaceYAt(x, z, seaSurfaceY) : Infinity;
      if (inWater) {
        if (height > 1.3) inWater = false;
        continue;
      }
      if (height > 0.8) continue;
      inWater = true;
      const t = f / PHYSICS_HZ;
      const fallSpeed = (p[(f - 1) * 3 + 1]! - y) * PHYSICS_HZ;
      if (fallSpeed < 1.5 || t - lastSplash < 0.33) continue;
      out.push({ time: t, x, z, strength: THREE.MathUtils.smoothstep(fallSpeed, 1.5, 11) });
      lastSplash = t;
    }
  }
  return out.sort((a, b) => a.time - b.time);
}

const MAX_DROPS = 320;
const MAX_RINGS = 14;
const DROP_GRAVITY = -20;
const UP = new THREE.Vector3(0, 1, 0);

interface Ring {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  age: number;
  life: number;
  size: number;
  r: number;
  phi: number;
}

/**
 * Splashes where the dice hit the water: a burst of spray and a ring of foam that spreads, fades and
 * is carried round by the swirl. They run on the wall clock, so a splash finishes even if the roll
 * it came from has already ended.
 */
export function createSplashes(seaSurfaceY: (x: number, z: number) => number): {
  group: THREE.Group;
  textures: THREE.Texture[];
  splash(x: number, z: number, strength: number): void;
} {
  const group = new THREE.Group();
  const rnd = seeded(5150);
  const splashTex = splashTexture();
  const dropTex = dropTexture();

  // The spray: one point cloud, its droplets recycled round-robin
  const pos = new Float32Array(MAX_DROPS * 3).fill(-100);
  const col = new Float32Array(MAX_DROPS * 4);
  const vel = new Float32Array(MAX_DROPS * 3);
  const age = new Float32Array(MAX_DROPS).fill(1);
  const life = new Float32Array(MAX_DROPS).fill(1);
  let nextDrop = 0;
  const dropGeom = new THREE.BufferGeometry();
  dropGeom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  dropGeom.setAttribute('color', new THREE.BufferAttribute(col, 4));
  const dropMat = new THREE.PointsMaterial({ size: 0.3, map: dropTex, vertexColors: true, transparent: true, depthWrite: false });
  const spray = new THREE.Points(dropGeom, dropMat);
  spray.frustumCulled = false;
  group.add(spray);

  // The foam rings, laid on the water's surface
  const ringGeom = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const rings: Ring[] = [];
  for (let i = 0; i < MAX_RINGS; i++) {
    const material = new THREE.MeshBasicMaterial({
      map: splashTex,
      transparent: true,
      depthWrite: false,
      opacity: 0,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const mesh = new THREE.Mesh(ringGeom, material);
    mesh.visible = false;
    mesh.renderOrder = 2;
    group.add(mesh);
    rings.push({ mesh, material, age: 1, life: 1, size: 1, r: 0, phi: 0 });
  }
  let nextRing = 0;

  const normal = new THREE.Vector3();
  const placeRing = (ring: Ring) => {
    const x = L.whirlX + Math.cos(ring.phi) * ring.r;
    const z = L.whirlZ + Math.sin(ring.phi) * ring.r;
    // The funnel's slope tips the ring in towards the eye
    const slope = ring.r < L.rimR && ring.r > L.eyeR ? (funnelY(ring.r + 0.05) - funnelY(ring.r - 0.05)) / 0.1 : 0;
    normal.set(-slope * Math.cos(ring.phi), 1, -slope * Math.sin(ring.phi)).normalize();
    ring.mesh.quaternion.setFromUnitVectors(UP, normal);
    ring.mesh.position.set(x, surfaceYAt(x, z, seaSurfaceY), z).addScaledVector(normal, 0.1);
  };

  let last = performance.now() / 1000;
  spray.onBeforeRender = () => {
    const now = performance.now() / 1000;
    const dt = Math.min(0.05, Math.max(0, now - last));
    last = now;
    if (dt === 0) return;
    let live = false;
    for (let i = 0; i < MAX_DROPS; i++) {
      if (age[i]! >= life[i]!) continue;
      live = true;
      age[i] = age[i]! + dt;
      vel[i * 3 + 1] = vel[i * 3 + 1]! + DROP_GRAVITY * dt;
      const x = (pos[i * 3] = pos[i * 3]! + vel[i * 3]! * dt);
      const y = (pos[i * 3 + 1] = pos[i * 3 + 1]! + vel[i * 3 + 1]! * dt);
      const z = (pos[i * 3 + 2] = pos[i * 3 + 2]! + vel[i * 3 + 2]! * dt);
      const u = age[i]! / life[i]!;
      if (u >= 1 || (vel[i * 3 + 1]! < 0 && y < surfaceYAt(x, z, seaSurfaceY))) {
        age[i] = life[i]!;
        pos[i * 3 + 1] = -100;
        col[i * 4 + 3] = 0;
      } else {
        col[i * 4 + 3] = 1 - u * u;
      }
    }
    if (live) {
      (dropGeom.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (dropGeom.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    }
    for (const ring of rings) {
      if (!ring.mesh.visible) continue;
      ring.age += dt;
      const u = ring.age / ring.life;
      if (u >= 1) {
        ring.mesh.visible = false;
        continue;
      }
      // Carried round by the swirl, spreading and fading as it goes
      ring.phi += omegaAt(ring.r) * dt;
      placeRing(ring);
      const s = ring.size * (0.3 + 0.7 * (1 - (1 - u) * (1 - u)));
      ring.mesh.scale.set(s, 1, s);
      ring.material.opacity = Math.pow(1 - u, 1.3);
    }
  };

  return {
    group,
    textures: [splashTex, dropTex],
    splash(x0, z0, strength) {
      const s = THREE.MathUtils.clamp(strength, 0, 1);
      // A die dropping straight into the eye splashes on its lip, not over the hole
      let dx = x0 - L.whirlX;
      let dz = z0 - L.whirlZ;
      if (Math.hypot(dx, dz) < 1e-3) dx = 1e-3;
      const lip = L.eyeR + 0.35;
      const r0 = Math.hypot(dx, dz);
      if (r0 < lip) {
        dx *= lip / r0;
        dz *= lip / r0;
      }
      const r = Math.hypot(dx, dz);
      const x = L.whirlX + dx;
      const z = L.whirlZ + dz;
      const y0 = surfaceYAt(x, z, seaSurfaceY) + 0.05;
      // The swirl's own speed here, which the spray keeps some of
      const swirl = omegaAt(Math.max(r, L.eyeR)) * Math.min(r, L.rimR + 2) * 0.6;
      const tx = -dz / r;
      const tz = dx / r;
      const count = Math.round(10 + 18 * s);
      for (let k = 0; k < count; k++) {
        const i = nextDrop;
        nextDrop = (nextDrop + 1) % MAX_DROPS;
        const a = rnd() * Math.PI * 2;
        const out = (0.6 + rnd() * 1.8) * (0.5 + 0.5 * s);
        pos[i * 3] = x + Math.cos(a) * 0.25;
        pos[i * 3 + 1] = y0;
        pos[i * 3 + 2] = z + Math.sin(a) * 0.25;
        vel[i * 3] = Math.cos(a) * out + tx * swirl;
        vel[i * 3 + 1] = (2.2 + rnd() * 2.8) * (0.5 + 0.5 * s);
        vel[i * 3 + 2] = Math.sin(a) * out + tz * swirl;
        col[i * 4] = 0.86 + rnd() * 0.14;
        col[i * 4 + 1] = 0.94 + rnd() * 0.06;
        col[i * 4 + 2] = 1;
        col[i * 4 + 3] = 0.9;
        age[i] = 0;
        life[i] = 0.55 + rnd() * 0.35;
      }
      const ring = rings[nextRing]!;
      nextRing = (nextRing + 1) % MAX_RINGS;
      ring.r = r;
      ring.phi = Math.atan2(dz, dx);
      ring.age = 0;
      ring.life = 0.75 + 0.45 * s;
      ring.size = 0.9 + 1.3 * s;
      ring.mesh.visible = true;
      ring.mesh.scale.set(ring.size * 0.3, 1, ring.size * 0.3);
      ring.material.opacity = 1;
      placeRing(ring);
    },
  };
}
