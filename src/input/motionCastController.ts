import * as THREE from 'three';
import type { ShakerPoseTarget } from '../stages/stageTypes';

/**
 * Turns the phone's motion sensors into a hand-held tray: the phone IS the tray.
 *
 * - Moving or shaking the phone moves the tray the same way (a damped spring driven by the phone's
 *   linear acceleration, so it follows real hand displacement without integration drift).
 * - Tilting the phone tilts the tray, so the dice slide to the low side.
 * - A cast is detected the way a real one happens: the hand swings forward (and usually flicks
 *   the wrist forward), then decelerates. The dice leave at that release point, with the hand's
 *   speed and direction at that moment.
 * - Tipping the tray all the way forward also casts (the dice slide out over the far lip), and so
 *   does tipping it most of the way while the hand moves gently forward.
 *
 * Device axes (W3C): x to the right of the screen, y to its top, z out of the screen. Everything is
 * re-expressed in a gravity-aligned frame of the hand: right, up, and forward (the horizontal
 * direction the back of the phone faces, i.e. towards the table). Scene axes: x right, y up, -z
 * down the table, so scene = (right, up, -forward).
 */

/** What the motion is doing to the tray this frame (scene units, relative to the hold pose). */
export interface MotionTrayTarget extends ShakerPoseTarget {
  offsetX: number;
  offsetZ: number;
}

export interface MotionRelease {
  /** Launch velocity of the dice in scene units/s. */
  velocity: THREE.Vector3;
  /** Wrist rotation at release (scene rad/s). */
  spin: THREE.Vector3;
  /** 0..1 how hard the cast was (for sound and haptics). */
  strength: number;
}

export interface MotionCastCallbacks {
  /** The resting tray was shaken: pick it up. Return false if it could not be picked up. */
  onPickUp: () => boolean;
  /** The tray was cast. */
  onCast: (release: MotionRelease) => void;
  /** The phone was held still for a while during shaking: put the tray back down. */
  onPutDown: () => void;
}

export type MotionPhase = 'idle' | 'shaking' | 'busy';

// ---- Tuning (SI units unless noted) ----
/** Scene units per metre of hand movement, for the tray's sway. */
const TRAY_UNITS_PER_METRE = 12;
/** The tray spring: natural frequency (Hz) and damping ratio. */
const SPRING_HZ = 1.6;
const SPRING_ZETA = 0.75;
/** Smoothed linear acceleration (m/s²) that counts as "being shaken". */
const PICKUP_ACCEL = 6.5;
const PICKUP_HOLD_SEC = 0.12;
/** Smoothed linear acceleration below which the phone counts as still. */
const STILL_ACCEL = 1.0;
const PUT_DOWN_AFTER_STILL_SEC = 3.0;
/** A cast needs this forward hand speed (m/s) at release… */
const THROW_SPEED = 1.15;
/** …or this much with a forward wrist flick of at least FLICK_RATE rad/s. */
const THROW_SPEED_WITH_FLICK = 0.6;
const FLICK_RATE = 5.5;
/** Deceleration (m/s²) that marks the release point of a swing. */
const RELEASE_DECEL = 2.5;
/** Ignore casts right after pick-up (the pick-up shake itself). */
const MIN_SHAKE_BEFORE_CAST_SEC = 0.45;
/** Phone pitch (rad) past where the tray was picked up that tips the tray fully forward. */
const FULL_TILT_PITCH = 0.6 / 0.85; // the tray's tilt limit over TILT_GAIN
/** Fraction of the full forward tilt that casts on its own… */
const TIP_FULL = 0.95;
/** …and the fraction that casts with a gentle forward hand motion (m/s) in the last moment. */
const TIP_WITH_MOTION = 0.75;
const GENTLE_FORWARD_SPEED = 0.25;
const GENTLE_FORWARD_WINDOW_SEC = 0.4;
/** How long the tip must be held before the dice slide out. */
const POUR_HOLD_SEC = 0.15;
/** Hand speed (m/s) a tipped-out cast leaves with, before any forward motion is added. */
const TIP_CAST_SPEED = 0.7;
/** Scene units/s of dice launch speed per m/s of hand speed. */
const LAUNCH_GAIN = 5.2;
/** Slowest and fastest dice launch (scene units/s) a cast can give. */
const MIN_LAUNCH = 3.5;
const MAX_LAUNCH = 28;
/** Leaky-integrator time constant for the hand's velocity (s). */
const VELOCITY_LEAK_SEC = 0.35;
const TILT_GAIN = 0.85;

const DEG = Math.PI / 180;

export class MotionCastController {
  private enabled = false;
  private receiving = false;
  private phase: MotionPhase = 'idle';
  private lastEventMs = 0;

  // Gravity reaction ("up") in device coordinates, and the hand frame built from it
  private readonly gUp = new THREE.Vector3(0, 9.81, 0);
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly forward = new THREE.Vector3(0, 0, -1);
  private readonly right = new THREE.Vector3(1, 0, 0);

  private readonly linDev = new THREE.Vector3();
  private readonly aScene = new THREE.Vector3();
  private readonly omegaDev = new THREE.Vector3();
  private readonly omegaScene = new THREE.Vector3();
  /** Hand velocity estimate in scene axes (m/s). */
  private readonly vScene = new THREE.Vector3();
  private peakForwardSpeed = 0;

  // Tray spring state (scene units)
  private readonly off = new THREE.Vector3();
  private readonly offVel = new THREE.Vector3();
  private readonly target: MotionTrayTarget = { offsetX: 0, offsetZ: 0, liftY: 0, tiltX: 0, tiltZ: 0 };

  private energy = 0;
  private aboveSec = 0;
  private stillSec = 0;
  private pourSec = 0;
  private sinceForwardSec = Infinity;
  private shakeSec = 0;
  private cooldownSec = 0;
  private pitch0 = 0;
  private roll0 = 0;
  private pitch = 0;
  private roll = 0;

  private readonly tmp = new THREE.Vector3();

  constructor(private readonly callbacks: MotionCastCallbacks) {}

  /** Whether this browser exposes motion events at all (a desktop usually exposes but never fires them). */
  static isAvailable(): boolean {
    return typeof window !== 'undefined' && 'DeviceMotionEvent' in window;
  }

  /**
   * Whether motion sits behind `requestPermission` (iOS Safari, and also recent Chrome, which
   * grants it at once without a tap).
   */
  static needsPermission(): boolean {
    const dme = (window as unknown as { DeviceMotionEvent?: { requestPermission?: unknown } }).DeviceMotionEvent;
    return typeof dme?.requestPermission === 'function';
  }

  /**
   * Starts listening. Harmless where no sensor reports (desktop) or where readings wait for a
   * permission (iOS): nothing arrives until `requestAccess` is granted.
   */
  listen(): void {
    if (this.enabled || !MotionCastController.isAvailable()) return;
    window.addEventListener('devicemotion', this.onMotion);
    this.enabled = true;
  }

  /** Asks for motion access where the browser gates it (iOS needs this from a tap). */
  async requestAccess(): Promise<boolean> {
    this.listen();
    if (!MotionCastController.needsPermission()) return this.enabled;
    try {
      const dme = window.DeviceMotionEvent as unknown as { requestPermission: () => Promise<string> };
      return (await dme.requestPermission()) === 'granted';
    } catch {
      return false;
    }
  }

  disable(): void {
    window.removeEventListener('devicemotion', this.onMotion);
    this.enabled = false;
    this.receiving = false;
  }

  /** True once real sensor readings have arrived (a desktop never gets here). */
  get isReceiving(): boolean {
    return this.receiving;
  }

  get isEnabled(): boolean {
    return this.enabled;
  }

  /** Tells the controller what the app is doing: idle (tray resting), shaking, or busy (rolling). */
  setPhase(phase: MotionPhase): void {
    if (phase === this.phase) return;
    this.phase = phase;
    if (phase === 'shaking') {
      this.shakeSec = 0;
      this.stillSec = 0;
      this.pourSec = 0;
      this.sinceForwardSec = Infinity;
      this.peakForwardSpeed = 0;
      this.pitch0 = this.pitch;
      this.roll0 = this.roll;
      this.off.set(0, 0, 0);
      this.offVel.set(0, 0, 0);
    } else {
      this.cooldownSec = 0.6;
      this.aboveSec = 0;
    }
  }

  /** The tray's pose target this frame (scene units / radians, relative to the hold pose). */
  getTrayTarget(): MotionTrayTarget {
    return this.target;
  }

  private onMotion = (ev: DeviceMotionEvent): void => {
    const aig = ev.accelerationIncludingGravity;
    if (!aig || aig.x === null || aig.y === null || aig.z === null) return;
    const now = performance.now();
    const dt = this.lastEventMs ? THREE.MathUtils.clamp((now - this.lastEventMs) / 1000, 0.004, 0.06) : 0.016;
    this.lastEventMs = now;
    this.receiving = true;

    // 1. Gravity and linear acceleration in device coordinates
    const acc = ev.acceleration;
    if (acc && acc.x !== null && acc.y !== null && acc.z !== null) {
      // The OS has already separated gravity (sensor fusion): use it exactly
      this.linDev.set(acc.x, acc.y, acc.z);
      this.tmp.set(aig.x - acc.x, aig.y - acc.y, aig.z - acc.z);
      this.gUp.lerp(this.tmp, Math.min(1, dt / 0.05));
    } else {
      // No fused data: low-pass the raw reading for gravity, the rest is the hand's motion
      this.tmp.set(aig.x, aig.y, aig.z);
      this.gUp.lerp(this.tmp, Math.min(1, dt / 0.3));
      this.linDev.set(aig.x - this.gUp.x, aig.y - this.gUp.y, aig.z - this.gUp.z);
    }

    // 2. Hand frame: up from gravity; forward is where the back of the phone faces (or its top, flat)
    if (this.gUp.lengthSq() > 1) this.up.copy(this.gUp).normalize();
    this.forward.set(0, 0, -1).addScaledVector(this.up, this.up.z); // (0,0,-1) minus its up part
    if (this.forward.lengthSq() < 0.12) {
      this.forward.set(0, 1, 0).addScaledVector(this.up, -this.up.y);
    }
    this.forward.normalize();
    this.right.crossVectors(this.forward, this.up).normalize();

    this.aScene.set(this.linDev.dot(this.right), this.linDev.dot(this.up), -this.linDev.dot(this.forward));

    const rr = ev.rotationRate;
    if (rr && rr.alpha !== null && rr.beta !== null && rr.gamma !== null) {
      this.omegaDev.set(rr.beta * DEG, rr.gamma * DEG, rr.alpha * DEG);
      this.omegaScene.set(this.omegaDev.dot(this.right), this.omegaDev.dot(this.up), -this.omegaDev.dot(this.forward));
    } else {
      this.omegaScene.set(0, 0, 0);
    }

    // Phone attitude (device coordinates): pitch grows as its top tips away, roll as it turns clockwise
    this.pitch = Math.atan2(this.up.z, this.up.y);
    this.roll = Math.atan2(-this.up.x, Math.hypot(this.up.y, this.up.z));

    // 3. Smoothed shake energy and the hand's velocity (leaky integration: no long-term drift)
    const aMag = this.aScene.length();
    this.energy += (aMag - this.energy) * Math.min(1, dt / 0.12);
    this.vScene.addScaledVector(this.aScene, dt).multiplyScalar(Math.exp(-dt / VELOCITY_LEAK_SEC));

    if (this.cooldownSec > 0) this.cooldownSec -= dt;

    if (this.phase === 'idle') {
      this.updateIdle(dt);
    } else if (this.phase === 'shaking') {
      this.updateShaking(dt);
    }
  };

  private updateIdle(dt: number): void {
    if (this.cooldownSec > 0) return;
    this.aboveSec = this.energy > PICKUP_ACCEL ? this.aboveSec + dt : 0;
    if (this.aboveSec >= PICKUP_HOLD_SEC) {
      this.aboveSec = 0;
      if (this.callbacks.onPickUp()) this.setPhase('shaking');
      else this.cooldownSec = 0.8;
    }
  }

  private updateShaking(dt: number): void {
    this.shakeSec += dt;

    // Tray sway: a damped spring driven by the hand's acceleration (follows real displacement)
    const w = 2 * Math.PI * SPRING_HZ;
    const k = w * w;
    const c = 2 * SPRING_ZETA * w;
    const g = TRAY_UNITS_PER_METRE;
    this.offVel.x += (this.aScene.x * g - k * this.off.x - c * this.offVel.x) * dt;
    this.offVel.y += (this.aScene.y * g - k * this.off.y - c * this.offVel.y) * dt;
    this.offVel.z += (this.aScene.z * g - k * this.off.z - c * this.offVel.z) * dt;
    this.off.addScaledVector(this.offVel, dt);
    this.off.set(
      THREE.MathUtils.clamp(this.off.x, -1, 1),
      THREE.MathUtils.clamp(this.off.y, -0.5, 0.6),
      THREE.MathUtils.clamp(this.off.z, -0.9, 0.9)
    );

    const dPitch = this.pitch - this.pitch0;
    const dRoll = this.roll - this.roll0;
    this.target.offsetX = this.off.x;
    this.target.offsetZ = this.off.z;
    this.target.liftY = this.off.y;
    // Top of the phone tipping away dips the tray's far edge; turning it clockwise dips its right edge
    this.target.tiltX = THREE.MathUtils.clamp(-dPitch * TILT_GAIN, -0.6, 0.6);
    this.target.tiltZ = THREE.MathUtils.clamp(-dRoll * TILT_GAIN, -0.6, 0.6);

    // Put the tray down after holding the phone still for a while
    this.stillSec = this.energy < STILL_ACCEL ? this.stillSec + dt : 0;
    if (this.stillSec > PUT_DOWN_AFTER_STILL_SEC) {
      this.stillSec = 0;
      this.callbacks.onPutDown();
      return;
    }

    if (this.shakeSec < MIN_SHAKE_BEFORE_CAST_SEC) return;

    // Cast: a forward swing (often with a forward wrist flick) reaching its release point
    const forwardSpeed = -this.vScene.z;
    const lateralSpeed = this.vScene.x;
    const forwardAccel = -this.aScene.z;
    const flick = Math.max(0, -this.omegaScene.x); // top of the phone rotating away = negative about x
    this.peakForwardSpeed = forwardSpeed > 0 ? Math.max(this.peakForwardSpeed * 0.98, forwardSpeed) : 0;

    const forwardDominant = forwardSpeed > Math.abs(lateralSpeed) * 0.8;
    const fastEnough =
      this.peakForwardSpeed > THROW_SPEED || (this.peakForwardSpeed > THROW_SPEED_WITH_FLICK && flick > FLICK_RATE);
    const releasing = forwardAccel < -RELEASE_DECEL || flick > FLICK_RATE * 1.4;
    if (forwardDominant && fastEnough && releasing) {
      this.cast(this.peakForwardSpeed, lateralSpeed, Math.max(0, this.vScene.y), flick);
      return;
    }

    // Tip-out: tipping the tray fully forward (or most of the way while the hand moves gently
    // forward) lets the dice slide out over the far lip
    this.sinceForwardSec =
      forwardDominant && forwardSpeed > GENTLE_FORWARD_SPEED ? 0 : this.sinceForwardSec + dt;
    const gentleForward = this.sinceForwardSec < GENTLE_FORWARD_WINDOW_SEC;
    const tilt = dPitch / FULL_TILT_PITCH;
    const tipping = tilt >= TIP_FULL || (tilt >= TIP_WITH_MOTION && gentleForward);
    this.pourSec = tipping ? this.pourSec + dt : 0;
    if (this.pourSec > POUR_HOLD_SEC) {
      this.pourSec = 0;
      const handSpeed = gentleForward ? Math.max(0, this.peakForwardSpeed, forwardSpeed) : 0;
      this.cast(TIP_CAST_SPEED + handSpeed, lateralSpeed * 0.5, 0, 0);
    }
  }

  private cast(forwardSpeed: number, lateralSpeed: number, upSpeed: number, flick: number): void {
    const hand = Math.hypot(forwardSpeed, lateralSpeed);
    const launch = THREE.MathUtils.clamp(hand * LAUNCH_GAIN + flick * 0.25, MIN_LAUNCH, MAX_LAUNCH);
    const aim = Math.atan2(lateralSpeed, forwardSpeed);
    const velocity = new THREE.Vector3(
      Math.sin(aim) * launch,
      THREE.MathUtils.clamp(1.2 + upSpeed * 3 + flick * 0.08, 0.8, 4.5),
      -Math.cos(aim) * launch
    );
    const spin = this.omegaScene.clone().multiplyScalar(1.5);
    const strength = THREE.MathUtils.clamp((launch - MIN_LAUNCH) / (MAX_LAUNCH - MIN_LAUNCH), 0, 1);
    this.phase = 'busy';
    this.vScene.set(0, 0, 0);
    this.peakForwardSpeed = 0;
    this.callbacks.onCast({ velocity, spin, strength });
  }
}
