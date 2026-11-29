// KT-004 — Vitest unit tests: maskBasicPII + validasi regex lisensi KT-XXXX-XXXX.
import { describe, it, expect } from 'vitest';
import KA from '../js/analyzer.js';

describe('maskBasicPII', () => {
  it('menyamarkan NIK 16 digit', () => {
    expect(KA.maskBasicPII('NIK saya 3204012509000001 sesuai KTP')).toBe('NIK saya [NIK_DISAMARKAN] sesuai KTP');
  });

  it('menyamarkan email', () => {
    expect(KA.maskBasicPII('hubungi budi.santoso@gmail.com segera')).toBe('hubungi [EMAIL_DISAMARKAN] segera');
  });

  it('menyamarkan HP 08xx', () => {
    expect(KA.maskBasicPII('HP: 081234567890')).toContain('[HP_DISAMARKAN]');
  });

  it('menyamarkan HP +62 dan dengan strip/spasi', () => {
    expect(KA.maskBasicPII('+62812-3456-7890')).toContain('[HP_DISAMARKAN]');
    expect(KA.maskBasicPII('62812 3456 7890')).toContain('[HP_DISAMARKAN]');
  });

  it('menyamarkan NPWP format bertitik/strip', () => {
    expect(KA.maskBasicPII('NPWP: 09.876.543.2-123.456')).toContain('[NPWP_DISAMARKAN]');
  });

  it('menyamarkan NPWP 15/16 digit polos', () => {
    expect(KA.maskBasicPII('NPWP 098765432123456')).toContain('[NPWP_DISAMARKAN]');
  });

  it('menyamarkan teks campuran tanpa mengubah teks biasa', () => {
    const out = KA.maskBasicPII('Pasal 3 — karyawan 3204012509000001 email a@b.co telp 081234567890 wajib lapor');
    expect(out).not.toContain('3204012509000001');
    expect(out).not.toContain('a@b.co');
    expect(out).not.toContain('081234567890');
    expect(out).toContain('Pasal 3');
    expect(out).toContain('wajib lapor');
  });

  it('input kosong / bukan string → string kosong', () => {
    expect(KA.maskBasicPII('')).toBe('');
    expect(KA.maskBasicPII(null)).toBe('');
    expect(KA.maskBasicPII(undefined)).toBe('');
  });

  it('regex lisensi KT-XXXX-XXXX valid/invalid', () => {
    expect(KA.LICENSE_RE.test('KT-AB12-CD34')).toBe(true);
    expect(KA.LICENSE_RE.test('KT-A1B2-C3D4')).toBe(true);
    expect(KA.LICENSE_RE.test('kt-ab12-cd34')).toBe(false);
    expect(KA.LICENSE_RE.test('KT-AB1-CD34')).toBe(false);
    expect(KA.LICENSE_RE.test('KT-AB12-CD345')).toBe(false);
    expect(KA.LICENSE_RE.test('')).toBe(false);
    expect(KA.LICENSE_RE.test('ABC-AB12-CD34')).toBe(false);
  });

  it('konstanta wajib: API_BASE & LICENSE_STORAGE_KEY', () => {
    expect(KA.API_BASE).toBe('https://api.cvkita.id');
    expect(KA.LICENSE_STORAGE_KEY).toBe('kt_license_code_v1');
  });
});
