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
        body.innerHTML = '<p><strong>Skor:</strong> ' + (data.safetyScore != null ? data.safetyScore : '—') + '</p>' +
          '<p>' + (data.summary || 'Analisis penuh selesai.') + '</p>';
        card.hidden = false;
        updateQuotaBadge(data.remainingQuota);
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
      badge.textContent = 'Sisa kuota: ' + n;
      badge.hidden = false;
    }
  }

  // ---------- Wiring DOM (aman: tidak menyimpan teks ke storage) ----------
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
      var code = (codeInput.value || '').trim();
      var badge = d.getElementById('license-quota-badge');
      if (LICENSE_RE.test(code)) {
        try { LS.setItem(LICENSE_STORAGE_KEY, code); } catch (e) { /* abaikan */ }
        badge.textContent = 'Lisensi aktif: ' + code;
        badge.hidden = false;
      } else {
        badge.textContent = 'Format kode lisensi tidak valid (KT-XXXX-XXXX).';
        badge.hidden = false;
      }
    });
    d.getElementById('btn-buy-pro').addEventListener('click', function () {
      var badge = d.getElementById('license-quota-badge');
      badge.textContent = 'Pembayaran Rp\u00A029.000 segera hadir — hubungi kami untuk akses awal.';
      badge.hidden = false;
    });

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
    maskBasicPII: maskBasicPII,
    extractPdfTextClientSide: extractPdfTextClientSide,
    runFreeTeaser: runFreeTeaser,
    runProAnalysis: runProAnalysis,
    updateGateState: updateGateState,
    _factory: factory
  };
});
