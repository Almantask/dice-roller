import * as THREE from 'three';
import type { StagingArea } from '../stageTypes';
import { OAK_LAYOUT as L } from './layout';

const SLOTS_PER_ROW = L.altarSlotsPerSide * 2;

/**
 * Slot `i` on the flat offering stones (zero allocation). Slots fill the front row first,
 * alternating between the left and right flank of the clearing, nearest the oak first.
 */
export function altarSlotPositionInto(i: number, _n: number, out: THREE.Vector3): THREE.Vector3 {
  const row = L.altarRows[Math.min(L.altarRows.length - 1, Math.floor(i / SLOTS_PER_ROW))]!;
  const within = i % SLOTS_PER_ROW;
  const side = within % 2 === 0 ? -1 : 1;
  const k = Math.floor(within / 2);
  return out.set(side * (L.altarInnerX + k * L.altarSlotStep), L.altarTopY + 0.42, row);
}

/** Offering stones (aukurai) on both flanks of the clearing. There is no Shake Mode: the crown is the shaker. */
export const ALTAR_STAGING: StagingArea = {
  id: 'oak-altars',
  name: 'Offering Stones',
  balticName: 'Aukurai',
  capacity: SLOTS_PER_ROW * L.altarRows.length,
  slotFloorY: () => L.altarTopY,
  slotPositionInto: altarSlotPositionInto,

  releaseAnimation: {
    durationSec: 0.4,
    playOnCast: false,
    poseInto(_remainingSec, restPos, outPos, outQuat) {
      outPos.copy(restPos);
      outQuat.identity();
    },
  },
};
