import { describe, expect, it } from 'vitest';
import {
  findPiiKeyNames,
  rejectUnknownFields,
  validateBbox,
  validateBoundedString,
  validateEnumValue,
  validateLangParam,
  validateLatitude,
  validateLongitude,
  validatePagination,
  validateRadiusMeters,
  validateDbId,
  validateUuid,
  validateZoom,
  MAX_PAGE_SIZE,
} from '../validate';
import { ApiError } from '../safeError';

describe('validate (spec §8.5)', () => {
  // ---- string ----
  it('validateBoundedString: uzunluk/pattern limiti', () => {
    expect(validateBoundedString('abc', 'q', { min: 1, max: 10 })).toBe('abc');
    expect(() => validateBoundedString('a'.repeat(11), 'q', { max: 10 })).toThrow(ApiError);
    expect(() => validateBoundedString(123 as unknown, 'q', { max: 10 })).toThrow(ApiError);
    expect(() =>
      validateBoundedString('UPPER', 'q', { max: 10, pattern: /^[a-z]+$/ }),
    ).toThrow(ApiError);
  });

  // ---- enum ----
  it('validateEnumValue: whitelist dışı değer reddedilir', () => {
    expect(validateEnumValue('a', 'e', ['a', 'b'])).toBe('a');
    expect(() => validateEnumValue('c', 'e', ['a', 'b'])).toThrow(ApiError);
  });

  // ---- lat/lng ----
  it('lat/lng range kontrolü (§8.5)', () => {
    expect(validateLatitude('41.05')).toBe(41.05);
    expect(validateLongitude('29.72')).toBe(29.72);
    expect(() => validateLatitude('91')).toThrow(ApiError);
    expect(() => validateLatitude('-90.1')).toThrow(ApiError);
    expect(() => validateLongitude('181')).toThrow(ApiError);
    expect(() => validateLongitude('abc')).toThrow(ApiError);
    expect(() => validateLongitude('1; DROP TABLE')).toThrow(ApiError);
  });

  // ---- bbox ----
  it('bbox: 4 bileşen + sıralama + range', () => {
    expect(validateBbox('29.6,40.4,29.8,40.6')).toEqual({
      west: 29.6,
      south: 40.4,
      east: 29.8,
      north: 40.6,
    });
    expect(() => validateBbox('29.6,40.4')).toThrow(ApiError);
    expect(() => validateBbox('29.8,40.4,29.6,40.6')).toThrow(ApiError); // west>=east
    expect(() => validateBbox('a,b,c,d')).toThrow(ApiError);
    expect(() => validateBbox(123 as unknown)).toThrow(ApiError);
  });

  // ---- radius / zoom ----
  it('radius: pozitif ve üst sınırlı', () => {
    expect(validateRadiusMeters('500')).toBe(500);
    expect(() => validateRadiusMeters('0')).toThrow(ApiError);
    expect(() => validateRadiusMeters('-1')).toThrow(ApiError);
    expect(() => validateRadiusMeters('60000')).toThrow(ApiError);
  });

  it('zoom: 0..22 tam sayı', () => {
    expect(validateZoom('15')).toBe(15);
    expect(() => validateZoom('23')).toThrow(ApiError);
    expect(() => validateZoom('15.5')).toThrow(ApiError);
  });

  // ---- pagination ----
  it('page/pageSize: pozitif tam sayı; pageSize > 100 CLAMP (§21.3)', () => {
    const sp = (pairs: Record<string, string>) => new URLSearchParams(pairs);
    expect(validatePagination(sp({}))).toEqual({ page: 1, pageSize: 20 });
    expect(validatePagination(sp({ page: '2', pageSize: '50' }))).toEqual({
      page: 2,
      pageSize: 50,
    });
    expect(validatePagination(sp({ pageSize: '500' })).pageSize).toBe(MAX_PAGE_SIZE);
    expect(() => validatePagination(sp({ page: '0' }))).toThrow(ApiError);
    expect(() => validatePagination(sp({ page: '-1' }))).toThrow(ApiError);
    expect(() => validatePagination(sp({ pageSize: 'abc' }))).toThrow(ApiError);
  });

  // ---- lang ----
  it('lang: whitelist dışı RED (§21.3 invalid lang reject)', () => {
    expect(validateLangParam('tr')).toBe('tr');
    expect(validateLangParam('en')).toBe('en');
    expect(() => validateLangParam('de')).toThrow(ApiError);
    expect(() => validateLangParam('TR')).toThrow(ApiError);
    expect(() => validateLangParam('')).toThrow(ApiError);
  });

  // ---- uuid ----
  it('anonymousId UUID doğrulaması (§7.11)', () => {
    const uuid = 'A1B2C3D4-E5F6-7890-ABCD-EF1234567890';
    expect(validateUuid(uuid, 'anonymousId')).toBe(uuid.toLowerCase());
    expect(() => validateUuid('not-a-uuid', 'anonymousId')).toThrow(ApiError);
    expect(() => validateUuid('admin@iznik.test', 'anonymousId')).toThrow(ApiError);
    expect(() => validateUuid(42 as unknown, 'anonymousId')).toThrow(ApiError);
  });

  // ---- DB entity id (UUID + CUID v1; Prisma @default(cuid())) ----
  it('validateDbId: UUID ve CUID v1 kabul; çöp/girdiler RED', () => {
    const uuid = 'A1B2C3D4-E5F6-7890-ABCD-EF1234567890';
    expect(validateDbId(uuid, 'id')).toBe(uuid.toLowerCase());
    // Prisma cuid() örnekleri (25 char, 'c' + base36)
    expect(validateDbId('cmt1jmabg0004to7vgu4zr6m1', 'id')).toBe('cmt1jmabg0004to7vgu4zr6m1');
    expect(validateDbId('cmt0gvhxs0000u5nqyo3k15j0', 'id')).toBe('cmt0gvhxs0000u5nqyo3k15j0');
    // Red: olmayan biçimler
    expect(() => validateDbId('not-an-id', 'id')).toThrow(ApiError);
    expect(() => validateDbId('../../etc/passwd', 'id')).toThrow(ApiError);
    expect(() => validateDbId('qzmt1jmabg0004to7vgu4zr6m1', 'id')).toThrow(ApiError); // 'q' prefix
    expect(() => validateDbId('cmt1jmabg0004to7vgu4zr6m', 'id')).toThrow(ApiError); // 24 char
    expect(() => validateDbId('CMT1JMABG0004TO7VGU4ZR6M1', 'id')).toThrow(ApiError); // büyük harf
    expect(() => validateDbId(42 as unknown, 'id')).toThrow(ApiError);
    // anonymousId sözleşmesi etkilenmez: CUID hâlâ UUID-only route'larda RED.
    expect(() => validateUuid('cmt1jmabg0004to7vgu4zr6m1', 'anonymousId')).toThrow(ApiError);
  });

  // ---- bilinmeyen alanlar ----
  it('bilinmeyen alanlar reddedilir (§8.5)', () => {
    expect(() =>
      rejectUnknownFields({ a: 1, evil: 2 }, ['a']),
    ).toThrow(ApiError);
    expect(() => rejectUnknownFields({ a: 1 }, ['a'])).not.toThrow();
  });

  // ---- PII anahtar adları ----
  it('PII anahtar adları iç içe bulunur (§12.11/§16.4)', () => {
    expect(findPiiKeyNames({ nested: { email: 'x' } })).toContain('email');
    expect(findPiiKeyNames({ ok: 1, deep: [{ phone: '532' }] })).toContain('phone');
    expect(findPiiKeyNames({ ok: 1 })).toHaveLength(0);
    expect(findPiiKeyNames({ userLocation: { lat: 1 } })).toContain('lat');
  });
});
