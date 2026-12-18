import { describe, expect, it } from 'vitest';
import { PlayBillingBridge, type NativeBillingPlugin } from '../src/entitlements/billingBridge';
import {
  EntitlementStore,
  FREE_SKIN,
  INITIAL_TRIAL_CASTS,
  configuredRequireUnlock,
  parseRequireUnlockFlag,
} from '../src/entitlements/entitlementStore';
import { LicenseApiClient } from '../src/entitlements/licenseApiClient';
import {
  EARLY_SUPPORTER_PRODUCT_ID,
  encodeBase64Url,
  normalizeUnlockCode,
  sha256Hex,
  verifyEntitlementReceipt,
} from '../src/entitlements/receiptVerifier';
import {
  handleLicenseRequest,
  type KvNamespaceLike,
  type LicenseWorkerEnv,
  signEntitlementReceipt,
} from '../workers/license-api/src/index';

class MemoryStorage implements Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  private readonly map = new Map<string, string>();
  public getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  public setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  public removeItem(key: string): void {
    this.map.delete(key);
  }
}

class MemoryKv implements KvNamespaceLike {
  private readonly map = new Map<string, string>();
  public async get(key: string): Promise<string | null> {
    return this.map.get(key) ?? null;
  }
  public async put(key: string, value: string): Promise<void> {
    this.map.set(key, value);
  }
}

async function generateTestEd25519Keys(): Promise<{
  privateKeyPkcs8B64: string;
  publicKeyRawB64: string;
}> {
  const { privateKey, publicKey } = await crypto.subtle.generateKey(
    { name: 'Ed25519' },
    true,
    ['sign', 'verify']
  );
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', privateKey));
  const rawPub = new Uint8Array(await crypto.subtle.exportKey('raw', publicKey));
  return {
    privateKeyPkcs8B64: encodeBase64Url(pkcs8),
    publicKeyRawB64: encodeBase64Url(rawPub),
  };
}

describe('Early Supporter entitlements & 3-code license flow', () => {
  it('normalizes valid unlock codes and rejects ambiguous or malformed inputs', () => {
    expect(normalizeUnlockCode('zk-2345-abcd-efgh')).toBe('ZK-2345-ABCD-EFGH');
    expect(normalizeUnlockCode('  2345abcdefgh  ')).toBe('ZK-2345-ABCD-EFGH');
    expect(normalizeUnlockCode('ZK2345ABCDEFGH')).toBe('ZK-2345-ABCD-EFGH');

    // Ambiguous characters 0, O, 1, I are excluded from the alphabet
    expect(normalizeUnlockCode('ZK-0000-ABCD-EFGH')).toBeNull();
    expect(normalizeUnlockCode('ZK-OOOO-ABCD-EFGH')).toBeNull();
    expect(normalizeUnlockCode('ZK-1111-ABCD-EFGH')).toBeNull();
    expect(normalizeUnlockCode('ZK-IIII-ABCD-EFGH')).toBeNull();
    expect(normalizeUnlockCode('ZK-2345-ABCD')).toBeNull();
  });

  it('verifies Ed25519 receipts offline and rejects tampered or cross-device tokens', async () => {
    const keys = await generateTestEd25519Keys();
    const otherKeys = await generateTestEd25519Keys();
    const deviceA = 'device-alpha-1234567890';
    const deviceB = 'device-bravo-0987654321';
    const deviceAHash = await sha256Hex(deviceA);

    const token = await signEntitlementReceipt(
      {
        v: 1,
        productId: EARLY_SUPPORTER_PRODUCT_ID,
        code: 'ZK-2345-6789-ABCD',
        deviceHash: deviceAHash,
        issuedAt: 1_765_000_000_000,
      },
      keys.privateKeyPkcs8B64
    );

    const verified = await verifyEntitlementReceipt(token, deviceA, keys.publicKeyRawB64);
    expect(verified).not.toBeNull();
    expect(verified?.code).toBe('ZK-2345-6789-ABCD');

    // Fails when copied to another browser's deviceId
    expect(await verifyEntitlementReceipt(token, deviceB, keys.publicKeyRawB64)).toBeNull();
    // Fails under a different public key
    expect(await verifyEntitlementReceipt(token, deviceA, otherKeys.publicKeyRawB64)).toBeNull();
    // Fails when signature is altered
    const flipped = token.slice(0, -2) + (token.endsWith('AA') ? 'BB' : 'AA');
    expect(await verifyEntitlementReceipt(flipped, deviceA, keys.publicKeyRawB64)).toBeNull();
  });

  it('allows unlimited free starter rolls and enforces the 3-cast trial on locked skins/stages', async () => {
    const storage = new MemoryStorage();
    const store = new EntitlementStore({
      storage,
      isNative: false,
      defaultStageId: 'oak-table',
    });
    await store.init();

    expect(store.isUnlocked()).toBe(false);
    expect(store.getTrialCastsLeft()).toBe(INITIAL_TRIAL_CASTS);

    // Free starter rolls (Antler Bone on default stage) never consume trial casts
    for (let i = 0; i < 6; i++) {
      const usingLocked = store.isUsingLockedContent({
        stageId: 'oak-table',
        diceSkins: [FREE_SKIN],
        useMixedSkins: false,
      });
      expect(usingLocked).toBe(false);
      const res = store.consumeTrialCastIfLocked(usingLocked);
      expect(res.allowed).toBe(true);
      expect(res.consumed).toBe(false);
      expect(res.remaining).toBe(3);
    }

    // Previewing locked skins/stages is permitted while trial casts remain
    expect(store.canSelectSkin('amber')).toBe(true);
    expect(store.canSelectMixedSkins()).toBe(true);
    expect(store.canSelectStage('trebuchet')).toBe(true);

    // 3 rolls with locked items decrement 3 -> 2 -> 1 -> 0
    const lockedCheck = store.isUsingLockedContent({
      stageId: 'trebuchet',
      diceSkins: ['amber'],
      useMixedSkins: false,
    });
    expect(lockedCheck).toBe(true);

    expect(store.consumeTrialCastIfLocked(true)).toEqual({
      allowed: true,
      consumed: true,
      remaining: 2,
      exhaustedNow: false,
    });
    expect(store.consumeTrialCastIfLocked(true)).toEqual({
      allowed: true,
      consumed: true,
      remaining: 1,
      exhaustedNow: false,
    });
    expect(store.consumeTrialCastIfLocked(true)).toEqual({
      allowed: true,
      consumed: true,
      remaining: 0,
      exhaustedNow: true,
    });

    // 4th locked roll is blocked, and locked selectors now trigger paywall while free items stay open
    expect(store.consumeTrialCastIfLocked(true).allowed).toBe(false);
    expect(store.canSelectSkin('amber')).toBe(false);
    expect(store.canSelectMixedSkins()).toBe(false);
    expect(store.canSelectStage('trebuchet')).toBe(false);
    expect(store.canSelectSkin('bone')).toBe(true);
    expect(store.canSelectStage('oak-table')).toBe(true);

    // Reloading from storage preserves 0 remaining trial casts
    const reloaded = new EntitlementStore({
      storage,
      isNative: false,
      defaultStageId: 'oak-table',
    });
    expect(reloaded.getTrialCastsLeft()).toBe(0);
    expect(reloaded.canSelectStage('dice-tower')).toBe(false);
  });

  it('rejects unverified or forged Web entitlement records in localStorage', async () => {
    const keys = await generateTestEd25519Keys();
    const storage = new MemoryStorage();
    storage.setItem(
      'zemaiciu_kauliukai_entitlement_v1',
      JSON.stringify({ source: 'code', code: 'ZK-2345-6789-ABCD', receipt: 'forged.token' })
    );

    const store = new EntitlementStore({
      storage,
      isNative: false,
      defaultStageId: 'oak-table',
      publicKeyB64Url: keys.publicKeyRawB64,
    });
    await store.init();

    expect(store.isUnlocked()).toBe(false);
    expect(storage.getItem('zemaiciu_kauliukai_entitlement_v1')).toBeNull();
  });

  it('mints 3 idempotent Web codes on Android Play purchase and enforces 1-browser-per-code redemption', async () => {
    const keys = await generateTestEd25519Keys();
    const workerEnv: LicenseWorkerEnv = {
      LICENSE_KV: new MemoryKv(),
      ED25519_PRIVATE_KEY_PKCS8_B64: keys.privateKeyPkcs8B64,
      ANDROID_PACKAGE_NAME: 'lt.zemaitija.kauliukai',
    };

    const validPlayTokens = new Set(['play-token-supporter-001']);
    const workerFetch: typeof fetch = (input, init) => {
      const req = new Request(typeof input === 'string' ? input : input.toString(), init);
      return handleLicenseRequest(req, workerEnv, async ({ purchaseToken, productId }) => {
        return productId === EARLY_SUPPORTER_PRODUCT_ID && validPlayTokens.has(purchaseToken);
      });
    };

    const apiClient = new LicenseApiClient(() => 'https://license.example.test', workerFetch);

    // Fake Play Billing native plugin
    let playOwned = false;
    const mockBillingPlugin: NativeBillingPlugin = {
      async getProductInfo() {
        return { available: true, formattedPrice: '€1,99', title: 'Early Supporter Pack' };
      },
      async purchase() {
        playOwned = true;
        return { status: 'purchased', owned: true, purchaseToken: 'play-token-supporter-001' };
      },
      async restorePurchases() {
        return playOwned
          ? { owned: true, purchaseToken: 'play-token-supporter-001' }
          : { owned: false };
      },
    };

    const androidStorage = new MemoryStorage();
    const androidStore = new EntitlementStore({
      storage: androidStorage,
      isNative: true,
      defaultStageId: 'open-table',
      billing: new PlayBillingBridge(() => mockBillingPlugin),
      apiClient,
    });
    await androidStore.init();
    expect(androidStore.getSnapshot().priceLabel).toBe('€1,99');
    expect(androidStore.isUnlocked()).toBe(false);

    // 1. Rejects fake Play token directly against Worker
    const fakeClaim = await apiClient.claimPlayWebCodes('forged-play-token-999');
    expect(fakeClaim).toEqual({ ok: false, error: 'verification_failed' });

    // 2. Complete real Android Play purchase -> unlocks Android + mints 3 Web codes
    const buyRes = await androidStore.purchaseOnPlay();
    expect(buyRes.status).toBe('purchased');
    expect(androidStore.isUnlocked()).toBe(true);

    const snap1 = androidStore.getSnapshot();
    expect(snap1.claimedCodes).toHaveLength(3);
    const [c1, c2, c3] = snap1.claimedCodes.map((c) => c.code) as [string, string, string];
    expect(new Set([c1, c2, c3]).size).toBe(3);
    expect(snap1.claimedCodes.every((c) => !c.redeemed)).toBe(true);

    // 3. Re-claiming with the same purchaseToken returns the exact same 3 codes
    const reclaim = await androidStore.refreshPlayWebCodes();
    expect(reclaim.ok).toBe(true);
    if (reclaim.ok) {
      expect(reclaim.codes.map((c) => c.code)).toEqual([c1, c2, c3]);
    }

    // 4. Web Browser 1 redeems Code #1 (even typed lowercase without hyphens)
    const webStorage1 = new MemoryStorage();
    const webStore1 = new EntitlementStore({
      storage: webStorage1,
      isNative: false,
      defaultStageId: 'oak-table',
      apiClient,
      publicKeyB64Url: keys.publicKeyRawB64,
    });
    const redeem1 = await webStore1.redeemCodeOnWeb(c1.toLowerCase().replace(/-/g, ' '));
    expect(redeem1).toEqual({ ok: true, code: c1 });
    expect(webStore1.isUnlocked()).toBe(true);

    // Web Browser 1 stays unlocked 100% offline on subsequent reloads via Ed25519 receipt
    const offlineApi = new LicenseApiClient(
      () => 'https://license.example.test',
      async () => {
        throw new Error('offline');
      }
    );
    const webStore1OfflineReload = new EntitlementStore({
      storage: webStorage1,
      isNative: false,
      defaultStageId: 'oak-table',
      apiClient: offlineApi,
      publicKeyB64Url: keys.publicKeyRawB64,
    });
    await webStore1OfflineReload.init();
    expect(webStore1OfflineReload.isUnlocked()).toBe(true);
    expect(webStore1OfflineReload.getSnapshot().redeemedCode).toBe(c1);

    // Same browser re-submitting its own code succeeds idempotently
    expect((await webStore1.redeemCodeOnWeb(c1)).ok).toBe(true);

    // 5. Web Browser 2 cannot reuse Code #1, but unlocks cleanly with Code #2
    const webStore2 = new EntitlementStore({
      storage: new MemoryStorage(),
      isNative: false,
      defaultStageId: 'oak-table',
      apiClient,
      publicKeyB64Url: keys.publicKeyRawB64,
    });
    expect(await webStore2.redeemCodeOnWeb(c1)).toEqual({ ok: false, error: 'already_used' });
    expect(webStore2.isUnlocked()).toBe(false);

    expect(await webStore2.redeemCodeOnWeb(c2)).toEqual({ ok: true, code: c2 });
    expect(webStore2.isUnlocked()).toBe(true);

    // 6. Web Browser 3 redeems Code #3, and Android reflects all 3 codes as redeemed
    const webStore3 = new EntitlementStore({
      storage: new MemoryStorage(),
      isNative: false,
      defaultStageId: 'oak-table',
      apiClient,
      publicKeyB64Url: keys.publicKeyRawB64,
    });
    expect((await webStore3.redeemCodeOnWeb(c3)).ok).toBe(true);

    await androidStore.refreshPlayWebCodes();
    expect(androidStore.getSnapshot().claimedCodes.every((c) => c.redeemed)).toBe(true);
  });

  it('parses VITE_REQUIRE_UNLOCK configuration cleanly for dev vs prod builds', () => {
    expect(parseRequireUnlockFlag('true')).toBe(true);
    expect(parseRequireUnlockFlag('TRUE')).toBe(true);
    expect(parseRequireUnlockFlag('1')).toBe(true);
    expect(parseRequireUnlockFlag('false')).toBe(false);
    expect(parseRequireUnlockFlag('0')).toBe(false);
    expect(parseRequireUnlockFlag(false)).toBe(false);
    expect(parseRequireUnlockFlag(true)).toBe(true);
    expect(parseRequireUnlockFlag('', false)).toBe(false);
    expect(parseRequireUnlockFlag(undefined, true)).toBe(true);

    expect(configuredRequireUnlock({ MODE: 'development' })).toBe(false);
    expect(configuredRequireUnlock({ MODE: 'development', VITE_REQUIRE_UNLOCK: 'false' })).toBe(false);
    expect(configuredRequireUnlock({ MODE: 'development', VITE_REQUIRE_UNLOCK: 'true' })).toBe(true);
    expect(configuredRequireUnlock({ MODE: 'production' })).toBe(true);
    expect(configuredRequireUnlock({ MODE: 'production', VITE_REQUIRE_UNLOCK: 'true' })).toBe(true);
    expect(configuredRequireUnlock({ MODE: 'production', VITE_REQUIRE_UNLOCK: 'false' })).toBe(false);
  });

  it('unlocks all stages, skins, and mixed sets with zero trial consumption when requireUnlock is false (dev builds)', async () => {
    const storage = new MemoryStorage();
    // Simulate a browser that previously hit 0 trial casts and holds an unverified receipt
    storage.setItem('zemaiciu_kauliukai_trial_casts_v1', '0');
    storage.setItem(
      'zemaiciu_kauliukai_entitlement_v1',
      JSON.stringify({ source: 'code', code: 'ZK-2345-6789-ABCD', receipt: 'kept-until-prod' })
    );

    const store = new EntitlementStore({
      storage,
      isNative: false,
      defaultStageId: 'oak-table',
      requireUnlock: false,
    });
    await store.init();

    expect(store.isUnlockRequired()).toBe(false);
    expect(store.isUnlocked()).toBe(true);
    expect(store.getSnapshot().requireUnlock).toBe(false);
    expect(store.getSnapshot().unlocked).toBe(true);

    // Every stage, skin, and Mixed Set is freely selectable even with 0 trial casts remaining
    expect(store.isStageFree('pinball')).toBe(true);
    expect(store.isStageFree('trebuchet')).toBe(true);
    expect(store.canSelectStage('pinball')).toBe(true);
    expect(store.canSelectSkin('amber')).toBe(true);
    expect(store.canSelectMixedSkins()).toBe(true);

    const usingLocked = store.isUsingLockedContent({
      stageId: 'pinball',
      diceSkins: ['amber', 'crimson_horn'],
      useMixedSkins: true,
    });
    expect(usingLocked).toBe(false);

    // Never blocks rolls or alters trial count / stored prod entitlement records
    expect(store.consumeTrialCastIfLocked(true)).toEqual({
      allowed: true,
      consumed: false,
      remaining: 0,
      exhaustedNow: false,
    });
    expect(storage.getItem('zemaiciu_kauliukai_entitlement_v1')).toContain('kept-until-prod');
  });
});
