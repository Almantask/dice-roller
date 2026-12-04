import * as THREE from 'three';
import {
  createBogOakPlankTextures,
  createElkLeatherTextures,
  createSamogitianMatTextures,
} from '../../scene/proceduralTextures';
import { disposeObjectTree } from '../../scene/disposeTree';
import type { GraphicsMode, ThemeMode } from '../../types';
import type { StageVisuals } from '../stageTypes';
import { TABLE_LAYOUT } from './layout';

/**
 * Constructs the XIVth-century Samogitian Sacred Bog-Oak Arena (Alko Stalas)
 * with iron-forged corner brackets and the carved ashwood Gelda staging tray.
 */
export function createOakTableVisuals(
  initialTheme: ThemeMode = 'dark',
  initialMode: GraphicsMode = 'visuals'
): StageVisuals {
  const {
    arenaCenterX: acx,
    arenaCenterZ: acz,
    arenaHalfWidth: ahw,
    arenaHalfDepth: ahd,
    arenaWallHeight: awh,
    arenaWallThickness: awt,
    trayCenterX: tcx,
    trayCenterZ: tcz,
    trayHalfWidth: thw,
    trayHalfDepth: thd,
    trayFloorY: tfy,
    trayWallHeight: twh,
    trayWallThickness: twt,
  } = TABLE_LAYOUT;

  let currentTheme: ThemeMode = initialTheme;
  let currentMode: GraphicsMode = initialMode;

  const oakTex = createBogOakPlankTextures(currentTheme, currentMode);
  const matTex = createSamogitianMatTextures(currentTheme, currentMode);
  const leatherTex = createElkLeatherTextures(currentMode);

  // Performance mode drops the table's normal maps (flat shading, cheaper fragment shader)
  const useNormalMaps = (): boolean => currentMode === 'visuals';

  const bogOakMat = new THREE.MeshStandardMaterial({
    map: oakTex.map,
    normalMap: useNormalMaps() ? oakTex.normalMap : null,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.66,
    metalness: 0.05,
  });

  const ashWoodMat = new THREE.MeshStandardMaterial({
    map: oakTex.map,
    normalMap: useNormalMaps() ? oakTex.normalMap : null,
    normalScale: new THREE.Vector2(0.65, 0.65),
    color: new THREE.Color(currentTheme === 'light' ? '#d9bc9c' : '#ad8462'),
    roughness: 0.56,
    metalness: 0.04,
  });

  const bogIronMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#272b31'),
    roughness: 0.36,
    metalness: 0.88,
  });

  const bronzeRivetMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#d49b47'),
    roughness: 0.24,
    metalness: 0.94,
  });

  const throwingMatMaterial = new THREE.MeshStandardMaterial({
    map: matTex.map,
    normalMap: useNormalMaps() ? matTex.normalMap : null,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughness: 0.88,
    metalness: 0.02,
  });

  const leatherMat = new THREE.MeshStandardMaterial({
    map: leatherTex.map,
    normalMap: useNormalMaps() ? leatherTex.normalMap : null,
    normalScale: new THREE.Vector2(0.8, 0.8),
    roughness: 0.74,
    metalness: 0.03,
  });

  const arenaGroup = new THREE.Group();

  const outerTable = new THREE.Mesh(new THREE.BoxGeometry(24, 0.9, 16), bogOakMat);
  outerTable.position.set(1.2, -0.48, 0);
  outerTable.receiveShadow = true;
  arenaGroup.add(outerTable);

  const matPlane = new THREE.Mesh(new THREE.PlaneGeometry(ahw * 2, ahd * 2), throwingMatMaterial);
  matPlane.rotation.x = -Math.PI / 2;
  matPlane.position.set(acx, 0.002, acz);
  matPlane.receiveShadow = true;
  arenaGroup.add(matPlane);

  const lrWallGeom = new THREE.BoxGeometry(awt * 2, awh, (ahd + awt * 2) * 2);
  const leftWall = new THREE.Mesh(lrWallGeom, bogOakMat);
  leftWall.position.set(acx - ahw - awt, awh * 0.5 - 0.05, acz);
  leftWall.castShadow = true;
  leftWall.receiveShadow = true;
  arenaGroup.add(leftWall);

  const rightWall = new THREE.Mesh(lrWallGeom, bogOakMat);
  rightWall.position.set(acx + ahw + awt, awh * 0.5 - 0.05, acz);
  rightWall.castShadow = true;
  rightWall.receiveShadow = true;
  arenaGroup.add(rightWall);

  const fbWallGeom = new THREE.BoxGeometry(ahw * 2, awh, awt * 2);
  const backWall = new THREE.Mesh(fbWallGeom, bogOakMat);
  backWall.position.set(acx, awh * 0.5 - 0.05, acz - ahd - awt);
  backWall.castShadow = true;
  backWall.receiveShadow = true;
  arenaGroup.add(backWall);

  const frontWall = new THREE.Mesh(fbWallGeom, bogOakMat);
  frontWall.position.set(acx, awh * 0.5 - 0.05, acz + ahd + awt);
  frontWall.castShadow = true;
  frontWall.receiveShadow = true;
  arenaGroup.add(frontWall);

  const cornerCoords: [number, number][] = [
    [acx - ahw - awt, acz - ahd - awt],
    [acx + ahw + awt, acz - ahd - awt],
    [acx - ahw - awt, acz + ahd + awt],
    [acx + ahw + awt, acz + ahd + awt],
  ];
  const bracketGeom = new THREE.BoxGeometry(awt * 2.25, awh + 0.08, awt * 2.25);
  const rivetGeom = new THREE.SphereGeometry(0.075, 12, 8);
  for (const [bx, bz] of cornerCoords) {
    const bracket = new THREE.Mesh(bracketGeom, bogIronMat);
    bracket.position.set(bx, awh * 0.5 - 0.02, bz);
    bracket.castShadow = true;
    arenaGroup.add(bracket);

    const rivet = new THREE.Mesh(rivetGeom, bronzeRivetMat);
    rivet.position.set(bx, awh + 0.02, bz);
    arenaGroup.add(rivet);
  }

  const trayGroup = new THREE.Group();
  const trayRestPos = new THREE.Vector3(tcx, tfy, tcz);
  trayGroup.position.copy(trayRestPos);

  const trayBase = new THREE.Mesh(
    new THREE.BoxGeometry((thw + twt * 2) * 2, 0.28, (thd + twt * 2) * 2),
    ashWoodMat
  );
  trayBase.position.set(0, -0.145, 0);
  trayBase.castShadow = true;
  trayBase.receiveShadow = true;
  trayGroup.add(trayBase);

  const leatherPad = new THREE.Mesh(new THREE.PlaneGeometry(thw * 2, thd * 2), leatherMat);
  leatherPad.rotation.x = -Math.PI / 2;
  leatherPad.position.set(0, 0.003, 0);
  leatherPad.receiveShadow = true;
  trayGroup.add(leatherPad);

  const trayWallH = twh - tfy;
  const trayLRGeom = new THREE.BoxGeometry(twt * 2, trayWallH, (thd + twt * 2) * 2);
  const trayLeft = new THREE.Mesh(trayLRGeom, ashWoodMat);
  trayLeft.position.set(-thw - twt, trayWallH * 0.5, 0);
  trayLeft.castShadow = true;
  trayLeft.receiveShadow = true;
  trayGroup.add(trayLeft);

  const trayRight = new THREE.Mesh(trayLRGeom, ashWoodMat);
  trayRight.position.set(thw + twt, trayWallH * 0.5, 0);
  trayRight.castShadow = true;
  trayRight.receiveShadow = true;
  trayGroup.add(trayRight);

  const trayFBGeom = new THREE.BoxGeometry(thw * 2, trayWallH, twt * 2);
  const trayBack = new THREE.Mesh(trayFBGeom, ashWoodMat);
  trayBack.position.set(0, trayWallH * 0.5, -thd - twt);
  trayBack.castShadow = true;
  trayBack.receiveShadow = true;
  trayGroup.add(trayBack);

  const trayFront = new THREE.Mesh(trayFBGeom, ashWoodMat);
  trayFront.position.set(0, trayWallH * 0.5, thd + twt);
  trayFront.castShadow = true;
  trayFront.receiveShadow = true;
  trayGroup.add(trayFront);

  const handleGeom = new THREE.TorusGeometry(0.28, 0.055, 10, 18, Math.PI);
  for (const sign of [-1, 1]) {
    const handle = new THREE.Mesh(handleGeom, bronzeRivetMat);
    handle.position.set(0, trayWallH + 0.01, sign * (thd + twt));
    trayGroup.add(handle);
  }

  const applyTextures = (): void => {
    const nextOak = createBogOakPlankTextures(currentTheme, currentMode);
    const nextMat = createSamogitianMatTextures(currentTheme, currentMode);
    const nextLeather = createElkLeatherTextures(currentMode);

    const normals = useNormalMaps();
    bogOakMat.map = nextOak.map;
    bogOakMat.normalMap = normals ? nextOak.normalMap : null;
    ashWoodMat.map = nextOak.map;
    ashWoodMat.normalMap = normals ? nextOak.normalMap : null;
    ashWoodMat.color.set(currentTheme === 'light' ? '#d9bc9c' : '#ad8462');
    throwingMatMaterial.map = nextMat.map;
    throwingMatMaterial.normalMap = normals ? nextMat.normalMap : null;
    leatherMat.map = nextLeather.map;
    leatherMat.normalMap = normals ? nextLeather.normalMap : null;

    bogOakMat.needsUpdate = true;
    ashWoodMat.needsUpdate = true;
    throwingMatMaterial.needsUpdate = true;
    leatherMat.needsUpdate = true;
  };

  const setTheme = (theme: ThemeMode): void => {
    if (currentTheme === theme) return;
    currentTheme = theme;
    applyTextures();
  };

  const setGraphicsMode = (mode: GraphicsMode): void => {
    if (currentMode === mode) return;
    currentMode = mode;
    applyTextures();
  };

  return {
    arenaGroup,
    staging: { group: trayGroup, restPos: trayRestPos },
    setTheme,
    setGraphicsMode,
    dispose() {
      disposeObjectTree(arenaGroup);
      disposeObjectTree(trayGroup);
    },
  };
}
