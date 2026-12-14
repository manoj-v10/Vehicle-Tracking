# System design
## Assumptions and dependencies
This release is a local demonstration of a government fleet workflow. The region, drivers, units, routes and device readings are synthetic. Timing and permissions are enforced on the server. The only GPS adapter registered at startup is the simulator. The local mode uses embedded PostgreSQL via PGlite. The Docker mode uses PostgreSQL with PostGIS and the same core SQL migration.

## High-level design
```mermaid
flowchart LR
  S[50 simulated devices] --> A[Device adapter]
  H[Validated 4G gateway - future] -.-> A
  A --> V[Validation and trip matching]
  V --> DB[(PostgreSQL)]
  DB --> API[Express API and session checks]
  V --> W[Authenticated WebSocket invalidation]
  W --> UI[React and Leaflet / English and Tamil]
  API --> UI
  UI --> API
  API --> R[Optional private lorry-profile OSRM]
  API --> M[In-app message and evidence service]
  M --> DB
```

## Entity relationships
```mermaid
erDiagram
  ROLES ||--o{ USERS : grants
  USERS ||--o{ USER_SCOPES : restricts
  VEHICLES ||--|| VEHICLE_ASSIGNMENTS : has
  DRIVERS ||--o{ VEHICLE_ASSIGNMENTS : drives
  GPS_DEVICES ||--|| VEHICLE_ASSIGNMENTS : reports
  VEHICLES ||--o{ TRIPS : undertakes
  TRIPS ||--o{ TRIP_EVENTS : records
  USERS ||--o{ TRIP_EVENTS : acts
  VEHICLES ||--o{ GPS_LOCATIONS : supplies
  TRIPS o|--o{ GPS_LOCATIONS : associates
  GPS_LOCATIONS ||--o| VEHICLE_LATEST_POSITIONS : latest
  VEHICLES ||--o{ VEHICLE_STOPS : stops
  VEHICLES ||--o{ SPEED_EVENTS : exceeds
  VEHICLES ||--o{ OFFLINE_PERIODS : loses_contact
  VEHICLES ||--o{ ROUTE_OPTIONS : requests
  VEHICLES ||--o{ TOLL_ESTIMATES : estimates
  VEHICLES ||--o{ TOLL_TRANSACTIONS : evidences
  VEHICLES ||--o{ MESSAGES : concerns
  MESSAGES ||--|| NOTIFICATIONS : generates
  NOTIFICATIONS ||--o{ NOTIFICATION_DELIVERIES : delivers
  MESSAGES ||--o| ACKNOWLEDGEMENTS : acknowledged
  USERS ||--o{ AUDIT_LOGS : acts
```

## Screens
| English | தமிழ் | Behaviour |
| --- | --- | --- |
| Sign in | உள்நுழை | Local account, language and feedback |
| Fleet overview | வாகனக் கண்ணோட்டம் | Counts, map, vehicle selection and recent alerts |
| Vehicle register | வாகனப் பதிவேடு | Search, sort, filter, history and authorised export |
| Vehicle record | வாகன விவரம் | Source-labelled telemetry, trips, GPS history, stops, routing and toll evidence |
| Operations inbox | இயக்கச் செய்திப்பெட்டி | Filter, read, send and acknowledge scoped in-app notifications |
| Reports | அறிக்கைகள் | Day/month in India Standard Time, six report types, CSV and print-to-PDF |
| User access | பயனர் அணுகல் | Create scoped accounts and review recent audit entries |

## Modules and data flow
- **server/domain.ts** defines trip transitions and GPS quality rules. Coordinates, known device association, timestamp order and plausibility are checked before inserting accepted fixes. A repeated device timestamp has a unique database constraint. There is no internet-facing tracker ingestion endpoint.
- **server/telemetry.ts** stores GPS and receive times separately, then advances the latest position, trip distance, stop/speed intervals and messages within the same transaction. A missing speed is derived from successive eligible positions. Distances use great-circle segments. Drift suppression applies to short, low-speed deltas. A stale gap breaks distance accumulation. Vehicle totals include accepted movement outside trips. Trip totals count segments within the same uninterrupted started interval. First fixes and long gaps have unknown derived speed.
- Stops become confirmed after the low-speed and duration thresholds. They end at the last stationary observation. Offline periods begin after the last GPS timestamp plus the staleness threshold. A stale gap terminates stationary evidence. A stop never changes the manual trip state. The interface retains the last reported speed and timestamp when a vehicle goes offline.
- **server/app.ts** validates requests, roles, scope and session before returning data. Trip actions lock the vehicle and trip and write event, audit and in-app message together. A partial unique index enforces a single open trip per vehicle. An acknowledgement is unique per message. Session tokens are random and expire after eight hours. Only their digests are held in process memory.
- **server/queries.ts** supplies scoped dashboard data, exports and six period reports. Fleet distance is assigned to the period containing the segment's ending fix. Stop time is clipped to the reporting period. Trip history lists trips overlapping the period. Offline rows preserve observed interval boundaries. A monthly report uses the month containing the selected date. **server/export.ts** localises CSV and printable HTML headers, escapes presentation text and neutralises formula-like CSV cells.
- **server/routing.ts** isolates private OSRM access. The server checks vehicle dimensions against the configured validated lorry envelope, requests alternatives and stores returned distance, duration and geometry with the input fix time. The UI offers an explicit recalculation. Register values expire when the GPS fix changes. A road option carries no toll payment status. The simulator's illustrative plan and the actual simulated trail use different line styles.
- **client/** contains React screens, the Leaflet map and persistent language controls. **shared/strings.ts** contains English and Tamil labels. Bundled fonts include Tamil glyphs. Raw free text, IDs and registrations retain their source values.
- **db/001_core.sql** is the relational migration. **db/002_postgis.sql** adds generated WGS84 points and a GiST spatial index on full PostgreSQL. Both modes use UUID identities, foreign keys, time indexes and atomic migrations. Historical data is append-oriented. Size and retention need approval before partitioning a fleet installation.

## HTTP and update contracts
All /api endpoints except login require the session cookie. JSON mutations require `X-Fleet-Request: 1` and same-origin browser requests. Successful mutations return JSON. Errors return an HTTP status and a translatable error key. All date-time inputs for evidence should include their UTC offset.

| Method and path | Request or response |
| --- | --- |
| POST /api/auth/login | username, password → session cookie and user |
| GET /api/auth/me · POST /api/auth/logout | Current user or session termination |
| PUT /api/users/me/preferences | language, en or ta |
| GET /api/dashboard/summary | Six scoped counters |
| GET /api/vehicles | q, status, sort; scoped register |
| GET /api/vehicles/:id/live | Selected record, recent trip events, plan, dimensions, provider availability |
| GET /api/vehicles/:id/history | Latest 1,000 accepted GPS points in chronological order |
| GET /api/vehicles/:id/stops · /speed-events · /tolls | Observed intervals, events or receipt/estimate history |
| POST /api/trips | vehicle_id, optional notes → CREATED |
| POST /api/trips/:id/start · /pause · /resume · /complete | Optional notes; invalid state returns 409 |
| POST /api/routes/alternatives | vehicle_id → provider options and input fix time |
| GET /api/messages · POST /api/messages | Scoped inbox or dispatch note using vehicle_id and body |
| POST /api/messages/:id/acknowledge | Idempotent acknowledgement |
| POST /api/tolls | vehicle_id, amount (INR), at, evidence (checked receipt reference) |
| GET /api/reports/:kind | fleet, trips, speed, offline, tolls or acknowledgements; date and day/month period |
| GET /api/exports/:kind | Report or vehicles, format=csv or print, filters, lang; audited |
| GET/POST /api/admin/users · GET /api/admin/audit | Accounts, role/region assignment and 200 latest audit entries |
| GET /api/map/config · /api/map/tiles/:z/:x/:y.png | Authenticated local tile configuration and raster tiles |
| WS /updates | Authenticated refresh signal; client re-fetches scoped API data |
| GET /health | Database connectivity probe; no fleet data |

## Delivery stages
1. Reproduce the simulator acceptance run with the packaged code and review bilingual screens with operators.
2. Validate one tracker and one private routing dataset. Record packet replay results, GPS time quality and truck restrictions on actual routes.
3. Pilot a small fleet. Reconcile readings with verified odometer data and authorised receipts, test reconnects and review alerts.
4. Agree retention, hosting, ownership, recovery objectives, access reviews and incident response. Complete capacity, security and procurement reviews before expansion to 50 installed devices.
