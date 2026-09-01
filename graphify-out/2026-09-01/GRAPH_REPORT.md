# Graph Report - İznik Tarihi Rehberi  (2026-08-30)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 4809 nodes · 12459 edges · 201 communities (133 shown, 68 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 311 edges (avg confidence: 0.85)
- Token cost: 9,052 input · 2,356 output

## Graph Freshness
- Built from commit: `64e5b84e`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- Mapbox GL Worker Utilities
- Coordinate Projection Math
- City Management API
- Feature Appearance Evaluation
- Evaluation Context Logic
- Public Page Routes
- Web Analytics and Audio
- Circle Geometry Rendering
- GPS Navigation Core
- Border Intersection Logic
- Worker Actor Communication
- Elevation Data Parsing
- Memory Layout Management
- Media Moderation API
- Map View Components
- Location Routing API
- Feature Raycasting Logic
- Globe Elevation Processing
- Admin Audit Logging
- User Progress API
- Mapbox Directions Integration
- Color and Atlas Utilities
- API Middleware Utilities
- Tile ID Management
- Database Access Tests
- Geographic Coordinate Math
- Admin Query Handlers
- 3D Model Viewer
- Search Ranking Logic
- Route Builder Client
- Admin Dashboard Pages
- Prisma Database Integration
- Offline Storage UI
- Malware Scanning Service
- Sitemap Generation
- Admin Form Components
- DEM Data Processing
- Map Bucket Management
- Style Layer Properties
- Elevated Structure Geometry
- Authorization Matrix Tests
- Symbol Property Binding
- Symbol Instance Layout
- Feature Indexing Logic
- Authentication and Login
- Expression Parsing Logic
- Session Management
- Image and Text Positioning
- Fill Extrusion Layout
- DEM Elevation Sampling
- Site Detail Pages
- File Storage Service
- TypeScript Configuration
- Analytics Dashboard Metrics
- Off-Route Detection
- Audio Format Parsing
- Compound Expression Logic
- Route Detail Pages
- AABB Bounding Boxes
- Collision Grid Index
- Password and Seeding
- Raster Tile Processing
- Building Bloom Geometry
- Map Model Tests
- Audit Log UI
- Form Upload Logic
- Admin API Client
- 3D Model Parsing
- Auth Flow Tests
- Web Geolocation Provider
- Binary Data Reading
- Splay Tree Implementation
- Protobuf Reader
- Placed Symbol Layout
- Route Management Tests
- Project Dependencies
- Ground Effect Rendering
- Paint Property Updates
- Admin Media Management
- User Permissions Logic
- Next.js Configuration
- Supercluster Point Clustering
- Runtime Expression Evaluation
- Building Geometry Buffers
- Raster Layer Cache
- Public Upload Flow
- Symbol Array Layout
- Site Management Tests
- Procedural Cube Layer
- Development Dependencies
- Fill Bucket Rendering
- Literal Expression Parsing
- Legacy URL Redirects
- Collision Box Layout
- City Management Tests
- Sponsorship Management Tests
- CSRF Protection
- DOM Mocking Utilities
- Building Bucket Rendering
- Map Interaction Handler
- Expression Parsing
- Struct Array Layouts
- Property Transitions
- Place Data Access
- Route Navigation Controller
- Security Headers Middleware
- Building Mesh Generation
- Elevation Buffer Management
- GeoJSON Tile Loading
- Audio Route Testing
- Audio Publication Tests
- Service Worker Testing
- Route Geometry Simplification
- Anonymous ID Storage
- Circle Geometry Bucket
- Collision Buffer Management
- Shader Uniform Management
- Symbol Appearance Evaluation
- Admin Layout Navigation
- Login Route Testing
- Site Origin Resolution
- File Upload Validation
- Project Dependencies
- NPM Scripts
- Task Scheduler
- Program Configuration Management
- Custom Style Layers
- Layout Property Evaluation
- Model Instance Attributes
- Password Reset Testing
- Sensitive Data Redaction
- Login Lockout Logic
- Media Metadata Sanitization
- Locale Collator Expression
- Moderation Workflow Testing
- Event Emitter System
- Clip Geometry Bucket
- Composite Expression Binding
- Data Driven Properties
- Memory Layout Utilities
- Footprint Segment Serialization
- Symbol Vertex Buffers
- Service Worker Caching
- Service Worker Registration
- Feature Position Mapping
- Glyph and Symbol Layout
- Spatial Indexing Tree
- Image Expression Evaluation
- Line Dash Atlas
- 3D Model Worker
- API Acceptance Testing
- 3D Model Viewer
- Architecture Design Records
- Pattern Composite Binding
- Pattern Constant Binding
- Source Expression Binding
- Priority Queue Utility
- Admin Static Analysis
- Route Overlay UI
- Binary Asset Utilities
- System Architecture Modules
- Team Roles
- Fill Extrusion Geometry
- Number Format Expression
- Raster Tile Worker
- Static Code Scanning
- Assertion Expression Parsing
- Style Property Functions
- Mapbox Worker Deployment
- Admin Login Page
- Architecture Documentation
- Web App Manifest
- MFA Reset Script
- TOTP Lock Reset
- Admin Layout Metadata
- Infrastructure Deployment
- PWA Media Security
- Public Web SEO
- Prisma Client
- Data Transfer Finalization
- Development Environment Setup
- Audit Migration Testing
- Mapbox Type Definitions
- Next.js Architecture ADR
- Admin Auth ADR
- Coordinate Transfer ADR
- Ownership Mapping
- Core Project Specification
- Core Security Specification
- RBAC Security Specification
- Media Security Specification
- Small PWA Icon
- Large PWA Icon
- Offline Fallback Page

## God Nodes (most connected - your core abstractions)
1. `ApiError` - 139 edges
2. `prisma` - 94 edges
3. `i()` - 75 edges
4. `writeAuditLog()` - 66 edges
5. `K()` - 62 edges
6. `requireRole()` - 59 edges
7. `r()` - 58 edges
8. `withApiHandler()` - 56 edges
9. `LanguageCode` - 55 edges
10. `resolveTranslation()` - 55 edges

## Surprising Connections (you probably didn't know these)
- `AudioNarrationProps` --references--> `LanguageCode`  [EXTRACTED]
  src/components/audio/AudioNarration.tsx → src/lib/providers/types.ts
- `CollectionPanelProps` --references--> `LanguageCode`  [EXTRACTED]
  src/components/collection/CollectionPanel.tsx → src/lib/providers/types.ts
- `Model3DViewerProps` --references--> `LanguageCode`  [EXTRACTED]
  src/components/model3d/Model3DViewer.tsx → src/lib/providers/types.ts
- `OfflinePackagesPanelProps` --references--> `LanguageCode`  [EXTRACTED]
  src/components/offline/OfflinePackagesPanel.tsx → src/lib/providers/types.ts
- `PageMetadataInput` --references--> `LanguageCode`  [EXTRACTED]
  src/lib/seo/page-metadata.ts → src/lib/providers/types.ts

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Security Core Framework** — docs_spec_01_security_core, docs_spec_02_admin_auth_rbac, docs_spec_06_upload_media_security, docs_spec_12_privacy_kvkk [EXTRACTED 0.95]
- **Canonical Ownership Enforcement** — opencode_skills_canonical_infrastructure_ownership_skill_canonical_ownership, opencode_agents_orchestrator, opencode_agents_implementer, opencode_agents_security_reviewer [EXTRACTED 1.00]
- **Data Persistence Layer** — docs_architecture_prisma, docs_decisions_adr_0002, docs_spec_03_data_model [EXTRACTED 1.00]
- **Multi-city SEO and Content Flow** — opencode_agents_public_web, opencode_agents_admin_frontend, opencode_agents_backend_api, opencode_skills_seo_multicity_skill_seo_multicity [EXTRACTED 1.00]
- **Security Release Gate** — opencode_agents_orchestrator, opencode_agents_security_reviewer, opencode_agents_qa_tester, opencode_agents_infra_deployment [EXTRACTED 1.00]

## Communities (201 total, 68 thin omitted)

### Community 0 - "Mapbox GL Worker Utilities"
Cohesion: 0.02
Nodes (140): abortTile(), add(), ah(), angleWith(), angleWithSep(), ao(), as(), ba() (+132 more)

### Community 1 - "Coordinate Projection Math"
Cohesion: 0.04
Nodes (108): a(), aa(), ae(), ai(), Albers, b(), bf(), bi() (+100 more)

### Community 2 - "City Management API"
Cohesion: 0.06
Nodes (95): CITY_SELECT, CityRecord, PATCH, PATCH_ALLOWED_FIELDS, CITY_LIST_SELECT, optionalBoundedThemeColor(), POST, POST_ALLOWED_FIELDS (+87 more)

### Community 3 - "Feature Appearance Evaluation"
Cohesion: 0.04
Nodes (26): al(), ConstantBinder, ed(), EvaluationParameters, fa(), FeatureAppearances, ga(), getCenter() (+18 more)

### Community 4 - "Evaluation Context Logic"
Cohesion: 0.03
Nodes (27): Ar(), br(), Coercion, Er(), Et(), EvaluationContext, FormatExpression, FormatSectionOverride (+19 more)

### Community 5 - "Public Page Routes"
Cohesion: 0.06
Nodes (63): DownloadPage(), generateMetadata(), ExplorePage(), firstParamValue(), generateMetadata(), CollectionPage(), generateMetadata(), BreakPage() (+55 more)

### Community 6 - "Web Analytics and Audio"
Cohesion: 0.04
Nodes (45): createWebAnalyticsProvider(), QueuedEvent, Listener, TRACK, AudioElementFactory, createWebAudioProvider(), createWebNotificationProvider(), createWebPlatformAdapter() (+37 more)

### Community 7 - "Circle Geometry Rendering"
Cohesion: 0.04
Nodes (24): Ac(), bc(), CircleHDExtension, ec(), EdgeIterator, ElevationFeatureSampler, fr(), gs() (+16 more)

### Community 8 - "GPS Navigation Core"
Cohesion: 0.05
Nodes (59): GpsStatus, INITIAL_NAVIGATOR_STATE, InternalPlan, isNonNegativeFinite(), isValidLatLng(), MIN_LOCATION_INTERVAL_MS, NavigatorDeps, NavigatorError (+51 more)

### Community 9 - "Border Intersection Logic"
Cohesion: 0.05
Nodes (30): BorderCentroidData, Cf(), ch(), clone(), de(), FillExtrusionBucket, Gf(), Hf() (+22 more)

### Community 10 - "Worker Actor Communication"
Cohesion: 0.04
Nodes (21): Actor, AJAXError, bd(), DictionaryCoder, FillHDExtension, ha(), ho(), im() (+13 more)

### Community 11 - "Elevation Data Parsing"
Cohesion: 0.05
Nodes (20): cu(), du(), ElevationFeatureParser, fu(), GeoJSONWrapper, gu(), hu(), j() (+12 more)

### Community 12 - "Memory Layout Management"
Cohesion: 0.04
Nodes (20): _clear(), _destroyLineBlendFbo(), onRemove(), resize(), StructArrayLayout11f44, StructArrayLayout1ul3ui12, StructArrayLayout2f1f2i16, StructArrayLayout2f9i15ui1ul4f1ub1ui80 (+12 more)

### Community 13 - "Media Moderation API"
Cohesion: 0.07
Nodes (52): POST, fetchMediaRecord(), MEDIA_MALWARE_SCAN_STATUSES, MEDIA_MODERATION_STATUSES, MediaChecksumField, MediaListItem, MediaListWhere, MediaModerationStateUpdate (+44 more)

### Community 14 - "Map View Components"
Cohesion: 0.04
Nodes (40): createFitBoundsOnce(), FitBoundsOnce, isInternalCityPath(), LoadState, MapCanvas(), MapUserLocationView, MapView(), MapViewProps (+32 more)

### Community 15 - "Location Routing API"
Cohesion: 0.09
Nodes (48): GET, GET, haversineMeters(), GET, GET, GET, GET, GET (+40 more)

### Community 16 - "Feature Raycasting Logic"
Cohesion: 0.04
Nodes (32): Distance, eg(), Fc(), FeatureWrapper, GeoJSONVT, getDefaultProgramParams(), getProgramIds(), GlyphAtlas (+24 more)

### Community 17 - "Globe Elevation Processing"
Cohesion: 0.05
Nodes (26): Bp(), Dl(), ElevationFeature, ElevationFeatures, Globe, it(), Jd(), Ku() (+18 more)

### Community 18 - "Admin Audit Logging"
Cohesion: 0.11
Nodes (52): ALLOWED_FORM_FIELDS, AUDIO_TYPE_MAP, POST, ALLOWED_FORM_FIELDS, POST, ALLOWED_FORM_FIELDS, POST, parseOptionalCoordinate() (+44 more)

### Community 19 - "User Progress API"
Cohesion: 0.09
Nodes (46): POST, POST, validatePayloadShape(), POST, PROGRESS_ALLOWED_FIELDS, validateFavorites(), validateIsoDate(), validateSettings() (+38 more)

### Community 20 - "Mapbox Directions Integration"
Cohesion: 0.06
Nodes (45): ADR-0010, createMapboxDirectionsRoutingProvider(), DirectionsLegSummary, errorMessage(), extractSafeCode(), fetchOnce(), fetchWithRetry(), formatCoordinate() (+37 more)

### Community 21 - "Color and Atlas Utilities"
Cohesion: 0.04
Nodes (17): AlphaImage, AtlasContentDescriptor, Au(), bu(), Color, ColorMode, ImageAtlas, ImageId (+9 more)

### Community 22 - "API Middleware Utilities"
Cohesion: 0.07
Nodes (43): GET, cityFindFirst, get(), applyCorsHeaders(), buildPreflightResponse(), getAllowedOrigins(), Bucket, buildRateLimitKey() (+35 more)

### Community 23 - "Tile ID Management"
Cohesion: 0.06
Nodes (30): am(), CanonicalTileID, cm(), Dm(), enforceCacheSizeLimit(), getEventId(), getLayerIndex(), getMapInstanceId() (+22 more)

### Community 24 - "Database Access Tests"
Cohesion: 0.05
Nodes (40): accessFindMany, eventCount, eventGroupBy, sessionFindUnique, sessionUpdate, CTX, logCount, logFindMany (+32 more)

### Community 25 - "Geographic Coordinate Math"
Cohesion: 0.06
Nodes (7): be(), EqualEarth, Equirectangular, LngLat, LngLatBounds, pl(), Projection

### Community 26 - "Admin Query Handlers"
Cohesion: 0.10
Nodes (44): ALLOWED_QUERY_PARAMS, GET, queryError(), ALLOWED_QUERY_PARAMS, AUDIT_RESULTS, GET, LOG_SELECT, queryError() (+36 more)

### Community 27 - "3D Model Viewer"
Cohesion: 0.08
Nodes (35): metadata, ThreeDViewerPage(), GET, CITY, cityFindFirst, get(), modelFindMany, generateMetadata() (+27 more)

### Community 28 - "Search Ranking Logic"
Cohesion: 0.06
Nodes (38): ALLOWED_CATEGORIES_BY_TYPE, ALLOWED_QUERY_PARAMS, BREAK_CATEGORIES, compareCandidates(), computeOrganicScore(), computeSponsorBoost(), DAY_ALIASES, DEFAULT_LIMIT (+30 more)

### Community 29 - "Route Builder Client"
Cohesion: 0.08
Nodes (33): CityOverlayHost(), CityOverlayHostProps, TODO: focus-restore for accessibility — focus the route CTA button, CURRENT_POSITION_TIMEOUT_MS, mergeRouteMarkers(), NavigatorSession, resolveStart(), RouteBuilderClient() (+25 more)

### Community 30 - "Admin Dashboard Pages"
Cohesion: 0.16
Nodes (25): AdminAnalyticsPage(), AdminAuditLogsPage(), AdminCitiesPage(), AdminEventsPage(), AdminOfflinePackagesPage(), AdminDashboardPage(), AdminPhotoPointsPage(), AdminQrPage() (+17 more)

### Community 31 - "Prisma Database Integration"
Cohesion: 0.07
Nodes (31): ALL_ROLES, POST, cityFindFirst, eventCreate, post(), ROUTE_CTX, cityFindFirst, post() (+23 more)

### Community 32 - "Offline Storage UI"
Cohesion: 0.07
Nodes (22): activeKey(), formatBytes(), OfflinePackagesPanel(), OfflinePackagesPanelProps, PackageRow, OfflinePackagesSlot(), failureRequest(), fakeIndexedDb() (+14 more)

### Community 33 - "Malware Scanning Service"
Cohesion: 0.09
Nodes (28): auditCreate, cityFindFirst, create, ROUTE_CTX, assertResolvedHostIsPublic(), EICAR_TEST_STRING, EicarMockScanner, ExternalMalwareScanner (+20 more)

### Community 34 - "Sitemap Generation"
Cohesion: 0.11
Nodes (32): dynamic, sitemap(), CITY_ROW, cityFindMany, ROUTE_ROW, routeFindMany, SITE_ROW, siteFindMany (+24 more)

### Community 35 - "Admin Form Components"
Cohesion: 0.10
Nodes (31): ConfirmButton(), FormError(), FormSuccess(), UploadResult, UploadVariant, EMPTY_PLACE, EMPTY_SPONSORSHIP, PlaceFormState (+23 more)

### Community 36 - "DEM Data Processing"
Cohesion: 0.08
Nodes (8): DEMData, DemMinMaxQuadTree, Float32Image, getImageData(), hasCanvasFingerprintNoise(), MipLevel, MRTDecodingBatch, RasterDEMTileWorkerSource

### Community 37 - "Map Bucket Management"
Cohesion: 0.09
Nodes (15): Anchor, angleTo(), Bm(), createBucket(), dist(), Fm(), HeatmapBucket, LineBucket (+7 more)

### Community 39 - "Elevated Structure Geometry"
Cohesion: 0.12
Nodes (3): cs(), ElevatedStructures, MeshBuilder

### Community 40 - "Authorization Matrix Tests"
Cohesion: 0.08
Nodes (34): approve(), publish(), upload(), accessFindMany, auditCreate, callAnalyticsGet(), callMediaPublish(), callPlacesGet() (+26 more)

### Community 41 - "Symbol Property Binding"
Cohesion: 0.14
Nodes (4): _copyFromFlat(), markHeaderDirty(), SymbolPropertyBinderUBO, writeDataDrivenBlock()

### Community 43 - "Feature Indexing Logic"
Cohesion: 0.09
Nodes (7): DedupedRequest, Feature, FeatureIndex, Ke(), VectorTile, VectorTileWorkerSource, wm()

### Community 44 - "Authentication and Login"
Cohesion: 0.13
Nodes (26): RFC-6238, auditLoginFailure(), buildOtpauthUrl(), ensureTotpSecret(), generic401(), GENERIC_CREDENTIALS_ERROR, POST, freshUser() (+18 more)

### Community 45 - "Expression Parsing Logic"
Cohesion: 0.07
Nodes (4): Case, Coalesce, Interpolate, Step

### Community 46 - "Session Management"
Cohesion: 0.09
Nodes (25): buildSessionCookie(), createSession(), CreateSessionInput, generateSessionToken(), hashSessionToken(), revokeSession(), SESSION_ABSOLUTE_HOURS, SESSION_IDLE_MINUTES (+17 more)

### Community 47 - "Image and Text Positioning"
Cohesion: 0.10
Nodes (9): Bn(), ImagePosition, jm(), kn(), Nn(), SectionOptions, TaggedString, Vm() (+1 more)

### Community 48 - "Fill Extrusion Layout"
Cohesion: 0.09
Nodes (8): FillExtrusionCentroidArray, Ir(), ProgramConfigurationSet, SegmentVector, StructArrayLayout1ub1, StructArrayLayout2i4, StructArrayLayout3ui6, StructArrayLayout5i10

### Community 49 - "DEM Elevation Sampling"
Cohesion: 0.10
Nodes (8): DEMSampler, Kd(), ModelBVH, Nh(), Sp(), Tiled3dModelBucket, Uh(), Wh()

### Community 50 - "Site Detail Pages"
Cohesion: 0.09
Nodes (21): generateMetadata(), PageProps, ResolvedSitePage, resolveSite(), SiteDetailPage(), cityFindFirst, pageProps(), PUBLISHED_CITY (+13 more)

### Community 51 - "File Storage Service"
Cohesion: 0.09
Nodes (7): storage, generateStorageKey(), LocalFileUploadStorage, PromotedObject, StoredObject, UploadStorage, MemoryStorage

### Community 52 - "TypeScript Configuration"
Cohesion: 0.07
Nodes (28): dom, dom.iterable, esnext, next-env.d.ts, .next/types/**/*.ts, node_modules, **/*.ts, **/*.tsx (+20 more)

### Community 53 - "Analytics Dashboard Metrics"
Cohesion: 0.11
Nodes (21): DashboardMetrics(), MetricsState, AnalyticsCard, analyticsSummaryToCards(), EVENT_LABELS, finiteNumber(), SPONSOR_EVENT_SET, ADMIN_API (+13 more)

### Community 54 - "Off-Route Detection"
Cohesion: 0.11
Nodes (23): pointToPolylineMeters(), pointToSegmentMeters(), PolylineDistanceResult, project(), toRad(), evaluateOffRoute(), INITIAL_OFF_ROUTE_STATE, OFF_ROUTE_BREACH_DURATION_MS (+15 more)

### Community 55 - "Audio Format Parsing"
Cohesion: 0.13
Nodes (21): AAC_SAMPLE_RATES, AudioParseResult, BITRATES_V1_L1, BITRATES_V1_L2, BITRATES_V1_L3, BITRATES_V2_L1, BITRATES_V2_L23, fourCC() (+13 more)

### Community 56 - "Compound Expression Logic"
Cohesion: 0.08
Nodes (5): CompoundExpression, Config, ElevationPortalGraph, Let, s()

### Community 57 - "Route Detail Pages"
Cohesion: 0.13
Nodes (19): generateMetadata(), PageProps, resolveRoutePage(), RouteDetailPage(), cityFindFirst, PUBLISHED_CITY, ROUTE_DETAIL, ROUTE_LIST (+11 more)

### Community 58 - "AABB Bounding Boxes"
Cohesion: 0.12
Nodes (6): Aabb, Ap(), El(), Ep(), Sl(), Tiled3dModelFeature

### Community 59 - "Collision Grid Index"
Cohesion: 0.14
Nodes (3): FeatureIndexArray, FeatureIndexStruct, GridIndex

### Community 60 - "Password and Seeding"
Cohesion: 0.15
Nodes (19): main(), prisma, GENERIC_RESET_ERROR, hashResetToken(), POST, POST, AuditRequestContext, ARGON2_OPTIONS (+11 more)

### Community 61 - "Raster Tile Processing"
Cohesion: 0.15
Nodes (7): bt(), n(), o(), or(), pt(), RasterArrayWorkerTile, Slice

### Community 62 - "Building Bloom Geometry"
Cohesion: 0.09
Nodes (6): BuildingBloomGeometry, StructArrayLayout1i2, StructArrayLayout2ui4, StructArrayLayout3f12, StructArrayLayout3i6, StructArrayLayout4ui8

### Community 63 - "Map Model Tests"
Cohesion: 0.11
Nodes (20): validForm(), auditCreate, cityAccessFindUnique, cityFindUnique, create, deleteModel, GLB, ROUTE_CTX (+12 more)

### Community 64 - "Audit Log UI"
Cohesion: 0.20
Nodes (21): ACTION_OPTIONS, AuditLogViewer(), RESULT_OPTIONS, sanitizeEntityTypeInput(), withPagination(), AdminAuditLogRow, AdminPagination, AdminUserRow (+13 more)

### Community 65 - "Form Upload Logic"
Cohesion: 0.14
Nodes (18): handleSubmit(), ROUTE_AUDIOS, ROUTE_MAP_MODELS, ROUTE_SITE_MODELS, TRANSLATIONS, appendIfNotNull(), appendIfValue(), AUDIO_TYPE_LABELS (+10 more)

### Community 66 - "Admin API Client"
Cohesion: 0.14
Nodes (15): PlacesManager(), handlePlaceSubmit(), handleSponsorSubmit(), ADMIN_SESSION_COOKIE_NAME, AdminApiError, adminApiFetch(), AdminApiFetchOptions, adminApiUpload() (+7 more)

### Community 67 - "3D Model Parsing"
Cohesion: 0.15
Nodes (23): getModelStructuralLimits(), DATA_IMAGE_MIME_WHITELIST, embeddedMime(), GltfJson, imageBufferViewBytes(), integerField(), isAvif(), isJpeg() (+15 more)

### Community 68 - "Auth Flow Tests"
Cohesion: 0.09
Nodes (19): accessFindMany, adminGet(), auditCreate, installStatefulSessionMocks(), logoutRequest(), ROUTE_CTX, sessionCreate, sessionFindUnique (+11 more)

### Community 69 - "Web Geolocation Provider"
Cohesion: 0.12
Nodes (12): fakeGeolocationApi(), providerWithCoords(), createWebGeolocationProvider(), read(), requireApi(), GeolocationError, GeolocationLike, normalizeHeadingDeg() (+4 more)

### Community 70 - "Binary Data Reading"
Cohesion: 0.19
Nodes (11): bg(), gg(), hg(), Ja(), jg(), lu(), Ng(), ug() (+3 more)

### Community 74 - "Route Management Tests"
Cohesion: 0.09
Nodes (18): accessFindMany, auditCreate, cityAccessFindUnique, cityFindUnique, ID_CTX, photoPointFindMany, placeFindMany, routeCount (+10 more)

### Community 75 - "Project Dependencies"
Cohesion: 0.10
Nodes (21): @google/model-viewer, mapbox-gl, next, @node-rs/argon2, otpauth, dependencies, @google/model-viewer, mapbox-gl (+13 more)

### Community 76 - "Ground Effect Rendering"
Cohesion: 0.14
Nodes (5): Bh(), GroundEffect, kh(), Oh(), Vh()

### Community 77 - "Paint Property Updates"
Cohesion: 0.13
Nodes (4): _handleOverridablePaintPropertyUpdate(), PropertyValue, TransitionablePropertyValue, TransitioningPropertyValue

### Community 78 - "Admin Media Management"
Cohesion: 0.17
Nodes (15): AdminAudiosPage(), AdminModelsPage(), AdminPlacesPage(), AdminSitesPage(), MediaStatusList(), MediaUploadForm(), BadgeTone, PublishedBadge() (+7 more)

### Community 79 - "User Permissions Logic"
Cohesion: 0.22
Nodes (19): MediaRowActions(), canEditSiteMetadata(), canEditSiteTranslations(), canManageCities(), canManagePlaces(), canManageSponsorships(), canMutateAnything(), canPublishMedia() (+11 more)

### Community 80 - "Next.js Configuration"
Cohesion: 0.10
Nodes (16): nextConfig, AUDIO_EXTENSION_MIME, AUDIO_EXTENSIONS, AUDIO_MIMES, DEFAULT_GLTF_ALLOWED_EXTENSIONS, DimensionLimits, IMAGE_EXTENSION_MIME, IMAGE_EXTENSIONS (+8 more)

### Community 81 - "Supercluster Point Clustering"
Cohesion: 0.18
Nodes (6): ag(), cg(), lg(), sg(), Supercluster, zg()

### Community 82 - "Runtime Expression Evaluation"
Cohesion: 0.15
Nodes (8): Ct(), gt(), Length, mt(), RuntimeError, wt(), xr(), yt()

### Community 83 - "Building Geometry Buffers"
Cohesion: 0.14
Nodes (3): BuildingGeometry, ef(), StructArray

### Community 84 - "Raster Layer Cache"
Cohesion: 0.16
Nodes (4): LRUCache, MapboxRasterLayer, MapboxRasterTile, MRTError

### Community 85 - "Public Upload Flow"
Cohesion: 0.11
Nodes (19): applyPublicWhere(), auditCreate, CITY, cityAccessFindUnique, cityFindFirst, cityFindUnique, create, GLB (+11 more)

### Community 86 - "Symbol Array Layout"
Cohesion: 0.11
Nodes (5): PlacedSymbolArray, StructArrayLayout1ul4, StructArrayLayout3i3f20, StructArrayLayout4i4ui4i24, StructArrayLayout6f24

### Community 87 - "Site Management Tests"
Cohesion: 0.11
Nodes (14): accessFindMany, auditCreate, CITY_BBOX, cityAccessFindUnique, cityFindUnique, ID_CTX, sessionFindUnique, sessionUpdate (+6 more)

### Community 88 - "Procedural Cube Layer"
Cohesion: 0.15
Nodes (14): assertPlacement(), createProceduralCubeLayer(), disposeMaterial(), isProceduralTestCubePlacement(), isValidPlacement(), ProceduralCubeLayerOptions, { coordinate, rendererInstances, geometry, material }, FakeCamera (+6 more)

### Community 89 - "Development Dependencies"
Cohesion: 0.12
Nodes (17): devDependencies, prisma, tsx, @types/node, @types/react, @types/react-dom, @types/three, typescript (+9 more)

### Community 91 - "Literal Expression Parsing"
Cohesion: 0.12
Nodes (3): Literal, Match, ParsingContext

### Community 92 - "Legacy URL Redirects"
Cohesion: 0.26
Nodes (9): QrShortUrlPage(), LegacyEserRedirectPage(), RootPage(), LegacySiteRedirectPage(), isValidCitySlug(), isValidSlugFormat(), RESERVED_CITY_SLUGS, RESERVED_ROUTE_SLUGS (+1 more)

### Community 94 - "City Management Tests"
Cohesion: 0.12
Nodes (12): accessFindMany, auditCreate, cityAccessFindUnique, cityCount, cityCreate, cityDelete, cityFindMany, cityFindUnique (+4 more)

### Community 95 - "Sponsorship Management Tests"
Cohesion: 0.12
Nodes (12): auditCreate, cityAccessFindUnique, PLACE_CTX, placeFindUnique, sessionFindUnique, sessionUpdate, SPONSOR_CTX, sponsorshipCreate (+4 more)

### Community 96 - "CSRF Protection"
Cohesion: 0.23
Nodes (13): buildCsrfCookie(), CSRF_COOKIE_NAME, CSRF_HEADER_NAME, CsrfRequestLike, CsrfValidationResult, get(), getCsrfSecret(), isCsrfTokenWellFormed() (+5 more)

### Community 101 - "Struct Array Layouts"
Cohesion: 0.14
Nodes (3): StructArrayLayout1f4, StructArrayLayout1ui2, StructArrayLayout2f8

### Community 102 - "Property Transitions"
Cohesion: 0.16
Nodes (3): Properties, Transitionable, Transitioning

### Community 103 - "Place Data Access"
Cohesion: 0.14
Nodes (11): accessFindMany, auditCreate, cityAccessFindUnique, cityFindUnique, placeCount, placeCreate, placeDelete, placeFindMany (+3 more)

### Community 104 - "Route Navigation Controller"
Cohesion: 0.31
Nodes (12): buildPlan(), createRouteNavigatorController(), acceptRead(), applyPlan(), offerRead(), onGeolocationUpdate(), optimizeInitial(), recomputeProgress() (+4 more)

### Community 105 - "Security Headers Middleware"
Cohesion: 0.26
Nodes (9): applySecurityHeaders(), buildContentSecurityPolicy(), cdnOrigin(), isProduction(), SecurityHeaderProfile, nonceOf(), parseDirectives(), config (+1 more)

### Community 107 - "Elevation Buffer Management"
Cohesion: 0.15
Nodes (3): ElevatedFillBufferData, Fh(), FrcSegmentData

### Community 109 - "Audio Route Testing"
Cohesion: 0.15
Nodes (11): auditCreate, cityAccessFindUnique, cityFindUnique, create, deleteAudio, ROUTE_CTX, sessionFindUnique, sessionUpdate (+3 more)

### Community 110 - "Audio Publication Tests"
Cohesion: 0.15
Nodes (10): audioFindUnique, audioUpdate, auditCreate, cityAccessFindUnique, ctx(), mapModelFindUnique, mapModelUpdate, sessionFindUnique (+2 more)

### Community 111 - "Service Worker Testing"
Cohesion: 0.21
Nodes (4): createSwHarness(), FakeCache, requestUrl(), SW_SOURCE

### Community 112 - "Route Geometry Simplification"
Cohesion: 0.28
Nodes (10): douglasPeucker(), GEOMETRY_SIMPLIFY_TOLERANCE_M, MAX_ROUTE_GEOMETRY_POINTS, pointToSegmentMeters(), RouteGeometrySimplifyOptions, simplifyRouteLegGeometries(), toRad(), uniformThin() (+2 more)

### Community 113 - "Anonymous ID Storage"
Cohesion: 0.23
Nodes (5): RFC-4122, generateAnonymousId(), getOrCreateAnonymousId(), randomUuidFallback(), StorageProvider

### Community 115 - "Collision Buffer Management"
Cohesion: 0.17
Nodes (3): CollisionBuffers, StructArrayLayout2ub4f20, StructArrayLayout4f16

### Community 116 - "Shader Uniform Management"
Cohesion: 0.18
Nodes (3): Uniform, Uniform1f, UniformColor

### Community 118 - "Admin Layout Navigation"
Cohesion: 0.23
Nodes (8): ProtectedAdminLayout(), AdminNav(), LogoutButton(), handleLogout(), ADMIN_NAV_ITEMS, navItemsForRole(), hrefsFor(), SPEC_53_ITEMS

### Community 119 - "Login Route Testing"
Cohesion: 0.18
Nodes (9): auditCreate, makeRequest(), makeRequest2(), ROUTE_CTX, sessionCreate, sessionUpdateMany, userFindUnique, userUpdate (+1 more)

### Community 120 - "Site Origin Resolution"
Cohesion: 0.30
Nodes (8): GET, CITY, cityFindFirst, get(), siteFindFirst, canonicalOriginOrNull(), httpsOriginOrNull(), trustedSiteOrigin()

### Community 121 - "File Upload Validation"
Cohesion: 0.33
Nodes (11): getImageDimensionLimits(), extractExtension(), invalidFile(), SHARP_FORMAT_TO_MIME, sniffMime(), startsWithAscii(), validateAudio(), ValidatedUpload (+3 more)

### Community 122 - "Project Dependencies"
Cohesion: 0.18
Nodes (10): description, engines, node, name, postcss, overrides, next, sharp (+2 more)

### Community 123 - "NPM Scripts"
Cohesion: 0.18
Nodes (11): scripts, build, copy:mapbox-worker, db:seed, dev, postinstall, prisma:generate, prisma:validate (+3 more)

### Community 129 - "Password Reset Testing"
Cohesion: 0.20
Nodes (9): auditCreate, makeRequest(), post(), RESET_TOKEN, ROUTE_CTX, sessionUpdateMany, userFindUnique, userUpdate (+1 more)

### Community 130 - "Sensitive Data Redaction"
Cohesion: 0.29
Nodes (8): isSensitiveKey(), JsonSafe, REDACT_LIMITS, redactAuditData(), REDACTED_PLACEHOLDER, redactValue(), SENSITIVE_KEY_PATTERNS, truncateString()

### Community 131 - "Login Lockout Logic"
Cohesion: 0.27
Nodes (8): evaluateLockoutState(), LockoutState, LOGIN_LOCK_MINUTES, LOGIN_MAX_ATTEMPTS, registerFailedLogin(), resetLoginFailures(), updateManyMock, updateMock

### Community 132 - "Media Metadata Sanitization"
Cohesion: 0.35
Nodes (10): ascii3(), fourCC(), sanitizeAudio(), sanitizeByKind(), sanitizeImage(), sanitizeModel(), SanitizeResult, stripId3() (+2 more)

### Community 134 - "Moderation Workflow Testing"
Cohesion: 0.20
Nodes (7): audioFindUnique, audioUpdate, auditCreate, cityAccessFindUnique, CTX, sessionFindUnique, sessionUpdate

### Community 142 - "Service Worker Caching"
Cohesion: 0.28
Nodes (5): cacheFirst(), isCacheableResponse(), KNOWN_CACHES, networkFirst(), PRECACHE_URLS

### Community 143 - "Service Worker Registration"
Cohesion: 0.28
Nodes (4): metadata, metadataBase, viewport, ServiceWorkerRegistrar()

### Community 145 - "Glyph and Symbol Layout"
Cohesion: 0.25
Nodes (3): GlyphOffsetArray, SymbolInstanceArray, SymbolLineVertexArray

### Community 150 - "API Acceptance Testing"
Cohesion: 0.25
Nodes (5): CITY, cityFindFirst, get(), siteCount, siteFindMany

### Community 151 - "3D Model Viewer"
Cohesion: 0.32
Nodes (6): isViewerStatusMessage(), Model3DViewer(), onMessage(), Model3DViewerProps, Model3DSlot(), Model3DSlotModel

### Community 152 - "Architecture Design Records"
Cohesion: 0.29
Nodes (7): ADR-0010 Detail, Prisma Schema, ADR-0002: PostgreSQL + Prisma, Data Model Spec, API Specification, Sponsor Ranking Spec, Privacy & KVKK Spec

### Community 157 - "Admin Static Analysis"
Cohesion: 0.38
Nodes (5): allFiles, codeOf(), ROOTS, stripComments(), walk()

### Community 158 - "Route Overlay UI"
Cohesion: 0.43
Nodes (4): RouteOverlayPanel(), RoutesOverlaySection(), PROPS, renderSection()

### Community 159 - "Binary Asset Utilities"
Cohesion: 0.40
Nodes (4): crc32(), CUBE_INDICES, CUBE_VERTICES, pngChunk()

### Community 160 - "System Architecture Modules"
Cohesion: 0.33
Nodes (6): admin_frontend, backend_api, api-security, audit-logging, auth-rbac, i18n-content-security

### Community 161 - "Team Roles"
Cohesion: 0.33
Nodes (6): architect, implementer, orchestrator, qa_tester, security_reviewer, canonical-infrastructure-ownership

### Community 168 - "Mapbox Worker Deployment"
Cohesion: 0.40
Nodes (4): { copyFileSync, existsSync }, { resolve }, SOURCE, TARGET

## Knowledge Gaps
- **757 isolated node(s):** `SecurityHeaderProfile`, `RouteGeometrySimplifyOptions`, `MediaChecksumField`, `MediaModerationStateUpdate`, `MediaPublishStateUpdate` (+752 more)
  These have ≤1 connection - possible missing edges or undocumented components.
- **68 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `prisma` connect `Prisma Database Integration` to `Password Reset Testing`, `City Management API`, `Login Lockout Logic`, `Public Page Routes`, `Moderation Workflow Testing`, `Media Moderation API`, `Location Routing API`, `Admin Audit Logging`, `User Progress API`, `API Middleware Utilities`, `API Acceptance Testing`, `Database Access Tests`, `Admin Query Handlers`, `3D Model Viewer`, `Search Ranking Logic`, `Admin Dashboard Pages`, `Malware Scanning Service`, `Sitemap Generation`, `Authorization Matrix Tests`, `Authentication and Login`, `Session Management`, `Site Detail Pages`, `Route Detail Pages`, `Password and Seeding`, `Map Model Tests`, `Auth Flow Tests`, `Route Management Tests`, `Public Upload Flow`, `Site Management Tests`, `City Management Tests`, `Sponsorship Management Tests`, `Place Data Access`, `Audio Route Testing`, `Audio Publication Tests`, `Login Route Testing`, `Site Origin Resolution`?**
  _High betweenness centrality (0.046) - this node is a cross-community bridge._
- **Why does `ApiError` connect `User Progress API` to `City Management API`, `Media Metadata Sanitization`, `Media Moderation API`, `Location Routing API`, `Admin Audit Logging`, `API Middleware Utilities`, `Site Origin Resolution`, `File Upload Validation`, `Admin Query Handlers`, `3D Model Viewer`, `Search Ranking Logic`?**
  _High betweenness centrality (0.021) - this node is a cross-community bridge._
- **Why does `LanguageCode` connect `Location Routing API` to `Offline Storage UI`, `Audit Log UI`, `Public Page Routes`, `Web Analytics and Audio`, `GPS Navigation Core`, `Map View Components`, `Site Detail Pages`, `User Progress API`, `3D Model Viewer`, `Route Detail Pages`, `3D Model Viewer`, `Search Ranking Logic`, `Route Builder Client`, `Route Overlay UI`?**
  _High betweenness centrality (0.014) - this node is a cross-community bridge._
- **Are the 26 inferred relationships involving `i()` (e.g. with `ci()` and `constructor()`) actually correct?**
  _`i()` has 26 INFERRED edges - model-reasoned connections that need verification._
- **What connects `SecurityHeaderProfile`, `RouteGeometrySimplifyOptions`, `MediaChecksumField` to the rest of the system?**
  _757 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Mapbox GL Worker Utilities` be split into smaller, more focused modules?**
  _Cohesion score 0.015375325157933854 - nodes in this community are weakly interconnected._
- **Should `Coordinate Projection Math` be split into smaller, more focused modules?**
  _Cohesion score 0.04492170022371365 - nodes in this community are weakly interconnected._