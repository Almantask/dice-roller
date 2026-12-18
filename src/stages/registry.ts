import { PINBALL_STAGE } from './pinball';
import { THUNDER_OAK_STAGE } from './thunderOak';
import { TREBUCHET_STAGE } from './trebuchet';
import { DICE_TOWER_STAGE } from './diceTower';
import { OAK_TABLE_STAGE } from './oakTable';
import { OPEN_TABLE_STAGE } from './openTable';
import { ROLLING_BOWL_STAGE } from './rollingBowl';
import { CUPPED_HANDS_STAGE } from './cuppedHands';
import { SLINGSHOT_STAGE } from './slingshot';
import { OUBLIETTE_STAGE } from './oubliette';
import { DUNGEON_CRAWL_STAGE } from './dungeonCrawl';
import { GARDEN_PATH_STAGE } from './gardenPath';
import { KRAKEN_STAGE } from './kraken';
import { GRAVITY_SLINGSHOT_STAGE } from './gravitySlingshot';
import { UNLIT_ROOM_STAGE } from './unlitRoom';
import { CHAIN_REACTION_STAGE } from './chainReaction';
import type { RollingStage } from './stageTypes';

/** Every rolling stage (also used to name stages in old roll history records). */
export const STAGES: readonly RollingStage[] = [
  OAK_TABLE_STAGE,
  DICE_TOWER_STAGE,
  ROLLING_BOWL_STAGE,
  OPEN_TABLE_STAGE,
  TREBUCHET_STAGE,
  PINBALL_STAGE,
  THUNDER_OAK_STAGE,
  CUPPED_HANDS_STAGE,
  SLINGSHOT_STAGE,
  OUBLIETTE_STAGE,
  DUNGEON_CRAWL_STAGE,
  GARDEN_PATH_STAGE,
  KRAKEN_STAGE,
  GRAVITY_SLINGSHOT_STAGE,
  UNLIT_ROOM_STAGE,
  CHAIN_REACTION_STAGE,
];

/** The phone app offers every stage but the rolling bowl. */
const NATIVE_STAGES: readonly RollingStage[] = [
  OPEN_TABLE_STAGE,
  DICE_TOWER_STAGE,
  TREBUCHET_STAGE,
  PINBALL_STAGE,
  THUNDER_OAK_STAGE,
  CUPPED_HANDS_STAGE,
  SLINGSHOT_STAGE,
  OUBLIETTE_STAGE,
  DUNGEON_CRAWL_STAGE,
  GARDEN_PATH_STAGE,
  KRAKEN_STAGE,
  GRAVITY_SLINGSHOT_STAGE,
  UNLIT_ROOM_STAGE,
  CHAIN_REACTION_STAGE,
];

/** True inside the Capacitor Android/iOS shell (not in a browser). */
export function isNativeApp(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return Boolean(cap?.isNativePlatform?.());
}

/** Stages offered on a platform, in picker order; the first is the default. */
export function stagesFor(native: boolean): readonly RollingStage[] {
  return native ? NATIVE_STAGES : STAGES;
}

/** Stages offered here, in picker order. */
export const AVAILABLE_STAGES: readonly RollingStage[] = stagesFor(isNativeApp());

export const DEFAULT_STAGE: RollingStage = AVAILABLE_STAGES[0]!;

/** The offered stage with this id; anything else (unknown, or not offered here) gives the default. */
export function getStage(id: string | null | undefined): RollingStage {
  return AVAILABLE_STAGES.find((s) => s.id === id) ?? DEFAULT_STAGE;
}
