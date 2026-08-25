import { afterEach, describe, expect, it, vi } from 'vitest';

import { getMultipartMaxBodyBytes, getUploadLimits } from '@/lib/upload/config';

const MB = 1024 * 1024;

describe('upload config — tür limitleri (spec §10.3 config-driven)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('poster varsayılan limiti 20 MB', () => {
    // Ortamda tanımlı olabilecek override'ı devre dışı bırak
    vi.stubEnv('UPLOAD_MAX_POSTER_MB', '');
    expect(getUploadLimits().poster.maxBytes).toBe(20 * MB);
  });

  it('multipart gövde varsayılan üst sınırı 230 MB (100+20+100+overhead)', () => {
    vi.stubEnv('UPLOAD_MAX_MULTIPART_BODY_MB', '');
    expect(getMultipartMaxBodyBytes()).toBe(230 * MB);
  });

  it('UPLOAD_MAX_POSTER_MB override uygulanır', () => {
    vi.stubEnv('UPLOAD_MAX_POSTER_MB', '7');
    expect(getUploadLimits().poster.maxBytes).toBe(7 * MB);
  });

  it('UPLOAD_MAX_MULTIPART_BODY_MB override uygulanır', () => {
    vi.stubEnv('UPLOAD_MAX_MULTIPART_BODY_MB', '300');
    expect(getMultipartMaxBodyBytes()).toBe(300 * MB);
  });

  it('geçersiz UPLOAD_MAX_POSTER_MB değerinde varsayılana düşer', () => {
    // Not: parseInt baştaki rakamları okur ('12abc' → 12 geçerli override);
    // geçersizlik için sayısal olmayan başlangıç / pozitif olmayan değerler
    for (const invalid of ['not-a-number', '0', '-5', 'abc12', ' ']) {
      vi.stubEnv('UPLOAD_MAX_POSTER_MB', invalid);
      expect(getUploadLimits().poster.maxBytes).toBe(20 * MB);
    }
  });

  it('geçersiz UPLOAD_MAX_MULTIPART_BODY_MB değerinde varsayılana düşer', () => {
    for (const invalid of ['not-a-number', '0', '-1', 'x230', ' ']) {
      vi.stubEnv('UPLOAD_MAX_MULTIPART_BODY_MB', invalid);
      expect(getMultipartMaxBodyBytes()).toBe(230 * MB);
    }
  });
});
