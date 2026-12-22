import { expect, test } from '@playwright/test';

test.describe('Core 3D Dice Rolling, Chronicle, Settings & Fairness E2E', () => {
  test('composes dice pools via steppers, presets, and formulas, casts real 3D rolls, and persists history', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem('zemaiciu_kauliukai_graphics_v1', 'performance');
    });
    await page.goto('/');

    // 1. WebGL canvas & starter 1d20 pool on default Oak Table stage
    await expect(page.locator('#canvas-container canvas')).toBeVisible();
    await expect(page.locator('#count-d20')).toHaveText('1');
    await expect(page.locator('#cast-btn-sub')).toHaveText('1d20');
    await expect(page.locator('.stage-btn[data-stage="oak-table"]')).toHaveClass(/active/);

    // 2. Per-die steppers & Clear Pool
    await page.locator('.die-tile[data-dietype="d6"] .inc').click();
    await page.locator('.die-tile[data-dietype="d6"] .inc').click();
    await expect(page.locator('#count-d6')).toHaveText('2');

    await page.locator('.die-tile[data-dietype="d6"] .dec').click();
    await expect(page.locator('#count-d6')).toHaveText('1');

    await page.locator('#btn-clear-pool').click();
    await expect(page.locator('#count-d20')).toHaveText('0');
    await expect(page.locator('#count-d6')).toHaveText('0');
    await expect(page.locator('#btn-cast')).toBeDisabled();

    // 3. Preset chip & custom formula input
    await page.locator('.preset-chip[data-preset="8d6"]').click();
    await expect(page.locator('#count-d6')).toHaveText('8');
    await expect(page.locator('#btn-cast')).toBeEnabled();

    await page.locator('#formula-input').fill('2d8 + 1d4');
    await page.locator('#formula-apply').click();
    await expect(page.locator('#count-d8')).toHaveText('2');
    await expect(page.locator('#count-d4')).toHaveText('1');
    await expect(page.locator('#count-d6')).toHaveText('0');

    // 4. Cast real 120 Hz physics roll and verify valid outcome & persistent Chronicle
    await page.locator('#btn-cast').click();
    await expect(page.locator('#result-banner')).not.toHaveClass(/\bhidden\b/, { timeout: 60_000 });

    const totalText = await page.locator('#result-banner .result-total-num').textContent();
    const totalNum = Number(totalText);
    expect(Number.isInteger(totalNum)).toBe(true);
    expect(totalNum).toBeGreaterThanOrEqual(3);
    expect(totalNum).toBeLessThanOrEqual(20);

    // Dismiss result banner to restore HUD immediately
    await page.locator('#result-banner .result-close').click();
    await expect(page.locator('#hud-root')).not.toHaveClass(/\broll-focus\b/);
    await expect(page.locator('#history-count-badge')).toHaveText('1');

    // 5. Open Chronicle drawer, verify roll record & persistence across page reload
    await page.locator('#btn-history').click();
    await expect(page.locator('#history-drawer')).not.toHaveClass(/\bclosed\b/);
    await expect(page.locator('#history-list .history-card')).toHaveCount(1);
    await expect(page.locator('#history-list .history-total').first()).toHaveText(String(totalNum));

    // Reload page -> pool (2d8 + 1d4) and history record persist in localStorage
    await page.reload();
    await expect(page.locator('#count-d8')).toHaveText('2');
    await expect(page.locator('#count-d4')).toHaveText('1');
    await expect(page.locator('#history-count-badge')).toHaveText('1');
  });

  test('switches EN/LT translations, Light/Dark & Performance modes, serves Privacy Policy, and passes 140k CSPRNG self-test', async ({
    page,
  }) => {
    // Switch to Performance graphics mode early for rapid headless testing
    await page.goto('/');
    await page.locator('#btn-settings').click();
    await expect(page.locator('#settings-panel')).toBeVisible();

    // 1. Graphics mode & Light/Dark theme toggles
    await page.locator('.seg-btn[data-graphics="performance"]').click();
    await expect(page.locator('html')).toHaveAttribute('data-graphics', 'performance');

    await page.locator('#btn-theme').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    // 2. Bilingual EN -> LT switch
    await page.locator('.seg-btn[data-lang="lt"]').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'lt');
    await expect(page.locator('#btn-cast')).toContainText('MESTI VISUS');

    // 3. Verify Privacy link in Settings points to working bilingual privacy.html
    const privacyHref = await page.locator('#btn-privacy').getAttribute('href');
    expect(privacyHref).toBe('./privacy.html');
    const privacyRes = await page.request.get('/privacy.html');
    expect(privacyRes.ok()).toBe(true);
    const privacyHtml = await privacyRes.text();
    expect(privacyHtml).toContain('Privacy Policy (English)');
    expect(privacyHtml).toContain('Privatumo politika (Lietuvių k.)');

    // 4. Live 140,000-roll Web Crypto CSPRNG Chi-Squared Fairness Audit (in Lithuanian, then English)
    await page.locator('#btn-fairness').click();
    await expect(page.locator('#fairness-modal')).not.toHaveClass(/\bhidden\b/);
    await page.locator('#btn-run-selftest').click();
    await expect(page.locator('#audit-output')).toContainText('TINKA');
    await expect(page.locator('#audit-output')).toContainText('d20');
    await expect(page.locator('#audit-output')).toContainText('d100');
    await page.locator('#btn-close-fairness').click();
    await expect(page.locator('#fairness-modal')).toHaveClass(/\bhidden\b/);
  });
});
