/* KT-004 — KontrakCVKita AI Bedah Kontrak (100% client-side PDF.js + PII mask + UU PDP consent gate).
 * Aturan: teks kontrak TIDAK PERNAH disimpan ke localStorage/sessionStorage/console.log.
 * PDF biner TIDAK diunggah ke server (PDF.js lokal). window.KontrakAnalyzer = API publik.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(root);
  } else {
    root.KontrakAnalyzer = factory(root);
  }
})(typeof window !== 'undefined' ? window : globalThis, function factory(root) {
  'use strict';

  var LS = root.localStorage || {
    _m: {},
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(this._m, k) ? this._m[k] : null; },
    setItem: function (k, v) { this._m[k] = String(v); },
    removeItem: function (k) { delete this._m[k]; }
  };

  var API_BASE = (root.__KT_API_BASE || 'https://api.cvkita.id');
  var LICENSE_STORAGE_KEY = 'kt_license_code_v1';
  var PDFJS_URL = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
  var PDFJS_WORKER_URL = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  var MAX_PDF_BYTES = 5 * 1024 * 1024;
  var MIN_TEXT_LEN = 30;
  var LICENSE_RE = /^KT-[A-Z0-9]{4}-[A-Z0-9]{4}$/;
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  var KT_QUOTA_MAX = 5;

  // ---------- KT-007: trackEvent ringan (0 KV write, 0 network ke Worker, tanpa PII) ----------
  function trackEvent(name, props) {
    try {
      // Whitelist ketat: hanya props aman, buang kunci berisiko PII.
      var SAFE_KEYS = ['source', 'mode', 'valid', 'remaining'];
      var clean = {};
      SAFE_KEYS.forEach(function (k) {
        if (props && props[k] !== undefined && typeof props[k] !== 'object') clean[k] = props[k];
      });
      var ev = { event: String(name), ts: Date.now(), props: clean };
      if (!Array.isArray(root.__ktEvents)) root.__ktEvents = [];
      root.__ktEvents.push(ev);
      if (typeof root.gtag === 'function') { try { root.gtag('event', name, clean); } catch (e2) { /* abaikan */ } }
      if (typeof root.plausible === 'function') { try { root.plausible(name, { props: clean }); } catch (e3) { /* abaikan */ } }
      return ev;
    } catch (e) {
      return null;
    }
  }

  // ---------- PII masking (deterministik, 100% di browser) ----------
  function maskBasicPII(text) {
    if (typeof text !== 'string' || text.length === 0) return '';
    var out = text
      // NIK 16 digit
      .replace(/\b\d{16}\b/g, '[NIK_DISAMARKAN]')
      // email
      .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[EMAIL_DISAMARKAN]')
      // NPWP 15/16 digit bertitik/strip: 99.999.999.9-999.999 / 999999999999999(9)
      .replace(/\b\d{2}\.\d{3}\.\d{3}(-|\.)\d{1}(-|\.)\d{3}\.\d{3}\b/g, '[NPWP_DISAMARKAN]')
      .replace(/\b\d{15,16}\b/g, '[NPWP_DISAMARKAN]')
      // HP Indonesia: 08xx / +628xx / 628xx, spasi/strip opsional
      .replace(/(\+62|62|0)8\d{1,3}[-\s]?\d{3,4}[-\s]?\d{3,5}\b/g, '[HP_DISAMARKAN]')
      .replace(/\b(\+?62|0)8\d{8,11}\b/g, '[HP_DISAMARKAN]');
    return out;
  }

  // ---------- PDF extraction (PDF.js 3.11.174, 100% client-side) ----------
  function loadScriptOnce(src) {
    return new Promise(function (resolve, reject) {
      var existing = root.document.querySelector('script[data-loaded="' + src + '"]');
      if (existing) { resolve(); return; }
      var s = root.document.createElement('script');
      s.src = src;
      s.dataset.loaded = src;
      s.onload = resolve;
      s.onerror = function () { reject(new Error('Gagal memuat PDF.js dari CDN')); };
      root.document.head.appendChild(s);
    });
  }

  function extractPdfTextClientSide(file) {
    if (!file || (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name || ''))) {
      return Promise.reject(new Error('Berkas bukan PDF. Unggah berkas .pdf, ya.'));
    }
    if (file.size > MAX_PDF_BYTES) {
      return Promise.reject(new Error('Ukuran PDF melebihi 5 MB. Silakan kompres dulu, ya.'));
    }
    return loadScriptOnce(PDFJS_URL).then(function () {
      var pdfjs = root.pdfjsLib;
      pdfjs.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL;
      return file.arrayBuffer();
    }).then(function (buf) {
      return root.pdfjsLib.getDocument({ data: buf }).promise;
    }).then(function (pdf) {
      var pages = [];
      for (var i = 1; i <= pdf.numPages; i++) pages.push(i);
      return pages.reduce(function (chain, n) {
        return chain.then(function () {
          return pdf.getPage(n).then(function (page) {
            return page.getTextContent();
          }).then(function (tc) {
            var line = tc.items.map(function (it) { return it.str; }).join(' ');
            appendToTextarea(line + '\n');
          });
        });
      }, Promise.resolve());
    }).then(function () {
      return getTextareaValue();
    });
  }

  function appendToTextarea(chunk) {
    var el = root.document.getElementById('textarea-contract-text');
    if (el) el.value = (el.value ? el.value + '\n' : '') + chunk;
  }

  function getTextareaValue() {
    var el = root.document.getElementById('textarea-contract-text');
    return el ? el.value : '';
  }

  // ---------- Network calls (teks hanya dikirim terenkripsi sesaat) ----------
  function postJson(path, body, headers) {
    return root.fetch(API_BASE + path, {
      method: 'POST',
      headers: Object.assign({ 'Content-Type': 'application/json' }, headers || {}),
      body: JSON.stringify(body)
    }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    });
  }

  function getStoredLicense() {
    var v = null;
    try { v = LS.getItem(LICENSE_STORAGE_KEY); } catch (e) { v = null; }
    return v;
  }

  function runFreeTeaser() {
    var card = root.document.getElementById('teaser-result-card');
    var body = root.document.getElementById('teaser-result-body');
    var text = getTextareaValue();
    trackEvent('teaser_started', { source: 'analyzer' });
    return postJson('/api/kt/preview-contract', { text: text }).then(function (data) {
      var flags = (data && data.redFlagsPreview || []).slice(0, 3);
      var html = '<p><strong>Jenis kontrak:</strong> ' + (data.contractType || '—') + '</p>' +
        '<p><strong>Skor keamanan:</strong> ' + (data.safetyScore != null ? data.safetyScore : '—') + '</p>';
      if (flags.length) {
        html += '<ul>' + flags.map(function (f) { return '<li>' + f + '</li>'; }).join('') + '</ul>';
      } else {
        html += '<p>Tidak ada red flag yang terdeteksi pada preview ini.</p>';
      }
      body.innerHTML = html;
      card.hidden = false;
      return data;
    }).catch(function (err) {
      body.innerHTML = '<p>Endpoint analisis belum tersedia atau jaringan bermasalah (' +
        (err && err.message ? err.message : 'error') + '). Coba lagi nanti, ya.</p>';
      card.hidden = false;
      return null;
    });
  }

  function runProAnalysis() {
    var card = root.document.getElementById('pro-result-card');
    var body = root.document.getElementById('pro-result-body');
    var paywall = root.document.getElementById('paywall-card');
    var codeInput = root.document.getElementById('input-license-code');
    var code = (codeInput && codeInput.value ? codeInput.value : '').trim() || getStoredLicense() || '';
    if (!LICENSE_RE.test(code)) {
      body.innerHTML = '<p>Belum ada kode lisensi yang valid (format KT-XXXX-XXXX). Aktifkan lisensi atau beli Pro dulu, ya.</p>';
      card.hidden = false;
      if (paywall) {
        paywall.scrollIntoView({ behavior: 'smooth', block: 'center' });
        paywall.setAttribute('tabindex', '-1');
        paywall.focus();
      }
      return Promise.resolve(null);
    }
    try { LS.setItem(LICENSE_STORAGE_KEY, code); } catch (e) { /* private mode: abaikan */ }
    var text = getTextareaValue();
    return postJson('/api/kt/analyze-contract', { text: text, licenseCode: code }, { 'X-License-Code': code })
      .then(function (data) {
        renderProReport(data);
        return data;
      }).catch(function (err) {
        body.innerHTML = '<p>Analisis Pro belum tersedia atau jaringan bermasalah (' +
          (err && err.message ? err.message : 'error') + '). Coba lagi nanti, ya.</p>';
        card.hidden = false;
        return null;
      });
  }

  function updateQuotaBadge(n) {
    var badge = root.document.getElementById('license-quota-badge');
    if (!badge) return;
    if (n != null) {
      badge.textContent = 'Sisa kuota Pro: ' + n;
      badge.hidden = false;
    }
  }

  // ---------- KT-007: startMidtransCheckout (Snap, email required) ----------
  function isValidBuyerEmail(email) {
    return typeof email === 'string' && EMAIL_RE.test(email.trim());
  }

  function startMidtransCheckout() {
    var emailInput = root.document.getElementById('input-buyer-email');
    var badge = root.document.getElementById('license-quota-badge');
    var email = emailInput ? (emailInput.value || '').trim() : '';
    if (!isValidBuyerEmail(email)) {
      if (badge) {
        badge.textContent = 'Masukkan email yang benar untuk pengiriman kode lisensi Pro.';
        badge.hidden = false;
      }
      return Promise.resolve(null);
    }
    trackEvent('checkout_clicked', { source: 'paywall' });
    return postJson('/api/kt/checkout', { email: email }).then(function (data) {
      var token = data && (data.token || (data.data && data.data.token));
      var redirect = data && (data.redirectUrl || (data.data && data.data.redirect_url));
      if (token && root.snap && typeof root.snap.pay === 'function') {
        root.snap.pay(token);
      } else if (redirect) {
        root.location.href = redirect;
      }
      return data;
    }).catch(function (err) {
      if (badge) {
        badge.textContent = 'Pembayaran belum tersedia atau jaringan bermasalah (' +
          (err && err.message ? err.message : 'error') + '). Coba lagi nanti, ya.';
        badge.hidden = false;
      }
      return null;
    });
  }

  // ---------- KT-007: activateLicenseCode (validasi + status + badge kuota) ----------
  function activateLicenseCode(code) {
    var normalized = String(code == null ? '' : code).trim().toUpperCase();
    var badge = root.document.getElementById('license-quota-badge');
    if (!LICENSE_RE.test(normalized)) {
      if (badge) {
        badge.textContent = 'Format kode lisensi tidak valid (KT-XXXX-XXXX).';
        badge.hidden = false;
      }
      trackEvent('license_activated', { valid: false });
      return Promise.resolve({ valid: false });
    }
    return root.fetch(API_BASE + '/api/kt/license-status?code=' + encodeURIComponent(normalized)).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    }).then(function (data) {
      if (!data || !data.valid) {
        if (badge) {
          badge.textContent = 'Kode lisensi tidak dikenal atau sudah tidak aktif.';
          badge.hidden = false;
        }
        trackEvent('license_activated', { valid: false });
        return { valid: false };
      }
      try { LS.setItem(LICENSE_STORAGE_KEY, normalized); } catch (e) { /* private mode */ }
      var remaining = data.quotaRemaining != null ? data.quotaRemaining : data.quota;
      updateQuotaBadge(remaining);
      if (badge && remaining != null) {
        badge.textContent = 'Lisensi ' + normalized + ' aktif \\u2014 Sisa kuota Pro: ' + remaining;
        badge.hidden = false;
      }
      trackEvent('license_activated', { valid: true, remaining: remaining });
      return { valid: true, quotaRemaining: remaining };
    }).catch(function (err) {
      if (badge) {
        badge.textContent = 'Gagal memeriksa lisensi (' + (err && err.message ? err.message : 'error') + ').';
        badge.hidden = false;
      }
      trackEvent('license_activated', { valid: false });
      return { valid: false };
    });
  }

  function syncStoredLicenseQuota() {
    var stored = getStoredLicense();
    if (stored && LICENSE_RE.test(stored)) {
      var codeInput = root.document.getElementById('input-license-code');
      if (codeInput && !codeInput.value) codeInput.value = stored;
      return activateLicenseCode(stored);
    }
    return Promise.resolve(null);
  }

  // ---------- KT-007: renderProReport + printProReport ----------
  function copyScriptToClipboard(text, btn) {
    var done = function () {
      var old = btn.textContent;
      btn.textContent = 'Tersalin \u2713';
      setTimeout(function () { btn.textContent = old; }, 2000);
    };
    var fallback = function () {
      var ta = root.document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      root.document.body.appendChild(ta);
      ta.select();
      try { root.document.execCommand('copy'); } catch (e) { /* diabaikan */ }
      root.document.body.removeChild(ta);
      done();
    };
    if (root.navigator && root.navigator.clipboard && root.navigator.clipboard.writeText) {
      root.navigator.clipboard.writeText(text).then(done, fallback);
    } else {
      fallback();
    }
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function printProReport() {
    try { root.print(); } catch (e) { /* abaikan */ }
  }

  function renderProReport(data) {
    var card = root.document.getElementById('pro-result-card');
    var body = root.document.getElementById('pro-result-body');
    if (!card || !body || !data || typeof data !== 'object') return null;
    var analysis = data.analysis && typeof data.analysis === 'object' ? data.analysis : data;
    var html = '';
    html += '<p><strong>Jenis kontrak:</strong> ' + esc(analysis.contractType || '—') + '</p>';
    html += '<p><strong>Skor keamanan:</strong> ' + (analysis.safetyScore != null ? esc(analysis.safetyScore) : '—') +
      ' — Tingkat risiko: <strong>' + esc(analysis.riskLevel || '—') + '</strong></p>';
    if (analysis.summary) html += '<p>' + esc(analysis.summary) + '</p>';

    var flags = analysis.redFlags || [];
    if (flags.length) {
      html += '<h3>Red Flag Klausul</h3><ul>';
      flags.forEach(function (f) {
        var title = typeof f === 'string' ? f : (f.title || f.clause || 'Temuan');
        var expl = typeof f === 'string' ? '' : (f.explanation || f.detail || '');
        var legal = typeof f === 'string' ? '' : (f.legalBasis || '');
        html += '<li><strong>' + esc(title) + '</strong>' +
          (legal ? ' <em>(' + esc(legal) + ')</em>' : '') +
          (expl ? '<br>' + esc(expl) : '') + '</li>';
      });
      html += '</ul>';
    }

    var scripts = analysis.hrScripts || [];
    if (scripts.length) {
      html += '<h3>Skrip Revisi siap kirim ke HR</h3>';
      scripts.forEach(function (s, i) {
        var label = s.title || ('Skrip ' + (i + 1));
        var text = s.text || s.script || s.body || '';
        var btnId = 'btn-copy-script-' + (i + 1);
        html += '<div class="hr-script-block"><strong>' + esc(label) + '</strong>' +
          '<pre class="hr-script-text">' + esc(text) + '</pre>' +
          '<button type="button" class="btn-secondary btn-copy-script" id="' + btnId + '"' +
          ' data-script="' + esc(text) + '">Salin Skrip ' + (i + 1) + '</button></div>';
      });
    }

    html += '<p class="pro-disclaimer">Hasil analisis bersifat edukatif berdasarkan PP 35/2021 &amp; UU Ketenagakerjaan — bukan nasihat hukum resmi.</p>';
    html += '<button type="button" class="btn-secondary" id="btn-print-report">Cetak / Simpan PDF Laporan</button>';
    body.innerHTML = html;

    Array.prototype.forEach.call(body.querySelectorAll('.btn-copy-script'), function (btn) {
      btn.addEventListener('click', function () { copyScriptToClipboard(btn.getAttribute('data-script') || '', btn); });
    });
    var printBtn = root.document.getElementById('btn-print-report');
    if (printBtn) printBtn.addEventListener('click', printProReport);

    var remaining = data.quotaRemaining != null ? data.quotaRemaining :
      (data.remainingQuota != null ? data.remainingQuota : null);
    updateQuotaBadge(remaining);
    card.hidden = false;
    return analysis;
  }
  function updateGateState() {
    var cb = root.document.getElementById('checkbox-pdp-consent');
    var ta = root.document.getElementById('textarea-contract-text');
    var ok = !!(cb && cb.checked && ta && ta.value.trim().length >= MIN_TEXT_LEN);
    ['btn-run-teaser', 'btn-run-pro'].forEach(function (id) {
      var b = root.document.getElementById(id);
      if (b) b.disabled = !ok;
    });
  }

  function init() {
    var d = root.document;
    if (!d.getElementById('pdf-dropzone')) return;

    var dropzone = d.getElementById('pdf-dropzone');
    var fileInput = d.getElementById('input-pdf-file');
    var ta = d.getElementById('textarea-contract-text');
    var cb = d.getElementById('checkbox-pdp-consent');

    dropzone.addEventListener('click', function () { fileInput.click(); });
    fileInput.addEventListener('change', function () {
      if (fileInput.files && fileInput.files[0]) {
        extractPdfTextClientSide(fileInput.files[0]).then(updateGateState).catch(function (err) {
          ta.value = '';
          ta.placeholder = err && err.message ? err.message : 'Gagal membaca PDF.';
        });
      }
    });
    ['dragover', 'drop'].forEach(function (ev) {
      dropzone.addEventListener(ev, function (e) {
        e.preventDefault();
        if (ev === 'drop' && e.dataTransfer.files && e.dataTransfer.files[0]) {
          fileInput.files = e.dataTransfer.files;
          fileInput.dispatchEvent(new Event('change'));
        }
      });
    });

    d.getElementById('btn-mask-pii').addEventListener('click', function () {
      ta.value = maskBasicPII(ta.value);
      updateGateState();
    });

    ta.addEventListener('input', updateGateState);
    cb.addEventListener('change', updateGateState);

    d.getElementById('btn-run-teaser').addEventListener('click', runFreeTeaser);
    d.getElementById('btn-run-pro').addEventListener('click', runProAnalysis);

    var stored = getStoredLicense();
    if (stored && LICENSE_RE.test(stored)) {
      var codeInput = d.getElementById('input-license-code');
      if (codeInput) codeInput.value = stored;
    }
    d.getElementById('btn-activate-license').addEventListener('click', function () {
      var codeInput = d.getElementById('input-license-code');
      activateLicenseCode(codeInput ? codeInput.value : '');
    });
    d.getElementById('btn-buy-pro').addEventListener('click', startMidtransCheckout);
    syncStoredLicenseQuota();

    updateGateState();
  }

  if (typeof root.document !== 'undefined') {
    if (root.document.readyState === 'loading') {
      root.document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  }

  return {
    API_BASE: API_BASE,
    LICENSE_STORAGE_KEY: LICENSE_STORAGE_KEY,
    LICENSE_RE: LICENSE_RE,
    EMAIL_RE: EMAIL_RE,
    trackEvent: trackEvent,
    maskBasicPII: maskBasicPII,
    extractPdfTextClientSide: extractPdfTextClientSide,
    isValidBuyerEmail: isValidBuyerEmail,
    startMidtransCheckout: startMidtransCheckout,
    activateLicenseCode: activateLicenseCode,
    syncStoredLicenseQuota: syncStoredLicenseQuota,
    renderProReport: renderProReport,
    printProReport: printProReport,
    runFreeTeaser: runFreeTeaser,
    runProAnalysis: runProAnalysis,
    updateGateState: updateGateState,
    _factory: factory
  };
});
