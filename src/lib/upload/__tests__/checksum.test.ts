import { describe, expect, it } from 'vitest';
import { matchesSha256Checksum, sha256Hex } from '../checksum';

describe('media SHA-256 integrity', () => {
  it('correct checksum is accepted', async () => {
    const data = new TextEncoder().encode('clean model bytes');
    expect(await matchesSha256Checksum(data.buffer, await sha256Hex(data.buffer))).toBe(true);
  });

  it('checksum mismatch is rejected fail-closed', async () => {
    const data = new TextEncoder().encode('clean model bytes');
    expect(await matchesSha256Checksum(data.buffer, '0'.repeat(64))).toBe(false);
    expect(await matchesSha256Checksum(data.buffer, 'not-a-checksum')).toBe(false);
  });
});
