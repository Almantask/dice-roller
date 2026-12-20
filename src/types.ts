export type PoolDieType = 'd4' | 'd6' | 'd8' | 'd10' | 'd100' | 'd12' | 'd20';

export type ThemeMode = 'dark' | 'light';

export type GraphicsMode = 'visuals' | 'performance';

export type PhysicalDieKind = 'd4' | 'd6' | 'd8' | 'd10' | 'd10x' | 'd10u' | 'd12' | 'd20';

export type DiceMaterialSkin =
  | 'bone'
  | 'amber'
  | 'white_amber'
  | 'iron'
  | 'silver'
  | 'oak'
  | 'jade_stone'
  | 'crimson_horn';

export interface DiceSkinInfo {
  id: DiceMaterialSkin;
  name: string;
  balticName: string;
  swatchCss: string;
}

export const DICE_SKIN_CATALOG: readonly DiceSkinInfo[] = [
  {
    id: 'bone',
    name: 'Antler Bone',
    balticName: 'Briedžio Ragas',
    swatchCss: 'radial-gradient(circle at 35% 35%, #f5ead6, #c4ad86 72%, #7a5c3c)',
  },
  {
    id: 'amber',
    name: 'Baltic Amber',
    balticName: 'Baltijos Gintaras',
    swatchCss: 'radial-gradient(circle at 32% 30%, #ffd269, #df7b16 65%, #7a2902)',
  },
  {
    id: 'white_amber',
    name: 'Royal White Amber',
    balticName: 'Karališkasis Gintaras',
    swatchCss: 'radial-gradient(circle at 35% 32%, #fff8e6, #ebb454 68%, #9e5810)',
  },
  {
    id: 'iron',
    name: 'Bog Iron',
    balticName: 'Pelkių Geležis',
    swatchCss: 'radial-gradient(circle at 35% 35%, #68707d, #272b33 68%, #c9934b)',
  },
  {
    id: 'silver',
    name: 'Silver & Niello',
    balticName: 'Sidabras',
    swatchCss: 'radial-gradient(circle at 32% 32%, #ffffff, #aeb8c4 65%, #2b3038)',
  },
  {
    id: 'oak',
    name: 'Sacred Oak',
    balticName: 'Šventasis Ąžuolas',
    swatchCss: 'radial-gradient(circle at 35% 35%, #5c3d28, #24160e 75%, #dce2e8)',
  },
  {
    id: 'jade_stone',
    name: 'Žaltys Stone',
    balticName: 'Žalčio Akmuo',
    swatchCss: 'radial-gradient(circle at 34% 32%, #3d7054, #142b1e 72%, #e8b658)',
  },
  {
    id: 'crimson_horn',
    name: 'Crimson Horn',
    balticName: 'Dažytas Ragas',
    swatchCss: 'radial-gradient(circle at 34% 32%, #9e2c25, #360b09 74%, #f0c265)',
  },
];

export type RollAdvantageMode = 'normal' | 'advantage' | 'disadvantage';

export type CastMethod = 'cast' | 'shaken' | 'thrown' | 'launched';

export type DicePoolCounts = Record<PoolDieType, number>;

export interface CsprngDrawProof {
  dieId: string;
  kind: PhysicalDieKind;
  sides: number;
  faceIndex: number; // 0 .. sides-1
  faceValue: number; // Displayed numeric value (e.g., 1..20, or 0..90 for d10x, 0..9 for d10u)
  rawUint32Hex: string;
  rejectionAttempts: number;
}

export interface StagedDie {
  id: string;
  kind: PhysicalDieKind;
  poolOrigin: PoolDieType;
  pairId?: string; // Links d10x + d10u for a d100 roll
  traySlotIndex: number;
}

export interface IndividualDieResult {
  dieId: string;
  kind: PhysicalDieKind;
  poolOrigin: PoolDieType;
  pairId?: string;
  faceIndex: number;
  rawValue: number;
  label: string;
  dropped?: boolean;
  isCritSuccess?: boolean;
  isCritFailure?: boolean;
  isMaxFace?: boolean;
}

export interface EvaluatedGroupResult {
  dieType: PoolDieType;
  values: {
    value: number;
    label: string;
    dropped?: boolean;
    isCritSuccess?: boolean;
    isCritFailure?: boolean;
    detail?: string; // Language-neutral note, e.g. "(40 + 7)" for a paired d100
    /** Translated note for a d10 of a d100 pair thrown on its own (shown in place of `detail`). */
    note?: { kind: 'tensDie' } | { kind: 'unitsFace'; face: string };
  }[];
  subtotal: number;
}

export interface RollRecord {
  id: string;
  rollNumber: number;
  timestamp: number;
  formula: string;
  castMethod: CastMethod;
  advantageMode: RollAdvantageMode;
  modifier: number;
  poolCounts: DicePoolCounts;
  diceResults: IndividualDieResult[];
  groups: EvaluatedGroupResult[];
  diceSubtotal: number;
  total: number;
  hasNat20: boolean;
  hasNat1: boolean;
  fairnessProofs: CsprngDrawProof[];
  batchDigestHex: string;
  /** Rolling stage the roll was cast on. Display only; absent on records from before stages. */
  stageId?: string;
}

export interface CollisionImpactEvent {
  dieId?: string;
  time: number;
  x: number;
  y: number;
  z: number;
  intensity: number; // 0..1 normalized impact speed
  surface: 'wood' | 'leather' | 'iron' | 'die' | 'tower' | 'bowl' | 'bumper' | 'stone' | 'soft' | 'water' | 'kicker' | 'target' | 'post' | 'cannon';
  dieKind: PhysicalDieKind;
  /** While shaking: what the die struck inside the hand-held container. */
  contact?: 'wall' | 'floor' | 'die';
}
