---
name: i18n-content-security
description: Canonical security policy for multilingual content, language whitelists and translation field sanitization.
compatibility: opencode
---

Use for every multilingual entity/content change.

Language policy:
- `supportedLangs` is an explicit whitelist; never trust arbitrary language identifiers from the client.
- `defaultLang` must belong to `supportedLangs`.
- API `lang` parameters and persisted `lang` fields are validated against the effective city/content whitelist.
- Unsupported languages fail closed or fall back only where the feature contract explicitly defines a safe fallback.

Translation content:
- Sanitize every translation field named by the spec before public rendering/storage acceptance as appropriate.
- Apply the same policy to title/name, short/long/story/child descriptions, transcript, notes, campaign/label and other localized metadata.
- Rich text is not implicitly allowed; if rich text is introduced, use an explicit strict sanitizer policy.
- Never let translated content bypass XSS/output-encoding rules through a locale-specific code path.

Formatting and locale safety:
- Validate locale-dependent structured fields before generating metadata/JSON-LD.
- Preserve safe text direction/RTL behavior without introducing raw HTML or unsafe markup.
- Keep translation validation centralized in the canonical server-side validation/content-security implementation.

Ownership:
- `backend-api` owns the canonical server-side translation validation/sanitization implementation.
- Frontend/admin agents must call the backend/content contract and must not create a competing sanitizer.

Tests:
- unsupported language
- missing default language
- XSS payload in each localized field class
- malformed localized structured data
- locale fallback/RTL regression where applicable
