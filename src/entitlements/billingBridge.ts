import { isNativeApp } from '../stages/registry';
import { EARLY_SUPPORTER_PRODUCT_ID } from './receiptVerifier';

export const FALLBACK_PRICE_LABEL = '$1.99';
export const GOOGLE_PLAY_STORE_URL =
  'https://play.google.com/store/apps/details?id=lt.zemaitija.kauliukai';

export interface PlayProductInfo {
  available: boolean;
  formattedPrice: string;
  title?: string;
}

export interface PlayPurchaseResult {
  status: 'purchased' | 'pending' | 'cancelled' | 'unavailable' | 'error';
  purchaseToken?: string;
  message?: string;
}

export interface PlayRestoreResult {
  owned: boolean;
  pending?: boolean;
  purchaseToken?: string;
}

export interface NativeBillingPlugin {
  getProductInfo(opts: { productId: string }): Promise<{
    available?: boolean;
    formattedPrice?: string;
    title?: string;
  }>;
  purchase(opts: { productId: string }): Promise<{
    status?: string;
    owned?: boolean;
    pending?: boolean;
    cancelled?: boolean;
    purchaseToken?: string;
    message?: string;
  }>;
  restorePurchases(opts: { productId: string }): Promise<{
    owned?: boolean;
    pending?: boolean;
    purchaseToken?: string;
  }>;
}

function getNativeBillingPlugin(): NativeBillingPlugin | null {
  if (!isNativeApp() || typeof window === 'undefined') return null;
  const cap = (window as unknown as { Capacitor?: { Plugins?: { Billing?: NativeBillingPlugin } } })
    .Capacitor;
  return cap?.Plugins?.Billing ?? null;
}

export class PlayBillingBridge {
  constructor(private readonly pluginResolver: () => NativeBillingPlugin | null = getNativeBillingPlugin) {}

  public isSupported(): boolean {
    return this.pluginResolver() !== null;
  }

  public async getProductInfo(productId: string = EARLY_SUPPORTER_PRODUCT_ID): Promise<PlayProductInfo> {
    const plugin = this.pluginResolver();
    if (!plugin) {
      return { available: false, formattedPrice: FALLBACK_PRICE_LABEL };
    }
    try {
      const res = await plugin.getProductInfo({ productId });
      const formattedPrice =
        typeof res?.formattedPrice === 'string' && res.formattedPrice.trim().length > 0
          ? res.formattedPrice.trim()
          : FALLBACK_PRICE_LABEL;
      return {
        available: Boolean(res?.available),
        formattedPrice,
        title: typeof res?.title === 'string' ? res.title : undefined,
      };
    } catch {
      return { available: false, formattedPrice: FALLBACK_PRICE_LABEL };
    }
  }

  public async purchase(productId: string = EARLY_SUPPORTER_PRODUCT_ID): Promise<PlayPurchaseResult> {
    const plugin = this.pluginResolver();
    if (!plugin) {
      return { status: 'unavailable' };
    }
    try {
      const res = await plugin.purchase({ productId });
      if (res?.owned || res?.status === 'purchased') {
        return {
          status: 'purchased',
          purchaseToken: typeof res.purchaseToken === 'string' ? res.purchaseToken : undefined,
        };
      }
      if (res?.pending || res?.status === 'pending') {
        return { status: 'pending' };
      }
      if (res?.cancelled || res?.status === 'cancelled') {
        return { status: 'cancelled' };
      }
      if (res?.status === 'unavailable') {
        return { status: 'unavailable', message: res.message };
      }
      return { status: 'error', message: res?.message };
    } catch (err) {
      return {
        status: 'error',
        message: err instanceof Error ? err.message : undefined,
      };
    }
  }

  public async restorePurchases(productId: string = EARLY_SUPPORTER_PRODUCT_ID): Promise<PlayRestoreResult> {
    const plugin = this.pluginResolver();
    if (!plugin) {
      return { owned: false };
    }
    try {
      const res = await plugin.restorePurchases({ productId });
      return {
        owned: Boolean(res?.owned),
        pending: Boolean(res?.pending),
        purchaseToken: typeof res?.purchaseToken === 'string' ? res.purchaseToken : undefined,
      };
    } catch {
      return { owned: false };
    }
  }
}
