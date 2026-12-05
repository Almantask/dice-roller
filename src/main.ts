import './ui/styles.css';
import * as THREE from 'three';
import { BalticAudioEngine } from './audio/balticAudio';
import { InteractionController } from './input/interactionController';
import { MotionCastController, type MotionRelease } from './input/motionCastController';
import { knock } from './input/haptics';
import {
  type DieThrowSpec,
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
import { SceneManager } from './scene/sceneManager';
import { DEFAULT_STAGE, STAGES, getStage } from './stages/registry';
import type { RollingStage, ShakerRelease } from './stages/stageTypes';
import { RollHistoryStore } from './state/rollHistory';
import type {
  CastMethod,
  CollisionImpactEvent,
  DiceMaterialSkin,
  DicePoolCounts,
  GraphicsMode,
  PhysicalDieKind,
  PoolDieType,
  RollAdvantageMode,
  RollRecord,
  ThemeMode,
} from './types';
import { SamogitianHud } from './ui/hud';
import { MotionHint, type MotionHintState } from './ui/motionHint';

const THEME_STORAGE_KEY = 'zemaiciu_kauliukai_theme_v1';
const GRAPHICS_STORAGE_KEY = 'zemaiciu_kauliukai_graphics_v1';
const STAGE_STORAGE_KEY = 'zemaiciu_kauliukai_stage_v1';
const STAGE_URL_PARAM = 'stage';
/** The phone app opens on the motion-cast stage until the player picks another. */
const NATIVE_DEFAULT_STAGE_ID = 'open-table';
/** Shortest gap between two haptic knocks from dice rattling in the tray (ms). */
const HAPTIC_MIN_GAP_MS = 50;

/** True inside the Capacitor Android/iOS shell (not in a browser). */
function isNativeApp(): boolean {
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return Boolean(cap?.isNativePlatform?.());
}

type DieLocation = 'tray' | 'shaking' | 'rolling' | 'table' | 'grabbed';

interface RuntimeDie {
  id: string;
  kind: PhysicalDieKind;
  poolOrigin: PoolDieType;
  pairId?: string;
  skin: DiceMaterialSkin;
  selected: boolean;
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
  isTemporaryAdvantageExtra?: boolean;
  critStatus: 'none' | 'nat20' | 'nat1';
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
/**
 * A die whose entry into the sim is delayed (the tower's staggered cascade) waits where it was
 * and spends this long hopping from there to its entry point.
 */
const ENTRY_HOP_SEC = 0.4;
const HOP_SPIN_AXIS = new THREE.Vector3(0.8, 0.25, 0.55).normalize();

class SamogitianDiceApp {
  private sceneManager!: SceneManager;
  private stage: RollingStage = DEFAULT_STAGE;
  private audio = new BalticAudioEngine();
  private historyStore = new RollHistoryStore();
  private trayShaker = new ShakerSimulator();
  private hud!: SamogitianHud;
  private interaction!: InteractionController;
  private motion!: MotionCastController;
  private motionHint!: MotionHint;
  private lastHapticMs = 0;

  private dice: RuntimeDie[] = [];
  private diceById = new Map<string, RuntimeDie>();
  private interactiveMeshesCache: THREE.Object3D[] = [];
  private permanentDiceCount = 0;
  private idCounter = 1;
  private lastClickedTraySlot: number | null = null;

  private skin: DiceMaterialSkin = 'bone';
  private useMixedSkinsForNewDice = false;
  private themeMode: ThemeMode = 'dark';
  private graphicsMode: GraphicsMode = 'visuals';
  private modifier = 0;
  private advantageMode: RollAdvantageMode = 'normal';
  private shakeModeActive = false;

  // Scratch math objects to guarantee zero allocations inside animate()
  private readonly tempEuler = new THREE.Euler();
  private readonly tempSlotPos = new THREE.Vector3();
  private readonly tempGrabQuat = new THREE.Quaternion();
  private readonly tempHopStart = new THREE.Vector3();
  private readonly tempHopQuat = new THREE.Quaternion();
  private readonly tempReleasePos = new THREE.Vector3();
  private readonly tempReleaseQuat = new THREE.Quaternion();
  private readonly frameMin = new THREE.Vector3();
  private readonly frameMax = new THREE.Vector3();

  // Active roll playback state
  private activeRoll: {
    batch: PreSimulatedRollBatch;
    castMethod: CastMethod;
    elapsedSec: number;
    nextImpactIndex: number;
    trayPourAnimSec: number;
  } | null = null;

  private lastFrameTimeMs = performance.now();
  private rafId: number | null = null;
  private isPageHidden = false;

  public async init(): Promise<void> {
    await initRapier();

    const canvasRoot = document.getElementById('canvas-container')!;
    const hudRoot = document.getElementById('hud-root')!;

    // Restore saved Theme & Graphics preferences BEFORE building SceneManager (zero wasted builds!)
    this.themeMode = this.readSavedTheme();
    this.graphicsMode = this.readSavedGraphicsMode();
    this.stage = this.readInitialStage();
    document.documentElement.dataset.theme = this.themeMode;
    document.documentElement.dataset.graphics = this.graphicsMode;

    this.sceneManager = new SceneManager(canvasRoot, this.stage, this.themeMode, this.graphicsMode);

    this.hud = new SamogitianHud(hudRoot, this.historyStore, {
      onAdjustDieCount: (dt, delta) => this.adjustDieCount(dt, delta),
      onApplyFormulaPool: (counts, mod, adv) => this.applyFullPool(counts, mod, adv),
      onClearPool: () => this.applyFullPool(createEmptyPoolCounts(), 0, 'normal'),
      onSelectAllTray: () => this.selectAllDice(),
      onReturnDiceToTray: () => this.returnAllToTray(),
      onCastSelected: () => {
        if (this.shakeModeActive) {
          this.pourFromShakeMode();
        } else {
          this.castSelectedDice('cast');
        }
      },
      onToggleShakeMode: () => this.toggleShakeMode(),
      onSetModifier: (mod) => {
        this.modifier = mod;
        this.syncHud();
      },
      onSetAdvantageMode: (mode) => {
        this.advantageMode = mode;
        this.syncHud();
      },
      onSetMaterialSkin: (skin, applyToAll) => this.setSkin(skin, applyToAll),
      onApplyMixedSkins: () => this.applyMixedArtisanSkins(),
      onToggleThemeMode: () => this.toggleThemeMode(),
      onToggleGraphicsMode: () => this.toggleGraphicsMode(),
      onToggleCamera: () => this.sceneManager.cycleCameraPreset(),
      onSelectStage: (id) => this.switchStage(id),
      onToggleMute: () => this.audio.toggleMute(),
      onReplayHistoryPool: (rec, autoCast) => this.replayFromHistory(rec, autoCast),
      onClearHistory: () => this.historyStore.clear(),
      onLayoutInsetsChange: (top, bottom) => this.sceneManager.setViewInsets(top, bottom),
    });

    this.interaction = new InteractionController(
      this.sceneManager.renderer.domElement,
      this.sceneManager.camera,
      () => this.getInteractiveMeshes(),
      {
        onAudioUnlock: () => this.audio.unlock(),
        onTrayDieClick: (dieId, mods) => this.handleDieClick(dieId, mods),
        onSelectAllTray: () => this.selectAllDice(),
        onQuickCastSelected: () => this.castSelectedDice('cast'),
        onToggleShakeMode: () => this.toggleShakeMode(),
        onPourFromShakeMode: () => this.pourFromShakeMode(),
        onCycleStage: () => this.cycleStage(),
        canGrabDie: (dieId) => {
          if (this.activeRoll || this.shakeModeActive) return false;
          const d = this.diceById.get(dieId);
          return Boolean(d && (d.location === 'tray' || d.location === 'table'));
        },
        onSingleDieGrabStart: (dieId) => this.startSingleDieGrab(dieId),
        onSingleDieGrabMove: (dieId, hoverPos, dtSec) => this.moveSingleDieGrab(dieId, hoverPos, dtSec),
        onSingleDieThrow: (dieId, releasePos, flickVel) =>
          this.throwSingleGrabbedDie(dieId, releasePos, flickVel),
        onSingleDieCancelToTray: (dieId) => this.cancelGrabToTray(dieId),
        onPinchZoom: (delta) => this.sceneManager.zoomBy(delta),
      },
      this.stage.input
    );

    this.motion = new MotionCastController({
      onPickUp: () => this.motionPickUp(),
      onCast: (release) => this.motionCast(release),
      onPutDown: () => {
        if (this.shakeModeActive) this.stopShakeModeToTray();
      },
    });
    this.motionHint = new MotionHint(hudRoot, () => {
      this.audio.unlock();
      if (!this.motion.isReceiving) void this.motion.requestAccess();
    });
    // Android sends readings straight away; iOS only after a tap grants access (the hint offers it)
    this.motion.listen();

    // Stage an inviting starter Samogitian D&D pool: 1d20 + 1d8 + 2d6 + 1d4 (all selected & ready)
    const starter = createEmptyPoolCounts();
    starter.d20 = 1;
    starter.d8 = 1;
    starter.d6 = 2;
    starter.d4 = 1;
    this.applyFullPool(starter, 0, 'normal');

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
    pairId?: string,
    isTemporaryAdvantageExtra = false,
    explicitSkin?: DiceMaterialSkin
  ): RuntimeDie {
    const id = `die-${this.idCounter++}`;
    const chosenSkin =
      explicitSkin ?? (this.useMixedSkinsForNewDice ? MIXED_SKIN_BY_POOL_TYPE[poolOrigin] : this.skin);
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
      selected: true,
      traySlotIndex: 0,
      location: 'tray',
      visual,
      pos: new THREE.Vector3(),
      visualQuat: quat.clone(),
      settledHullQuat: quat.clone(),
      lastShakeVel: new THREE.Vector3(),
      lastShakeSpin: new THREE.Vector3(),
      rollOrigin: new THREE.Vector3(),
      isTemporaryAdvantageExtra,
      critStatus: 'none',
    };
    this.diceById.set(id, die);
    if (!isTemporaryAdvantageExtra) {
      this.permanentDiceCount += 1;
    }
    this.sceneManager.markShadowsDirty();
    return die;
  }

  private removeRuntimeDie(die: RuntimeDie): void {
    this.sceneManager.diceLayer.remove(die.visual.root);
    disposeDieVisualInstance(die.visual);
    this.diceById.delete(die.id);
    const idx = this.dice.indexOf(die);
    if (idx >= 0) this.dice.splice(idx, 1);
    if (!die.isTemporaryAdvantageExtra) {
      this.permanentDiceCount = Math.max(0, this.permanentDiceCount - 1);
    }
    this.sceneManager.markShadowsDirty();
  }

  private cleanupTemporaryAdvantageDice(): void {
    for (let i = this.dice.length - 1; i >= 0; i--) {
      const d = this.dice[i]!;
      if (d.isTemporaryAdvantageExtra) {
        this.removeRuntimeDie(d);
      }
    }
  }

  private relayoutTraySlots(): void {
    let slot = 0;
    const total = this.permanentDiceCount;
    for (let i = 0; i < this.dice.length; i++) {
      const d = this.dice[i]!;
      if (d.isTemporaryAdvantageExtra) continue;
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
      if (d.isTemporaryAdvantageExtra) continue;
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

  private computeSelectedPoolCounts(): DicePoolCounts {
    const counts = createEmptyPoolCounts();
    const seenPairs = new Set<string>();
    for (const d of this.dice) {
      if (d.isTemporaryAdvantageExtra || !d.selected) continue;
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
      const candidates = this.dice.filter((d) => !d.isTemporaryAdvantageExtra && d.poolOrigin === dieType);
      if (candidates.length > 0) {
        const victim =
          [...candidates].reverse().find((c) => !c.selected) ?? candidates[candidates.length - 1]!;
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

  private applyFullPool(
    counts: DicePoolCounts,
    modifier: number,
    advantageMode?: RollAdvantageMode
  ): void {
    if (this.activeRoll) return;
    if (this.shakeModeActive) this.stopShakeModeToTray();

    while (this.dice.length > 0) {
      this.removeRuntimeDie(this.dice[0]!);
    }

    this.modifier = modifier;
    if (advantageMode) {
      this.advantageMode = advantageMode;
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

    this.hud.hideRollResult();
    this.relayoutTraySlots();
    this.syncHud();
  }

  private handleDieClick(dieId: string, mods: { ctrl: boolean; shift: boolean }): void {
    if (this.activeRoll || this.shakeModeActive) return;
    const clicked = this.diceById.get(dieId);
    if (!clicked || clicked.isTemporaryAdvantageExtra) return;

    if (mods.shift && this.lastClickedTraySlot !== null) {
      const lo = Math.min(this.lastClickedTraySlot, clicked.traySlotIndex);
      const hi = Math.max(this.lastClickedTraySlot, clicked.traySlotIndex);
      for (const d of this.dice) {
        if (!d.isTemporaryAdvantageExtra && d.traySlotIndex >= lo && d.traySlotIndex <= hi) {
          d.selected = true;
        }
      }
      this.syncPairedSelection();
    } else if (mods.ctrl) {
      const nextState = !clicked.selected;
      clicked.selected = nextState;
      if (clicked.pairId) {
        for (const d of this.dice) {
          if (d.pairId === clicked.pairId) d.selected = nextState;
        }
      }
      this.lastClickedTraySlot = clicked.traySlotIndex;
    } else {
      for (const d of this.dice) {
        d.selected = d.id === clicked.id || Boolean(clicked.pairId && d.pairId === clicked.pairId);
      }
      this.lastClickedTraySlot = clicked.traySlotIndex;
    }

    this.sceneManager.markSceneDirty();
    this.syncHud();
  }

  private syncPairedSelection(): void {
    for (const d of this.dice) {
      if (d.pairId && d.selected) {
        for (const mate of this.dice) {
          if (mate.pairId === d.pairId) mate.selected = true;
        }
      }
    }
  }

  private selectAllDice(): void {
    if (this.activeRoll) return;
    for (const d of this.dice) {
      if (!d.isTemporaryAdvantageExtra) d.selected = true;
    }
    this.sceneManager.markSceneDirty();
    this.syncHud();
  }

  private returnAllToTray(): void {
    if (this.activeRoll) return;
    if (this.shakeModeActive) {
      this.stopShakeModeToTray();
      return;
    }
    this.cleanupTemporaryAdvantageDice();
    for (const d of this.dice) {
      d.location = 'tray';
      d.critStatus = 'none';
    }
    this.sceneManager.setFollowFocusY(null);
    this.sceneManager.setFrameBounds(null);
    this.hud.hideRollResult();
    this.relayoutTraySlots();
    this.syncHud();
  }

  private setSkin(skin: DiceMaterialSkin, applyToAll = false): void {
    this.skin = skin;
    this.useMixedSkinsForNewDice = false;

    const selectedDice = this.dice.filter((d) => d.selected);
    const targets = applyToAll || selectedDice.length === 0 ? this.dice : selectedDice;

    for (const d of targets) {
      d.skin = skin;
      updateDieVisualSkin(d.visual, skin, this.graphicsMode);
    }
    this.sceneManager.markSceneDirty();
    this.syncHud();
  }

  private applyMixedArtisanSkins(): void {
    this.useMixedSkinsForNewDice = true;
    const altCycle: DiceMaterialSkin[] = [
      'amber',
      'iron',
      'bone',
      'silver',
      'jade_stone',
      'white_amber',
      'oak',
      'crimson_horn',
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
    this.sceneManager.markSceneDirty();
    this.syncHud();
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

  // --- Rolling stages ---

  /** `?stage=<id>` wins over the saved choice; unknown ids fall back to the default stage. */
  private readInitialStage(): RollingStage {
    const fromUrl = new URLSearchParams(window.location.search).get(STAGE_URL_PARAM);
    if (fromUrl && STAGES.some((s) => s.id === fromUrl)) return getStage(fromUrl);
    try {
      const saved = window.localStorage.getItem(STAGE_STORAGE_KEY);
      if (!saved && isNativeApp()) return getStage(NATIVE_DEFAULT_STAGE_ID);
      return getStage(saved);
    } catch {
      return DEFAULT_STAGE;
    }
  }

  private canSwitchStage(): boolean {
    return !this.activeRoll && !this.dice.some((d) => d.location === 'grabbed');
  }

  private cycleStage(): void {
    if (STAGES.length < 2) return;
    const idx = STAGES.indexOf(this.stage);
    this.switchStage(STAGES[(idx + 1) % STAGES.length]!.id);
  }

  /**
   * Switches to another rolling stage. Only allowed between rolls: leaves Shake Mode, rebuilds the
   * scene, returns every die to the new staging area (selection and skins kept) and resets the camera.
   */
  private switchStage(id: string): void {
    const next = getStage(id);
    if (next === this.stage || !this.canSwitchStage()) return;
    if (this.shakeModeActive) this.stopShakeModeToTray();

    this.stage = next;
    this.sceneManager.setStage(next);
    this.interaction.setStageZones(next.input);

    this.cleanupTemporaryAdvantageDice();
    for (const d of this.dice) {
      d.location = 'tray';
      d.critStatus = 'none';
    }
    this.relayoutTraySlots(); // Snaps every die straight into its new slot
    this.hud.hideRollResult();

    try {
      window.localStorage.setItem(STAGE_STORAGE_KEY, next.id);
    } catch {
      // Ignore storage restrictions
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
    this.applyFullPool(record.poolCounts, record.modifier, record.advantageMode);
    if (autoCast) {
      this.castSelectedDice('cast');
    }
  }

  // --- Shake Mode ---

  private toggleShakeMode(): void {
    if (this.activeRoll) return;
    if (this.shakeModeActive) {
      this.stopShakeModeToTray();
      return;
    }

    const shaker = this.stage.staging.shaker;
    if (!shaker) return; // This stage's staging area has no Shake Mode

    this.cleanupTemporaryAdvantageDice();
    const selected = this.prepareRollParticipants();
    if (selected.length === 0) return;
    if (shaker.maxDice !== undefined && selected.length > shaker.maxDice) {
      this.cleanupTemporaryAdvantageDice(); // Too many for this shaker: Cast instead
      return;
    }

    this.shakeModeActive = true;
    this.hud.hideRollResult();
    this.interaction.setShakeMode(true);

    for (const d of selected) {
      d.location = 'shaking';
      d.critStatus = 'none';
    }

    this.trayShaker.start(
      selected.map((d) => ({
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
    this.cleanupTemporaryAdvantageDice();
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
      const { startPos, preferredVelocity } = shaker.pourThrow(idx, d, release);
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

    this.beginRollExecution(shakingDice, specs, 'shaken', true);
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
    for (const d of this.dice) {
      if (d.location === 'tray' && !d.isTemporaryAdvantageExtra) d.selected = true;
    }
    this.syncPairedSelection();
    this.toggleShakeMode();
    if (this.shakeModeActive) this.vibrate(0.35);
    return this.shakeModeActive;
  }

  private motionCast(release: MotionRelease): void {
    if (!this.shakeModeActive || this.activeRoll) return;
    this.vibrate(0.55 + release.strength * 0.45);
    this.pourFromShakeMode({ velocity: release.velocity, spin: release.spin });
  }

  /** A knock in the hand (0..1 strength), only while the phone's motion drives the tray. */
  private vibrate(strength: number): void {
    if (!this.motion.isReceiving) return;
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
    this.motionHint.set(state);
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
    if (count === 0) {
      this.sceneManager.setFrameBounds(null);
    } else {
      this.sceneManager.setFrameBounds(this.frameMin, this.frameMax);
    }
  }

  // --- Single-Die Mouse Grab & Flick ---

  private startSingleDieGrab(dieId: string): void {
    this.cleanupTemporaryAdvantageDice();
    const die = this.diceById.get(dieId);
    if (!die) return;
    die.location = 'grabbed';
    die.critStatus = 'none';
    this.hud.hideRollResult();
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

    const participants: RuntimeDie[] = [die];
    if (die.kind === 'd20' && this.advantageMode !== 'normal') {
      const extra = this.createRuntimeDie('d20', 'd20', undefined, true, die.skin);
      extra.pos.copy(releasePos).add(new THREE.Vector3(0.55, 0.25, 0.55));
      this.dice.push(extra);
      participants.push(extra);
    }

    const specs: DieThrowSpec[] = participants.map((d, idx) => ({
      id: d.id,
      kind: d.kind,
      startPos:
        idx === 0
          ? releasePos.clone()
          : releasePos.clone().add(new THREE.Vector3(0.6, 0.25, -0.55)),
      startVisualQuat: d.visualQuat.clone(),
      preferredVelocity: flickVelocity.clone(),
    }));

    this.beginRollExecution(participants, specs, 'thrown', false);
  }

  // --- Multi-Die Cast ---

  private prepareRollParticipants(): RuntimeDie[] {
    const selected = this.dice.filter((d) => !d.isTemporaryAdvantageExtra && d.selected);
    if (selected.length === 0) return [];

    const selectedD20s = selected.filter((d) => d.kind === 'd20');
    if (this.advantageMode !== 'normal' && selectedD20s.length === 1) {
      const extra = this.createRuntimeDie('d20', 'd20', undefined, true, selectedD20s[0]!.skin);
      extra.pos.copy(selectedD20s[0]!.pos).add(new THREE.Vector3(0, 0.5, 0.5));
      this.dice.push(extra);
      return [...selected, extra];
    }

    return selected;
  }

  private castSelectedDice(method: CastMethod): void {
    if (this.activeRoll) return;
    this.cleanupTemporaryAdvantageDice();

    const participants = this.prepareRollParticipants();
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

  private beginRollExecution(
    participants: RuntimeDie[],
    specs: DieThrowSpec[],
    castMethod: CastMethod,
    tiltTrayAnim: boolean
  ): void {
    this.audio.unlock();
    this.hud.hideRollResult();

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
      p.critStatus = 'none';
      p.rollOrigin.copy(p.pos);
    }

    const batch = simulateFairRollBatch(specs, obstacles, this.stage.physics);
    batch.impacts.sort((a, b) => a.time - b.time);

    this.activeRoll = {
      batch,
      castMethod,
      elapsedSec: 0,
      nextImpactIndex: 0,
      trayPourAnimSec: tiltTrayAnim ? this.stage.staging.releaseAnimation.durationSec : 0,
    };

    this.sceneManager.markShadowsDirty();
    this.syncHud();
  }

  private finalizeActiveRoll(): void {
    if (!this.activeRoll) return;
    const { batch, castMethod } = this.activeRoll;
    this.activeRoll = null;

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
      advantageMode: this.advantageMode,
      modifier: this.modifier,
      timestamp: batch.timestamp,
      batchDigestHex: batch.batchDigestHex,
      stageId: this.stage.id,
      entries,
    });

    for (const res of record.diceResults) {
      const die = this.diceById.get(res.dieId);
      if (!die) continue;
      if (!res.dropped && res.isCritSuccess) {
        die.critStatus = 'nat20';
      } else if (!res.dropped && res.isCritFailure) {
        die.critStatus = 'nat1';
      }
    }

    if (record.hasNat20) {
      this.sceneManager.triggerCriticalFlash('nat20');
      this.audio.playKanklesCrit20();
    } else if (record.hasNat1) {
      this.sceneManager.triggerCriticalFlash('nat1');
      this.audio.playRagasCrit1();
    }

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
  }

  /**
   * Before a delayed die enters the sim it waits at its roll origin (e.g. its shelf slot), then hops
   * in a spinning arc to its entry point. The spin is a whole turn, so the die lands in exactly the
   * pose the sim starts from; its symmetry blend only begins after entry.
   */
  private applyEntryHop(die: RuntimeDie, entryDelaySec: number, t: number): void {
    // die.pos currently holds the held entry pose (the track's first frame)
    this.tempHopStart.copy(die.pos);
    const hop = Math.min(ENTRY_HOP_SEC, entryDelaySec);
    const s = THREE.MathUtils.clamp((t - (entryDelaySec - hop)) / hop, 0, 1);
    const arcHeight = 1.0 + die.rollOrigin.distanceTo(this.tempHopStart) * 0.08;
    die.pos.lerpVectors(die.rollOrigin, this.tempHopStart, s);
    die.pos.y += arcHeight * 4 * s * (1 - s);
    this.tempHopQuat.setFromAxisAngle(HOP_SPIN_AXIS, s * Math.PI * 2);
    die.visualQuat.premultiply(this.tempHopQuat);
  }

  private syncHud(): void {
    const totalPoolCounts = this.computeTotalPoolCounts();
    const selectedPoolCounts = this.computeSelectedPoolCounts();
    let selectedPhysicalCount = 0;
    const skinSet = new Set<DiceMaterialSkin>();
    let activeDisplaySkin: DiceMaterialSkin | null = null;

    for (const d of this.dice) {
      if (d.isTemporaryAdvantageExtra) continue;
      skinSet.add(d.skin);
      if (d.selected) {
        selectedPhysicalCount += 1;
        if (!activeDisplaySkin) activeDisplaySkin = d.skin;
      }
    }

    this.hud.updateState({
      totalPoolCounts,
      selectedPoolCounts,
      selectedPhysicalCount,
      totalStagedPhysicalCount: this.permanentDiceCount,
      modifier: this.modifier,
      advantageMode: this.advantageMode,
      skin: activeDisplaySkin ?? this.skin,
      hasMixedSkins: skinSet.size > 1 || this.useMixedSkinsForNewDice,
      themeMode: this.themeMode,
      graphicsMode: this.graphicsMode,
      shakeModeActive: this.shakeModeActive,
      isRolling: Boolean(this.activeRoll),
      stageId: this.stage.id,
      stageHasShaker: Boolean(this.stage.staging.shaker),
      shakeCapacity: this.stage.staging.shaker?.maxDice ?? null,
      canSwitchStage: !this.activeRoll,
      cameraPreset: this.sceneManager.getCameraPreset(),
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
    } else if (this.activeRoll && this.stage.physics.kinematicScript) {
      // Scripted apparatus (no current stage uses one): replay its pose on the same clock as the dice
      hasMotion = true;
      shadowsMoved = true;
      const script = this.stage.physics.kinematicScript;
      script.bodies[script.stagingBodyIndex]!.poseAt(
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

      while (
        this.activeRoll.nextImpactIndex < batch.impacts.length &&
        batch.impacts[this.activeRoll.nextImpactIndex]!.time <= t
      ) {
        const imp = batch.impacts[this.activeRoll.nextImpactIndex]!;
        const impSkin = imp.dieId ? (this.diceById.get(imp.dieId)?.skin ?? this.skin) : this.skin;
        this.audio.playImpact(imp, impSkin);
        this.activeRoll.nextImpactIndex += 1;
      }

      let followY = 0;
      let followCount = 0;
      for (let i = 0; i < batch.tracks.length; i++) {
        const track = batch.tracks[i]!;
        const die = this.diceById.get(track.id);
        if (!die) continue;
        sampleTrackPoseAtTime(track, t, die.pos, die.visualQuat);
        if (t < track.entryDelaySec) {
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

    // 3. Sync 3D visual transforms, selection rings & critical pillars (zero allocations!)
    const permanentCount = this.permanentDiceCount;
    const hoveredId = this.interaction.hoveredDieId;
    const isVisuals = this.graphicsMode === 'visuals';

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

      d.visual.root.position.copy(d.pos);
      d.visual.mesh.quaternion.copy(d.visualQuat);

      // Grounding Contact Ambient-Occlusion Shadow beneath each die (culled when hidden; none in Performance)
      const contactMat = d.visual.contactShadow.material as THREE.MeshBasicMaterial;
      if (!isVisuals || d.location === 'shaking' || !d.visual.root.visible) {
        d.visual.contactShadow.visible = false;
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
      }

      // Selection & hover ring beneath die (culled completely when opacity == 0!)
      const ringMat = d.visual.selectionRing.material as THREE.MeshBasicMaterial;
      const isHovered = hoveredId === d.id;
      let ringOpacity = 0;
      if (d.location === 'tray') {
        if (d.selected) {
          ringMat.color.setHex(isHovered ? 0xffe082 : 0xf5a638);
          ringOpacity = isHovered ? 0.85 : 0.56;
          d.visual.selectionRing.position.y = -0.38;
        } else if (isHovered) {
          ringMat.color.setHex(0xd9c6a5);
          ringOpacity = 0.42;
          d.visual.selectionRing.position.y = -0.38;
        }
      } else if (d.location === 'table') {
        if (isHovered) {
          ringMat.color.setHex(0xffe082);
          ringOpacity = 0.45;
          d.visual.selectionRing.position.y = -d.pos.y + 0.012;
        }
      } else if (d.location === 'grabbed') {
        ringMat.color.setHex(0xffc14d);
        ringOpacity = 0.65;
        d.visual.selectionRing.position.y = -d.pos.y + 0.02;
      }

      if (ringOpacity > 0.005) {
        d.visual.selectionRing.visible = true;
        ringMat.opacity = ringOpacity;
      } else {
        d.visual.selectionRing.visible = false;
      }

      // Critical light pillar (culled completely when critStatus === 'none'!)
      const pillarMat = d.visual.critPillar.material as THREE.MeshBasicMaterial;
      if (d.critStatus === 'nat20') {
        d.visual.critPillar.visible = true;
        pillarMat.color.setHex(0xffb838);
        pillarMat.opacity = isVisuals ? 0.22 + Math.sin(nowMs * 0.006) * 0.06 : 0.22;
      } else if (d.critStatus === 'nat1') {
        d.visual.critPillar.visible = true;
        pillarMat.color.setHex(0x5b82b8);
        pillarMat.opacity = 0.16;
      } else {
        d.visual.critPillar.visible = false;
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
