// KT-009 — Smoke test PRODUKSI live (0 KV write): 5 halaman https://kontrak.cvkita.id
// @375x812 + verifikasi https://api.cvkita.id/api/kt/* (semua request read-only / ditolak,
// tidak ada yang menyentuh KV). Semua URL absolut — tidak bergantung baseURL lokal.
const { test, expect } = require('@playwright/test');

const BASE = 'https://kontrak.cvkita.id';
const API = 'https://api.cvkita.id';
const PAGES = ['index.html', 'contract-analyzer.html', 'privacy.html', 'terms.html', 'disclaimer.html'];
const VERSIONS = { css: 'styles.css?v=4', app: 'app.js?v=2', analyzer: 'analyzer.js?v=2', engine: 'kontrak-engine.js?v=1' };

test.describe('KT-009 prod smoke @375x812', () => {
  test('5 halaman live: HTTP 200, 0 console.error, 0 pageerror, no overflow', async ({ page }) => {
    for (const p of PAGES) {
      const errs = [];
      page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
      page.on('pageerror', (e) => errs.push(String(e)));
      const resp = await page.goto(`${BASE}/${p}`, { waitUntil: 'load' });
      await page.waitForTimeout(400);
      expect(resp.status(), `HTTP ${p}`).toBe(200);
      expect(errs.filter((t) => !/Failed to fetch|NetworkError|4\d\d|5\d\d/i.test(t)),
        `errors ${p}`).toEqual([]);
      const ov = await page.evaluate(() =>
        document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(ov, `overflow ${p}`).toBeLessThanOrEqual(0);
    }
  });

  test('aset cache-bust terbaru di 5 halaman live', async ({ page }) => {
    for (const p of PAGES) {
      await page.goto(`${BASE}/${p}`, { waitUntil: 'load' });
      const html = await page.content();
      expect(html, `css ${p}`).toContain(VERSIONS.css);
      if (p === 'index.html') expect(html).toContain(VERSIONS.app);
      if (p === 'index.html') expect(html).toContain(VERSIONS.engine);
      if (p === 'contract-analyzer.html') expect(html).toContain(VERSIONS.analyzer);
    }
  });

  test('.money-value live (index & analyzer) tepat 1 baris', async ({ page }) => {
    for (const p of ['index.html', 'contract-analyzer.html']) {
      await page.goto(`${BASE}/${p}`, { waitUntil: 'load' });
      await page.waitForTimeout(400);
      const bad = await page.evaluate(() => {
        const out = [];
        for (const el of document.querySelectorAll('.money-value')) {
          if (el.offsetParent === null) continue;
          const r = el.getBoundingClientRect();
          const fs = parseFloat(getComputedStyle(el).fontSize);
          if (r.height > 1.6 * fs) out.push(`${el.id || el.className}: h=${r.height.toFixed(1)} fs=${fs}`);
        }
        return out;
      });
      expect(bad, `${p} .money-value multi-baris: ${JSON.stringify(bad)}`).toEqual([]);
    }
  });

  test('live API #1 (0 KV write): OPTIONS -> 204 ACAO + preview pendek -> 400', async ({ request }) => {
    const opt = await request.fetch(`${API}/api/kt/preview-contract`, {
      method: 'OPTIONS',
      headers: { Origin: BASE, 'Access-Control-Request-Method': 'POST' },
    });
    expect(opt.status()).toBe(204);
    expect(opt.headers()['access-control-allow-origin']).toBe(BASE);
    const prev = await request.post(`${API}/api/kt/preview-contract`, { data: { text: 'pendek' } });
    expect(prev.status()).toBe(400);
    expect((await prev.json()).ok).toBe(false);
  });

  test('live API #2 (0 KV write): license-status -> 404 JSON + checkout email invalid -> 400', async ({ request }) => {
    const lic = await request.get(`${API}/api/kt/license-status?code=KT-TEST-0000`);
    expect(lic.status()).toBe(404);
    expect(await lic.json()).toMatchObject({ ok: false, valid: false });
    const chk = await request.post(`${API}/api/kt/checkout`, { data: { email: 'invalid' } });
    expect(chk.status()).toBe(400);
    expect((await chk.json()).ok).toBe(false);
  });

  test('live API #3 (0 KV write): webhook signature invalid -> 403 + regresi /api/ps -> 404', async ({ request }) => {
    const wh = await request.post(`${API}/api/kt/midtrans-webhook`, {
      data: {
        signature_key: 'bad',
        order_id: 'KTORD-20261129-TEST',
        status_code: '200',
        gross_amount: '29000.00',
        transaction_status: 'settlement',
      },
    });
    expect(wh.status()).toBe(403);
    expect((await wh.json()).ok).toBe(false);
    const ps = await request.get(`${API}/api/ps/license-status?code=PS-TEST-0000`);
    expect(ps.status()).toBe(404);
    expect(await ps.json()).toMatchObject({ ok: false, valid: false });
  });
});
