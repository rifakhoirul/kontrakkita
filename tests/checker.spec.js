// KT-003 — Playwright E2E Risk Checker UI (js/app.js + index.html).
// Kriteria (Next_Instruction KT-003):
//  (a) PKWT: probation on + ijazah ditahan → badge BERISIKO_TINGGI + red flag HIGH terlihat
//  (b) mode PKWTT: #group-pkwt-fields hidden; probation 4 bulan → PKWTT_PROBATION_OVER_3M terlihat
//  (c) nominal ekstrem Rp 600.000.000 di .money-value → 0 horizontal overflow, tidak wrap
//  (d) seluruh elemen interaktif (button/input/select/.toggle-row) tinggi >= 44px
//  (e) localStorage kt_last_check_v1: state pulih setelah reload
//  (f) tombol copy & reset berfungsi (feedback salin; form kembali default & storage terhapus)
const { test, expect } = require('@playwright/test');

const VIEWPORTS = [
  { name: 'mobile-375x812', width: 375, height: 812 },
  { name: 'desktop-1280x800', width: 1280, height: 800 },
];

async function fillNum(page, id, value) {
  await page.fill(`#${id}`, String(value));
}

test.describe('KT-003 risk checker', () => {
  for (const vp of VIEWPORTS) {
    test.describe(`@${vp.name}`, () => {
      test.use({ viewport: { width: vp.width, height: vp.height } });

      test.beforeEach(async ({ page }) => {
        await page.goto('/index.html', { waitUntil: 'load' });
        await page.evaluate(() => window.localStorage.removeItem('kt_last_check_v1'));
        await page.reload({ waitUntil: 'load' });
      });

      test('(a) PKWT probation+ijazah → BERISIKO_TINGGI + red flag HIGH', async ({ page }) => {
        await fillNum(page, 'input-base-salary', 5000000);
        await fillNum(page, 'input-fixed-allowance', 500000);
        await fillNum(page, 'input-contract-months', 12);
        await fillNum(page, 'input-remaining-months', 8);
        await page.check('#toggle-probation');
        await expect(page.locator('#field-probation-months')).toBeVisible();
        await fillNum(page, 'input-probation-months', 3);
        await page.check('#toggle-diploma-retention');

        await expect(page.locator('#result-risk-badge')).toHaveText('BERISIKO TINGGI');
        const items = page.locator('#result-redflag-list .redflag-item');
        await expect(items).not.toHaveCount(0);
        await expect(page.locator('#result-redflag-list .pill-HIGH').first()).toContainText('HIGH');
        await expect(page.locator('#result-redflag-list')).toContainText('Masa percobaan');
        await expect(page.locator('#result-redflag-list')).toContainText('ijazah');
      });

      test('(b) Mode PKWTT: group PKWT hidden, probation >3 bulan terdeteksi', async ({ page }) => {
        await page.click('#mode-pkwtt');
        await expect(page.locator('#group-pkwt-fields')).toBeHidden();

        await fillNum(page, 'input-base-salary', 5000000);
        await page.check('#toggle-probation');
        await fillNum(page, 'input-probation-months', 4);
        await expect(page.locator('#result-redflag-list')).toContainText('Masa percobaan PKWTT lebih dari 3 bulan');

        await page.click('#mode-pkwt');
        await expect(page.locator('#group-pkwt-fields')).toBeVisible();
      });

      test('(c) Nominal ekstrem Rp 600.000.000: tanpa overflow, tidak wrap', async ({ page }) => {
        await fillNum(page, 'input-base-salary', 50000000);
        await fillNum(page, 'input-fixed-allowance', 0);
        await page.click('#mode-pkwtt');
        await fillNum(page, 'input-stated-penalty', 600000000);

        const values = page.locator('#result-financial-breakdown .money-value');
        await expect(values).not.toHaveCount(0);
        await expect(page.locator('#result-financial-breakdown')).toContainText('Rp 600.000.000');

        const overflow = await page.evaluate(() => ({
          sw: document.documentElement.scrollWidth,
          cw: document.documentElement.clientWidth,
        }));
        expect(overflow.sw, `scrollWidth ${overflow.sw} > clientWidth ${overflow.cw}`).toBeLessThanOrEqual(overflow.cw);

        const oneLine = await page.evaluate(() => {
          return Array.from(document.querySelectorAll('.money-value')).every((el) => {
            const r = el.getBoundingClientRect();
            const fs = parseFloat(getComputedStyle(el).fontSize);
            return r.height <= fs * 1.6;
          });
        });
        expect(oneLine, 'ada .money-value yang wrap > 1 baris').toBe(true);
      });

      test('(d) Semua elemen interaktif tinggi >= 44px', async ({ page }) => {
        const bad = await page.evaluate(() => {
          const sels = 'button, input:not([type="checkbox"]), select, .toggle-row, .mode-switcher button, #main-container button';
          return Array.from(document.querySelectorAll(sels))
            .filter((el) => {
              const r = el.getBoundingClientRect();
              return r.height > 0 && (r.height < 44 || r.width < 44);
            })
            .map((el) => `${el.id || el.className} h=${Math.round(el.getBoundingClientRect().height)}`);
        });
        expect(bad, `tap target < 44px: ${bad.join(', ')}`).toEqual([]);
      });

      test('(e) localStorage kt_last_check_v1 pulih setelah reload', async ({ page }) => {
        await fillNum(page, 'input-base-salary', 7500000);
        await fillNum(page, 'input-remaining-months', 10);
        await page.check('#toggle-diploma-retention');

        await page.reload({ waitUntil: 'load' });
        await expect(page.locator('#input-base-salary')).toHaveValue('7500000');
        await expect(page.locator('#input-remaining-months')).toHaveValue('10');
        await expect(page.locator('#toggle-diploma-retention')).toBeChecked();
        await expect(page.locator('#result-redflag-list')).toContainText('ijazah');
      });

      test('(f) Copy & Reset berfungsi', async ({ page }) => {
        await fillNum(page, 'input-base-salary', 5000000);

        const copied = page.evaluate(() => {
          const orig = navigator.clipboard.writeText;
          return new Promise((resolve) => {
            navigator.clipboard.writeText = (t) => { resolve(t); return Promise.resolve(); };
          });
        });
        await page.click('#btn-copy-summary');
        const text = await copied;
        expect(text).toContain('Paparan finansial maksimum');
        await expect(page.locator('#btn-copy-summary')).toContainText('Tersalin');

        await page.click('#btn-reset-form');
        await expect(page.locator('#input-base-salary')).toHaveValue('');
        await expect(page.locator('#mode-pkwt')).toHaveClass(/active/);
        const stored = await page.evaluate(() => window.localStorage.getItem('kt_last_check_v1'));
        expect(stored).toBeNull();
      });
    });
  }
});
