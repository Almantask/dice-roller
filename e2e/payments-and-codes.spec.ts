import { type Browser, type BrowserContext, expect, test } from '@playwright/test';

const LICENSE_API_URL = process.env.VITE_LICENSE_API_URL || 'http://127.0.0.1:18787';

interface MockAndroidBillingOptions {
  initialOwned?: boolean;
  initialToken?: string;
  formattedPrice?: string;
}

async function createAndroidContext(
  browser: Browser,
  opts: MockAndroidBillingOptions = {}
): Promise<BrowserContext> {
  const context = await browser.newContext();
  await context.addInitScript(
    ({ initialOwned, initialToken, formattedPrice }) => {
      window.localStorage.setItem('zemaiciu_kauliukai_graphics_v1', 'performance');

      const state = {
        owned: Boolean(initialOwned),
        token: initialToken || 'e2e-valid-play-token-default',
        nextPurchaseMode: 'purchased' as 'purchased' | 'cancelled' | 'pending' | 'error' | 'unavailable',
      };
      (window as unknown as { __e2eBilling: typeof state }).__e2eBilling = state;

      // Simulate the real Capacitor 9 Android WebView bridge (androidBridge + PluginHeaders + nativePromise)
      (window as unknown as { androidBridge: Record<string, never> }).androidBridge = {};
      (window as unknown as { Capacitor: unknown }).Capacitor = {
        isNativePlatform: () => true,
        PluginHeaders: [
          {
            name: 'Knock',
            methods: [{ name: 'knock', rtype: 'promise' }],
          },
          {
            name: 'Billing',
            methods: [
              { name: 'getProductInfo', rtype: 'promise' },
              { name: 'restorePurchases', rtype: 'promise' },
              { name: 'purchase', rtype: 'promise' },
            ],
          },
        ],
        async nativePromise(pluginName: string, methodName: string) {
          if (pluginName === 'Knock') return {};
          if (pluginName !== 'Billing') throw new Error(`Unexpected plugin: ${pluginName}`);
          if (methodName === 'getProductInfo') {
            return {
              available: true,
              formattedPrice: formattedPrice || '€1,99',
              title: 'Early Supporter Pack',
            };
          }
          if (methodName === 'restorePurchases') {
            return state.owned
              ? { owned: true, purchaseToken: state.token }
              : { owned: false };
          }
          if (methodName === 'purchase') {
            if (state.nextPurchaseMode === 'purchased') {
              state.owned = true;
              return { status: 'purchased', owned: true, purchaseToken: state.token };
            }
            if (state.nextPurchaseMode === 'cancelled') {
              return { status: 'cancelled', cancelled: true };
            }
            if (state.nextPurchaseMode === 'pending') {
              return { status: 'pending', pending: true };
            }
            if (state.nextPurchaseMode === 'unavailable') {
              return { status: 'unavailable' };
            }
            return { status: 'error', message: 'Card declined' };
          }
          throw new Error(`Unexpected Billing method: ${methodName}`);
        },
      };
    },
    {
      initialOwned: opts.initialOwned ?? false,
      initialToken: opts.initialToken ?? 'e2e-valid-play-token-default',
      formattedPrice: opts.formattedPrice ?? '€1,99',
    }
  );
  return context;
}

test.describe('Payments, 3-Cast Trial Gating & 3-Code Cross-Browser Unlock E2E', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.post(`${LICENSE_API_URL}/__e2e/reset`);
    expect(res.ok()).toBe(true);
  });

  test('enforces 3 free trial casts on locked skins/stages while keeping free starter rolls unlimited', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem('zemaiciu_kauliukai_graphics_v1', 'performance');
    });
    await page.goto('/');

    // 1. Free starter items have no lock icon; extra stages & skins have visible lock icons
    await expect(page.locator('.stage-btn[data-stage="oak-table"] .lock-icon')).toHaveCount(0);
    await expect(page.locator('.stage-btn[data-stage="trebuchet"] .lock-icon')).toBeVisible();

    await page.locator('#btn-settings').click();
    await expect(page.locator('.skin-btn[data-skin="bone"] .lock-icon')).toHaveCount(0);
    await expect(page.locator('.skin-btn[data-skin="amber"] .lock-icon')).toBeVisible();
    await expect(page.locator('#btn-mixed-skins .lock-icon')).toBeVisible();
    await page.locator('#btn-settings').click();

    // 2. Rolling on free Oak Table + Antler Bone does NOT show trial pill or consume trial casts
    await page.locator('#btn-cast').click();
    await expect(page.locator('#result-banner')).not.toHaveClass(/\bhidden\b/, { timeout: 20_000 });
    await page.locator('#result-banner .result-close').click();
    await expect(page.locator('#hud-root')).not.toHaveClass(/\broll-focus\b/);
    await expect(page.locator('#trial-banner')).toHaveClass(/\bhidden\b/);

    // 3. Equipping locked stage (Rolling Bowl) + locked skin (Baltic Amber) previews freely at 3/3 casts
    await page.locator('.stage-btn[data-stage="rolling-bowl"]').click();
    await expect(page.locator('.stage-btn[data-stage="rolling-bowl"]')).toHaveClass(/active/);
    await expect(page.locator('#trial-banner')).toBeVisible();
    await expect(page.locator('#trial-banner')).toContainText('3/3 free trial casts left');

    await page.locator('#btn-settings').click();
    await page.locator('.skin-btn[data-skin="amber"]').click();
    await expect(page.locator('.skin-btn[data-skin="amber"]')).toHaveClass(/active/);
    await page.locator('#btn-settings').click();
    await expect(page.locator('#trial-banner')).toContainText('3/3 free trial casts left');

    // 4. Execute 3 trial casts -> 2/3 -> 1/3 -> modal auto-opens & reverts to free starter
    // Trial Cast 1
    await page.locator('#btn-cast').click();
    await expect(page.locator('#result-banner')).not.toHaveClass(/\bhidden\b/, { timeout: 20_000 });
    await page.locator('#result-banner .result-close').click();
    await expect(page.locator('#trial-banner')).toContainText('2/3 free trial casts left');

    // Trial Cast 2
    await page.locator('#btn-cast').click();
    await expect(page.locator('#result-banner')).not.toHaveClass(/\bhidden\b/, { timeout: 20_000 });
    await page.locator('#result-banner .result-close').click();
    await expect(page.locator('#trial-banner')).toContainText('1/3 free trial casts left');

    // Trial Cast 3 — wait for post-roll HUD restore timer (2.5 s) which triggers revert + Supporter modal
    await page.locator('#btn-cast').click();
    await expect(page.locator('#result-banner')).not.toHaveClass(/\bhidden\b/, { timeout: 20_000 });
    await expect(page.locator('#supporter-modal')).not.toHaveClass(/\bhidden\b/, { timeout: 10_000 });
    await expect(page.locator('#supporter-trial-notice')).toContainText('used all 3 free trial casts');

    // Reverted back to free Oak Table + Antler Bone
    await expect(page.locator('.stage-btn[data-stage="oak-table"]')).toHaveClass(/active/);

    // 5. With 0 trial casts left, tapping locked stages, locked skins, Mixed Set, or pressing T opens modal
    await page.locator('#btn-close-supporter').click();
    await expect(page.locator('#supporter-modal')).toHaveClass(/\bhidden\b/);

    await page.locator('.stage-btn[data-stage="trebuchet"]').click();
    await expect(page.locator('#supporter-modal')).not.toHaveClass(/\bhidden\b/);
    await expect(page.locator('.stage-btn[data-stage="oak-table"]')).toHaveClass(/active/);
    await page.locator('#btn-close-supporter').click();

    await page.keyboard.press('t');
    await expect(page.locator('#supporter-modal')).not.toHaveClass(/\bhidden\b/);
    await page.locator('#btn-close-supporter').click();

    await page.locator('#btn-settings').click();
    await page.locator('#btn-mixed-skins').click();
    await expect(page.locator('#supporter-modal')).not.toHaveClass(/\bhidden\b/);
  });

  test('handles Android Google Play Billing cancel/error/pending/purchase, mints 3 Web codes, and restores on reinstall', async ({
    browser,
  }) => {
    const androidCtx = await createAndroidContext(browser, {
      initialOwned: false,
      initialToken: 'e2e-valid-play-token-android-01',
      formattedPrice: '€1,99',
    });
    const page = await androidCtx.newPage();
    await page.goto('/');

    // Android opens on Open Table and uses localized Play Store price €1,99
    await expect(page.locator('.stage-btn[data-stage="open-table"]')).toHaveClass(/active/);
    await page.locator('#btn-settings').click();
    await expect(page.locator('#btn-supporter-cta')).toContainText('€1,99');
    await page.locator('#btn-supporter-cta').click();

    await expect(page.locator('#supporter-modal')).not.toHaveClass(/\bhidden\b/);
    await expect(page.locator('#supporter-native-locked')).toBeVisible();
    // Google Play compliance: Web code-redemption input must NOT be visible on Android
    await expect(page.locator('#supporter-web-redeem')).toBeHidden();
    await expect(page.locator('#btn-supporter-buy')).toContainText('€1,99');

    // 1. Cancelled checkout
    await page.evaluate(() => {
      (window as unknown as { __e2eBilling: { nextPurchaseMode: string } }).__e2eBilling.nextPurchaseMode =
        'cancelled';
    });
    await page.locator('#btn-supporter-buy').click();
    await expect(page.locator('#supporter-native-status')).toHaveText('Purchase cancelled.');
    await expect(page.locator('#hud-root')).not.toHaveClass(/supporter-unlocked/);

    // 2. Declined / Error checkout
    await page.evaluate(() => {
      (window as unknown as { __e2eBilling: { nextPurchaseMode: string } }).__e2eBilling.nextPurchaseMode =
        'error';
    });
    await page.locator('#btn-supporter-buy').click();
    await expect(page.locator('#supporter-native-status')).toContainText(
      'Could not complete Google Play request'
    );

    // 3. Pending payment (slow test card)
    await page.evaluate(() => {
      (window as unknown as { __e2eBilling: { nextPurchaseMode: string } }).__e2eBilling.nextPurchaseMode =
        'pending';
    });
    await page.locator('#btn-supporter-buy').click();
    await expect(page.locator('#supporter-native-status')).toContainText('Payment is pending');

    // 4. Approved Google Play purchase -> unlocks everything & mints 3 real Web codes from Worker
    await page.evaluate(() => {
      (window as unknown as { __e2eBilling: { nextPurchaseMode: string } }).__e2eBilling.nextPurchaseMode =
        'purchased';
    });
    await page.locator('#btn-supporter-buy').click();

    await expect(page.locator('#hud-root')).toHaveClass(/supporter-unlocked/);
    await expect(page.locator('#supporter-unlocked-pill')).toBeVisible();
    await expect(page.locator('#supporter-native-codes')).toBeVisible();
    await expect(page.locator('#supporter-codes-list .supporter-code-row')).toHaveCount(3);

    const mintedCodes = await page
      .locator('#supporter-codes-list .supporter-code-val')
      .allTextContents();
    expect(mintedCodes).toHaveLength(3);
    for (const code of mintedCodes) {
      expect(code).toMatch(/^ZK-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
    }
    await expect(page.locator('#supporter-codes-list .supporter-code-state')).toHaveText([
      'Unused',
      'Unused',
      'Unused',
    ]);

    // All lock icons are hidden and Trebuchet + Mixed Set work with no trial banner
    await page.locator('#btn-close-supporter').click();
    await expect(page.locator('.stage-btn[data-stage="trebuchet"] .lock-icon')).toBeHidden();
    await page.locator('.stage-btn[data-stage="trebuchet"]').click();
    await expect(page.locator('.stage-btn[data-stage="trebuchet"]')).toHaveClass(/active/);
    await expect(page.locator('#trial-banner')).toHaveClass(/\bhidden\b/);

    // 5. Fresh reinstall on Android auto-restores purchase & returns the exact same 3 Web codes
    const reinstallCtx = await createAndroidContext(browser, {
      initialOwned: true,
      initialToken: 'e2e-valid-play-token-android-01',
    });
    const reinstallPage = await reinstallCtx.newPage();
    await reinstallPage.goto('/');
    await expect(reinstallPage.locator('#hud-root')).toHaveClass(/supporter-unlocked/);

    await reinstallPage.locator('#btn-settings').click();
    await reinstallPage.locator('#btn-supporter-cta').click();
    await expect(reinstallPage.locator('#supporter-codes-list .supporter-code-row')).toHaveCount(3);
    const restoredCodes = await reinstallPage
      .locator('#supporter-codes-list .supporter-code-val')
      .allTextContents();
    expect(restoredCodes).toEqual(mintedCodes);

    await androidCtx.close();
    await reinstallCtx.close();
  });

  test('redeems the 3 Android-minted codes across 3 Web browsers, persists offline via Ed25519 receipt, and blocks a 4th browser', async ({
    browser,
  }) => {
    test.setTimeout(90_000);

    const createFastWebContext = async () => {
      const ctx = await browser.newContext();
      await ctx.addInitScript(() => {
        window.localStorage.setItem('zemaiciu_kauliukai_graphics_v1', 'performance');
      });
      return ctx;
    };

    // 1. Complete purchase on Android to mint 3 real codes
    const androidCtx = await createAndroidContext(browser, {
      initialOwned: false,
      initialToken: 'e2e-valid-play-token-three-codes',
    });
    const androidPage = await androidCtx.newPage();
    await androidPage.goto('/');
    await androidPage.locator('#btn-settings').click();
    await androidPage.locator('#btn-supporter-cta').click();
    await androidPage.locator('#btn-supporter-buy').click();
    await expect(androidPage.locator('#supporter-codes-list .supporter-code-row')).toHaveCount(3);

    const [code1, code2, code3] = (await androidPage
      .locator('#supporter-codes-list .supporter-code-val')
      .allTextContents()) as [string, string, string];

    // 2. Web Browser 1: test invalid format & unknown code, then redeem Code #1 & verify offline reload
    const webCtx1 = await createFastWebContext();
    const webPage1 = await webCtx1.newPage();
    await webPage1.goto('/');
    await webPage1.locator('#btn-settings').click();
    await webPage1.locator('#btn-supporter-cta').click();

    await webPage1.locator('#supporter-code-input').fill('invalid-123');
    await webPage1.locator('#btn-supporter-activate').click();
    await expect(webPage1.locator('#supporter-web-status')).toContainText(
      'Enter a valid 12-character code'
    );

    await webPage1.locator('#supporter-code-input').fill('ZK-2345-6789-ABCD');
    await webPage1.locator('#btn-supporter-activate').click();
    await expect(webPage1.locator('#supporter-web-status')).toContainText('Code not recognized');

    // Redeem Code #1 typed lowercase with spaces instead of hyphens
    await webPage1
      .locator('#supporter-code-input')
      .fill(code1.toLowerCase().replace(/-/g, ' '));
    await webPage1.locator('#btn-supporter-activate').click();

    await expect(webPage1.locator('#hud-root')).toHaveClass(/supporter-unlocked/);
    await expect(webPage1.locator('#supporter-web-unlocked-code')).toContainText(code1);

    await webPage1.locator('#btn-close-supporter').click();
    await webPage1.locator('.stage-btn[data-stage="trebuchet"]').click();
    await expect(webPage1.locator('.stage-btn[data-stage="trebuchet"]')).toHaveClass(/active/);

    // Block all License API network traffic and reload -> offline Ed25519 receipt keeps Web unlocked!
    await webCtx1.route(`${LICENSE_API_URL}/**`, (route) => route.abort());
    await webPage1.reload();
    await expect(webPage1.locator('#hud-root')).toHaveClass(/supporter-unlocked/);
    await expect(webPage1.locator('.stage-btn[data-stage="trebuchet"]')).toHaveClass(/active/);
    await webCtx1.close();

    // 3. Web Browser 2: cannot reuse Code #1, succeeds with Code #2
    const webCtx2 = await createFastWebContext();
    const webPage2 = await webCtx2.newPage();
    await webPage2.goto('/');
    await webPage2.locator('#btn-settings').click();
    await webPage2.locator('#btn-supporter-cta').click();

    await webPage2.locator('#supporter-code-input').fill(code1);
    await webPage2.locator('#btn-supporter-activate').click();
    await expect(webPage2.locator('#supporter-web-status')).toContainText(
      'already been used on another browser'
    );
    await expect(webPage2.locator('#hud-root')).not.toHaveClass(/supporter-unlocked/);

    await webPage2.locator('#supporter-code-input').fill(code2);
    await webPage2.locator('#btn-supporter-activate').click();
    await expect(webPage2.locator('#hud-root')).toHaveClass(/supporter-unlocked/);
    await webCtx2.close();

    // 4. Web Browser 3: redeems Code #3
    const webCtx3 = await createFastWebContext();
    const webPage3 = await webCtx3.newPage();
    await webPage3.goto('/');
    await webPage3.locator('#btn-settings').click();
    await webPage3.locator('#btn-supporter-cta').click();
    await webPage3.locator('#supporter-code-input').fill(code3);
    await webPage3.locator('#btn-supporter-activate').click();
    await expect(webPage3.locator('#hud-root')).toHaveClass(/supporter-unlocked/);
    await webCtx3.close();

    // 5. Web Browser 4: all 3 codes from this purchase are now exhausted
    const webCtx4 = await createFastWebContext();
    const webPage4 = await webCtx4.newPage();
    await webPage4.goto('/');
    await webPage4.locator('#btn-settings').click();
    await webPage4.locator('#btn-supporter-cta').click();
    for (const usedCode of [code1, code2, code3]) {
      await webPage4.locator('#supporter-code-input').fill(usedCode);
      await webPage4.locator('#btn-supporter-activate').click();
      await expect(webPage4.locator('#supporter-web-status')).toContainText(
        'already been used on another browser'
      );
    }
    await expect(webPage4.locator('#hud-root')).not.toHaveClass(/supporter-unlocked/);
    await webCtx4.close();

    // 6. Android refreshes its 3 Web codes -> all 3 now report "Used"
    await androidPage.locator('#btn-supporter-refresh-codes').click();
    await expect(androidPage.locator('#supporter-codes-list .supporter-code-state')).toHaveText([
      'Used',
      'Used',
      'Used',
    ]);

    await androidCtx.close();
  });
});
