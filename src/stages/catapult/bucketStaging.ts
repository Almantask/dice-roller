import * as THREE from 'three';
import type { StagingArea } from '../stageTypes';
import { CATAPULT_LAYOUT as L, bucketSlotRestInto } from './layout';

const scratch = new THREE.Vector3();

/**
 * The catapult's bucket: every die waits heaped in it (up to 16 in one layer, then a pyramid of
 * 30). It has no Shake Mode: the player draws the arm back by the bucket and lets go instead.
 */
export const BUCKET_STAGING: StagingArea = {
  id: 'catapult-bucket',
  name: 'Catapult Bucket',
  balticName: 'Katapultos Šaukštas',
  capacity: 30,
  slotFloorY: (i, n) => bucketSlotRestInto(i, n, scratch).y - L.heapFloorH,
  slotPositionInto: bucketSlotRestInto,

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
