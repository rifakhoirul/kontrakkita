// KT-007 — Playwright E2E Paywall & License Activation UX (js/analyzer.js + contract-analyzer.html).
// Kriteria (Next_Instruction KT-007):
//  (a) alur lengkap teaser → checkout (Snap, email required) → activate → runProAnalysis kuota 4 → render penuh
//  (b) #btn-buy-pro tidak crash saat server unavailable (pesan ramah)
//  (c) #btn-print-report & tombol Salin Skrip terlihat & fungsional
//  (d) seluruh elemen interaktif tinggi >= 44px (mobile)
//  (e) 0 horizontal overflow, 0 overlap antar card di 375x812
//  (f) localStorage: HANYA kt_license_code_v1 (TANPA teks kontrak)
const { test, expect } = require('@playwright/test');

const VIEWPORTS = [
  { name: 'mobile-375x812', width: 375, height: 812 },
  { name: 'desktop-1280x800', width: 1280, height: 800 },
];

const CONTRACT_TEXT = `PERJANJIAN KERJA WAKTU TERTENTU. Pasal 5: Karyawan yang mengundurkan diri
sebelum kontrak berakhir wajib membayar denda sebesar tiga kali gaji bulanan.
Pasal 8: Perusahaan berhak menahan ijazah karyawan selama masa kontrak.
Pasal 12: Masa percobaan selama lima bulan berlaku untuk karyawan PKWT ini.`;

async function setupPage(page, vp) {
  await page.setViewportSize({ width: vp.width, height: vp.height });
  await page.goto('/contract-analyzer.html', { waitUntil: 'load' });
  await page.evaluate(() => window.localStorage.clear());
  await page.reload({ waitUntil: 'load' });
}

async function fillAndConsent(page) {
  await page.fill('#textarea-contract-text', CONTRACT_TEXT);
  await page.check('#checkbox-pdp-consent');
}

async function mockApis(page) {
  // Teaser preview
  await page.route('**/api/kt/preview-contract', (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ contractType: 'PKWT', redFlagsPreview: ['Denda 3x gaji', 'Ijazah ditahan', 'Percobaan 5 bulan'] }),
  }));
  // Checkout → Snap token
  await page.route('**/api/kt/checkout', (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ token: 'SNAP-TEST-TOKEN' }),
  }));
  // License status → valid, sisa 4
  await page.route('**/api/kt/license-status*', (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ valid: true, quotaRemaining: 4 }),
  }));
  // Analisis Pro penuh
  await page.route('**/api/kt/analyze-contract', (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({
      quotaRemaining: 4,
      analysis: {
        contractType: 'PKWT 12 bulan',
        safetyScore: 65,
        riskLevel: 'SEDANG',
        summary: 'Terdapat klausul penalti yang melebihi batas PP 35/2021.',
        redFlags: [
          { title: 'Denda pengunduran diri 3x gaji', explanation: 'Melebihi batas maksimal 1x gaji (PP 35/2021 Pasal 15).', legalBasis: 'PP 35/2021' },
          { title: 'Penahanan ijazah', explanation: 'Dilarang berdasarkan UU 13/2003 Pasal 66.', legalBasis: 'UU 13/2003' },
        ],
        hrScripts: [
          { title: 'Skrip 1 — Penalti', text: 'Mohon revisi Pasal 5 perihal denda tiga kali gaji menjadi sesuai PP 35/2021 Pasal 15.' },
          { title: 'Skrip 2 — Ijazah', text: 'Mohon menghapus klausul penahanan ijazah pada Pasal 8 sesuai UU 13/2003 Pasal 66.' },
        ],
      },
    }),
  }));
}

test.describe('KT-007 paywall & license UX', () => {
  for (const vp of VIEWPORTS) {
    test.describe(`@${vp.name}`, () => {
      test.beforeEach(async ({ page }) => {
        await mockApis(page);
        await setupPage(page, vp);
      });

      test('(a) alur lengkap: teaser → checkout → activate → pro (kuota 4 → render penuh)', async ({ page }) => {
        await fillAndConsent(page);

        // Teaser
        await page.click('#btn-run-teaser');
        await expect(page.locator('#teaser-result-card')).toBeVisible();
        await expect(page.locator('#teaser-result-body')).toContainText('Denda 3x gaji');
        const evs1 = await page.evaluate(() => window.__ktEvents.map((e) => e.event));
        expect(evs1).toContain('teaser_started');

        // Checkout: email wajib
        await page.click('#btn-buy-pro');
        await expect(page.locator('#license-quota-badge')).toContainText('email');
        await page.fill('#input-buyer-email', 'kandidat@cvkita.id');
        await page.click('#btn-buy-pro');
        const evs2 = await page.evaluate(() => window.__ktEvents.map((e) => e.event));
        expect(evs2).toContain('checkout_clicked');

        // Activate lisensi
        await page.fill('#input-license-code', 'KT-AB12-CD34');
        await page.click('#btn-activate-license');
        await expect(page.locator('#license-quota-badge')).toContainText('Sisa kuota Pro: 4');
        const evs3 = await page.evaluate(() => window.__ktEvents.map((e) => e.event));
        expect(evs3).toContain('license_activated');

        // Analisis Pro penuh + render laporan
        await page.click('#btn-run-pro');
        await expect(page.locator('#pro-result-card')).toBeVisible();
        await expect(page.locator('#pro-result-body')).toContainText('Skor keamanan');
        await expect(page.locator('#pro-result-body')).toContainText('Red Flag Klausul');
        await expect(page.locator('#pro-result-body')).toContainText('Denda pengunduran diri 3x gaji');
        await expect(page.locator('#pro-result-body')).toContainText('PP 35/2021');
        await expect(page.locator('#pro-result-body')).toContainText('Skrip Revisi siap kirim ke HR');
        await expect(page.locator('#license-quota-badge')).toContainText('Sisa kuota Pro: 4');

        // Privacy: localStorage hanya berisi kode lisensi, TANPA teks kontrak
        const ls = await page.evaluate(() => ({ ...window.localStorage }));
        const keys = Object.keys(ls);
        expect(keys).toEqual(['kt_license_code_v1']);
        expect(JSON.stringify(ls)).not.toContain('PERJANJIAN KERJA');
        expect(JSON.stringify(ls)).not.toContain('denda sebesar tiga kali');

        // Tidak ada teks kontrak tercatat di event analytics
        const evDump = JSON.stringify(await page.evaluate(() => window.__ktEvents));
        expect(evDump).not.toContain('PERJANJIAN');
        expect(evDump).not.toContain('Pasal');
      });

      test('(b) #btn-buy-pro tanpa email → pesan ramah, tanpa crash', async ({ page }) => {
        await page.click('#btn-buy-pro');
        await expect(page.locator('#license-quota-badge')).toBeVisible();
        await expect(page.locator('#license-quota-badge')).toContainText('email');
      });

      test('(b2) checkout server error → pesan ramah, halaman tetap responsif', async ({ page }) => {
        await page.route('**/api/kt/checkout', (route) => route.abort('connectionrefused'));
        await page.fill('#input-buyer-email', 'kandidat@cvkita.id');
        await page.click('#btn-buy-pro');
        await expect(page.locator('#license-quota-badge')).toContainText('Coba lagi nanti');
      });

      test('(c) tombol Salin Skrip & Cetak Laporan terlihat & berfungsi', async ({ page }) => {
        await page.evaluate(() => {
          window.navigator.clipboard.writeText = async () => {};
        });
        await fillAndConsent(page);
        // Aktivasi lisensi dulu agar gate Pro terbuka
        await page.fill('#input-license-code', 'KT-AB12-CD34');
        await page.click('#btn-activate-license');
        await page.click('#btn-run-pro');
        await expect(page.locator('#pro-result-card')).toBeVisible();
        const copyBtn = page.locator('.btn-copy-script').first();
        await expect(copyBtn).toBeVisible();
        await copyBtn.click();
        await expect(copyBtn).toContainText('Tersalin');
        await page.click('#btn-print-report');
        await expect(page.locator('#btn-print-report')).toBeVisible();
      });

      test('(d) semua elemen interaktif tinggi >= 44px (mobile)', async ({ page }) => {
        if (vp.name !== 'mobile-375x812') return;
        await fillAndConsent(page);
        await page.click('#btn-run-pro');
        const tooSmall = await page.evaluate(() => {
          const sel = 'button, input, select, a[href], .btn-copy-script';
          return Array.from(document.querySelectorAll(sel))
            .filter((el) => el.offsetParent !== null)
            .map((el) => ({ id: el.id || el.className, h: el.getBoundingClientRect().height }))
            .filter((x) => x.h < 44);
        });
        expect(tooSmall, `elemen < 44px: ${JSON.stringify(tooSmall)}`).toEqual([]);
      });

      test('(e) 0 horizontal overflow & 0 overlap antar card', async ({ page }) => {
        await fillAndConsent(page);
        await page.click('#btn-run-pro');
        await page.click('#btn-run-teaser');
        await expect(page.locator('#pro-result-card')).toBeVisible();

        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow, 'horizontal overflow').toBeLessThanOrEqual(0);

        const overlap = await page.evaluate(() => {
          const cards = Array.from(document.querySelectorAll('.card, .result-card'))
            .filter((el) => el.offsetParent !== null);
          const contains = (a, b) => a.contains(b) || b.contains(a);
          const rects = cards.map((el) => ({ el, r: el.getBoundingClientRect() }));
          for (let i = 0; i < rects.length; i++) {
            for (let j = i + 1; j < rects.length; j++) {
              if (contains(rects[i].el, rects[j].el)) continue; // nesting sah
              const a = rects[i].r, b = rects[j].r;
              const ix = Math.min(a.right, b.right) - Math.max(a.left, b.left);
              const iy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
              if (ix > 2 && iy > 2) return true;
            }
          }
          return false;
        });
        expect(overlap, 'card saling menimpa').toBe(false);
      });

      test('(f) lisensi tersimpan dipulihkan + sinkron kuota setelah reload', async ({ page }) => {
        await page.fill('#input-license-code', 'KT-ZZ99-YY88');
        await page.click('#btn-activate-license');
        await expect(page.locator('#license-quota-badge')).toContainText('Sisa kuota Pro: 4');
        await page.reload({ waitUntil: 'load' });
        await expect(page.locator('#input-license-code')).toHaveValue('KT-ZZ99-YY88');
        await expect(page.locator('#license-quota-badge')).toContainText('Sisa kuota Pro: 4');
      });
    });
  }
});
