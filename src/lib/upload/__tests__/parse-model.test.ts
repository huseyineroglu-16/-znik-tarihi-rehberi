import { describe, expect, it } from 'vitest';
import { parseGlb, parseGltf } from '../parse-model';
import { buildGlb, buildJpeg } from './helpers';

function gltfWithImage(uri: string, mimeType?: string): Uint8Array {
  const image = mimeType === undefined ? { uri } : { uri, mimeType };
  return new TextEncoder().encode(
    JSON.stringify({ asset: { version: '2.0' }, images: [image] }),
  );
}

const PNG_1X1 = Uint8Array.from(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  ),
);

function glbWithEmbeddedImage(bytes: Uint8Array, mimeType: string): Uint8Array {
  return buildGlb(
    {
      asset: { version: '2.0' },
      buffers: [{ byteLength: bytes.length }],
      bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: bytes.length }],
      images: [{ bufferView: 0, mimeType }],
    },
    bytes,
  );
}

describe('parseGltf embedded image data URI güvenliği (spec §10.5)', () => {
  it('SVG data URI reddedilir', () => {
    const result = parseGltf(
      gltfWithImage('data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+'),
    );

    expect(result).toEqual({ ok: false, reason: 'EXTERNAL_URI' });
  });

  it.each(['jpeg', 'png', 'webp', 'avif'])('%s data URI sahte bytes ile reddedilir', (format) => {
    // Fake bytes must not pass merely because the URI MIME is allowlisted;
    // the actual format is checked below.
    const result = parseGltf(gltfWithImage(`data:image/${format};base64,AAAA`));
    expect(result.ok).toBe(false);
  });

  it('image mimeType whitelist dışında ise reddedilir', () => {
    const result = parseGltf(
      gltfWithImage('data:image/png;base64,AAAA', 'image/svg+xml'),
    );

    expect(result).toEqual({ ok: false, reason: 'BAD_TEXTURE_MIME' });
  });

  it('embedded PNG bufferView gerçek magic bytes ile kabul edilir', () => {
    expect(parseGltf(gltfWithImage(`data:image/png;base64,${Buffer.from(PNG_1X1).toString('base64')}`)).ok).toBe(true);
    expect(parseGlb(glbWithEmbeddedImage(PNG_1X1, 'image/png')).ok).toBe(true);
  });

  it('PNG beyanlı SVG/HTML bytes reddedilir (mime spoofing/polyglot)', () => {
    const svg = new TextEncoder().encode('<svg><script>alert(1)</script></svg>');
    const html = new TextEncoder().encode('<!doctype html><html><body>x</body></html>');

    expect(parseGlb(glbWithEmbeddedImage(svg, 'image/png'))).toEqual({
      ok: false,
      reason: 'BAD_TEXTURE_MIME',
    });
    expect(parseGlb(glbWithEmbeddedImage(html, 'image/png'))).toEqual({
      ok: false,
      reason: 'BAD_TEXTURE_MIME',
    });
  });

  it('gerçek JPEG embedded bufferView kabul edilir', async () => {
    const jpeg = await buildJpeg(1, 1);
    expect(parseGlb(glbWithEmbeddedImage(jpeg, 'image/jpeg')).ok).toBe(true);
  });
});
