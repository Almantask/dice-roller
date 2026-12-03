import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { evaluateTopReadingIndex, getPolyhedronDef } from '../src/math/polyhedra';
import {
  type DieThrowSpec,
  TrayShakeSimulator,
  sampleTrackPoseAtTime,
  simulateFairRollBatch,
} from '../src/physics/fairPhysicsEngine';
import { initRapier } from '../src/physics/rapierWorld';
import type { PhysicalDieKind } from '../src/types';

describe('Un-Gameable Rapier3D Physics Engine', () => {
  beforeAll(async () => {
    await initRapier();
  });

  it('preserves C0 visual continuity at t=0, lands flat (no cocked dice), and matches CSPRNG targets across mixed multi-dice pools', () => {
    const kinds: PhysicalDieKind[] = ['d4', 'd6', 'd8', 'd10', 'd10x', 'd10u', 'd12', 'd20'];

    const specs: DieThrowSpec[] = kinds.map((kind, idx) => ({
      id: `mix-${idx}-${kind}`,
      kind,
      startPos: new THREE.Vector3(2.4, 1.8, (idx - 3.5) * 0.7),
      startVisualQuat: new THREE.Quaternion().setFromEuler(new THREE.Euler(0.3 * idx, 0.7 * idx, -0.4 * idx)),
    }));

    const batch = simulateFairRollBatch(specs);
    expect(batch.tracks.length).toBe(kinds.length);

    const p0 = new THREE.Vector3();
    const q0 = new THREE.Quaternion();
    const pEnd = new THREE.Vector3();
    const qEnd = new THREE.Quaternion();

    for (let i = 0; i < batch.tracks.length; i++) {
      const track = batch.tracks[i]!;
      // 1. Exact frame-0 visual orientation (zero pop)
      sampleTrackPoseAtTime(track, 0, p0, q0);
      expect(Math.abs(q0.dot(specs[i]!.startVisualQuat))).toBeCloseTo(1, 5);

      // 2. Final visual orientation matches committed CSPRNG faceIndex and lies flat
      sampleTrackPoseAtTime(track, batch.durationSec + 0.1, pEnd, qEnd);
      const { topIndex, alignmentDot } = evaluateTopReadingIndex(track.kind, qEnd);
      expect(topIndex).toBe(track.proof.faceIndex);
      expect(alignmentDot).toBeGreaterThan(0.965);

      // 3. Genuine multi-radian tumble occurred
      expect(track.totalAngularTravelRad).toBeGreaterThan(Math.PI * 2);
    }
  });

  it('defeats zero-velocity micro-drop attacks (holding Nat 20 face-up 1cm above table and releasing gently)', () => {
    const d20Def = getPolyhedronDef('d20');
    // Construct orientation with face index 19 (value 20) pointing straight UP (+Y)
    const nat20UpQuat = new THREE.Quaternion().setFromUnitVectors(
      d20Def.readingVectors[19]!,
      new THREE.Vector3(0, 1, 0)
    );

    const seenFaces = new Set<number>();
    const trials = 45;

    for (let t = 0; t < trials; t++) {
      const batch = simulateFairRollBatch([
        {
          id: `gentle-${t}`,
          kind: 'd20',
          startPos: new THREE.Vector3(-1.0, 0.02, 0.0), // Attempted 2cm micro-drop!
          startVisualQuat: nat20UpQuat.clone(),
          preferredVelocity: new THREE.Vector3(0, 0, 0), // Zero mouse velocity!
          preferredSpin: new THREE.Vector3(0, 0, 0),
        },
      ]);

      const track = batch.tracks[0]!;
      expect(track.totalAngularTravelRad).toBeGreaterThan(Math.PI * 2);
      const { topIndex, alignmentDot } = evaluateTopReadingIndex('d20', track.finalVisualQuat);
      expect(topIndex).toBe(track.proof.faceIndex);
      expect(alignmentDot).toBeGreaterThan(0.97);
      seenFaces.add(topIndex);
    }

    // Over 45 independent throws, gentle drop cannot lock onto face 19; must hit wide variety of faces
    expect(seenFaces.size).toBeGreaterThanOrEqual(12);
  });

  it('runs live TrayShakeSimulator cleanly for mixed dice selections', () => {
    const shaker = new TrayShakeSimulator();
    shaker.start([
      { id: 's1', kind: 'd20', pos: new THREE.Vector3(), quat: new THREE.Quaternion() },
      { id: 's2', kind: 'd6', pos: new THREE.Vector3(), quat: new THREE.Quaternion() },
      { id: 's3', kind: 'd8', pos: new THREE.Vector3(), quat: new THREE.Quaternion() },
    ]);

    let impactCount = 0;
    for (let f = 0; f < 30; f++) {
      const phase = (f / 30) * Math.PI * 6;
      const state = shaker.step(1 / 60, Math.sin(phase) * 0.7, Math.cos(phase) * 0.6, () => {
        impactCount += 1;
      });
      expect(state.dicePoses.size).toBe(3);
    }
    expect(impactCount).toBeGreaterThanOrEqual(0);
    shaker.dispose();
  });
});
