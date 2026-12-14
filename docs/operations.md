# Deployment and pilot operations

## Local storage and backups
Use the extracted package in a writable directory. Startup migrates the database, seeds it once and reuses it on later runs. Stop the server with Ctrl+C before copying its local database. A stale process lock after a crash is checked against the operating-system PID on next startup. The database folder and backups contain sensitive records and password hashes.

Create a local backup from the release root after a clean shutdown.

```sh
node --env-file-if-exists=.env scripts/backup.mjs
```

For a restore drill, copy the backup directory to a **new** folder such as restored-data. In a separate extracted copy of the application, set FLEET_DATA in .env to the absolute path of that folder and choose a free PORT. Start the app and verify an existing account, vehicle count, acknowledged message and trip event. The release smoke test automates a cold backup and restore into a fresh directory. Local mode uses a filesystem-backed embedded PostgreSQL engine. [PGlite storage and transaction API](https://pglite.dev/docs/api)

## Docker and PostGIS
Use Docker Engine with the Compose plugin on Linux or Docker Desktop with Linux containers. From the project root, generate a random database password and start the two services.

```sh
node scripts/docker-env.mjs
docker compose --env-file .env.docker up --build -d
docker compose --env-file .env.docker logs app
```

The initial admin password is in the app service's first-start log. Restrict deployment log access. Keep .env.docker private. The app binds to host loopback on port 4317. PostgreSQL is accessible only inside the Compose network. The database volume persists through a normal stop/start. The simulator runs in this mode too. The full PostgreSQL migration enables PostGIS and a spatial index. The supplied configuration uses one app replica and an application-owned database. Assign separate runtime and migration privileges during deployment hardening.

For a database backup and restore rehearsal on the Docker setup:

```sh
docker compose --env-file .env.docker exec db pg_dump -U fleet -d fleet -Fc -f /tmp/fleet.dump
docker compose --env-file .env.docker cp db:/tmp/fleet.dump ./fleet-backup.dump
docker compose --env-file .env.docker exec db createdb -U fleet fleet_restore_check
docker compose --env-file .env.docker exec db pg_restore -U fleet -d fleet_restore_check --exit-on-error /tmp/fleet.dump
docker compose --env-file .env.docker exec db psql -U fleet -d fleet_restore_check -c "SELECT count(*) FROM vehicles"
```

Use a fresh restore-check database name for each drill. Compare latest GPS time, acknowledgements, trip events, receipt totals and audit counts with the snapshot. Store encrypted backups outside the host, restrict keys and verify recovery times against the department's objectives.

## HTTPS and operations
For an approved host, configure the real DNS name, certificate and private key in **deploy/nginx.conf.example**. Install that configuration in the host Nginx HTTP context, validate with `nginx -t`, and enable HTTPS_ONLY=true in .env.docker before recreating the app. HTTPS_ONLY enables secure session cookies and HSTS. The local HTTP demo uses loopback and HTTP-only, SameSite=Strict cookies. The proxy preserves Host for origin checks and supports WebSocket upgrade.

GET /health tests database connectivity. Monitor service health, storage, GPS gaps, oldest unacknowledged high-severity event, backup age and restore results. The login limiter operates per peer IP. Behind a reverse proxy, users can share a single throttle bucket. Sessions and rate counters are process-local, and restarting the app signs users out. Review identity integration, MFA, access removal, login auditing and independent immutable audit storage for a departmental deployment. Users with operating-system or database administrator access can modify local records.

At ten-second intervals, 50 continuously reporting vehicles can generate 432,000 positions per day. Benchmark historical queries with representative traffic, then approve retention, an archive schedule and time partitioning. This pilot keeps its records until the operator archives them. It has no automatic purge. Resolve data ownership, hosting jurisdiction, encryption, rights to location data and incident-response contacts with the department. If a credential or location feed is exposed, restrict access, revoke accounts at the identity/database layer, restart to invalidate in-memory sessions, preserve logs and follow the department's reporting procedure.

## Routing, map and toll evidence
The default local map is an offline geographic schematic of Tamil Nadu with illustrative corridors. To display licensed local XYZ raster tiles, set TILE_DIR to the tile root and TILE_CREDIT to the required attribution. Only signed-in users can request tiles. Validate geographic coverage and permitted caching for the selected source. Mount the tiles read-only and pass both settings into the app service when using Docker.

The private OSRM adapter takes OSRM_URL and OSRM_APPROVED_ENVELOPE. Build and validate a lorry-specific Lua profile and road dataset with the route authority first. Configure the approved JSON envelope with numeric heightM, widthM, grossT and axleT values for that dataset. The sample vehicles have synthetic dimensions. Review clearances, bridge and axle restrictions, width, weight, local access rules, turn limits and data freshness before applying the adapter to any real fleet. The envelope test checks the declared dimensions. Physical road restrictions depend on the validated provider data and profile. OSRM's URL uses the standard driving path with the server-side prepared profile. The application reports the provider's returned alternatives, distance and duration. [OSRM route service and profile configuration](https://project-osrm.org/docs/v5.24.0/api/#route-service)

Route estimates have their own database table. The supplied OSRM adapter provides no toll prices. Toll totals enter the system only as an approved estimate feed or authorised manual receipt. Manual entry captures payment timestamp, amount, INR, source reference and responsible user. Keep the receipt in the department's controlled evidence store. A FASTag transaction adapter would require authorised access, reconciliation, duplicate detection and a transaction-reference audit. Geographical proximity has no payment effect.

## Hardware and communication dependencies
- Exclude the 2G-only PICTOR PT06 LITE. The PICTOR L57 is a prototype candidate pending validation.
- Obtain the exact model and firmware, protocol specification, example packets, supported telemetry fields and units, identification scheme, UTC conventions, buffering/replay behaviour and secure transport details.
- Ask the supplier to reconcile the manual's **9–90 V DC** parameter entry and **12–24 V DC** wiring instruction in writing. Confirm the real lorry electrical system, fuse protection, installation and LTE bands/carrier coverage along the route.
- Capture one unit's authorised end-to-end pilot trace. Demonstrate decoder accuracy, reconnection, duplicate handling and clock quality before considering Traccar or fleet procurement. Implement any future decoder behind DeviceAdapter, upstream of authenticated application services.
- This release delivers in-app notifications. Selecting SMS simulation or WhatsApp simulation records a mock delivery in the inbox without contacting a network provider. SMS/WhatsApp delivery, consent, costs, provider receipts and retry handling require a contracted provider. Conduct a Tamil terminology review with a fluent transport official and complete the department's assessment before using real records.
