import * as THREE from 'three';
import { createBogOakPlankTextures, createElkLeatherTextures } from '../../scene/proceduralTextures';
import { disposeObjectTree } from '../../scene/disposeTree';
import type { GraphicsMode, ThemeMode } from '../../types';
import type { StageVisuals } from '../stageTypes';
import { OPEN_TABLE_LAYOUT as L } from './layout';

/** World units per repeat of the plank texture across the long table. */
const PLANK_TILE = 16;

/**
 * The bog-oak table with a low wall round its edge, on a dim floor, and the hand-held ashwood tray with a leather
 * pad and bronze handles at the thrower's end.
 */
export function createOpenTableVisuals(
  initialTheme: ThemeMode = 'dark',
  initialMode: GraphicsMode = 'visuals'
): StageVisuals {
  let currentTheme: ThemeMode = initialTheme;
  let currentMode: GraphicsMode = initialMode;
  const useNormalMaps = (): boolean => currentMode === 'visuals';

  // The procedural textures are cached and shared between stages: tile clones of them, never the originals
  const ownedTextures: THREE.Texture[] = [];
  const tiled = <T extends THREE.Texture>(tex: T, rx: number, ry: number): T => {
    const t = tex.clone() as T;
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(rx, ry);
    t.needsUpdate = true;
    ownedTextures.push(t);
    return t;
  };
  const tableRepeatX = (L.tableHalfWidth * 2) / PLANK_TILE;
  const tableRepeatY = (L.tableHalfDepth * 2) / PLANK_TILE;

  const buildTableMaps = () => {
    const oak = createBogOakPlankTextures(currentTheme, currentMode);
    // Planks run along the throw (rotate the texture so its grain follows z)
    const map = tiled(oak.map, tableRepeatY, tableRepeatX);
    const normalMap = tiled(oak.normalMap, tableRepeatY, tableRepeatX);
    map.rotation = normalMap.rotation = Math.PI / 2;
    return { map, normalMap, trayMap: oak.map, trayNormal: oak.normalMap };
  };

  let maps = buildTableMaps();
  const leatherTex = createElkLeatherTextures(currentMode);

  const tableTopMat = new THREE.MeshStandardMaterial({
    map: maps.map,
    normalMap: useNormalMaps() ? maps.normalMap : null,
    normalScale: new THREE.Vector2(0.8, 0.8),
    roughness: 0.62,
    metalness: 0.05,
  });
  const tableSideMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(currentTheme === 'light' ? '#6b4a30' : '#2a1b11'),
    roughness: 0.7,
    metalness: 0.04,
  });
  const floorMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(currentTheme === 'light' ? '#a8977c' : '#16100c'),
    roughness: 0.95,
    metalness: 0,
  });
  const ashWoodMat = new THREE.MeshStandardMaterial({
    map: maps.trayMap,
    normalMap: useNormalMaps() ? maps.trayNormal : null,
    normalScale: new THREE.Vector2(0.6, 0.6),
    color: new THREE.Color(currentTheme === 'light' ? '#d9bc9c' : '#ad8462'),
    roughness: 0.55,
    metalness: 0.04,
  });
  const leatherMat = new THREE.MeshStandardMaterial({
    map: leatherTex.map,
    normalMap: useNormalMaps() ? leatherTex.normalMap : null,
    normalScale: new THREE.Vector2(0.8, 0.8),
    roughness: 0.74,
    metalness: 0.03,
  });
  const bronzeMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#d49b47'), roughness: 0.24, metalness: 0.94 });

  const arenaGroup = new THREE.Group();

  // Table: one thick slab, top face at y = 0 with the plank texture, darker end grain on the sides
  const tw = L.tableHalfWidth * 2;
  const td = L.tableHalfDepth * 2;
  const slab = new THREE.Mesh(new THREE.BoxGeometry(tw, L.tableThickness, td), [
    tableSideMat,
    tableSideMat,
    tableTopMat,
    tableSideMat,
    tableSideMat,
    tableSideMat,
  ]);
  slab.position.set(L.tableCenterX, -L.tableThickness * 0.5, L.tableCenterZ);
  slab.receiveShadow = true;
  arenaGroup.add(slab);

  // Rounded bullnose edge strips, so the table reads as furniture rather than a box
  const edgeR = 0.12;
  const edgeLongGeom = new THREE.CylinderGeometry(edgeR, edgeR, td, 10);
  const edgeShortGeom = new THREE.CylinderGeometry(edgeR, edgeR, tw, 10);
  for (const side of [-1, 1]) {
    const long = new THREE.Mesh(edgeLongGeom, tableSideMat);
    long.rotation.x = Math.PI / 2;
    long.position.set(L.tableCenterX + side * L.tableHalfWidth, -edgeR, L.tableCenterZ);
    arenaGroup.add(long);
    const short = new THREE.Mesh(edgeShortGeom, tableSideMat);
    short.rotation.z = Math.PI / 2;
    short.position.set(L.tableCenterX, -edgeR, L.tableCenterZ + side * L.tableHalfDepth);
    arenaGroup.add(short);
  }

  // The low wall standing on the top along its edge, its outer face flush with the table's
  const wallTopY = L.wallHeight;
  const wallT = L.wallThickness;
  const wallLongGeom = new THREE.BoxGeometry(wallT, wallTopY, td);
  const wallShortGeom = new THREE.BoxGeometry(tw - wallT * 2, wallTopY, wallT);
  for (const side of [-1, 1]) {
    const long = new THREE.Mesh(wallLongGeom, tableSideMat);
    long.position.set(L.tableCenterX + side * (L.tableHalfWidth - wallT * 0.5), wallTopY * 0.5, L.tableCenterZ);
    const short = new THREE.Mesh(wallShortGeom, tableSideMat);
    short.position.set(L.tableCenterX, wallTopY * 0.5, L.tableCenterZ + side * (L.tableHalfDepth - wallT * 0.5));
    for (const w of [long, short]) {
      w.castShadow = true;
      w.receiveShadow = true;
      arenaGroup.add(w);
    }
  }

  // Four stout legs and the floor far below, for depth when a die rolls off the edge
  const legH = -L.floorY - L.tableThickness;
  const legGeom = new THREE.BoxGeometry(0.9, legH, 0.9);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const leg = new THREE.Mesh(legGeom, tableSideMat);
      leg.position.set(
        L.tableCenterX + sx * (L.tableHalfWidth - 1.2),
        -L.tableThickness - legH * 0.5,
        L.tableCenterZ + sz * (L.tableHalfDepth - 1.2)
      );
      arenaGroup.add(leg);
    }
  }
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(L.tableCenterX, L.floorY, L.tableCenterZ);
  // No shadows on the floor: the slab casts none, so the tray and walls would print a stray dark patch under the table
  floor.receiveShadow = false;
  arenaGroup.add(floor);

  // ---- Hand-held tray (Padėklas). Group origin = top of the leather pad (the shaker's floor) ----
  const trayGroup = new THREE.Group();
  const trayRestPos = new THREE.Vector3(L.trayCenterX, L.trayFloorY, L.trayCenterZ);
  trayGroup.position.copy(trayRestPos);

  const wt = L.trayWallThickness;
  const ohx = L.trayHalfWidth + wt;
  const ohz = L.trayHalfDepth + wt;
  const baseH = L.trayFloorY;
  const trayBase = new THREE.Mesh(new THREE.BoxGeometry(ohx * 2, baseH, ohz * 2), ashWoodMat);
  trayBase.position.set(0, -baseH * 0.5, 0);
  trayBase.castShadow = true;
  trayBase.receiveShadow = true;
  trayGroup.add(trayBase);

  const pad = new THREE.Mesh(new THREE.PlaneGeometry(L.trayHalfWidth * 2, L.trayHalfDepth * 2), leatherMat);
  pad.rotation.x = -Math.PI / 2;
  pad.position.y = 0.003;
  pad.receiveShadow = true;
  trayGroup.add(pad);

  const wallH = L.trayWallTopY - L.trayFloorY;
  const sideGeom = new THREE.BoxGeometry(wt, wallH, ohz * 2);
  const endGeom = new THREE.BoxGeometry(L.trayHalfWidth * 2, wallH, wt);
  for (const side of [-1, 1]) {
    const s = new THREE.Mesh(sideGeom, ashWoodMat);
    s.position.set(side * (L.trayHalfWidth + wt * 0.5), wallH * 0.5, 0);
    s.castShadow = true;
    s.receiveShadow = true;
    trayGroup.add(s);
    const e = new THREE.Mesh(endGeom, ashWoodMat);
    e.position.set(0, wallH * 0.5, side * (L.trayHalfDepth + wt * 0.5));
    e.castShadow = true;
    e.receiveShadow = true;
    trayGroup.add(e);
  }
  // Bronze carrying handles on the short sides
  const handleGeom = new THREE.TorusGeometry(0.3, 0.055, 10, 18, Math.PI);
  for (const side of [-1, 1]) {
    const handle = new THREE.Mesh(handleGeom, bronzeMat);
    handle.rotation.y = Math.PI / 2;
    handle.position.set(side * ohx, wallH + 0.01, 0);
    trayGroup.add(handle);
  }

  const applyTextures = (): void => {
    for (const t of ownedTextures) t.dispose();
    ownedTextures.length = 0;
    maps = buildTableMaps();
    const leather = createElkLeatherTextures(currentMode);
    const normals = useNormalMaps();
    tableTopMat.map = maps.map;
    tableTopMat.normalMap = normals ? maps.normalMap : null;
    ashWoodMat.map = maps.trayMap;
    ashWoodMat.normalMap = normals ? maps.trayNormal : null;
    ashWoodMat.color.set(currentTheme === 'light' ? '#d9bc9c' : '#ad8462');
    tableSideMat.color.set(currentTheme === 'light' ? '#6b4a30' : '#2a1b11');
    floorMat.color.set(currentTheme === 'light' ? '#a8977c' : '#16100c');
    leatherMat.map = leather.map;
    leatherMat.normalMap = normals ? leather.normalMap : null;
    for (const m of [tableTopMat, ashWoodMat, leatherMat]) m.needsUpdate = true;
  };

  return {
    arenaGroup,
    staging: { group: trayGroup, restPos: trayRestPos },
    setTheme(theme) {
      if (currentTheme === theme) return;
      currentTheme = theme;
      applyTextures();
    },
    setGraphicsMode(mode) {
      if (currentMode === mode) return;
      currentMode = mode;
      applyTextures();
    },
    dispose() {
      // Only the tiled clones are ours; three.js keeps the shared image alive for the cached originals
      for (const t of ownedTextures) t.dispose();
      ownedTextures.length = 0;
      disposeObjectTree(arenaGroup);
      disposeObjectTree(trayGroup);
    },
  };
}
