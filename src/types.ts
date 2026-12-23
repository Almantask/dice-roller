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
  | 'crimson_horn'
  | 'gabija_ember'
  | 'perkunas_storm'
  | 'northern_lights'
  | 'serpent_king'
  | 'jurate_pearl';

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
  {
    id: 'gabija_ember',
    name: "Gabija's Embers",
    balticName: 'Gabijos Žarijos',
    swatchCss:
      'conic-gradient(from 40deg at 46% 52%, #1a1210 0 14%, #ff8a1f 17%, #1a1210 21% 43%, #ffc04d 47%, #1a1210 52% 74%, #ff5a12 78%, #1a1210 83%)',
  },
  {
    id: 'perkunas_storm',
    name: "Perkūnas' Storm",
    balticName: 'Perkūno Žaibai',
    swatchCss:
      'linear-gradient(118deg, transparent 43%, #e8f0ff 47% 52%, transparent 57%), radial-gradient(circle at 40% 40%, #5a6cff, #1a1c5e 60%, #080818)',
  },
  {
    id: 'northern_lights',
    name: 'Northern Lights',
    balticName: 'Šiaurės Pašvaistė',
    swatchCss: 'linear-gradient(160deg, #071326 12%, #b13fe0 34%, #1fa8e0 52%, #2ff09a 70%, #06141c 92%)',
  },
  {
    id: 'serpent_king',
    name: 'Serpent King',
    balticName: 'Žalčių Karalius',
    swatchCss: 'conic-gradient(from 210deg, #0fae78, #1b8fd0, #7a45d8, #d8a63c, #0fae78)',
  },
  {
    id: 'jurate_pearl',
    name: "Jūratė's Pearl",
    balticName: 'Jūratės Perlas',
    swatchCss: 'radial-gradient(circle at 34% 30%, #ffffff 12%, #f6d9e6 38%, #bfe3ee 62%, #cfc3ea 82%, #e9dcc4)',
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
