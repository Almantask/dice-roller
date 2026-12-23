import './ui/styles.css';
import * as THREE from 'three';
import { BalticAudioEngine } from './audio/balticAudio';
import { EntitlementStore, FREE_SKIN } from './entitlements/entitlementStore';
import { InteractionController } from './input/interactionController';
import { MotionCastController, type MotionRelease } from './input/motionCastController';
import { canVibrate, knock, tableKnockStrength } from './input/haptics';
import {
  type DieThrowSpec,
  PHYSICS_HZ,
  type PreSimulatedRollBatch,
  ShakerSimulator,
  sampleTrackPoseAtTime,
  simulateFairRollBatch,
} from './physics/fairPhysicsEngine';
import { type LockedDieObstacle, initRapier } from './physics/rapierWorld';
import {
  MAX_PER_DIE_TYPE,
  MAX_PHYSICAL_DICE,
  POOL_DIE_TYPES,
  countPhysicalDiceInPool,
  createEmptyPoolCounts,
  evaluateRollBatch,
} from './rules/dndEvaluator';
import {
  type DieVisualInstance,
  createDieVisualInstance,
  disposeDieVisualInstance,
  updateDieVisualQuality,
  updateDieVisualSkin,
} from './scene/diceMeshes';
import { advanceMythicSkins } from './scene/mythicSkins';
import { SceneManager } from './scene/sceneManager';
import { AVAILABLE_STAGES, DEFAULT_STAGE, getStage } from './stages/registry';
import {
  type EntryHopPlan,
  type EntryHopStyle,
  createEntryHopPlan,
  drawEntryHopStyle,
  entryHopPoseInto,
  planEntryHop,
} from './stages/entryHop';
import type { LaunchShot, RollingStage, ShakerRelease } from './stages/stageTypes';
import { RollHistoryStore } from './state/rollHistory';
import {
  DICE_SKIN_CATALOG,
  type CastMethod,
  type CollisionImpactEvent,
  type DiceMaterialSkin,
  type DicePoolCounts,
  type GraphicsMode,
  type PhysicalDieKind,
  type PoolDieType,
  type RollRecord,
  type ThemeMode,
} from './types';
import { SamogitianHud } from './ui/hud';
import { MotionHint, type MotionHintState } from './ui/motionHint';
import { HapticsControl } from './ui/hapticsControl';

const THEME_STORAGE_KEY = 'zemaiciu_kauliukai_theme_v1';
const GRAPHICS_STORAGE_KEY = 'zemaiciu_kauliukai_graphics_v1';
const STAGE_STORAGE_KEY = 'zemaiciu_kauliukai_stage_v1';
const SKIN_STORAGE_KEY = 'zemaiciu_kauliukai_skin_v1';
const POOL_STORAGE_KEY = 'zemaiciu_kauliukai_pool_v1';
/** Set once a how-to hint has been shown: hints never show again. */
const HINTS_DONE_STORAGE_KEY = 'zemaiciu_kauliukai_hints_done_v1';
/** How long the player must leave the dice alone before a how-to hint appears. */
const HINT_IDLE_MS = 5000;
const STAGE_URL_PARAM = 'stage';
/** Shortest gap between two haptic knocks from dice rattling in the tray (ms). */
const HAPTIC_MIN_GAP_MS = 70;
/** How long the HUD stays hidden after the dice settle, so the result can be taken in (ms). */
const HUD_RESTORE_DELAY_MS = 2500;
/** After a launcher lets go, the heap's spread-out start in the sim is eased in over this long (s). */
const LAUNCH_SPREAD_EASE_SEC = 0.35;
/** Shortest move from a die's place into the launcher's bucket when a shot starts (s). */
const LAUNCH_GATHER_MIN_SEC = 0.15;

type DieLocation = 'tray' | 'shaking' | 'rolling' | 'table' | 'grabbed';

interface RuntimeDie {
  id: string;
  kind: PhysicalDieKind;
  poolOrigin: PoolDieType;
  pairId?: string;
  skin: DiceMaterialSkin;
  traySlotIndex: number;
  location: DieLocation;
  visual: DieVisualInstance;
  pos: THREE.Vector3;
  visualQuat: THREE.Quaternion;
  settledHullQuat: THREE.Quaternion; // Used for locked anti-snookering obstacle collider
  lastShakeVel: THREE.Vector3;
  lastShakeSpin: THREE.Vector3;
  /** Where the die was when its roll began (start of a delayed entry's hop). */
  rollOrigin: THREE.Vector3;
  /** This roll's look of the hop into a delayed entry, and the hop solved from it. */
  hopStyle: EntryHopStyle;
  hopPlan: EntryHopPlan;
  /** Launcher shots: the die's place in the bucket in the arm's rest frame, and its turn there. */
  launchLocal: THREE.Vector3;
  launchLocalQuat: THREE.Quaternion;
  /** Its world turn when the shot began (it moves from rollOrigin into the bucket from there). */
  launchOriginQuat: THREE.Quaternion;
  /** Where it left the bucket minus where the sim started it (the heap is spread out in the sim). */
  launchOffset: THREE.Vector3;
  /** True when the die started outside the launcher (e.g. settled on the table) and must gather in first. */
  launchNeedsGather: boolean;
}

const MIXED_SKIN_BY_POOL_TYPE: Record<PoolDieType, DiceMaterialSkin> = {
  d20: 'amber',
  d12: 'silver',
  d100: 'white_amber',
  d10: 'crimson_horn',
  d8: 'iron',
  d6: 'bone',
  d4: 'jade_stone',
};

const IDENTITY_QUAT = new THREE.Quaternion();

/** Step of the launcher camera's look-ahead (s). */
const FLIGHT_AHEAD_STEP_SEC = 0.2;

/** Bounds of every die's remaining path from each look-ahead step to the end of the roll. */
interface FlightAhead {
  steps: number;
  /** xyz per step. */
  min: Float32Array;
  max: Float32Array;
}

function computeFlightAhead(batch: PreSimulatedRollBatch): FlightAhead {
  let frames = 0;
  for (const t of batch.tracks) frames = Math.max(frames, t.frameCount);
  const perStep = Math.max(1, Math.round(FLIGHT_AHEAD_STEP_SEC * PHYSICS_HZ));
  const steps = Math.max(1, Math.ceil(frames / perStep));
  const min = new Float32Array(steps * 3).fill(Infinity);
  const max = new Float32Array(steps * 3).fill(-Infinity);
  for (const t of batch.tracks) {
    const p = t.positions;
    for (let f = 0; f < t.frameCount; f++) {
      const k = Math.floor(f / perStep) * 3;
      for (let a = 0; a < 3; a++) {
        const v = p[f * 3 + a]!;
        if (v < min[k + a]!) min[k + a] = v;
        if (v > max[k + a]!) max[k + a] = v;
      }
    }
  }
  // Each step takes in all the steps after it
  for (let s = steps - 2; s >= 0; s--) {
    for (let a = 0; a < 3; a++) {
      min[s * 3 + a] = Math.min(min[s * 3 + a]!, min[(s + 1) * 3 + a]!);
      max[s * 3 + a] = Math.max(max[s * 3 + a]!, max[(s + 1) * 3 + a]!);
    }
  }
  return { steps, min, max };
}

class SamogitianDiceApp {
  private sceneManager!: SceneManager;
  private stage: RollingStage = DEFAULT_STAGE;
  private entitlements = new EntitlementStore();
  private audio = new BalticAudioEngine();
  private historyStore = new RollHistoryStore();
  private trayShaker = new ShakerSimulator();
  private hud!: SamogitianHud;
  private interaction!: InteractionController;
  private motion!: MotionCastController;
  private motionHint!: MotionHint;
  private lastHapticMs = 0;
  private hudRestoreTimer: number | null = null;
  /**
   * How-to hints: 'waiting' for the player to be idle, 'showing' after HINT_IDLE_MS without any
   * action, then 'done' for good at the next action.
   */
  private hintPhase: 'waiting' | 'showing' | 'done' = 'waiting';
  private lastHintActivityMs = performance.now();
  private savedPoolJson = '';

  private dice: RuntimeDie[] = [];
  private diceById = new Map<string, RuntimeDie>();
  private interactiveMeshesCache: THREE.Object3D[] = [];
  private permanentDiceCount = 0;
  private idCounter = 1;

  private skin: DiceMaterialSkin = FREE_SKIN;
  private useMixedSkinsForNewDice = false;
  private openSupporterAfterRoll = false;
  private revertedPreviewSelection: {
    stageId: string;
    skin: DiceMaterialSkin;
    mixed: boolean;
  } | null = null;
  private themeMode: ThemeMode = 'dark';
  private graphicsMode: GraphicsMode = 'visuals';
  private shakeModeActive = false;

  // Scratch math objects to guarantee zero allocations inside animate()
  private readonly tempEuler = new THREE.Euler();
  private readonly tempSlotPos = new THREE.Vector3();
  private readonly tempGrabQuat = new THREE.Quaternion();
  private readonly tempHopStart = new THREE.Vector3();
  private readonly tempHopVel = new THREE.Vector3();
  private readonly tempReleasePos = new THREE.Vector3();
  private readonly tempReleaseQuat = new THREE.Quaternion();
  private readonly frameMin = new THREE.Vector3();
  private readonly frameMax = new THREE.Vector3();
  private readonly tempArmPos = new THREE.Vector3();
  private readonly tempArmQuat = new THREE.Quaternion();
  private readonly tempRidePos = new THREE.Vector3();
  private readonly tempRideQuat = new THREE.Quaternion();

  /** How far the player holds the launcher's arm drawn back (0..1), or null when not holding it. */
  private launchDrawPower: number | null = null;
  /** Quarter steps of the draw already felt as a knock, so each step is felt once. */
  private launchDrawStep = 0;
  /** Sideways aim of the launcher being drawn (radians), for launchers that can be aimed. */
  private launchDrawAim = 0;

  // Active roll playback state
  private activeRoll: {
    batch: PreSimulatedRollBatch;
    castMethod: CastMethod;
    elapsedSec: number;
    nextImpactIndex: number;
    trayPourAnimSec: number;
    /** A launcher shot (the trebuchet): its arm is posed from the roll clock. */
    launch?: LaunchShot;
    /** When the arm strikes its crossbar (s), until the thump has been played. */
    launchThumpSec?: number;
    /** A launcher shot: where its dice still go from each step on, so the camera takes in the flight ahead. */
    flightAhead?: FlightAhead;
  } | null = null;

  private lastFrameTimeMs = performance.now();
  private rafId: number | null = null;
  private isPageHidden = false;

  public async init(): Promise<void> {
    await Promise.all([initRapier(), this.entitlements.init()]);

    const canvasRoot = document.getElementById('canvas-container')!;
    const hudRoot = document.getElementById('hud-root')!;

    // Restore saved Theme, Graphics, Stage & Skin preferences BEFORE building SceneManager
    this.themeMode = this.readSavedTheme();
    this.graphicsMode = this.readSavedGraphicsMode();
    this.stage = this.readInitialStage();
    this.restoreSavedSkinPreference();
    document.documentElement.dataset.theme = this.themeMode;
    document.documentElement.dataset.graphics = this.graphicsMode;

    this.sceneManager = new SceneManager(canvasRoot, this.stage, this.themeMode, this.graphicsMode);

    this.hud = new SamogitianHud(hudRoot, this.historyStore, {
      onAdjustDieCount: (dt, delta) => this.adjustDieCount(dt, delta),
      onApplyFormulaPool: (counts) => this.applyFullPool(counts),
      onClearPool: () => this.applyFullPool(createEmptyPoolCounts()),
      onReturnDiceToTray: () => this.returnAllToTray(),
      onCast: () => {
        if (this.shakeModeActive) {
          this.pourFromShakeMode();
        } else {
          this.castAllDice('cast');
        }
      },
      onToggleShakeMode: () => {
        this.requestMotionIfGated();
        this.toggleShakeMode();
      },
      onSetMaterialSkin: (skin) => this.setSkin(skin),
      onApplyMixedSkins: () => this.applyMixedArtisanSkins(),
      onToggleThemeMode: () => this.toggleThemeMode(),
      onToggleGraphicsMode: () => this.toggleGraphicsMode(),
      onToggleCamera: () => this.sceneManager.cycleCameraPreset(),
      onSelectStage: (id) => this.switchStage(id),
      onToggleMute: () => this.audio.toggleMute(),
      onReplayHistoryPool: (rec, autoCast) => this.replayFromHistory(rec, autoCast),
      onClearHistory: () => this.historyStore.clear(),
      onPurchaseSupporter: () => this.entitlements.purchaseOnPlay(),
      onRestoreSupporter: () => this.entitlements.restoreOnPlay(),
      onRefreshWebCodes: () => this.entitlements.refreshPlayWebCodes(),
      onRedeemWebCode: (raw) => this.entitlements.redeemCodeOnWeb(raw),
      onLayoutInsetsChange: (top, bottom) => this.sceneManager.setViewInsets(top, bottom),
    });

    this.entitlements.subscribe(() => this.handleEntitlementChanged());

    this.interaction = new InteractionController(
      this.sceneManager.renderer.domElement,
      this.sceneManager.camera,
      () => this.getInteractiveMeshes(),
      {
        onAudioUnlock: () => this.audio.unlock(),
        onQuickCast: () => this.castAllDice('cast'),
        onToggleShakeMode: () => this.toggleShakeMode(),
        onPourFromShakeMode: () => this.pourFromShakeMode(),
        onCycleStage: () => this.cycleStage(),
        canGrabDie: (dieId) => {
          if (this.activeRoll || this.shakeModeActive) return false;
          const d = this.diceById.get(dieId);
          // A launcher's bucket is the handle of its arm: its dice are thrown together, not one by one
          if (d?.location === 'tray' && this.stage.launcher) return false;
          return Boolean(d && (d.location === 'tray' || d.location === 'table'));
        },
        onSingleDieGrabStart: (dieId) => this.startSingleDieGrab(dieId),
        onSingleDieGrabMove: (dieId, hoverPos, dtSec) => this.moveSingleDieGrab(dieId, hoverPos, dtSec),
        onSingleDieThrow: (dieId, releasePos, flickVel) =>
          this.throwSingleGrabbedDie(dieId, releasePos, flickVel),
        onSingleDieCancelToTray: (dieId) => this.cancelGrabToTray(dieId),
        onPinchZoom: (delta, x, y) => this.sceneManager.zoomBy(delta, x, y),
        onOrbit: (yaw, pitch) => this.sceneManager.orbitBy(yaw, pitch),
        onLaunchDrawStart: () => this.launchDrawStart(),
        onLaunchDraw: (power, aim) => this.launchDraw(power, aim),
        onLaunchRelease: (power, aim) => this.launchRelease(power, aim),
        onLaunchCancel: () => this.launchCancel(),
        onTrigger: () => this.castAllDice('cast'),
        onShakerGrab: () => this.grabShaker(),
        onShakerThrow: (release) => {
          this.requestMotionIfGated();
          this.pourFromShakeMode(release);
        },
      },
      this.stage.input
    );
    this.interaction.setLauncher(this.stage.launcher ?? null);
    this.interaction.setHandles(this.stage.trigger ?? null, this.stage.staging.shaker ?? null);

    this.sceneManager.setDieFocusPicker((near, out) => this.nearestVisibleDie(near, out));

    this.motion = new MotionCastController({
      onPickUp: () => this.motionPickUp(),
      onCast: (release) => this.motionCast(release),
      // Shake Mode ends only with the Shake button or a cast, not when the phone is held still
      onPutDown: () => {},
    });
    this.motionHint = new MotionHint(hudRoot, () => {
      this.audio.unlock();
      if (!this.motion.isReceiving) void this.motion.requestAccess();
    });
    new HapticsControl(hudRoot);
    // Android sends readings straight away; iOS only after a tap grants access (the hint offers it)
    this.motion.listen();

    // The pool the player last chose, or a single d20: the roll a new player needs first
    this.applyFullPool(this.readSavedPool() ?? SamogitianDiceApp.starterPool());
    if (this.useMixedSkinsForNewDice) {
      this.applyMixedArtisanSkins();
    }
    this.startHintIdleWatch();

    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    this.isPageHidden = document.hidden;
    if (!this.isPageHidden) {
      this.startLoop();
    }
  }

  private handleVisibilityChange = (): void => {
    this.isPageHidden = document.hidden;
    if (this.isPageHidden) {
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
    } else {
      this.lastFrameTimeMs = performance.now();
      this.sceneManager.markSceneDirty();
      this.startLoop();
    }
  };

  private startLoop(): void {
    if (this.rafId === null) {
      this.lastFrameTimeMs = performance.now();
      this.rafId = requestAnimationFrame(this.animate);
    }
  }

  private getInteractiveMeshes(): THREE.Object3D[] {
    const out = this.interactiveMeshesCache;
    out.length = 0;
    for (let i = 0; i < this.dice.length; i++) {
      const d = this.dice[i]!;
      if (d.location !== 'rolling') {
        out.push(d.visual.mesh);
      }
    }
    return out;
  }

  private createRuntimeDie(
    kind: PhysicalDieKind,
    poolOrigin: PoolDieType,
    pairId?: string
  ): RuntimeDie {
    const id = `die-${this.idCounter++}`;
    const chosenSkin =
      this.useMixedSkinsForNewDice ? MIXED_SKIN_BY_POOL_TYPE[poolOrigin] : this.skin;
    const visual = createDieVisualInstance(id, kind, chosenSkin, this.graphicsMode);
    this.sceneManager.diceLayer.add(visual.root);

    const quat = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(Math.random() * 0.5, Math.random() * Math.PI * 2, Math.random() * 0.5)
    );

    const die: RuntimeDie = {
      id,
      kind,
      poolOrigin,
      pairId,
      skin: chosenSkin,
      traySlotIndex: 0,
      location: 'tray',
      visual,
      pos: new THREE.Vector3(),
      visualQuat: quat.clone(),
      settledHullQuat: quat.clone(),
      lastShakeVel: new THREE.Vector3(),
      lastShakeSpin: new THREE.Vector3(),
      rollOrigin: new THREE.Vector3(),
      hopStyle: drawEntryHopStyle(),
      hopPlan: createEntryHopPlan(),
      launchLocal: new THREE.Vector3(),
      launchLocalQuat: new THREE.Quaternion(),
      launchOriginQuat: new THREE.Quaternion(),
      launchOffset: new THREE.Vector3(),
      launchNeedsGather: false,
    };
    this.diceById.set(id, die);
    this.permanentDiceCount += 1;
    this.sceneManager.markShadowsDirty();
    return die;
  }

  private removeRuntimeDie(die: RuntimeDie): void {
    this.sceneManager.diceLayer.remove(die.visual.root);
    disposeDieVisualInstance(die.visual);
    this.diceById.delete(die.id);
    const idx = this.dice.indexOf(die);
    if (idx >= 0) this.dice.splice(idx, 1);
    this.permanentDiceCount = Math.max(0, this.permanentDiceCount - 1);
    this.sceneManager.markShadowsDirty();
  }

  private relayoutTraySlots(): void {
    let slot = 0;
    const total = this.permanentDiceCount;
    for (let i = 0; i < this.dice.length; i++) {
      const d = this.dice[i]!;
      d.traySlotIndex = slot;
      if (d.location === 'tray') {
        this.stage.staging.slotPositionInto(slot, total, d.pos);
      }
      slot += 1;
    }
    this.sceneManager.markShadowsDirty();
  }

  private computeTotalPoolCounts(): DicePoolCounts {
    const counts = createEmptyPoolCounts();
    const seenPairs = new Set<string>();
    for (const d of this.dice) {
      if (d.poolOrigin === 'd100') {
        if (d.pairId && !seenPairs.has(d.pairId)) {
          seenPairs.add(d.pairId);
          counts.d100 += 1;
        }
      } else {
        counts[d.poolOrigin] += 1;
      }
    }
    return counts;
  }

  private adjustDieCount(dieType: PoolDieType, delta: number): void {
    if (this.activeRoll) return;
    if (this.shakeModeActive) this.stopShakeModeToTray();

    const currentCounts = this.computeTotalPoolCounts();
    const currentTypeCount = currentCounts[dieType];
    const targetCount = Math.max(0, Math.min(MAX_PER_DIE_TYPE, currentTypeCount + delta));
    if (targetCount === currentTypeCount) return;

    if (delta > 0) {
      const physicalNeeded = dieType === 'd100' ? 2 : 1;
      if (countPhysicalDiceInPool(currentCounts) + physicalNeeded > MAX_PHYSICAL_DICE) {
        return;
      }
      if (dieType === 'd100') {
        const pairId = `pair-${this.idCounter}`;
        this.dice.push(this.createRuntimeDie('d10x', 'd100', pairId));
        this.dice.push(this.createRuntimeDie('d10u', 'd100', pairId));
      } else {
        this.dice.push(this.createRuntimeDie(dieType, dieType));
      }
    } else {
      const candidates = this.dice.filter((d) => d.poolOrigin === dieType);
      if (candidates.length > 0) {
        const victim = candidates[candidates.length - 1]!;
        if (victim.pairId) {
          const pairMembers = this.dice.filter((d) => d.pairId === victim.pairId);
          pairMembers.forEach((m) => this.removeRuntimeDie(m));
        } else {
          this.removeRuntimeDie(victim);
        }
      }
    }

    this.relayoutTraySlots();
    this.syncHud();
  }

  private applyFullPool(counts: DicePoolCounts): void {
    if (this.activeRoll) return;
    if (this.shakeModeActive) this.stopShakeModeToTray();

    while (this.dice.length > 0) {
      this.removeRuntimeDie(this.dice[0]!);
    }

    for (const dt of POOL_DIE_TYPES) {
      const qty = counts[dt];
      for (let i = 0; i < qty; i++) {
        if (dt === 'd100') {
          const pairId = `pair-${this.idCounter}`;
          this.dice.push(this.createRuntimeDie('d10x', 'd100', pairId));
          this.dice.push(this.createRuntimeDie('d10u', 'd100', pairId));
        } else {
          this.dice.push(this.createRuntimeDie(dt, dt));
        }
      }
    }

    this.clearRollResult();
    this.relayoutTraySlots();
    this.syncHud();
  }

  private returnAllToTray(): void {
    if (this.activeRoll) return;
    this.noteHintActivity();
    if (this.shakeModeActive) return; // The dice are already in the tray: keep shaking
    for (const d of this.dice) d.location = 'tray';
    this.sceneManager.setFollowFocusY(null);
    this.sceneManager.setFrameBounds(null);
    this.clearRollResult();
    this.relayoutTraySlots();
    this.syncHud();
  }

  private setSkin(skin: DiceMaterialSkin, persist = true): void {
    if (!this.entitlements.canSelectSkin(skin)) {
      this.hud.openSupporterModal('manual');
      return;
    }
    this.revertedPreviewSelection = null;
    this.skin = skin;
    this.useMixedSkinsForNewDice = false;

    for (const d of this.dice) {
      d.skin = skin;
      updateDieVisualSkin(d.visual, skin, this.graphicsMode);
    }
    if (persist) {
      this.saveSkinPreference(skin);
    }
    this.sceneManager.markSceneDirty();
    this.syncHud();
  }

  private applyMixedArtisanSkins(persist = true): void {
    if (!this.entitlements.canSelectMixedSkins()) {
      this.hud.openSupporterModal('manual');
      return;
    }
    this.revertedPreviewSelection = null;
    this.useMixedSkinsForNewDice = true;
    // Eight skins at most per die type: each one is another set of textures in memory
    const altCycle: DiceMaterialSkin[] = [
      'gabija_ember',
      'silver',
      'northern_lights',
      'oak',
      'jurate_pearl',
      'perkunas_storm',
      'amber',
      'serpent_king',
    ];
    const seenPerOrigin = new Map<PoolDieType, number>();
    const pairSkins = new Map<string, DiceMaterialSkin>();

    for (const d of this.dice) {
      let chosen: DiceMaterialSkin;
      if (d.pairId) {
        chosen = pairSkins.get(d.pairId) ?? MIXED_SKIN_BY_POOL_TYPE[d.poolOrigin];
        pairSkins.set(d.pairId, chosen);
      } else {
        const countSoFar = seenPerOrigin.get(d.poolOrigin) ?? 0;
        seenPerOrigin.set(d.poolOrigin, countSoFar + 1);
        chosen =
          countSoFar === 0
            ? MIXED_SKIN_BY_POOL_TYPE[d.poolOrigin]
            : altCycle[(countSoFar + d.traySlotIndex) % altCycle.length]!;
      }
      d.skin = chosen;
      updateDieVisualSkin(d.visual, chosen, this.graphicsMode);
    }
    if (persist) {
      this.saveSkinPreference('mixed');
    }
    this.sceneManager.markSceneDirty();
    this.syncHud();
  }

  private restoreSavedSkinPreference(): void {
    try {
      const saved = window.localStorage.getItem(SKIN_STORAGE_KEY);
      if (!saved) return;
      if (saved === 'mixed') {
        if (this.entitlements.canSelectMixedSkins()) {
          this.useMixedSkinsForNewDice = true;
        }
        return;
      }
      if (DICE_SKIN_CATALOG.some((s) => s.id === saved)) {
        const skin = saved as DiceMaterialSkin;
        if (this.entitlements.canSelectSkin(skin)) {
          this.skin = skin;
        }
      }
    } catch {
      // Ignore storage restrictions
    }
  }

  private saveSkinPreference(value: DiceMaterialSkin | 'mixed'): void {
    try {
      window.localStorage.setItem(SKIN_STORAGE_KEY, value);
    } catch {
      // Ignore
    }
  }

  private isCurrentlyUsingLockedContent(): boolean {
    return this.entitlements.isUsingLockedContent({
      stageId: this.stage.id,
      diceSkins: this.dice.map((d) => d.skin),
      useMixedSkins: this.useMixedSkinsForNewDice,
    });
  }

  private revertLockedSelectionsToFree(): void {
    const hadLockedStage = !this.entitlements.isStageFree(this.stage.id);
    const hadLockedSkin =
      this.useMixedSkinsForNewDice ||
      !this.entitlements.isSkinFree(this.skin) ||
      this.dice.some((d) => !this.entitlements.isSkinFree(d.skin));
    if (!hadLockedStage && !hadLockedSkin) return;

    const previewSnapshot = {
      stageId: this.stage.id,
      skin: this.skin,
      mixed: this.useMixedSkinsForNewDice,
    };

    if (hadLockedStage && this.canSwitchStage()) {
      this.switchStage(DEFAULT_STAGE.id, false);
    }
    if (hadLockedSkin) {
      this.setSkin(FREE_SKIN, false);
    }
    this.revertedPreviewSelection = previewSnapshot;
  }

  private handleEntitlementChanged(): void {
    if (this.entitlements.isUnlocked() && this.revertedPreviewSelection) {
      const prev = this.revertedPreviewSelection;
      this.revertedPreviewSelection = null;
      if (prev.stageId !== this.stage.id && this.canSwitchStage()) {
        this.switchStage(prev.stageId, true);
      }
      if (prev.mixed) {
        this.applyMixedArtisanSkins(true);
      } else if (prev.skin !== this.skin) {
        this.setSkin(prev.skin, true);
      }
    }
    this.syncHud();
  }

  private guardLockedRollStart(): boolean {
    if (
      !this.entitlements.isUnlocked() &&
      this.isCurrentlyUsingLockedContent() &&
      this.entitlements.getTrialCastsLeft() <= 0
    ) {
      if (this.shakeModeActive) this.stopShakeModeToTray();
      this.revertLockedSelectionsToFree();
      this.hud.openSupporterModal('trialEnded');
      return false;
    }
    return true;
  }

  private readSavedTheme(): ThemeMode {
    try {
      const val = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (val === 'light' || val === 'dark') return val;
    } catch {
      // Ignore storage restrictions
    }
    return 'dark';
  }

  private applyThemeMode(mode: ThemeMode): void {
    this.themeMode = mode;
    document.documentElement.dataset.theme = mode;
    this.sceneManager.setThemeMode(mode);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, mode);
    } catch {
      // Ignore
    }
    this.syncHud();
  }

  private toggleThemeMode(): ThemeMode {
    const next: ThemeMode = this.themeMode === 'dark' ? 'light' : 'dark';
    this.applyThemeMode(next);
    return next;
  }

  private readSavedGraphicsMode(): GraphicsMode {
    try {
      const val = window.localStorage.getItem(GRAPHICS_STORAGE_KEY);
      if (val === 'visuals' || val === 'performance') return val;
    } catch {
      // Ignore storage restrictions
    }
    return 'visuals';
  }

  private applyGraphicsMode(mode: GraphicsMode): void {
    this.graphicsMode = mode;
    document.documentElement.dataset.graphics = mode;
    this.sceneManager.setGraphicsMode(mode);
    for (const d of this.dice) {
      updateDieVisualQuality(d.visual, d.skin, mode);
    }
    this.sceneManager.markShadowsDirty();
    try {
      window.localStorage.setItem(GRAPHICS_STORAGE_KEY, mode);
    } catch {
      // Ignore
    }
    this.syncHud();
  }

  private toggleGraphicsMode(): GraphicsMode {
    const next: GraphicsMode = this.graphicsMode === 'visuals' ? 'performance' : 'visuals';
    this.applyGraphicsMode(next);
    return next;
  }

  // --- Saved dice pool ---

  private static starterPool(): DicePoolCounts {
    const pool = createEmptyPoolCounts();
    pool.d20 = 1;
    return pool;
  }

  /** The pool saved by the last visit, or null if there is none (or it is empty or broken). */
  private readSavedPool(): DicePoolCounts | null {
    try {
      const raw = window.localStorage.getItem(POOL_STORAGE_KEY);
      if (!raw) return null;
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return null;
      const pool = createEmptyPoolCounts();
      for (const dt of POOL_DIE_TYPES) {
        const n = (parsed as Record<string, unknown>)[dt];
        if (typeof n === 'number' && Number.isInteger(n) && n > 0) pool[dt] = Math.min(MAX_PER_DIE_TYPE, n);
      }
      const physical = countPhysicalDiceInPool(pool);
      if (physical === 0 || physical > MAX_PHYSICAL_DICE) return null;
      return pool;
    } catch {
      return null;
    }
  }

  private savePool(): void {
    const json = JSON.stringify(this.computeTotalPoolCounts());
    if (json === this.savedPoolJson) return;
    this.savedPoolJson = json;
    try {
      window.localStorage.setItem(POOL_STORAGE_KEY, json);
    } catch {
      // Ignore storage restrictions
    }
  }

  // --- How-to hints ---

  /** A hint appears once the player has done nothing for HINT_IDLE_MS, and only that one time. */
  private startHintIdleWatch(): void {
    try {
      if (window.localStorage.getItem(HINTS_DONE_STORAGE_KEY) === '1') this.hintPhase = 'done';
    } catch {
      // Ignore storage restrictions
    }
    if (this.hintPhase === 'done') return;
    window.addEventListener(
      'pointerdown',
      (ev) => {
        // Tapping the motion hint itself is its own action (it asks for the motion sensors)
        if ((ev.target as Element | null)?.closest?.('.motion-hint')) return;
        this.noteHintActivity();
      },
      { capture: true, passive: true }
    );
    window.addEventListener('keydown', () => this.noteHintActivity(), { capture: true, passive: true });
    // Moving the mouse shakes the tray in Shake Mode
    window.addEventListener(
      'pointermove',
      () => {
        if (this.shakeModeActive) this.noteHintActivity();
      },
      { capture: true, passive: true }
    );
    this.lastHintActivityMs = performance.now();
  }

  /**
   * Called every frame: once the player has been idle for HINT_IDLE_MS and there is a hint for
   * what is on screen, show it (and remember that hints have now been shown).
   */
  private updateHintPhase(): void {
    if (this.hintPhase !== 'waiting') return;
    if (performance.now() - this.lastHintActivityMs < HINT_IDLE_MS || !this.hintAvailable()) return;
    this.hintPhase = 'showing';
    try {
      window.localStorage.setItem(HINTS_DONE_STORAGE_KEY, '1');
    } catch {
      // Ignore storage restrictions
    }
    this.syncHud();
  }

  /** True when the current state has a how-to hint: the launcher, Shake Mode or phone motion. */
  private hintAvailable(): boolean {
    if (this.activeRoll) return false;
    if (this.shakeModeActive) return true;
    if (this.stageHintAvailable()) return true;
    return this.motionHintState() !== null;
  }

  /** The stage has a part to take hold of or tap (a launcher, the hands, the contraption's ball) and dice waiting. */
  private stageHintAvailable(): boolean {
    if (this.activeRoll || this.shakeModeActive || this.launchDrawPower !== null) return false;
    const hands = Boolean(this.stage.staging.shaker?.isGrabHit);
    if (!this.stage.launcher && !this.stage.trigger && !hands) return false;
    // On a phone the motion hint already says how to pick the hands up
    if (hands && this.motionHintState() !== null) return false;
    return this.dice.some((d) => d.location === 'tray');
  }

  /** The player did something: restart the idle wait, or put away a hint that is showing for good. */
  private noteHintActivity(): void {
    if (this.hintPhase === 'waiting') {
      this.lastHintActivityMs = performance.now();
    } else if (this.hintPhase === 'showing') {
      this.hintPhase = 'done';
      this.syncHud();
    }
  }

  private hintsVisible(): boolean {
    return this.hintPhase === 'showing';
  }

  // --- Rolling stages ---

  /** `?stage=<id>` wins over the saved choice; unknown or locked ids fall back to the default stage. */
  private readInitialStage(): RollingStage {
    const fromUrl = new URLSearchParams(window.location.search).get(STAGE_URL_PARAM);
    if (fromUrl && AVAILABLE_STAGES.some((s) => s.id === fromUrl)) {
      const candidate = getStage(fromUrl);
      return this.entitlements.canSelectStage(candidate.id) ? candidate : DEFAULT_STAGE;
    }
    try {
      const candidate = getStage(window.localStorage.getItem(STAGE_STORAGE_KEY));
      return this.entitlements.canSelectStage(candidate.id) ? candidate : DEFAULT_STAGE;
    } catch {
      return DEFAULT_STAGE;
    }
  }

  private canSwitchStage(): boolean {
    return !this.activeRoll && !this.dice.some((d) => d.location === 'grabbed');
  }

  private cycleStage(): void {
    if (AVAILABLE_STAGES.length < 2) return;
    const idx = AVAILABLE_STAGES.indexOf(this.stage);
    this.switchStage(AVAILABLE_STAGES[(idx + 1) % AVAILABLE_STAGES.length]!.id);
  }

  /**
   * Switches to another rolling stage. Only allowed between rolls: leaves Shake Mode, rebuilds the
   * scene, returns every die to the new staging area (skins kept) and resets the camera.
   */
  private switchStage(id: string, persist = true): void {
    const next = getStage(id);
    if (next === this.stage || !this.canSwitchStage()) return;
    if (!this.entitlements.canSelectStage(next.id)) {
      this.hud.openSupporterModal('manual');
      return;
    }
    this.revertedPreviewSelection = null;
    if (this.shakeModeActive) this.stopShakeModeToTray();

    this.stage = next;
    this.sceneManager.setStage(next);
    this.interaction.setStageZones(next.input);
    this.launchDrawPower = null;
    this.interaction.setLauncher(next.launcher ?? null);
    this.interaction.setHandles(next.trigger ?? null, next.staging.shaker ?? null);

    for (const d of this.dice) d.location = 'tray';
    this.relayoutTraySlots(); // Snaps every die straight into its new slot
    this.clearRollResult();

    if (persist) {
      try {
        window.localStorage.setItem(STAGE_STORAGE_KEY, next.id);
      } catch {
        // Ignore storage restrictions
      }
    }
    const url = new URL(window.location.href);
    if (url.searchParams.has(STAGE_URL_PARAM)) {
      url.searchParams.set(STAGE_URL_PARAM, next.id);
      window.history.replaceState(window.history.state, '', url);
    }
    this.syncHud();
  }

  private replayFromHistory(record: RollRecord, autoCast: boolean): void {
    if (this.activeRoll) return;
    this.applyFullPool(record.poolCounts);
    if (autoCast) {
      this.castAllDice('cast');
    }
  }

  // --- Shake Mode ---

  private toggleShakeMode(): void {
    if (this.activeRoll) return;
    if (this.shakeModeActive) {
      this.stopShakeModeToTray();
      return;
    }
    if (!this.guardLockedRollStart()) return;

    const shaker = this.stage.staging.shaker;
    if (!shaker) return; // This stage's staging area has no Shake Mode

    let participants = this.dice;
    if (participants.length === 0) return;
    const maxDice = shaker.maxDice ?? Infinity;
    if (participants.length > maxDice) {
      if (!shaker.overflowJoinsPour) return; // Too many: Cast instead
      // Fill the hands; the rest wait beside them and are thrown along with them
      if (participants.some((d) => d.location !== 'tray')) this.returnAllToTray();
      participants = participants.filter((d) => d.traySlotIndex < maxDice);
    }

    this.shakeModeActive = true;
    this.clearRollResult();
    this.interaction.setShakeMode(true);

    for (const d of participants) d.location = 'shaking';

    this.trayShaker.start(
      participants.map((d) => ({
        id: d.id,
        kind: d.kind,
        pos: d.pos.clone(),
        quat: d.visualQuat.clone(),
      })),
      shaker
    );

    this.sceneManager.markShadowsDirty();
    this.syncHud();
  }

  private stopShakeModeToTray(): void {
    this.shakeModeActive = false;
    this.interaction.setShakeMode(false);
    this.trayShaker.dispose();
    const staging = this.sceneManager.stageVisuals.staging;
    staging.group.position.copy(staging.restPos);
    staging.group.quaternion.identity();

    for (const d of this.dice) {
      if (d.location === 'shaking') {
        d.location = 'tray';
      }
    }
    this.relayoutTraySlots();
    this.syncHud();
  }

  private pourFromShakeMode(release?: ShakerRelease): void {
    if (!this.shakeModeActive || this.activeRoll) return;

    const shakingDice = this.dice.filter((d) => d.location === 'shaking');
    this.shakeModeActive = false;
    this.interaction.setShakeMode(false);
    this.trayShaker.dispose();

    if (shakingDice.length === 0) {
      this.syncHud();
      return;
    }

    const shaker = this.stage.staging.shaker!;
    const specs: DieThrowSpec[] = shakingDice.map((d, idx) => {
      // A die caught mid-leap is poured from just above the rim, like the rest
      const pos = d.pos.clone();
      pos.y = Math.min(pos.y, shaker.restPos.y + shaker.holdLift + 1.2);
      const { startPos, preferredVelocity } = shaker.pourThrow(idx, { pos, lastShakeVel: d.lastShakeVel }, release);
      const preferredSpin = d.lastShakeSpin.clone();
      if (release) preferredSpin.add(release.spin);
      return {
        id: d.id,
        kind: d.kind,
        startPos,
        startVisualQuat: d.visualQuat.clone(),
        preferredVelocity,
        preferredSpin,
      };
    });

    // Dice that did not fit in the hands go with them
    const waiting = shaker.overflowJoinsPour ? this.dice.filter((d) => d.location === 'tray') : [];
    const total = shakingDice.length + waiting.length;
    waiting.forEach((d, k) => {
      const idx = shakingDice.length + k;
      const pos = this.stage.castStartPositionInto(idx, total, new THREE.Vector3());
      const lastShakeVel = shakingDice[k % shakingDice.length]!.lastShakeVel;
      const { startPos, preferredVelocity } = shaker.pourThrow(idx, { pos, lastShakeVel }, release);
      specs.push({ id: d.id, kind: d.kind, startPos, startVisualQuat: d.visualQuat.clone(), preferredVelocity });
    });

    this.beginRollExecution([...shakingDice, ...waiting], specs, 'shaken', true);
  }

  /** The cupped hands were pressed: gather any dice on the table into them and lift them to be shaken. */
  private grabShaker(): boolean {
    if (this.activeRoll || this.shakeModeActive || this.dice.some((d) => d.location === 'grabbed')) return false;
    if (this.dice.some((d) => d.location === 'table')) this.returnAllToTray();
    this.toggleShakeMode();
    return this.shakeModeActive;
  }

  /** Where the browser gates the motion sensors behind a tap, any tap on the hands or Shake will do. */
  private requestMotionIfGated(): void {
    if (!this.motion.isReceiving && MotionCastController.isAvailable() && MotionCastController.needsPermission()) {
      void this.motion.requestAccess();
    }
  }

  // --- Phone motion: the phone is the tray ---

  /**
   * The phone was shaken while the tray rests. Dice left on the table are first gathered back into
   * the tray (keep shaking to pick it up); otherwise every die in the tray is picked up to be cast.
   */
  private motionPickUp(): boolean {
    if (this.activeRoll || this.dice.some((d) => d.location === 'grabbed')) return false;
    if (this.shakeModeActive) return true;
    if (!this.stage.staging.shaker) return false;

    if (this.dice.some((d) => d.location === 'table')) {
      this.returnAllToTray();
      return false;
    }
    if (!this.dice.some((d) => d.location === 'tray')) return false;

    this.audio.unlock();
    this.toggleShakeMode();
    if (this.shakeModeActive) this.vibrate(0.35);
    return this.shakeModeActive;
  }

  private motionCast(release: MotionRelease): void {
    if (!this.shakeModeActive || this.activeRoll) return;
    this.vibrate(0.55 + release.strength * 0.45);
    this.pourFromShakeMode({ velocity: release.velocity, spin: release.spin });
  }

  /** A knock in the hand (0..1 strength). By default, only while the phone's motion drives the tray. */
  private vibrate(strength: number, requireMotion = true): void {
    if (requireMotion && !this.motion.isReceiving) return;
    if (!canVibrate()) return;
    const now = performance.now();
    if (now - this.lastHapticMs < HAPTIC_MIN_GAP_MS) return;
    this.lastHapticMs = now;
    knock(strength);
  }

  /** How hard a die's knock inside the shaken tray is felt; 0 for none. */
  private static shakeKnockStrength(ev: CollisionImpactEvent): number {
    // Every die striking a wall is felt, harder hits more; dice clicking together or
    // landing on the floor are only felt when they hit hard.
    if (ev.contact === 'wall') return 0.2 + ev.intensity * 1.1;
    if (ev.intensity > 0.45) return ev.intensity * 0.5;
    return 0;
  }

  private updateMotionHint(): void {
    this.updateHintPhase();
    this.motionHint.set(this.hintsVisible() ? this.motionHintState() : null);
  }

  /** What the phone's motion will do next, as a hint state (null when motion is not in play). */
  private motionHintState(): MotionHintState {
    let state: MotionHintState = null;
    const shaker = this.stage.staging.shaker;
    if (shaker && !this.activeRoll && MotionCastController.isAvailable()) {
      if (!this.motion.isReceiving) {
        // A touch device with sensors gated behind a permission (iOS): offer the tap that allows it
        if (MotionCastController.needsPermission() && window.matchMedia?.('(pointer: coarse)').matches) state = 'enable';
      } else {
        if (this.shakeModeActive) state = 'shaking';
        else if (this.dice.some((d) => d.location === 'table')) state = 'gather';
        else if (this.dice.some((d) => d.location === 'tray')) state = 'idle';
      }
    }
    return state;
  }

  /** Keeps every die of the current roll (or every settled die) in the frame-all camera's view. */
  private updateFrameBounds(): void {
    if (!this.stage.camera.frameAll) return;
    let count = 0;
    this.frameMin.set(Infinity, Infinity, Infinity);
    this.frameMax.set(-Infinity, -Infinity, -Infinity);
    for (const d of this.dice) {
      if (d.location !== 'rolling' && d.location !== 'table') continue;
      // While a roll plays, frame its dice; once settled, frame everything on the table
      if (this.activeRoll && d.location !== 'rolling') continue;
      // Ignore a die that has fallen off an open table (only on a failed last trial)
      if (d.pos.y < -1.5) continue;
      this.frameMin.min(d.pos);
      this.frameMax.max(d.pos);
      count += 1;
    }
    // A launcher shot: also frame where the dice are going, so a high throw is seen whole
    const ahead = this.activeRoll?.flightAhead;
    if (ahead && count > 0) {
      const k = Math.min(ahead.steps - 1, Math.floor(this.activeRoll!.elapsedSec / FLIGHT_AHEAD_STEP_SEC)) * 3;
      this.frameMin.min(this.tempRidePos.set(ahead.min[k]!, ahead.min[k + 1]!, ahead.min[k + 2]!));
      this.frameMax.max(this.tempRidePos.set(ahead.max[k]!, ahead.max[k + 1]!, ahead.max[k + 2]!));
    }
    if (count === 0) {
      this.sceneManager.setFrameBounds(null);
    } else {
      this.sceneManager.setFrameBounds(this.frameMin, this.frameMax);
    }
  }

  /** Centre of the die nearest `near` that is in view (on the table, rolling or in the tray). */
  private nearestVisibleDie(near: THREE.Vector3, out: THREE.Vector3): boolean {
    let best: RuntimeDie | null = null;
    let bestDistSq = Infinity;
    for (const d of this.dice) {
      if (d.location === 'shaking' || !d.visual.root.visible || d.pos.y < -1.5) continue;
      const distSq = d.pos.distanceToSquared(near);
      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        best = d;
      }
    }
    if (!best) return false;
    out.copy(best.pos);
    return true;
  }

  // --- Single-Die Mouse Grab & Flick ---

  private startSingleDieGrab(dieId: string): void {
    if (!this.guardLockedRollStart()) return;
    const die = this.diceById.get(dieId);
    if (!die) return;
    die.location = 'grabbed';
    this.clearRollResult();
    this.sceneManager.markShadowsDirty();
    this.syncHud();
  }

  private moveSingleDieGrab(dieId: string, hoverPos: THREE.Vector3, dtSec: number): void {
    const die = this.diceById.get(dieId);
    if (!die || die.location !== 'grabbed') return;
    die.pos.lerp(hoverPos, 0.55);
    this.tempEuler.set(dtSec * 4.8, dtSec * 6.2, dtSec * 3.1);
    this.tempGrabQuat.setFromEuler(this.tempEuler);
    die.visualQuat.premultiply(this.tempGrabQuat).normalize();
    this.sceneManager.markShadowsDirty();
  }

  private cancelGrabToTray(dieId: string): void {
    const die = this.diceById.get(dieId);
    if (!die) return;
    die.location = 'tray';
    this.relayoutTraySlots();
    this.syncHud();
  }

  private throwSingleGrabbedDie(
    dieId: string,
    releasePos: THREE.Vector3,
    flickVelocity: THREE.Vector3
  ): void {
    const die = this.diceById.get(dieId);
    if (!die) return;

    const specs: DieThrowSpec[] = [
      {
        id: die.id,
        kind: die.kind,
        startPos: releasePos.clone(),
        startVisualQuat: die.visualQuat.clone(),
        preferredVelocity: flickVelocity.clone(),
      },
    ];

    this.beginRollExecution([die], specs, 'thrown', false);
  }

  // --- Whole-Pool Cast ---

  private castAllDice(method: CastMethod): void {
    if (this.activeRoll) return;
    if (this.shakeModeActive) {
      this.pourFromShakeMode(); // Casting while shaking pours the shaken dice
      return;
    }
    if (this.stage.launcher) {
      this.fireLauncher(this.stage.launcher.defaultShot);
      return;
    }

    const participants = [...this.dice];
    if (participants.length === 0) return;

    const specs: DieThrowSpec[] = participants.map((d, i) => {
      return {
        id: d.id,
        kind: d.kind,
        startPos: this.stage.castStartPositionInto(i, participants.length, new THREE.Vector3()),
        startVisualQuat: d.visualQuat.clone(),
      };
    });

    this.beginRollExecution(participants, specs, method, this.stage.staging.releaseAnimation.playOnCast);
  }

  // --- Launcher (trebuchet): wind the arm back by its pouch, let go ---

  /** The bucket was pressed: gather the dice into it and take hold of the arm. */
  private launchDrawStart(): boolean {
    if (!this.stage.launcher || this.activeRoll || this.shakeModeActive) return false;
    if (this.dice.length === 0 || this.dice.some((d) => d.location === 'grabbed')) return false;
    if (!this.guardLockedRollStart()) return false;
    this.audio.unlock();
    if (this.dice.some((d) => d.location !== 'tray')) this.returnAllToTray();
    this.clearRollResult();
    this.launchDrawPower = 0;
    this.launchDrawStep = 0;
    this.launchDrawAim = 0;
    this.syncHud();
    return true;
  }

  private launchDraw(power: number, aim = 0): void {
    if (this.launchDrawPower === null) return;
    this.launchDrawPower = power;
    this.launchDrawAim = aim;
    // Feel the launcher creak back: a knock for every step drawn (a quarter, unless it says otherwise)
    const ticks = this.stage.launcher?.drawTicks ?? 4;
    const step = Math.floor(power * ticks + 1e-6);
    if (step > this.launchDrawStep) this.vibrate(0.15 + (step / ticks) * 0.32, false);
    this.launchDrawStep = step;
  }

  private launchRelease(power: number, aim = 0): void {
    if (this.launchDrawPower === null) return;
    this.launchDrawPower = null;
    const launcher = this.stage.launcher;
    if (!launcher || power < launcher.minPower) {
      // Too little pull: the arm springs back unfired
      this.syncHud();
      return;
    }
    this.fireLauncher({ power, windUpSec: 0, aimRad: aim });
  }

  private launchCancel(): void {
    if (this.launchDrawPower === null) return;
    this.launchDrawPower = null;
    this.syncHud();
  }

  /**
   * Fires the launcher with every die: each is (or first moves) into its place in the bucket and
   * rides the swinging arm until the arm lets go, where the fair sim takes over.
   */
  private fireLauncher(shot: LaunchShot): void {
    const launcher = this.stage.launcher;
    if (!launcher || this.activeRoll || this.dice.length === 0) return;
    if (this.shakeModeActive) this.stopShakeModeToTray();
    this.launchDrawPower = null;

    const staging = this.sceneManager.stageVisuals.staging;
    const restPos = staging.restPos;
    const armNowPos = staging.group.position;
    const armNowQuat = staging.group.quaternion;
    launcher.shotPoseInto(launcher.releaseSec(shot), shot, this.tempArmPos, this.tempArmQuat);

    const participants = [...this.dice];
    const specs: DieThrowSpec[] = participants.map((d) => {
      const rides = launcher.slotRidesLauncher?.(d.traySlotIndex) ?? true;
      this.stage.staging.slotPositionInto(d.traySlotIndex, this.permanentDiceCount, d.launchLocal);
      if (d.location === 'tray' && rides) {
        // In the launcher, d.pos is relative to the launcher at rest: it starts from where it is drawn now
        d.rollOrigin.copy(d.pos).sub(restPos).applyQuaternion(armNowQuat).add(armNowPos);
        d.launchOriginQuat.multiplyQuaternions(armNowQuat, d.visualQuat);
        d.launchNeedsGather = false;
      } else {
        d.rollOrigin.copy(d.pos);
        d.launchOriginQuat.copy(d.visualQuat);
        d.launchNeedsGather = d.location !== 'tray';
      }
      d.launchLocalQuat.copy(d.visualQuat);
      return {
        id: d.id,
        kind: d.kind,
        startPos: rides
          ? d.launchLocal.clone().sub(restPos).applyQuaternion(this.tempArmQuat).add(this.tempArmPos)
          : d.launchLocal.clone(),
        startVisualQuat: rides ? this.tempArmQuat.clone().multiply(d.launchLocalQuat) : d.launchLocalQuat.clone(),
        launch: shot,
      };
    });

    const batch = this.beginRollExecution(participants, specs, 'launched', false, shot);
    if (!batch) return;
    for (let i = 0; i < specs.length; i++) {
      const track = batch.tracks[i]!;
      const die = this.diceById.get(track.id)!;
      const rides = launcher.slotRidesLauncher?.(die.traySlotIndex) ?? true;
      if (rides) {
        const p = track.positions;
        die.launchOffset.set(specs[i]!.startPos.x - p[0]!, specs[i]!.startPos.y - p[1]!, specs[i]!.startPos.z - p[2]!);
      } else {
        die.launchOffset.set(0, 0, 0);
      }
    }
  }

  /**
   * Before a launched die enters the sim:
   * - Riding dice (trebuchet pouch, pinball die 0) ride the launcher pose (moving in first if elsewhere)
   *   and ease out their spread offset after release.
   * - Feeder-rack dice (pinball multiball 1..29) gather to their rack slot if coming from the tray,
   *   wait calmly, then arc briskly into the shooter breech right before their staggered entry.
   */
  private applyLaunchPose(
    die: RuntimeDie,
    track: { entryDelaySec: number; positions: Float32Array },
    shot: LaunchShot,
    t: number,
    batchSize: number
  ): void {
    const launcher = this.stage.launcher!;
    const rides = launcher.slotRidesLauncher?.(die.traySlotIndex) ?? true;
    if (t >= track.entryDelaySec) {
      if (rides) {
        const u = (t - track.entryDelaySec) / LAUNCH_SPREAD_EASE_SEC;
        if (u < 1) die.pos.addScaledVector(die.launchOffset, 1 - THREE.MathUtils.smootherstep(u, 0, 1));
      }
      return;
    }

    if (!rides) {
      const feedHopSec = 0.16;
      const hopStart = Math.max(0, track.entryDelaySec - feedHopSec);
      const gatherSec = Math.min(hopStart, Math.max(0.28, shot.windUpSec * 0.7));
      // Target entry point in the shooter breech (start of the rapier track)
      this.tempRidePos.set(track.positions[0]!, track.positions[1]!, track.positions[2]!);
      if (t >= hopStart) {
        const u = THREE.MathUtils.smoothstep(t, hopStart, track.entryDelaySec);
        // Hop smoothly from the feeder rack slot (or rollOrigin if hop started immediately) into the breech
        const fromPos = die.launchNeedsGather && gatherSec <= 1e-4 ? die.rollOrigin : die.launchLocal;
        die.pos.lerpVectors(fromPos, this.tempRidePos, u);
        die.pos.y += Math.sin(Math.PI * u) * 1.45;
        die.visualQuat.copy(die.launchLocalQuat);
      } else if (die.launchNeedsGather && gatherSec > 1e-4 && t < gatherSec) {
        const s = THREE.MathUtils.smoothstep(t, 0, gatherSec);
        const lift = Math.min(2, die.rollOrigin.distanceTo(die.launchLocal) * 0.25);
        die.pos.lerpVectors(die.rollOrigin, die.launchLocal, s);
        die.pos.y += Math.sin(Math.PI * s) * lift;
        die.visualQuat.slerpQuaternions(die.launchOriginQuat, die.launchLocalQuat, s);
      } else {
        die.pos.copy(die.launchLocal);
        die.visualQuat.copy(die.launchLocalQuat);
      }
      return;
    }

    const restPos = this.sceneManager.stageVisuals.staging.restPos;
    launcher.shotPoseInto(t, shot, this.tempArmPos, this.tempArmQuat, batchSize);
    this.tempRidePos.copy(die.launchLocal).sub(restPos).applyQuaternion(this.tempArmQuat).add(this.tempArmPos);
    this.tempRideQuat.multiplyQuaternions(this.tempArmQuat, die.launchLocalQuat);
    const gatherSec = Math.min(track.entryDelaySec, Math.max(shot.windUpSec, LAUNCH_GATHER_MIN_SEC));
    if (die.launchNeedsGather && t < gatherSec) {
      const s = THREE.MathUtils.smoothstep(t, 0, gatherSec);
      const lift = Math.min(2, die.rollOrigin.distanceTo(this.tempRidePos) * 0.25);
      die.pos.lerpVectors(die.rollOrigin, this.tempRidePos, s);
      die.pos.y += Math.sin(Math.PI * s) * lift;
      die.visualQuat.slerpQuaternions(die.launchOriginQuat, this.tempRideQuat, s);
    } else {
      die.pos.copy(this.tempRidePos);
      die.visualQuat.copy(this.tempRideQuat);
    }
  }

  private beginRollExecution(
    participants: RuntimeDie[],
    specs: DieThrowSpec[],
    castMethod: CastMethod,
    tiltTrayAnim: boolean,
    launch?: LaunchShot
  ): PreSimulatedRollBatch | null {
    const trial = this.entitlements.consumeTrialCastIfLocked(this.isCurrentlyUsingLockedContent());
    if (!trial.allowed) {
      this.returnAllToTray();
      this.revertLockedSelectionsToFree();
      this.hud.openSupporterModal('trialEnded');
      return null;
    }
    if (trial.exhaustedNow) {
      this.openSupporterAfterRoll = true;
    }

    this.audio.unlock();
    this.noteHintActivity();
    this.hud.hideRollResult();
    this.enterRollFocus();

    const participantIds = new Set(participants.map((p) => p.id));

    const obstacles: LockedDieObstacle[] = this.dice
      .filter((d) => !participantIds.has(d.id) && d.location === 'table')
      .map((d) => ({
        kind: d.kind,
        position: { x: d.pos.x, y: d.pos.y, z: d.pos.z },
        hullQuat: {
          x: d.settledHullQuat.x,
          y: d.settledHullQuat.y,
          z: d.settledHullQuat.z,
          w: d.settledHullQuat.w,
        },
      }));

    for (const p of participants) {
      p.location = 'rolling';
      // A launched die's origin was set from where it is drawn in the bucket
      if (!launch) p.rollOrigin.copy(p.pos);
    }

    const batch = simulateFairRollBatch(specs, obstacles, this.stage.physics);
    batch.impacts.sort((a, b) => a.time - b.time);
    if (!launch) this.planEntryHops(batch);
    this.sceneManager.stageVisuals.onRollStart?.(batch.tracks, batch.rig, batch.impacts);

    this.activeRoll = {
      batch,
      castMethod,
      elapsedSec: 0,
      nextImpactIndex: 0,
      trayPourAnimSec: tiltTrayAnim ? this.stage.staging.releaseAnimation.durationSec : 0,
      launch,
      launchThumpSec:
        launch && this.stage.launcher
          ? this.stage.launcher.releaseSec(launch) + (this.stage.launcher.thumpOffsetSec ?? 0.1)
          : undefined,
      flightAhead: launch && this.stage.camera.frameAll ? computeFlightAhead(batch) : undefined,
    };

    this.sceneManager.markShadowsDirty();
    this.syncHud();
    return batch;
  }

  private finalizeActiveRoll(): void {
    if (!this.activeRoll) return;
    const { batch, castMethod } = this.activeRoll;
    this.activeRoll = null;
    this.sceneManager.stageVisuals.poseKinematics?.(0, batch.tracks.length);

    const entries = batch.tracks.map((track) => {
      const die = this.diceById.get(track.id)!;
      die.location = 'table';
      die.pos.copy(track.finalPosition);
      die.settledHullQuat.copy(track.finalHullQuat);
      die.visualQuat.copy(track.finalVisualQuat);

      return {
        dieId: die.id,
        kind: die.kind,
        poolOrigin: die.poolOrigin,
        pairId: die.pairId,
        proof: track.proof,
      };
    });

    const rollNumber = this.historyStore.allocateRollNumber();
    const record = evaluateRollBatch({
      rollNumber,
      castMethod,
      advantageMode: 'normal',
      modifier: 0,
      timestamp: batch.timestamp,
      batchDigestHex: batch.batchDigestHex,
      stageId: this.stage.id,
      entries,
    });

    const tableDice = this.dice.filter((d) => d.location === 'table');
    if (tableDice.length > 0) {
      const centroid = new THREE.Vector3();
      for (const td of tableDice) centroid.add(td.pos);
      centroid.multiplyScalar(1 / tableDice.length);
      this.sceneManager.setDiceFocusTarget(centroid);
    }

    this.sceneManager.markShadowsDirty();
    this.historyStore.addRecord(record);
    this.hud.showRollResult(record);
    this.syncHud();
    this.scheduleHudRestore();
  }

  /** Hides the HUD and points the camera at the roll that is starting. */
  private enterRollFocus(): void {
    if (this.hudRestoreTimer !== null) {
      window.clearTimeout(this.hudRestoreTimer);
      this.hudRestoreTimer = null;
    }
    this.sceneManager.focusOnRoll();
    this.hud.setRollFocus(true);
  }

  /**
   * The dice are being handled again (gathered, picked up, re-staged) rather than rolled: drop the
   * shown result and bring the HUD back at once. The HUD hides only while dice roll.
   */
  private clearRollResult(): void {
    this.hud.hideRollResult();
    this.exitRollFocus();
  }

  private exitRollFocus(): void {
    if (this.hudRestoreTimer !== null) {
      window.clearTimeout(this.hudRestoreTimer);
      this.hudRestoreTimer = null;
    }
    if (!this.activeRoll) this.hud.setRollFocus(false);
  }

  /** Brings the HUD back a few seconds after the dice have settled (unless another roll starts). */
  private scheduleHudRestore(): void {
    if (this.hudRestoreTimer !== null) window.clearTimeout(this.hudRestoreTimer);
    this.hudRestoreTimer = window.setTimeout(() => {
      this.hudRestoreTimer = null;
      if (!this.activeRoll) {
        this.hud.setRollFocus(false);
        if (this.openSupporterAfterRoll) {
          this.openSupporterAfterRoll = false;
          if (!this.entitlements.isUnlocked()) {
            this.revertLockedSelectionsToFree();
            this.hud.openSupporterModal('trialEnded');
          }
        }
      }
    }, HUD_RESTORE_DELAY_MS);
  }

  /**
   * A die whose entry into the sim is delayed (the tower's staggered cascade) waits at its roll
   * origin (e.g. its shelf slot), then hops into the pose the sim starts it from. Each die draws
   * its own speed, height and spin, and the stage's route keeps it clear of the apparatus.
   */
  private planEntryHops(batch: PreSimulatedRollBatch): void {
    for (const track of batch.tracks) {
      if (track.entryDelaySec <= 0) continue;
      const die = this.diceById.get(track.id);
      if (!die) continue;
      const f = Math.min(Math.round(track.entryDelaySec * PHYSICS_HZ), track.frameCount - 2);
      const p = track.positions;
      this.tempHopStart.set(p[f * 3]!, p[f * 3 + 1]!, p[f * 3 + 2]!);
      this.tempHopVel
        .set(p[f * 3 + 3]!, p[f * 3 + 4]!, p[f * 3 + 5]!)
        .sub(this.tempHopStart)
        .multiplyScalar(PHYSICS_HZ);
      drawEntryHopStyle(die.hopStyle);
      planEntryHop(
        die.rollOrigin,
        this.tempHopStart,
        this.tempHopVel,
        die.hopStyle,
        Math.min(die.hopStyle.durationSec, track.entryDelaySec),
        this.stage.entryHop,
        die.hopPlan
      );
    }
  }

  /** Before entry the die waits at its origin, then hops; die.pos/visualQuat hold the entry pose. */
  private applyEntryHop(die: RuntimeDie, entryDelaySec: number, t: number): void {
    entryHopPoseInto(die.hopPlan, entryDelaySec - t, die.pos, die.visualQuat);
  }

  private syncHud(): void {
    this.savePool();
    const skinSet = new Set<DiceMaterialSkin>();
    for (const d of this.dice) skinSet.add(d.skin);

    this.hud.updateState({
      totalPoolCounts: this.computeTotalPoolCounts(),
      totalStagedPhysicalCount: this.permanentDiceCount,
      skin: this.dice[0]?.skin ?? this.skin,
      hasMixedSkins: skinSet.size > 1 || this.useMixedSkinsForNewDice,
      themeMode: this.themeMode,
      graphicsMode: this.graphicsMode,
      shakeModeActive: this.shakeModeActive,
      isRolling: Boolean(this.activeRoll),
      stageId: this.stage.id,
      stageHasShaker: Boolean(this.stage.staging.shaker),
      shakeCapacity: this.stage.staging.shaker?.overflowJoinsPour ? null : (this.stage.staging.shaker?.maxDice ?? null),
      showHints: this.hintsVisible(),
      launcherHint: this.hintsVisible() && this.stageHintAvailable(),
      canSwitchStage: !this.activeRoll,
      cameraPreset: this.sceneManager.getCameraPreset(),
      entitlement: this.entitlements.getSnapshot(),
      usingLockedContent: this.isCurrentlyUsingLockedContent(),
    });
  }

  private animate = (nowMs: number): void => {
    if (this.isPageHidden) {
      this.rafId = null;
      return;
    }
    this.rafId = requestAnimationFrame(this.animate);
    const dtSec = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameTimeMs) / 1000));
    this.lastFrameTimeMs = nowMs;

    // 0. Run at most ONE hover raycast per frame (if pointer moved)
    if (this.interaction.flushHoverRaycast()) {
      this.sceneManager.markSceneDirty();
    }

    let hasMotion = false;
    let shadowsMoved = false;

    const trayGroup = this.sceneManager.stageVisuals.staging.group;
    const trayRest = this.sceneManager.stageVisuals.staging.restPos;

    // 1. Update Shake Mode physics or Gelda pour/rest animation
    if (this.shakeModeActive) {
      hasMotion = true;
      shadowsMoved = true;
      const offsets = this.interaction.getShakeOffsets();
      const motionTarget = this.motion.isReceiving ? this.motion.getTrayTarget() : null;
      const shakeState = this.trayShaker.step(
        dtSec,
        offsets.x + (motionTarget?.offsetX ?? 0),
        offsets.z + (motionTarget?.offsetZ ?? 0),
        (ev) => {
          const hitSkin = ev.dieId ? (this.diceById.get(ev.dieId)?.skin ?? this.skin) : this.skin;
          this.audio.playImpact(ev, hitSkin);
          // Feel the dice knock against the tray in your hand
          const strength = SamogitianDiceApp.shakeKnockStrength(ev);
          if (strength > 0) this.vibrate(strength);
        },
        motionTarget ?? undefined
      );
      trayGroup.position.copy(shakeState.trayWorldPos);
      trayGroup.quaternion.copy(shakeState.trayWorldQuat);

      for (let i = 0; i < this.dice.length; i++) {
        const d = this.dice[i]!;
        if (d.location === 'shaking') {
          const pose = shakeState.dicePoses.get(d.id);
          if (pose) {
            d.pos.copy(pose.pos);
            d.visualQuat.copy(pose.quat);
            d.lastShakeVel.copy(pose.linVel);
            d.lastShakeSpin.copy(pose.angVel);
          }
        }
      }
    } else if (this.activeRoll?.launch && this.stage.launcher) {
      // The launcher moves on the same clock as the dice riding it
      hasMotion = true;
      shadowsMoved = true;
      this.stage.launcher.shotPoseInto(
        this.activeRoll.elapsedSec + dtSec,
        this.activeRoll.launch,
        trayGroup.position,
        trayGroup.quaternion,
        this.activeRoll.batch.tracks.length
      );
    } else if (this.launchDrawPower !== null && this.stage.launcher) {
      // Held by the player: the arm follows the draw closely, with a little give
      hasMotion = true;
      shadowsMoved = true;
      this.stage.launcher.drawnPoseInto(this.launchDrawPower, this.tempArmPos, this.tempArmQuat, this.launchDrawAim);
      const follow = Math.min(1, dtSec * 22);
      trayGroup.position.lerp(this.tempArmPos, follow);
      trayGroup.quaternion.slerp(this.tempArmQuat, follow);
    } else if (this.activeRoll && this.stage.physics.kinematicScript?.stagingBodyIndex !== undefined) {
      // Scripted staging apparatus: replay its pose on the same clock as the dice
      hasMotion = true;
      shadowsMoved = true;
      const script = this.stage.physics.kinematicScript;
      script.bodies[script.stagingBodyIndex!]!.poseAt(
        this.activeRoll.elapsedSec + dtSec,
        this.activeRoll.batch.tracks.length,
        trayGroup.position,
        trayGroup.quaternion
      );
    } else if (this.activeRoll && this.activeRoll.trayPourAnimSec > 0) {
      hasMotion = true;
      shadowsMoved = true;
      this.activeRoll.trayPourAnimSec = Math.max(0, this.activeRoll.trayPourAnimSec - dtSec);
      this.stage.staging.releaseAnimation.poseInto(
        this.activeRoll.trayPourAnimSec,
        trayRest,
        this.tempReleasePos,
        this.tempReleaseQuat
      );
      // Blend in from wherever the container was (a shaken tray is lifted and tilted), not a snap
      const blend = Math.min(1, dtSec * 18);
      trayGroup.position.lerp(this.tempReleasePos, blend);
      trayGroup.quaternion.slerp(this.tempReleaseQuat, blend);
    } else if (
      trayGroup.position.distanceToSquared(trayRest) > 1e-6 ||
      Math.abs(trayGroup.quaternion.w) < 0.999999
    ) {
      hasMotion = true;
      shadowsMoved = true;
      const alpha = Math.min(1, dtSec * 10);
      trayGroup.position.lerp(trayRest, alpha);
      trayGroup.quaternion.slerp(IDENTITY_QUAT, alpha);
      if (trayGroup.position.distanceToSquared(trayRest) <= 1e-6) {
        trayGroup.position.copy(trayRest);
        trayGroup.quaternion.identity();
      }
    }

    // 2. Update active pre-simulated roll playback & spatial foley impacts
    if (this.activeRoll) {
      hasMotion = true;
      shadowsMoved = true;
      this.activeRoll.elapsedSec += dtSec;
      const t = this.activeRoll.elapsedSec;
      const { batch } = this.activeRoll;
      // Every scripted moving part (pendulums, doors, waves) follows the same clock as the dice
      this.sceneManager.stageVisuals.poseKinematics?.(t, batch.tracks.length);

      let strongestTableKnock = 0;
      while (
        this.activeRoll.nextImpactIndex < batch.impacts.length &&
        batch.impacts[this.activeRoll.nextImpactIndex]!.time <= t
      ) {
        const imp = batch.impacts[this.activeRoll.nextImpactIndex]!;
        const impSkin = imp.dieId ? (this.diceById.get(imp.dieId)?.skin ?? this.skin) : this.skin;
        this.audio.playImpact(imp, impSkin);
        const knockStrength = tableKnockStrength(imp);
        if (knockStrength > strongestTableKnock) strongestTableKnock = knockStrength;
        this.activeRoll.nextImpactIndex += 1;
      }
      if (strongestTableKnock > 0) {
        this.vibrate(strongestTableKnock, false);
      }
      if (this.activeRoll.launchThumpSec !== undefined && t >= this.activeRoll.launchThumpSec) {
        // The launcher strikes its stop (trebuchet crossbar or pinball plunger snap)
        this.activeRoll.launchThumpSec = undefined;
        this.audio.playImpact(
          {
            time: t,
            x: trayRest.x,
            y: trayRest.y + 3,
            z: trayRest.z,
            intensity: 1,
            surface: this.stage.launcher?.thumpSurface ?? 'wood',
            dieKind: 'd20',
          },
          this.skin
        );
        this.vibrate(0.9, false);
      }

      let followY = 0;
      let followCount = 0;
      const batchSize = batch.tracks.length;
      for (let i = 0; i < batchSize; i++) {
        const track = batch.tracks[i]!;
        const die = this.diceById.get(track.id);
        if (!die) continue;
        sampleTrackPoseAtTime(track, t, die.pos, die.visualQuat);
        if (this.activeRoll.launch) {
          this.applyLaunchPose(die, track, this.activeRoll.launch, t, batchSize);
          if (t >= track.entryDelaySec) {
            followY += die.pos.y;
            followCount += 1;
          }
        } else if (t < track.entryDelaySec) {
          this.applyEntryHop(die, track.entryDelaySec, t);
        } else {
          followY += die.pos.y;
          followCount += 1;
        }
      }
      if (followCount > 0) {
        this.sceneManager.setFollowFocusY(followY / followCount);
      }

      if (t >= batch.durationSec) {
        this.finalizeActiveRoll();
      }
    }

    // 2b. Frame-all camera and the phone's motion phase
    this.updateFrameBounds();
    if (this.motion.isEnabled) {
      this.motion.setPhase(this.activeRoll ? 'busy' : this.shakeModeActive ? 'shaking' : 'idle');
    }
    this.updateMotionHint();

    // 3. Sync 3D visual transforms, hover rings & critical pillars (zero allocations!)
    const permanentCount = this.permanentDiceCount;
    const hoveredId = this.interaction.hoveredDieId;
    const isVisuals = this.graphicsMode === 'visuals';
    const rideArm = Boolean(this.stage.launcher);
    // Best Visuals draws every frame, so the living skins can move; Performance shows them still
    if (isVisuals) advanceMythicSkins(dtSec);

    for (let i = 0; i < this.dice.length; i++) {
      const d = this.dice[i]!;

      if (d.location === 'tray') {
        if (this.shakeModeActive) {
          d.visual.root.visible = false;
        } else {
          d.visual.root.visible = true;
          this.stage.staging.slotPositionInto(d.traySlotIndex, permanentCount, this.tempSlotPos);
          const distSq = d.pos.distanceToSquared(this.tempSlotPos);
          if (distSq > 1e-6) {
            d.pos.lerp(this.tempSlotPos, Math.min(1, dtSec * 14));
            if (d.pos.distanceToSquared(this.tempSlotPos) <= 1e-6) {
              d.pos.copy(this.tempSlotPos);
            }
            hasMotion = true;
            shadowsMoved = true;
          }
        }
      } else {
        d.visual.root.visible = true;
        if (d.location === 'grabbed') {
          hasMotion = true;
          shadowsMoved = true;
        }
      }

      // Riding staged dice move with the launcher (trebuchet pouch, or pinball die 0 on the plunger tip)
      const ridesArm =
        rideArm &&
        d.location === 'tray' &&
        (this.stage.launcher?.slotRidesLauncher?.(d.traySlotIndex) ?? true);
      if (ridesArm) {
        d.visual.root.position.copy(d.pos).sub(trayRest).applyQuaternion(trayGroup.quaternion).add(trayGroup.position);
        d.visual.mesh.quaternion.multiplyQuaternions(trayGroup.quaternion, d.visualQuat);
      } else {
        d.visual.root.position.copy(d.pos);
        d.visual.mesh.quaternion.copy(d.visualQuat);
      }

      // Grounding Contact Ambient-Occlusion Shadow beneath each die (culled when hidden; none in Performance)
      const contactMat = d.visual.contactShadow.material as THREE.MeshBasicMaterial;
      if (!isVisuals || d.location === 'shaking' || !d.visual.root.visible || ridesArm) {
        d.visual.contactShadow.visible = false;
        d.visual.spillLight.visible = false;
      } else {
        const floorY =
          d.location === 'tray'
            ? this.stage.staging.slotFloorY(d.traySlotIndex, permanentCount)
            : this.stage.restRegion.floorY;
        const clearance = Math.max(0, d.pos.y - floorY - 0.36);
        const baseStrength =
          d.skin === 'amber' ? 0.52 : d.skin === 'white_amber' ? 0.68 : 0.82;
        const op = baseStrength * Math.exp(-clearance * 1.15);
        if (op > 0.01) {
          d.visual.contactShadow.visible = true;
          d.visual.contactShadow.position.y = floorY - d.pos.y + 0.005;
          contactMat.opacity = op;
          const s = 1.0 + Math.min(0.65, clearance * 0.28);
          d.visual.contactShadow.scale.set(s, 1, s);
        } else {
          d.visual.contactShadow.visible = false;
        }

        // A glowing skin lights the table around it, wider and fainter the higher the die is
        const spill = d.visual.spillStrength * Math.exp(-clearance * 0.8);
        d.visual.spillLight.visible = spill > 0.01;
        if (d.visual.spillLight.visible) {
          (d.visual.spillLight.material as THREE.MeshBasicMaterial).opacity = spill;
          d.visual.spillLight.position.y = floorY - d.pos.y + 0.009;
          const s = 1.0 + Math.min(1.2, clearance * 0.45);
          d.visual.spillLight.scale.set(s, 1, s);
        }
      }

      // Hover & grab ring beneath die: shows which die a drag picks up (culled when opacity == 0!)
      const ringMat = d.visual.hoverRing.material as THREE.MeshBasicMaterial;
      const isHovered = hoveredId === d.id;
      let ringOpacity = 0;
      if (d.location === 'tray') {
        if (isHovered) {
          ringMat.color.setHex(0xffe082);
          ringOpacity = 0.45;
          d.visual.hoverRing.position.y = -0.38;
        }
      } else if (d.location === 'table') {
        if (isHovered) {
          ringMat.color.setHex(0xffe082);
          ringOpacity = 0.45;
          d.visual.hoverRing.position.y = -d.pos.y + 0.012;
        }
      } else if (d.location === 'grabbed') {
        ringMat.color.setHex(0xffc14d);
        ringOpacity = 0.65;
        d.visual.hoverRing.position.y = -d.pos.y + 0.02;
      }

      if (ringOpacity > 0.005) {
        d.visual.hoverRing.visible = true;
        ringMat.opacity = ringOpacity;
      } else {
        d.visual.hoverRing.visible = false;
      }
    }

    if (shadowsMoved) {
      this.sceneManager.markShadowsDirty();
    }

    this.sceneManager.updateAndRender(dtSec, hasMotion);
  };
}

const app = new SamogitianDiceApp();
void app.init();
