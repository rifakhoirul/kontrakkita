// KT-004 — Playwright E2E: UI AI Bedah Kontrak PDF + gate consent UU PDP + route mock api.cvkita.id.
// Kriteria: 15 ID wajib + label, gate consent real-time, mask PII di textarea,
// teaser maks 3 poin, pro tanpa lisensi → fokus #paywall-card, lisensi ke localStorage
// TANPA menyimpan teks kontrak, overflow=no, wrap_rp=no (Rp 29.000), tap target >=44px.
const { test, expect } = require('@playwright/test');

const VIEWPORTS = [
  { name: 'mobile-375x812', width: 375, height: 812 },
  { name: 'desktop-1280x800', width: 1280, height: 800 },
];

const REQUIRED_IDS = [
  'pdf-dropzone', 'input-pdf-file', 'textarea-contract-text', 'btn-mask-pii',
  'checkbox-pdp-consent', 'btn-run-teaser', 'btn-run-pro', 'teaser-result-card',
  'pro-result-card', 'paywall-card', 'input-license-code', 'btn-activate-license',
  'btn-buy-pro', 'license-quota-badge', 'privacy-ai-notice',
];

const MOCK_TEXT = 'Pasal 4 — Karyawan wajib membayar denda sebesar Rp 10.000.000 apabila keluar sebelum kontrak berakhir. Pasal 5 — ijazah ditahan perusahaan selama masa kontrak dua tahun.';

async function setupMocks(page) {
  await page.route('**/api/kt/preview-contract', (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({
      contractType: 'PKWT',
      safetyScore: 62,
      redFlagsPreview: ['Masa percobaan melebihi 3 bulan', 'Penalti keluar dini tidak proporsional', 'Ijazah ditahan perusahaan', 'Klausul ikatan dinas tidak jelas'],
    }),
  }));
  await page.route('**/api/kt/license-status*', (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ valid: true, quotaRemaining: 4 }),
  }));
  await page.route('**/api/kt/analyze-contract', (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ safetyScore: 41, summary: '4 klausul berisiko tinggi ditemukan.', remainingQuota: 4 }),
  }));
}

async function enableRun(page) {
  await page.fill('#textarea-contract-text', MOCK_TEXT);
  await page.check('#checkbox-pdp-consent');
  await expect(page.locator('#btn-run-teaser')).toBeEnabled();
  await expect(page.locator('#btn-run-pro')).toBeEnabled();
}

test.describe('KT-004 analyzer', () => {
  for (const vp of VIEWPORTS) {
    test.describe(`@${vp.name}`, () => {
      test.use({ viewport: { width: vp.width, height: vp.height } });

      test.beforeEach(async ({ page }) => {
        await setupMocks(page);
        await page.goto('/contract-analyzer.html', { waitUntil: 'load' });
        await page.evaluate(() => window.localStorage.removeItem('kt_license_code_v1'));
        await page.reload({ waitUntil: 'load' });
      });

      test('15 ID wajib hadir + label eksplisit', async ({ page }) => {
        for (const id of REQUIRED_IDS) {
          await expect(page.locator(`#${id}`), `#${id} harus ada`).toHaveCount(1);
        }
        for (const id of ['input-pdf-file', 'textarea-contract-text', 'input-license-code', 'checkbox-pdp-consent']) {
          const labelCount = await page.locator(`label[for="${id}"]`).count();
          expect(labelCount, `label[for=${id}] wajib ada`).toBeGreaterThan(0);
        }
        await expect(page.locator('#teaser-result-card')).toBeHidden();
        await expect(page.locator('#pro-result-card')).toBeHidden();
      });

      test('gate consent real-time: disabled → enabled', async ({ page }) => {
        await expect(page.locator('#btn-run-teaser')).toBeDisabled();
        await expect(page.locator('#btn-run-pro')).toBeDisabled();
        await page.fill('#textarea-contract-text', MOCK_TEXT);
        await expect(page.locator('#btn-run-teaser')).toBeDisabled(); // teks ok, consent belum
        await page.check('#checkbox-pdp-consent');
        await expect(page.locator('#btn-run-teaser')).toBeEnabled();
        await page.uncheck('#checkbox-pdp-consent');
        await expect(page.locator('#btn-run-teaser')).toBeDisabled();
      });

      test('#btn-mask-pii menyamarkan PII di textarea', async ({ page }) => {
        await page.fill('#textarea-contract-text', 'NIK 3204012509000001, email budi@mail.com, HP 081234567890');
        await page.click('#btn-mask-pii');
        const val = await page.locator('#textarea-contract-text').inputValue();
        expect(val).toContain('[NIK_DISAMARKAN]');
        expect(val).toContain('[EMAIL_DISAMARKAN]');
        expect(val).toContain('[HP_DISAMARKAN]');
        expect(val).not.toContain('3204012509000001');
      });

      test('runFreeTeaser mock: maksimal 3 poin di teaser-result-card', async ({ page }) => {
        await enableRun(page);
        await page.click('#btn-run-teaser');
        await expect(page.locator('#teaser-result-card')).toBeVisible();
        const items = page.locator('#teaser-result-card li');
        await expect(items).toHaveCount(3); // slice(0,3) walau mock kirim 4
        await expect(page.locator('#teaser-result-card')).toContainText('PKWT');
      });

      test('runProAnalysis tanpa lisensi → fokus #paywall-card', async ({ page }) => {
        await enableRun(page);
        await page.click('#btn-run-pro');
        await expect(page.locator('#pro-result-card')).toBeVisible();
        await expect(page.locator('#pro-result-card')).toContainText('KT-XXXX-XXXX');
        const focused = await page.evaluate(() => document.activeElement && document.activeElement.id);
        expect(focused).toBe('paywall-card');
      });

      test('lisensi valid tersimpan ke kt_license_code_v1, teks kontrak TIDAK', async ({ page }) => {
        await page.fill('#input-license-code', 'KT-AB12-CD34');
        await page.click('#btn-activate-license');
        await expect(page.locator('#license-quota-badge')).toContainText('KT-AB12-CD34');

        await enableRun(page);
        await page.click('#btn-run-pro');
        await expect(page.locator('#pro-result-card')).toBeVisible();

        const stored = await page.evaluate(() => window.localStorage.getItem('kt_license_code_v1'));
        expect(stored).toBe('KT-AB12-CD34');
        const all = await page.evaluate(() => JSON.stringify(window.localStorage));
        expect(all).not.toContain('Pasal 4'); // teks kontrak tidak boleh masuk storage
        expect(all).not.toContain('10.000.000');
      });

      test('MOBILE_375: overflow=no, wrap_rp=no (Rp 29.000 1 baris), tap >=44px', async ({ page }) => {
        const overflow = await page.evaluate(() => ({
          sw: document.documentElement.scrollWidth,
          cw: document.documentElement.clientWidth,
        }));
        expect(overflow.sw).toBeLessThanOrEqual(overflow.cw);

        const oneLine = await page.evaluate(() => {
          const el = document.querySelector('#paywall-card .money-value');
          const r = el.getBoundingClientRect();
          const fs = parseFloat(getComputedStyle(el).fontSize);
          return { h: r.height, max: fs * 1.6, text: el.textContent };
        });
        expect(oneLine.text).toContain('Rp\u00A029.000');
        expect(oneLine.h).toBeLessThanOrEqual(oneLine.max); // tidak wrap

        const bad = await page.evaluate(() => {
          return Array.from(document.querySelectorAll('button, input:not([type="file"]), textarea, select, .toggle-row'))
            .filter((el) => {
              const r = el.getBoundingClientRect();
              return r.height > 0 && (r.height < 44 || r.width < 44);
            })
            .map((el) => `${el.id || el.tagName} h=${Math.round(el.getBoundingClientRect().height)}`);
        });
        expect(bad, `tap target < 44px: ${bad.join(', ')}`).toEqual([]);
      });
    });
  }
});
