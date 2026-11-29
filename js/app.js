/**
 * KontrakCVKita — UI Controller (KT-003)
 * 100% client-side: 0 network request, 0 KV write.
 * Bergantung pada window.KontrakEngine (js/kontrak-engine.js, KT-002).
 * State form dipersist di localStorage key: kt_last_check_v1
 */
(function () {
  'use strict';

  var STORAGE_KEY = 'kt_last_check_v1';
  var LS = (function () {
    try {
      var t = '__kt_test__';
      window.localStorage.setItem(t, '1');
      window.localStorage.removeItem(t);
      return window.localStorage;
    } catch (e) {
      var mem = {};
      return {
        getItem: function (k) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; },
        setItem: function (k, v) { mem[k] = String(v); },
        removeItem: function (k) { delete mem[k]; }
      };
    }
  })();

  var DEFAULT_INPUT = {
    contractType: 'PKWT',
    baseSalary: '',
    fixedAllowance: '',
    statedPenaltyAmount: '',
    noticePeriodDays: '',
    contractMonths: '',
    priorContractMonths: '',
    remainingMonths: '',
    hasProbation: false,
    probationMonths: '',
    hasNonCompete: false,
    nonCompeteMonths: '',
    hasDiplomaRetention: false,
    hasAllInOvertime: false
  };

  function $(id) { return document.getElementById(id); }

  var FIELD_IDS = ['input-base-salary', 'input-fixed-allowance', 'input-stated-penalty',
    'input-notice-days', 'input-contract-months', 'input-prior-months', 'input-remaining-months',
    'input-probation-months', 'input-non-compete-months'];
  var TOGGLE_IDS = ['toggle-probation', 'toggle-non-compete', 'toggle-diploma-retention', 'toggle-allin-overtime'];

  function parseNum(v) {
    var s = String(v == null ? '' : v).replace(/[^\d]/g, '');
    return s === '' ? '' : String(parseInt(s, 10));
  }

  /** Baca seluruh input form -> objek 100% cocok untuk KontrakEngine.evaluateContractRisk. */
  function collectFormInput() {
    return {
      contractType: $('mode-pkwtt').classList.contains('active') ? 'PKWTT' : 'PKWT',
      baseSalary: parseNum($('input-base-salary').value),
      fixedAllowance: parseNum($('input-fixed-allowance').value),
      statedPenaltyAmount: parseNum($('input-stated-penalty').value),
      noticePeriodDays: parseNum($('input-notice-days').value),
      contractMonths: parseNum($('input-contract-months').value),
      priorContractMonths: parseNum($('input-prior-months').value),
      remainingMonths: parseNum($('input-remaining-months').value),
      hasProbation: $('toggle-probation').checked,
      probationMonths: parseNum($('input-probation-months').value),
      hasNonCompete: $('toggle-non-compete').checked,
      nonCompeteMonths: parseNum($('input-non-compete-months').value),
      hasDiplomaRetention: $('toggle-diploma-retention').checked,
      hasAllInOvertime: $('toggle-allin-overtime').checked
    };
  }

  function rupiah(n) {
    return 'Rp\u00A0' + Number(n || 0).toLocaleString('id-ID');
  }

  var LEVEL_LABEL = { AMAN: 'AMAN', PERLU_REVISI: 'PERLU REVISI', BERISIKO_TINGGI: 'BERISIKO TINGGI' };
  var LEVEL_PILL = { AMAN: 'pill-AMAN', PERLU_REVISI: 'pill-REVISI', BERISIKO_TINGGI: 'pill-TINGGI' };

  /** Render hasil engine ke DOM (skor, badge, red flag, breakdown finansial). */
  function renderRiskResult(result) {
    $('result-risk-score').textContent = String(result.riskScore) + '/100';

    var badge = $('result-risk-badge');
    badge.textContent = LEVEL_LABEL[result.riskLevel] || result.riskLevel;
    badge.className = 'pill ' + (LEVEL_PILL[result.riskLevel] || '');
    badge.setAttribute('data-level', result.riskLevel);

    var list = $('result-redflag-list');
    list.innerHTML = '';
    result.redFlags.forEach(function (f) {
      var li = document.createElement('li');
      li.className = 'redflag-item';
      var head = document.createElement('div');
      head.className = 'rf-head';
      var pill = document.createElement('span');
      pill.className = 'pill pill-' + f.severity;
      pill.textContent = f.severity;
      var title = document.createElement('strong');
      title.textContent = f.title;
      head.appendChild(pill);
      head.appendChild(title);
      var pasal = document.createElement('div');
      pasal.className = 'rf-pasal';
      pasal.textContent = 'Rujukan: ' + f.legalBasis + ' (+' + f.points + ' poin)';
      var expl = document.createElement('div');
      expl.className = 'rf-expl';
      expl.textContent = f.explanation;
      li.appendChild(head);
      li.appendChild(pasal);
      li.appendChild(expl);
      list.appendChild(li);
    });

    var rows = [
      ['Estimasi Kompensasi Akhir PKWT', result.financials.pkwtCompensation],
      ['Simulasi Ganti Rugi Pasal 62', result.financials.pasal62Exposure],
      ['Eksposur Penalti di Draft', result.financials.statedPenaltyExposure],
      ['Total Risiko Maksimal', result.financials.totalMaxExposure]
    ];
    var bd = $('result-financial-breakdown');
    bd.innerHTML = '';
    rows.forEach(function (r) {
      var row = document.createElement('div');
      row.className = 'breakdown-row';
      var label = document.createElement('span');
      label.className = 'label';
      label.textContent = r[0];
      var val = document.createElement('span');
      val.className = 'money-value';
      val.textContent = rupiah(r[1]);
      row.appendChild(label);
      row.appendChild(val);
      bd.appendChild(row);
    });
  }

  var lastResult = { summaryText: '' };
  var booted = false;

  // KT-007: trackEvent ringan (tanpa PII, tanpa teks kontrak/gaji, 0 KV write)
  function trackEvent(name, props) {
    try {
      var SAFE_KEYS = ['source', 'mode', 'valid', 'remaining'];
      var clean = {};
      SAFE_KEYS.forEach(function (k) {
        if (props && props[k] !== undefined && typeof props[k] !== 'object') clean[k] = props[k];
      });
      var ev = { event: String(name), ts: Date.now(), props: clean };
      if (!Array.isArray(window.__ktEvents)) window.__ktEvents = [];
      window.__ktEvents.push(ev);
      if (typeof window.gtag === 'function') { try { window.gtag('event', name, clean); } catch (e2) { /* abaikan */ } }
      if (typeof window.plausible === 'function') { try { window.plausible(name, { props: clean }); } catch (e3) { /* abaikan */ } }
      return ev;
    } catch (e) {
      return null;
    }
  }

  function compute(skipSave) {
    var input = collectFormInput();
    var result = window.KontrakEngine.evaluateContractRisk(input);
    lastResult = result;
    renderRiskResult(result);
    if (!skipSave) {
      try { LS.setItem(STORAGE_KEY, JSON.stringify(input)); } catch (e) { /* storage penuh */ }
    }
    if (booted && !skipSave) {
      trackEvent('contract_checked', { source: 'checker' });
    }
    return result;
  }

  /** Salin result.summaryText ke clipboard (dengan fallback textarea). */
  function copySummaryToClipboard() {
    var text = lastResult.summaryText || '';
    var btn = $('btn-copy-summary');
    var done = function () {
      btn.textContent = 'Tersalin \u2713';
      setTimeout(function () { btn.textContent = 'Salin Ringkasan'; }, 2000);
    };
    var fallback = function () {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch (e) { /* diabaikan */ }
      document.body.removeChild(ta);
      done();
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, fallback);
    } else {
      fallback();
    }
  }

  function applyVisibility() {
    var isPKWTT = $('mode-pkwtt').classList.contains('active');
    $('group-pkwt-fields').hidden = isPKWTT;
    $('field-probation-months').hidden = !$('toggle-probation').checked;
    $('field-non-compete-months').hidden = !$('toggle-non-compete').checked;
  }

  /** Reset form ke nilai default, hapus localStorage, hitung ulang. */
  function resetFormToDefault() {
    FIELD_IDS.forEach(function (id) { $(id).value = ''; });
    TOGGLE_IDS.forEach(function (id) { $(id).checked = false; });
    setMode('PKWT');
    applyVisibility();
    try { LS.removeItem(STORAGE_KEY); } catch (e) { /* diabaikan */ }
    compute(true);
  }

  function setMode(type) {
    var pkwt = $('mode-pkwt'), pkwtt = $('mode-pkwtt');
    pkwt.classList.toggle('active', type !== 'PKWTT');
    pkwtt.classList.toggle('active', type === 'PKWTT');
    pkwt.setAttribute('aria-pressed', String(type !== 'PKWTT'));
    pkwtt.setAttribute('aria-pressed', String(type === 'PKWTT'));
  }

  function restoreFromStorage() {
    var saved = null;
    try { saved = JSON.parse(LS.getItem(STORAGE_KEY) || 'null'); } catch (e) { saved = null; }
    if (!saved || typeof saved !== 'object') return;
    FIELD_IDS.forEach(function (id) {
      var key = id.replace('input-', '');
      var map = {
        'input-base-salary': 'baseSalary', 'input-fixed-allowance': 'fixedAllowance',
        'input-stated-penalty': 'statedPenaltyAmount', 'input-notice-days': 'noticePeriodDays',
        'input-contract-months': 'contractMonths', 'input-prior-months': 'priorContractMonths',
        'input-remaining-months': 'remainingMonths', 'input-probation-months': 'probationMonths',
        'input-non-compete-months': 'nonCompeteMonths'
      };
      if (saved[map[id]] != null) $(id).value = String(saved[map[id]]);
    });
    if (saved.hasProbation) $('toggle-probation').checked = true;
    if (saved.hasNonCompete) $('toggle-non-compete').checked = true;
    if (saved.hasDiplomaRetention) $('toggle-diploma-retention').checked = true;
    if (saved.hasAllInOvertime) $('toggle-allin-overtime').checked = true;
    setMode(saved.contractType === 'PKWTT' ? 'PKWTT' : 'PKWT');
  }

  function init() {
    $('mode-pkwt').addEventListener('click', function () { setMode('PKWT'); applyVisibility(); compute(); });
    $('mode-pkwtt').addEventListener('click', function () {
      setMode('PKWTT'); applyVisibility(); compute();
      trackEvent('mode_switched_pkwtt', { mode: 'PKWTT' });
    });

    var penaltyInput = $('input-stated-penalty');
    if (penaltyInput) {
      penaltyInput.addEventListener('input', function () {
        var n = parseInt(String(penaltyInput.value).replace(/[^0-9]/g, ''), 10);
        if (!isNaN(n) && n > 0) {
          trackEvent('penalty_simulated', { source: 'checker' });
        }
      });
    }

    FIELD_IDS.forEach(function (id) {
      $(id).addEventListener('input', function (e) {
        e.target.value = parseNum(e.target.value);
        applyVisibility();
        compute();
      });
    });
    TOGGLE_IDS.forEach(function (id) {
      $(id).addEventListener('change', function () { applyVisibility(); compute(); });
    });

    $('btn-copy-summary').addEventListener('click', copySummaryToClipboard);
    $('btn-reset-form').addEventListener('click', resetFormToDefault);

    restoreFromStorage();
    applyVisibility();
    compute();
    booted = true;
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  // Ekspor untuk pengujian
  window.KontrakApp = {
    collectFormInput: collectFormInput,
    renderRiskResult: renderRiskResult,
    copySummaryToClipboard: copySummaryToClipboard,
    resetFormToDefault: resetFormToDefault,
    compute: compute,
    trackEvent: trackEvent,
    STORAGE_KEY: STORAGE_KEY
  };
})();
