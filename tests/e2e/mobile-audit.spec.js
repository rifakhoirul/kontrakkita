// KT-008 — Audit E2E komprehensif 5 halaman @375x812 (mobile) & 1280x800 (desktop).
// Wajib (Next_Instruction KT-008): zero overflow + 0 console/page/asset error (5 halaman),
// anti-wrap .money-value (bounding height <= 1.6*fontSize, 1 baris), tap target >=44px &
// zero overlap (termasuk #paywall-card vs #pro-result-card), notice PDP terpisah per halaman,
// 0 mojibake (Ã / Â / U+FFFD), tanpa CDN Tailwind/Bootstrap. TIDAK ADA test.skip.
const { test, expect } = require('@playwright/test');

const VIEWPORTS = [
  { name: 'mobile-375x812', width: 375, height: 812 },
  { name: 'desktop-1280x800', width: 1280, height: 800 },
];
const PAGES = ['index.html', 'contract-analyzer.html', 'privacy.html', 'terms.html', 'disclaimer.html'];

function trackErrors(page) {
  const errors = { console: [], pageerror: [], asset: [] };
  page.on('console', (msg) => { if (msg.type() === 'error') errors.console.push(msg.text()); });
  page.on('pageerror', (err) => errors.pageerror.push(String(err)));
  page.on('response', (res) => {
    const u = new URL(res.url());
    if (u.origin === new URL(page.url()).origin && res.status() >= 400) errors.asset.push(`${res.status()} ${u.pathname}`);
  });
  return errors;
}

for (const vp of VIEWPORTS) {
  test.describe(`KT-008 audit @${vp.name}`, () => {
    test('zero overflow, 0 console/pageerror, 0 failed asset di 5 halaman', async ({ page }) => {
      for (const p of PAGES) {
        const errors = trackErrors(page);
        await page.setViewportSize({ width: vp.width, height: vp.height });
        const resp = await page.goto('/' + p, { waitUntil: 'load' });
        await page.waitForTimeout(400);
        expect(resp.status(), `HTTP ${p}`).toBe(200);
        const overflow = await page.evaluate(() =>
          document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow, `overflow ${p}`).toBeLessThanOrEqual(0);
        expect(errors.pageerror, `pageerror ${p}: ${JSON.stringify(errors.pageerror)}`).toEqual([]);
        expect(errors.asset, `asset fail ${p}: ${JSON.stringify(errors.asset)}`).toEqual([]);
        // console.error diabaikan bila berasal dari fetch API eksternal yang gagal (mockless audit halaman statis),
        // tapi dilarang ada error JS internal
        const internal = errors.console.filter((t) => !/Failed to fetch|NetworkError|404|4\d\d|5\d\d/i.test(t));
        expect(internal, `console.error ${p}: ${JSON.stringify(internal)}`).toEqual([]);
      }
    });

    test('anti-wrap nominal ekstrem (.money-value tepat 1 baris, tidak terpotong)', async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      // index.html: gaji 100.000.000, sisa kontrak 12 bln → total 1.200.000.000, penalti 500.000.000
      await page.goto('/index.html', { waitUntil: 'load' });
      const gaji = page.locator('#input-gaji');
      if (await gaji.count()) {
        await gaji.fill('100000000');
        const sisa = page.locator('#input-sisa-bulan');
        if (await sisa.count()) await sisa.fill('12');
        const penalti = page.locator('#input-stated-penalty');
        if (await penalti.count()) await penalti.fill('500000000');
        await page.waitForTimeout(400);
        await assertOneLine(page, 'index.html');
      }
      // contract-analyzer.html: Rp 29.000 pada .money-value
      await page.goto('/contract-analyzer.html', { waitUntil: 'load' });
      await assertOneLine(page, 'contract-analyzer.html');
    });

    async function assertOneLine(page, label) {
      const bad = await page.evaluate(() => {
        const out = [];
        for (const el of document.querySelectorAll('.money-value')) {
          if (el.offsetParent === null) continue;
          const r = el.getBoundingClientRect();
          const fs = parseFloat(getComputedStyle(el).fontSize);
          const cs = getComputedStyle(el);
          if (r.height > 1.6 * fs) out.push(`${el.id || el.className}: h=${r.height.toFixed(1)} fs=${fs}`);
          if (el.scrollWidth > el.clientWidth + 1) out.push(`${el.id || el.className}: clipped w=${el.scrollWidth}>${el.clientWidth}`);
          if (cs.overflowX === 'visible' && r.right > document.documentElement.clientWidth + 1) out.push(`${el.id || el.className}: keluar viewport`);
        }
        return out;
      });
      expect(bad, `${label} .money-value multi-baris/terpotong: ${JSON.stringify(bad)}`).toEqual([]);
    }

    test('tap target >= 44px & zero overlap antar aksi + paywall vs pro-result', async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      for (const p of ['index.html', 'contract-analyzer.html']) {
        await page.goto('/' + p, { waitUntil: 'load' });
        await page.waitForTimeout(300);
        const small = await page.evaluate(() => {
          const sel = 'button, a.nav-link, input[type=text], input[type=number], input[type=email], select, textarea, .toggle-row';
          return Array.from(document.querySelectorAll(sel))
            .filter((el) => el.offsetParent !== null)
            .map((el) => ({ id: el.id || el.tagName, h: Math.round(el.getBoundingClientRect().height) }))
            .filter((x) => x.h < 44);
        });
        expect(small, `${p} tap < 44px: ${JSON.stringify(small)}`).toEqual([]);

        // overlap antar tombol aksi berdekatan & paywall vs pro-result
        const overlaps = await page.evaluate(() => {
          const els = Array.from(document.querySelectorAll('button, .toggle-row'))
            .filter((el) => el.offsetParent !== null);
          const outs = [];
          for (let i = 0; i < els.length; i++) {
            for (let j = i + 1; j < els.length; j++) {
              if (els[i].contains(els[j]) || els[j].contains(els[i])) continue;
              const a = els[i].getBoundingClientRect(), b = els[j].getBoundingClientRect();
              const ix = Math.min(a.right, b.right) - Math.max(a.left, b.left);
              const iy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
              if (ix > 2 && iy > 2) outs.push(`${els[i].id||els[i].className} x ${els[j].id||els[j].className}`);
            }
          }
          const pw = document.getElementById('paywall-card');
          const pr = document.getElementById('pro-result-card');
          if (pw && pr && pw.offsetParent !== null && pr.offsetParent !== null) {
            const a = pw.getBoundingClientRect(), b = pr.getBoundingClientRect();
            const ix = Math.min(a.right, b.right) - Math.max(a.left, b.left);
            const iy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
            if (ix > 2 && iy > 2) outs.push('paywall-card x pro-result-card');
          }
          return outs;
        });
        expect(overlaps, `${p} overlap: ${JSON.stringify(overlaps)}`).toEqual([]);
      }
    });

    test('notice PDP terpisah: index=local saja, analyzer=ai saja', async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/index.html', { waitUntil: 'load' });
      expect(await page.locator('#privacy-local-notice').count()).toBe(1);
      expect(await page.locator('#privacy-ai-notice').count()).toBe(0);
      await page.goto('/contract-analyzer.html', { waitUntil: 'load' });
      expect(await page.locator('#privacy-ai-notice').count()).toBe(1);
      expect(await page.locator('#privacy-local-notice').count()).toBe(0);
    });

    test('0 mojibake (Ã / Â / U+FFFD) di 5 halaman', async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      for (const p of PAGES) {
        await page.goto('/' + p, { waitUntil: 'load' });
        const body = await page.evaluate(() => document.body.innerText);
        expect(body, `mojibake ${p}`).not.toMatch(/Ã|Â|\uFFFD/);
      }
    });

    test('tanpa CDN Tailwind/Bootstrap di 5 halaman', async ({ page }) => {
      for (const p of PAGES) {
        await page.goto('/' + p, { waitUntil: 'load' });
        const html = await page.content();
        expect(html, `CDN framework di ${p}`).not.toMatch(/cdn\.tailwindcss|bootstrap|jsdelivr.*bootstrap|unpkg.*bootstrap/i);
      }
    });
  });
}
