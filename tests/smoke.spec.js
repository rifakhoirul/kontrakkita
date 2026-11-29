// KT-001 Smoke test scaffold KontrakCVKita.
// Kriteria lulus (Next_Instruction KT-001):
//  - 5 halaman HTTP 200, 0 console.error, di viewport 375x812 & 1280x800
//  - scrollWidth <= clientWidth (zero horizontal overflow)
//  - ID wajib ada; .nav-link & button height >= 44px
//  - #privacy-local-notice (index) & #privacy-ai-notice (analyzer) terpisah
//  - .money-value tampil 1 baris
//  - Cache-bust ?v=1 pada CSS
const { test, expect } = require('@playwright/test');

const PAGES = [
  { file: 'index.html', mustHave: ['#app-header', '#nav-checker', '#nav-analyzer', '#main-container', '#privacy-local-notice'] },
  { file: 'contract-analyzer.html', mustHave: ['#app-header', '#nav-checker', '#nav-analyzer', '#main-container', '#privacy-ai-notice'] },
  { file: 'privacy.html', mustHave: ['#app-header', '#main-container'] },
  { file: 'terms.html', mustHave: ['#app-header', '#main-container'] },
  { file: 'disclaimer.html', mustHave: ['#app-header', '#main-container'] },
];

const VIEWPORTS = [
  { name: 'mobile-375x812', width: 375, height: 812 },
  { name: 'desktop-1280x800', width: 1280, height: 800 },
];

test.describe('KT-001 scaffold smoke', () => {
  for (const vp of VIEWPORTS) {
    test.describe(`@${vp.name}`, () => {
      test.use({ viewport: { width: vp.width, height: vp.height } });

      for (const p of PAGES) {
        test(`${p.file}: HTTP 200, 0 console error, tanpa overflow`, async ({ page }) => {
          const consoleErrors = [];
          page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
          page.on('pageerror', (err) => consoleErrors.push(String(err)));

          const resp = await page.goto(`/${p.file}`, { waitUntil: 'load' });
          expect(resp.status()).toBe(200);

          for (const sel of p.mustHave) {
            await expect(page.locator(sel)).toBeVisible();
          }

          const lang = await page.getAttribute('html', 'lang');
          expect(lang).toBe('id');
          const charset = await page.getAttribute('meta[charset]', 'charset');
          expect(charset.toLowerCase()).toBe('utf-8');

          // Zero horizontal overflow
          const overflow = await page.evaluate(() => ({
            sw: document.documentElement.scrollWidth,
            cw: document.documentElement.clientWidth,
          }));
          expect(overflow.sw, `scrollWidth ${overflow.sw} > clientWidth ${overflow.cw} di ${vp.name}`).toBeLessThanOrEqual(overflow.cw);

          // 0 console error
          expect(consoleErrors, `console error di ${p.file}: ${consoleErrors.join(' | ')}`).toEqual([]);
        });
      }

      test('tap target: nav-link & button tinggi >= 44px', async ({ page }) => {
        await page.goto('/index.html', { waitUntil: 'load' });
        for (const sel of ['a.nav-link', '#main-container button', '.mode-switcher button']) {
          const boxes = await page.locator(sel).all();
          expect(boxes.length, `tidak ada elemen ${sel}`).toBeGreaterThan(0);
          for (let i = 0; i < boxes.length; i++) {
            const box = await boxes[i].boundingBox();
            expect(box.height, `${sel}[${i}] tinggi ${box.height}px < 44px`).toBeGreaterThanOrEqual(44);
          }
        }
      });

      test('notice privasi lokal (index) terpisah dari AI notice (analyzer)', async ({ page }) => {
        await page.goto('/index.html', { waitUntil: 'load' });
        const localText = await page.locator('#privacy-local-notice').innerText();
        expect(localText).toContain('Browser');
        await page.goto('/contract-analyzer.html', { waitUntil: 'load' });
        const aiText = await page.locator('#privacy-ai-notice').innerText();
        expect(aiText).toContain('AI');
        expect(aiText).not.toContain('100% Diproses di Browser Anda.');
      });
    });
  }

  test('money-value tampil 1 baris di terms.html (375px)', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/terms.html', { waitUntil: 'load' });
    const items = await page.locator('.money-value').all();
    expect(items.length).toBeGreaterThan(0);
    for (let i = 0; i < items.length; i++) {
      const oneLine = await items[i].evaluate((el) => {
        const r = el.getBoundingClientRect();
        const fs = parseFloat(getComputedStyle(el).fontSize);
        return r.height <= fs * 1.6;
      });
      expect(oneLine, `.money-value[${i}] wrap lebih dari 1 baris`).toBe(true);
    }
  });

  test('cache-bust ?v=4 pada css/styles.css semua halaman', async ({ page }) => {
    for (const p of PAGES) {
      await page.goto(`/${p.file}`, { waitUntil: 'load' });
      const href = await page.locator('link[rel="stylesheet"][href*="css/styles.css"]').getAttribute('href');
      expect(href, `cache-bust di ${p.file}`).toContain('?v=4');
    }
  });
});
