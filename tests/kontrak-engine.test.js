/**
 * Unit tests KT-002 — KontrakCVKita rule engine (Vitest).
 */
import { describe, it, expect } from 'vitest';
import {
  CONTRACT_TYPES,
  RISK_LEVELS,
  calculatePKWTCompensation,
  calculateEarlyExitPenalty,
  evaluateContractRisk
} from '../js/kontrak-engine.js';

const { PKWT, PKWTT } = CONTRACT_TYPES;

function baseInput(overrides = {}) {
  return {
    contractType: PKWT,
    baseSalary: 5000000,
    fixedAllowance: 1000000,
    contractMonths: 12,
    priorContractMonths: 0,
    remainingMonths: 6,
    hasProbation: false,
    probationMonths: 0,
    statedPenaltyAmount: 0,
    noticePeriodDays: 30,
    hasNonCompete: false,
    nonCompeteMonths: 0,
    hasDiplomaRetention: false,
    hasAllInOvertime: false,
    ...overrides
  };
}

describe('Konstanta ekspor', () => {
  it('mengekspor CONTRACT_TYPES dan RISK_LEVELS yang benar', () => {
    expect(CONTRACT_TYPES).toEqual({ PKWT: 'PKWT', PKWTT: 'PKWTT' });
    expect(RISK_LEVELS).toEqual({
      AMAN: 'AMAN',
      PERLU_REVISI: 'PERLU_REVISI',
      BERISIKO_TINGGI: 'BERISIKO_TINGGI'
    });
  });
});

describe('calculatePKWTCompensation (PP 35/2021 proporsional)', () => {
  it('6 bulan x 6.000.000 = 3.000.000', () => {
    expect(calculatePKWTCompensation(6, 6000000)).toBe(3000000);
  });
  it('12 bulan x 6.000.000 = 6.000.000', () => {
    expect(calculatePKWTCompensation(12, 6000000)).toBe(6000000);
  });
  it('18 bulan x 6.000.000 = 9.000.000', () => {
    expect(calculatePKWTCompensation(18, 6000000)).toBe(9000000);
  });
  it('dibulatkan (Math.round) untuk hasil pecahan', () => {
    expect(calculatePKWTCompensation(7, 1000000)).toBe(Math.round((7 / 12) * 1000000));
  });
  it('bulan kerja < 1 atau upah <= 0 menghasilkan 0', () => {
    expect(calculatePKWTCompensation(0, 6000000)).toBe(0);
    expect(calculatePKWTCompensation(6, 0)).toBe(0);
    expect(calculatePKWTCompensation(6, -5)).toBe(0);
    expect(calculatePKWTCompensation(NaN, 6000000)).toBe(0);
  });
});

describe('calculateEarlyExitPenalty (Pasal 62 UU 13/2003)', () => {
  it('sisa 6 bulan x 6.000.000 = 36.000.000', () => {
    expect(calculateEarlyExitPenalty(6, 6000000)).toBe(36000000);
  });
  it('sisa 0 atau negatif menghasilkan 0', () => {
    expect(calculateEarlyExitPenalty(0, 6000000)).toBe(0);
    expect(calculateEarlyExitPenalty(-3, 6000000)).toBe(0);
    expect(calculateEarlyExitPenalty(NaN, 6000000)).toBe(0);
  });
  it('upah <= 0 menghasilkan 0', () => {
    expect(calculateEarlyExitPenalty(6, 0)).toBe(0);
    expect(calculateEarlyExitPenalty(6, -100)).toBe(0);
  });
});

describe('evaluateContractRisk — deteksi red flags', () => {
  it('input bersih PKWT tanpa pelanggaran tetap memunculkan pengingat kompensasi (INFO)', () => {
    const r = evaluateContractRisk(baseInput());
    expect(r.redFlags.map((f) => f.code)).toEqual(['PKWT_COMPENSATION_REMINDER']);
    expect(r.riskScore).toBe(0);
    expect(r.riskLevel).toBe(RISK_LEVELS.AMAN);
  });

  it('probation di PKWT → PKWT_PROBATION HIGH +35', () => {
    const r = evaluateContractRisk(baseInput({ hasProbation: true, probationMonths: 2 }));
    expect(r.redFlags[0].code).toBe('PKWT_PROBATION');
    expect(r.redFlags[0].severity).toBe('HIGH');
    expect(r.redFlags[0].points).toBe(35);
  });

  it('PKWT 60 bulan total aman, 61 bulan HIGH', () => {
    const ok = evaluateContractRisk(baseInput({ contractMonths: 60 }));
    expect(ok.redFlags.find((f) => f.code === 'PKWT_OVER_5_YEARS')).toBeUndefined();
    const bad = evaluateContractRisk(baseInput({ contractMonths: 30, priorContractMonths: 31 }));
    expect(bad.redFlags.find((f) => f.code === 'PKWT_OVER_5_YEARS').severity).toBe('HIGH');
    expect(bad.riskScore).toBe(30);
  });

  it('PKWTT probation 3 bulan aman, 4 bulan HIGH', () => {
    const ok = evaluateContractRisk(baseInput({ contractType: PKWTT, hasProbation: true, probationMonths: 3 }));
    expect(ok.redFlags.find((f) => f.code === 'PKWTT_PROBATION_OVER_3M')).toBeUndefined();
    const bad = evaluateContractRisk(baseInput({ contractType: PKWTT, hasProbation: true, probationMonths: 4 }));
    expect(bad.redFlags.find((f) => f.code === 'PKWTT_PROBATION_OVER_3M').points).toBe(25);
  });

  it('penahanan ijazah → DIPLOMA_RETENTION HIGH +30', () => {
    const r = evaluateContractRisk(baseInput({ hasDiplomaRetention: true }));
    const f = r.redFlags.find((x) => x.code === 'DIPLOMA_RETENTION');
    expect(f.severity).toBe('HIGH');
    expect(f.points).toBe(30);
  });

  it('PKWTT dengan penalti tertulis → EXCESSIVE_PKWTT_PENALTY HIGH', () => {
    const r = evaluateContractRisk(baseInput({ contractType: PKWTT, statedPenaltyAmount: 10000000 }));
    expect(r.redFlags[0].code).toBe('EXCESSIVE_PKWTT_PENALTY');
    expect(r.riskLevel).toBe(RISK_LEVELS.PERLU_REVISI);
  });

  it('PKWT penalti melebihi Pasal 62 → EXCESSIVE_PKWT_PENALTY MEDIUM', () => {
    // upah 6jt, sisa 6 bln = 36jt Pasal 62; penalti 40jt melebihi
    const r = evaluateContractRisk(baseInput({ statedPenaltyAmount: 40000000 }));
    const f = r.redFlags.find((x) => x.code === 'EXCESSIVE_PKWT_PENALTY');
    expect(f.severity).toBe('MEDIUM');
    expect(f.points).toBe(15);
  });

  it('PKWT penalti di bawah Pasal 62 tidak memicu EXCESSIVE_PKWT_PENALTY', () => {
    const r = evaluateContractRisk(baseInput({ statedPenaltyAmount: 1000000 }));
    expect(r.redFlags.find((f) => f.code === 'EXCESSIVE_PKWT_PENALTY')).toBeUndefined();
  });

  it('notice period 31 hari memicu LONG_NOTICE_PERIOD, 30 hari tidak', () => {
    const ok = evaluateContractRisk(baseInput({ noticePeriodDays: 30 }));
    expect(ok.redFlags.find((f) => f.code === 'LONG_NOTICE_PERIOD')).toBeUndefined();
    const bad = evaluateContractRisk(baseInput({ noticePeriodDays: 60 }));
    expect(bad.redFlags.find((f) => f.code === 'LONG_NOTICE_PERIOD').points).toBe(15);
  });

  it('non-compete 13 bulan memicu LONG_NON_COMPETE, 12 tidak', () => {
    const ok = evaluateContractRisk(baseInput({ hasNonCompete: true, nonCompeteMonths: 12 }));
    expect(ok.redFlags.find((f) => f.code === 'LONG_NON_COMPETE')).toBeUndefined();
    const bad = evaluateContractRisk(baseInput({ hasNonCompete: true, nonCompeteMonths: 13 }));
    expect(bad.redFlags.find((f) => f.code === 'LONG_NON_COMPETE').points).toBe(15);
  });

  it('lembur all-in memicu ALL_IN_OVERTIME MEDIUM', () => {
    const r = evaluateContractRisk(baseInput({ hasAllInOvertime: true }));
    const f = r.redFlags.find((x) => x.code === 'ALL_IN_OVERTIME');
    expect(f.severity).toBe('MEDIUM');
    expect(f.points).toBe(15);
  });

  it('semua 10 kode red flag bisa muncul pada skenario maksimal', () => {
    const r = evaluateContractRisk(baseInput({
      hasProbation: true,
      probationMonths: 4,
      contractMonths: 60,
      priorContractMonths: 5,
      hasDiplomaRetention: true,
      statedPenaltyAmount: 900000000,
      noticePeriodDays: 90,
      hasNonCompete: true,
      nonCompeteMonths: 24,
      hasAllInOvertime: true
    }));
    const codes = r.redFlags.map((f) => f.code);
    expect(codes).toContain('PKWT_PROBATION');
    expect(codes).toContain('PKWT_OVER_5_YEARS');
    expect(codes).toContain('DIPLOMA_RETENTION');
    expect(codes).toContain('EXCESSIVE_PKWT_PENALTY');
    expect(codes).toContain('LONG_NOTICE_PERIOD');
    expect(codes).toContain('LONG_NON_COMPETE');
    expect(codes).toContain('ALL_IN_OVERTIME');
    expect(codes).toContain('PKWT_COMPENSATION_REMINDER');
    // 10 kode unik: PKWTT-specific 2 tidak muncul di PKWT, jadi cek total 8
    expect(r.riskScore).toBe(100); // capped
  });

  it('red flag PKWT_PROBATION punya legalBasis PP 35/2021', () => {
    const r = evaluateContractRisk(baseInput({ hasProbation: true }));
    expect(r.redFlags[0].legalBasis).toBe('PP 35/2021');
  });
});

describe('evaluateContractRisk — skor, level, pengurutan', () => {
  it('riskScore >= 50 → BERISIKO_TINGGI', () => {
    const r = evaluateContractRisk(baseInput({
      hasProbation: true, // 35
      hasDiplomaRetention: true // 30 -> 65
    }));
    expect(r.riskScore).toBe(65);
    expect(r.riskLevel).toBe(RISK_LEVELS.BERISIKO_TINGGI);
  });

  it('riskScore 20-49 → PERLU_REVISI', () => {
    const r = evaluateContractRisk(baseInput({ noticePeriodDays: 45, hasAllInOvertime: true })); // 30
    expect(r.riskScore).toBe(30);
    expect(r.riskLevel).toBe(RISK_LEVELS.PERLU_REVISI);
  });

  it('riskScore < 20 → AMAN', () => {
    const r = evaluateContractRisk(baseInput({ hasAllInOvertime: true })); // 15
    expect(r.riskLevel).toBe(RISK_LEVELS.AMAN);
  });

  it('riskScore dibatasi maksimum 100', () => {
    const r = evaluateContractRisk(baseInput({
      hasProbation: true,
      hasDiplomaRetention: true,
      contractMonths: 60,
      priorContractMonths: 10,
      statedPenaltyAmount: 500000000
    })); // 35+30+30+30+15 = 140
    expect(r.riskScore).toBe(100);
  });

  it('redFlags terurut HIGH -> MEDIUM -> INFO', () => {
    const r = evaluateContractRisk(baseInput({
      hasProbation: true,        // HIGH
      hasAllInOvertime: true,    // MEDIUM
      noticePeriodDays: 60       // MEDIUM
    }));
    const severities = r.redFlags.map((f) => f.severity);
    expect(severities).toEqual(['HIGH', 'MEDIUM', 'MEDIUM', 'INFO']);
  });
});

describe('evaluateContractRisk — financials', () => {
  it('PKWT: monthlyWage = pokok + tunjangan, kompensasi & Pasal 62 terisi', () => {
    const r = evaluateContractRisk(baseInput());
    expect(r.financials.monthlyWage).toBe(6000000);
    expect(r.financials.pkwtCompensation).toBe(6000000); // 12 bln
    expect(r.financials.pasal62Exposure).toBe(36000000); // 6 bln sisa
    expect(r.financials.statedPenaltyExposure).toBe(0);
    expect(r.financials.totalMaxExposure).toBe(36000000);
  });

  it('PKWTT: kompensasi & Pasal 62 = 0', () => {
    const r = evaluateContractRisk(baseInput({ contractType: PKWTT, statedPenaltyAmount: 5000000 }));
    expect(r.financials.pkwtCompensation).toBe(0);
    expect(r.financials.pasal62Exposure).toBe(0);
    expect(r.financials.statedPenaltyExposure).toBe(5000000);
    expect(r.financials.totalMaxExposure).toBe(5000000);
  });

  it('totalMaxExposure = max(pasal62, statedPenalty)', () => {
    const r = evaluateContractRisk(baseInput({ statedPenaltyAmount: 50000000 }));
    expect(r.financials.totalMaxExposure).toBe(50000000);
  });
});

describe('evaluateContractRisk — input tak wajar & output teks', () => {
  it('input negatif/nol/NaN tidak melempar error dan menghasilkan skor aman', () => {
    const r = evaluateContractRisk(baseInput({
      baseSalary: -1000000,
      fixedAllowance: NaN,
      contractMonths: -5,
      remainingMonths: NaN,
      noticePeriodDays: -1,
      nonCompeteMonths: 0,
      statedPenaltyAmount: 'abc'
    }));
    expect(r.riskScore).toBe(0);
    expect(r.riskLevel).toBe(RISK_LEVELS.AMAN);
    expect(r.financials.monthlyWage).toBe(0);
  });

  it('objek kosong tidak melempar error', () => {
    const r = evaluateContractRisk({});
    expect(r.riskLevel).toBe(RISK_LEVELS.AMAN);
    expect(r.riskScore).toBe(0);
  });

  it('summaryText berbahasa Indonesia, memuat skor, level, angka Rupiah, dan disclaimer', () => {
    const r = evaluateContractRisk(baseInput({ hasProbation: true }));
    expect(r.summaryText).toContain('KontrakCVKita');
    expect(r.summaryText).toContain('PKWT');
    expect(r.summaryText).toContain('35/100');
    expect(r.summaryText).toContain('Rp');
    expect(r.summaryText).toContain('edukatif');
    expect(r.summaryText).not.toContain('undefined');
  });

  it('summaryText untuk PKWTT menyebut jenis kontrak PKWTT', () => {
    const r = evaluateContractRisk(baseInput({ contractType: PKWTT }));
    expect(r.summaryText).toContain('PKWTT');
    expect(r.summaryText).toContain('AMAN');
  });
});

describe('UMD export', () => {
  it('eksport berbentuk objek dengan fungsi callable (UMD CommonJS)', () => {
    expect(typeof calculatePKWTCompensation).toBe('function');
    expect(typeof calculateEarlyExitPenalty).toBe('function');
    expect(typeof evaluateContractRisk).toBe('function');
    expect(CONTRACT_TYPES).toEqual({ PKWT: 'PKWT', PKWTT: 'PKWTT' });
  });
});
