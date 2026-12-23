import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { EntitlementStore, FREE_SKIN } from '../src/entitlements/entitlementStore';
import {
  MYTHIC_ENGRAVING,
  MYTHIC_FLAT_COLORS,
  type MythicSkin,
  createMythicMaterial,
  getSkinSpill,
  isMythicSkin,
} from '../src/scene/mythicSkins';
import { DICE_SKIN_CATALOG, type GraphicsMode } from '../src/types';

const MYTHIC = Object.keys(MYTHIC_ENGRAVING) as MythicSkin[];
const redOf = (rgb: string) => Number(/^rgb\((\d+)/.exec(rgb)?.[1]);

function compile(skin: MythicSkin, mode: GraphicsMode) {
  const maps = { map: new THREE.Texture(), normalMap: new THREE.Texture(), ormMap: new THREE.Texture() };
  const material = createMythicMaterial(skin, maps, mode);
  const { vertexShader, fragmentShader } = THREE.ShaderLib.physical;
  const shader = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader, fragmentShader };
  material.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, null!);
  return { material, shader };
}

describe('Dice skins', () => {
  it('lists every skin once, with an English and a Lithuanian name', () => {
    expect(new Set(DICE_SKIN_CATALOG.map((s) => s.id)).size).toBe(DICE_SKIN_CATALOG.length);
    for (const skin of DICE_SKIN_CATALOG) {
      expect(skin.name, skin.id).toBeTruthy();
      expect(skin.balticName, skin.id).toBeTruthy();
      expect(skin.swatchCss, skin.id).toBeTruthy();
    }
  });

  it('offers all five mythic skins, none of them the free one', () => {
    expect(MYTHIC).toHaveLength(5);
    for (const id of MYTHIC) {
      expect(isMythicSkin(id)).toBe(true);
      expect(DICE_SKIN_CATALOG.some((s) => s.id === id), id).toBe(true);
    }
    expect(isMythicSkin(FREE_SKIN)).toBe(false);
    expect(getSkinSpill(FREE_SKIN)).toBeNull();
    expect(new EntitlementStore({ requireUnlock: true }).isSkinFree('gabija_ember')).toBe(false);
  });

  it('marks numerals and surface apart in the ORM red channel, which keeps patterns off the numerals', () => {
    for (const id of MYTHIC) {
      expect(redOf(MYTHIC_ENGRAVING[id].ormFill), id).toBe(0);
      expect(redOf(MYTHIC_FLAT_COLORS[id].orm), id).toBe(255);
    }
  });

  it('still finds every three.js shader hook it patches', () => {
    for (const id of MYTHIC) {
      for (const mode of ['visuals', 'performance'] as const) {
        const { shader } = compile(id, mode);
        expect(shader.vertexShader, id).toContain('varying vec3 vSkinPos;');
        expect(shader.vertexShader, id).toContain('vSkinPos = position;');
        expect(shader.fragmentShader, id).toContain('uniform highp sampler3D uSkinNoise;');
        expect(shader.fragmentShader, id).toContain('totalEmissiveRadiance += inlay');
        expect(Object.keys(shader.uniforms).sort()).toEqual(['uInlayGlow', 'uSkinNoise', 'uSkinTime']);
      }
    }
  });

  it('shares one clock in Best Visuals and stands still in Performance mode', () => {
    const [a, b] = [compile('gabija_ember', 'visuals'), compile('perkunas_storm', 'visuals')];
    expect(a.shader.uniforms.uSkinTime).toBe(b.shader.uniforms.uSkinTime);
    const still = compile('gabija_ember', 'performance');
    expect(still.shader.uniforms.uSkinTime).not.toBe(a.shader.uniforms.uSkinTime);
    expect((still.material as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial).toBeUndefined();
  });
});
