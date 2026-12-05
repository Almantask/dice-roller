import { drawUnbiasedIndex } from '../crypto/csprng';
import {
  getLang,
  getLocale,
  localName,
  onLangChange,
  setLang,
  stageDescription,
  t,
  type Lang,
  type MessageKey,
} from '../i18n';
import {
  MAX_PER_DIE_TYPE,
  POOL_DIE_TYPES,
  formatPoolFormula,
  parseDiceFormula,
} from '../rules/dndEvaluator';
import { AVAILABLE_STAGES, STAGES, getStage } from '../stages/registry';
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

function castMethodLabel(method: RollRecord['castMethod']): string {
  return t(`method.${method}` as MessageKey);
}

/** `n` with exactly `digits` decimals in the given locale (a decimal comma in Lithuanian), no grouping. */
function fixed(n: number, digits: number, locale: string | undefined): string {
  return n.toLocaleString(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: false });
}

function signed(n: number): string {
  return n >= 0 ? `+${n}` : String(n);
}

interface AuditRow {
  die: string;
  df: number;
  chiSq: number;
  maxDevPct: number;
}

interface DieTileRefs {
  tile: HTMLElement;
  topEl: HTMLElement;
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
  private graphicsBtns = new Map<GraphicsMode, HTMLButtonElement>();
  private cameraBtnEl!: HTMLButtonElement;
  private stageBtns = new Map<string, HTMLButtonElement>();
  private shownStageId: string | null = null;
  private fairnessModalEl!: HTMLElement;
  private auditOutputEl!: HTMLElement;
  private muteBtnEl!: HTMLButtonElement;
  private menuBtnEl!: HTMLButtonElement;
  private topBarEl!: HTMLElement;
  private dockEl!: HTMLElement;
  private dockOptionsBtnEl!: HTMLButtonElement;
  private muted = false;
  private shownResult: RollRecord | null = null;
  private lastAudit: { rows: AuditRow[]; perDie: number; elapsedMs: number } | null = null;

  constructor(
    private readonly root: HTMLElement,
    private readonly historyStore: RollHistoryStore,
    private readonly callbacks: HudCallbacks
  ) {
    this.buildDom();
    this.historyStore.subscribe(() => this.renderHistory());
    this.applyLanguage();
    onLangChange(() => this.applyLanguage());
  }

  /** Writes every label in the current language. Runs at start-up and on each language switch. */
  private applyLanguage(): void {
    document.documentElement.lang = getLang();
    this.root.querySelectorAll<HTMLButtonElement>('.seg-btn[data-lang]').forEach((btn) => {
      const on = btn.dataset.lang === getLang();
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', String(on));
    });
    document.title = t('meta.title');

    const each = (attr: string, fn: (el: HTMLElement, key: MessageKey) => void) =>
      this.root.querySelectorAll<HTMLElement>(`[data-${attr}]`).forEach((el) => {
        fn(el, el.getAttribute(`data-${attr}`) as MessageKey);
      });
    each('i18n', (el, key) => (el.textContent = t(key)));
    each('i18n-html', (el, key) => (el.innerHTML = t(key)));
    each('i18n-title', (el, key) => (el.title = t(key)));
    each('i18n-aria', (el, key) => el.setAttribute('aria-label', t(key)));
    each('i18n-placeholder', (el, key) => el.setAttribute('placeholder', t(key)));

    for (const stage of AVAILABLE_STAGES) {
      const btn = this.stageBtns.get(stage.id);
      if (!btn) continue;
      btn.querySelector('.stage-name')!.textContent = localName(stage);
      btn.title = t('stage.buttonTitle', {
        name: localName(stage),
        baltic: stage.balticName,
        description: stageDescription(stage),
      });
    }
    for (const skin of DICE_SKIN_CATALOG) {
      const btn = this.skinBtns.get(skin.id);
      if (!btn) continue;
      btn.querySelector('.skin-name')!.textContent = localName(skin);
      btn.title = t('skin.buttonTitle', { name: localName(skin), baltic: skin.balticName });
    }
    for (const [dt, refs] of this.dieTileRefs) {
      refs.topEl.title = t('die.tileTitle', { die: dt });
      refs.decBtn.setAttribute('aria-label', t('die.remove', { die: dt }));
      refs.incBtn.setAttribute('aria-label', t('die.add', { die: dt }));
    }

    this.muteBtnEl.textContent = t(this.muted ? 'sound.muted' : 'sound.on');
    this.menuBtnEl.textContent = t(this.topBarEl.classList.contains('menu-open') ? 'menu.close' : 'menu.open');
    this.dockOptionsBtnEl.textContent = t(
      this.dockEl.classList.contains('options-open') ? 'dock.optionsOpen' : 'dock.optionsClosed'
    );
    this.renderAudit();

    // Labels that depend on live state
    this.shownStageId = null;
    if (this.latestState) this.updateState(this.latestState);
    else this.setCameraLabel('angled');
    if (this.shownResult && !this.resultBannerEl.classList.contains('hidden')) {
      this.showRollResult(this.shownResult);
    }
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
            <div class="brand-subtitle" data-i18n="brand.subtitle"></div>
          </div>
        </div>

        <div class="top-controls" id="top-controls">
          <button class="icon-btn menu-toggle mobile-keep" id="btn-menu" aria-expanded="false" aria-controls="top-controls" data-i18n-title="menu.title"></button>
          <div class="skin-group stage-group" id="stage-group" role="group" data-i18n-aria="stage.groupLabel">
            ${AVAILABLE_STAGES.map(
              (s) => `
              <button class="skin-btn stage-btn" data-stage="${s.id}">
                ${stageIconSvg(s, 'stage-icon')}
                <span class="stage-name"></span>
              </button>`
            ).join('')}
          </div>
          <div class="skin-group" id="skin-group" data-i18n-title="skin.groupTitle">
            ${DICE_SKIN_CATALOG.map(
              (s) => `
              <button class="skin-btn" data-skin="${s.id}">
                <span class="swatch-orb" style="background:${s.swatchCss}"></span>
                <span class="skin-name"></span>
              </button>`
            ).join('')}
            <button class="skin-btn mixed-btn" id="btn-mixed-skins" data-i18n="skin.mixed" data-i18n-title="skin.mixedTitle"></button>
          </div>
          <div class="seg-toggle graphics-toggle" id="graphics-toggle" role="group" data-i18n-title="graphics.title" data-i18n-aria="graphics.groupLabel">
            <button class="seg-btn" data-graphics="visuals" data-i18n="graphics.visuals"></button>
            <button class="seg-btn perf" data-graphics="performance" data-i18n="graphics.performance"></button>
          </div>
          <button class="icon-btn" id="btn-theme" data-i18n-title="theme.title"></button>
          <button class="icon-btn" id="btn-camera" data-i18n-title="camera.title"></button>
          <button class="icon-btn" id="btn-mute" data-i18n-title="sound.title"></button>
          <button class="icon-btn" id="btn-fairness" data-i18n="fairness.button" data-i18n-title="fairness.buttonTitle"></button>
          <div class="seg-toggle lang-toggle" id="lang-toggle" role="group" aria-label="Language / Kalba">
            <span class="seg-icon" aria-hidden="true">🌐</span>
            <button class="seg-btn" data-lang="en" title="English" lang="en">EN</button>
            <button class="seg-btn" data-lang="lt" title="Lietuvių" lang="lt">LT</button>
          </div>
          <button class="icon-btn mobile-keep" id="btn-history" data-i18n-title="history.buttonTitle">
            <span data-i18n="history.button"></span> <span class="badge-count" id="history-count-badge">0</span>
          </button>
        </div>
      </header>

      <div id="shake-banner" class="shake-banner" style="display:none;"></div>

      <div id="result-banner" class="result-banner hidden pointer-auto"></div>

      <aside id="history-drawer" class="history-drawer closed pointer-auto">
        <div class="drawer-header">
          <span class="drawer-title" data-i18n="history.title"></span>
          <button class="mini-btn" id="btn-close-history" data-i18n="common.close"></button>
        </div>
        <div class="stats-strip" id="stats-strip"></div>
        <div class="history-list" id="history-list"></div>
        <div class="drawer-footer">
          <button class="mini-btn" id="btn-export-md" data-i18n="history.copyMarkdown"></button>
          <button class="mini-btn" id="btn-clear-history" data-i18n="history.clear"></button>
        </div>
      </aside>

      <footer class="bottom-dock pointer-auto">
        <div class="formula-bar-row">
          <div class="formula-input-group">
            <input
              id="formula-input"
              class="formula-input"
              type="text"
              data-i18n-placeholder="formula.placeholder"
              data-i18n-aria="formula.ariaLabel"
            />
            <button id="formula-apply" class="formula-apply-btn" data-i18n="formula.apply"></button>
          </div>

          <div class="preset-chips">
            <button class="preset-chip" data-preset="1d20">1d20</button>
            <button class="preset-chip" data-preset="1d20+1d4">1d20+1d4</button>
            <button class="preset-chip" data-preset="2d6+1d8+3">2d6+1d8+3</button>
            <button class="preset-chip" data-preset="8d6" data-i18n="preset.fireball"></button>
            <button class="preset-chip" data-preset="4d6">4d6</button>
            <button class="preset-chip" data-preset="1d100">d100</button>
          </div>

          <div class="adv-group" data-i18n-title="adv.groupTitle">
            <button class="adv-btn adv" data-adv="advantage" data-i18n="adv.advantage"></button>
            <button class="adv-btn norm active" data-adv="normal" data-i18n="adv.normal"></button>
            <button class="adv-btn dis" data-adv="disadvantage" data-i18n="adv.disadvantage"></button>
          </div>

          <div class="mod-stepper" data-i18n-title="mod.title">
            <button id="mod-dec">−</button>
            <span class="mod-label" id="mod-label"></span>
            <button id="mod-inc">+</button>
          </div>
        </div>

        <div class="dock-main-row">
          <div class="dice-rack" id="dice-rack"></div>

          <div class="action-cluster">
            <button id="btn-cast" class="cast-btn">
              <span id="cast-btn-sub" class="cast-btn-sub"></span>
            </button>

            <button id="btn-shake" class="shake-btn"></button>

            <div class="utility-col">
              <button class="mini-btn" id="btn-select-all" data-i18n="dock.selectAll" data-i18n-title="dock.selectAllTitle"></button>
              <button class="mini-btn" id="btn-return-tray" data-i18n-html="dock.gatherHtml" data-i18n-title="dock.gatherTitle"></button>
              <button class="mini-btn" id="btn-clear-pool" data-i18n-html="dock.clearHtml" data-i18n-title="dock.clearTitle"></button>
              <button class="mini-btn dock-options-toggle" id="btn-dock-options" aria-expanded="false" data-i18n-title="dock.optionsTitle"></button>
            </div>
          </div>
        </div>

        <div class="hint-strip">
          <span class="hint-keys" data-i18n-html="hint.keysHtml"></span>
          <span class="hint-touch" data-i18n-html="hint.touchHtml"></span>
        </div>
      </footer>

      <div id="fairness-modal" class="modal-backdrop hidden pointer-auto">
        <div class="modal-panel">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <h2 class="modal-title" data-i18n="audit.title"></h2>
            <button class="mini-btn" id="btn-close-fairness" data-i18n="common.close"></button>
          </div>
          <div class="modal-body">
            <p data-i18n-html="audit.body1Html"></p>
            <p data-i18n-html="audit.body2Html"></p>
            <button class="icon-btn" id="btn-run-selftest" data-i18n="audit.run"></button>
            <div id="audit-output" class="audit-results"></div>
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
        <div class="die-tile-top">
          <svg class="die-svg" viewBox="0 0 24 24">${getDieSvgPath(dt)}</svg>
          <span class="die-name">${dt}</span>
        </div>
        <div class="die-stepper">
          <button class="step-btn dec">−</button>
          <span class="step-count" id="count-${dt}">0</span>
          <button class="step-btn inc">+</button>
        </div>
        <div class="sel-sub" id="sel-${dt}"></div>
      `;

      const topArea = tile.querySelector<HTMLElement>('.die-tile-top')!;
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
        topEl: topArea,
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
    this.root.querySelectorAll<HTMLButtonElement>('.seg-btn[data-graphics]').forEach((btn) => {
      const mode = btn.dataset.graphics as GraphicsMode;
      this.graphicsBtns.set(mode, btn);
      btn.addEventListener('click', () => {
        if (this.latestState?.graphicsMode !== mode) this.callbacks.onToggleGraphicsMode();
      });
    });

    this.themeBtnEl = this.root.querySelector<HTMLButtonElement>('#btn-theme')!;
    this.themeBtnEl.addEventListener('click', () => {
      this.callbacks.onToggleThemeMode();
    });

    this.cameraBtnEl = this.root.querySelector<HTMLButtonElement>('#btn-camera')!;
    this.cameraBtnEl.addEventListener('click', () => {
      this.setCameraLabel(this.callbacks.onToggleCamera());
    });

    this.muteBtnEl = this.root.querySelector<HTMLButtonElement>('#btn-mute')!;
    this.muteBtnEl.addEventListener('click', () => {
      this.muted = this.callbacks.onToggleMute();
      this.muteBtnEl.textContent = t(this.muted ? 'sound.muted' : 'sound.on');
      this.muteBtnEl.classList.toggle('active', !this.muted);
    });

    this.root.querySelectorAll<HTMLButtonElement>('.seg-btn[data-lang]').forEach((btn) => {
      btn.addEventListener('click', () => setLang(btn.dataset.lang as Lang));
    });

    // Compact-layout toggles (only shown on narrow screens)
    const topBar = (this.topBarEl = this.root.querySelector<HTMLElement>('.top-bar')!);
    const menuBtn = (this.menuBtnEl = this.root.querySelector<HTMLButtonElement>('#btn-menu')!);
    const setMenuOpen = (open: boolean) => {
      topBar.classList.toggle('menu-open', open);
      menuBtn.classList.toggle('active', open);
      menuBtn.setAttribute('aria-expanded', String(open));
      menuBtn.textContent = t(open ? 'menu.close' : 'menu.open');
    };
    menuBtn.addEventListener('click', () => setMenuOpen(!topBar.classList.contains('menu-open')));

    const dock = (this.dockEl = this.root.querySelector<HTMLElement>('.bottom-dock')!);
    const dockOptionsBtn = (this.dockOptionsBtnEl = this.root.querySelector<HTMLButtonElement>('#btn-dock-options')!);
    dockOptionsBtn.addEventListener('click', () => {
      const open = dock.classList.toggle('options-open');
      dockOptionsBtn.classList.toggle('active', open);
      dockOptionsBtn.setAttribute('aria-expanded', String(open));
      dockOptionsBtn.textContent = t(open ? 'dock.optionsOpen' : 'dock.optionsClosed');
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
      const md = this.historyStore.exportAsMarkdown((key) => t(key), getLocale());
      try {
        await navigator.clipboard.writeText(md);
        const btn = this.root.querySelector<HTMLButtonElement>('#btn-export-md')!;
        btn.textContent = t('history.copied');
        setTimeout(() => {
          btn.textContent = t('history.copyMarkdown');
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
    this.cameraBtnEl.textContent = t('camera.label', { view: t(`camera.${mode}`) });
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
      const container = localName(stage.staging.shaker ?? stage.staging);
      this.shakeBannerEl.textContent = t(isCoarsePointer() ? 'shake.bannerTouch' : 'shake.bannerMouse', {
        container,
        stage: localName(stage),
      });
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
        refs.selEl.textContent = t('die.partSelected', { selected: sel, total });
      } else if (sel > 0) {
        refs.selEl.textContent = t('die.allSelected');
      } else {
        refs.selEl.textContent = '';
      }

      refs.decBtn.disabled = total <= 0;
      refs.incBtn.disabled = total >= MAX_PER_DIE_TYPE;
    }

    // Modifier & Advantage
    this.modLabelEl.textContent = t('mod.label', { value: signed(vm.modifier) });
    for (const [mode, btn] of this.advBtns.entries()) {
      btn.classList.toggle('active', mode === vm.advantageMode);
    }
    for (const [skin, btn] of this.skinBtns.entries()) {
      btn.classList.toggle('active', !vm.hasMixedSkins && skin === vm.skin);
    }
    this.mixedSkinBtnEl.classList.toggle('active', vm.hasMixedSkins);
    this.themeBtnEl.textContent = t(vm.themeMode === 'dark' ? 'theme.toLight' : 'theme.toDark');
    for (const [mode, btn] of this.graphicsBtns) {
      const on = mode === vm.graphicsMode;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', String(on));
    }

    // Cast & Shake buttons
    const canAct = vm.selectedPhysicalCount > 0 && !vm.isRolling;
    const expr = formatPoolFormula(vm.selectedPoolCounts, vm.modifier, vm.advantageMode);

    if (vm.shakeModeActive) {
      this.castBtnEl.disabled = false;
      this.castBtnEl.firstChild!.textContent = `${t('cast.drop')} `;
      this.castBtnSubEl.textContent = t('cast.pour', { formula: expr });
      this.shakeBtnEl.classList.add('active');
      this.shakeBtnEl.textContent = t('shake.stop');
      this.shakeBannerEl.style.display = 'block';
    } else {
      this.castBtnEl.disabled = !canAct;
      this.castBtnEl.firstChild!.textContent = `${t(vm.isRolling ? 'cast.rolling' : 'cast.idle')} `;
      this.castBtnSubEl.textContent = vm.selectedPhysicalCount > 0 ? expr : t('cast.empty');
      const overCapacity = vm.shakeCapacity !== null && vm.selectedPhysicalCount > vm.shakeCapacity;
      this.shakeBtnEl.disabled = !canAct || overCapacity;
      this.shakeBtnEl.title = overCapacity
        ? t('shake.overCapacity', { max: vm.shakeCapacity ?? 0 })
        : t('shake.title');
      this.shakeBtnEl.classList.remove('active');
      this.shakeBtnEl.textContent = t('shake.start');
      this.shakeBannerEl.style.display = 'none';
    }
  }

  public showRollResult(record: RollRecord): void {
    this.shownResult = record;
    this.resultBannerEl.classList.remove('hidden', 'nat20', 'nat1');
    if (record.hasNat20) this.resultBannerEl.classList.add('nat20');
    else if (record.hasNat1) this.resultBannerEl.classList.add('nat1');

    const critHtml = record.hasNat20
      ? `<div class="result-crit-tag nat20">${t('result.nat20')}</div>`
      : record.hasNat1
        ? `<div class="result-crit-tag nat1">${t('result.nat1')}</div>`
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
            const note = v.note
              ? v.note.kind === 'tensDie'
                ? t('d100.tensDie')
                : t('d100.unitsFace', { face: v.note.face })
              : v.detail;
            const extra = note ? ` <small>${escapeHtml(note)}</small>` : '';
            return `<span class="${cls}">${v.label}${extra}</span>`;
          })
          .join(', ');
        return `<span class="group-chip"><strong>${g.dieType}</strong>: [${vals}]</span>`;
      })
      .join('');

    const modText =
      record.modifier !== 0
        ? ` <span class="group-chip">${t('result.mod', { value: signed(record.modifier) })}</span>`
        : '';

    this.resultBannerEl.innerHTML = `
      <div class="result-total-box">
        <div class="result-total-label">${t('result.total')}</div>
        <div class="result-total-num">${record.total}</div>
      </div>
      <div class="result-details">
        ${critHtml}
        <div class="result-formula-line">${record.formula} <small style="color:var(--text-muted);font-weight:400;">(${castMethodLabel(record.castMethod)} · CSPRNG #${record.batchDigestHex.slice(0, 8)})</small></div>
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
      <div><div class="stat-cell-label">${t('history.statCasts')}</div><div class="stat-cell-val">${stats.totalCasts}</div></div>
      <div><div class="stat-cell-label">${t('history.statD20Avg')}</div><div class="stat-cell-val">${stats.d20Mean?.toLocaleString(getLocale()) ?? '—'}</div></div>
      <div><div class="stat-cell-label">${t('history.statNat20')}</div><div class="stat-cell-val" style="color:var(--crit-gold)">${stats.nat20Count}</div></div>
      <div><div class="stat-cell-label">${t('history.statNat1')}</div><div class="stat-cell-val" style="color:var(--crit-ash)">${stats.nat1Count}</div></div>
    `;

    if (records.length === 0) {
      this.historyListEl.innerHTML = `<div class="history-empty">${t('history.empty')}</div>`;
      return;
    }

    this.historyListEl.innerHTML = '';
    const fragment = document.createDocumentFragment();
    for (const rec of records) {
      const card = document.createElement('div');
      card.className = `history-card${rec.hasNat20 ? ' nat20' : rec.hasNat1 ? ' nat1' : ''}`;
      const timeStr = new Date(rec.timestamp).toLocaleTimeString(getLocale() ?? [], {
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
        ? `<span class="stage-pill" title="${escapeHtml(t('stage.historyTitle', { name: localName(recStage), baltic: recStage.balticName }))}">${stageIconSvg(recStage, 'stage-icon')}</span>`
        : '';

      const proofLines = rec.fairnessProofs
        .map((p) => `${p.kind}: ${p.rawUint32Hex} -> ${p.faceValue}`)
        .join('\n');

      card.innerHTML = `
        <div class="history-card-top">
          <span>#${rec.rollNumber} · ${timeStr}</span>
          <span class="history-card-tags">${stageTag}<span class="method-pill">${castMethodLabel(rec.castMethod)}</span></span>
        </div>
        <div class="history-card-main">
          <span class="history-formula">${rec.formula}</span>
          <span class="history-total">${rec.total}</span>
        </div>
        <div class="result-groups-line">${groupsHtml}</div>
        <div class="history-actions">
          <details class="proof-details">
            <summary>${t('history.proof', { digest: rec.batchDigestHex.slice(0, 8) })}</summary>
            <div class="proof-code">${proofLines}</div>
          </details>
          <div style="display:flex;gap:4px;">
            <button class="mini-btn btn-load-pool" title="${escapeHtml(t('history.loadPoolTitle'))}">${t('history.loadPool')}</button>
            <button class="mini-btn btn-reroll" title="${escapeHtml(t('history.rerollTitle'))}">${t('history.reroll')}</button>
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
    const rows: AuditRow[] = [];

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
      rows.push({ die: s.label, df: s.sides - 1, chiSq, maxDevPct });
    }
    this.lastAudit = { rows, perDie: N, elapsedMs: performance.now() - t0 };
    this.renderAudit();
  }

  /** Shows the last self-test in the current language, or the prompt to run one. */
  private renderAudit(): void {
    const audit = this.lastAudit;
    if (!audit) {
      this.auditOutputEl.textContent = t('audit.prompt');
      return;
    }
    const locale = getLocale();
    const lines = [
      t('audit.header', {
        perDie: audit.perDie.toLocaleString(locale),
        total: (audit.perDie * audit.rows.length).toLocaleString(locale),
      }),
      ...audit.rows.map(
        (r) =>
          `  ${t('audit.row', {
            die: r.die.padEnd(5),
            df: String(r.df).padStart(2),
            chi: fixed(r.chiSq, 2, locale).padStart(6),
            dev: fixed(r.maxDevPct, 2, locale),
          })}`
      ),
      `\n${t('audit.footer', { ms: fixed(audit.elapsedMs, 1, locale) })}`,
    ];
    this.auditOutputEl.textContent = lines.join('\n');
  }
}
