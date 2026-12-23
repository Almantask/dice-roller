import * as THREE from 'three';
import type { DiceMaterialSkin, GraphicsMode } from '../types';

/**
 * The five mythic dice skins. Each starts from the same atlas as the craft skins (numerals, rings
 * and base surface), and a shader patch adds what a flat texture cannot show: molten cracks, storm
 * lightning and an aurora with real depth under the surface, or colours that turn with the view.
 *
 * The patterns live in the die's own 3D space, so they run unbroken across faces, edges and corners.
 * Numerals stay clear of them: the red channel of the atlas' ORM map is 0 on every inlay and 255
 * elsewhere, and a blurred read of it (a low mip level) calms the pattern around the numerals.
 */
export type MythicSkin =
  | 'gabija_ember'
  | 'perkunas_storm'
  | 'northern_lights'
  | 'serpent_king'
  | 'jurate_pearl';

interface MythicLook {
  /** Shader body, run once the texture maps are read and before lighting. */
  glsl: string;
  material: THREE.MeshPhysicalMaterialParameters;
  normalScale: number;
  /** How strongly the numerals glow by themselves, so they read against a glowing die. */
  inlayGlow: number;
  /** Light the die spills on the table under it, or null. */
  spill: { color: string; strength: number } | null;
  /** Moment of the animation shown where it does not run (Performance mode, reduced motion). */
  stillTime: number;
}

const NOISE_SIZE = 32;

const VERTEX_PARS = /* glsl */ `
#include <common>
varying vec3 vSkinPos;
varying vec3 vSkinNormal;
varying vec3 vSkinView;
`;

/** The view ray in the die's own space: dice are only ever turned and moved, never skewed. */
const VERTEX_MAIN = /* glsl */ `
#include <project_vertex>
vSkinPos = position;
vSkinNormal = normal;
vSkinView = transpose( mat3( modelMatrix ) ) * ( cameraPosition - ( modelMatrix * vec4( position, 1.0 ) ).xyz );
`;

const FRAGMENT_PARS = /* glsl */ `
#include <common>
varying vec3 vSkinPos;
varying vec3 vSkinNormal;
varying vec3 vSkinView;
uniform highp sampler3D uSkinNoise;
uniform float uSkinTime;
uniform float uInlayGlow;

// Four independent smooth noises (0..1) in one fetch; lattice spacing 1, repeats every ${NOISE_SIZE}
vec4 skinNoise( vec3 p ) {
	vec3 i = floor( p );
	vec3 f = p - i;
	f = f * f * ( 3.0 - 2.0 * f );
	return textureLod( uSkinNoise, ( i + f + 0.5 ) / ${NOISE_SIZE}.0, 0.0 );
}

vec4 skinCell( ivec3 c ) {
	return texelFetch( uSkinNoise, c & ${NOISE_SIZE - 1}, 0 );
}

// Distance to the nearest border between 3D Voronoi cells
float skinCracks( vec3 p ) {
	ivec3 ip = ivec3( floor( p ) );
	vec3 fp = fract( p );
	float d1 = 9.0;
	float d2 = 9.0;
	vec3 r1 = vec3( 0.0 );
	vec3 r2 = vec3( 1.0 );
	for ( int z = -1; z <= 1; z ++ )
	for ( int y = -1; y <= 1; y ++ )
	for ( int x = -1; x <= 1; x ++ ) {
		ivec3 g = ivec3( x, y, z );
		vec3 r = vec3( g ) + skinCell( ip + g ).xyz - fp;
		float d = dot( r, r );
		if ( d < d1 ) {
			d2 = d1; r2 = r1;
			d1 = d; r1 = r;
		} else if ( d < d2 ) {
			d2 = d; r2 = r;
		}
	}
	return ( d2 - d1 ) / ( 2.0 * max( 0.001, distance( r1, r2 ) ) );
}

// Tilts the shading normal by a height that exists only in the shader
vec3 skinBump( vec3 n, float height ) {
	vec3 sx = dFdx( - vViewPosition );
	vec3 sy = dFdy( - vViewPosition );
	vec3 r1 = cross( sy, n );
	vec3 r2 = cross( n, sx );
	float det = dot( sx, r1 );
	vec3 grad = sign( det ) * ( dFdx( height ) * r1 + dFdy( height ) * r2 );
	return normalize( abs( det ) * n - grad );
}

// Smooth rainbow; each channel peaks a third of a turn apart, shifted by phase
vec3 skinSpectrum( float t, vec3 phase ) {
	return 0.5 + 0.5 * cos( 6.28318 * ( t + phase ) );
}
`;

const fragmentMain = (body: string): string => /* glsl */ `
#include <emissivemap_fragment>
{
	float field = texture2D( roughnessMap, vRoughnessMapUv ).r;
	float calm = smoothstep( 0.58, 0.97, textureLod( roughnessMap, vRoughnessMapUv, SKIN_CALM_LOD ).r );
	vec3 objN = normalize( vSkinNormal );
	vec3 objV = normalize( vSkinView );
	float ndv = clamp( dot( objN, objV ), 0.0, 1.0 );
	vec3 inlay = diffuseColor.rgb;
	${body}
	totalEmissiveRadiance += inlay * ( 1.0 - field ) * uInlayGlow;
}
`;

/** Gabija, goddess of the hearth: a crust of black basalt over molten rock that breathes. */
const EMBER_GLSL = /* glsl */ `
	vec3 warp = skinNoise( vSkinPos * 5.0 ).xyz - 0.5;
	vec3 fine = skinNoise( vSkinPos * 17.0 ).xyz - 0.5;
	float edge = skinCracks( vSkinPos * 2.9 + warp * 0.6 + fine * 0.1 + 7.0 );
	calm *= calm; // Lava is the brightest pattern of all: it keeps furthest from the numerals

	// Heat wells up and drains away in slow patches
	float heat = skinNoise( vSkinPos * 2.3 + vec3( 0.0, - uSkinTime * 0.22, uSkinTime * 0.07 ) ).w;
	heat = smoothstep( 0.12, 0.88, heat ) * 0.75 + 0.25;
	float shimmer = 0.86 + 0.14 * sin( uSkinTime * 2.1 + warp.x * 14.0 );

	float width = mix( 0.014, 0.066, heat ) * mix( 0.12, 1.0, calm );
	// On a far-off die a crack is thinner than a pixel: it widens and dims instead of sparkling
	float blur = min( fwidth( edge ), 0.3 );
	float detail = width / ( width + blur );
	float melt = 1.0 - smoothstep( width * 0.35 - blur, width + blur, edge );
	melt *= mix( 1.0, detail, smoothstep( 0.03, 0.12, blur ) );
	float halo = exp( - edge * 15.0 ) * heat;

	float temp = melt * ( 0.45 + 0.55 * heat ) * ( 1.0 - 0.45 * smoothstep( 0.0, width, edge ) );
	vec3 lava = mix( vec3( 0.75, 0.035, 0.002 ), vec3( 1.0, 0.27, 0.02 ), smoothstep( 0.15, 0.6, temp ) );
	lava = mix( lava, vec3( 1.0, 0.66, 0.16 ), smoothstep( 0.66, 1.05, temp ) );

	float crust = smoothstep( width * 0.6, width * 2.6 + 0.03, edge );
	normal = normalize( mix( normal, skinBump( normal, crust * 0.02 + fine.x * 0.006 ), field * detail ) );
	diffuseColor.rgb *= mix( 1.0, 0.72 + warp.y * 0.9, field );
	diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.16, 0.03, 0.01 ), field * halo * 0.6 );
	totalEmissiveRadiance += field * shimmer * mix( 0.05, 1.0, calm )
		* ( lava * melt * ( 0.9 + 1.5 * heat ) + vec3( 0.85, 0.09, 0.008 ) * halo * 0.55 );
`;

/** Perkunas, god of thunder: lightning crawling through layers of dark storm glass. */
const STORM_GLSL = /* glsl */ `
	vec3 ray = refract( - objV, objN, 1.0 / 1.45 );
	vec3 glow = vec3( 0.0 );
	float veil = 1.0;
	for ( int i = 0; i < SKIN_BOLT_LAYERS; i ++ ) {
		float fi = float( i );
		vec3 p = vSkinPos + ray * ( 0.02 + fi * 0.13 );
		vec3 q = p * 1.75 + vec3( fi * 9.7, uSkinTime * 0.11, fi * 4.1 );
		vec4 a = skinNoise( q );
		vec4 b = skinNoise( q * 2.9 + a.yzw * 1.1 + uSkinTime * 0.17 );
		vec4 c = skinNoise( q * 8.7 + 3.0 );
		float n = a.x * 0.6 + b.x * 0.29 + c.x * 0.11;
		float ridge = abs( n - 0.5 );

		// Each layer swells and dies slowly (well under one flash a second), never fully dark
		float surge = 0.3 + 0.7 * pow( 0.5 + 0.5 * sin( uSkinTime * ( 0.9 + fi * 0.37 ) + fi * 2.1 + a.w * 7.0 ), 3.0 );
		float path = smoothstep( 0.42, 0.72, a.z * 0.6 + b.z * 0.4 );
		float core = smoothstep( 0.011, 0.0, ridge ) * path;
		float aura = exp( - ridge * 30.0 ) * ( 0.06 + 0.94 * path );
		float cloud = smoothstep( 0.35, 0.95, a.y * 0.65 + b.y * 0.45 );

		glow += veil * (
			vec3( 0.72, 0.86, 1.0 ) * core * 4.2 * surge
			+ vec3( 0.13, 0.2, 1.0 ) * aura * 0.8 * surge
			+ vec3( 0.03, 0.022, 0.1 ) * cloud * ( 0.5 + aura * 3.0 * surge ) );
		veil *= 0.66;
	}
	glow += vec3( 0.05, 0.07, 0.26 ) * pow( 1.0 - ndv, 3.0 );
	totalEmissiveRadiance += field * glow * mix( 0.14, 1.0, calm );
`;

/** The northern lights over the winter sea, hanging among stars deep inside dark ice. */
const AURORA_GLSL = /* glsl */ `
	vec3 ray = refract( - objV, objN, 1.0 / 1.33 );
	vec3 sky = mix( vec3( 0.004, 0.012, 0.035 ), vec3( 0.012, 0.045, 0.07 ), ndv );
	float stepLen = 0.62 / float( SKIN_SKY_STEPS );
	for ( int i = 0; i < SKIN_SKY_STEPS; i ++ ) {
		float depth = ( float( i ) + 0.5 ) * stepLen;
		vec3 p = vSkinPos + ray * depth;
		vec4 a = skinNoise( vec3( p.x * 1.9, p.y * 0.55, p.z * 1.9 ) + vec3( uSkinTime * 0.06, 0.0, uSkinTime * 0.045 ) + 11.0 );
		vec4 b = skinNoise( vec3( p.x * 5.2, p.y * 0.9, p.z * 5.2 ) + a.xyz * 2.2 + vec3( 0.0, uSkinTime * 0.08, 0.0 ) );

		// Curtains stand where the noise crosses its middle value, streaked along their height
		float sheet = exp( - abs( a.x * 0.78 + b.x * 0.22 - 0.5 ) * 38.0 ) * smoothstep( 0.3, 0.7, a.y );
		float rise = clamp( ( p.y + 0.42 ) * 1.2 + ( b.y - 0.5 ) * 0.7, 0.0, 1.0 );
		vec3 hue = mix( vec3( 0.05, 1.0, 0.42 ), vec3( 0.06, 0.62, 0.95 ), smoothstep( 0.2, 0.6, rise ) );
		hue = mix( hue, vec3( 0.82, 0.16, 0.95 ), smoothstep( 0.55, 1.0, rise ) );
		sky += hue * sheet * ( 0.25 + b.z * b.z * 1.9 ) * ( 1.0 - depth * 0.95 ) * stepLen * 7.0;
	}

	// Stars at two depths, so they slide behind the curtains as the die turns
	for ( int i = 0; i < 2; i ++ ) {
		float fi = float( i );
		vec3 p = ( vSkinPos + ray * ( 0.16 + fi * 0.3 ) ) * ( 13.0 + fi * 5.0 ) + fi * 5.0;
		vec4 cell = skinCell( ivec3( floor( p ) ) + 64 );
		float near = length( fract( p ) - 0.28 - cell.xyz * 0.44 );
		float twinkle = 0.6 + 0.4 * sin( uSkinTime * ( 0.8 + cell.x * 1.8 ) + cell.y * 40.0 );
		sky += vec3( 0.82, 0.92, 1.0 ) * smoothstep( 0.19, 0.0, near ) * step( 0.6, cell.w ) * twinkle * 1.7;
	}

	sky += vec3( 0.02, 0.1, 0.13 ) * pow( 1.0 - ndv, 2.5 );
	totalEmissiveRadiance += field * sky * mix( 0.2, 1.0, calm );
`;

/** Zilvinas, king of the grass snakes: beetle-bright scales that turn from emerald to violet. */
const SERPENT_GLSL = /* glsl */ `
	float facing = clamp( dot( normal, normalize( vViewPosition ) ), 0.0, 1.0 );
	float light = dot( diffuseColor.rgb, vec3( 0.3, 0.55, 0.15 ) );
	vec4 patches = skinNoise( vSkinPos * 2.6 + 5.0 );
	float turn = ( 1.0 - facing ) * 1.25 + ( patches.x - 0.5 ) * 0.7 + light * 0.25;
	vec3 shift = mix( vec3( 0.01, 0.78, 0.3 ), vec3( 0.0, 0.42, 0.95 ), smoothstep( 0.06, 0.38, turn ) );
	shift = mix( shift, vec3( 0.46, 0.08, 0.95 ), smoothstep( 0.36, 0.68, turn ) );
	shift = mix( shift, vec3( 1.0, 0.3, 0.42 ), smoothstep( 0.74, 1.1, turn ) );

	// Gold scale rims (warm in the atlas) keep their own colour
	float rim = smoothstep( 0.02, 0.2, diffuseColor.r - diffuseColor.b );
	diffuseColor.rgb = mix( diffuseColor.rgb, shift * ( 0.06 + light * 3.4 ) * mix( 0.07, 1.0, calm ), field * ( 1.0 - rim ) );
	diffuseColor.rgb *= mix( 1.0, mix( 0.14, 1.0, calm ), field * rim );
	totalEmissiveRadiance += field * ( 1.0 - rim ) * shift * light * 0.34 * mix( 0.05, 1.0, calm );
`;

/** Jurate, queen of the Baltic: mother-of-pearl from her drowned palace. */
const PEARL_GLSL = /* glsl */ `
	vec3 ray = refract( - objV, objN, 1.0 / 1.5 );
	vec3 p = vSkinPos + ray * 0.1;
	vec4 a = skinNoise( p * 2.1 + 3.0 );
	vec4 b = skinNoise( p * 5.4 + a.xyz * 2.4 );
	float layers = a.x * 1.7 + b.x * 0.75;
	float turn = layers + ( 1.0 - ndv ) * 0.85 + dot( objV, vec3( 0.23, 0.11, 0.31 ) );
	vec3 sheen = skinSpectrum( turn, vec3( 0.0, 0.4, 0.62 ) );

	// Growth lines of the shell, fine and faint
	float lines = 0.5 + 0.5 * sin( layers * 62.0 );
	float bloom = smoothstep( 0.25, 0.8, a.y * 0.6 + b.y * 0.4 );
	vec3 nacre = mix( diffuseColor.rgb, ( 0.26 + sheen * 0.78 ) * vec3( 0.9, 0.93, 1.04 ), ( 0.3 + 0.62 * bloom ) * mix( 0.35, 1.0, calm ) ) * 0.8;
	nacre *= 0.9 + 0.1 * lines;
	diffuseColor.rgb = mix( diffuseColor.rgb, nacre, field );
	totalEmissiveRadiance += field * sheen * pow( 1.0 - ndv, 2.0 ) * 0.12;
`;

const LOOKS: Record<MythicSkin, MythicLook> = {
  gabija_ember: {
    glsl: EMBER_GLSL,
    material: { clearcoat: 0, envMapIntensity: 0.9 },
    normalScale: 1.1,
    inlayGlow: 0.5,
    spill: { color: '#ff5a14', strength: 0.5 },
    stillTime: 6.0,
  },
  perkunas_storm: {
    glsl: STORM_GLSL,
    material: { clearcoat: 1.0, clearcoatRoughness: 0.05, envMapIntensity: 1.2 },
    normalScale: 0.9,
    inlayGlow: 0.42,
    spill: { color: '#4a62ff', strength: 0.36 },
    stillTime: 2.2,
  },
  northern_lights: {
    glsl: AURORA_GLSL,
    material: { clearcoat: 1.0, clearcoatRoughness: 0.04, envMapIntensity: 1.2 },
    normalScale: 0.9,
    inlayGlow: 0.42,
    spill: { color: '#22d890', strength: 0.3 },
    stillTime: 4.0,
  },
  serpent_king: {
    glsl: SERPENT_GLSL,
    material: { clearcoat: 0.55, clearcoatRoughness: 0.16, envMapIntensity: 1.45 },
    normalScale: 1.25,
    inlayGlow: 0.34,
    spill: null,
    stillTime: 0,
  },
  jurate_pearl: {
    glsl: PEARL_GLSL,
    material: { clearcoat: 1.0, clearcoatRoughness: 0.07, envMapIntensity: 1.15 },
    normalScale: 0.85,
    inlayGlow: 0,
    spill: null,
    stillTime: 0,
  },
};

export function isMythicSkin(skin: DiceMaterialSkin): skin is MythicSkin {
  return Object.hasOwn(LOOKS, skin);
}

let noiseTexture: THREE.Data3DTexture | null = null;

/** Random lattice the shaders read all their noise from: one fetch costs far less than hashing. */
function getNoiseTexture(): THREE.Data3DTexture {
  if (noiseTexture) return noiseTexture;
  const data = new Uint8Array(NOISE_SIZE ** 3 * 4);
  let s = 0x5a17c9e3;
  for (let i = 0; i < data.length; i++) {
    // xorshift32: cosmetic only, and the same on every device
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    data[i] = (s >>> 11) & 255;
  }
  const tex = new THREE.Data3DTexture(data, NOISE_SIZE, NOISE_SIZE, NOISE_SIZE);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  noiseTexture = tex;
  return tex;
}

/** Shared by every animated die in Best Visuals. */
const liveTime = { value: 4 };
/** The noise repeats, so the clock may too: this keeps its precision over a long session. */
const CLOCK_WRAP_SEC = 3600;

let reducedMotion: MediaQueryList | null | undefined;

/** Moves the animated skins on. They hold still for players who ask for reduced motion. */
export function advanceMythicSkins(dtSec: number): void {
  if (reducedMotion === undefined) {
    reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)') ?? null;
  }
  if (reducedMotion?.matches) return;
  liveTime.value = (liveTime.value + dtSec) % CLOCK_WRAP_SEC;
}

export function createMythicMaterial(
  skin: MythicSkin,
  maps: { map: THREE.Texture; normalMap: THREE.Texture; ormMap: THREE.Texture },
  mode: GraphicsMode
): THREE.MeshStandardMaterial {
  const look = LOOKS[skin];
  const lite = mode === 'performance';
  const base: THREE.MeshStandardMaterialParameters = {
    map: maps.map,
    normalMap: maps.normalMap,
    normalScale: new THREE.Vector2(look.normalScale, look.normalScale),
    roughnessMap: maps.ormMap,
    metalnessMap: maps.ormMap,
    roughness: 1.0,
    metalness: 1.0,
    envMapIntensity: look.material.envMapIntensity,
  };
  const mat = lite
    ? new THREE.MeshStandardMaterial(base)
    : new THREE.MeshPhysicalMaterial({ ...base, ...look.material });

  // Performance mode only draws when something moves, so there the pattern holds still
  const time = lite ? { value: look.stillTime } : liveTime;
  mat.defines = {
    ...mat.defines,
    SKIN_BOLT_LAYERS: lite ? 2 : 3,
    SKIN_SKY_STEPS: lite ? 5 : 8,
    // The atlas is half the size in Performance mode: one level less for the same blur
    SKIN_CALM_LOD: lite ? '3.4' : '4.4',
  };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSkinNoise = { value: getNoiseTexture() };
    shader.uniforms.uSkinTime = time;
    shader.uniforms.uInlayGlow = { value: look.inlayGlow };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', VERTEX_PARS)
      .replace('#include <project_vertex>', VERTEX_MAIN);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', FRAGMENT_PARS)
      .replace('#include <emissivemap_fragment>', fragmentMain(look.glsl));
  };
  mat.customProgramCacheKey = () => `mythic:${skin}:${mode}`;
  return mat;
}

/** Colour and strength of the light a skin spills on the table, or null when it does not glow. */
export function getSkinSpill(skin: DiceMaterialSkin): { color: string; strength: number } | null {
  return isMythicSkin(skin) ? LOOKS[skin].spill : null;
}

/** Numeral and ring colours, in the shape of the craft skins' engraving styles. R 0 in `ormFill` marks the inlay. */
export const MYTHIC_ENGRAVING: Record<
  MythicSkin,
  { normal: string; crit20: string; crit1: string; halo: string; ormFill: string }
> = {
  gabija_ember: {
    normal: '#ffdca0',
    crit20: '#fff6d8',
    crit1: '#b9a08c',
    halo: 'rgba(6, 3, 2, 0.9)',
    ormFill: 'rgb(0, 70, 150)',
  },
  perkunas_storm: {
    normal: '#e6eeff',
    crit20: '#ffe08a',
    crit1: '#98a2c4',
    halo: 'rgba(4, 4, 18, 0.85)',
    ormFill: 'rgb(0, 60, 170)',
  },
  northern_lights: {
    normal: '#eefcff',
    crit20: '#ffe79a',
    crit1: '#93b0b8',
    halo: 'rgba(1, 8, 16, 0.85)',
    ormFill: 'rgb(0, 60, 150)',
  },
  serpent_king: {
    normal: '#ffd276',
    crit20: '#fff2b8',
    crit1: '#b8c2b4',
    halo: 'rgba(2, 10, 9, 0.9)',
    ormFill: 'rgb(0, 54, 235)',
  },
  jurate_pearl: {
    normal: '#0f3050',
    crit20: '#a3241c',
    crit1: '#5a6672',
    halo: 'rgba(60, 84, 110, 0.35)',
    ormFill: 'rgb(0, 60, 90)',
  },
};

/** Average colours of the surfaces below, for unused atlas cells. R 255 in `orm` marks the field. */
export const MYTHIC_FLAT_COLORS: Record<MythicSkin, { albedo: string; height: string; orm: string }> = {
  gabija_ember: { albedo: '#1d1815', height: 'rgb(190,190,190)', orm: 'rgb(255,205,20)' },
  perkunas_storm: { albedo: '#070816', height: 'rgb(192,192,192)', orm: 'rgb(255,26,0)' },
  northern_lights: { albedo: '#040d14', height: 'rgb(192,192,192)', orm: 'rgb(255,22,0)' },
  serpent_king: { albedo: '#2b5a4a', height: 'rgb(180,180,180)', orm: 'rgb(255,70,200)' },
  jurate_pearl: { albedo: '#ddd5d6', height: 'rgb(192,192,192)', orm: 'rgb(255,44,90)' },
};

/** Paints a mythic skin's base surface over a rectangle of the albedo, height and ORM canvases. */
export function paintMythicSurface(
  albedoCtx: CanvasRenderingContext2D,
  heightCtx: CanvasRenderingContext2D,
  ormCtx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  skin: MythicSkin,
  rand: () => number,
  isBevelStrip: boolean
): void {
  const flat = MYTHIC_FLAT_COLORS[skin];
  albedoCtx.fillStyle = flat.albedo;
  albedoCtx.fillRect(x, y, w, h);
  heightCtx.fillStyle = flat.height;
  heightCtx.fillRect(x, y, w, h);
  ormCtx.fillStyle = flat.orm;
  ormCtx.fillRect(x, y, w, h);

  if (skin === 'gabija_ember') {
    // Pitted, clinkery basalt; the cracks and the glow come from the shader
    for (let i = 0; i < (isBevelStrip ? 900 : 260); i++) {
      const px = x + rand() * w;
      const py = y + rand() * h;
      const r = 1.2 + rand() * rand() * 8;
      const tone = rand();
      albedoCtx.fillStyle = tone > 0.5 ? 'rgba(92, 80, 72, 0.14)' : 'rgba(0, 0, 0, 0.26)';
      heightCtx.fillStyle = tone > 0.5 ? 'rgba(214, 214, 214, 0.4)' : 'rgba(140, 140, 140, 0.45)';
      for (const c of [albedoCtx, heightCtx]) {
        c.beginPath();
        c.arc(px, py, r, 0, Math.PI * 2);
        c.fill();
      }
    }
  } else if (skin === 'serpent_king') {
    paintSerpentScales(albedoCtx, heightCtx, ormCtx, x, y, w, h, rand);
  } else if (skin === 'jurate_pearl') {
    // Warm and cool clouds under the nacre
    for (let i = 0; i < (isBevelStrip ? 60 : 18); i++) {
      const px = x + rand() * w;
      const py = y + rand() * h;
      const r = 24 + rand() * 60;
      const g = albedoCtx.createRadialGradient(px, py, 0, px, py, r);
      const tint = i % 3 === 0 ? '255, 226, 214' : i % 3 === 1 ? '214, 232, 244' : '255, 252, 246';
      g.addColorStop(0, `rgba(${tint}, 0.5)`);
      g.addColorStop(1, `rgba(${tint}, 0)`);
      albedoCtx.fillStyle = g;
      albedoCtx.fillRect(px - r, py - r, r * 2, r * 2);
    }
  }
}

/** Rows of overlapping scales, each a raised shield with a gold rim, its tip over the next row. */
function paintSerpentScales(
  albedoCtx: CanvasRenderingContext2D,
  heightCtx: CanvasRenderingContext2D,
  ormCtx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  rand: () => number
): void {
  const pitch = 46;
  const rowStep = 24;
  const rows = Math.ceil(h / rowStep) + 2;
  const cols = Math.ceil(w / pitch) + 2;

  const outline = (ctx: CanvasRenderingContext2D, cx: number, top: number, k: number): void => {
    const half = pitch * 0.53 * k;
    const len = rowStep * 2.05 * k;
    ctx.beginPath();
    ctx.moveTo(cx - half, top);
    ctx.bezierCurveTo(cx - half, top + len * 0.62, cx - half * 0.42, top + len * 0.86, cx, top + len);
    ctx.bezierCurveTo(cx + half * 0.42, top + len * 0.86, cx + half, top + len * 0.62, cx + half, top);
    ctx.closePath();
  };

  // From the bottom row up, so each row lies over the one below it
  for (let r = rows; r >= -1; r--) {
    const top = y + r * rowStep - rowStep;
    for (let c = -1; c < cols; c++) {
      const cx = x + c * pitch + (r & 1 ? pitch * 0.5 : 0);
      const len = rowStep * 2.05;

      const tone = 0.75 + rand() * 0.5;
      const g = albedoCtx.createLinearGradient(cx, top, cx, top + len);
      const shade = (k: number) => `rgb(${22 * k * tone}, ${112 * k * tone}, ${84 * k * tone})`;
      g.addColorStop(0, shade(0.2));
      g.addColorStop(0.55, shade(0.75));
      g.addColorStop(1, shade(1.35));
      outline(albedoCtx, cx, top, 1);
      albedoCtx.fillStyle = g;
      albedoCtx.fill();
      albedoCtx.strokeStyle = '#c08a34';
      albedoCtx.lineWidth = 1.9;
      albedoCtx.stroke();

      // Lifted towards the tip, with a keel down the middle
      const hg = heightCtx.createLinearGradient(cx, top, cx, top + len);
      hg.addColorStop(0, 'rgb(96, 96, 96)');
      hg.addColorStop(1, 'rgb(212, 212, 212)');
      outline(heightCtx, cx, top, 1);
      heightCtx.fillStyle = hg;
      heightCtx.fill();
      heightCtx.strokeStyle = 'rgb(120, 120, 120)';
      heightCtx.lineWidth = 2.2;
      heightCtx.stroke();
      heightCtx.strokeStyle = 'rgba(226, 226, 226, 0.4)';
      heightCtx.lineWidth = 2.4;
      heightCtx.beginPath();
      heightCtx.moveTo(cx, top + len * 0.45);
      heightCtx.lineTo(cx, top + len * 0.82);
      heightCtx.stroke();

      outline(ormCtx, cx, top, 1);
      ormCtx.strokeStyle = 'rgb(255, 60, 245)';
      ormCtx.lineWidth = 1.9;
      ormCtx.stroke();
    }
  }
}
