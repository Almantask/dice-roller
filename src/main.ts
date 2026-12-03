import './ui/styles.css';
import * as THREE from 'three';
import { BalticAudioEngine } from './audio/balticAudio';
import { InteractionController } from './input/interactionController';
import {
  type DieThrowSpec,
  type PreSimulatedRollBatch,
  TrayShakeSimulator,
  sampleTrackPoseAtTime,
  simulateFairRollBatch,
} from './physics/fairPhysicsEngine';
import { type LockedDieObstacle, TABLE_LAYOUT, initRapier } from './physics/rapierWorld';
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
  updateDieVisualSkin,
} from './scene/diceMeshes';
import { SceneManager } from './scene/sceneManager';
import { getTraySlotWorldPosition } from './scene/tableAndTray';
import { RollHistoryStore } from './state/rollHistory';
import type {
  CastMethod,
  DiceMaterialSkin,
  DicePoolCounts,
  PhysicalDieKind,
  PoolDieType,
  RollAdvantageMode,
  RollRecord,
  ThemeMode,
} from './types';
import { SamogitianHud } from './ui/hud';

const THEME_STORAGE_KEY = 'zemaiciu_kauliukai_theme_v1';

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

class SamogitianDiceApp {
  private sceneManager!: SceneManager;
  private audio = new BalticAudioEngine();
  private historyStore = new RollHistoryStore();
  private trayShaker = new TrayShakeSimulator();
  private hud!: SamogitianHud;
  private interaction!: InteractionController;

  private dice: RuntimeDie[] = [];
  private idCounter = 1;
  private lastClickedTraySlot: number | null = null;

  private skin: DiceMaterialSkin = 'bone';
  private useMixedSkinsForNewDice = false;
  private themeMode: ThemeMode = 'dark';
  private modifier = 0;
  private advantageMode: RollAdvantageMode = 'normal';
  private shakeModeActive = false;

  // Active roll playback state
  private activeRoll: {
    batch: PreSimulatedRollBatch;
    castMethod: CastMethod;
    elapsedSec: number;
    nextImpactIndex: number;
    trayPourAnimSec: number;
  } | null = null;

  private lastFrameTimeMs = performance.now();

  public async init(): Promise<void> {
    await initRapier();

    const canvasRoot = document.getElementById('canvas-container')!;
    const hudRoot = document.getElementById('hud-root')!;

    this.sceneManager = new SceneManager(canvasRoot);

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
      onToggleCamera: () => this.sceneManager.cycleCameraPreset(),
      onToggleMute: () => this.audio.toggleMute(),
      onReplayHistoryPool: (rec, autoCast) => this.replayFromHistory(rec, autoCast),
      onClearHistory: () => this.historyStore.clear(),
    });

    this.interaction = new InteractionController(
      this.sceneManager.renderer.domElement,
      this.sceneManager.camera,
      () => this.dice.filter((d) => d.location !== 'rolling').map((d) => d.visual.mesh),
      {
        onAudioUnlock: () => this.audio.unlock(),
        onTrayDieClick: (dieId, mods) => this.handleDieClick(dieId, mods),
        onSelectAllTray: () => this.selectAllDice(),
        onQuickCastSelected: () => this.castSelectedDice('cast'),
        onToggleShakeMode: () => this.toggleShakeMode(),
        onPourFromShakeMode: () => this.pourFromShakeMode(),
        canGrabDie: (dieId) => {
          if (this.activeRoll || this.shakeModeActive) return false;
          const d = this.dice.find((x) => x.id === dieId);
          return Boolean(d && (d.location === 'tray' || d.location === 'table'));
        },
        onSingleDieGrabStart: (dieId) => this.startSingleDieGrab(dieId),
        onSingleDieGrabMove: (dieId, hoverPos, dtSec) => this.moveSingleDieGrab(dieId, hoverPos, dtSec),
        onSingleDieThrow: (dieId, releasePos, flickVel) =>
          this.throwSingleGrabbedDie(dieId, releasePos, flickVel),
        onSingleDieCancelToTray: (dieId) => this.cancelGrabToTray(dieId),
      }
    );

    // Restore saved Light / Dark theme preference (or OS preference)
    const savedTheme = this.readSavedTheme();
    this.applyThemeMode(savedTheme);

    // Stage an inviting starter Samogitian D&D pool: 1d20 + 1d8 + 2d6 + 1d4 (all selected & ready)
    const starter = createEmptyPoolCounts();
    starter.d20 = 1;
    starter.d8 = 1;
    starter.d6 = 2;
    starter.d4 = 1;
    this.applyFullPool(starter, 0, 'normal');

    requestAnimationFrame(this.animate);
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
    const visual = createDieVisualInstance(id, kind, chosenSkin);
    this.sceneManager.diceLayer.add(visual.root);

    const quat = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(Math.random() * 0.5, Math.random() * Math.PI * 2, Math.random() * 0.5)
    );

    return {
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
      isTemporaryAdvantageExtra,
      critStatus: 'none',
    };
  }

  private removeRuntimeDie(die: RuntimeDie): void {
    this.sceneManager.diceLayer.remove(die.visual.root);
    const idx = this.dice.indexOf(die);
    if (idx >= 0) this.dice.splice(idx, 1);
  }

  private cleanupTemporaryAdvantageDice(): void {
    const extras = this.dice.filter((d) => d.isTemporaryAdvantageExtra);
    for (const ex of extras) {
      this.removeRuntimeDie(ex);
    }
  }

  private relayoutTraySlots(): void {
    const permanentDice = this.dice.filter((d) => !d.isTemporaryAdvantageExtra);
    permanentDice.forEach((d, idx) => {
      d.traySlotIndex = idx;
      if (d.location === 'tray') {
        d.pos.copy(getTraySlotWorldPosition(idx, permanentDice.length));
      }
    });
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
      // Remove most recently added die (or d100 pair) of `dieType`, preferring unselected first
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
    const clicked = this.dice.find((d) => d.id === dieId && !d.isTemporaryAdvantageExtra);
    if (!clicked) return;

    if (mods.shift && this.lastClickedTraySlot !== null) {
      const lo = Math.min(this.lastClickedTraySlot, clicked.traySlotIndex);
      const hi = Math.max(this.lastClickedTraySlot, clicked.traySlotIndex);
      for (const d of this.dice) {
        if (!d.isTemporaryAdvantageExtra && d.traySlotIndex >= lo && d.traySlotIndex <= hi) {
          d.selected = true;
        }
      }
      // Keep d100 pairs coherent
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
      updateDieVisualSkin(d.visual, skin);
    }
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
      updateDieVisualSkin(d.visual, chosen);
    }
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

    this.cleanupTemporaryAdvantageDice();
    const selected = this.prepareRollParticipants();
    if (selected.length === 0) return;

    this.shakeModeActive = true;
    this.hud.hideRollResult();
    this.interaction.setShakeMode(true);

    // Unselected dice rest neatly in tray or stay on table; selected dice enter dynamic Gelda shaker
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
      }))
    );

    this.syncHud();
  }

  private stopShakeModeToTray(): void {
    this.shakeModeActive = false;
    this.interaction.setShakeMode(false);
    this.trayShaker.dispose();
    this.cleanupTemporaryAdvantageDice();
    this.sceneManager.tableVisuals.trayGroup.position.copy(this.sceneManager.tableVisuals.trayRestPos);
    this.sceneManager.tableVisuals.trayGroup.quaternion.identity();

    for (const d of this.dice) {
      if (d.location === 'shaking') {
        d.location = 'tray';
      }
    }
    this.relayoutTraySlots();
    this.syncHud();
  }

  private pourFromShakeMode(): void {
    if (!this.shakeModeActive || this.activeRoll) return;

    const shakingDice = this.dice.filter((d) => d.location === 'shaking');
    this.shakeModeActive = false;
    this.interaction.setShakeMode(false);
    this.trayShaker.dispose();

    if (shakingDice.length === 0) {
      this.syncHud();
      return;
    }

    // Launch shaken dice leftward over the Gelda lip onto the Sacred Bog-Oak Arena
    const specs: DieThrowSpec[] = shakingDice.map((d, idx) => {
      const pourPos = new THREE.Vector3(
        TABLE_LAYOUT.arenaCenterX + TABLE_LAYOUT.arenaHalfWidth - 0.55 - (idx % 3) * 0.45,
        1.85 + Math.floor(idx / 4) * 0.22,
        THREE.MathUtils.clamp(d.pos.z, -2.6, 2.6)
      );
      const pourVel = new THREE.Vector3(
        -5.6 - Math.min(3.5, Math.abs(d.lastShakeVel.x) * 0.35),
        1.6,
        d.lastShakeVel.z * 0.35
      );
      return {
        id: d.id,
        kind: d.kind,
        startPos: pourPos,
        startVisualQuat: d.visualQuat.clone(),
        preferredVelocity: pourVel,
        preferredSpin: d.lastShakeSpin.clone(),
      };
    });

    this.beginRollExecution(shakingDice, specs, 'shaken', true);
  }

  // --- Single-Die Mouse Grab & Flick ---

  private startSingleDieGrab(dieId: string): void {
    this.cleanupTemporaryAdvantageDice();
    const die = this.dice.find((d) => d.id === dieId);
    if (!die) return;
    die.location = 'grabbed';
    die.critStatus = 'none';
    this.hud.hideRollResult();
    this.syncHud();
  }

  private moveSingleDieGrab(dieId: string, hoverPos: THREE.Vector3, dtSec: number): void {
    const die = this.dice.find((d) => d.id === dieId);
    if (!die || die.location !== 'grabbed') return;
    die.pos.lerp(hoverPos, 0.55);
    // Gentle tumble in fingers while held above the table
    const spinDelta = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(dtSec * 4.8, dtSec * 6.2, dtSec * 3.1)
    );
    die.visualQuat.premultiply(spinDelta).normalize();
  }

  private cancelGrabToTray(dieId: string): void {
    const die = this.dice.find((d) => d.id === dieId);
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
    const die = this.dice.find((d) => d.id === dieId);
    if (!die) return;

    // If Advantage/Disadvantage is active on a single d20 mouse throw, spawn its companion d20 alongside!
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

    // If Advantage or Disadvantage is toggled and only 1 d20 is in the selected pool,
    // spawn a temporary companion d20 so 2d20 physically roll together!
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

    // Return any unselected previously settled table dice to tray if we are doing a fresh multi-cast,
    // OR keep unselected table dice as locked obstacles if only throwing a subset!
    const participants = this.prepareRollParticipants();
    if (participants.length === 0) return;

    const specs: DieThrowSpec[] = participants.map((d, i) => {
      const zSpread = ((i % 6) - 2.5) * 0.85;
      const startPos = new THREE.Vector3(
        TABLE_LAYOUT.arenaCenterX + TABLE_LAYOUT.arenaHalfWidth - 0.65 - Math.floor(i / 6) * 0.65,
        1.85 + (i % 3) * 0.28,
        THREE.MathUtils.clamp(zSpread, -2.6, 2.6)
      );
      return {
        id: d.id,
        kind: d.kind,
        startPos,
        startVisualQuat: d.visualQuat.clone(),
      };
    });

    this.beginRollExecution(participants, specs, method, true);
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

    // Locked anti-snookering obstacles: any OTHER dice currently resting on the table!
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
    }

    const batch = simulateFairRollBatch(specs, obstacles);
    batch.impacts.sort((a, b) => a.time - b.time);

    this.activeRoll = {
      batch,
      castMethod,
      elapsedSec: 0,
      nextImpactIndex: 0,
      trayPourAnimSec: tiltTrayAnim ? 0.42 : 0,
    };

    this.syncHud();
  }

  private finalizeActiveRoll(): void {
    if (!this.activeRoll) return;
    const { batch, castMethod } = this.activeRoll;
    this.activeRoll = null;

    const entries = batch.tracks.map((track) => {
      const die = this.dice.find((d) => d.id === track.id)!;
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
      entries,
    });

    // Highlight critical d20s on the table
    for (const res of record.diceResults) {
      const die = this.dice.find((d) => d.id === res.dieId);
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

    // Update macro zoom / close-up focus target to centroid of settled table dice
    const tableDice = this.dice.filter((d) => d.location === 'table');
    if (tableDice.length > 0) {
      const centroid = new THREE.Vector3();
      for (const td of tableDice) centroid.add(td.pos);
      centroid.multiplyScalar(1 / tableDice.length);
      this.sceneManager.setDiceFocusTarget(centroid);
    }

    this.historyStore.addRecord(record);
    this.hud.showRollResult(record);
    this.syncHud();
  }

  private syncHud(): void {
    const totalPoolCounts = this.computeTotalPoolCounts();
    const selectedPoolCounts = this.computeSelectedPoolCounts();
    const selectedPhysicalCount = this.dice.filter(
      (d) => !d.isTemporaryAdvantageExtra && d.selected
    ).length;
    const totalStagedPhysicalCount = this.dice.filter((d) => !d.isTemporaryAdvantageExtra).length;

    const skinSet = new Set(this.dice.filter((d) => !d.isTemporaryAdvantageExtra).map((d) => d.skin));
    const hasMixedSkins = skinSet.size > 1 || this.useMixedSkinsForNewDice;
    const activeDisplaySkin =
      this.dice.find((d) => d.selected)?.skin ?? this.skin;

    this.hud.updateState({
      totalPoolCounts,
      selectedPoolCounts,
      selectedPhysicalCount,
      totalStagedPhysicalCount,
      modifier: this.modifier,
      advantageMode: this.advantageMode,
      skin: activeDisplaySkin,
      hasMixedSkins,
      themeMode: this.themeMode,
      shakeModeActive: this.shakeModeActive,
      isRolling: Boolean(this.activeRoll),
    });
  }

  private animate = (nowMs: number): void => {
    requestAnimationFrame(this.animate);
    const dtSec = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameTimeMs) / 1000));
    this.lastFrameTimeMs = nowMs;

    const trayGroup = this.sceneManager.tableVisuals.trayGroup;
    const trayRest = this.sceneManager.tableVisuals.trayRestPos;

    // 1. Update Shake Mode physics if active
    if (this.shakeModeActive) {
      const offsets = this.interaction.getShakeOffsets();
      const shakeState = this.trayShaker.step(dtSec, offsets.x, offsets.z, (ev) => {
        const hitSkin = ev.dieId ? (this.dice.find((d) => d.id === ev.dieId)?.skin ?? this.skin) : this.skin;
        this.audio.playImpact(ev, hitSkin);
      });
      trayGroup.position.copy(shakeState.trayWorldPos);
      trayGroup.quaternion.copy(shakeState.trayWorldQuat);

      for (const d of this.dice) {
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
    } else if (this.activeRoll && this.activeRoll.trayPourAnimSec > 0) {
      // Pouring tilt animation of the Gelda trough toward the Bog-Oak Arena
      this.activeRoll.trayPourAnimSec = Math.max(0, this.activeRoll.trayPourAnimSec - dtSec);
      const p = Math.sin((this.activeRoll.trayPourAnimSec / 0.42) * Math.PI);
      trayGroup.position.set(trayRest.x - p * 0.85, trayRest.y + p * 0.95, trayRest.z);
      trayGroup.quaternion.setFromEuler(new THREE.Euler(0, 0, p * 0.58));
    } else {
      trayGroup.position.lerp(trayRest, Math.min(1, dtSec * 10));
      trayGroup.quaternion.slerp(new THREE.Quaternion(), Math.min(1, dtSec * 10));
    }

    // 2. Update active pre-simulated roll playback & spatial foley impacts
    if (this.activeRoll) {
      this.activeRoll.elapsedSec += dtSec;
      const t = this.activeRoll.elapsedSec;
      const { batch } = this.activeRoll;

      while (
        this.activeRoll.nextImpactIndex < batch.impacts.length &&
        batch.impacts[this.activeRoll.nextImpactIndex]!.time <= t
      ) {
        const imp = batch.impacts[this.activeRoll.nextImpactIndex]!;
        const impSkin = imp.dieId
          ? (this.dice.find((d) => d.id === imp.dieId)?.skin ?? this.skin)
          : this.skin;
        this.audio.playImpact(imp, impSkin);
        this.activeRoll.nextImpactIndex += 1;
      }

      for (const track of batch.tracks) {
        const die = this.dice.find((d) => d.id === track.id);
        if (die) {
          sampleTrackPoseAtTime(track, t, die.pos, die.visualQuat);
        }
      }

      if (t >= batch.durationSec) {
        this.finalizeActiveRoll();
      }
    }

    // 3. Sync 3D visual transforms, selection rings & critical pillars
    const permanentCount = this.dice.filter((d) => !d.isTemporaryAdvantageExtra).length;
    for (const d of this.dice) {
      if (d.location === 'tray') {
        const targetSlot = getTraySlotWorldPosition(d.traySlotIndex, permanentCount);
        // If Shake Mode is active, keep unselected tray dice riding with or tucked cleanly at rest
        if (this.shakeModeActive) {
          d.visual.root.visible = false;
        } else {
          d.visual.root.visible = true;
          d.pos.lerp(targetSlot, Math.min(1, dtSec * 14));
        }
      } else {
        d.visual.root.visible = true;
      }

      d.visual.root.position.copy(d.pos);
      d.visual.mesh.quaternion.copy(d.visualQuat);

      // Grounding Contact Ambient-Occlusion Shadow beneath each die
      const contactMat = d.visual.contactShadow.material as THREE.MeshBasicMaterial;
      if (d.location === 'shaking' || !d.visual.root.visible) {
        contactMat.opacity = 0;
      } else {
        const floorY = d.location === 'tray' ? TABLE_LAYOUT.trayFloorY : 0.0;
        const clearance = Math.max(0, d.pos.y - floorY - 0.36);
        d.visual.contactShadow.position.y = floorY - d.pos.y + 0.005;
        const baseStrength =
          d.skin === 'amber' ? 0.52 : d.skin === 'white_amber' ? 0.68 : 0.82;
        contactMat.opacity = baseStrength * Math.exp(-clearance * 1.15);
        const s = 1.0 + Math.min(0.65, clearance * 0.28);
        d.visual.contactShadow.scale.set(s, 1, s);
      }

      // Selection & hover ring beneath die (shown in Gelda tray for multi-select, and subtly on hover on table)
      const ringMat = d.visual.selectionRing.material as THREE.MeshBasicMaterial;
      const isHovered = this.interaction.hoveredDieId === d.id;
      if (d.location === 'tray') {
        if (d.selected) {
          ringMat.color.setHex(isHovered ? 0xffe082 : 0xf5a638);
          ringMat.opacity = isHovered ? 0.85 : 0.56;
          d.visual.selectionRing.position.y = -0.38;
        } else if (isHovered) {
          ringMat.color.setHex(0xd9c6a5);
          ringMat.opacity = 0.42;
          d.visual.selectionRing.position.y = -0.38;
        } else {
          ringMat.opacity = 0.0;
        }
      } else if (d.location === 'table') {
        if (isHovered) {
          ringMat.color.setHex(0xffe082);
          ringMat.opacity = 0.45;
          d.visual.selectionRing.position.y = -d.pos.y + 0.012;
        } else {
          ringMat.opacity = 0.0;
        }
      } else if (d.location === 'grabbed') {
        // Drop-shadow aim ring projected onto the oak table (y = 0.02)!
        ringMat.color.setHex(0xffc14d);
        ringMat.opacity = 0.65;
        d.visual.selectionRing.position.y = -d.pos.y + 0.02;
      } else {
        ringMat.opacity = 0.0;
      }

      // Critical light pillar
      const pillarMat = d.visual.critPillar.material as THREE.MeshBasicMaterial;
      if (d.critStatus === 'nat20') {
        pillarMat.color.setHex(0xffb838);
        pillarMat.opacity = 0.22 + Math.sin(nowMs * 0.006) * 0.06;
      } else if (d.critStatus === 'nat1') {
        pillarMat.color.setHex(0x5b82b8);
        pillarMat.opacity = 0.16;
      } else {
        pillarMat.opacity = 0.0;
      }
    }

    this.sceneManager.updateAndRender(dtSec);
  };
}

const app = new SamogitianDiceApp();
void app.init();
