# Graph Report - İznik Tarihi Rehberi  (2026-09-01)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 4819 nodes · 12587 edges · 207 communities (136 shown, 71 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 312 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `e6e97baf`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- mapbox-gl-csp-worker.js
- prisma.ts
- requireRole
- i
- providers/types.ts
- .get
- .push
- ApiError
- public-queries.ts
- .addFeature
- resize
- ._parseAfterHD
- .handleFeature
- writeAuditLog
- authorization-matrix.test.ts
- PbfWriter
- requireAdminPageSession
- map-models/__tests__/route.test.ts
- K
- resetRateLimitStoreForTests
- page-metadata.ts
- .toString
- LngLat
- storage.ts
- config.ts
- isAllowedCdnUrl
- admin/__tests__/helpers.ts
- RouteBuilderClient.tsx
- publish/route.ts
- Globe
- LanguageCode
- DEMData
- SitesManager.tsx
- resolveCityPageContext
- SegmentVector
- StyleLayer
- ranking.ts
- SymbolPropertyBinderUBO
- PlacesManager.tsx
- Transitionable
- city-map-data.ts
- storage/web.ts
- .parse
- SymbolInstanceStruct
- RuntimeError
- SymbolBucket
- admin-ui/types.ts
- adminApiFetch
- .concat
- mapbox-adapter.ts
- compilerOptions
- .destroy
- sites/[id]/route.ts
- geolocation/web.ts
- br
- rate-limit.ts
- offroute.ts
- parse-audio.ts
- xe
- Collision Grid Index
- RouteNavigator.tsx
- navigator-core.ts
- Vm
- .outputDefined
- upload-forms.ts
- Aabb
- ClipBucket
- SymbolStyleLayer
- SplayTree
- PlacedSymbolStruct
- routes.test.ts
- MapView.tsx
- dependencies
- StructArray
- FormatExpression
- PbfReader
- FakeElement
- parse-model.ts
- optimize.ts
- Literal
- .readVarint
- .constructor
- MediaStatusList.tsx
- admin/sites/__tests__/sites.test.ts
- Supercluster
- navigator-core.test.ts
- mapbox-directions.ts
- devDependencies
- bi
- PatternConstantBinder
- EvaluationContext
- .parse
- MapboxRasterLayer
- malware-scan.ts
- .toPremultipliedRenderColor
- ElevationFeature
- admin/cities/__tests__/cities.test.ts
- sponsorships.test.ts
- DashboardMetrics.tsx
- csrf.ts
- .populate
- FillBucket
- CollisionBoxStruct
- CompositeExpressionBinder
- ElevatedStructures
- FillHDExtension
- MapHandle
- RGBAImage
- .constructBridgeStructures
- places.test.ts
- endpoints.ts
- canonicalOriginOrNull
- csp.test.ts
- ProgramConfiguration
- .constructor
- SymbolAppearance
- SymbolHDExtension
- publish-unpublish.test.ts
- sw.test.ts
- simplify.ts
- Evented
- .replace
- CircleBucket
- StructArrayLayout4f16
- createRouteNavigatorController
- polyline.ts
- package.json
- scripts
- Scheduler
- BuildingBucket
- CustomStyleLayer
- .addGeometry
- GeoJSONRT
- GroundEffect
- Layout
- OverscaledTileID
- PatternCompositeBinder
- PerModelAttributes
- media-list.test.ts
- redact.ts
- metadata.ts
- CollatorExpression
- .constructor
- Coercion
- FeaturePositionMap
- FillExtrusionWallStruct
- FootprintSegmentArray
- RasterArrayTileWorkerSource
- SymbolBuffers
- sw.js
- app/layout.tsx
- RouteNavigatorController
- mapbox-directions.test.ts
- sponsor-scenarios.test.ts
- PossiblyEvaluatedPropertyValue
- .createArrays
- KDBush
- ImageId
- LineAtlas
- CategoriesManager
- Data Model Spec
- CanonicalTileID
- RenderColor
- Var
- nearby.test.ts
- sitemap.test.ts
- admin-static-scan.test.ts
- backend_api
- orchestrator
- GeoJSONWorkerSource
- NumberFormat
- static-scan.test.ts
- publish-gate.ts
- Texture
- Tiled3dModelWorkerSource
- copy-mapbox-worker.js
- AdminLoginPage
- docs/architecture.md
- manifest.test.ts
- force-reset-mfa.ts
- reset-totp-lock.ts
- admin/layout.tsx
- infra_deployment
- map_3d_pwa
- public_web
- @prisma/client
- setup-dev.sh
- audit-migration.test.ts
- mapbox-gl-csp.d.ts
- ADR-0001: Next.js App Router + TypeScript
- ADR-0003: Admin Auth
- ADR-0010: Mapbox Directions Coordinate Transfer
- Canonical Ownership Map
- Project Core Spec
- Security Core Spec
- Admin Auth & RBAC Spec
- Upload & Media Security Spec
- PWA Icon 192x192
- PWA Icon 512x512
- Offline Fallback Page

## God Nodes (most connected - your core abstractions)
1. `ApiError` - 140 edges
2. `prisma` - 94 edges
3. `i()` - 75 edges
4. `writeAuditLog()` - 69 edges
5. `requireRole()` - 68 edges
6. `K()` - 62 edges
7. `requireRoleErrorResponse()` - 62 edges
8. `validateDbId()` - 58 edges
9. `r()` - 58 edges
10. `withApiHandler()` - 57 edges

## Surprising Connections (you probably didn't know these)
- `PageMetadataInput` --references--> `LanguageCode`  [EXTRACTED]
  src/lib/seo/page-metadata.ts → src/lib/providers/types.ts
- `Model3DViewerProps` --references--> `LanguageCode`  [EXTRACTED]
  src/components/model3d/Model3DViewer.tsx → src/lib/providers/types.ts
- `AudioNarrationProps` --references--> `LanguageCode`  [EXTRACTED]
  src/components/audio/AudioNarration.tsx → src/lib/providers/types.ts
- `CollectionPanelProps` --references--> `LanguageCode`  [EXTRACTED]
  src/components/collection/CollectionPanel.tsx → src/lib/providers/types.ts
- `OfflinePackagesPanelProps` --references--> `LanguageCode`  [EXTRACTED]
  src/components/offline/OfflinePackagesPanel.tsx → src/lib/providers/types.ts

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Security Core Framework** — docs_spec_01_security_core, docs_spec_02_admin_auth_rbac, docs_spec_06_upload_media_security, docs_spec_12_privacy_kvkk [EXTRACTED 0.95]
- **Canonical Ownership Enforcement** — opencode_skills_canonical_infrastructure_ownership_skill_canonical_ownership, opencode_agents_orchestrator, opencode_agents_implementer, opencode_agents_security_reviewer [EXTRACTED 1.00]
- **Data Persistence Layer** — docs_architecture_prisma, docs_decisions_adr_0002, docs_spec_03_data_model [EXTRACTED 1.00]
- **Multi-city SEO and Content Flow** — opencode_agents_public_web, opencode_agents_admin_frontend, opencode_agents_backend_api, opencode_skills_seo_multicity_skill_seo_multicity [EXTRACTED 1.00]
- **Security Release Gate** — opencode_agents_orchestrator, opencode_agents_security_reviewer, opencode_agents_qa_tester, opencode_agents_infra_deployment [EXTRACTED 1.00]

## Communities (207 total, 71 thin omitted)

### Community 0 - "mapbox-gl-csp-worker.js"
Cohesion: 0.02
Nodes (130): abortTile(), ag(), ah(), angleWith(), angleWithSep(), ao(), as(), bind() (+122 more)

### Community 1 - "prisma.ts"
Cohesion: 0.03
Nodes (124): RFC-6238, main(), prisma, auditLoginFailure(), buildOtpauthUrl(), ensureTotpSecret(), generic401(), GENERIC_CREDENTIALS_ERROR (+116 more)

### Community 2 - "requireRole"
Cohesion: 0.05
Nodes (133): GET, CATEGORY_SELECT, CategoryRecord, DELETE, GET, loadCategory(), PATCH, PATCH_ALLOWED_FIELDS (+125 more)

### Community 3 - "i"
Cohesion: 0.06
Nodes (83): a(), aa(), b(), bl(), bo(), c(), ca(), ci() (+75 more)

### Community 4 - "providers/types.ts"
Cohesion: 0.03
Nodes (59): RFC-4122, AudioNarration(), AudioNarrationProps, formatMinutes(), NarrationTrack, CollectionPanel(), CollectionPanelProps, toSlugList() (+51 more)

### Community 5 - ".get"
Cohesion: 0.04
Nodes (30): al(), DataConstantProperty, DEMSampler, EvaluationParameters, fa(), FeatureAppearances, ga(), getDefaultProgramParams() (+22 more)

### Community 6 - ".push"
Cohesion: 0.03
Nodes (45): bg(), cd(), cs(), dg(), eg(), Feature, FeatureIndex, FeatureWrapper (+37 more)

### Community 7 - "ApiError"
Cohesion: 0.05
Nodes (77): ALLOWED_QUERY_PARAMS, GET, queryError(), ALLOWED_QUERY_PARAMS, AUDIT_RESULTS, LOG_SELECT, queryError(), POST (+69 more)

### Community 8 - "public-queries.ts"
Cohesion: 0.07
Nodes (66): GET, GET, GET, haversineMeters(), GET, GET, GET, GET (+58 more)

### Community 9 - ".addFeature"
Cohesion: 0.05
Nodes (47): add(), Anchor, angleTo(), bf(), Bm(), Cf(), createBucket(), dist() (+39 more)

### Community 10 - "resize"
Cohesion: 0.04
Nodes (17): resize(), StructArrayLayout11f44, StructArrayLayout1i2, StructArrayLayout1ul3ui12, StructArrayLayout2f1f2i16, StructArrayLayout2f9i15ui1ul4f1ub1ui80, StructArrayLayout2i2ui8, StructArrayLayout3i2f2ui3ul3ui2f3ub1ul1i1ub60 (+9 more)

### Community 11 - "._parseAfterHD"
Cohesion: 0.04
Nodes (26): Actor, AJAXError, bd(), CollisionBoxArray, DedupedRequest, DictionaryCoder, ha(), ho() (+18 more)

### Community 12 - ".handleFeature"
Cohesion: 0.04
Nodes (25): Ac(), AtlasContentDescriptor, Au(), bc(), bu(), CircleHDExtension, ec(), EdgeIterator (+17 more)

### Community 13 - "writeAuditLog"
Cohesion: 0.11
Nodes (50): ALLOWED_FORM_FIELDS, AUDIO_TYPE_MAP, POST, POST, ALLOWED_FORM_FIELDS, POST, ALLOWED_FORM_FIELDS, POST (+42 more)

### Community 14 - "authorization-matrix.test.ts"
Cohesion: 0.05
Nodes (53): applyPublicWhere(), approve(), auditCreate, CITY, cityAccessFindUnique, cityFindFirst, cityFindUnique, create (+45 more)

### Community 15 - "PbfWriter"
Cohesion: 0.08
Nodes (15): cu(), du(), fu(), GeoJSONWrapper, gu(), hu(), kg(), LayerWrapper (+7 more)

### Community 16 - "requireAdminPageSession"
Cohesion: 0.12
Nodes (31): AdminAnalyticsPage(), AdminAuditLogsPage(), AdminCategoriesPage(), AdminCitiesPage(), AdminEventsPage(), ProtectedAdminLayout(), AdminOfflinePackagesPage(), AdminDashboardPage() (+23 more)

### Community 17 - "map-models/__tests__/route.test.ts"
Cohesion: 0.06
Nodes (43): auditCreate, cityAccessFindUnique, cityFindUnique, create, deleteAudio, ROUTE_CTX, sessionFindUnique, sessionUpdate (+35 more)

### Community 18 - "K"
Cohesion: 0.06
Nodes (14): BorderCentroidData, clone(), de(), eu(), FillExtrusionBucket, K(), Lc(), PartData (+6 more)

### Community 19 - "resetRateLimitStoreForTests"
Cohesion: 0.04
Nodes (35): auditCreate, makeRequest(), post(), RESET_TOKEN, ROUTE_CTX, sessionUpdateMany, userFindUnique, userUpdate (+27 more)

### Community 20 - "page-metadata.ts"
Cohesion: 0.07
Nodes (35): CityPage(), RoutesPage(), cityFindFirst, PUBLISHED_CITY, ROUTE_DETAIL, ROUTE_LIST, routeFindFirst, routeFindMany (+27 more)

### Community 21 - ".toString"
Cohesion: 0.07
Nodes (26): am(), cm(), enforceCacheSizeLimit(), getCenter(), getEventId(), getMapInstanceId(), getSession(), getSessionAPI() (+18 more)

### Community 22 - "LngLat"
Cohesion: 0.06
Nodes (5): Equirectangular, LngLat, LngLatBounds, pl(), Projection

### Community 23 - "storage.ts"
Cohesion: 0.07
Nodes (18): GET, storage, applyCorsHeaders(), applyPublicAssetCorsHeaders(), buildPreflightResponse(), getAllowedOrigins(), createDefaultStorage(), globalForStorage (+10 more)

### Community 24 - "config.ts"
Cohesion: 0.07
Nodes (38): nextConfig, AUDIO_EXTENSION_MIME, AUDIO_EXTENSIONS, AUDIO_MIMES, DEFAULT_GLTF_ALLOWED_EXTENSIONS, DimensionLimits, getImageDimensionLimits(), getMarkerIconDimensionLimits() (+30 more)

### Community 25 - "isAllowedCdnUrl"
Cohesion: 0.09
Nodes (31): metadata, ThreeDViewerPage(), SiteDetailPage(), cityFindFirst, pageProps(), PUBLISHED_CITY, PUBLISHED_SITE, renderPage() (+23 more)

### Community 26 - "admin/__tests__/helpers.ts"
Cohesion: 0.05
Nodes (33): accessFindMany, eventCount, eventGroupBy, sessionFindUnique, sessionUpdate, CTX, logCount, logFindMany (+25 more)

### Community 27 - "RouteBuilderClient.tsx"
Cohesion: 0.08
Nodes (33): CityOverlayHost(), CURRENT_POSITION_TIMEOUT_MS, mergeRouteMarkers(), NavigatorSession, resolveStart(), RouteBuilderClient(), handleNavigate(), RouteBuilderEmbeddedOptions (+25 more)

### Community 28 - "publish/route.ts"
Cohesion: 0.10
Nodes (35): POST, fetchMediaRecord(), MEDIA_MALWARE_SCAN_STATUSES, MEDIA_MODERATION_STATUSES, MediaChecksumField, MediaListItem, MediaListWhere, MediaModerationStateUpdate (+27 more)

### Community 29 - "Globe"
Cohesion: 0.08
Nodes (19): Bp(), Dl(), Globe, Jd(), Lt(), Mercator, MercatorCoordinate, na() (+11 more)

### Community 30 - "LanguageCode"
Cohesion: 0.11
Nodes (28): PageProps, ResolvedSitePage, generateMetadata(), PageProps, resolveRoutePage(), RouteDetailPage(), AppBar(), CityNav() (+20 more)

### Community 31 - "DEMData"
Cohesion: 0.08
Nodes (8): DEMData, DemMinMaxQuadTree, Float32Image, getImageData(), hasCanvasFingerprintNoise(), MipLevel, MRTDecodingBatch, RasterDEMTileWorkerSource

### Community 32 - "SitesManager.tsx"
Cohesion: 0.11
Nodes (33): AdminSitesPage(), MediaRowActions(), buildSitePayload(), EMPTY_FORM, SiteFormState, SitesManager(), handleSubmit(), translationsPayload() (+25 more)

### Community 33 - "resolveCityPageContext"
Cohesion: 0.11
Nodes (28): generateMetadata(), DownloadPage(), generateMetadata(), ExplorePage(), firstParamValue(), generateMetadata(), CollectionPage(), generateMetadata() (+20 more)

### Community 34 - "SegmentVector"
Cohesion: 0.08
Nodes (10): BuildingBloomGeometry, FillExtrusionWallArray, ProgramConfigurationSet, SegmentVector, StructArrayLayout1ub1, StructArrayLayout2i4, StructArrayLayout2i4ub1f12, StructArrayLayout2ui4 (+2 more)

### Community 36 - "ranking.ts"
Cohesion: 0.08
Nodes (32): ALLOWED_CATEGORIES_BY_TYPE, ALLOWED_QUERY_PARAMS, BREAK_CATEGORIES, compareCandidates(), computeOrganicScore(), computeSponsorBoost(), DAY_ALIASES, DEFAULT_LIMIT (+24 more)

### Community 37 - "SymbolPropertyBinderUBO"
Cohesion: 0.13
Nodes (5): _copyFromFlat(), markHeaderDirty(), rightSizeForTransfer(), SymbolPropertyBinderUBO, writeDataDrivenBlock()

### Community 38 - "PlacesManager.tsx"
Cohesion: 0.11
Nodes (28): CategoryFormState, EMPTY_FORM, ConfirmButton(), FormError(), FormSuccess(), UploadResult, UploadVariant, EMPTY_PLACE (+20 more)

### Community 39 - "Transitionable"
Cohesion: 0.07
Nodes (6): PropertyValue, StylePropertyFunction, Transitionable, TransitionablePropertyValue, Transitioning, TransitioningPropertyValue

### Community 40 - "city-map-data.ts"
Cohesion: 0.11
Nodes (27): RouteCreatePage(), ADR-0010, CityOverlayHostProps, PLACE_CATEGORY_WHITELIST, RouteBuilderSite, RouteBuilderSelectionSheetProps, TRANSPORT_OPTIONS, RouteOverlayPanel() (+19 more)

### Community 41 - "storage/web.ts"
Cohesion: 0.08
Nodes (17): PackageRow, failureRequest(), fakeIndexedDb(), makeProvider(), successRequest(), createWebStorageProvider(), offlineStore(), IDBWrapper (+9 more)

### Community 42 - ".parse"
Cohesion: 0.15
Nodes (7): Ct(), gt(), n(), o(), mt(), ParsingContext, pt()

### Community 44 - "RuntimeError"
Cohesion: 0.07
Nodes (9): Assertion, At, AtInterpolated, Length, RuntimeError, Slice, wt(), xr() (+1 more)

### Community 46 - "admin-ui/types.ts"
Cohesion: 0.15
Nodes (27): ACTION_OPTIONS, AuditLogViewer(), RESULT_OPTIONS, sanitizeEntityTypeInput(), SiteCategorySelect(), withPagination(), AdminAuditLogRow, AdminCategoryRow (+19 more)

### Community 47 - "adminApiFetch"
Cohesion: 0.10
Nodes (21): PlacesManager(), handlePlaceSubmit(), handleSponsorSubmit(), RoutesManager(), buildPayload(), handleNameChange(), handleSave(), resetForm() (+13 more)

### Community 48 - ".concat"
Cohesion: 0.07
Nodes (7): AlphaImage, ColorMode, CompoundExpression, Let, NonPremultipliedRenderColor, s(), vs()

### Community 49 - "mapbox-adapter.ts"
Cohesion: 0.08
Nodes (16): createMapboxMapProvider(), buildMarkerElement(), removeRouteFromMap(), MARKER_ICON_GLYPHS, MARKER_KIND_CLASSES, resolveMarkerIcon(), resolveMarkerKind(), ROUTE_LINE_PAINT (+8 more)

### Community 50 - "compilerOptions"
Cohesion: 0.07
Nodes (28): dom, dom.iterable, esnext, next-env.d.ts, .next/types/**/*.ts, node_modules, **/*.ts, **/*.tsx (+20 more)

### Community 51 - ".destroy"
Cohesion: 0.08
Nodes (8): Bh(), ElevatedFillBufferData, Fh(), FrcSegmentData, kh(), Oh(), StructArrayLayout1f4, Vh()

### Community 52 - "sites/[id]/route.ts"
Cohesion: 0.13
Nodes (19): DELETE, GET, loadSite(), PATCH_ALLOWED_FIELDS, rejectTranslatorFieldEscalation(), RESTORATION_STATUSES, SITE_SELECT, SiteRecord (+11 more)

### Community 53 - "geolocation/web.ts"
Cohesion: 0.10
Nodes (16): NavigatorDeps, Harness, fakeGeolocationApi(), providerWithCoords(), createWebGeolocationProvider(), read(), requireApi(), GeolocationError (+8 more)

### Community 54 - "br"
Cohesion: 0.10
Nodes (11): Ar(), br(), Er(), ImagePosition, or(), ParsingError, StyleExpression, vr() (+3 more)

### Community 55 - "rate-limit.ts"
Cohesion: 0.13
Nodes (19): Bucket, buildRateLimitKey(), BASE_RULES, BaseRule, getRateLimitRule(), parsePositiveInt(), RateLimitKeyName, RateLimitRule (+11 more)

### Community 56 - "offroute.ts"
Cohesion: 0.12
Nodes (22): pointToPolylineMeters(), pointToSegmentMeters(), PolylineDistanceResult, project(), toRad(), evaluateOffRoute(), INITIAL_OFF_ROUTE_STATE, OFF_ROUTE_BREACH_DURATION_MS (+14 more)

### Community 57 - "parse-audio.ts"
Cohesion: 0.13
Nodes (20): AAC_SAMPLE_RATES, AudioParseResult, BITRATES_V1_L1, BITRATES_V1_L2, BITRATES_V1_L3, BITRATES_V2_L1, BITRATES_V2_L23, fourCC() (+12 more)

### Community 58 - "xe"
Cohesion: 0.09
Nodes (13): Albers, be(), Cp(), EqualEarth, LambertConformalConic, NaturalEarth, ol(), Pp() (+5 more)

### Community 59 - "Collision Grid Index"
Cohesion: 0.14
Nodes (3): FeatureIndexArray, FeatureIndexStruct, GridIndex

### Community 60 - "RouteNavigator.tsx"
Cohesion: 0.12
Nodes (22): MapUserLocationView, INITIAL_NAVIGATOR_STATE, routeBounds(), RouteNavigatorState, buildNavigatorMapProps(), formatDistance(), formatDuration(), LABELS (+14 more)

### Community 61 - "navigator-core.ts"
Cohesion: 0.12
Nodes (24): buildPlan(), GpsStatus, InternalPlan, isNonNegativeFinite(), isValidLatLng(), legIndexForSegment(), MIN_LOCATION_INTERVAL_MS, NavigatorConfig (+16 more)

### Community 62 - "Vm"
Cohesion: 0.13
Nodes (8): Gm(), Hm(), jm(), Nn(), SectionOptions, TaggedString, Vm(), Vn()

### Community 63 - ".outputDefined"
Cohesion: 0.08
Nodes (4): Case, Coalesce, FormatSectionOverride, Step

### Community 64 - "upload-forms.ts"
Cohesion: 0.14
Nodes (18): handleSubmit(), ROUTE_AUDIOS, ROUTE_MAP_MODELS, ROUTE_SITE_MODELS, TRANSLATIONS, appendIfNotNull(), appendIfValue(), AUDIO_TYPE_LABELS (+10 more)

### Community 65 - "Aabb"
Cohesion: 0.14
Nodes (4): Aabb, El(), Ep(), Sl()

### Community 66 - "ClipBucket"
Cohesion: 0.09
Nodes (4): Ap(), ClipBucket, FillBufferData, Tiled3dModelFeature

### Community 67 - "SymbolStyleLayer"
Cohesion: 0.12
Nodes (3): _handleOverridablePaintPropertyUpdate(), op(), SymbolStyleLayer

### Community 70 - "routes.test.ts"
Cohesion: 0.09
Nodes (18): accessFindMany, auditCreate, cityAccessFindUnique, cityFindUnique, ID_CTX, photoPointFindMany, placeFindMany, routeCount (+10 more)

### Community 71 - "MapView.tsx"
Cohesion: 0.13
Nodes (12): createFitBoundsOnce(), FitBoundsOnce, isInternalCityPath(), LoadState, MapCanvas(), MapView(), MapViewProps, BBOX (+4 more)

### Community 72 - "dependencies"
Cohesion: 0.10
Nodes (21): @google/model-viewer, mapbox-gl, next, @node-rs/argon2, otpauth, dependencies, @google/model-viewer, mapbox-gl (+13 more)

### Community 73 - "StructArray"
Cohesion: 0.13
Nodes (3): BuildingGeometry, ef(), StructArray

### Community 74 - "FormatExpression"
Cohesion: 0.10
Nodes (5): FormatExpression, Formatted, FormattedSection, Match, xt()

### Community 76 - "FakeElement"
Cohesion: 0.10
Nodes (4): CONTAINER, FakeElement, INIT, { mapInstance, markerInstances, MapboxMarker, mapboxglMock, mapSources }

### Community 77 - "parse-model.ts"
Cohesion: 0.16
Nodes (20): getModelStructuralLimits(), DATA_IMAGE_MIME_WHITELIST, embeddedMime(), GltfJson, imageBufferViewBytes(), integerField(), isAvif(), isJpeg() (+12 more)

### Community 78 - "optimize.ts"
Cohesion: 0.17
Nodes (16): ADR-0010, splitGeometryIntoLegs(), expectedWaypoints(), OptimizedRoute, RouteLeg, haversineMeters(), legBetween(), MAX_ROUTE_STOPS (+8 more)

### Community 79 - "Literal"
Cohesion: 0.11
Nodes (4): bt(), Distance, Literal, Within

### Community 80 - ".readVarint"
Cohesion: 0.24
Nodes (7): hg(), Ja(), jg(), lu(), Ng(), VectorTileFeature, VectorTileLayer

### Community 81 - ".constructor"
Cohesion: 0.11
Nodes (5): PlacedSymbolArray, StructArrayLayout1ul4, StructArrayLayout3i3f20, StructArrayLayout4i4ui4i24, StructArrayLayout6f24

### Community 82 - "MediaStatusList.tsx"
Cohesion: 0.19
Nodes (14): AdminAudiosPage(), AdminModelsPage(), AdminPlacesPage(), MediaStatusList(), MediaUploadForm(), BadgeTone, PublishedBadge(), StatusBadge() (+6 more)

### Community 83 - "admin/sites/__tests__/sites.test.ts"
Cohesion: 0.11
Nodes (14): accessFindMany, auditCreate, CITY_BBOX, cityAccessFindUnique, cityFindUnique, ID_CTX, sessionFindUnique, sessionUpdate (+6 more)

### Community 84 - "Supercluster"
Cohesion: 0.21
Nodes (3): lg(), Supercluster, ug()

### Community 85 - "navigator-core.test.ts"
Cohesion: 0.16
Nodes (14): OPTIMIZE_TIMEOUT_MS, OptimizeInvalidResponseError, OptimizeServiceError, OptimizeTransportError, parseSafeErrorMessage(), fetchOptimize(), breachRead(), createHarness() (+6 more)

### Community 86 - "mapbox-directions.ts"
Cohesion: 0.16
Nodes (13): DirectionsLegSummary, DirectionsSegment, errorMessage(), extractSafeCode(), fetchOnce(), fetchWithRetry(), formatCoordinate(), isValidLatLng() (+5 more)

### Community 87 - "devDependencies"
Cohesion: 0.12
Nodes (17): devDependencies, prisma, tsx, @types/node, @types/react, @types/react-dom, @types/three, typescript (+9 more)

### Community 88 - "bi"
Cohesion: 0.20
Nodes (11): ae(), ai(), bi(), ei(), hi(), ii(), ni(), oi() (+3 more)

### Community 89 - "PatternConstantBinder"
Cohesion: 0.12
Nodes (4): PatternConstantBinder, Uniform, Uniform1f, Uniform4ui

### Community 90 - "EvaluationContext"
Cohesion: 0.12
Nodes (4): Config, EvaluationContext, qi(), zi()

### Community 91 - ".parse"
Cohesion: 0.13
Nodes (3): ElevationFeatureParser, PropertyParser, VersionSchema

### Community 92 - "MapboxRasterLayer"
Cohesion: 0.20
Nodes (3): MapboxRasterLayer, MapboxRasterTile, MRTError

### Community 93 - "malware-scan.ts"
Cohesion: 0.20
Nodes (10): assertResolvedHostIsPublic(), EicarMockScanner, ExternalMalwareScanner, globalForScanner, isBlockedIpLiteral(), isBlockedScannerHost(), MalwareScanner, parseAllowedHosts() (+2 more)

### Community 94 - ".toPremultipliedRenderColor"
Cohesion: 0.13
Nodes (4): Color, ConstantBinder, PremultipliedRenderColor, UniformColor

### Community 95 - "ElevationFeature"
Cohesion: 0.13
Nodes (7): ElevationFeature, ElevationFeatures, j(), Ku(), ld(), Qu(), Ray2D

### Community 96 - "admin/cities/__tests__/cities.test.ts"
Cohesion: 0.12
Nodes (12): accessFindMany, auditCreate, cityAccessFindUnique, cityCount, cityCreate, cityDelete, cityFindMany, cityFindUnique (+4 more)

### Community 97 - "sponsorships.test.ts"
Cohesion: 0.12
Nodes (12): auditCreate, cityAccessFindUnique, PLACE_CTX, placeFindUnique, sessionFindUnique, sessionUpdate, SPONSOR_CTX, sponsorshipCreate (+4 more)

### Community 98 - "DashboardMetrics.tsx"
Cohesion: 0.19
Nodes (12): DashboardMetrics(), MetricsState, AnalyticsCard, analyticsSummaryToCards(), EVENT_LABELS, finiteNumber(), SPONSOR_EVENT_SET, SUMMARY_FIXTURE (+4 more)

### Community 99 - "csrf.ts"
Cohesion: 0.23
Nodes (13): buildCsrfCookie(), CSRF_COOKIE_NAME, CSRF_HEADER_NAME, CsrfRequestLike, CsrfValidationResult, get(), getCsrfSecret(), isCsrfTokenWellFormed() (+5 more)

### Community 103 - "CompositeExpressionBinder"
Cohesion: 0.17
Nodes (3): CompositeExpressionBinder, Ir(), SourceExpressionBinder

### Community 107 - "RGBAImage"
Cohesion: 0.20
Nodes (3): ImageAtlas, RGBAImage, ys()

### Community 109 - "places.test.ts"
Cohesion: 0.14
Nodes (11): accessFindMany, auditCreate, cityAccessFindUnique, cityFindUnique, placeCount, placeCreate, placeDelete, placeFindMany (+3 more)

### Community 110 - "endpoints.ts"
Cohesion: 0.19
Nodes (10): LogoutButton(), handleLogout(), ADMIN_API, ADMIN_MEDIA_ACTIONS, ADMIN_MEDIA_TYPES, AdminMediaAction, AdminMediaType, ADR-0009 (+2 more)

### Community 111 - "canonicalOriginOrNull"
Cohesion: 0.23
Nodes (8): createWebShareProvider(), isInternalCanonicalUrl(), ShareOutcome, ShareProvider, ShareRequest, canonicalOriginOrNull(), httpsOriginOrNull(), trustedSiteOrigin()

### Community 112 - "csp.test.ts"
Cohesion: 0.26
Nodes (9): applySecurityHeaders(), buildContentSecurityPolicy(), cdnOrigin(), isProduction(), SecurityHeaderProfile, nonceOf(), parseDirectives(), config (+1 more)

### Community 114 - ".constructor"
Cohesion: 0.17
Nodes (3): ElevationPortalGraph, StructArrayLayout2i1f8, StructArrayLayout3i8

### Community 117 - "publish-unpublish.test.ts"
Cohesion: 0.15
Nodes (10): audioFindUnique, audioUpdate, auditCreate, cityAccessFindUnique, ctx(), mapModelFindUnique, mapModelUpdate, sessionFindUnique (+2 more)

### Community 118 - "sw.test.ts"
Cohesion: 0.21
Nodes (4): createSwHarness(), FakeCache, requestUrl(), SW_SOURCE

### Community 119 - "simplify.ts"
Cohesion: 0.28
Nodes (10): douglasPeucker(), GEOMETRY_SIMPLIFY_TOLERANCE_M, MAX_ROUTE_GEOMETRY_POINTS, pointToSegmentMeters(), RouteGeometrySimplifyOptions, simplifyRouteLegGeometries(), toRad(), uniformThin() (+2 more)

### Community 120 - "Evented"
Cohesion: 0.23
Nodes (5): an(), Event, Evented, setImages(), spriteLoaded()

### Community 121 - ".replace"
Cohesion: 0.24
Nodes (8): ba(), Dm(), getLayerIndex(), Pm(), setLayers(), StyleLayerIndex, updateLayers(), va()

### Community 123 - "StructArrayLayout4f16"
Cohesion: 0.17
Nodes (3): CollisionBuffers, StructArrayLayout2ub4f20, StructArrayLayout4f16

### Community 124 - "createRouteNavigatorController"
Cohesion: 0.39
Nodes (10): createRouteNavigatorController(), acceptRead(), applyPlan(), offerRead(), onGeolocationUpdate(), optimizeInitial(), recomputeProgress(), reroute() (+2 more)

### Community 125 - "polyline.ts"
Cohesion: 0.26
Nodes (9): codeAt(), decodePolyline(), PolylineDecodeError, PolylinePrecision, readVarint(), VarintRead, zigzagDecode(), GOOGLE_EXAMPLE_P5_POINTS (+1 more)

### Community 126 - "package.json"
Cohesion: 0.18
Nodes (10): description, engines, node, name, postcss, overrides, next, sharp (+2 more)

### Community 127 - "scripts"
Cohesion: 0.18
Nodes (11): scripts, build, copy:mapbox-worker, db:seed, dev, postinstall, prisma:generate, prisma:validate (+3 more)

### Community 138 - "media-list.test.ts"
Cohesion: 0.18
Nodes (9): accessFindMany, audioCount, audioFindMany, auditCreate, cityAccessFindUnique, sessionFindUnique, sessionUpdate, siteModelCount (+1 more)

### Community 139 - "redact.ts"
Cohesion: 0.29
Nodes (8): isSensitiveKey(), JsonSafe, REDACT_LIMITS, redactAuditData(), REDACTED_PLACEHOLDER, redactValue(), SENSITIVE_KEY_PATTERNS, truncateString()

### Community 140 - "metadata.ts"
Cohesion: 0.35
Nodes (10): ascii3(), fourCC(), sanitizeAudio(), sanitizeByKind(), sanitizeImage(), sanitizeModel(), SanitizeResult, stripId3() (+2 more)

### Community 143 - "Coercion"
Cohesion: 0.22
Nodes (5): Coercion, Et(), pr(), Sr(), vt()

### Community 149 - "sw.js"
Cohesion: 0.28
Nodes (5): cacheFirst(), isCacheableResponse(), KNOWN_CACHES, networkFirst(), PRECACHE_URLS

### Community 150 - "app/layout.tsx"
Cohesion: 0.28
Nodes (4): metadata, metadataBase, viewport, ServiceWorkerRegistrar()

### Community 152 - "mapbox-directions.test.ts"
Cohesion: 0.28
Nodes (6): encodePolyline6(), fetchMock, jsonResponse(), okDirections(), P, RouteStopInput

### Community 153 - "sponsor-scenarios.test.ts"
Cohesion: 0.22
Nodes (5): RankingPlace, RankingSponsorship, cityFindFirst, NOW, placeFindMany

### Community 155 - ".createArrays"
Cohesion: 0.25
Nodes (3): GlyphOffsetArray, SymbolInstanceArray, SymbolLineVertexArray

### Community 159 - "CategoriesManager"
Cohesion: 0.25
Nodes (3): buildCategoryPayload(), CategoriesManager(), handleSubmit()

### Community 160 - "Data Model Spec"
Cohesion: 0.29
Nodes (7): ADR-0010 Detail, Prisma Schema, ADR-0002: PostgreSQL + Prisma, Data Model Spec, API Specification, Sponsor Ranking Spec, Privacy & KVKK Spec

### Community 164 - "nearby.test.ts"
Cohesion: 0.29
Nodes (4): CITY, cityFindFirst, placeFindMany, ROUTE_CTX

### Community 165 - "sitemap.test.ts"
Cohesion: 0.29
Nodes (6): CITY_ROW, cityFindMany, ROUTE_ROW, routeFindMany, SITE_ROW, siteFindMany

### Community 166 - "admin-static-scan.test.ts"
Cohesion: 0.38
Nodes (5): allFiles, codeOf(), ROOTS, stripComments(), walk()

### Community 167 - "backend_api"
Cohesion: 0.33
Nodes (6): admin_frontend, backend_api, api-security, audit-logging, auth-rbac, i18n-content-security

### Community 168 - "orchestrator"
Cohesion: 0.33
Nodes (6): architect, implementer, orchestrator, qa_tester, security_reviewer, canonical-infrastructure-ownership

### Community 172 - "publish-gate.ts"
Cohesion: 0.53
Nodes (4): assertPublishable(), isPublishable(), PublishGateRecord, PublishGateResult

### Community 175 - "copy-mapbox-worker.js"
Cohesion: 0.40
Nodes (4): { copyFileSync, existsSync }, { resolve }, SOURCE, TARGET

## Knowledge Gaps
- **753 isolated node(s):** `StatefulSession`, `StatefulUser`, `LockoutState`, `PasswordPolicyResult`, `AuthorizedRequestLike` (+748 more)
  These have ≤1 connection - possible missing edges or undocumented components.
- **71 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `prisma` connect `prisma.ts` to `requireRole`, `ApiError`, `public-queries.ts`, `media-list.test.ts`, `writeAuditLog`, `authorization-matrix.test.ts`, `requireAdminPageSession`, `map-models/__tests__/route.test.ts`, `resetRateLimitStoreForTests`, `page-metadata.ts`, `isAllowedCdnUrl`, `admin/__tests__/helpers.ts`, `sponsor-scenarios.test.ts`, `publish/route.ts`, `resolveCityPageContext`, `nearby.test.ts`, `sitemap.test.ts`, `ranking.ts`, `city-map-data.ts`, `sites/[id]/route.ts`, `routes.test.ts`, `admin/sites/__tests__/sites.test.ts`, `admin/cities/__tests__/cities.test.ts`, `sponsorships.test.ts`, `places.test.ts`, `publish-unpublish.test.ts`?**
  _High betweenness centrality (0.025) - this node is a cross-community bridge._
- **Why does `StyleLayer` connect `StyleLayer` to `mapbox-gl-csp-worker.js`, `ClipBucket`, `SymbolStyleLayer`, `Layout`, `Transitionable`, `._parseAfterHD`, `SymbolAppearance`, `.replace`?**
  _High betweenness centrality (0.024) - this node is a cross-community bridge._
- **Why does `SymbolBucket` connect `SymbolBucket` to `mapbox-gl-csp-worker.js`, `i`, `GeoJSONRT`, `.get`, `SymbolPropertyBinderUBO`, `FillBucket`, `SymbolStyleLayer`, `.addFeature`, `resize`, `K`, `.createArrays`?**
  _High betweenness centrality (0.014) - this node is a cross-community bridge._
- **Are the 26 inferred relationships involving `i()` (e.g. with `ci()` and `constructor()`) actually correct?**
  _`i()` has 26 INFERRED edges - model-reasoned connections that need verification._
- **What connects `StatefulSession`, `StatefulUser`, `LockoutState` to the rest of the system?**
  _753 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `mapbox-gl-csp-worker.js` be split into smaller, more focused modules?**
  _Cohesion score 0.016819827346143134 - nodes in this community are weakly interconnected._
- **Should `prisma.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.027122641509433963 - nodes in this community are weakly interconnected._