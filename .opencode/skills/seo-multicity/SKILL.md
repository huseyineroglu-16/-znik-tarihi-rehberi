---
name: seo-multicity
description: Secure multi-city URL, metadata, sitemap, robots, structured data and redirect rules.
compatibility: opencode
---

Use for all public route/SEO work covered by spec.md §13.

URL and routing:
- Validate citySlug/siteSlug/routeSlug/placeSlug through allowlist or DB lookup.
- Enforce lowercase URL-safe slugs and reject traversal/double-slash/encoded bypass forms.
- Unknown city/site resources fail closed with safe 404 behavior.
- Draft/unpublished content must never become publicly reachable by guessing a URL.
- Canonical redirects are generated from internal route data only; query parameters cannot rewrite redirect targets.
- Approved legacy redirects include /eser/:slug, /site/:slug and the QR alias /:city/e/:slug only when they resolve to a known internal canonical URL.
- Never accept user-controlled absolute redirect targets.

Canonical and alternate metadata:
- Build canonical URLs server-side from a trusted configured origin/host.
- Never derive canonical host from request/query/body input without trusted-host validation.
- Emit hreflang only for the city's supported languages.
- Emit x-default exactly where the route has a valid default-language target.
- Canonical and alternate URLs must resolve to published, valid routes.

Sitemap:
- Include only published cities and published public content.
- Never include admin, draft, unpublished or internal endpoints.
- Apply cache invalidation/revalidation when publication state or URL-bearing content changes.
- Keep sitemap generation deterministic and bounded.

robots.txt:
- Allow intended public content.
- Disallow /admin, /api/admin and other sensitive internal endpoints.
- Do not use robots.txt as an authorization mechanism; sensitive routes remain server-protected.

Structured data:
- Generate JSON-LD from validated/sanitized server data only.
- Escape/serialize values safely; never concatenate raw admin/user HTML into script text.
- Validate fields such as openingHours and priceRange against their allowed schema before emission.
- Do not inject external executable scripts through structured data.

Meta/social tags:
- Sanitize and length-limit title/metaDescription and other text metadata.
- og:url must use the trusted canonical URL.
- og:image may reference only approved CDN/storage domains.
- Metadata for unpublished content must not be exposed publicly.

Review expectations:
- Test canonical uniqueness, hreflang coverage, x-default, sitemap leakage, robots rules, JSON-LD escaping and all legacy redirects.
