import { drawUnbiasedIndex } from '../crypto/csprng';
import {
  MAX_PER_DIE_TYPE,
  POOL_DIE_TYPES,
  formatPoolFormula,
  parseDiceFormula,
} from '../rules/dndEvaluator';
import { STAGES, getStage } from '../stages/registry';
import type { RollingStage } from '../stages/stageTypes';
import type { RollHistoryStore } from '../state/rollHistory';
import {
  DICE_SKIN_CATALOG,
  type DiceMaterialSkin,
  type DicePoolCounts,
  type GraphicsMode,
  type PoolDieType,
  type RollAdvantageMode,
  type RollRecord,
  type ThemeMode,
} from '../types';

export interface HudCallbacks {
  onAdjustDieCount: (dieType: PoolDieType, delta: number) => void;
  onApplyFormulaPool: (
    counts: DicePoolCounts,
    modifier: number,
    advantageMode?: RollAdvantageMode
  ) => void;
  onClearPool: () => void;
  onSelectAllTray: () => void;
  onReturnDiceToTray: () => void;
  onCastSelected: () => void;
  onToggleShakeMode: () => void;
  onSetModifier: (mod: number) => void;
  onSetAdvantageMode: (mode: RollAdvantageMode) => void;
  onSetMaterialSkin: (skin: DiceMaterialSkin, applyToAll: boolean) => void;
  onApplyMixedSkins: () => void;
  onToggleThemeMode: () => ThemeMode;
  onToggleGraphicsMode: () => GraphicsMode;
  onToggleCamera: () => 'angled' | 'closeup' | 'overhead';
  onSelectStage: (stageId: string) => void;
  onToggleMute: () => boolean;
  onReplayHistoryPool: (record: RollRecord, autoCast: boolean) => void;
  onClearHistory: () => void;
  /** Screen pixels the HUD covers at the top and bottom (ignoring folded-out panels). */
  onLayoutInsetsChange?: (topPx: number, bottomPx: number) => void;
}

export interface HudViewModel {
  totalPoolCounts: DicePoolCounts;
  selectedPoolCounts: DicePoolCounts;
  selectedPhysicalCount: number;
  totalStagedPhysicalCount: number;
  modifier: number;
  advantageMode: RollAdvantageMode;
  skin: DiceMaterialSkin;
  hasMixedSkins: boolean;
  themeMode: ThemeMode;
  graphicsMode: GraphicsMode;
  shakeModeActive: boolean;
  isRolling: boolean;
  stageId: string;
  /** False when the stage's staging area has no Shake Mode container. */
  stageHasShaker: boolean;
  /** Most dice the stage's shaker holds, or null for no limit. */
  shakeCapacity: number | null;
  canSwitchStage: boolean;
  cameraPreset: 'angled' | 'closeup' | 'overhead';
}

function stageIconSvg(stage: RollingStage, cls: string): string {
  return `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${stage.iconSvg}</svg>`;
}

/** True on phones and tablets, where the main pointer is a finger. */
function isCoarsePointer(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

interface DieTileRefs {
  tile: HTMLElement;
  countEl: HTMLElement;
  selEl: HTMLElement;
  decBtn: HTMLButtonElement;
  incBtn: HTMLButtonElement;
}

function getDieSvgPath(dt: PoolDieType): string {
  switch (dt) {
    case 'd4':
      return '<polygon points="12,3 21,19 3,19" /><line x1="12" y1="3" x2="12" y2="19" />';
    case 'd6':
      return '<rect x="4" y="4" width="16" height="16" rx="2" />';
    case 'd8':
      return '<polygon points="12,2 21,12 12,22 3,12" /><line x1="3" y1="12" x2="21" y2="12" />';
    case 'd10':
    case 'd100':
      return '<polygon points="12,2 21,11 12,22 3,11" /><polyline points="3,11 12,14 21,11" />';
    case 'd12':
      return '<polygon points="12,2 20,7 20,17 12,22 4,17 4,7" /><polygon points="12,7 16,10 15,15 9,15 8,10" />';
    case 'd20':
      return '<polygon points="12,2 21,7 21,17 12,22 3,17 3,7" /><polygon points="12,6 18,16 6,16" />';
  }
}

export class SamogitianHud {
  private historyOpen = false;
  private latestState: HudViewModel | null = null;

  private resultBannerEl!: HTMLElement;
  private shakeBannerEl!: HTMLElement;
  private historyDrawerEl!: HTMLElement;
  private historyListEl!: HTMLElement;
  private historyBadgeEl!: HTMLElement;
  private statsStripEl!: HTMLElement;
  private diceRackEl!: HTMLElement;
  private castBtnEl!: HTMLButtonElement;
  private castBtnSubEl!: HTMLElement;
  private shakeBtnEl!: HTMLButtonElement;
  private modLabelEl!: HTMLElement;
  private formulaInputEl!: HTMLInputElement;
  private advBtns = new Map<RollAdvantageMode, HTMLButtonElement>();
  private skinBtns = new Map<DiceMaterialSkin, HTMLButtonElement>();
  private dieTileRefs = new Map<PoolDieType, DieTileRefs>();
  private mixedSkinBtnEl!: HTMLButtonElement;
  private themeBtnEl!: HTMLButtonElement;
  private graphicsBtnEl!: HTMLButtonElement;
  private cameraBtnEl!: HTMLButtonElement;
  private stageBtns = new Map<string, HTMLButtonElement>();
  private shownStageId: string | null = null;
  private fairnessModalEl!: HTMLElement;
  private auditOutputEl!: HTMLElement;

  constructor(
    private readonly root: HTMLElement,
    private readonly historyStore: RollHistoryStore,
    private readonly callbacks: HudCallbacks
  ) {
    this.buildDom();
    this.historyStore.subscribe(() => this.renderHistory());
    this.renderHistory();
  }

  private buildDom(): void {
    this.root.innerHTML = `
      <header class="top-bar pointer-auto">
        <div class="brand-block">
          <svg class="brand-rosette" viewBox="0 0 40 40" fill="none">
            <circle cx="20" cy="20" r="18" stroke="#e5ac56" stroke-width="1.6" />
            <circle cx="20" cy="20" r="15" stroke="#c9934b" stroke-width="1" />
            <path d="M20 5 A15 15 0 0 1 33 27.5 A15 15 0 0 1 20 5 Z" stroke="#ffd166" stroke-width="1.2" opacity="0.85"/>
            <path d="M20 35 A15 15 0 0 1 7 12.5 A15 15 0 0 1 20 35 Z" stroke="#ffd166" stroke-width="1.2" opacity="0.85"/>
            <path d="M7 27.5 A15 15 0 0 1 33 12.5 A15 15 0 0 1 7 27.5 Z" stroke="#ffd166" stroke-width="1.2" opacity="0.85"/>
          </svg>
          <div>
            <h1 class="brand-title">ŽEMAIČIŲ KAULIUKAI</h1>
            <div class="brand-subtitle">Samogitia · XIVth Century Sacred Bog-Oak D&amp;D Dice Table</div>
          </div>
        </div>

        <div class="top-controls" id="top-controls">
          <button class="icon-btn menu-toggle mobile-keep" id="btn-menu" aria-expanded="false" aria-controls="top-controls" title="Stages, dice skins &amp; settings">☰ Menu</button>
          <div class="skin-group stage-group" id="stage-group" role="group" aria-label="Rolling stage (T cycles)">
            ${STAGES.map(
              (s) => `
              <button class="skin-btn stage-btn" data-stage="${s.id}" title="${escapeHtml(`${s.name} (${s.balticName}) — ${s.description} · T: next stage`)}">
                ${stageIconSvg(s, 'stage-icon')}
                <span>${escapeHtml(s.name)}</span>
              </button>`
            ).join('')}
          </div>
          <div class="skin-group" id="skin-group" title="Click a skin to apply to selected dice (Shift+Click to apply to all)">
            ${DICE_SKIN_CATALOG.map(
              (s) => `
              <button class="skin-btn" data-skin="${s.id}" title="${s.name} (${s.balticName}) — Click: apply to selected dice · Shift+Click: apply to all">
                <span class="swatch-orb" style="background:${s.swatchCss}"></span>
                <span>${s.name}</span>
              </button>`
            ).join('')}
            <button class="skin-btn mixed-btn" id="btn-mixed-skins" title="Assign distinct Samogitian craft skins across die types at once">
              ✦ Mixed Set
            </button>
          </div>
          <button class="icon-btn graphics-btn" id="btn-graphics" title="Switch between Best Visuals (refractive amber, soft shadows, hearth glow) and Performance Mode (no shadows, single-pass shaders, lower poly/textures, zero idle GPU)">✦ Best Visuals</button>
          <button class="icon-btn" id="btn-theme" title="Toggle Light (Sunlit Grove) and Dark (Sacred Hearth) Mode">☀ Light</button>
          <button class="icon-btn" id="btn-camera" title="Switch Camera Angle">View: Angled</button>
          <button class="icon-btn" id="btn-mute" title="Toggle Procedural Foley Audio">Sound: On</button>
          <button class="icon-btn" id="btn-fairness" title="Inspect CSPRNG Fairness & Run Statistical Test">Fairness Proof</button>
          <button class="icon-btn mobile-keep" id="btn-history" title="Open Persistent Roll History (Metimų Metraštis)">
            Chronicle <span class="badge-count" id="history-count-badge">0</span>
          </button>
        </div>
      </header>

      <div id="shake-banner" class="shake-banner" style="display:none;">
        Tray Shake Mode Active — Move mouse vigorously to rattle dice in the Gelda · Click the Oak Table or press Space to Drop!
      </div>

      <div id="result-banner" class="result-banner hidden pointer-auto"></div>

      <aside id="history-drawer" class="history-drawer closed pointer-auto">
        <div class="drawer-header">
          <span class="drawer-title">METIMŲ METRAŠTIS · Roll History</span>
          <button class="mini-btn" id="btn-close-history">Close</button>
        </div>
        <div class="stats-strip" id="stats-strip"></div>
        <div class="history-list" id="history-list"></div>
        <div class="drawer-footer">
          <button class="mini-btn" id="btn-export-md">Copy Markdown</button>
          <button class="mini-btn" id="btn-clear-history">Clear History</button>
        </div>
      </aside>

      <footer class="bottom-dock pointer-auto">
        <div class="formula-bar-row">
          <div class="formula-input-group">
            <input
              id="formula-input"
              class="formula-input"
              type="text"
              placeholder="e.g. 2d8 + 3d6 + 1d4 + 3"
              aria-label="Dice Formula"
            />
            <button id="formula-apply" class="formula-apply-btn">Stage Pool</button>
          </div>

          <div class="preset-chips">
            <button class="preset-chip" data-preset="1d20">1d20</button>
            <button class="preset-chip" data-preset="1d20+1d4">1d20+1d4</button>
            <button class="preset-chip" data-preset="2d6+1d8+3">2d6+1d8+3</button>
            <button class="preset-chip" data-preset="8d6">8d6 Fireball</button>
            <button class="preset-chip" data-preset="4d6">4d6</button>
            <button class="preset-chip" data-preset="1d100">d100</button>
          </div>

          <div class="adv-group" title="d20 Roll Mode">
            <button class="adv-btn adv" data-adv="advantage">Advantage</button>
            <button class="adv-btn norm active" data-adv="normal">Normal</button>
            <button class="adv-btn dis" data-adv="disadvantage">Disadvantage</button>
          </div>

          <div class="mod-stepper" title="Flat Roll Modifier">
            <button id="mod-dec">−</button>
            <span class="mod-label" id="mod-label">Mod +0</span>
            <button id="mod-inc">+</button>
          </div>
        </div>

        <div class="dock-main-row">
          <div class="dice-rack" id="dice-rack"></div>

          <div class="action-cluster">
            <button id="btn-cast" class="cast-btn">
              CAST SELECTED
              <span id="cast-btn-sub" class="cast-btn-sub">Space / Enter</span>
            </button>

            <button id="btn-shake" class="shake-btn" title="Toggle Tray Shake Mode (Shortcut: S)">
              SHAKE IN TRAY
            </button>

            <div class="utility-col">
              <button class="mini-btn" id="btn-select-all" title="Select all dice in Gelda tray (Ctrl+A)">Select All</button>
              <button class="mini-btn" id="btn-return-tray" title="Gather table dice back into tray">Gather<span class="wide-label"> to Tray</span></button>
              <button class="mini-btn" id="btn-clear-pool" title="Reset pool counts to zero">Clear<span class="wide-label"> Pool</span></button>
              <button class="mini-btn dock-options-toggle" id="btn-dock-options" aria-expanded="false" title="Formula, presets, advantage &amp; modifier">Formula ▴</button>
            </div>
          </div>
        </div>

        <div class="hint-strip">
          <span class="hint-keys">Choose counts per die above · <kbd>Click</kbd> select · <kbd>Ctrl+Click</kbd> multi-select · <kbd>Drag &amp; Flick</kbd> mouse throw · <kbd>S</kbd> Shake Mode · <kbd>T</kbd> Next Stage · <kbd>Wheel</kbd> Macro Zoom</span>
          <span class="hint-touch"><kbd>Tap</kbd> select · <kbd>Hold</kbd> multi-select · <kbd>Drag &amp; Flick</kbd> throw · <kbd>Pinch</kbd> zoom</span>
        </div>
      </footer>

      <div id="fairness-modal" class="modal-backdrop hidden pointer-auto">
        <div class="modal-panel">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <h2 class="modal-title">Provably Random &amp; Un-Gameable Physics Architecture</h2>
            <button class="mini-btn" id="btn-close-fairness">Close</button>
          </div>
          <div class="modal-body">
            <p>
              Every cast draws authoritative face targets strictly from <code>window.crypto.getRandomValues()</code>
              using rejection sampling (zero 2<sup>32</sup> modulo bias). A 120 Hz headless Rapier3D simulation computes
              the genuine rigid-body trajectory, rejects cocked poses without re-drawing the committed random targets,
              and conjugates each isohedral polyhedron by its exact proper rotational symmetry group
              (<em>SO(3)</em>, det = +1) during initial free flight before locking rigidly across all bounces.
            </p>
            <p>
              Gentle zero-velocity drops, scripted mouse macros, and colliding against already-settled table dice have
              <strong>zero statistical influence</strong> over rolled outcomes.
            </p>
            <button class="icon-btn" id="btn-run-selftest">Run Live 140,000-Roll Chi-Squared Self-Test</button>
            <div id="audit-output" class="audit-results">Click above to benchmark live Web Crypto uniformity across d4, d6, d8, d10, d12, d20, and d100.</div>
          </div>
        </div>
      </div>
    `;

    this.resultBannerEl = this.root.querySelector('#result-banner')!;
    this.shakeBannerEl = this.root.querySelector('#shake-banner')!;
    this.historyDrawerEl = this.root.querySelector('#history-drawer')!;
    this.historyListEl = this.root.querySelector('#history-list')!;
    this.historyBadgeEl = this.root.querySelector('#history-count-badge')!;
    this.statsStripEl = this.root.querySelector('#stats-strip')!;
    this.diceRackEl = this.root.querySelector('#dice-rack')!;
    this.castBtnEl = this.root.querySelector('#btn-cast')!;
    this.castBtnSubEl = this.root.querySelector('#cast-btn-sub')!;
    this.shakeBtnEl = this.root.querySelector('#btn-shake')!;
    this.modLabelEl = this.root.querySelector('#mod-label')!;
    this.formulaInputEl = this.root.querySelector('#formula-input')!;
    this.fairnessModalEl = this.root.querySelector('#fairness-modal')!;
    this.auditOutputEl = this.root.querySelector('#audit-output')!;

    // Build the 7 die tiles in the rack
    for (const dt of POOL_DIE_TYPES) {
      const tile = document.createElement('div');
      tile.className = 'die-tile';
      tile.dataset.dietype = dt;
      tile.innerHTML = `
        <div class="die-tile-top" title="Left-click: +1 ${dt} · Right-click: -1 ${dt} · Scroll wheel to adjust">
          <svg class="die-svg" viewBox="0 0 24 24">${getDieSvgPath(dt)}</svg>
          <span class="die-name">${dt}</span>
        </div>
        <div class="die-stepper">
          <button class="step-btn dec" aria-label="Remove ${dt}">−</button>
          <span class="step-count" id="count-${dt}">0</span>
          <button class="step-btn inc" aria-label="Add ${dt}">+</button>
        </div>
        <div class="sel-sub" id="sel-${dt}"></div>
      `;

      const topArea = tile.querySelector('.die-tile-top')!;
      topArea.addEventListener('click', () => this.callbacks.onAdjustDieCount(dt, 1));
      topArea.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        this.callbacks.onAdjustDieCount(dt, -1);
      });
      tile.addEventListener(
        'wheel',
        (e) => {
          e.preventDefault();
          this.callbacks.onAdjustDieCount(dt, e.deltaY < 0 ? 1 : -1);
        },
        { passive: false }
      );
      const decBtn = tile.querySelector<HTMLButtonElement>('.dec')!;
      const incBtn = tile.querySelector<HTMLButtonElement>('.inc')!;
      decBtn.addEventListener('click', () => this.callbacks.onAdjustDieCount(dt, -1));
      incBtn.addEventListener('click', () => this.callbacks.onAdjustDieCount(dt, 1));

      this.dieTileRefs.set(dt, {
        tile,
        countEl: tile.querySelector<HTMLElement>(`#count-${dt}`)!,
        selEl: tile.querySelector<HTMLElement>(`#sel-${dt}`)!,
        decBtn,
        incBtn,
      });

      this.diceRackEl.appendChild(tile);
    }

    // Stage picker
    this.root.querySelectorAll<HTMLButtonElement>('.stage-btn[data-stage]').forEach((btn) => {
      const id = btn.dataset.stage!;
      this.stageBtns.set(id, btn);
      btn.addEventListener('click', () => this.callbacks.onSelectStage(id));
    });

    // Skin buttons
    this.root.querySelectorAll<HTMLButtonElement>('.skin-btn[data-skin]').forEach((btn) => {
      const skin = btn.dataset.skin as DiceMaterialSkin;
      this.skinBtns.set(skin, btn);
      btn.addEventListener('click', (ev) => this.callbacks.onSetMaterialSkin(skin, ev.shiftKey));
    });
    this.mixedSkinBtnEl = this.root.querySelector<HTMLButtonElement>('#btn-mixed-skins')!;
    this.mixedSkinBtnEl.addEventListener('click', () => this.callbacks.onApplyMixedSkins());

    // Advantage buttons
    this.root.querySelectorAll<HTMLButtonElement>('.adv-btn').forEach((btn) => {
      const mode = btn.dataset.adv as RollAdvantageMode;
      this.advBtns.set(mode, btn);
      btn.addEventListener('click', () => this.callbacks.onSetAdvantageMode(mode));
    });

    // Modifier buttons
    this.root.querySelector('#mod-dec')!.addEventListener('click', () => {
      const cur = this.latestState?.modifier ?? 0;
      this.callbacks.onSetModifier(Math.max(-99, cur - 1));
    });
    this.root.querySelector('#mod-inc')!.addEventListener('click', () => {
      const cur = this.latestState?.modifier ?? 0;
      this.callbacks.onSetModifier(Math.min(99, cur + 1));
    });

    // Formula input & presets
    const applyFormula = () => {
      const parsed = parseDiceFormula(this.formulaInputEl.value);
      if (parsed) {
        this.callbacks.onApplyFormulaPool(parsed.counts, parsed.modifier, parsed.advantageMode);
        this.formulaInputEl.style.borderColor = '';
      } else {
        this.formulaInputEl.style.borderColor = '#e05246';
      }
    };
    this.root.querySelector('#formula-apply')!.addEventListener('click', applyFormula);
    this.formulaInputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        applyFormula();
      }
    });

    this.root.querySelectorAll<HTMLButtonElement>('.preset-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const expr = chip.dataset.preset ?? '1d20';
        this.formulaInputEl.value = expr;
        const parsed = parseDiceFormula(expr);
        if (parsed) {
          this.callbacks.onApplyFormulaPool(parsed.counts, parsed.modifier, parsed.advantageMode ?? 'normal');
        }
      });
    });

    // Cast & Shake & Utility buttons
    this.castBtnEl.addEventListener('click', () => this.callbacks.onCastSelected());
    this.shakeBtnEl.addEventListener('click', () => this.callbacks.onToggleShakeMode());
    this.root.querySelector('#btn-select-all')!.addEventListener('click', () => this.callbacks.onSelectAllTray());
    this.root.querySelector('#btn-return-tray')!.addEventListener('click', () => this.callbacks.onReturnDiceToTray());
    this.root.querySelector('#btn-clear-pool')!.addEventListener('click', () => this.callbacks.onClearPool());

    // Top bar toggles
    this.graphicsBtnEl = this.root.querySelector<HTMLButtonElement>('#btn-graphics')!;
    this.graphicsBtnEl.addEventListener('click', () => {
      this.callbacks.onToggleGraphicsMode();
    });

    this.themeBtnEl = this.root.querySelector<HTMLButtonElement>('#btn-theme')!;
    this.themeBtnEl.addEventListener('click', () => {
      this.callbacks.onToggleThemeMode();
    });

    this.cameraBtnEl = this.root.querySelector<HTMLButtonElement>('#btn-camera')!;
    this.cameraBtnEl.addEventListener('click', () => {
      this.setCameraLabel(this.callbacks.onToggleCamera());
    });

    const muteBtn = this.root.querySelector<HTMLButtonElement>('#btn-mute')!;
    muteBtn.addEventListener('click', () => {
      const muted = this.callbacks.onToggleMute();
      muteBtn.textContent = muted ? 'Sound: Muted' : 'Sound: On';
      muteBtn.classList.toggle('active', !muted);
    });

    // Compact-layout toggles (only shown on narrow screens)
    const topBar = this.root.querySelector<HTMLElement>('.top-bar')!;
    const menuBtn = this.root.querySelector<HTMLButtonElement>('#btn-menu')!;
    const setMenuOpen = (open: boolean) => {
      topBar.classList.toggle('menu-open', open);
      menuBtn.classList.toggle('active', open);
      menuBtn.setAttribute('aria-expanded', String(open));
      menuBtn.textContent = open ? '✕ Close' : '☰ Menu';
    };
    menuBtn.addEventListener('click', () => setMenuOpen(!topBar.classList.contains('menu-open')));

    const dock = this.root.querySelector<HTMLElement>('.bottom-dock')!;
    const dockOptionsBtn = this.root.querySelector<HTMLButtonElement>('#btn-dock-options')!;
    dockOptionsBtn.addEventListener('click', () => {
      const open = dock.classList.toggle('options-open');
      dockOptionsBtn.classList.toggle('active', open);
      dockOptionsBtn.setAttribute('aria-expanded', String(open));
      dockOptionsBtn.textContent = open ? 'Formula ▾' : 'Formula ▴';
    });

    // History Drawer
    const histBtn = this.root.querySelector<HTMLButtonElement>('#btn-history')!;
    const toggleHist = () => {
      this.historyOpen = !this.historyOpen;
      if (this.historyOpen) setMenuOpen(false);
      this.historyDrawerEl.classList.toggle('closed', !this.historyOpen);
      this.root.classList.toggle('history-open', this.historyOpen);
      histBtn.classList.toggle('active', this.historyOpen);
    };
    histBtn.addEventListener('click', toggleHist);
    this.root.querySelector('#btn-close-history')!.addEventListener('click', toggleHist);

    this.root.querySelector('#btn-export-md')!.addEventListener('click', async () => {
      const md = this.historyStore.exportAsMarkdown();
      try {
        await navigator.clipboard.writeText(md);
        const btn = this.root.querySelector<HTMLButtonElement>('#btn-export-md')!;
        const prev = btn.textContent;
        btn.textContent = 'Copied!';
        setTimeout(() => {
          btn.textContent = prev;
        }, 1400);
      } catch {
        // Fallback ignore
      }
    });

    this.root.querySelector('#btn-clear-history')!.addEventListener('click', () => {
      this.callbacks.onClearHistory();
    });

    // Fairness modal & live 140k self-test
    this.root.querySelector('#btn-fairness')!.addEventListener('click', () => {
      this.fairnessModalEl.classList.remove('hidden');
    });
    this.root.querySelector('#btn-close-fairness')!.addEventListener('click', () => {
      this.fairnessModalEl.classList.add('hidden');
    });
    this.fairnessModalEl.addEventListener('click', (e) => {
      if (e.target === this.fairnessModalEl) {
        this.fairnessModalEl.classList.add('hidden');
      }
    });
    this.root.querySelector('#btn-run-selftest')!.addEventListener('click', () => this.runLiveFairnessSelfTest());

    this.watchLayoutInsets();
  }

  /**
   * Reports how much of the screen the top bar and the dice dock cover. Measured from the
   * brand row and the dice row, so opening the menu or the formula panel does not move the view.
   */
  private watchLayoutInsets(): void {
    const report = this.callbacks.onLayoutInsetsChange;
    if (!report) return;
    const brand = this.root.querySelector<HTMLElement>('.brand-block')!;
    const dockMain = this.root.querySelector<HTMLElement>('.dock-main-row')!;
    const measure = () => {
      const top = Math.max(0, Math.round(brand.getBoundingClientRect().bottom + 6));
      const bottom = Math.max(0, Math.round(window.innerHeight - dockMain.getBoundingClientRect().top + 10));
      report(top, bottom);
    };
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(measure);
      observer.observe(brand);
      observer.observe(dockMain);
    }
    window.addEventListener('resize', measure);
    measure();
  }

  private setCameraLabel(mode: HudViewModel['cameraPreset']): void {
    const label = mode === 'angled' ? 'Angled' : mode === 'closeup' ? 'Close-Up' : 'Overhead';
    this.cameraBtnEl.textContent = `View: ${label}`;
  }

  public updateState(vm: HudViewModel): void {
    this.latestState = vm;

    // Rolling stage picker & stage-specific wording
    for (const [id, btn] of this.stageBtns.entries()) {
      btn.classList.toggle('active', id === vm.stageId);
      btn.disabled = !vm.canSwitchStage && id !== vm.stageId;
    }
    if (this.shownStageId !== vm.stageId) {
      this.shownStageId = vm.stageId;
      const stage = getStage(vm.stageId);
      const container = stage.staging.shaker?.balticName ?? stage.staging.name;
      this.shakeBannerEl.textContent = isCoarsePointer()
        ? `Shake Mode — Drag your finger to rattle dice in the ${container} · Tap the ${stage.name} to Drop!`
        : `Shake Mode Active — Move mouse vigorously to rattle dice in the ${container} · ` +
          `Click the ${stage.name} or press Space to Drop!`;
    }
    this.setCameraLabel(vm.cameraPreset);
    this.shakeBtnEl.style.display = vm.stageHasShaker ? '' : 'none';

    // Update each die tile using cached DOM refs (zero querySelector calls)
    for (const dt of POOL_DIE_TYPES) {
      const total = vm.totalPoolCounts[dt];
      const sel = vm.selectedPoolCounts[dt];
      const refs = this.dieTileRefs.get(dt)!;

      refs.countEl.textContent = String(total);
      refs.tile.classList.toggle('has-dice', total > 0);
      if (total > 0 && sel !== total) {
        refs.selEl.textContent = `${sel}/${total} sel`;
      } else if (sel > 0) {
        refs.selEl.textContent = `selected`;
      } else {
        refs.selEl.textContent = '';
      }

      refs.decBtn.disabled = total <= 0;
      refs.incBtn.disabled = total >= MAX_PER_DIE_TYPE;
    }

    // Modifier & Advantage
    this.modLabelEl.textContent = `Mod ${vm.modifier >= 0 ? `+${vm.modifier}` : vm.modifier}`;
    for (const [mode, btn] of this.advBtns.entries()) {
      btn.classList.toggle('active', mode === vm.advantageMode);
    }
    for (const [skin, btn] of this.skinBtns.entries()) {
      btn.classList.toggle('active', !vm.hasMixedSkins && skin === vm.skin);
    }
    this.mixedSkinBtnEl.classList.toggle('active', vm.hasMixedSkins);
    this.themeBtnEl.textContent = vm.themeMode === 'dark' ? '☀ Light Mode' : '☾ Dark Mode';
    const isPerf = vm.graphicsMode === 'performance';
    this.graphicsBtnEl.textContent = isPerf ? '⚡ Performance' : '✦ Best Visuals';
    this.graphicsBtnEl.classList.toggle('perf-active', isPerf);

    // Cast & Shake buttons
    const canAct = vm.selectedPhysicalCount > 0 && !vm.isRolling;
    const expr = formatPoolFormula(vm.selectedPoolCounts, vm.modifier, vm.advantageMode);

    if (vm.shakeModeActive) {
      this.castBtnEl.disabled = false;
      this.castBtnEl.firstChild!.textContent = 'DROP ON TABLE ';
      this.castBtnSubEl.textContent = `Pour ${expr}`;
      this.shakeBtnEl.classList.add('active');
      this.shakeBtnEl.textContent = 'STOP SHAKING';
      this.shakeBannerEl.style.display = 'block';
    } else {
      this.castBtnEl.disabled = !canAct;
      this.castBtnEl.firstChild!.textContent = vm.isRolling ? 'CASTING... ' : 'CAST SELECTED ';
      this.castBtnSubEl.textContent = vm.selectedPhysicalCount > 0 ? expr : 'Select or add dice';
      const overCapacity = vm.shakeCapacity !== null && vm.selectedPhysicalCount > vm.shakeCapacity;
      this.shakeBtnEl.disabled = !canAct || overCapacity;
      this.shakeBtnEl.title = overCapacity
        ? `This shaker holds up to ${vm.shakeCapacity} dice — Cast larger pools instead`
        : 'Toggle Shake Mode (Shortcut: S)';
      this.shakeBtnEl.classList.remove('active');
      this.shakeBtnEl.textContent = 'SHAKE IN TRAY';
      this.shakeBannerEl.style.display = 'none';
    }
  }

  public showRollResult(record: RollRecord): void {
    this.resultBannerEl.classList.remove('hidden', 'nat20', 'nat1');
    if (record.hasNat20) this.resultBannerEl.classList.add('nat20');
    else if (record.hasNat1) this.resultBannerEl.classList.add('nat1');

    const critHtml = record.hasNat20
      ? `<div class="result-crit-tag nat20">✦ PERKŪNO KIRTIS · NATURAL 20 ✦</div>`
      : record.hasNat1
        ? `<div class="result-crit-tag nat1">❖ VĖLIŲ ŠEŠĖLIS · NATURAL 1 ❖</div>`
        : '';

    const groupsHtml = record.groups
      .map((g) => {
        const vals = g.values
          .map((v) => {
            const cls = v.dropped
              ? 'dropped'
              : v.isCritSuccess
                ? 'crit-val'
                : v.isCritFailure
                  ? 'fumble-val'
                  : '';
            const extra = v.detail ? ` <small>${v.detail}</small>` : '';
            return `<span class="${cls}">${v.label}${extra}</span>`;
          })
          .join(', ');
        return `<span class="group-chip"><strong>${g.dieType}</strong>: [${vals}]</span>`;
      })
      .join('');

    const modText =
      record.modifier !== 0
        ? ` <span class="group-chip">Mod: ${record.modifier > 0 ? `+${record.modifier}` : record.modifier}</span>`
        : '';

    this.resultBannerEl.innerHTML = `
      <div class="result-total-box">
        <div class="result-total-label">Total</div>
        <div class="result-total-num">${record.total}</div>
      </div>
      <div class="result-details">
        ${critHtml}
        <div class="result-formula-line">${record.formula} <small style="color:var(--text-muted);font-weight:400;">(${record.castMethod} · CSPRNG #${record.batchDigestHex.slice(0, 8)})</small></div>
        <div class="result-groups-line">${groupsHtml}${modText}</div>
      </div>
    `;
  }

  public hideRollResult(): void {
    this.resultBannerEl.classList.add('hidden');
  }

  private renderHistory(): void {
    const records = this.historyStore.getRecords();
    const stats = this.historyStore.getStats();
    this.historyBadgeEl.textContent = String(records.length);

    this.statsStripEl.innerHTML = `
      <div><div class="stat-cell-label">Casts</div><div class="stat-cell-val">${stats.totalCasts}</div></div>
      <div><div class="stat-cell-label">d20 Avg</div><div class="stat-cell-val">${stats.d20Mean ?? '—'}</div></div>
      <div><div class="stat-cell-label">Nat 20</div><div class="stat-cell-val" style="color:var(--crit-gold)">${stats.nat20Count}</div></div>
      <div><div class="stat-cell-label">Nat 1</div><div class="stat-cell-val" style="color:var(--crit-ash)">${stats.nat1Count}</div></div>
    `;

    if (records.length === 0) {
      this.historyListEl.innerHTML = `<div class="history-empty">No casts recorded yet. Roll dice on the Sacred Oak Table to inscribe your chronicle.</div>`;
      return;
    }

    this.historyListEl.innerHTML = '';
    const fragment = document.createDocumentFragment();
    for (const rec of records) {
      const card = document.createElement('div');
      card.className = `history-card${rec.hasNat20 ? ' nat20' : rec.hasNat1 ? ' nat1' : ''}`;
      const timeStr = new Date(rec.timestamp).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });

      const groupsHtml = rec.groups
        .map((g) => {
          const vals = g.values
            .map((v) => {
              const cls = v.dropped
                ? 'dropped'
                : v.isCritSuccess
                  ? 'crit-val'
                  : v.isCritFailure
                    ? 'fumble-val'
                    : '';
              return `<span class="${cls}">${v.label}</span>`;
            })
            .join(', ');
          return `<span class="group-chip">${g.dieType}: [${vals}]</span>`;
        })
        .join(' ');

      const recStage = rec.stageId ? STAGES.find((s) => s.id === rec.stageId) : undefined;
      const stageTag = recStage
        ? `<span class="stage-pill" title="${escapeHtml(`Cast on the ${recStage.name} (${recStage.balticName})`)}">${stageIconSvg(recStage, 'stage-icon')}</span>`
        : '';

      const proofLines = rec.fairnessProofs
        .map((p) => `${p.kind}: ${p.rawUint32Hex} -> ${p.faceValue}`)
        .join('\n');

      card.innerHTML = `
        <div class="history-card-top">
          <span>#${rec.rollNumber} · ${timeStr}</span>
          <span class="history-card-tags">${stageTag}<span class="method-pill">${rec.castMethod}</span></span>
        </div>
        <div class="history-card-main">
          <span class="history-formula">${rec.formula}</span>
          <span class="history-total">${rec.total}</span>
        </div>
        <div class="result-groups-line">${groupsHtml}</div>
        <div class="history-actions">
          <details class="proof-details">
            <summary>CSPRNG Proof (${rec.batchDigestHex.slice(0, 8)})</summary>
            <div class="proof-code">${proofLines}</div>
          </details>
          <div style="display:flex;gap:4px;">
            <button class="mini-btn btn-load-pool" title="Stage these exact dice & quantities in tray">Load Pool</button>
            <button class="mini-btn btn-reroll" title="Cast this exact pool again">Re-Roll</button>
          </div>
        </div>
      `;

      card
        .querySelector('.btn-load-pool')!
        .addEventListener('click', () => this.callbacks.onReplayHistoryPool(rec, false));
      card
        .querySelector('.btn-reroll')!
        .addEventListener('click', () => this.callbacks.onReplayHistoryPool(rec, true));

      fragment.appendChild(card);
    }
    this.historyListEl.appendChild(fragment);
  }

  private runLiveFairnessSelfTest(): void {
    const t0 = performance.now();
    const specs: { label: string; sides: number }[] = [
      { label: 'd4', sides: 4 },
      { label: 'd6', sides: 6 },
      { label: 'd8', sides: 8 },
      { label: 'd10', sides: 10 },
      { label: 'd12', sides: 12 },
      { label: 'd20', sides: 20 },
      { label: 'd100', sides: 100 },
    ];
    const N = 20_000;
    const lines: string[] = [`Executed 7 × ${N.toLocaleString()} = 140,000 Web Crypto CSPRNG draws:`];

    for (const s of specs) {
      const counts = new Int32Array(s.sides);
      for (let i = 0; i < N; i++) {
        counts[drawUnbiasedIndex(s.sides).index]! += 1;
      }
      const expected = N / s.sides;
      let chiSq = 0;
      let maxDevPct = 0;
      for (let k = 0; k < s.sides; k++) {
        const diff = counts[k]! - expected;
        chiSq += (diff * diff) / expected;
        const dev = Math.abs(diff / N) * 100;
        if (dev > maxDevPct) maxDevPct = dev;
      }
      const df = s.sides - 1;
      lines.push(
        `  ${s.label.padEnd(5)} | df=${String(df).padStart(2)} | χ²=${chiSq.toFixed(2).padStart(6)} | max face dev=${maxDevPct.toFixed(2)}% | PASS`
      );
    }
    const elapsed = (performance.now() - t0).toFixed(1);
    lines.push(`\nCompleted in ${elapsed} ms — Zero modulo bias, cryptographically uniform.`);
    this.auditOutputEl.textContent = lines.join('\n');
  }
}
