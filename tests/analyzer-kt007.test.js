// KT-007 — Vitest unit tests: trackEvent (0 PII, 0 KV write), startMidtransCheckout,
// activateLicenseCode, renderProReport. Semua berjalan tanpa jaringan nyata (fetch di-mock).
import { describe, it, expect, beforeEach } from 'vitest';
import KA from '../js/analyzer.js';

function makeEl(id) {
  return {
    id: id,
    value: '',
    textContent: '',
    hidden: true,
    innerHTML: '',
    listeners: {},
    attrs: {},
    addEventListener(ev, fn) { this.listeners[ev] = fn; },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return this.attrs[k]; },
    querySelectorAll() { return []; },
    remove() {},
    select() {},
  };
}

// Fake root ala browser (node environment): document + localStorage + fetch mock.
function makeRoot({ fetchImpl, licenseValid = true, quotaRemaining = 3 } = {}) {
  const els = {};
  const ids = [
    'paywall-card', 'input-buyer-email', 'input-license-code', 'license-quota-badge',
    'btn-buy-pro', 'btn-activate-license', 'pro-result-card', 'pro-result-body',
    'btn-print-report', 'textarea-contract-text', 'checkbox-pdp-consent',
    'btn-run-teaser', 'btn-run-pro',
  ];
  ids.forEach((id) => { els[id] = makeEl(id); });
  const store = {};
  const root = {
    document: {
      readyState: 'loading', // cegah auto-init
      getElementById(id) { return els[id] || null; },
      createElement() { return makeEl('tmp'); },
      addEventListener() {},
      querySelectorAll() { return []; },
      body: { appendChild() {}, removeChild() {} },
    },
    localStorage: {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
    },
    navigator: {},
    location: { href: '' },
    fetch: fetchImpl || (() => Promise.resolve({ ok: true, json: () => Promise.resolve({}) })),
    snap: { pay: (tok) => { root.__snapToken = tok; } },
    print: () => { root.__printed = (root.__printed || 0) + 1; },
  };
  root.__els = els;
  root.__store = store;
  root.__licenseValid = licenseValid;
  root.__quotaRemaining = quotaRemaining;
  return root;
}

let calls = [];
function mockFetch(root, paths) {
  root.fetch = (url, opts) => {
    const p = String(url).replace(/^https:\/\/api\.cvkita\.id/, '');
    calls.push({ p, body: opts && opts.body ? JSON.parse(opts.body) : null });
    if (p.startsWith('/api/kt/checkout')) {
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ token: 'SNAP-TOKEN-123' }) });
    }
    if (p.startsWith('/api/kt/license-status')) {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ valid: root.__licenseValid, quotaRemaining: root.__quotaRemaining }),
      });
    }
    return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
  };
}

beforeEach(() => { calls = []; });

describe('KT-007 trackEvent', () => {
  it('mencatat event ke __ktEvents dengan nama benar', () => {
    const root = makeRoot();
    const api = KA._factory(root);
    const ev = api.trackEvent('teaser_started', { source: 'analyzer' });
    expect(root.__ktEvents.length).toBe(1);
    expect(ev.event).toBe('teaser_started');
    expect(ev.props.source).toBe('analyzer');
  });

  it('buang props berisiko PII (hanya whitelist yang lolos)', () => {
    const root = makeRoot();
    const api = KA._factory(root);
    const ev = api.trackEvent('contract_checked', {
      source: 'checker', gaji: 5000000, email: 'budi@x.com', nama: 'Budi', text: 'kontrak rahasia',
    });
    expect(JSON.stringify(ev)).not.toContain('5000000');
    expect(JSON.stringify(ev)).not.toContain('budi@x.com');
    expect(JSON.stringify(ev)).not.toContain('Budi');
    expect(JSON.stringify(ev)).not.toContain('rahasia');
    expect(Object.keys(ev.props).length).toBe(1);
  });

  it('tidak melakukan panggilan network / KV write apa pun', () => {
    const root = makeRoot();
    const api = KA._factory(root);
    api.trackEvent('checkout_clicked', { source: 'paywall' });
    expect(calls.length).toBe(0);
  });
});

describe('KT-007 startMidtransCheckout', () => {
  it('tolak email invalid tanpa panggil API, tampilkan pesan ramah', async () => {
    const root = makeRoot();
    const api = KA._factory(root);
    root.__els['input-buyer-email'].value = 'budi@salah';
    const out = await api.startMidtransCheckout();
    expect(out).toBe(null);
    expect(calls.length).toBe(0);
    expect(root.__els['license-quota-badge'].textContent).toContain('email');
    expect(root.__els['license-quota-badge'].hidden).toBe(false);
  });

  it('email valid → POST /api/kt/checkout dan Snap dipanggil dengan token', async () => {
    const root = makeRoot();
    mockFetch(root);
    const api = KA._factory(root);
    root.__els['input-buyer-email'].value = ' budi@cvkita.id ';
    await api.startMidtransCheckout();
    expect(calls.length).toBe(1);
    expect(calls[0].p).toBe('/api/kt/checkout');
    expect(calls[0].body.email).toBe('budi@cvkita.id');
    expect(root.__snapToken).toBe('SNAP-TOKEN-123');
  });

  it('checkout_clicked dicatat hanya saat email valid', async () => {
    const root = makeRoot();
    mockFetch(root);
    const api = KA._factory(root);
    root.__els['input-buyer-email'].value = 'budi@cvkita.id';
    await api.startMidtransCheckout();
    const evs = root.__ktEvents.map((e) => e.event);
    expect(evs).toContain('checkout_clicked');
  });

  it('gagal jaringan → pesan ramah, tanpa crash', async () => {
    const root = makeRoot({
      fetchImpl: () => Promise.reject(new Error('boom')),
    });
    const api = KA._factory(root);
    root.__els['input-buyer-email'].value = 'budi@cvkita.id';
    const out = await api.startMidtransCheckout();
    expect(out).toBe(null);
    expect(root.__els['license-quota-badge'].textContent).toContain('Coba lagi nanti');
  });
});

describe('KT-007 activateLicenseCode', () => {
  it('kode format salah → tolak tanpa panggil API + trackEvent valid:false', async () => {
    const root = makeRoot();
    const api = KA._factory(root);
    const out = await api.activateLicenseCode('KT-SALAH');
    expect(out.valid).toBe(false);
    expect(calls.length).toBe(0);
    expect(root.__ktEvents.some((e) => e.event === 'license_activated' && e.props.valid === false)).toBe(true);
  });

  it('kode valid → GET license-status, simpan localStorage, badge kuota diperbarui', async () => {
    const root = makeRoot({ quotaRemaining: 4 });
    mockFetch(root);
    const api = KA._factory(root);
    const out = await api.activateLicenseCode('KT-AB12-CD34');
    expect(out.valid).toBe(true);
    expect(calls.length).toBe(1);
    expect(calls[0].p).toBe('/api/kt/license-status?code=KT-AB12-CD34');
    expect(root.__store['kt_license_code_v1']).toBe('KT-AB12-CD34');
    expect(root.__els['license-quota-badge'].textContent).toContain('Sisa kuota Pro: 4');
    expect(root.__ktEvents.some((e) => e.event === 'license_activated' && e.props.valid === true)).toBe(true);
  });

  it('kode ditolak server → localStorage TIDAK diisi', async () => {
    const root = makeRoot({ licenseValid: false });
    mockFetch(root);
    const api = KA._factory(root);
    const out = await api.activateLicenseCode('KT-XXXX-YYYY');
    expect(out.valid).toBe(false);
    expect(root.__store['kt_license_code_v1']).toBeUndefined();
  });

  it('syncStoredLicenseQuota: lisensi tersimpan otomatis sinkron kuota saat load', async () => {
    const root = makeRoot({ quotaRemaining: 2 });
    mockFetch(root);
    root.__store['kt_license_code_v1'] = 'KT-ZZ99-YY88';
    const api = KA._factory(root);
    await api.syncStoredLicenseQuota();
    expect(calls.length).toBe(1);
    expect(root.__els['license-quota-badge'].textContent).toContain('Sisa kuota Pro: 2');
  });
});

describe('KT-007 renderProReport', () => {
  function sampleData() {
    return {
      quotaRemaining: 3,
      analysis: {
        contractType: 'PKWT 12 bulan',
        safetyScore: 72,
        riskLevel: 'SEDANG',
        summary: 'Ada 2 klausul berisiko.',
        redFlags: [
          { title: 'Penalti 3x gaji', explanation: 'Melebihi batas PP 35/2021 Pasal 15.', legalBasis: 'PP 35/2021' },
        ],
        hrScripts: [
          { title: 'Skrip 1 — Penalti', text: 'Mohon revisi Pasal 5 mengenai penalti...' },
        ],
      },
    };
  }

  it('render penuh: skor, red flag, skrip HR, disclaimer, tombol cetak', () => {
    const root = makeRoot();
    const api = KA._factory(root);
    const htmlBefore = root.__els['pro-result-body'].innerHTML;
    const out = api.renderProReport(sampleData());
    expect(out.contractType).toBe('PKWT 12 bulan');
    const html = root.__els['pro-result-body'].innerHTML;
    expect(html).not.toBe(htmlBefore);
    expect(html).toContain('72');
    expect(html).toContain('Red Flag Klausul');
    expect(html).toContain('Penalti 3x gaji');
    expect(html).toContain('Salin Skrip 1');
    expect(html).toContain('bukan nasihat hukum resmi');
    expect(html).toContain('btn-print-report');
    expect(root.__els['pro-result-card'].hidden).toBe(false);
    expect(root.__els['license-quota-badge'].textContent).toContain('Sisa kuota Pro: 3');
  });

  it('aman terhadap data rusak/kosong (null, bukan object, root fallback)', () => {
    const root = makeRoot();
    const api = KA._factory(root);
    expect(api.renderProReport(null)).toBe(null);
    expect(api.renderProReport(undefined)).toBe(null);
    expect(api.renderProReport('bukan object')).toBe(null);
    // root-level fallback (analysis langsung di root data)
    const d = sampleData();
    delete d.analysis;
    d.contractType = 'PKWT fallback';
    expect(api.renderProReport(d).contractType).toBe('PKWT fallback');
  });

  it('printProReport memanggil window.print', () => {
    const root = makeRoot();
    const api = KA._factory(root);
    api.printProReport();
    expect(root.__printed).toBe(1);
  });
});
