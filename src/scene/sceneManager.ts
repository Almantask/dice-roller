import * as THREE from 'three';
import type { ThemeMode } from '../types';
import { createTableAndTrayVisuals, type TableAndTrayVisuals } from './tableAndTray';

export type CameraPreset = 'angled' | 'closeup' | 'overhead';

export class SceneManager {
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly renderer: THREE.WebGLRenderer;
  public readonly tableVisuals: TableAndTrayVisuals;
  public readonly diceLayer = new THREE.Group();

  private hemiLight: THREE.HemisphereLight;
  private keySpot: THREE.DirectionalLight;
  private mistRim: THREE.DirectionalLight;
  private hearthLight: THREE.PointLight;
  private candleFillLight: THREE.PointLight;
  private emberParticles: THREE.Points;
  private baseTargetPos = new THREE.Vector3(1.1, 12.1, 8.2);
  private cameraTargetLookAt = new THREE.Vector3(1.1, 0.0, 0.35);
  private currentLookAt = new THREE.Vector3(1.1, 0.0, 0.35);
  private zoomFactor = 1.0;
  private focusOverride: THREE.Vector3 | null = null;
  private preset: CameraPreset = 'angled';
  private themeMode: ThemeMode = 'dark';
  private elapsed = 0;
  private flashIntensity = 0;
  private flashLight: THREE.PointLight;
  private envRTDark: THREE.WebGLRenderTarget;
  private envRTLight: THREE.WebGLRenderTarget | null = null;

  constructor(container: HTMLElement) {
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
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    container.appendChild(this.renderer.domElement);

    // Build high-dynamic-range Samogitian candlelit hall IBL environment map
    this.envRTDark = this.buildHdrEnvironment('dark');
    this.scene.environment = this.envRTDark.texture;
    this.scene.environmentIntensity = 1.15;

    this.hemiLight = new THREE.HemisphereLight(0xffe7c4, 0x1b222c, 0.42);
    this.scene.add(this.hemiLight);

    this.keySpot = new THREE.DirectionalLight(0xffe2b8, 2.25);
    this.keySpot.position.set(-4.8, 11.8, 4.8);
    this.keySpot.castShadow = true;
    this.keySpot.shadow.mapSize.set(4096, 4096);
    this.keySpot.shadow.camera.near = 3.0;
    this.keySpot.shadow.camera.far = 24.0;
    this.keySpot.shadow.camera.left = -7.6;
    this.keySpot.shadow.camera.right = 8.8;
    this.keySpot.shadow.camera.top = 5.6;
    this.keySpot.shadow.camera.bottom = -5.6;
    this.keySpot.shadow.bias = -0.00018;
    this.keySpot.shadow.normalBias = 0.016;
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
    this.flashLight.position.set(-1.15, 4.2, 0);
    this.scene.add(this.flashLight);

    this.tableVisuals = createTableAndTrayVisuals();
    this.scene.add(this.tableVisuals.arenaGroup);
    this.scene.add(this.tableVisuals.trayGroup);
    this.scene.add(this.diceLayer);

    this.emberParticles = this.createEmberMotes();
    this.scene.add(this.emberParticles);

    this.renderer.domElement.addEventListener('wheel', this.handleCanvasWheel, { passive: false });
    window.addEventListener('resize', this.handleResize);
    this.handleResize();
  }

  private buildHdrEnvironment(theme: ThemeMode): THREE.WebGLRenderTarget {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    pmrem.compileEquirectangularShader();

    const envScene = new THREE.Scene();

    const domeColor =
      theme === 'light'
        ? new THREE.Color(0.62, 0.68, 0.74) // Sunlit Baltic morning sky dome
        : new THREE.Color(0.035, 0.024, 0.018);

    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(20, 32, 24),
      new THREE.MeshBasicMaterial({
        color: domeColor,
        side: THREE.BackSide,
        toneMapped: false,
      })
    );
    envScene.add(dome);

    const addHdrPanel = (
      w: number,
      h: number,
      pos: [number, number, number],
      rgb: [number, number, number]
    ) => {
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(rgb[0], rgb[1], rgb[2]),
          side: THREE.DoubleSide,
          toneMapped: false,
        })
      );
      mesh.position.set(pos[0], pos[1], pos[2]);
      mesh.lookAt(0, 0, 0);
      envScene.add(mesh);
    };

    if (theme === 'light') {
      // Bright golden northern morning sun & oak-canopy sky bounce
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
    return rt;
  }

  public setThemeMode(mode: ThemeMode): void {
    this.themeMode = mode;
    this.tableVisuals.setTheme(mode);

    const pMat = this.emberParticles.material as THREE.PointsMaterial;

    if (mode === 'light') {
      if (!this.envRTLight) {
        this.envRTLight = this.buildHdrEnvironment('light');
      }
      this.scene.background = new THREE.Color('#dbd0bc');
      this.scene.fog = new THREE.FogExp2('#dbd0bc', 0.012);
      this.scene.environment = this.envRTLight.texture;
      this.scene.environmentIntensity = 0.95;
      this.renderer.toneMappingExposure = 1.0;

      this.hemiLight.color.setHex(0xfffaf0);
      this.hemiLight.groundColor.setHex(0x8a7962);
      this.hemiLight.intensity = 0.95;

      this.keySpot.color.setHex(0xfff4de);
      this.keySpot.intensity = 2.65;

      this.mistRim.color.setHex(0xd6e6f5);
      this.mistRim.intensity = 0.9;

      pMat.color.setHex(0xfff3c4);
      pMat.opacity = 0.28;
      pMat.blending = THREE.NormalBlending;
    } else {
      this.scene.background = new THREE.Color('#0c0907');
      this.scene.fog = new THREE.FogExp2('#0c0907', 0.018);
      this.scene.environment = this.envRTDark.texture;
      this.scene.environmentIntensity = 1.15;
      this.renderer.toneMappingExposure = 1.08;

      this.hemiLight.color.setHex(0xffe7c4);
      this.hemiLight.groundColor.setHex(0x1b222c);
      this.hemiLight.intensity = 0.42;

      this.keySpot.color.setHex(0xffe2b8);
      this.keySpot.intensity = 2.25;

      this.mistRim.color.setHex(0x88b0d8);
      this.mistRim.intensity = 0.78;

      pMat.color.setHex(0xf4a442);
      pMat.opacity = 0.36;
      pMat.blending = THREE.AdditiveBlending;
    }
    pMat.needsUpdate = true;
  }

  public getThemeMode(): ThemeMode {
    return this.themeMode;
  }

  private createEmberMotes(): THREE.Points {
    const count = 55;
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
    return new THREE.Points(geom, mat);
  }

  public setDiceFocusTarget(worldTarget: THREE.Vector3 | null): void {
    this.focusOverride = worldTarget ? worldTarget.clone() : null;
  }

  public setCameraPreset(preset: CameraPreset): void {
    this.preset = preset;
    if (preset === 'closeup') {
      this.zoomFactor = 0.48;
    } else {
      this.zoomFactor = 1.0;
    }
    this.updateCameraFraming();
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
  };

  private updateCameraFraming(): void {
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    const zoomPullback = aspect < 1.35 ? (1.35 - aspect) * 6.5 : 0;

    if (this.preset === 'overhead') {
      this.baseTargetPos.set(1.1, 15.6 + zoomPullback, 0.9);
      this.cameraTargetLookAt.set(1.1, 0.0, 0.15);
    } else if (this.preset === 'closeup') {
      const fx = this.focusOverride ? this.focusOverride.x : -1.15;
      const fz = this.focusOverride ? this.focusOverride.z : 0.0;
      this.baseTargetPos.set(fx + 0.2, 10.2, fz + 7.4);
      this.cameraTargetLookAt.set(fx, 0.28, fz);
    } else {
      this.baseTargetPos.set(1.1, 12.1 + zoomPullback * 0.85, 8.2 + zoomPullback * 0.6);
      this.cameraTargetLookAt.set(1.1, 0.0, 0.35);
    }
  }

  public triggerCriticalFlash(kind: 'nat20' | 'nat1'): void {
    if (kind === 'nat20') {
      this.flashLight.color.setHex(0xffb838);
      this.flashIntensity = 36;
    } else {
      this.flashLight.color.setHex(0x5b82b8);
      this.flashIntensity = 22;
    }
  }

  public updateAndRender(dtSec: number): void {
    this.elapsed += dtSec;

    if (this.preset === 'closeup') {
      this.updateCameraFraming();
    }

    const activeLookAt =
      this.zoomFactor < 0.78 && this.focusOverride
        ? this.cameraTargetLookAt.clone().lerp(this.focusOverride, 1 - this.zoomFactor / 0.78)
        : this.cameraTargetLookAt;

    const offset = this.baseTargetPos.clone().sub(this.cameraTargetLookAt).multiplyScalar(this.zoomFactor);
    const desiredCamPos = activeLookAt.clone().add(offset);
    desiredCamPos.y = Math.max(1.85, desiredCamPos.y);

    this.camera.position.lerp(desiredCamPos, Math.min(1, dtSec * 7.5));
    this.currentLookAt.lerp(activeLookAt, Math.min(1, dtSec * 7.5));
    this.camera.lookAt(this.currentLookAt);

    if (this.themeMode === 'dark') {
      const flicker =
        Math.sin(this.elapsed * 5.7) * 1.1 +
        Math.sin(this.elapsed * 13.3) * 0.55 +
        Math.cos(this.elapsed * 2.3) * 0.75;
      this.hearthLight.intensity = 17.5 + flicker;
      this.candleFillLight.intensity = 7.4 - flicker * 0.25;
    } else {
      // Gentle warm daylight bounce without torch flicker
      this.hearthLight.intensity = 4.5;
      this.candleFillLight.intensity = 3.5;
    }

    if (this.flashIntensity > 0.05) {
      this.flashIntensity *= Math.pow(0.08, dtSec);
      this.flashLight.intensity = this.flashIntensity;
    } else {
      this.flashLight.intensity = 0;
    }

    const posAttr = this.emberParticles.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < posAttr.count; i++) {
      let y = posAttr.getY(i) + dtSec * 0.2;
      const x = posAttr.getX(i) + Math.sin(this.elapsed * 0.9 + i) * dtSec * 0.07;
      if (y > 6.0) y = 0.35;
      posAttr.setXY(i, x, y);
    }
    posAttr.needsUpdate = true;

    this.renderer.render(this.scene, this.camera);
  }

  private handleResize = (): void => {
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.updateCameraFraming();
  };
}
