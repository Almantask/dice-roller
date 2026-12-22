import * as THREE from 'three';
import type { GraphicsMode, ThemeMode } from '../types';
import { setMaxTextureAnisotropy } from './proceduralTextures';
import type { CameraPose, RollingStage, StageVisuals } from '../stages/stageTypes';

export type CameraPreset = 'angled' | 'closeup' | 'overhead';

/** Vertical field of view in landscape. */
const BASE_FOV_DEG = 44;
/** Below this width/height ratio the field of view widens to keep the stage in frame. */
const PORTRAIT_FOV_REF_ASPECT = 0.9;
const MAX_PORTRAIT_FOV_DEG = 76;
/**
 * On a portrait phone the angled view of a fixed-camera stage moves this far towards the overhead
 * one (0..1) and this much closer, so the stage fills more of the tall screen instead of leaving
 * empty sky above it. The edges of a wide stage may be cropped a little.
 */
const PORTRAIT_LIFT = 0.7;
const PORTRAIT_CLOSER = 0.97;

/** Closest the camera gets to what it looks at: near enough for one die face to fill the screen. */
const MIN_CAMERA_DISTANCE = 0.95;
/** Furthest zoom-out, as a multiple of the stage's own camera distance. */
const MAX_ZOOM_FACTOR = 1.22;
/** Below this zoom the view starts homing in on the die nearest the zoom point; fully by DIE_FOCUS_FULL_ZOOM. */
const DIE_FOCUS_START_ZOOM = 0.78;
const DIE_FOCUS_FULL_ZOOM = 0.3;
/** Camera polar angle limits (radians from straight down): never quite overhead, never below the table. */
const MIN_POLAR = 0.06;
const MAX_POLAR = 1.42;

/** Finds the die nearest `near` and writes its centre into `out`; false when there is none. */
export type DieFocusPicker = (near: THREE.Vector3, out: THREE.Vector3) => boolean;

export class SceneManager {
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  private viewInsetTop = 0;
  private viewInsetBottom = 0;
  /** Insets the view is easing towards (the HUD hides during a roll and comes back after). */
  private targetInsetTop = 0;
  private targetInsetBottom = 0;
  private insetsInitialised = false;
  public readonly renderer: THREE.WebGLRenderer;
  public stageVisuals: StageVisuals;
  public readonly diceLayer = new THREE.Group();

  private hemiLight: THREE.HemisphereLight;
  private keySpot: THREE.DirectionalLight;
  private mistRim: THREE.DirectionalLight;
  private hearthLight: THREE.PointLight;
  private candleFillLight: THREE.PointLight;
  private baseTargetPos = new THREE.Vector3(); // Set from the stage camera rig
  private cameraTargetLookAt = new THREE.Vector3();
  private currentLookAt = new THREE.Vector3();
  private zoomFactor = 1.0;
  /** User orbit on top of the stage's camera angle: azimuth and polar offsets in radians. */
  private orbitYaw = 0;
  private orbitPitch = 0;
  /** Distance of the unzoomed camera from its look-at point, from the last frame. */
  private baseCameraDistance = 12;
  /** World point the user last zoomed towards; deep zoom homes in on the die nearest it. */
  private zoomAnchor: THREE.Vector3 | null = null;
  private dieFocusPicker: DieFocusPicker | null = null;
  private focusOverride: THREE.Vector3 | null = null;
  private followFocusY: number | null = null;
  /** Dice the frame-all camera keeps in view (null: the stage's fixed framing). */
  private frameBoundsMin = new THREE.Vector3();
  private frameBoundsMax = new THREE.Vector3();
  private hasFrameBounds = false;
  /** Smoothed frame-all target, so the camera glides instead of tracking every bounce. */
  private frameCenter = new THREE.Vector3();
  private frameDistance = 0;
  private frameSmoothedValid = false;
  private preset: CameraPreset = 'angled';
  private themeMode: ThemeMode = 'dark';
  private graphicsMode: GraphicsMode = 'visuals';
  private elapsed = 0;
  private envRTDark: THREE.WebGLRenderTarget | null = null;
  private envRTLight: THREE.WebGLRenderTarget | null = null;

  // On-demand shadow & idle-frame dirty tracking
  private shadowsDirty = true;
  private sceneDirty = true;

  // Scratch vectors to avoid per-frame GC allocations
  private readonly tempLookAt = new THREE.Vector3();
  private readonly tempOffset = new THREE.Vector3();
  private readonly tempDesiredCamPos = new THREE.Vector3();
  private readonly tempSpherical = new THREE.Spherical();
  private readonly tempFocus = new THREE.Vector3();
  private readonly tempNdc = new THREE.Vector2();
  private readonly zoomRaycaster = new THREE.Raycaster();
  private readonly tablePlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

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
    this.scene.fog = new THREE.FogExp2('#0c0907', 0.018 * (stage.camera.fogScale ?? 1));

    this.camera = new THREE.PerspectiveCamera(
      BASE_FOV_DEG,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.15,
      stage.camera.far ?? 65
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
    // Performance mode renders no shadow maps at all
    this.renderer.shadowMap.enabled = initialMode !== 'performance';
    this.renderer.shadowMap.autoUpdate = false; // On-demand shadow updates (0ms cost when settled!)
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    container.appendChild(this.renderer.domElement);

    this.hemiLight = new THREE.HemisphereLight(0xffe7c4, 0x1b222c, 0.42);
    this.scene.add(this.hemiLight);

    this.keySpot = new THREE.DirectionalLight(0xffe2b8, 2.25);
    this.keySpot.position.set(-4.8, 11.8, 4.8);
    this.keySpot.castShadow = initialMode !== 'performance';
    this.keySpot.shadow.mapSize.set(2048, 2048);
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

    this.stageVisuals = stage.buildVisuals(initialTheme, initialMode);
    this.scene.add(this.stageVisuals.arenaGroup);
    this.scene.add(this.stageVisuals.staging.group);
    this.scene.add(this.diceLayer);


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
    // In Performance mode, disable auxiliary point/rim lights and fold their fill into hemi + key!
    this.hearthLight.visible = !isPerf;
    this.candleFillLight.visible = !isPerf;
    this.mistRim.visible = !isPerf;

    if (mode === 'light') {
      if (!this.envRTLight) {
        this.envRTLight = this.buildHdrEnvironment('light');
      }
      this.scene.background = new THREE.Color('#dbd0bc');
      this.scene.fog = isPerf ? null : new THREE.FogExp2('#dbd0bc', 0.012 * (this.stage.camera.fogScale ?? 1));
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
    } else {
      if (!this.envRTDark) {
        this.envRTDark = this.buildHdrEnvironment('dark');
      }
      this.scene.background = new THREE.Color('#0c0907');
      this.scene.fog = isPerf ? null : new THREE.FogExp2('#0c0907', 0.018 * (this.stage.camera.fogScale ?? 1));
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
    }
    const k = this.stage.camera.lightScale ?? 1;
    if (k !== 1) {
      this.hemiLight.intensity *= k;
      this.keySpot.intensity *= k;
      this.mistRim.intensity *= k;
      this.scene.environmentIntensity *= k;
    }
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

    // 2. Turn shadows off entirely in Performance mode (and back on in Best Visuals)
    const shadowsOn = mode !== 'performance';
    if (this.renderer.shadowMap.enabled !== shadowsOn) {
      this.renderer.shadowMap.enabled = shadowsOn;
      this.keySpot.castShadow = shadowsOn;
      if (!shadowsOn && this.keySpot.shadow.map) {
        // Free the shadow render target's GPU memory; three.js rebuilds it when shadows return
        this.keySpot.shadow.map.dispose();
        this.keySpot.shadow.map = null;
      }
      // Shadow sampling is baked into each shader program: recompile every material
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

    const oldFogScale = this.stage.camera.fogScale ?? 1;
    const oldLightScale = this.stage.camera.lightScale ?? 1;
    this.stage = stage;
    if (this.scene.fog instanceof THREE.FogExp2) this.scene.fog.density *= (stage.camera.fogScale ?? 1) / oldFogScale;
    if ((stage.camera.lightScale ?? 1) !== oldLightScale) this.applyLightingAndEnvironment();
    this.camera.far = stage.camera.far ?? 65;
    this.camera.updateProjectionMatrix();
    this.stageVisuals = stage.buildVisuals(this.themeMode, this.graphicsMode);
    this.scene.add(this.stageVisuals.arenaGroup, this.stageVisuals.staging.group);

    this.focusOverride = null;
    this.followFocusY = null;
    this.hasFrameBounds = false;
    this.frameSmoothedValid = false;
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
    const wasStarting = this.isPortraitStart();
    this.followFocusY = y;
    if (this.isPortraitStart() !== wasStarting) this.updateCameraFraming();
    this.markSceneDirty();
  }

  /**
   * World box around the dice the frame-all camera must keep in view, or null to return to the
   * stage's fixed framing. Ignored by stages without a frame-all rig and by the close-up view.
   */
  public setFrameBounds(min: THREE.Vector3 | null, max?: THREE.Vector3): void {
    if (!this.stage.camera.frameAll) return;
    if (!min || !max) {
      if (!this.hasFrameBounds) return;
      this.hasFrameBounds = false;
      this.frameSmoothedValid = false;
    } else {
      // Unchanged bounds (settled dice) must not keep an idle Performance-mode scene re-rendering
      if (this.hasFrameBounds && this.frameBoundsMin.equals(min) && this.frameBoundsMax.equals(max)) return;
      this.frameBoundsMin.copy(min);
      this.frameBoundsMax.copy(max);
      this.hasFrameBounds = true;
    }
    this.markSceneDirty();
  }

  /** Distance at which a sphere of `radius` fits the visible part of the screen. */
  private distanceToFit(radius: number): number {
    const h = Math.max(1, window.innerHeight);
    const usable = Math.max(0.35, (h - this.viewInsetTop - this.viewInsetBottom) / h);
    const halfV = Math.atan(Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * usable);
    const halfH = Math.atan(Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * this.camera.aspect);
    return radius / Math.sin(Math.min(halfV, halfH));
  }

  /** Frame-all camera target into tempLookAt / tempDesiredCamPos. False when not framing. */
  private computeFrameAllTarget(dtSec: number): boolean {
    const rig = this.stage.camera.frameAll;
    if (!rig || !this.hasFrameBounds || this.preset === 'closeup') return false;

    const min = this.frameBoundsMin;
    const max = this.frameBoundsMax;
    this.tempLookAt.addVectors(min, max).multiplyScalar(0.5);
    const radius = min.distanceTo(max) * 0.5 + rig.padding;
    const dist = THREE.MathUtils.clamp(this.distanceToFit(radius), rig.minDistance, rig.maxDistance);

    if (!this.frameSmoothedValid) {
      // Start from where the camera is looking now, so the first frame does not jump
      this.frameCenter.copy(this.currentLookAt);
      this.frameDistance = this.camera.position.distanceTo(this.currentLookAt);
      this.frameSmoothedValid = true;
    }
    const a = Math.min(1, dtSec * 4.0);
    this.frameCenter.lerp(this.tempLookAt, a);
    this.frameDistance += (dist - this.frameDistance) * a;

    const d = this.preset === 'overhead' ? rig.overheadDir : rig.angledDir;
    this.tempOffset.set(d.x, d.y, d.z).normalize().multiplyScalar(this.frameDistance); // Zoom applies later
    this.tempLookAt.copy(this.frameCenter);
    this.tempDesiredCamPos.copy(this.frameCenter).add(this.tempOffset);
    return true;
  }

  /** Picks the camera preset and resets the user's zoom and orbit to it. */
  public setCameraPreset(preset: CameraPreset): void {
    this.preset = preset;
    this.zoomFactor = preset === 'closeup' ? 0.48 : 1.0;
    this.orbitYaw = 0;
    this.orbitPitch = 0;
    this.zoomAnchor = null;
    this.updateCameraFraming();
    this.markSceneDirty();
  }

  public cycleCameraPreset(): CameraPreset {
    const next: CameraPreset =
      this.preset === 'angled' ? 'closeup' : this.preset === 'closeup' ? 'overhead' : 'angled';
    this.setCameraPreset(next);
    return next;
  }

  /** Lets deep zoom find the die nearest the point the user zooms towards. */
  public setDieFocusPicker(picker: DieFocusPicker | null): void {
    this.dieFocusPicker = picker;
  }

  /**
   * Zooms the camera in (negative delta) or out (positive delta). Steps scale the distance, so
   * each step feels the same from the whole table down to a single die face. When a screen point
   * is given, deep zoom homes in on the die nearest it.
   */
  public zoomBy(delta: number, clientX?: number, clientY?: number): void {
    const minFactor = Math.min(0.5, MIN_CAMERA_DISTANCE / Math.max(0.01, this.baseCameraDistance));
    this.zoomFactor = THREE.MathUtils.clamp(this.zoomFactor * Math.exp(delta * 1.6), minFactor, MAX_ZOOM_FACTOR);
    if (delta < 0 && clientX !== undefined && clientY !== undefined) {
      const anchor = this.screenPointOnTable(clientX, clientY);
      if (anchor) this.zoomAnchor = (this.zoomAnchor ?? new THREE.Vector3()).copy(anchor);
    }
    if (this.zoomFactor >= DIE_FOCUS_START_ZOOM) this.zoomAnchor = null;
    this.markSceneDirty();
  }

  /**
   * A roll is starting: if the user had zoomed in on a single die, pull back so every rolling die
   * is in view. The user's orbit is kept.
   */
  public focusOnRoll(): void {
    if (this.zoomFactor >= DIE_FOCUS_START_ZOOM) return;
    this.zoomFactor = 1.0;
    this.zoomAnchor = null;
    this.markSceneDirty();
  }

  /** Orbits the camera around what it looks at: yaw turns around the vertical, pitch tilts. */
  public orbitBy(yawRad: number, pitchRad: number): void {
    this.orbitYaw = (this.orbitYaw + yawRad) % (Math.PI * 2);
    this.orbitPitch = THREE.MathUtils.clamp(this.orbitPitch + pitchRad, -Math.PI, Math.PI);
    this.markSceneDirty();
  }

  /** Where a screen point's ray meets the table plane, or null. */
  private screenPointOnTable(clientX: number, clientY: number): THREE.Vector3 | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.tempNdc.set(
      ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
      -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1
    );
    this.zoomRaycaster.setFromCamera(this.tempNdc, this.camera);
    return this.zoomRaycaster.ray.intersectPlane(this.tablePlane, this.tempFocus);
  }

  private handleCanvasWheel = (ev: WheelEvent): void => {
    ev.preventDefault();
    // A mouse notch is about 100 px of deltaY; trackpads send many small deltas
    const px = ev.deltaMode === 1 ? ev.deltaY * 33 : ev.deltaY;
    this.zoomBy(THREE.MathUtils.clamp(px * 0.0011, -0.25, 0.25), ev.clientX, ev.clientY);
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
    } else if (this.isPortraitStart()) {
      this.applyCameraPose(rig.portraitStart!.pose, zoomPullback);
    } else {
      this.applyCameraPose(this.preset === 'overhead' ? rig.overhead : rig.angled, zoomPullback);
      if (this.preset === 'angled' && aspect < PORTRAIT_FOV_REF_ASPECT && !rig.frameAll) {
        // Portrait: look down more steeply and from closer (frame-all stages frame themselves)
        const angledPos = this.tempPortraitPos.copy(this.baseTargetPos);
        const angledLook = this.tempPortraitLook.copy(this.cameraTargetLookAt);
        this.applyCameraPose(rig.overhead, zoomPullback);
        this.baseTargetPos.lerpVectors(angledPos, this.baseTargetPos, PORTRAIT_LIFT);
        this.cameraTargetLookAt.lerpVectors(angledLook, this.cameraTargetLookAt, PORTRAIT_LIFT);
        this.baseTargetPos.sub(this.cameraTargetLookAt).multiplyScalar(PORTRAIT_CLOSER).add(this.cameraTargetLookAt);
      }
    }
  }

  /** Whether a portrait phone still looks at the part of the stage that starts the roll. */
  private isPortraitStart(): boolean {
    const start = this.stage.camera.portraitStart;
    if (!start || this.preset !== 'angled' || window.innerWidth / Math.max(1, window.innerHeight) >= PORTRAIT_FOV_REF_ASPECT) return false;
    return this.followFocusY === null || this.followFocusY > start.untilY;
  }

  private readonly appliedShake = new THREE.Vector3();
  private readonly tempPortraitPos = new THREE.Vector3();
  private readonly tempPortraitLook = new THREE.Vector3();

  private applyCameraPose(pose: CameraPose, zoomPullback: number): void {
    this.baseTargetPos.set(
      pose.pos.x + pose.pullback.x * zoomPullback,
      pose.pos.y + pose.pullback.y * zoomPullback,
      pose.pos.z + pose.pullback.z * zoomPullback
    );
    this.cameraTargetLookAt.set(pose.lookAt.x, pose.lookAt.y, pose.lookAt.z);
  }

  public updateAndRender(dtSec: number, hasExternalMotion = false): boolean {
    this.elapsed += dtSec;

    // Take back last frame's jolt, so the camera eases from where it really is
    this.camera.position.sub(this.appliedShake);

    if (this.preset === 'closeup') {
      this.updateCameraFraming();
    }

    const insetsMoving = this.easeViewInsets(dtSec);

    // Unzoomed look-at point and camera offset from it
    const framing = this.computeFrameAllTarget(dtSec);
    if (framing) {
      this.tempOffset.subVectors(this.tempDesiredCamPos, this.tempLookAt);
    } else {
      this.tempLookAt.copy(this.cameraTargetLookAt);
      this.tempOffset.subVectors(this.baseTargetPos, this.cameraTargetLookAt);
      const follow = this.stage.camera.follow;
      if (follow && this.followFocusY !== null && this.preset !== 'closeup') {
        // Raise or lower the whole view towards the dice, keeping its angle
        this.tempLookAt.y += (this.followFocusY - this.cameraTargetLookAt.y) * follow.weight;
      }
    }
    this.baseCameraDistance = this.tempOffset.length();

    // Deep zoom homes in on one die: the one nearest where the user zoomed (or the view centre)
    const focusWeight = THREE.MathUtils.smoothstep(
      DIE_FOCUS_START_ZOOM - this.zoomFactor,
      0,
      DIE_FOCUS_START_ZOOM - DIE_FOCUS_FULL_ZOOM
    );
    if (focusWeight > 0) {
      const near = this.zoomAnchor ?? this.currentLookAt;
      if (this.dieFocusPicker?.(near, this.tempFocus)) {
        this.tempLookAt.lerp(this.tempFocus, focusWeight);
      } else if (this.focusOverride) {
        this.tempLookAt.lerp(this.focusOverride, focusWeight);
      }
    }

    // The user's orbit, then the zoom
    this.tempSpherical.setFromVector3(this.tempOffset);
    const basePhi = this.tempSpherical.phi;
    this.tempSpherical.theta += this.orbitYaw;
    this.tempSpherical.phi = THREE.MathUtils.clamp(basePhi - this.orbitPitch, MIN_POLAR, MAX_POLAR);
    this.orbitPitch = basePhi - this.tempSpherical.phi; // No dead zone past the limits
    this.tempSpherical.radius = Math.max(MIN_CAMERA_DISTANCE, this.tempSpherical.radius * this.zoomFactor);
    this.tempOffset.setFromSpherical(this.tempSpherical);
    this.tempDesiredCamPos.copy(this.tempLookAt).add(this.tempOffset);

    // Stay above the table: the stage floor when far out, just above the die when zoomed right in
    const floorY = Math.min(1.85, this.tempLookAt.y + 0.08);
    if (this.tempDesiredCamPos.y < floorY) this.tempDesiredCamPos.y = floorY;

    const camDistSq = this.camera.position.distanceToSquared(this.tempDesiredCamPos);
    const lookDistSq = this.currentLookAt.distanceToSquared(this.tempLookAt);
    const cameraMoving = camDistSq > 1e-6 || lookDistSq > 1e-6;

    if (cameraMoving) {
      const alpha = Math.min(1, dtSec * 7.5);
      this.camera.position.lerp(this.tempDesiredCamPos, alpha);
      this.currentLookAt.lerp(this.tempLookAt, alpha);
      this.camera.lookAt(this.currentLookAt);
    }

    const jolt = this.stageVisuals.cameraShake?.();
    const shaking = jolt !== undefined && jolt.lengthSq() > 1e-8;
    // One more render after the last jolt, to put the camera back
    if (shaking || this.appliedShake.lengthSq() > 0) this.sceneDirty = true;
    if (shaking) this.appliedShake.copy(jolt);
    else this.appliedShake.set(0, 0, 0);
    this.camera.position.add(this.appliedShake);

    const isPerf = this.graphicsMode === 'performance';

    if (!isPerf) {
      // Best Visuals: cozy hearth flicker
      const k = this.stage.camera.lightScale ?? 1;
      if (this.themeMode === 'dark') {
        const flicker =
          Math.sin(this.elapsed * 5.7) * 1.1 +
          Math.sin(this.elapsed * 13.3) * 0.55 +
          Math.cos(this.elapsed * 2.3) * 0.75;
        this.hearthLight.intensity = (17.5 + flicker) * k;
        this.candleFillLight.intensity = (7.4 - flicker * 0.25) * k;
      } else {
        this.hearthLight.intensity = 4.5 * k;
        this.candleFillLight.intensity = 3.5 * k;
      }
    } else {
      // Performance Mode: true on-demand rendering (0% GPU usage when idle!)
      if (!hasExternalMotion && !cameraMoving && !insetsMoving && !this.sceneDirty && !this.shadowsDirty) {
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

  /**
   * Vertical field of view for a viewport shape. Landscape keeps the base 44°; on a portrait
   * phone the view widens so the stage still fits across the narrow screen, capped to limit
   * edge stretching.
   */
  private static fovForAspect(aspect: number): number {
    if (aspect >= PORTRAIT_FOV_REF_ASPECT) return BASE_FOV_DEG;
    const halfTan =
      (Math.tan(THREE.MathUtils.degToRad(BASE_FOV_DEG / 2)) * PORTRAIT_FOV_REF_ASPECT) / Math.max(0.2, aspect);
    return Math.min(MAX_PORTRAIT_FOV_DEG, THREE.MathUtils.radToDeg(2 * Math.atan(halfTan)));
  }

  /**
   * Tells the camera how much of the screen the HUD covers at the top and bottom, so that on a
   * portrait phone the stage is centred in the visible gap rather than behind the dice dock.
   */
  public setViewInsets(topPx: number, bottomPx: number): void {
    this.targetInsetTop = topPx;
    this.targetInsetBottom = bottomPx;
    if (!this.insetsInitialised) {
      // The first measurement applies at once; later changes ease in with the HUD's fade
      this.insetsInitialised = true;
      this.viewInsetTop = topPx;
      this.viewInsetBottom = bottomPx;
      this.applyProjection();
    }
    this.markSceneDirty();
  }

  /** Moves the view insets towards their targets. True while they are still moving. */
  private easeViewInsets(dtSec: number): boolean {
    const dTop = this.targetInsetTop - this.viewInsetTop;
    const dBottom = this.targetInsetBottom - this.viewInsetBottom;
    if (dTop === 0 && dBottom === 0) return false;
    if (Math.abs(dTop) < 0.5 && Math.abs(dBottom) < 0.5) {
      this.viewInsetTop = this.targetInsetTop;
      this.viewInsetBottom = this.targetInsetBottom;
    } else {
      const a = 1 - Math.exp(-dtSec * 6);
      this.viewInsetTop += dTop * a;
      this.viewInsetBottom += dBottom * a;
    }
    this.applyProjection();
    return true;
  }

  private applyProjection(): void {
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.fov = SceneManager.fovForAspect(this.camera.aspect);
    const shift = Math.round((this.viewInsetBottom - this.viewInsetTop) / 2);
    if (this.camera.aspect < PORTRAIT_FOV_REF_ASPECT && shift !== 0) {
      // Rendering a window shifted down the virtual image moves the scene up on screen
      this.camera.setViewOffset(w, h, 0, shift, w, h);
    } else {
      this.camera.clearViewOffset();
    }
    this.camera.updateProjectionMatrix();
  }

  private handleResize = (): void => {
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    this.applyProjection();
    this.renderer.setSize(w, h);
    this.updateCameraFraming();
    this.markSceneDirty();
  };
}
