import * as THREE from 'three';
import { TABLE_LAYOUT } from '../physics/rapierWorld';

export interface InteractionCallbacks {
  onAudioUnlock: () => void;
  onTrayDieClick: (dieId: string, modifiers: { ctrl: boolean; shift: boolean }) => void;
  onSelectAllTray: () => void;
  onQuickCastSelected: () => void;
  onToggleShakeMode: () => void;
  onPourFromShakeMode: () => void;
  canGrabDie: (dieId: string) => boolean;
  onSingleDieGrabStart: (dieId: string) => void;
  onSingleDieGrabMove: (dieId: string, hoverPos: THREE.Vector3, dtSec: number) => void;
  onSingleDieThrow: (dieId: string, releasePos: THREE.Vector3, flickVelocity: THREE.Vector3) => void;
  onSingleDieCancelToTray: (dieId: string) => void;
}

interface VelocitySample {
  timeMs: number;
  x: number;
  z: number;
}

/**
 * Handles 3D raycasting for:
 * - Click & Ctrl+Click / Shift+Click multi-selection in the Gelda tray
 * - Mouse movement inertia while Shake Mode is active + clicking arena to pour onto table
 * - Dragging & flick-throwing any single die with velocity tracking
 */
export class InteractionController {
  private raycaster = new THREE.Raycaster();
  private pointerNdc = new THREE.Vector2();
  private dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.65);
  private tablePlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private intersectPoint = new THREE.Vector3();

  private shakeModeActive = false;
  private shakeTarget = new THREE.Vector2(0, 0);
  private prevShakeNdc = new THREE.Vector2(0, 0);

  // Pointer down / drag state
  private pointerDownInfo: {
    pointerId: number;
    dieId: string | null;
    startX: number;
    startY: number;
    ctrl: boolean;
    shift: boolean;
  } | null = null;

  private activeGrabDieId: string | null = null;
  private grabPos = new THREE.Vector3();
  private velocityHistory: VelocitySample[] = [];
  private lastMoveMs = 0;

  public hoveredDieId: string | null = null;

  constructor(
    private readonly domElement: HTMLElement,
    private readonly camera: THREE.Camera,
    private readonly getInteractiveMeshes: () => THREE.Object3D[],
    private readonly callbacks: InteractionCallbacks
  ) {
    this.domElement.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('keydown', this.onKeyDown);
  }

  public setShakeMode(active: boolean): void {
    this.shakeModeActive = active;
    this.shakeTarget.set(0, 0);
  }

  public getShakeOffsets(): { x: number; z: number } {
    // Decay shake offset gently back toward rest when mouse stops moving
    this.shakeTarget.multiplyScalar(0.88);
    return { x: this.shakeTarget.x, z: this.shakeTarget.y };
  }

  private updateNdc(clientX: number, clientY: number): void {
    const rect = this.domElement.getBoundingClientRect();
    this.pointerNdc.x = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
  }

  private raycastDie(clientX: number, clientY: number): string | null {
    this.updateNdc(clientX, clientY);
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hits = this.raycaster.intersectObjects(this.getInteractiveMeshes(), false);
    if (hits.length > 0) {
      const dieId = hits[0]!.object.userData?.dieId as string | undefined;
      return dieId ?? null;
    }
    return null;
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

  private onPointerDown = (ev: PointerEvent): void => {
    if (ev.button !== 0) return;
    this.callbacks.onAudioUnlock();

    if (this.shakeModeActive) {
      // Clicking over the main Bog-Oak Arena while in Shake Mode pours the shaken dice onto the table!
      if (this.projectOntoTableFloor(ev.clientX, ev.clientY, this.intersectPoint)) {
        if (this.intersectPoint.x < TABLE_LAYOUT.arenaCenterX + TABLE_LAYOUT.arenaHalfWidth + 0.4) {
          this.callbacks.onPourFromShakeMode();
        }
      }
      return;
    }

    const hitDieId = this.raycastDie(ev.clientX, ev.clientY);
    this.pointerDownInfo = {
      pointerId: ev.pointerId,
      dieId: hitDieId,
      startX: ev.clientX,
      startY: ev.clientY,
      ctrl: ev.ctrlKey || ev.metaKey,
      shift: ev.shiftKey,
    };
  };

  private onPointerMove = (ev: PointerEvent): void => {
    this.updateNdc(ev.clientX, ev.clientY);

    if (this.shakeModeActive) {
      const dx = this.pointerNdc.x - this.prevShakeNdc.x;
      const dy = this.pointerNdc.y - this.prevShakeNdc.y;
      this.prevShakeNdc.copy(this.pointerNdc);
      this.shakeTarget.x = THREE.MathUtils.clamp(this.shakeTarget.x + dx * 6.5, -0.78, 0.78);
      this.shakeTarget.y = THREE.MathUtils.clamp(this.shakeTarget.y - dy * 6.5, -0.88, 0.88);
      this.domElement.style.cursor = 'grabbing';
      return;
    }

    this.prevShakeNdc.copy(this.pointerNdc);

    // Check if pointer down crosses 7px drag threshold to initiate Single-Die Mouse Grab & Flick
    if (
      this.pointerDownInfo &&
      !this.activeGrabDieId &&
      this.pointerDownInfo.dieId &&
      !this.pointerDownInfo.ctrl &&
      !this.pointerDownInfo.shift
    ) {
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
        this.grabPos.x = THREE.MathUtils.clamp(this.grabPos.x, -5.2, 7.2);
        this.grabPos.z = THREE.MathUtils.clamp(this.grabPos.z, -3.2, 3.2);
        this.grabPos.y = 1.72;

        this.velocityHistory.push({ timeMs: nowMs, x: this.grabPos.x, z: this.grabPos.z });
        const cutoff = nowMs - 95;
        while (this.velocityHistory.length > 2 && this.velocityHistory[0]!.timeMs < cutoff) {
          this.velocityHistory.shift();
        }

        this.callbacks.onSingleDieGrabMove(this.activeGrabDieId, this.grabPos, dtSec);
      }
      return;
    }

    // Hover feedback
    const hovered = this.raycastDie(ev.clientX, ev.clientY);
    this.hoveredDieId = hovered;
    this.domElement.style.cursor = hovered ? 'grab' : 'default';
  };

  private onPointerUp = (ev: PointerEvent): void => {
    if (this.activeGrabDieId) {
      const dieId = this.activeGrabDieId;
      this.activeGrabDieId = null;
      this.pointerDownInfo = null;
      this.domElement.style.cursor = 'default';

      // If released back over the Gelda staging tray on the right, cancel throw cleanly
      if (this.grabPos.x > TABLE_LAYOUT.arenaCenterX + TABLE_LAYOUT.arenaHalfWidth + 0.35) {
        this.callbacks.onSingleDieCancelToTray(dieId);
        return;
      }

      // Compute flick velocity from sliding 95ms history window
      const flickVel = new THREE.Vector3(0, 0, 0);
      if (this.velocityHistory.length >= 2) {
        const first = this.velocityHistory[0]!;
        const last = this.velocityHistory[this.velocityHistory.length - 1]!;
        const dt = Math.max(0.012, (last.timeMs - first.timeMs) / 1000);
        // If user paused >110ms before releasing, decay flick speed naturally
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
      const info = this.pointerDownInfo;
      this.pointerDownInfo = null;
      if (info.dieId) {
        this.callbacks.onTrayDieClick(info.dieId, { ctrl: info.ctrl, shift: info.shift });
      }
    }
  };

  private onKeyDown = (ev: KeyboardEvent): void => {
    // Ignore shortcuts when typing in formula or modifier inputs
    const tag = (ev.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    this.callbacks.onAudioUnlock();

    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'a') {
      ev.preventDefault();
      this.callbacks.onSelectAllTray();
      return;
    }

    if (ev.key === ' ' || ev.key === 'Enter') {
      ev.preventDefault();
      if (this.shakeModeActive) {
        this.callbacks.onPourFromShakeMode();
      } else {
        this.callbacks.onQuickCastSelected();
      }
      return;
    }

    if (ev.key.toLowerCase() === 's' && !ev.ctrlKey && !ev.metaKey) {
      ev.preventDefault();
      this.callbacks.onToggleShakeMode();
    }
  };
}
