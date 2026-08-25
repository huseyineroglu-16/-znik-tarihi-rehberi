import { describe, expect, it } from 'vitest';
import { assertPublishable, isPublishable } from '../publish-gate';

/**
 * Publish gate — TEK kanonik yayın kapısı (spec §10.4, §7.5, §5.4).
 * CLEAN + APPROVED olmadan yayın YOKTUR; kod seviyesinde sabitlenir.
 */
describe('assertPublishable (spec §10.4 "Scan negatif olmadan publish edilmez")', () => {
  it('CLEAN + APPROVED → yayınlanabilir', () => {
    expect(assertPublishable({ malwareScanStatus: 'CLEAN', moderationStatus: 'APPROVED' })).toEqual({
      ok: true,
    });
    expect(isPublishable({ malwareScanStatus: 'CLEAN', moderationStatus: 'APPROVED' })).toBe(true);
  });

  it.each(['PENDING', 'SCANNING', 'INFECTED', 'ERROR'])(
    'scan=%s → SCAN_NOT_CLEAN (karantina kalır, yayın YOK)',
    (status) => {
      const result = assertPublishable({ malwareScanStatus: status, moderationStatus: 'APPROVED' });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.reason).toBe('SCAN_NOT_CLEAN');
        expect(result.message).not.toMatch(/internal|stack|sql/i); // güvenli mesaj
      }
      expect(
        isPublishable({ malwareScanStatus: status, moderationStatus: 'APPROVED' }),
      ).toBe(false);
    },
  );

  it.each(['PENDING', 'QUARANTINED', 'REJECTED'])(
    'moderation=%s → NOT_APPROVED (onay yok, yayın YOK)',
    (status) => {
      const result = assertPublishable({ malwareScanStatus: 'CLEAN', moderationStatus: status });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.reason).toBe('NOT_APPROVED');
    },
  );

  it('scan PENDING + moderation PENDING → önce scan reddi (en katı koşul)', () => {
    const result = assertPublishable({ malwareScanStatus: 'PENDING', moderationStatus: 'PENDING' });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('SCAN_NOT_CLEAN');
  });
});
