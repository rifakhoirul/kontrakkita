/**
 * KontrakCVKita — Pure Rule Engine (KT-002)
 * 100% client-side, tanpa DOM, tanpa fetch, tanpa KV write.
 * Basis hukum: PP 35/2021, UU 13/2003 Pasal 62, UU Ketenagakerjaan.
 * UMD: browser global `window.KontrakEngine` + CommonJS export.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.KontrakEngine = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var CONTRACT_TYPES = { PKWT: 'PKWT', PKWTT: 'PKWTT' };
  var RISK_LEVELS = { AMAN: 'AMAN', PERLU_REVISI: 'PERLU_REVISI', BERISIKO_TINGGI: 'BERISIKO_TINGGI' };

  function safeNum(v) {
    var n = Number(v);
    return isFinite(n) && n > 0 ? n : 0;
  }

  /** Kompensasi PKWT proporsional PP 35/2021: (bulan kerja / 12) x 1 bulan upah. */
  function calculatePKWTCompensation(monthsWorked, monthlyWage) {
    var m = safeNum(monthsWorked);
    var w = safeNum(monthlyWage);
    if (m < 1 || w <= 0) return 0;
    return Math.round((m / 12) * w);
  }

  /** Simulasi ganti rugi Pasal 62 UU 13/2003: sisa bulan x upah bulanan. */
  function calculateEarlyExitPenalty(remainingMonths, monthlyWage) {
    var m = safeNum(remainingMonths);
    var w = safeNum(monthlyWage);
    if (m <= 0 || w <= 0) return 0;
    return Math.round(m * w);
  }

  function monthlyWageOf(input) {
    return Math.max(0, Number(input.baseSalary) || 0) + Math.max(0, Number(input.fixedAllowance) || 0);
  }

  function evaluateContractRisk(input) {
    input = input || {};
    var contractType = input.contractType === CONTRACT_TYPES.PKWTT ? CONTRACT_TYPES.PKWTT : CONTRACT_TYPES.PKWT;
    var monthlyWage = monthlyWageOf(input);
    var contractMonths = safeNum(input.contractMonths);
    var priorContractMonths = safeNum(input.priorContractMonths);
    var remainingMonths = safeNum(input.remainingMonths);
    var probationMonths = safeNum(input.probationMonths);
    var statedPenaltyAmount = Math.max(0, Math.round(Number(input.statedPenaltyAmount) || 0));
    var noticePeriodDays = safeNum(input.noticePeriodDays);
    var nonCompeteMonths = safeNum(input.nonCompeteMonths);
    var pasal62Exposure = contractType === CONTRACT_TYPES.PKWTT ? 0 : calculateEarlyExitPenalty(remainingMonths, monthlyWage);
    var redFlags = [];

    function flag(code, title, severity, points, legalBasis, explanation) {
      redFlags.push({ code: code, title: title, severity: severity, points: points, legalBasis: legalBasis, explanation: explanation });
    }

    // (a) Probation di PKWT
    if (contractType === CONTRACT_TYPES.PKWT && input.hasProbation === true) {
      flag('PKWT_PROBATION', 'Masa percobaan dicantumkan di PKWT', 'HIGH', 35,
        'PP 35/2021',
        'PP 35/2021 melarang masa percobaan pada PKWT. Klausul masa percobaan batal demi hukum, namun pencantumannya menandakan kontrak perlu direvisi sebelum ditandatangani.');
    }
    // (b) PKWT total > 60 bulan
    if (contractType === CONTRACT_TYPES.PKWT && (contractMonths + priorContractMonths) > 60) {
      flag('PKWT_OVER_5_YEARS', 'Total durasi PKWT melebihi 5 tahun', 'HIGH', 30,
        'PP 35/2021',
        'Total jangka waktu PKWT beserta perpanjangannya maksimal 5 tahun (60 bulan). Melebihi batas ini berisiko dianggap PKWTT secara hukum.');
    }
    // (c) Probation PKWTT > 3 bulan
    if (contractType === CONTRACT_TYPES.PKWTT && input.hasProbation === true && probationMonths > 3) {
      flag('PKWTT_PROBATION_OVER_3M', 'Masa percobaan PKWTT lebih dari 3 bulan', 'HIGH', 25,
        'UU Ketenagakerjaan',
        'Masa percobaan pada PKWTT maksimal 3 bulan. Klausul yang melebihi itu tidak sesuai ketentuan dan perlu direvisi.');
    }
    // (d) Penahanan ijazah
    if (input.hasDiplomaRetention === true) {
      flag('DIPLOMA_RETENTION', 'Perusahaan menahan ijazah asli', 'HIGH', 30,
        'Prinsip UU Ketenagakerjaan',
        'Penahanan ijazah asli berisiko tinggi dan rawan sengketa. Ijazah adalah hak pribadi pekerja dan tidak boleh dijadikan jaminan kerja.');
    }
    // (e) Penalti resign pada PKWTT
    if (contractType === CONTRACT_TYPES.PKWTT && statedPenaltyAmount > 0) {
      flag('EXCESSIVE_PKWTT_PENALTY', 'Penalti resign pada PKWTT', 'HIGH', 25,
        'UU Ketenagakerjaan',
        'Penalti pengunduran diri pada PKWTT tanpa ikatan pelatihan yang terukur perlu diklarifikasi dan dinegosiasikan sebelum tanda tangan.');
    }
    // (f) Penalti PKWT melebihi sisa upah Pasal 62
    if (contractType === CONTRACT_TYPES.PKWT && statedPenaltyAmount > calculateEarlyExitPenalty(remainingMonths, monthlyWage) && statedPenaltyAmount > 0) {
      flag('EXCESSIVE_PKWT_PENALTY', 'Penalti resign melebihi sisa upah (Pasal 62)', 'MEDIUM', 15,
        'Pasal 62 UU 13/2003',
        'Simulasi ganti rugi Pasal 62 hanya sampai batas waktu berakhirnya kontrak (sisa upah). Penalti yang lebih besar dari itu perlu diturunkan.');
    }
    // (g) Notice period > 30 hari
    if (noticePeriodDays > 30) {
      flag('LONG_NOTICE_PERIOD', 'Notice period lebih dari 30 hari', 'MEDIUM', 15,
        'Kebiasaan ketenagakerjaan',
        'Standar umum pengunduran diri adalah 30 hari. Notice period lebih panjang memberatkan mobilitas karier Anda.');
    }
    // (h) Non-compete > 12 bulan
    if (input.hasNonCompete === true && nonCompeteMonths > 12) {
      flag('LONG_NON_COMPETE', 'Klausul non-kompetisi lebih dari 12 bulan', 'MEDIUM', 15,
        'Hak memilih pekerjaan (UU 13/2003 Pasal 27)',
        'Klausul non-kompetisi lebih dari 12 bulan perlu dievaluasi proporsionalitasnya terhadap rahasia dagang dan hak memilih pekerjaan.');
    }
    // (i) Lembur all-in
    if (input.hasAllInOvertime === true) {
      flag('ALL_IN_OVERTIME', 'Upah lembur all-in tanpa rincian', 'MEDIUM', 15,
        'PP 35/2021',
        'Skema upah all-in tanpa rincian upah lembur perlu dicek kesesuaiannya dengan golongan/jabatan dan ketentuan lembur PP 35/2021.');
    }
    // (j) Pengingat kompensasi PKWT
    if (contractType === CONTRACT_TYPES.PKWT && contractMonths >= 1) {
      flag('PKWT_COMPENSATION_REMINDER', 'Pengingat hak uang kompensasi PKWT', 'INFO', 0,
        'PP 35/2021',
        'Sebagai pekerja PKWT, Anda berhak atas uang kompensasi proporsional setiap kontrak atau perpanjangannya berakhir.');
    }

    var severityOrder = { HIGH: 0, MEDIUM: 1, INFO: 2 };
    redFlags.sort(function (a, b) {
      if (severityOrder[a.severity] !== severityOrder[b.severity]) {
        return severityOrder[a.severity] - severityOrder[b.severity];
      }
      return b.points - a.points;
    });

    var totalPoints = redFlags.reduce(function (sum, f) { return sum + f.points; }, 0);
    var riskScore = Math.min(100, totalPoints);
    var riskLevel;
    if (riskScore >= 50) riskLevel = RISK_LEVELS.BERISIKO_TINGGI;
    else if (riskScore >= 20) riskLevel = RISK_LEVELS.PERLU_REVISI;
    else riskLevel = RISK_LEVELS.AMAN;

    var pkwtCompensation = contractType === CONTRACT_TYPES.PKWTT ? 0 : calculatePKWTCompensation(contractMonths, monthlyWage);
    var statedPenaltyExposure = Math.max(0, Math.round(Number(input.statedPenaltyAmount) || 0));
    var financials = {
      monthlyWage: monthlyWage,
      pkwtCompensation: pkwtCompensation,
      pasal62Exposure: pasal62Exposure,
      statedPenaltyExposure: statedPenaltyExposure,
      totalMaxExposure: Math.max(pasal62Exposure, statedPenaltyExposure)
    };

    function rupiah(n) {
      return 'Rp ' + n.toLocaleString('id-ID');
    }
    var levelText = { AMAN: 'AMAN', PERLU_REVISI: 'PERLU REVISI', BERISIKO_TINGGI: 'BERISIKO TINGGI' };
    var lines = [];
    lines.push('RINGKASAN AUDIT KONTRAK KERJA (KontrakCVKita)');
    lines.push('Jenis kontrak: ' + contractType);
    lines.push('Skor risiko: ' + riskScore + '/100 — Level: ' + levelText[riskLevel]);
    lines.push('Upah bulanan (pokok + tunjangan tetap): ' + rupiah(monthlyWage));
    if (redFlags.length === 0) {
      lines.push('Tidak ditemukan red flag signifikan pada input.');
    } else {
      lines.push('Temuan utama:');
      redFlags.forEach(function (f, i) {
        lines.push((i + 1) + '. [' + f.severity + '] ' + f.title + ' (+' + f.points + ' poin) — ' + f.legalBasis);
        lines.push('   ' + f.explanation);
      });
    }
    lines.push('Simulasi finansial:');
    if (contractType === CONTRACT_TYPES.PKWT) {
      lines.push('- Estimasi kompensasi akhir kontrak (PP 35/2021): ' + rupiah(pkwtCompensation));
      lines.push('- Simulasi ganti rugi resign sebelum kontrak berakhir (Pasal 62): ' + rupiah(pasal62Exposure));
    }
    if (statedPenaltyExposure > 0) {
      lines.push('- Penalti tertulis di kontrak: ' + rupiah(statedPenaltyExposure));
    }
    lines.push('- Paparan finansial maksimum: ' + rupiah(financials.totalMaxExposure));
    lines.push('Disclaimer: Ringkasan ini bersifat edukatif, bukan nasihat hukum resmi. Gunakan sebagai bahan diskusi dengan HR atau konsultan hukum ketenagakerjaan.');
    var summaryText = lines.join('\n');

    return {
      riskScore: riskScore,
      riskLevel: riskLevel,
      redFlags: redFlags,
      financials: financials,
      summaryText: summaryText
    };
  }

  return {
    CONTRACT_TYPES: CONTRACT_TYPES,
    RISK_LEVELS: RISK_LEVELS,
    calculatePKWTCompensation: calculatePKWTCompensation,
    calculateEarlyExitPenalty: calculateEarlyExitPenalty,
    evaluateContractRisk: evaluateContractRisk
  };
});
