---
name: upload-media-security
description: Secure upload pipeline for images, GLB/GLTF and audio.
compatibility: opencode
---

Mandatory fail-closed order:
1. authentication + RBAC
2. extension allowlist
3. server-detected MIME validation
4. magic-byte validation
5. size limit
6. random server-generated filename
7. type-specific validation
8. metadata/EXIF cleanup where applicable
9. malware scan
10. quarantine until approved/publishable
11. checksum persistence
12. audit log

Allowed:
- images: JPEG, PNG, WebP, AVIF; SVG disabled by default
- models: GLB, GLTF; GLB preferred
- audio: MP3, AAC, WAV, M4A

Type-specific:
- images => dimensions
- audio => duration + language whitelist
- GLB/GLTF => parse safely, poster, polygon/texture limits, external dependency allowlist

Public publication requires successful security state. Quarantine storage must not be publicly accessible. Never use user filename as a storage path.
