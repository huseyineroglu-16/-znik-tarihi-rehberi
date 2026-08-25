---
name: sponsor-ranking
description: Secure sponsor ranking and recommendation rules.
compatibility: opencode
---

Server-side only.

Validate: citySlug, userLocation, type, radiusMeters, limit, lang, openNowOnly, showSponsored.

Candidate filters:
- correct city
- published place
- allowed category
- distance <= max radius
- active sponsorship within start/end dates

Distance uses Haversine. Sponsor boost is never client-controlled.

Limits:
- maxSponsoredResults = 3
- maxSponsoredRatio = 0.3
- nearest organic result must not be hidden solely by sponsorship
- sponsor label is mandatory and localized
- historical content/ranking must remain independent of sponsorship

Analytics must not contain PII or precise persistent location.
All sponsorship changes are audited.
