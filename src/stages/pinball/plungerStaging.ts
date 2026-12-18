import type { StagingArea } from '../stageTypes';
import { pinballSlotFloorY, pinballSlotPositionInto } from './layout';

/**
 * The pinball machine's shooter breech and multiball feeder shelf: Die 0 waits right on the brass
 * plunger tip inside the shooter lane, while extra dice (1..29) wait in neat rows along the right
 * flank ready for rapid-fire multiball. No Shake Mode: the player pulls the plunger back by hand.
 */
export const PLUNGER_STAGING: StagingArea = {
  id: 'pinball-plunger',
  name: 'Shooter Plunger',
  balticName: 'Spyruoklinis Stūmoklis',
  capacity: 30,
  slotFloorY: (i) => pinballSlotFloorY(i),
  slotPositionInto: pinballSlotPositionInto,

  // The plunger's pull and snap are driven by the stage's launcher on the roll clock
  releaseAnimation: {
    durationSec: 0,
    playOnCast: false,
    poseInto(_remainingSec, restPos, outPos, outQuat) {
      outPos.copy(restPos);
      outQuat.identity();
    },
  },
};
