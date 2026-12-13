/** Canonical SHA-256 checksum validation shared by server and client paths. */
const SHA256_HEX = /^[0-9a-f]{64}$/i;

export function isValidSha256Checksum(value: unknown): value is string {
  return typeof value === 'string' && SHA256_HEX.test(value);
}

export async function sha256Hex(
  data: ArrayBufferLike | ArrayBufferView,
): Promise<string> {
  const bytes = ArrayBuffer.isView(data)
    ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
    : new Uint8Array(data);
  const stableBuffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(stableBuffer).set(bytes);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', stableBuffer);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Integrity check used immediately before handing bytes to a renderer. */
export async function matchesSha256Checksum(
  data: ArrayBufferLike | ArrayBufferView,
  expected: unknown,
): Promise<boolean> {
  if (!isValidSha256Checksum(expected)) return false;
  const actual = await sha256Hex(data);
  return actual === expected.toLowerCase();
}
