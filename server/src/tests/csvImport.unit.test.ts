import { describe, expect, it } from 'vitest';
import {
  buildRejectedRowsCsv,
  escapeCsvCellForExport,
  normalizeEmail,
  normalizeHeaderKey,
  normalizeName,
  normalizePhone,
  normalizeSkills,
  normalizeStage,
  parseNoticePeriodDays,
  parseYearsOfExperience,
} from '../services/csvImport.service.js';

describe('CSV Normalization, Validation & Formula Injection Protection', () => {
  it('normalizes header aliases cleanly', () => {
    expect(normalizeHeaderKey('Candidate Name')).toBe('fullName');
    expect(normalizeHeaderKey('E-Mail')).toBe('email');
    expect(normalizeHeaderKey('Phone No.')).toBe('phone');
    expect(normalizeHeaderKey('Job Title')).toBe('jobRef');
    expect(normalizeHeaderKey('Exp (Years)')).toBe('yearsOfExperience');
    expect(normalizeHeaderKey('Notice Period')).toBe('noticePeriod');
    expect(normalizeHeaderKey('Current Stage')).toBe('stage');
  });

  it('normalizes names, emails, phones, and skills', () => {
    expect(normalizeName('  pRiYa   vErMa  ')).toBe('Priya Verma');
    expect(normalizeEmail('  AARAV.MEHTA@Example.COM ')).toEqual({
      valid: true,
      email: 'aarav.mehta@example.com',
    });
    expect(normalizeEmail('invalid-email')).toEqual({
      valid: false,
      email: 'invalid-email',
    });
    expect(normalizePhone('  ')).toBeNull();
    expect(normalizePhone('N/A')).toBeNull();
    expect(normalizePhone('+91 98111 22334')).toBe('+919811122334');
    expect(normalizeSkills('nodejs, ts, React, reactjs, Tailwind')).toEqual([
      'Node.js',
      'TypeScript',
      'React',
      'Tailwind CSS',
    ]);
  });

  it('parses notice periods with documented 1 month = 30 days rule and keeps unknown as null', () => {
    expect(parseNoticePeriodDays('Immediate')).toEqual({ valid: true, days: 0 });
    expect(parseNoticePeriodDays('15 days')).toEqual({ valid: true, days: 15 });
    expect(parseNoticePeriodDays('1 month')).toEqual({ valid: true, days: 30 });
    expect(parseNoticePeriodDays('2 months')).toEqual({ valid: true, days: 60 });
    expect(parseNoticePeriodDays('2 weeks')).toEqual({ valid: true, days: 14 });
    expect(parseNoticePeriodDays('45')).toEqual({ valid: true, days: 45 });
    expect(parseNoticePeriodDays('unknown')).toEqual({ valid: true, days: null });
    expect(parseNoticePeriodDays('')).toEqual({ valid: true, days: null });
    expect(parseNoticePeriodDays('soonish').valid).toBe(false);
  });

  it('validates experience and normalizes stage synonyms', () => {
    expect(parseYearsOfExperience('3 yrs')).toEqual({ valid: true, years: 3 });
    expect(parseYearsOfExperience('-2').valid).toBe(false);
    expect(parseYearsOfExperience('three').valid).toBe(false);

    expect(normalizeStage('phone screen')).toEqual({ valid: true, stage: 'SCREENING' });
    expect(normalizeStage('tech interview')).toEqual({ valid: true, stage: 'INTERVIEW' });
    expect(normalizeStage('Offer Extended')).toEqual({ valid: true, stage: 'OFFER' });
    expect(normalizeStage('bad_stage').valid).toBe(false);
  });

  it('escapes formula injection payloads in exported CSV cells', () => {
    expect(escapeCsvCellForExport("=CMD|'/C calc'!A0")).toBe(`"'=CMD|'/C calc'!A0"`);
    expect(escapeCsvCellForExport('+1+1')).toBe(`"'+1+1"`);
    expect(escapeCsvCellForExport('-2+3')).toBe(`"'-2+3"`);
    expect(escapeCsvCellForExport('@SUM(A1:A2)')).toBe(`"'@SUM(A1:A2)"`);

    const csv = buildRejectedRowsCsv([
      {
        rowNumber: 12,
        status: 'INVALID',
        wasCleaned: false,
        original: {
          fullName: "=CMD|'/C calc'!A0",
          email: 'bad@example.com',
        },
        normalized: null,
        reasons: ['Invalid stage'],
      },
    ]);
    expect(csv).toContain(`"'=CMD|'/C calc'!A0"`);
  });
});
