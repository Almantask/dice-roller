import { EARLY_SUPPORTER_PRODUCT_ID, normalizeUnlockCode } from './receiptVerifier';

export interface ClaimedWebCode {
  code: string;
  redeemed: boolean;
}

export type ClaimCodesResult =
  | { ok: true; codes: ClaimedWebCode[] }
  | { ok: false; error: 'unconfigured' | 'verification_failed' | 'network' };

export type RedeemCodeError =
  | 'invalid_format'
  | 'invalid_code'
  | 'already_used'
  | 'unconfigured'
  | 'network';

export type RedeemCodeResult =
  | { ok: true; code: string; receipt: string }
  | { ok: false; error: RedeemCodeError };

function configuredApiBaseUrl(): string {
  const envVal = (import.meta as unknown as { env?: Record<string, unknown> }).env?.VITE_LICENSE_API_URL;
  return typeof envVal === 'string' ? envVal.trim().replace(/\/+$/g, '') : '';
}

export class LicenseApiClient {
  constructor(
    private readonly baseUrlResolver: () => string = configuredApiBaseUrl,
    private readonly fetchImpl: typeof fetch = (...args) => fetch(...args)
  ) {}

  public isConfigured(): boolean {
    return this.baseUrlResolver().length > 0;
  }

  public async claimPlayWebCodes(purchaseToken: string): Promise<ClaimCodesResult> {
    const baseUrl = this.baseUrlResolver();
    if (!baseUrl) return { ok: false, error: 'unconfigured' };
    if (!purchaseToken) return { ok: false, error: 'verification_failed' };

    try {
      const res = await this.fetchImpl(`${baseUrl}/v1/play/claim-codes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productId: EARLY_SUPPORTER_PRODUCT_ID,
          purchaseToken,
        }),
      });
      if (!res.ok) {
        return {
          ok: false,
          error: res.status === 401 || res.status === 403 || res.status === 400 ? 'verification_failed' : 'network',
        };
      }
      const data = (await res.json()) as { ok?: boolean; codes?: unknown };
      if (!data?.ok || !Array.isArray(data.codes)) {
        return { ok: false, error: 'network' };
      }
      const codes: ClaimedWebCode[] = [];
      for (const item of data.codes) {
        if (item && typeof item === 'object') {
          const rawCode = (item as { code?: unknown }).code;
          const normalized = typeof rawCode === 'string' ? normalizeUnlockCode(rawCode) : null;
          if (normalized) {
            codes.push({
              code: normalized,
              redeemed: Boolean((item as { redeemed?: unknown }).redeemed),
            });
          }
        }
      }
      if (codes.length === 0) return { ok: false, error: 'network' };
      return { ok: true, codes };
    } catch {
      return { ok: false, error: 'network' };
    }
  }

  public async redeemWebUnlockCode(rawCode: string, deviceId: string): Promise<RedeemCodeResult> {
    const code = normalizeUnlockCode(rawCode);
    if (!code) return { ok: false, error: 'invalid_format' };

    const baseUrl = this.baseUrlResolver();
    if (!baseUrl) return { ok: false, error: 'unconfigured' };

    try {
      const res = await this.fetchImpl(`${baseUrl}/v1/codes/redeem`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, deviceId }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        receipt?: unknown;
        error?: unknown;
      } | null;

      if (res.ok && data?.ok && typeof data.receipt === 'string') {
        return { ok: true, code, receipt: data.receipt };
      }
      if (data?.error === 'already_used' || res.status === 409) {
        return { ok: false, error: 'already_used' };
      }
      if (data?.error === 'invalid_code' || res.status === 404 || res.status === 400) {
        return { ok: false, error: 'invalid_code' };
      }
      return { ok: false, error: 'network' };
    } catch {
      return { ok: false, error: 'network' };
    }
  }
}
