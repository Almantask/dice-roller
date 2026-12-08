import { DEFAULT_STAGE, isNativeApp } from '../stages/registry';
import type { DiceMaterialSkin } from '../types';
import { FALLBACK_PRICE_LABEL, PlayBillingBridge, type PlayPurchaseResult } from './billingBridge';
import {
  type ClaimCodesResult,
  type ClaimedWebCode,
  LicenseApiClient,
  type RedeemCodeError,
} from './licenseApiClient';
import { verifyEntitlementReceipt } from './receiptVerifier';

export const FREE_SKIN: DiceMaterialSkin = 'bone';
export const INITIAL_TRIAL_CASTS = 3;

const ENTITLEMENT_STORAGE_KEY = 'zemaiciu_kauliukai_entitlement_v1';
const TRIAL_CASTS_STORAGE_KEY = 'zemaiciu_kauliukai_trial_casts_v1';
const DEVICE_ID_STORAGE_KEY = 'zemaiciu_kauliukai_device_id_v1';

interface StoredEntitlementRecord {
  source: 'play' | 'code';
  playOwned?: boolean;
  playPurchaseToken?: string;
  claimedCodes?: ClaimedWebCode[];
  code?: string;
  receipt?: string;
}

export interface EntitlementSnapshot {
  unlocked: boolean;
  source: 'play' | 'code' | null;
  trialCastsLeft: number;
  priceLabel: string;
  isNative: boolean;
  claimedCodes: readonly ClaimedWebCode[];
  redeemedCode: string | null;
  hasPlayPurchaseToken: boolean;
}

export interface EntitlementStoreOptions {
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  isNative?: boolean;
  defaultStageId?: string;
  billing?: PlayBillingBridge;
  apiClient?: LicenseApiClient;
  publicKeyB64Url?: string;
}

function defaultStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

function generateDeviceId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i]!.toString(16).padStart(2, '0');
  }
  return hex;
}

export class EntitlementStore {
  private readonly storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  private readonly nativePlatform: boolean;
  private readonly defaultStageId: string;
  private readonly billing: PlayBillingBridge;
  private readonly apiClient: LicenseApiClient;
  private readonly publicKeyOverride?: string;
  private readonly listeners = new Set<() => void>();

  private unlocked = false;
  private source: 'play' | 'code' | null = null;
  private trialCastsLeft = INITIAL_TRIAL_CASTS;
  private priceLabel = FALLBACK_PRICE_LABEL;
  private deviceId = '';
  private playPurchaseToken: string | null = null;
  private claimedCodes: ClaimedWebCode[] = [];
  private redeemedCode: string | null = null;
  private receipt: string | null = null;

  constructor(opts: EntitlementStoreOptions = {}) {
    this.storage = opts.storage !== undefined ? opts.storage : defaultStorage();
    this.nativePlatform = opts.isNative ?? isNativeApp();
    this.defaultStageId = opts.defaultStageId ?? DEFAULT_STAGE.id;
    this.billing = opts.billing ?? new PlayBillingBridge();
    this.apiClient = opts.apiClient ?? new LicenseApiClient();
    this.publicKeyOverride = opts.publicKeyB64Url;

    this.deviceId = this.loadOrCreateDeviceId();
    this.trialCastsLeft = this.loadTrialCasts();
    this.loadStoredRecordSync();
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }

  public getSnapshot(): EntitlementSnapshot {
    return {
      unlocked: this.unlocked,
      source: this.source,
      trialCastsLeft: this.trialCastsLeft,
      priceLabel: this.priceLabel,
      isNative: this.nativePlatform,
      claimedCodes: this.claimedCodes,
      redeemedCode: this.redeemedCode,
      hasPlayPurchaseToken: Boolean(this.playPurchaseToken),
    };
  }

  public isUnlocked(): boolean {
    return this.unlocked;
  }

  public getTrialCastsLeft(): number {
    return this.trialCastsLeft;
  }

  public getDefaultStageId(): string {
    return this.defaultStageId;
  }

  public isSkinFree(skin: DiceMaterialSkin): boolean {
    return skin === FREE_SKIN;
  }

  public isStageFree(stageId: string): boolean {
    return stageId === this.defaultStageId;
  }

  public canSelectSkin(skin: DiceMaterialSkin): boolean {
    return this.unlocked || this.isSkinFree(skin) || this.trialCastsLeft > 0;
  }

  public canSelectMixedSkins(): boolean {
    return this.unlocked || this.trialCastsLeft > 0;
  }

  public canSelectStage(stageId: string): boolean {
    return this.unlocked || this.isStageFree(stageId) || this.trialCastsLeft > 0;
  }

  public isUsingLockedContent(params: {
    stageId: string;
    diceSkins: Iterable<DiceMaterialSkin>;
    useMixedSkins: boolean;
  }): boolean {
    if (!this.isStageFree(params.stageId)) return true;
    if (params.useMixedSkins) return true;
    for (const skin of params.diceSkins) {
      if (!this.isSkinFree(skin)) return true;
    }
    return false;
  }

  /**
   * Verifies stored Web Ed25519 receipt or refreshes Google Play ownership & localized price.
   * Safe to `await` alongside `initRapier()` at startup.
   */
  public async init(): Promise<void> {
    if (this.nativePlatform) {
      const [info, restored] = await Promise.all([
        this.billing.getProductInfo(),
        this.billing.restorePurchases(),
      ]);
      this.priceLabel = info.formattedPrice || FALLBACK_PRICE_LABEL;
      if (restored.owned) {
        this.unlocked = true;
        this.source = 'play';
        if (restored.purchaseToken) {
          this.playPurchaseToken = restored.purchaseToken;
        }
        this.persistEntitlement();
        if (this.playPurchaseToken && this.claimedCodes.length === 0) {
          void this.refreshPlayWebCodes();
        }
      } else if (this.billing.isSupported() && this.source === 'play' && !restored.pending) {
        // Play Store explicitly confirmed the item is no longer owned (e.g. refunded)
        this.unlocked = false;
        this.source = null;
        this.playPurchaseToken = null;
        this.claimedCodes = [];
        this.clearStoredEntitlement();
      }
      this.emit();
      return;
    }

    // Web: unlock ONLY when the stored Ed25519 receipt passes cryptographic verification
    if (this.receipt) {
      const verified = await verifyEntitlementReceipt(
        this.receipt,
        this.deviceId,
        this.publicKeyOverride
      );
      if (verified) {
        this.unlocked = true;
        this.source = 'code';
        this.redeemedCode = verified.code;
      } else {
        this.unlocked = false;
        this.source = null;
        this.redeemedCode = null;
        this.receipt = null;
        this.clearStoredEntitlement();
      }
      this.emit();
    }
  }

  /**
   * Consumes 1 trial cast if the user is not unlocked and the roll uses any locked skin, mixed set,
   * or non-default rolling stage. Returns `allowed: false` if 0 trial casts remain.
   */
  public consumeTrialCastIfLocked(usingLocked: boolean): {
    allowed: boolean;
    consumed: boolean;
    remaining: number;
    exhaustedNow: boolean;
  } {
    if (this.unlocked || !usingLocked) {
      return {
        allowed: true,
        consumed: false,
        remaining: this.trialCastsLeft,
        exhaustedNow: false,
      };
    }
    if (this.trialCastsLeft <= 0) {
      return {
        allowed: false,
        consumed: false,
        remaining: 0,
        exhaustedNow: false,
      };
    }
    this.trialCastsLeft = Math.max(0, this.trialCastsLeft - 1);
    this.saveTrialCasts();
    this.emit();
    return {
      allowed: true,
      consumed: true,
      remaining: this.trialCastsLeft,
      exhaustedNow: this.trialCastsLeft === 0,
    };
  }

  public async purchaseOnPlay(): Promise<PlayPurchaseResult> {
    const res = await this.billing.purchase();
    if (res.status === 'purchased') {
      this.unlocked = true;
      this.source = 'play';
      if (res.purchaseToken) this.playPurchaseToken = res.purchaseToken;
      this.persistEntitlement();
      this.emit();
      if (this.playPurchaseToken) {
        await this.refreshPlayWebCodes();
      }
    }
    return res;
  }

  public async restoreOnPlay(): Promise<{ owned: boolean; pending?: boolean }> {
    const res = await this.billing.restorePurchases();
    if (res.owned) {
      this.unlocked = true;
      this.source = 'play';
      if (res.purchaseToken) this.playPurchaseToken = res.purchaseToken;
      this.persistEntitlement();
      this.emit();
      if (this.playPurchaseToken) {
        await this.refreshPlayWebCodes();
      }
    }
    return { owned: res.owned, pending: res.pending };
  }

  public async refreshPlayWebCodes(): Promise<ClaimCodesResult> {
    if (!this.playPurchaseToken) {
      const restored = await this.billing.restorePurchases();
      if (restored.owned && restored.purchaseToken) {
        this.playPurchaseToken = restored.purchaseToken;
        this.persistEntitlement();
      }
    }
    if (!this.playPurchaseToken) {
      return { ok: false, error: 'verification_failed' };
    }
    const res = await this.apiClient.claimPlayWebCodes(this.playPurchaseToken);
    if (res.ok) {
      this.claimedCodes = res.codes;
      this.persistEntitlement();
      this.emit();
    }
    return res;
  }

  public async redeemCodeOnWeb(
    rawCode: string
  ): Promise<{ ok: true; code: string } | { ok: false; error: RedeemCodeError | 'invalid_receipt' }> {
    const res = await this.apiClient.redeemWebUnlockCode(rawCode, this.deviceId);
    if (!res.ok) return res;

    const verified = await verifyEntitlementReceipt(
      res.receipt,
      this.deviceId,
      this.publicKeyOverride
    );
    if (!verified) {
      return { ok: false, error: 'invalid_receipt' };
    }

    this.unlocked = true;
    this.source = 'code';
    this.redeemedCode = verified.code;
    this.receipt = res.receipt;
    this.persistEntitlement();
    this.emit();
    return { ok: true, code: verified.code };
  }

  private loadOrCreateDeviceId(): string {
    try {
      const existing = this.storage?.getItem(DEVICE_ID_STORAGE_KEY);
      if (existing && existing.length >= 16) return existing;
    } catch {
      // Ignore storage access errors
    }
    const fresh = generateDeviceId();
    try {
      this.storage?.setItem(DEVICE_ID_STORAGE_KEY, fresh);
    } catch {
      // Ignore
    }
    return fresh;
  }

  private loadTrialCasts(): number {
    try {
      const raw = this.storage?.getItem(TRIAL_CASTS_STORAGE_KEY);
      if (raw === null || raw === undefined) return INITIAL_TRIAL_CASTS;
      const parsed = Number.parseInt(raw, 10);
      if (Number.isInteger(parsed) && parsed >= 0 && parsed <= INITIAL_TRIAL_CASTS) {
        return parsed;
      }
    } catch {
      // Ignore
    }
    return INITIAL_TRIAL_CASTS;
  }

  private saveTrialCasts(): void {
    try {
      this.storage?.setItem(TRIAL_CASTS_STORAGE_KEY, String(this.trialCastsLeft));
    } catch {
      // Ignore
    }
  }

  private loadStoredRecordSync(): void {
    try {
      const raw = this.storage?.getItem(ENTITLEMENT_STORAGE_KEY);
      if (!raw) return;
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return;
      const rec = parsed as StoredEntitlementRecord;
      if (this.nativePlatform && rec.source === 'play' && rec.playOwned) {
        this.unlocked = true;
        this.source = 'play';
        this.playPurchaseToken = typeof rec.playPurchaseToken === 'string' ? rec.playPurchaseToken : null;
        this.claimedCodes = Array.isArray(rec.claimedCodes) ? rec.claimedCodes : [];
      } else if (!this.nativePlatform && rec.source === 'code' && typeof rec.receipt === 'string') {
        // Hold receipt until async Ed25519 verification finishes in init()
        this.receipt = rec.receipt;
        this.redeemedCode = typeof rec.code === 'string' ? rec.code : null;
      }
    } catch {
      // Ignore broken JSON
    }
  }

  private persistEntitlement(): void {
    try {
      if (this.source === 'play') {
        const record: StoredEntitlementRecord = {
          source: 'play',
          playOwned: this.unlocked,
          playPurchaseToken: this.playPurchaseToken ?? undefined,
          claimedCodes: this.claimedCodes,
        };
        this.storage?.setItem(ENTITLEMENT_STORAGE_KEY, JSON.stringify(record));
      } else if (this.source === 'code' && this.receipt) {
        const record: StoredEntitlementRecord = {
          source: 'code',
          code: this.redeemedCode ?? undefined,
          receipt: this.receipt,
        };
        this.storage?.setItem(ENTITLEMENT_STORAGE_KEY, JSON.stringify(record));
      }
    } catch {
      // Ignore
    }
  }

  private clearStoredEntitlement(): void {
    try {
      this.storage?.removeItem(ENTITLEMENT_STORAGE_KEY);
    } catch {
      // Ignore
    }
  }
}
