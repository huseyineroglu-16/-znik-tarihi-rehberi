---
name: nextjs-security
description: Next.js route, rendering, URL and browser security rules.
compatibility: opencode
---

- Admin routes require authentication; middleware/layout checks do not replace handler/server-action authorization.
- Prefer Server Components where appropriate.
- Never expose server secrets to Client Components.
- Validate dynamic route params and slugs.
- Only internal/allowlisted redirects.
- Allowed URL schemes: http/https only where external links are intended.
- Reject javascript:, data:, file:, vbscript: and similar unsafe schemes.
- Use rel="noopener noreferrer" for external _blank links.
- Avoid dangerouslySetInnerHTML; sanitize before use if unavoidable.
- Image remote domains are allowlisted.
- Configure CSP, HSTS, nosniff, frame protection, Referrer-Policy and Permissions-Policy.
- Admin/authenticated responses are excluded from service-worker cache.
- Public metadata/canonical URLs use trusted host configuration, not user input.


For multi-city SEO/URL work, `seo-multicity` is the canonical policy; do not implement a parallel sitemap/robots/metadata/redirect policy here.
