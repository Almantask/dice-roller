import * as THREE from 'three';
import type { BaseShapeKind } from '../math/polyhedra';
import { getCoarseRaycastGeometry } from '../scene/diceMeshes';
import type { ShakerRelease, StageInputZones, StageLauncher, StageTrigger, StagingShaker } from '../stages/stageTypes';

export interface InteractionCallbacks {
  onAudioUnlock: () => void;
  onQuickCast: () => void;
  onToggleShakeMode: () => void;
  onPourFromShakeMode: () => void;
  onCycleStage: () => void;
  canGrabDie: (dieId: string) => boolean;
  onSingleDieGrabStart: (dieId: string) => void;
  onSingleDieGrabMove: (dieId: string, hoverPos: THREE.Vector3, dtSec: number) => void;
  onSingleDieThrow: (dieId: string, releasePos: THREE.Vector3, flickVelocity: THREE.Vector3) => void;
  onSingleDieCancelToTray: (dieId: string) => void;
  /**
   * Two-finger pinch: positive delta zooms out, negative zooms in, towards the screen point
   * between the fingers.
   */
  onPinchZoom: (delta: number, clientX: number, clientY: number) => void;
  /** Orbits the camera: yaw turns around the vertical, pitch tilts (radians). */
  onOrbit: (yawRad: number, pitchRad: number) => void;
  /** The launcher's bucket was pressed: true when its arm can be drawn back now. */
  onLaunchDrawStart: () => boolean;
  /** The arm is being drawn back by this much (0..1). */
  onLaunchDraw: (power: number, aimRad: number) => void;
  /** Let go of the drawn arm. */
  onLaunchRelease: (power: number, aimRad: number) => void;
  /** The draw was interrupted (a second finger, a cancelled pointer): the arm springs back unfired. */
  onLaunchCancel: () => void;
  /** The stage's trigger (the contraption's ball) was tapped. */
  onTrigger: () => void;
  /** The resting shaker (the cupped hands) was pressed: true when it was picked up. */
  onShakerGrab: () => boolean;
  /** The held shaker was let go: throw its dice with this hand motion. */
  onShakerThrow: (release: ShakerRelease) => void;
}

/** Scene units/s of throw per screen height/s of pointer speed. */
const SHAKER_THROW_GAIN = 6;
const SHAKER_THROW_MAX = 20;
/** Forward pointer speed (screen heights/s) that throws the dice while Shake Mode is on. */
const SHAKER_FLICK_SPEED = 0.9;
/** The hand's speed at release is measured over this long (ms). */
const SHAKER_SAMPLE_MS = 100;

/** Orbit radians per pixel dragged. */
const ORBIT_RAD_PER_PX = 0.0065;
/** A drag on empty space starts orbiting once it moves this many pixels. */
const ORBIT_SLOP_PX = 4;

/** A touch that moves less than this many pixels counts as a tap. */
const TAP_SLOP_PX = 10;

interface VelocitySample {
  timeMs: number;
  x: number;
  z: number;
}

/**
 * Handles 3D raycasting for:
 * - Mouse movement inertia while Shake Mode is active + clicking arena to pour onto table
 * - Dragging & flick-throwing any single die with velocity tracking
 * - Touch: a finger drag on a die grabs it, two-finger pinch zooms, twist turns
 *   and a two-finger drag up or down tilts the view; in Shake Mode a finger drag shakes while a
 *   tap on the table pours
 * - Orbit: dragging empty space (or right-dragging anywhere) turns and tilts the view
 *
 * Performance optimizations:
 * - Caches canvas bounding rect (zero layout reads on pointermove)
 * - Throttles hover raycasts to requestAnimationFrame (via flushHoverRaycast)
 * - Bounding-sphere pre-filter + coarse un-filleted hull proxy (50-100x faster than high-poly mesh raycast)
 */
export class InteractionController {
  private raycaster = new THREE.Raycaster();
  private pointerNdc = new THREE.Vector2();
  private dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.65);
  private tablePlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private intersectPoint = new THREE.Vector3();

  // Cached DOMRect & coarse proxy mesh for ultra-fast picking
  private cachedRect: DOMRect;
  private tempSphere = new THREE.Sphere();
  private tempWorldPos = new THREE.Vector3();
  private proxyMesh = new THREE.Mesh();
  private hitResults: THREE.Intersection[] = [];

  // Deferred hover raycast state (flushed once per rAF)
  private hoverDirty = false;
  private pendingHoverX = 0;
  private pendingHoverY = 0;

  private shakeModeActive = false;
  private shakeTarget = new THREE.Vector2(0, 0);
  private prevShakeNdc = new THREE.Vector2(0, 0);

  private pointerDownInfo: {
    pointerId: number;
    dieId: string | null;
    startX: number;
    startY: number;
  } | null = null;

  // Touch points currently down on the canvas, for pinch-zoom
  private activeTouches = new Map<number, { x: number; y: number }>();
  private pinchStartDist = 0;
  private pinchPrevAngle = 0;
  private pinchPrevMidY = 0;
  /** Orbit drag on empty space or with the right mouse button. */
  private orbitDrag: { pointerId: number; lastX: number; lastY: number; active: boolean } | null = null;
  /** Shake Mode tap-to-pour tracking for touch (a drag shakes instead). */
  private shakeTouchStart: { pointerId: number; x: number; y: number } | null = null;

  private activeGrabDieId: string | null = null;
  /** The stage's launcher (the trebuchet), wound back by dragging its pouch. */
  private launcher: StageLauncher | null = null;
  private launchDrag: { pointerId: number; start: THREE.Vector3; power: number; aim: number } | null = null;
  private launchPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  /** The stage's tap-to-start part (the contraption's ball), and the press on it in progress. */
  private trigger: StageTrigger | null = null;
  private triggerPress: { pointerId: number; x: number; y: number } | null = null;
  /** The stage's shaker when it can be taken hold of directly (the cupped hands). */
  private shaker: StagingShaker | null = null;
  /** `pickedUp`: this press lifted the shaker, so letting go throws; otherwise only a forward flick does. */
  private shakerDrag: { pointerId: number; pickedUp: boolean; path: number; samples: { t: number; x: number; y: number }[] } | null = null;
  private grabPos = new THREE.Vector3();
  private velocityHistory: VelocitySample[] = [];
  private lastMoveMs = 0;

  public hoveredDieId: string | null = null;

  constructor(
    private readonly domElement: HTMLElement,
    private readonly camera: THREE.Camera,
    private readonly getInteractiveMeshes: () => THREE.Object3D[],
    private readonly callbacks: InteractionCallbacks,
    private zones: StageInputZones
  ) {
    this.cachedRect = this.domElement.getBoundingClientRect();
    this.proxyMesh.matrixAutoUpdate = false;

    this.domElement.addEventListener('pointerdown', this.onPointerDown);
    this.domElement.addEventListener('contextmenu', this.suppressContextMenu);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerCancel);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('resize', this.refreshRect);
  }

  private refreshRect = (): void => {
    this.cachedRect = this.domElement.getBoundingClientRect();
  };

  /** Switches the input zones when the rolling stage changes. */
  public setStageZones(zones: StageInputZones): void {
    this.zones = zones;
  }

  /** Switches the launcher (or none) when the rolling stage changes. */
  public setLauncher(launcher: StageLauncher | null): void {
    if (this.launchDrag) this.cancelLaunchDraw();
    this.launcher = launcher;
    if (launcher) this.launchPlane.constant = -launcher.grabCenter.y;
  }

  /** Switches the tap-to-start part and the hand-held shaker (or none) when the rolling stage changes. */
  public setHandles(trigger: StageTrigger | null, shaker: StagingShaker | null): void {
    this.triggerPress = null;
    this.shakerDrag = null;
    this.trigger = trigger;
    this.shaker = shaker?.isGrabHit ? shaker : null;
  }

  private startShakerDrag(ev: PointerEvent, pickedUp: boolean): void {
    this.updateNdc(ev.clientX, ev.clientY);
    this.prevShakeNdc.copy(this.pointerNdc);
    this.shakerDrag = { pointerId: ev.pointerId, pickedUp, path: 0, samples: [{ t: performance.now(), x: ev.clientX, y: ev.clientY }] };
    this.domElement.style.cursor = 'grabbing';
  }

  private trackShakerDrag(ev: PointerEvent): void {
    const drag = this.shakerDrag;
    if (!drag || drag.pointerId !== ev.pointerId) return;
    const last = drag.samples[drag.samples.length - 1]!;
    drag.path += Math.hypot(ev.clientX - last.x, ev.clientY - last.y);
    drag.samples.push({ t: performance.now(), x: ev.clientX, y: ev.clientY });
    const cutoff = performance.now() - SHAKER_SAMPLE_MS;
    while (drag.samples.length > 2 && drag.samples[1]!.t < cutoff) drag.samples.shift();
  }

  /**
   * Lets go of the shaker. A press that never moved leaves it held up in Shake Mode (or, once it is
   * up, counts as a tap to pour); a drag throws the dice with the pointer's speed and direction.
   */
  private endShakerDrag(ev: PointerEvent): boolean {
    const drag = this.shakerDrag;
    if (!drag || drag.pointerId !== ev.pointerId) return false;
    this.shakerDrag = null;
    this.shakeTouchStart = null;
    if (!this.shakeModeActive) return true;
    if (drag.path < TAP_SLOP_PX) {
      if (!drag.pickedUp) this.tryPourAt(ev.clientX, ev.clientY);
      return true;
    }
    const first = drag.samples[0]!;
    // Up to now, so holding still before letting go counts as a gentle spill
    const dt = Math.max(0.016, (performance.now() - first.t) / 1000);
    const h = Math.max(1, this.cachedRect.height);
    const forward = Math.max(0, first.y - ev.clientY) / h / dt;
    const sideways = THREE.MathUtils.clamp((ev.clientX - first.x) / h / dt, -forward, forward);
    if (!drag.pickedUp && forward < SHAKER_FLICK_SPEED) return true;
    const velocity = new THREE.Vector3(sideways, 0, -forward).multiplyScalar(SHAKER_THROW_GAIN).clampLength(0, SHAKER_THROW_MAX);
    velocity.y = 1.2 + velocity.length() * 0.1;
    this.domElement.style.cursor = 'default';
    this.callbacks.onShakerThrow({ velocity, spin: new THREE.Vector3(-forward * 2, 0, -sideways * 2) });
    return true;
  }

  private projectOntoLaunchPlane(clientX: number, clientY: number, out: THREE.Vector3): boolean {
    this.updateNdc(clientX, clientY);
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    return this.raycaster.ray.intersectPlane(this.launchPlane, out) !== null;
  }

  private isRayOnLauncher(l: StageLauncher): boolean {
    return l.isGrabHit
      ? l.isGrabHit(this.raycaster.ray)
      : this.raycaster.ray.distanceToPoint(l.grabCenter) <= l.grabRadius;
  }

  /** Takes hold of the launcher handle if the press lands on it. */
  private tryStartLaunchDraw(ev: PointerEvent): boolean {
    const l = this.launcher;
    if (!l) return false;
    this.updateNdc(ev.clientX, ev.clientY);
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    if (!this.isRayOnLauncher(l)) return false;
    const start = new THREE.Vector3();
    if (!this.projectOntoLaunchPlane(ev.clientX, ev.clientY, start)) return false;
    if (!this.callbacks.onLaunchDrawStart()) return false;
    this.launchDrag = { pointerId: ev.pointerId, start, power: 0, aim: 0 };
    this.domElement.style.cursor = 'grabbing';
    return true;
  }

  private cancelLaunchDraw(): void {
    this.launchDrag = null;
    this.domElement.style.cursor = 'default';
    this.callbacks.onLaunchCancel();
  }

  public setShakeMode(active: boolean): void {
    this.shakeModeActive = active;
    this.shakeTarget.set(0, 0);
  }

  public getShakeOffsets(): { x: number; z: number } {
    this.shakeTarget.multiplyScalar(0.88);
    return { x: this.shakeTarget.x, z: this.shakeTarget.y };
  }

  private updateNdc(clientX: number, clientY: number): void {
    const rect = this.cachedRect;
    this.pointerNdc.x = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
  }

  private raycastDie(clientX: number, clientY: number): string | null {
    this.updateNdc(clientX, clientY);
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const meshes = this.getInteractiveMeshes();
    const ray = this.raycaster.ray;

    let closestDist = Infinity;
    let closestDieId: string | null = null;

    for (let i = 0; i < meshes.length; i++) {
      const mesh = meshes[i]!;
      const ud = mesh.userData as { dieId?: string; shape?: BaseShapeKind; circumradius?: number };
      if (!ud.dieId) continue;

      // 1. O(1) world bounding-sphere rejection (skips 95%+ of dice instantly!)
      this.tempWorldPos.setFromMatrixPosition(mesh.matrixWorld);
      this.tempSphere.set(this.tempWorldPos, (ud.circumradius ?? 0.68) * 1.04);
      if (!ray.intersectsSphere(this.tempSphere)) continue;

      // 2. Exact intersection against 4..36-triangle coarse convex hull instead of 1,800-tri filleted mesh
      if (ud.shape) {
        this.proxyMesh.geometry = getCoarseRaycastGeometry(ud.shape);
        this.proxyMesh.matrixWorld.copy(mesh.matrixWorld);
        this.hitResults.length = 0;
        this.raycaster.intersectObject(this.proxyMesh, false, this.hitResults);
        if (this.hitResults.length > 0) {
          const dist = this.hitResults[0]!.distance;
          if (dist < closestDist) {
            closestDist = dist;
            closestDieId = ud.dieId;
          }
        }
      } else {
        this.hitResults.length = 0;
        this.raycaster.intersectObject(mesh, false, this.hitResults);
        if (this.hitResults.length > 0 && this.hitResults[0]!.distance < closestDist) {
          closestDist = this.hitResults[0]!.distance;
          closestDieId = ud.dieId;
        }
      }
    }

    return closestDieId;
  }

  /**
   * Executes at most ONE hover raycast per animation frame if the pointer moved.
   * Returns true if hoveredDieId changed (so Performance Mode knows to re-render).
   */
  public flushHoverRaycast(): boolean {
    if (!this.hoverDirty || this.shakeModeActive || this.activeGrabDieId || this.launchDrag) {
      return false;
    }
    this.hoverDirty = false;
    const prev = this.hoveredDieId;
    const hovered = this.raycastDie(this.pendingHoverX, this.pendingHoverY);
    let overLauncher = false;
    if (!hovered && this.launcher) {
      this.updateNdc(this.pendingHoverX, this.pendingHoverY);
      this.raycaster.setFromCamera(this.pointerNdc, this.camera);
      overLauncher = this.isRayOnLauncher(this.launcher);
    }
    let overTrigger = false;
    if (this.trigger || this.shaker) {
      this.updateNdc(this.pendingHoverX, this.pendingHoverY);
      this.raycaster.setFromCamera(this.pointerNdc, this.camera);
      overTrigger = !hovered && Boolean(this.trigger?.isHit(this.raycaster.ray));
      overLauncher ||= Boolean(this.shaker?.isGrabHit!(this.raycaster.ray));
    }
    this.domElement.style.cursor = overTrigger ? 'pointer' : hovered || overLauncher ? 'grab' : 'default';
    if (hovered !== prev) {
      this.hoveredDieId = hovered;
      return true;
    }
    return false;
  }

  private projectOntoDragPlane(clientX: number, clientY: number, out: THREE.Vector3): boolean {
    this.updateNdc(clientX, clientY);
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    return this.raycaster.ray.intersectPlane(this.dragPlane, out) !== null;
  }

  private projectOntoTableFloor(clientX: number, clientY: number, out: THREE.Vector3): boolean {
    this.updateNdc(clientX, clientY);
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    return this.raycaster.ray.intersectPlane(this.tablePlane, out) !== null;
  }

  private isPourPoint(clientX: number, clientY: number): boolean {
    return this.projectOntoTableFloor(clientX, clientY, this.intersectPoint) && this.zones.isPourTarget(this.intersectPoint);
  }

  private tryPourAt(clientX: number, clientY: number): void {
    if (this.isPourPoint(clientX, clientY)) this.callbacks.onPourFromShakeMode();
  }

  /** Distance, angle and midpoint of the first two touches, or null with fewer than two. */
  private twoTouchGeometry(): { dist: number; angle: number; midX: number; midY: number } | null {
    const it = this.activeTouches.values();
    const a = it.next().value;
    const b = it.next().value;
    if (!a || !b) return null;
    return {
      dist: Math.hypot(a.x - b.x, a.y - b.y),
      angle: Math.atan2(b.y - a.y, b.x - a.x),
      midX: (a.x + b.x) / 2,
      midY: (a.y + b.y) / 2,
    };
  }

  private suppressContextMenu = (ev: MouseEvent): void => {
    ev.preventDefault();
  };

  private onPointerDown = (ev: PointerEvent): void => {
    if (ev.button === 2) {
      // Right-drag orbits the view, over dice or not
      this.orbitDrag = { pointerId: ev.pointerId, lastX: ev.clientX, lastY: ev.clientY, active: false };
      return;
    }
    if (ev.button !== 0) return;
    this.callbacks.onAudioUnlock();
    const isTouch = ev.pointerType === 'touch';

    if (isTouch) {
      this.activeTouches.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (this.activeTouches.size >= 2) {
        // A second finger turns the gesture into pinch, twist and tilt: drop any pending tap, grab, orbit or pour
        const g = this.twoTouchGeometry()!;
        this.pinchStartDist = g.dist;
        this.pinchPrevAngle = g.angle;
        this.pinchPrevMidY = g.midY;
        this.pointerDownInfo = null;
        this.orbitDrag = null;
        this.shakeTouchStart = null;
        this.triggerPress = null;
        this.shakerDrag = null;
        if (this.launchDrag) this.cancelLaunchDraw();
        if (this.activeGrabDieId) {
          const dieId = this.activeGrabDieId;
          this.activeGrabDieId = null;
          this.callbacks.onSingleDieCancelToTray(dieId);
        }
        return;
      }
    }

    if (this.shakeModeActive) {
      if (this.shaker && (isTouch || !this.isPourPoint(ev.clientX, ev.clientY))) {
        // Hands held up: a drag rattles them and a forward flick throws; a tap still pours
        this.startShakerDrag(ev, false);
        return;
      }
      if (isTouch) {
        // Touch: dragging shakes, so pour only on a tap (decided on pointerup)
        this.updateNdc(ev.clientX, ev.clientY);
        this.prevShakeNdc.copy(this.pointerNdc);
        this.shakeTouchStart = { pointerId: ev.pointerId, x: ev.clientX, y: ev.clientY };
      } else {
        this.tryPourAt(ev.clientX, ev.clientY);
      }
      return;
    }

    // The launcher's bucket (dice and all) is the handle of its arm
    if (this.tryStartLaunchDraw(ev)) return;

    // The cupped hands are picked up whole, dice and all
    if (this.shaker) {
      this.updateNdc(ev.clientX, ev.clientY);
      this.raycaster.setFromCamera(this.pointerNdc, this.camera);
      if (this.shaker.isGrabHit!(this.raycaster.ray) && this.callbacks.onShakerGrab()) {
        this.startShakerDrag(ev, true);
        return;
      }
    }

    const hitDieId = this.raycastDie(ev.clientX, ev.clientY);
    if (!hitDieId && this.trigger?.isHit(this.raycaster.ray)) {
      this.triggerPress = { pointerId: ev.pointerId, x: ev.clientX, y: ev.clientY };
      return;
    }
    if (!hitDieId) {
      // Empty space: a drag orbits the view
      this.orbitDrag = { pointerId: ev.pointerId, lastX: ev.clientX, lastY: ev.clientY, active: false };
    }
    this.pointerDownInfo = {
      pointerId: ev.pointerId,
      dieId: hitDieId,
      startX: ev.clientX,
      startY: ev.clientY,
    };
  };

  private onPointerMove = (ev: PointerEvent): void => {
    if (ev.pointerType === 'touch' && this.activeTouches.has(ev.pointerId)) {
      this.activeTouches.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (this.activeTouches.size >= 2) {
        const g = this.twoTouchGeometry();
        if (g && this.pinchStartDist > 0 && g.dist > 0) {
          const ratio = g.dist / this.pinchStartDist;
          if (Math.abs(ratio - 1) > 0.02) {
            // Fingers apart zooms in (negative delta), together zooms out
            this.callbacks.onPinchZoom(-Math.log(ratio) / 1.6, g.midX, g.midY);
            this.pinchStartDist = g.dist;
          }
          // Twisting the fingers turns the view; moving both up or down tilts it
          let dAngle = g.angle - this.pinchPrevAngle;
          if (dAngle > Math.PI) dAngle -= Math.PI * 2;
          else if (dAngle < -Math.PI) dAngle += Math.PI * 2;
          const dMidY = g.midY - this.pinchPrevMidY;
          if (dAngle !== 0 || dMidY !== 0) this.callbacks.onOrbit(dAngle, dMidY * ORBIT_RAD_PER_PX);
          this.pinchPrevAngle = g.angle;
          this.pinchPrevMidY = g.midY;
        }
        return;
      }
    }

    if (this.launchDrag && ev.pointerId === this.launchDrag.pointerId) {
      if (this.launcher && this.projectOntoLaunchPlane(ev.clientX, ev.clientY, this.intersectPoint)) {
        this.launchDrag.power = this.launcher.powerFromDrag(this.launchDrag.start, this.intersectPoint);
        this.launchDrag.aim = this.launcher.aimFromDrag?.(this.launchDrag.start, this.intersectPoint) ?? 0;
        this.callbacks.onLaunchDraw(this.launchDrag.power, this.launchDrag.aim);
      }
      return;
    }

    if (this.orbitDrag && ev.pointerId === this.orbitDrag.pointerId) {
      const o = this.orbitDrag;
      if (!o.active && Math.hypot(ev.clientX - o.lastX, ev.clientY - o.lastY) >= ORBIT_SLOP_PX) {
        o.active = true;
      }
      if (o.active) {
        this.callbacks.onOrbit(-(ev.clientX - o.lastX) * ORBIT_RAD_PER_PX, (ev.clientY - o.lastY) * ORBIT_RAD_PER_PX);
        o.lastX = ev.clientX;
        o.lastY = ev.clientY;
        this.domElement.style.cursor = 'grabbing';
        return;
      }
    }

    this.updateNdc(ev.clientX, ev.clientY);

    if (this.shakeModeActive) {
      this.trackShakerDrag(ev);
      const dx = this.pointerNdc.x - this.prevShakeNdc.x;
      const dy = this.pointerNdc.y - this.prevShakeNdc.y;
      this.prevShakeNdc.copy(this.pointerNdc);
      this.shakeTarget.x = THREE.MathUtils.clamp(this.shakeTarget.x + dx * 6.5, -0.78, 0.78);
      this.shakeTarget.y = THREE.MathUtils.clamp(this.shakeTarget.y - dy * 6.5, -0.88, 0.88);
      this.domElement.style.cursor = 'grabbing';
      return;
    }

    this.prevShakeNdc.copy(this.pointerNdc);

    if (this.pointerDownInfo && !this.activeGrabDieId && this.pointerDownInfo.dieId) {
      const dist = Math.hypot(
        ev.clientX - this.pointerDownInfo.startX,
        ev.clientY - this.pointerDownInfo.startY
      );
      if (dist > 7 && this.callbacks.canGrabDie(this.pointerDownInfo.dieId)) {
        this.activeGrabDieId = this.pointerDownInfo.dieId;
        this.velocityHistory = [];
        this.lastMoveMs = performance.now();
        this.callbacks.onSingleDieGrabStart(this.activeGrabDieId);
      }
    }

    if (this.activeGrabDieId) {
      this.domElement.style.cursor = 'grabbing';
      if (this.projectOntoDragPlane(ev.clientX, ev.clientY, this.intersectPoint)) {
        const nowMs = performance.now();
        const dtSec = Math.max(0.001, (nowMs - this.lastMoveMs) / 1000);
        this.lastMoveMs = nowMs;

        this.grabPos.copy(this.intersectPoint);
        this.zones.clampGrabPosition(this.grabPos);
        this.grabPos.y = this.zones.grabHeight;

        this.velocityHistory.push({ timeMs: nowMs, x: this.grabPos.x, z: this.grabPos.z });
        const cutoff = nowMs - 95;
        while (this.velocityHistory.length > 2 && this.velocityHistory[0]!.timeMs < cutoff) {
          this.velocityHistory.shift();
        }

        this.callbacks.onSingleDieGrabMove(this.activeGrabDieId, this.grabPos, dtSec);
      }
      return;
    }

    // Defer hover raycasting to rAF (eliminates redundant high-frequency mousemove raycasts)
    this.pendingHoverX = ev.clientX;
    this.pendingHoverY = ev.clientY;
    this.hoverDirty = true;
  };

  /** Ends an orbit drag by this pointer. True when the pointer was orbiting (not a tap). */
  private endOrbitDrag(pointerId: number): boolean {
    const o = this.orbitDrag;
    if (!o || o.pointerId !== pointerId) return false;
    this.orbitDrag = null;
    if (o.active) this.domElement.style.cursor = 'default';
    return o.active;
  }

  private onPointerCancel = (ev: PointerEvent): void => {
    this.endOrbitDrag(ev.pointerId);
    this.activeTouches.delete(ev.pointerId);
    if (this.activeTouches.size < 2) this.pinchStartDist = 0;
    if (this.shakeTouchStart?.pointerId === ev.pointerId) this.shakeTouchStart = null;
    if (this.triggerPress?.pointerId === ev.pointerId) this.triggerPress = null;
    if (this.shakerDrag?.pointerId === ev.pointerId) this.shakerDrag = null;
    if (this.pointerDownInfo?.pointerId === ev.pointerId) this.pointerDownInfo = null;
    if (this.launchDrag?.pointerId === ev.pointerId) this.cancelLaunchDraw();
    if (this.activeGrabDieId) {
      const dieId = this.activeGrabDieId;
      this.activeGrabDieId = null;
      this.domElement.style.cursor = 'default';
      this.callbacks.onSingleDieCancelToTray(dieId);
    }
  };

  private onPointerUp = (ev: PointerEvent): void => {
    const wasPinching = this.activeTouches.size >= 2;
    this.activeTouches.delete(ev.pointerId);
    if (this.activeTouches.size < 2) this.pinchStartDist = 0;
    if (this.endOrbitDrag(ev.pointerId)) {
      if (this.pointerDownInfo?.pointerId === ev.pointerId) this.pointerDownInfo = null;
      return;
    }
    if (wasPinching) return;

    if (this.triggerPress?.pointerId === ev.pointerId) {
      const moved = Math.hypot(ev.clientX - this.triggerPress.x, ev.clientY - this.triggerPress.y);
      this.triggerPress = null;
      if (moved < TAP_SLOP_PX) this.callbacks.onTrigger();
      return;
    }
    if (this.endShakerDrag(ev)) return;

    if (this.launchDrag && this.launchDrag.pointerId === ev.pointerId) {
      const { power, aim } = this.launchDrag;
      this.launchDrag = null;
      this.domElement.style.cursor = 'default';
      this.callbacks.onLaunchRelease(power, aim);
      return;
    }

    if (this.shakeTouchStart && this.shakeTouchStart.pointerId === ev.pointerId) {
      const start = this.shakeTouchStart;
      this.shakeTouchStart = null;
      const moved = Math.hypot(ev.clientX - start.x, ev.clientY - start.y);
      if (this.shakeModeActive && moved < TAP_SLOP_PX) {
        this.tryPourAt(ev.clientX, ev.clientY);
      }
      return;
    }

    if (this.activeGrabDieId) {
      const dieId = this.activeGrabDieId;
      this.activeGrabDieId = null;
      this.pointerDownInfo = null;
      this.domElement.style.cursor = 'default';

      if (this.zones.isOverStaging(this.grabPos)) {
        this.callbacks.onSingleDieCancelToTray(dieId);
        return;
      }

      const flickVel = new THREE.Vector3(0, 0, 0);
      if (this.velocityHistory.length >= 2) {
        const first = this.velocityHistory[0]!;
        const last = this.velocityHistory[this.velocityHistory.length - 1]!;
        const dt = Math.max(0.012, (last.timeMs - first.timeMs) / 1000);
        const idleSinceLast = (performance.now() - last.timeMs) / 1000;
        const pauseDecay = idleSinceLast > 0.11 ? Math.max(0, 1 - (idleSinceLast - 0.11) * 6) : 1;
        flickVel.x = ((last.x - first.x) / dt) * pauseDecay * 0.92;
        flickVel.z = ((last.z - first.z) / dt) * pauseDecay * 0.92;
        flickVel.y = Math.min(2.6, Math.hypot(flickVel.x, flickVel.z) * 0.14);
      }

      this.callbacks.onSingleDieThrow(dieId, this.grabPos.clone(), flickVel);
      return;
    }

    if (this.pointerDownInfo && ev.pointerId === this.pointerDownInfo.pointerId) {
      this.pointerDownInfo = null;
    }
  };

  private onKeyDown = (ev: KeyboardEvent): void => {
    const tag = (ev.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    this.callbacks.onAudioUnlock();

    if (ev.key === ' ' || ev.key === 'Enter') {
      ev.preventDefault();
      if (this.shakeModeActive) {
        this.callbacks.onPourFromShakeMode();
      } else {
        this.callbacks.onQuickCast();
      }
      return;
    }

    if (ev.key.toLowerCase() === 's' && !ev.ctrlKey && !ev.metaKey) {
      ev.preventDefault();
      this.callbacks.onToggleShakeMode();
      return;
    }

    if (ev.key.toLowerCase() === 't' && !ev.ctrlKey && !ev.metaKey && !ev.altKey && !ev.repeat) {
      ev.preventDefault();
      this.callbacks.onCycleStage();
    }
  };
}
