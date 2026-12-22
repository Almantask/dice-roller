import { drawUnbiasedIndex } from '../crypto/csprng';
import {
  GOOGLE_PLAY_STORE_URL,
  type PlayPurchaseResult,
} from '../entitlements/billingBridge';
import {
  type EntitlementSnapshot,
  FREE_SKIN,
  INITIAL_TRIAL_CASTS,
} from '../entitlements/entitlementStore';
import type { ClaimCodesResult, RedeemCodeError } from '../entitlements/licenseApiClient';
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
import { AVAILABLE_STAGES, DEFAULT_STAGE, STAGES, getStage } from '../stages/registry';
import type { RollingStage } from '../stages/stageTypes';
import type { RollHistoryStore } from '../state/rollHistory';
import {
  DICE_SKIN_CATALOG,
  type DiceMaterialSkin,
  type DicePoolCounts,
  type GraphicsMode,
  type PoolDieType,
  type RollRecord,
  type ThemeMode,
} from '../types';

export interface HudCallbacks {
  onAdjustDieCount: (dieType: PoolDieType, delta: number) => void;
  onApplyFormulaPool: (counts: DicePoolCounts) => void;
  onClearPool: () => void;
  onReturnDiceToTray: () => void;
  onCast: () => void;
  onToggleShakeMode: () => void;
  onSetMaterialSkin: (skin: DiceMaterialSkin) => void;
  onApplyMixedSkins: () => void;
  onToggleThemeMode: () => ThemeMode;
  onToggleGraphicsMode: () => GraphicsMode;
  onToggleCamera: () => 'angled' | 'closeup' | 'overhead';
  onSelectStage: (stageId: string) => void;
  onToggleMute: () => boolean;
  onReplayHistoryPool: (record: RollRecord, autoCast: boolean) => void;
  onClearHistory: () => void;
  onPurchaseSupporter: () => Promise<PlayPurchaseResult>;
  onRestoreSupporter: () => Promise<{ owned: boolean; pending?: boolean }>;
  onRefreshWebCodes: () => Promise<ClaimCodesResult>;
  onRedeemWebCode: (
    rawCode: string
  ) => Promise<{ ok: true; code: string } | { ok: false; error: RedeemCodeError | 'invalid_receipt' }>;
  /** Screen pixels the HUD covers at the top and bottom (ignoring folded-out panels). */
  onLayoutInsetsChange?: (topPx: number, bottomPx: number) => void;
}

export interface HudViewModel {
  totalPoolCounts: DicePoolCounts;
  totalStagedPhysicalCount: number;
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
  /** A how-to hint may show (the player has been idle; only once ever). */
  showHints: boolean;
  /** Show how to draw back the stage's launcher (the trebuchet) with dice loaded in it. */
  launcherHint: boolean;
  canSwitchStage: boolean;
  cameraPreset: 'angled' | 'closeup' | 'overhead';
  entitlement: EntitlementSnapshot;
  usingLockedContent: boolean;
}

function lockIconSvg(): string {
  return '<svg class="lock-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>';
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
  decBtn: HTMLButtonElement;
  incBtn: HTMLButtonElement;
}

/** Order of the die tiles in the rack: by number of faces, the d100 pair last. */
const RACK_ORDER: readonly PoolDieType[] = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20', 'd100'];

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
  /** True while the HUD is faded out so the view belongs to the rolling dice. */
  private rollFocus = false;
  private measureLayoutInsets: (() => void) | null = null;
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
  private formulaInputEl!: HTMLInputElement;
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
  private supporterModalEl!: HTMLElement;
  private supporterSectionEl!: HTMLElement;
  private supporterCtaBtnEl!: HTMLButtonElement;
  private trialBannerEl!: HTMLButtonElement;
  private supporterTrialNoticeEl!: HTMLElement;
  private supporterUnlockedPillEl!: HTMLElement;
  private supporterNativeLockedBoxEl!: HTMLElement;
  private supporterNativeCodesBoxEl!: HTMLElement;
  private supporterCodesListEl!: HTMLElement;
  private supporterCodesOfflineHintEl!: HTMLElement;
  private supporterRefreshCodesBtnEl!: HTMLButtonElement;
  private supporterBuyBtnEl!: HTMLButtonElement;
  private supporterRestoreBtnEl!: HTMLButtonElement;
  private supporterNativeStatusEl!: HTMLElement;
  private supporterWebRedeemBoxEl!: HTMLElement;
  private supporterWebPlayBoxEl!: HTMLElement;
  private supporterWebPlayHeadingEl!: HTMLElement;
  private supporterWebPlayLinkEl!: HTMLAnchorElement;
  private supporterWebUnlockedCodeEl!: HTMLElement;
  private supporterCodeInputEl!: HTMLInputElement;
  private supporterActivateBtnEl!: HTMLButtonElement;
  private supporterWebStatusEl!: HTMLElement;
  private supporterReason: 'manual' | 'trialEnded' = 'manual';
  private supporterBusy = false;
  private supporterStatusKey: MessageKey | null = null;
  private supporterStatusIsError = false;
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
    this.renderSupporterModal();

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
          <div class="settings-label stage-label" data-i18n="settings.stage"></div>
          <div class="skin-group stage-group" id="stage-group" role="group" data-i18n-aria="stage.groupLabel">
            ${AVAILABLE_STAGES.map(
              (s) => `
              <button class="skin-btn stage-btn" data-stage="${s.id}">
                ${stageIconSvg(s, 'stage-icon')}
                <span class="stage-name"></span>
                ${s.id !== DEFAULT_STAGE.id ? lockIconSvg() : ''}
              </button>`
            ).join('')}
          </div>
          <button class="icon-btn settings-toggle" id="btn-settings" aria-expanded="false" aria-controls="settings-panel" data-i18n="settings.open" data-i18n-title="settings.title"></button>
          <div class="settings-panel" id="settings-panel">
            <div class="settings-section" id="supporter-settings-section">
              <button type="button" class="icon-btn supporter-cta-btn" id="btn-supporter-cta" data-i18n-title="supporter.ctaTitle"></button>
            </div>
            <div class="settings-section">
              <div class="settings-label" data-i18n="settings.dice"></div>
              <div class="skin-group" id="skin-group" data-i18n-title="skin.groupTitle">
                ${DICE_SKIN_CATALOG.map(
                  (s) => `
                  <button class="skin-btn" data-skin="${s.id}">
                    <span class="swatch-orb" style="background:${s.swatchCss}"></span>
                    <span class="skin-name"></span>
                    ${s.id !== FREE_SKIN ? lockIconSvg() : ''}
                  </button>`
                ).join('')}
                <button class="skin-btn mixed-btn" id="btn-mixed-skins" data-i18n-title="skin.mixedTitle"><span data-i18n="skin.mixed"></span>${lockIconSvg()}</button>
              </div>
            </div>
            <div class="settings-section">
              <div class="settings-label" data-i18n="settings.display"></div>
              <div class="settings-row">
                <div class="seg-toggle graphics-toggle" id="graphics-toggle" role="group" data-i18n-title="graphics.title" data-i18n-aria="graphics.groupLabel">
                  <button class="seg-btn" data-graphics="visuals" data-i18n="graphics.visuals"></button>
                  <button class="seg-btn perf" data-graphics="performance" data-i18n="graphics.performance"></button>
                </div>
                <button class="icon-btn" id="btn-theme" data-i18n-title="theme.title"></button>
                <button class="icon-btn" id="btn-camera" data-i18n-title="camera.title"></button>
              </div>
            </div>
            <div class="settings-section">
              <div class="settings-label" data-i18n="settings.other"></div>
              <div class="settings-row">
                <button class="icon-btn" id="btn-mute" data-i18n-title="sound.title"></button>
                <button class="icon-btn" id="btn-fairness" data-i18n="fairness.button" data-i18n-title="fairness.buttonTitle"></button>
                <a class="icon-btn" id="btn-privacy" href="./privacy.html" target="_blank" rel="noopener noreferrer" data-i18n="privacy.button" data-i18n-title="privacy.buttonTitle"></a>
                <div class="seg-toggle lang-toggle" id="lang-toggle" role="group" aria-label="Language / Kalba">
                  <span class="seg-icon" aria-hidden="true">🌐</span>
                  <button class="seg-btn" data-lang="en" title="English" lang="en">EN</button>
                  <button class="seg-btn" data-lang="lt" title="Lietuvių" lang="lt">LT</button>
                </div>
              </div>
            </div>
          </div>
          <button class="icon-btn mobile-keep" id="btn-history" data-i18n-title="history.buttonTitle">
            <span data-i18n="history.button"></span> <span class="badge-count" id="history-count-badge">0</span>
          </button>
        </div>
      </header>

      <button type="button" id="trial-banner" class="trial-banner hidden pointer-auto" data-i18n-title="supporter.ctaTitle"></button>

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
            <button class="preset-chip" data-preset="1d20 + 1d4" data-i18n="preset.guidance"></button>
            <button class="preset-chip" data-preset="8d6" data-i18n="preset.fireball"></button>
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
              <button class="mini-btn" id="btn-return-tray" data-i18n-html="dock.gatherHtml" data-i18n-title="dock.gatherTitle"></button>
              <button class="mini-btn" id="btn-clear-pool" data-i18n-html="dock.clearHtml" data-i18n-title="dock.clearTitle"></button>
              <button class="mini-btn dock-options-toggle" id="btn-dock-options" aria-expanded="false" data-i18n-title="dock.optionsTitle"></button>
            </div>
          </div>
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

      <div id="supporter-modal" class="modal-backdrop hidden pointer-auto">
        <div class="modal-panel">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;">
            <div>
              <h2 class="modal-title" data-i18n="supporter.title"></h2>
              <div class="supporter-subtitle" data-i18n="supporter.subtitle"></div>
            </div>
            <button type="button" class="mini-btn" id="btn-close-supporter" data-i18n="common.close"></button>
          </div>
          <div class="modal-body">
            <div id="supporter-trial-notice" class="supporter-trial-notice hidden"></div>
            <div id="supporter-unlocked-pill" class="supporter-unlocked-pill hidden" data-i18n="supporter.unlockedBadge"></div>
            <ul class="supporter-perks">
              <li data-i18n="supporter.perkSkins"></li>
              <li data-i18n="supporter.perkStages"></li>
              <li data-i18n="supporter.perkCodes"></li>
            </ul>

            <div id="supporter-native-locked" class="supporter-box hidden">
              <div class="supporter-actions-row">
                <button type="button" class="cast-btn supporter-buy-btn" id="btn-supporter-buy"></button>
                <button type="button" class="icon-btn" id="btn-supporter-restore" data-i18n="supporter.restoreBtn"></button>
              </div>
              <div id="supporter-native-status" class="supporter-status"></div>
            </div>

            <div id="supporter-native-codes" class="supporter-box hidden">
              <div class="supporter-box-title" data-i18n="supporter.codesHeading"></div>
              <p data-i18n="supporter.codesHint"></p>
              <div id="supporter-codes-list" class="supporter-codes-list"></div>
              <button type="button" class="icon-btn" id="btn-supporter-refresh-codes" data-i18n="supporter.codesRefresh"></button>
              <p id="supporter-codes-offline-hint" data-i18n="supporter.codesOfflineHint"></p>
            </div>

            <div id="supporter-web-redeem" class="supporter-box hidden">
              <div class="supporter-box-title" data-i18n="supporter.webRedeemHeading"></div>
              <p data-i18n="supporter.webRedeemHint"></p>
              <div class="supporter-code-input-row">
                <input
                  id="supporter-code-input"
                  class="supporter-code-input"
                  type="text"
                  maxlength="20"
                  autocomplete="off"
                  spellcheck="false"
                  data-i18n-placeholder="supporter.webCodePlaceholder"
                  data-i18n-aria="supporter.webCodeAria"
                />
                <button type="button" class="cast-btn supporter-buy-btn" id="btn-supporter-activate" data-i18n="supporter.webActivateBtn"></button>
              </div>
              <div id="supporter-web-status" class="supporter-status"></div>
            </div>

            <div id="supporter-web-play" class="supporter-box hidden">
              <div id="supporter-web-play-heading" class="supporter-box-title"></div>
              <p data-i18n="supporter.webPlayBody"></p>
              <a
                id="supporter-web-play-link"
                class="icon-btn"
                href="${GOOGLE_PLAY_STORE_URL}"
                target="_blank"
                rel="noopener noreferrer"
              ></a>
            </div>

            <div id="supporter-web-unlocked-code" class="supporter-status hidden"></div>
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
    this.formulaInputEl = this.root.querySelector('#formula-input')!;
    this.fairnessModalEl = this.root.querySelector('#fairness-modal')!;
    this.auditOutputEl = this.root.querySelector('#audit-output')!;
    this.supporterModalEl = this.root.querySelector('#supporter-modal')!;
    this.supporterSectionEl = this.root.querySelector('#supporter-settings-section')!;
    this.supporterCtaBtnEl = this.root.querySelector('#btn-supporter-cta')!;
    this.trialBannerEl = this.root.querySelector('#trial-banner')!;
    this.supporterTrialNoticeEl = this.root.querySelector('#supporter-trial-notice')!;
    this.supporterUnlockedPillEl = this.root.querySelector('#supporter-unlocked-pill')!;
    this.supporterNativeLockedBoxEl = this.root.querySelector('#supporter-native-locked')!;
    this.supporterNativeCodesBoxEl = this.root.querySelector('#supporter-native-codes')!;
    this.supporterCodesListEl = this.root.querySelector('#supporter-codes-list')!;
    this.supporterCodesOfflineHintEl = this.root.querySelector('#supporter-codes-offline-hint')!;
    this.supporterRefreshCodesBtnEl = this.root.querySelector('#btn-supporter-refresh-codes')!;
    this.supporterBuyBtnEl = this.root.querySelector('#btn-supporter-buy')!;
    this.supporterRestoreBtnEl = this.root.querySelector('#btn-supporter-restore')!;
    this.supporterNativeStatusEl = this.root.querySelector('#supporter-native-status')!;
    this.supporterWebRedeemBoxEl = this.root.querySelector('#supporter-web-redeem')!;
    this.supporterWebPlayBoxEl = this.root.querySelector('#supporter-web-play')!;
    this.supporterWebPlayHeadingEl = this.root.querySelector('#supporter-web-play-heading')!;
    this.supporterWebPlayLinkEl = this.root.querySelector('#supporter-web-play-link')!;
    this.supporterWebUnlockedCodeEl = this.root.querySelector('#supporter-web-unlocked-code')!;
    this.supporterCodeInputEl = this.root.querySelector('#supporter-code-input')!;
    this.supporterActivateBtnEl = this.root.querySelector('#btn-supporter-activate')!;
    this.supporterWebStatusEl = this.root.querySelector('#supporter-web-status')!;

    // Build the 7 die tiles in the rack, smallest die first
    for (const dt of RACK_ORDER) {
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
      `;

      const topArea = tile.querySelector<HTMLElement>('.die-tile-top')!;
      topArea.addEventListener('click', () => this.callbacks.onAdjustDieCount(dt, 1));
      topArea.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        this.callbacks.onAdjustDieCount(dt, -1);
      });
      const decBtn = tile.querySelector<HTMLButtonElement>('.dec')!;
      const incBtn = tile.querySelector<HTMLButtonElement>('.inc')!;
      decBtn.addEventListener('click', () => this.callbacks.onAdjustDieCount(dt, -1));
      incBtn.addEventListener('click', () => this.callbacks.onAdjustDieCount(dt, 1));

      this.dieTileRefs.set(dt, {
        tile,
        topEl: topArea,
        countEl: tile.querySelector<HTMLElement>(`#count-${dt}`)!,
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
      btn.addEventListener('click', () => this.callbacks.onSetMaterialSkin(skin));
    });
    this.mixedSkinBtnEl = this.root.querySelector<HTMLButtonElement>('#btn-mixed-skins')!;
    this.mixedSkinBtnEl.addEventListener('click', () => this.callbacks.onApplyMixedSkins());

    // Formula input & presets
    const applyFormula = () => {
      const parsed = parseDiceFormula(this.formulaInputEl.value);
      if (parsed) {
        this.callbacks.onApplyFormulaPool(parsed.counts);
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
        this.formulaInputEl.style.borderColor = '';
        const parsed = parseDiceFormula(expr);
        if (parsed) this.callbacks.onApplyFormulaPool(parsed.counts);
      });
    });

    // Cast & Shake & Utility buttons
    this.castBtnEl.addEventListener('click', () => this.callbacks.onCast());
    this.shakeBtnEl.addEventListener('click', () => this.callbacks.onToggleShakeMode());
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

    // Wide screens: the stages stay in the bar, everything else drops down from the gear button
    const settingsBtn = this.root.querySelector<HTMLButtonElement>('#btn-settings')!;
    const setSettingsOpen = (open: boolean) => {
      topBar.classList.toggle('settings-open', open);
      settingsBtn.classList.toggle('active', open);
      settingsBtn.setAttribute('aria-expanded', String(open));
    };
    settingsBtn.addEventListener('click', () => setSettingsOpen(!topBar.classList.contains('settings-open')));
    document.addEventListener('pointerdown', (e) => {
      if (!topBar.classList.contains('settings-open')) return;
      const target = e.target as Node;
      const panel = this.root.querySelector('#settings-panel')!;
      if (!panel.contains(target) && !settingsBtn.contains(target)) setSettingsOpen(false);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        setSettingsOpen(false);
        this.closeSupporterModal();
      }
    });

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

    // Early Supporter modal, Play Billing & Web code redemption
    const openManualSupporter = () => {
      setMenuOpen(false);
      setSettingsOpen(false);
      this.openSupporterModal('manual');
    };
    this.supporterCtaBtnEl.addEventListener('click', openManualSupporter);
    this.trialBannerEl.addEventListener('click', openManualSupporter);
    this.root.querySelector('#btn-close-supporter')!.addEventListener('click', () => this.closeSupporterModal());
    this.supporterModalEl.addEventListener('click', (e) => {
      if (e.target === this.supporterModalEl) this.closeSupporterModal();
    });
    this.supporterBuyBtnEl.addEventListener('click', () => void this.handleSupporterPurchase());
    this.supporterRestoreBtnEl.addEventListener('click', () => void this.handleSupporterRestore());
    this.supporterRefreshCodesBtnEl.addEventListener('click', () => void this.handleSupporterRefreshCodes());
    this.supporterActivateBtnEl.addEventListener('click', () => void this.handleSupporterActivateCode());
    this.supporterCodeInputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        void this.handleSupporterActivateCode();
      }
    });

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
      if (this.rollFocus) {
        // The HUD is faded out: the dice get the whole screen
        report(0, 0);
        return;
      }
      const top = Math.max(0, Math.round(brand.getBoundingClientRect().bottom + 6));
      const bottom = Math.max(0, Math.round(window.innerHeight - dockMain.getBoundingClientRect().top + 10));
      report(top, bottom);
    };
    this.measureLayoutInsets = measure;
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(measure);
      observer.observe(brand);
      observer.observe(dockMain);
    }
    window.addEventListener('resize', measure);
    measure();
  }

  /**
   * Fades the whole HUD out (true) so the screen belongs to the rolling dice, or back in (false).
   * The roll result banner stays outside this, so a finished roll's total shows at once.
   */
  public setRollFocus(active: boolean): void {
    if (this.rollFocus === active) return;
    this.rollFocus = active;
    this.root.classList.toggle('roll-focus', active);
    if (active && this.root.contains(document.activeElement)) {
      (document.activeElement as HTMLElement).blur(); // Keys go back to the dice, not a hidden button
    }
    this.measureLayoutInsets?.();
  }

  private setCameraLabel(mode: HudViewModel['cameraPreset']): void {
    this.cameraBtnEl.textContent = t('camera.label', { view: t(`camera.${mode}`) });
  }

  public updateState(vm: HudViewModel): void {
    this.latestState = vm;
    const ent = vm.entitlement;

    this.root.classList.toggle('supporter-unlocked', ent.unlocked);
    this.supporterSectionEl.style.display = ent.requireUnlock ? '' : 'none';
    this.supporterCtaBtnEl.textContent = ent.unlocked
      ? t(ent.isNative ? 'supporter.ctaUnlockedNative' : 'supporter.ctaUnlockedWeb')
      : t('supporter.ctaLocked', { price: ent.priceLabel });

    const showTrialBanner = ent.requireUnlock && !ent.unlocked && vm.usingLockedContent && ent.trialCastsLeft > 0;
    this.trialBannerEl.classList.toggle('hidden', !showTrialBanner);
    if (showTrialBanner) {
      this.trialBannerEl.textContent = t('supporter.trialPill', {
        left: ent.trialCastsLeft,
        total: INITIAL_TRIAL_CASTS,
        price: ent.priceLabel,
      });
    }
    this.renderSupporterModal();

    // Rolling stage picker & stage-specific wording
    for (const [id, btn] of this.stageBtns.entries()) {
      btn.classList.toggle('active', id === vm.stageId);
      btn.disabled = !vm.canSwitchStage && id !== vm.stageId;
    }
    if (this.shownStageId !== vm.stageId) {
      this.shownStageId = vm.stageId;
      const stage = getStage(vm.stageId);
      const container = localName(stage.staging.shaker ?? stage.staging);
      if (stage.launcher) {
        const prefix = stage.launcher.bannerKeyPrefix ?? 'launcher';
        const key = `${prefix}.${isCoarsePointer() ? 'bannerTouch' : 'bannerMouse'}` as MessageKey;
        this.shakeBannerEl.textContent = t(key);
      } else if (stage.trigger) {
        this.shakeBannerEl.textContent = t(isCoarsePointer() ? 'contraption.bannerTouch' : 'contraption.bannerMouse');
      } else if (stage.staging.shaker?.isGrabHit) {
        this.shakeBannerEl.textContent = t(isCoarsePointer() ? 'hands.bannerTouch' : 'hands.bannerMouse');
      } else {
        this.shakeBannerEl.textContent = t(isCoarsePointer() ? 'shake.bannerTouch' : 'shake.bannerMouse', {
          container,
          stage: localName(stage),
        });
      }
    }
    this.setCameraLabel(vm.cameraPreset);
    this.shakeBtnEl.style.display = vm.stageHasShaker ? '' : 'none';

    // Update each die tile using cached DOM refs (zero querySelector calls)
    for (const dt of POOL_DIE_TYPES) {
      const total = vm.totalPoolCounts[dt];
      const refs = this.dieTileRefs.get(dt)!;

      refs.countEl.textContent = String(total);
      refs.tile.classList.toggle('has-dice', total > 0);

      refs.decBtn.disabled = total <= 0;
      refs.incBtn.disabled = total >= MAX_PER_DIE_TYPE;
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
    const canAct = vm.totalStagedPhysicalCount > 0 && !vm.isRolling;
    const expr = formatPoolFormula(vm.totalPoolCounts);

    if (vm.shakeModeActive) {
      this.castBtnEl.disabled = false;
      this.castBtnEl.firstChild!.textContent = `${t('cast.drop')} `;
      this.castBtnSubEl.textContent = t('cast.pour', { formula: expr });
      this.shakeBtnEl.classList.add('active');
      this.shakeBtnEl.textContent = t('shake.stop');
      this.shakeBannerEl.style.display = vm.showHints ? 'block' : 'none';
    } else {
      this.castBtnEl.disabled = !canAct;
      this.castBtnEl.firstChild!.textContent = `${t(vm.isRolling ? 'cast.rolling' : 'cast.idle')} `;
      this.castBtnSubEl.textContent = vm.totalStagedPhysicalCount > 0 ? expr : t('cast.empty');
      const overCapacity = vm.shakeCapacity !== null && vm.totalStagedPhysicalCount > vm.shakeCapacity;
      this.shakeBtnEl.disabled = !canAct || overCapacity;
      this.shakeBtnEl.title = overCapacity
        ? t('shake.overCapacity', { max: vm.shakeCapacity ?? 0 })
        : t('shake.title');
      this.shakeBtnEl.classList.remove('active');
      this.shakeBtnEl.textContent = t('shake.start');
      this.shakeBannerEl.style.display = vm.launcherHint ? 'block' : 'none';
    }
  }

  public showRollResult(record: RollRecord): void {
    this.shownResult = record;
    this.resultBannerEl.classList.remove('hidden');

    const groupsHtml = record.groups
      .map((g) => {
        const vals = g.values
          .map((v) => {
            const cls = v.dropped ? 'dropped' : '';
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

    this.resultBannerEl.innerHTML = `
      <div class="result-total-box">
        <div class="result-total-label">${t('result.total')}</div>
        <div class="result-total-num">${record.total}</div>
      </div>
      <div class="result-details">
        <div class="result-formula-line">${record.formula}</div>
        <div class="result-groups-line">${groupsHtml}</div>
      </div>
      <button type="button" class="result-close" aria-label="${escapeHtml(t('common.close'))}" title="${escapeHtml(t('common.close'))}">×</button>
    `;
    this.resultBannerEl.querySelector('.result-close')!.addEventListener('click', () => {
      this.hideRollResult();
      this.setRollFocus(false);
    });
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
    `;

    if (records.length === 0) {
      this.historyListEl.innerHTML = `<div class="history-empty">${t('history.empty')}</div>`;
      return;
    }

    this.historyListEl.innerHTML = '';
    const fragment = document.createDocumentFragment();
    for (const rec of records) {
      const card = document.createElement('div');
      card.className = 'history-card';
      const timeStr = new Date(rec.timestamp).toLocaleTimeString(getLocale() ?? [], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });

      const groupsHtml = rec.groups
        .map((g) => {
          const vals = g.values
            .map((v) => {
              const cls = v.dropped ? 'dropped' : '';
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
          <div style="display:flex;gap:4px;margin-left:auto;">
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

  public openSupporterModal(reason: 'manual' | 'trialEnded' = 'manual'): void {
    this.topBarEl.classList.remove('menu-open', 'settings-open');
    this.menuBtnEl.classList.remove('active');
    this.menuBtnEl.setAttribute('aria-expanded', 'false');
    this.menuBtnEl.textContent = t('menu.open');

    this.supporterReason = reason;
    this.supporterStatusKey = null;
    this.supporterStatusIsError = false;
    this.supporterModalEl.classList.remove('hidden');
    this.renderSupporterModal();

    const ent = this.latestState?.entitlement;
    if (ent?.isNative && ent.unlocked && ent.claimedCodes.length === 0 && ent.hasPlayPurchaseToken) {
      void this.handleSupporterRefreshCodes();
    }
  }

  public closeSupporterModal(): void {
    this.supporterModalEl.classList.add('hidden');
  }

  private setSupporterStatus(key: MessageKey | null, isError = false): void {
    this.supporterStatusKey = key;
    this.supporterStatusIsError = isError;
    this.renderSupporterModal();
  }

  private async handleSupporterPurchase(): Promise<void> {
    if (this.supporterBusy) return;
    this.supporterBusy = true;
    this.supporterBuyBtnEl.textContent = t('supporter.buying');
    this.supporterBuyBtnEl.disabled = true;
    this.supporterRestoreBtnEl.disabled = true;
    this.setSupporterStatus(null);
    try {
      const res = await this.callbacks.onPurchaseSupporter();
      if (res.status === 'purchased') {
        this.supporterReason = 'manual';
        this.setSupporterStatus(null);
      } else if (res.status === 'pending') {
        this.setSupporterStatus('supporter.statusPending', false);
      } else if (res.status === 'cancelled') {
        this.setSupporterStatus('supporter.statusCancelled', false);
      } else if (res.status === 'unavailable') {
        this.setSupporterStatus('supporter.statusUnavailable', true);
      } else {
        this.setSupporterStatus('supporter.statusError', true);
      }
    } finally {
      this.supporterBusy = false;
      this.renderSupporterModal();
    }
  }

  private async handleSupporterRestore(): Promise<void> {
    if (this.supporterBusy) return;
    this.supporterBusy = true;
    this.supporterRestoreBtnEl.textContent = t('supporter.restoring');
    this.supporterBuyBtnEl.disabled = true;
    this.supporterRestoreBtnEl.disabled = true;
    this.setSupporterStatus(null);
    try {
      const res = await this.callbacks.onRestoreSupporter();
      if (res.owned) {
        this.supporterReason = 'manual';
        this.setSupporterStatus('supporter.statusRestored', false);
      } else if (res.pending) {
        this.setSupporterStatus('supporter.statusPending', false);
      } else {
        this.setSupporterStatus('supporter.statusRestoreNone', false);
      }
    } finally {
      this.supporterBusy = false;
      this.renderSupporterModal();
    }
  }

  private async handleSupporterRefreshCodes(): Promise<void> {
    if (this.supporterBusy) return;
    this.supporterBusy = true;
    this.supporterRefreshCodesBtnEl.disabled = true;
    this.supporterRefreshCodesBtnEl.textContent = t('supporter.codesLoading');
    try {
      await this.callbacks.onRefreshWebCodes();
    } finally {
      this.supporterBusy = false;
      this.renderSupporterModal();
    }
  }

  private async handleSupporterActivateCode(): Promise<void> {
    if (this.supporterBusy) return;
    const raw = this.supporterCodeInputEl.value;
    this.supporterBusy = true;
    this.supporterActivateBtnEl.disabled = true;
    this.supporterActivateBtnEl.textContent = t('supporter.webActivating');
    this.setSupporterStatus(null);
    try {
      const res = await this.callbacks.onRedeemWebCode(raw);
      if (res.ok) {
        this.supporterReason = 'manual';
        this.supporterCodeInputEl.value = '';
        this.setSupporterStatus('supporter.webSuccess', false);
      } else {
        const keyMap: Record<RedeemCodeError | 'invalid_receipt', MessageKey> = {
          invalid_format: 'supporter.webErrFormat',
          invalid_code: 'supporter.webErrInvalid',
          already_used: 'supporter.webErrUsed',
          unconfigured: 'supporter.webErrUnconfigured',
          network: 'supporter.webErrNetwork',
          invalid_receipt: 'supporter.webErrInvalid',
        };
        this.setSupporterStatus(keyMap[res.error], true);
      }
    } finally {
      this.supporterBusy = false;
      this.renderSupporterModal();
    }
  }

  private renderSupporterModal(): void {
    const ent = this.latestState?.entitlement;
    if (!ent) return;

    const showTrialEnded = !ent.unlocked && this.supporterReason === 'trialEnded';
    this.supporterTrialNoticeEl.classList.toggle('hidden', !showTrialEnded);
    if (showTrialEnded) {
      this.supporterTrialNoticeEl.textContent = t('supporter.trialEndedNotice', {
        total: INITIAL_TRIAL_CASTS,
      });
    }

    this.supporterUnlockedPillEl.classList.toggle('hidden', !ent.unlocked);

    // Native Android panels
    this.supporterNativeLockedBoxEl.classList.toggle('hidden', !ent.isNative || ent.unlocked);
    this.supporterNativeCodesBoxEl.classList.toggle('hidden', !ent.isNative || !ent.unlocked);

    if (ent.isNative && !ent.unlocked) {
      if (!this.supporterBusy) {
        this.supporterBuyBtnEl.textContent = t('supporter.buyBtn', { price: ent.priceLabel });
        this.supporterRestoreBtnEl.textContent = t('supporter.restoreBtn');
        this.supporterBuyBtnEl.disabled = false;
        this.supporterRestoreBtnEl.disabled = false;
      }
      this.supporterNativeStatusEl.textContent = this.supporterStatusKey ? t(this.supporterStatusKey) : '';
      this.supporterNativeStatusEl.classList.toggle('error', this.supporterStatusIsError);
    }

    if (ent.isNative && ent.unlocked) {
      if (!this.supporterBusy) {
        this.supporterRefreshCodesBtnEl.disabled = false;
        this.supporterRefreshCodesBtnEl.textContent = t('supporter.codesRefresh');
      }
      this.supporterCodesOfflineHintEl.style.display = ent.claimedCodes.length === 0 ? '' : 'none';
      this.supporterCodesListEl.innerHTML = '';
      for (const item of ent.claimedCodes) {
        const row = document.createElement('div');
        row.className = 'supporter-code-row';
        const stateCls = item.redeemed ? 'supporter-code-state used' : 'supporter-code-state';
        const stateLabel = t(item.redeemed ? 'supporter.codeRedeemed' : 'supporter.codeUnused');
        row.innerHTML = `
          <span class="supporter-code-val">${escapeHtml(item.code)}</span>
          <span style="display:inline-flex;align-items:center;gap:6px;">
            <span class="${stateCls}">${escapeHtml(stateLabel)}</span>
            <button type="button" class="mini-btn btn-copy-code">${escapeHtml(t('supporter.codeCopy'))}</button>
          </span>
        `;
        const copyBtn = row.querySelector<HTMLButtonElement>('.btn-copy-code')!;
        copyBtn.addEventListener('click', async () => {
          try {
            await navigator.clipboard.writeText(item.code);
            copyBtn.textContent = t('supporter.codeCopied');
            window.setTimeout(() => {
              copyBtn.textContent = t('supporter.codeCopy');
            }, 1400);
          } catch {
            // Selection fallback works via user-select: text
          }
        });
        this.supporterCodesListEl.appendChild(row);
      }
    }

    // Web panels
    this.supporterWebRedeemBoxEl.classList.toggle('hidden', ent.isNative || ent.unlocked);
    this.supporterWebPlayBoxEl.classList.toggle('hidden', ent.isNative || ent.unlocked);
    const showActivatedCode = !ent.isNative && ent.unlocked && Boolean(ent.redeemedCode);
    this.supporterWebUnlockedCodeEl.classList.toggle('hidden', !showActivatedCode);
    if (showActivatedCode && ent.redeemedCode) {
      this.supporterWebUnlockedCodeEl.textContent = t('supporter.webActivatedCode', {
        code: ent.redeemedCode,
      });
    }

    if (!ent.isNative && !ent.unlocked) {
      if (!this.supporterBusy) {
        this.supporterActivateBtnEl.disabled = false;
        this.supporterActivateBtnEl.textContent = t('supporter.webActivateBtn');
      }
      this.supporterWebPlayHeadingEl.textContent = t('supporter.webPlayHeading', {
        price: ent.priceLabel,
      });
      this.supporterWebPlayLinkEl.textContent = t('supporter.webPlayBtn', {
        price: ent.priceLabel,
      });
      this.supporterWebStatusEl.textContent = this.supporterStatusKey ? t(this.supporterStatusKey) : '';
      this.supporterWebStatusEl.classList.toggle('error', this.supporterStatusIsError);
    }
  }
}
