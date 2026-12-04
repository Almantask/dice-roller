import * as THREE from 'three';
import type { GraphicsMode, ThemeMode } from '../types';
import { setMaxTextureAnisotropy } from './proceduralTextures';
import type { CameraPose, RollingStage, StageVisuals } from '../stages/stageTypes';

export type CameraPreset = 'angled' | 'closeup' | 'overhead';

export class SceneManager {
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly renderer: THREE.WebGLRenderer;
  public stageVisuals: StageVisuals;
  public readonly diceLayer = new THREE.Group();

  private hemiLight: THREE.HemisphereLight;
  private keySpot: THREE.DirectionalLight;
  private mistRim: THREE.DirectionalLight;
  private hearthLight: THREE.PointLight;
  private candleFillLight: THREE.PointLight;
  private emberParticles: THREE.Points;
  private emberArray: Float32Array;
  private baseTargetPos = new THREE.Vector3(); // Set from the stage camera rig
  private cameraTargetLookAt = new THREE.Vector3();
  private currentLookAt = new THREE.Vector3();
  private zoomFactor = 1.0;
  private focusOverride: THREE.Vector3 | null = null;
  private followFocusY: number | null = null;
  private preset: CameraPreset = 'angled';
  private themeMode: ThemeMode = 'dark';
  private graphicsMode: GraphicsMode = 'visuals';
  private elapsed = 0;
  private flashIntensity = 0;
  private flashLight: THREE.PointLight;
  private envRTDark: THREE.WebGLRenderTarget | null = null;
  private envRTLight: THREE.WebGLRenderTarget | null = null;

  // On-demand shadow & idle-frame dirty tracking
  private shadowsDirty = true;
  private sceneDirty = true;

  // Scratch vectors to avoid per-frame GC allocations
  private readonly tempLookAt = new THREE.Vector3();
  private readonly tempOffset = new THREE.Vector3();
  private readonly tempDesiredCamPos = new THREE.Vector3();

  constructor(
    container: HTMLElement,
    private stage: RollingStage,
    initialTheme: ThemeMode = 'dark',
    initialMode: GraphicsMode = 'visuals'
  ) {
    this.themeMode = initialTheme;
    this.graphicsMode = initialMode;

    const { pos: startPos, lookAt: startLook } = stage.camera.angled;
    this.baseTargetPos.set(startPos.x, startPos.y, startPos.z);
    this.cameraTargetLookAt.set(startLook.x, startLook.y, startLook.z);
    this.currentLookAt.copy(this.cameraTargetLookAt);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#0c0907');
    this.scene.fog = new THREE.FogExp2('#0c0907', 0.018);

    this.camera = new THREE.PerspectiveCamera(
      44,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.15,
      65
    );
    this.camera.position.copy(this.baseTargetPos);
    this.camera.lookAt(this.currentLookAt);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    setMaxTextureAnisotropy(this.renderer.capabilities.getMaxAnisotropy());
    this.renderer.setPixelRatio(this.computeTargetPixelRatio(initialMode));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.autoUpdate = false; // On-demand shadow updates (0ms cost when settled!)
    this.renderer.shadowMap.type =
      initialMode === 'performance' ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    container.appendChild(this.renderer.domElement);

    this.hemiLight = new THREE.HemisphereLight(0xffe7c4, 0x1b222c, 0.42);
    this.scene.add(this.hemiLight);

    const shadowRes = initialMode === 'performance' ? 1024 : 2048;
    this.keySpot = new THREE.DirectionalLight(0xffe2b8, 2.25);
    this.keySpot.position.set(-4.8, 11.8, 4.8);
    this.keySpot.castShadow = true;
    this.keySpot.shadow.mapSize.set(shadowRes, shadowRes);
    this.keySpot.shadow.camera.near = 3.0;
    this.keySpot.shadow.camera.far = 24.0;
    this.keySpot.shadow.camera.left = -7.6;
    this.keySpot.shadow.camera.right = 8.8;
    this.keySpot.shadow.camera.top = 5.6;
    this.keySpot.shadow.camera.bottom = -5.6;
    this.keySpot.shadow.bias = -0.00022;
    this.keySpot.shadow.normalBias = 0.018;
    this.scene.add(this.keySpot);

    this.hearthLight = new THREE.PointLight(0xff8c2b, 18, 22, 1.5);
    this.hearthLight.position.set(-6.2, 3.4, -3.2);
    this.scene.add(this.hearthLight);

    this.candleFillLight = new THREE.PointLight(0xffcb80, 7.5, 16, 1.6);
    this.candleFillLight.position.set(7.4, 3.8, -2.8);
    this.scene.add(this.candleFillLight);

    this.mistRim = new THREE.DirectionalLight(0x88b0d8, 0.78);
    this.mistRim.position.set(8.5, 5.5, -6.2);
    this.scene.add(this.mistRim);

    this.flashLight = new THREE.PointLight(0xffc14d, 0, 18, 1.4);
    this.flashLight.position.set(stage.restRegion.centerX, 4.2, stage.restRegion.centerZ);
    this.scene.add(this.flashLight);

    this.stageVisuals = stage.buildVisuals(initialTheme, initialMode);
    this.scene.add(this.stageVisuals.arenaGroup);
    this.scene.add(this.stageVisuals.staging.group);
    this.scene.add(this.diceLayer);

    const { points, positions } = this.createEmberMotes();
    this.emberParticles = points;
    this.emberArray = positions;
    this.scene.add(this.emberParticles);

    // Apply initial theme & graphics mode lighting/environment
    this.applyLightingAndEnvironment();

    this.renderer.domElement.addEventListener('wheel', this.handleCanvasWheel, { passive: false });
    window.addEventListener('resize', this.handleResize);
    this.handleResize();
  }

  private computeTargetPixelRatio(mode: GraphicsMode): number {
    const dpr = window.devicePixelRatio || 1;
    return mode === 'performance' ? Math.min(dpr, 1) : Math.min(dpr, 2);
  }

  private buildHdrEnvironment(theme: ThemeMode): THREE.WebGLRenderTarget {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    pmrem.compileEquirectangularShader();

    const envScene = new THREE.Scene();
    const disposables: (THREE.BufferGeometry | THREE.Material)[] = [];

    const domeColor =
      theme === 'light'
        ? new THREE.Color(0.62, 0.68, 0.74)
        : new THREE.Color(0.035, 0.024, 0.018);

    const domeGeom = new THREE.SphereGeometry(20, 24, 16);
    const domeMat = new THREE.MeshBasicMaterial({
      color: domeColor,
      side: THREE.BackSide,
      toneMapped: false,
    });
    disposables.push(domeGeom, domeMat);
    envScene.add(new THREE.Mesh(domeGeom, domeMat));

    const addHdrPanel = (
      w: number,
      h: number,
      pos: [number, number, number],
      rgb: [number, number, number]
    ) => {
      const geom = new THREE.PlaneGeometry(w, h);
      const mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(rgb[0], rgb[1], rgb[2]),
        side: THREE.DoubleSide,
        toneMapped: false,
      });
      disposables.push(geom, mat);
      const mesh = new THREE.Mesh(geom, mat);
      mesh.position.set(pos[0], pos[1], pos[2]);
      mesh.lookAt(0, 0, 0);
      envScene.add(mesh);
    };

    if (theme === 'light') {
      addHdrPanel(7.5, 5.5, [-6.5, 11.0, 5.0], [8.5, 7.8, 6.4]);
      addHdrPanel(12.0, 10.0, [1.5, 12.5, -2.0], [3.2, 3.5, 3.8]);
      addHdrPanel(8.0, 5.5, [9.5, 6.5, -5.5], [2.6, 3.1, 3.6]);
      addHdrPanel(18.0, 18.0, [0, -8.0, 0], [0.68, 0.54, 0.38]);
    } else {
      addHdrPanel(6.5, 4.5, [-6.5, 9.5, 5.0], [7.2, 4.8, 2.4]);
      addHdrPanel(5.5, 3.5, [-9.5, 3.2, -4.0], [8.5, 3.6, 1.1]);
      addHdrPanel(10.0, 8.0, [0.5, 12.0, -1.0], [1.6, 1.25, 0.9]);
      addHdrPanel(6.5, 4.8, [9.5, 6.5, -5.5], [1.9, 2.8, 4.2]);
      addHdrPanel(3.2, 2.4, [7.0, 4.5, 6.5], [3.8, 2.5, 1.3]);
      addHdrPanel(18.0, 18.0, [0, -8.0, 0], [0.22, 0.13, 0.07]);
    }

    const rt = pmrem.fromScene(envScene, 0.032);
    pmrem.dispose();
    for (const d of disposables) d.dispose();
    return rt;
  }

  private applyLightingAndEnvironment(): void {
    const mode = this.themeMode;
    const isPerf = this.graphicsMode === 'performance';
    const pMat = this.emberParticles.material as THREE.PointsMaterial;

    this.emberParticles.visible = !isPerf;
    // In Performance mode, disable auxiliary point/rim lights and fold their fill into hemi + key!
    this.hearthLight.visible = !isPerf;
    this.candleFillLight.visible = !isPerf;
    this.mistRim.visible = !isPerf;

    if (mode === 'light') {
      if (!this.envRTLight) {
        this.envRTLight = this.buildHdrEnvironment('light');
      }
      this.scene.background = new THREE.Color('#dbd0bc');
      this.scene.fog = isPerf ? null : new THREE.FogExp2('#dbd0bc', 0.012);
      this.scene.environment = this.envRTLight.texture;
      this.scene.environmentIntensity = isPerf ? 1.05 : 0.95;
      this.renderer.toneMappingExposure = 1.0;

      this.hemiLight.color.setHex(0xfffaf0);
      this.hemiLight.groundColor.setHex(0x8a7962);
      this.hemiLight.intensity = isPerf ? 1.15 : 0.95;

      this.keySpot.color.setHex(0xfff4de);
      this.keySpot.intensity = isPerf ? 2.85 : 2.65;

      this.mistRim.color.setHex(0xd6e6f5);
      this.mistRim.intensity = 0.9;

      pMat.color.setHex(0xfff3c4);
      pMat.opacity = 0.28;
      pMat.blending = THREE.NormalBlending;
    } else {
      if (!this.envRTDark) {
        this.envRTDark = this.buildHdrEnvironment('dark');
      }
      this.scene.background = new THREE.Color('#0c0907');
      this.scene.fog = isPerf ? null : new THREE.FogExp2('#0c0907', 0.018);
      this.scene.environment = this.envRTDark.texture;
      this.scene.environmentIntensity = isPerf ? 1.25 : 1.15;
      this.renderer.toneMappingExposure = 1.08;

      this.hemiLight.color.setHex(0xffe7c4);
      this.hemiLight.groundColor.setHex(0x28211b);
      this.hemiLight.intensity = isPerf ? 0.72 : 0.42;

      this.keySpot.color.setHex(0xffddb0);
      this.keySpot.intensity = isPerf ? 2.65 : 2.25;

      this.mistRim.color.setHex(0x88b0d8);
      this.mistRim.intensity = 0.78;

      pMat.color.setHex(0xf4a442);
      pMat.opacity = 0.36;
      pMat.blending = THREE.AdditiveBlending;
    }
    pMat.needsUpdate = true;
    this.markSceneDirty();
    this.markShadowsDirty();
  }

  public setThemeMode(mode: ThemeMode): void {
    this.themeMode = mode;
    this.stageVisuals.setTheme(mode);
    this.applyLightingAndEnvironment();
  }

  public getThemeMode(): ThemeMode {
    return this.themeMode;
  }

  public setGraphicsMode(mode: GraphicsMode): void {
    if (this.graphicsMode === mode) return;
    this.graphicsMode = mode;

    // 1. Update DPR & viewport size
    this.renderer.setPixelRatio(this.computeTargetPixelRatio(mode));
    this.renderer.setSize(window.innerWidth, window.innerHeight);

    // 2. Update shadow map resolution & filter type cleanly
    const targetShadowRes = mode === 'performance' ? 1024 : 2048;
    const targetShadowType = mode === 'performance' ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    const shadowTypeChanged = this.renderer.shadowMap.type !== targetShadowType;

    if (this.keySpot.shadow.mapSize.x !== targetShadowRes) {
      if (this.keySpot.shadow.map) {
        this.keySpot.shadow.map.dispose();
        this.keySpot.shadow.map = null;
      }
      this.keySpot.shadow.mapSize.set(targetShadowRes, targetShadowRes);
      this.keySpot.shadow.needsUpdate = true;
    }

    if (shadowTypeChanged) {
      this.renderer.shadowMap.type = targetShadowType;
      // Ensure existing scene materials recompile for the new shadow filter & light count
      this.scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.material) {
          if (Array.isArray(mesh.material)) {
            for (const m of mesh.material) m.needsUpdate = true;
          } else {
            mesh.material.needsUpdate = true;
          }
        }
      });
    }

    // 3. Swap table/mat/leather textures & lighting rig
    this.stageVisuals.setGraphicsMode(mode);
    this.applyLightingAndEnvironment();
  }

  /**
   * Swaps in another rolling stage: disposes the old stage and staging visuals, builds the new
   * ones in the current theme and graphics mode, and resets the camera to the stage's default view.
   */
  public setStage(stage: RollingStage): void {
    if (stage === this.stage) return;
    const old = this.stageVisuals;
    this.scene.remove(old.arenaGroup, old.staging.group);
    old.dispose();

    this.stage = stage;
    this.stageVisuals = stage.buildVisuals(this.themeMode, this.graphicsMode);
    this.scene.add(this.stageVisuals.arenaGroup, this.stageVisuals.staging.group);
    this.flashLight.position.set(stage.restRegion.centerX, 4.2, stage.restRegion.centerZ);

    this.focusOverride = null;
    this.followFocusY = null;
    this.setCameraPreset('angled');
    this.markShadowsDirty();
  }

  public getCameraPreset(): CameraPreset {
    return this.preset;
  }

  public getGraphicsMode(): GraphicsMode {
    return this.graphicsMode;
  }

  public markShadowsDirty(): void {
    this.shadowsDirty = true;
    this.sceneDirty = true;
  }

  public markSceneDirty(): void {
    this.sceneDirty = true;
  }

  private createEmberMotes(): { points: THREE.Points; positions: Float32Array } {
    const count = 48;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.4) * 16;
      pos[i * 3 + 1] = 0.4 + Math.random() * 5.5;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 10;
    }
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xf4a442,
      size: 0.05,
      transparent: true,
      opacity: 0.36,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    return { points: new THREE.Points(geom, mat), positions: pos };
  }

  public setDiceFocusTarget(worldTarget: THREE.Vector3 | null): void {
    this.focusOverride = worldTarget ? worldTarget.clone() : null;
    this.markSceneDirty();
  }

  /**
   * Height the follow camera tracks (the falling or settled dice), or null for the stage's fixed
   * framing. Ignored by stages without a follow rig and by the close-up view.
   */
  public setFollowFocusY(y: number | null): void {
    if (!this.stage.camera.follow) return;
    if (this.followFocusY === y) return;
    this.followFocusY = y;
    this.markSceneDirty();
  }

  public setCameraPreset(preset: CameraPreset): void {
    this.preset = preset;
    this.zoomFactor = preset === 'closeup' ? 0.48 : 1.0;
    this.updateCameraFraming();
    this.markSceneDirty();
  }

  public cycleCameraPreset(): CameraPreset {
    const next: CameraPreset =
      this.preset === 'angled' ? 'closeup' : this.preset === 'closeup' ? 'overhead' : 'angled';
    this.setCameraPreset(next);
    return next;
  }

  private handleCanvasWheel = (ev: WheelEvent): void => {
    ev.preventDefault();
    const delta = ev.deltaY > 0 ? 0.08 : -0.08;
    this.zoomFactor = THREE.MathUtils.clamp(this.zoomFactor + delta, 0.36, 1.22);
    this.markSceneDirty();
  };

  private updateCameraFraming(): void {
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    const zoomPullback = aspect < 1.35 ? (1.35 - aspect) * 6.5 : 0;

    const rig = this.stage.camera;
    if (this.preset === 'closeup') {
      const fx = this.focusOverride ? this.focusOverride.x : rig.closeup.defaultFocus.x;
      const fz = this.focusOverride ? this.focusOverride.z : rig.closeup.defaultFocus.z;
      const o = rig.closeup.offset;
      this.baseTargetPos.set(fx + o.x, o.y, fz + o.z);
      this.cameraTargetLookAt.set(fx, rig.closeup.lookAtY, fz);
    } else {
      this.applyCameraPose(this.preset === 'overhead' ? rig.overhead : rig.angled, zoomPullback);
    }
  }

  private applyCameraPose(pose: CameraPose, zoomPullback: number): void {
    this.baseTargetPos.set(
      pose.pos.x + pose.pullback.x * zoomPullback,
      pose.pos.y + pose.pullback.y * zoomPullback,
      pose.pos.z + pose.pullback.z * zoomPullback
    );
    this.cameraTargetLookAt.set(pose.lookAt.x, pose.lookAt.y, pose.lookAt.z);
  }

  public triggerCriticalFlash(kind: 'nat20' | 'nat1'): void {
    if (kind === 'nat20') {
      this.flashLight.color.setHex(0xffb838);
      this.flashIntensity = 36;
    } else {
      this.flashLight.color.setHex(0x5b82b8);
      this.flashIntensity = 22;
    }
    this.markSceneDirty();
  }

  public updateAndRender(dtSec: number, hasExternalMotion = false): boolean {
    this.elapsed += dtSec;

    if (this.preset === 'closeup') {
      this.updateCameraFraming();
    }

    if (this.zoomFactor < 0.78 && this.focusOverride) {
      this.tempLookAt.copy(this.cameraTargetLookAt).lerp(this.focusOverride, 1 - this.zoomFactor / 0.78);
    } else {
      this.tempLookAt.copy(this.cameraTargetLookAt);
    }

    this.tempOffset
      .copy(this.baseTargetPos)
      .sub(this.cameraTargetLookAt)
      .multiplyScalar(this.zoomFactor);
    this.tempDesiredCamPos.copy(this.tempLookAt).add(this.tempOffset);

    const follow = this.stage.camera.follow;
    if (follow && this.followFocusY !== null && this.preset !== 'closeup') {
      // Raise or lower the whole view towards the dice, keeping its angle
      const dy = (this.followFocusY - this.cameraTargetLookAt.y) * follow.weight;
      this.tempLookAt.y += dy;
      this.tempDesiredCamPos.y += dy;
    }
    if (this.tempDesiredCamPos.y < 1.85) this.tempDesiredCamPos.y = 1.85;

    const camDistSq = this.camera.position.distanceToSquared(this.tempDesiredCamPos);
    const lookDistSq = this.currentLookAt.distanceToSquared(this.tempLookAt);
    const cameraMoving = camDistSq > 1e-6 || lookDistSq > 1e-6;

    if (cameraMoving) {
      const alpha = Math.min(1, dtSec * 7.5);
      this.camera.position.lerp(this.tempDesiredCamPos, alpha);
      this.currentLookAt.lerp(this.tempLookAt, alpha);
      this.camera.lookAt(this.currentLookAt);
    }

    let flashActive = false;
    if (this.flashIntensity > 0.05) {
      this.flashIntensity *= Math.pow(0.08, dtSec);
      this.flashLight.intensity = this.flashIntensity;
      flashActive = true;
    } else if (this.flashLight.intensity !== 0) {
      this.flashIntensity = 0;
      this.flashLight.intensity = 0;
      this.sceneDirty = true;
    }

    const isPerf = this.graphicsMode === 'performance';

    if (!isPerf) {
      // Best Visuals: cozy hearth flicker & rising golden ember motes
      if (this.themeMode === 'dark') {
        const flicker =
          Math.sin(this.elapsed * 5.7) * 1.1 +
          Math.sin(this.elapsed * 13.3) * 0.55 +
          Math.cos(this.elapsed * 2.3) * 0.75;
        this.hearthLight.intensity = 17.5 + flicker;
        this.candleFillLight.intensity = 7.4 - flicker * 0.25;
      } else {
        this.hearthLight.intensity = 4.5;
        this.candleFillLight.intensity = 3.5;
      }

      const arr = this.emberArray;
      const dy = dtSec * 0.2;
      const dxScale = dtSec * 0.07;
      const t = this.elapsed * 0.9;
      for (let i = 0, idx = 0; idx < arr.length; i++, idx += 3) {
        let y = arr[idx + 1]! + dy;
        if (y > 6.0) y = 0.35;
        arr[idx] = arr[idx]! + Math.sin(t + i) * dxScale;
        arr[idx + 1] = y;
      }
      (this.emberParticles.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    } else {
      // Performance Mode: true on-demand rendering (0% GPU usage when idle!)
      if (!hasExternalMotion && !cameraMoving && !flashActive && !this.sceneDirty && !this.shadowsDirty) {
        return false;
      }
    }

    // Only re-rasterize shadow map when scene geometry/transforms actually changed!
    if (this.shadowsDirty) {
      this.renderer.shadowMap.needsUpdate = true;
      this.shadowsDirty = false;
    }

    this.sceneDirty = false;
    this.renderer.render(this.scene, this.camera);
    return true;
  }

  private handleResize = (): void => {
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.updateCameraFraming();
    this.markSceneDirty();
  };
}
