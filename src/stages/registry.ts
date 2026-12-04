import { DICE_TOWER_STAGE } from './diceTower';
import { HORN_CUP_STAGE } from './hornCup';
import { OAK_TABLE_STAGE } from './oakTable';
import { ROLLING_BOWL_STAGE } from './rollingBowl';
import type { RollingStage } from './stageTypes';

/** Every selectable rolling stage, in picker order. */
export const STAGES: readonly RollingStage[] = [OAK_TABLE_STAGE, DICE_TOWER_STAGE, ROLLING_BOWL_STAGE, HORN_CUP_STAGE];

export const DEFAULT_STAGE: RollingStage = OAK_TABLE_STAGE;

export function getStage(id: string | null | undefined): RollingStage {
  return STAGES.find((s) => s.id === id) ?? DEFAULT_STAGE;
}
