import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MotionCastController, type MotionRelease } from '../src/input/motionCastController';

const HZ = 60;
const DT_MS = 1000 / HZ;

/** A phone held upright facing the player: gravity reaction along device +y. */
interface Sample {
  acc: [number, number, number];
  /** Rotation rate (deg/s) about device x (beta), y (gamma), z (alpha). */
  rot?: [number, number, number];
}

describe('Motion cast controller', () => {
  let now = 0;
  let pickUps = 0;
  let putDowns = 0;
  let casts: MotionRelease[] = [];
  let ctrl: MotionCastController;

  const feed = (samples: Sample[]) => {
    for (const s of samples) {
      now += DT_MS;
      const [ax, ay, az] = s.acc;
      const [beta, gamma, alpha] = s.rot ?? [0, 0, 0];
      (ctrl as unknown as { onMotion: (ev: unknown) => void }).onMotion({
        acceleration: { x: ax, y: ay, z: az },
        accelerationIncludingGravity: { x: ax, y: ay + 9.81, z: az },
        rotationRate: { alpha, beta, gamma },
      });
    }
  };
  const still = (sec: number) => feed(Array.from({ length: Math.round(sec * HZ) }, () => ({ acc: [0, 0, 0] })));
  /** Sinusoidal shake along one device axis. */
  const shake = (axis: 0 | 1 | 2, amp: number, hz: number, sec: number) =>
    feed(
      Array.from({ length: Math.round(sec * HZ) }, (_, i) => {
        const a: [number, number, number] = [0, 0, 0];
        a[axis] = amp * Math.sin((2 * Math.PI * hz * i) / HZ);
        return { acc: a };
      })
    );
  /** A forward swing towards the table (device -z), then the stop at release. */
  const forwardThrow = (accel: number, flickDegPerSec = 0) =>
    feed([
      ...Array.from({ length: 10 }, () => ({ acc: [0, 0, -accel] as [number, number, number], rot: [-flickDegPerSec, 0, 0] as [number, number, number] })),
      ...Array.from({ length: 6 }, () => ({ acc: [0, 0, accel * 1.2] as [number, number, number] })),
    ]);

  beforeEach(() => {
    now = 1000;
    pickUps = 0;
    putDowns = 0;
    casts = [];
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    ctrl = new MotionCastController({
      onPickUp: () => {
        pickUps += 1;
        ctrl.setPhase('shaking');
        return true;
      },
      onCast: (r) => casts.push(r),
      onPutDown: () => {
        putDowns += 1;
        ctrl.setPhase('idle');
      },
    });
    ctrl.setPhase('idle');
    still(0.5);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('ignores a phone at rest or gently handled', () => {
    still(2);
    shake(0, 2, 2, 1);
    expect(pickUps).toBe(0);
    expect(ctrl.isReceiving).toBe(true);
  });

  it('picks the tray up when the phone is shaken', () => {
    shake(0, 20, 5, 0.4);
    expect(pickUps).toBe(1);
  });

  it('moves the tray with the hand while shaking', () => {
    shake(0, 20, 5, 0.6);
    let maxX = 0;
    for (let i = 0; i < 30; i++) {
      shake(0, 20, 5, 1 / HZ);
      maxX = Math.max(maxX, Math.abs(ctrl.getTrayTarget().offsetX));
    }
    expect(maxX).toBeGreaterThan(0.1);
    expect(Math.abs(ctrl.getTrayTarget().offsetZ)).toBeLessThan(0.05);
  });

  it('does not cast while the dice are rattled side to side or back and forth', () => {
    shake(0, 22, 5, 0.6);
    shake(0, 25, 5, 1.5);
    shake(2, 20, 5, 1.5);
    shake(1, 20, 5, 1.0);
    expect(pickUps).toBe(1);
    expect(casts).toHaveLength(0);
  });

  it('casts on a forward swing, down the table, harder for a harder swing', () => {
    shake(0, 22, 5, 0.6);
    forwardThrow(14);
    expect(casts).toHaveLength(1);
    const soft = casts[0]!;
    expect(soft.velocity.z).toBeLessThan(-3);
    expect(Math.abs(soft.velocity.x)).toBeLessThan(Math.abs(soft.velocity.z) * 0.5);

    ctrl.setPhase('idle');
    still(1);
    shake(0, 22, 5, 0.6);
    forwardThrow(28, 400);
    expect(casts).toHaveLength(2);
    expect(casts[1]!.velocity.length()).toBeGreaterThan(soft.velocity.length());
    expect(casts[1]!.strength).toBeGreaterThan(soft.strength);
  });

  it('puts the tray down after the phone is held still', () => {
    shake(0, 22, 5, 0.6);
    still(3.5);
    expect(putDowns).toBe(1);
    expect(casts).toHaveLength(0);
  });

  it('pours the dice out when the tray is tipped steeply forward', () => {
    shake(0, 22, 5, 0.6);
    still(0.3);
    // Tip the top of the phone away until it lies flat, screen up: gravity reaction moves to +z
    for (let i = 0; i <= 40; i++) {
      const a = (Math.min(i, 30) / 30) * (Math.PI / 2);
      now += DT_MS;
      (ctrl as unknown as { onMotion: (ev: unknown) => void }).onMotion({
        acceleration: { x: 0, y: 0, z: 0 },
        accelerationIncludingGravity: { x: 0, y: 9.81 * Math.cos(a), z: 9.81 * Math.sin(a) },
        rotationRate: { alpha: 0, beta: 0, gamma: 0 },
      });
    }
    expect(casts).toHaveLength(1);
    expect(casts[0]!.velocity.z).toBeLessThan(0);
  });

  /** Tips the top of the phone away to `deg` over `rampSec`, holds it for `holdSec`, with a forward hand acceleration. */
  const tipTo = (deg: number, rampSec: number, holdSec: number, forwardAccel = 0) => {
    const ramp = Math.round(rampSec * HZ);
    const total = ramp + Math.round(holdSec * HZ);
    for (let i = 1; i <= total; i++) {
      const a = (Math.min(i, ramp) / ramp) * deg * (Math.PI / 180);
      const lin = i <= ramp ? -forwardAccel : 0;
      now += DT_MS;
      (ctrl as unknown as { onMotion: (ev: unknown) => void }).onMotion({
        acceleration: { x: 0, y: 0, z: lin },
        accelerationIncludingGravity: { x: 0, y: 9.81 * Math.cos(a), z: 9.81 * Math.sin(a) + lin },
        rotationRate: { alpha: 0, beta: 0, gamma: 0 },
      });
    }
  };

  it('casts once the tray is tilted fully forward, without any swing', () => {
    shake(0, 22, 5, 0.6);
    still(0.3);
    tipTo(42, 0.4, 0.3);
    expect(casts).toHaveLength(1);
    expect(casts[0]!.velocity.z).toBeLessThan(-3);
  });

  it('does not cast on a partial tilt alone', () => {
    shake(0, 22, 5, 0.6);
    still(0.3);
    tipTo(32, 0.4, 1);
    expect(casts).toHaveLength(0);
  });

  it('casts on most of a tilt with a gentle forward motion', () => {
    shake(0, 22, 5, 0.6);
    still(0.3);
    tipTo(32, 0.3, 0.2, 3);
    expect(casts).toHaveLength(1);
    expect(casts[0]!.velocity.z).toBeLessThan(-3);
  });

  it('does not cast on a gentle forward motion without a tilt', () => {
    shake(0, 22, 5, 0.6);
    still(0.3);
    forwardThrow(3);
    still(0.5);
    expect(casts).toHaveLength(0);
  });
});
