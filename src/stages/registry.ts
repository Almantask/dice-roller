import { DICE_TOWER_STAGE } from './diceTower';
import { OAK_TABLE_STAGE } from './oakTable';
import type { RollingStage } from './stageTypes';

/** Every selectable rolling stage, in picker order. */
export const STAGES: readonly RollingStage[] = [OAK_TABLE_STAGE, DICE_TOWER_STAGE];

export const DEFAULT_STAGE: RollingStage = OAK_TABLE_STAGE;

export function getStage(id: string | null | undefined): RollingStage {
  return STAGES.find((s) => s.id === id) ?? DEFAULT_STAGE;
}
