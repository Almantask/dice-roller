import * as THREE from 'three';
import type { StagingArea } from '../stageTypes';
import { TREBUCHET_LAYOUT as L, pouchSlotRestInto } from './layout';

const scratch = new THREE.Vector3();

/**
 * The trebuchet's sling pouch: every die waits heaped in it (up to 16 in one layer, then a pyramid
 * of 30). It has no Shake Mode: the player winds the arm back by the pouch and lets go instead.
 */
export const POUCH_STAGING: StagingArea = {
  id: 'trebuchet-pouch',
  name: 'Sling Pouch',
  balticName: 'Svaidyklės Krepšys',
  capacity: 30,
  slotFloorY: (i, n) => pouchSlotRestInto(i, n, scratch).y - L.heapFloorH,
  slotPositionInto: pouchSlotRestInto,

  // The arm's swing is the stage's launcher, posed from the roll clock
  releaseAnimation: {
    durationSec: 0,
    playOnCast: false,
    poseInto(_remainingSec, restPos, outPos, outQuat) {
      outPos.copy(restPos);
      outQuat.identity();
    },
  },
};
