# Release verification
## Local environment
Windows x64, Node.js 22.14.0, Chromium-based browser, an embedded PostgreSQL database and isolated generated accounts. The simulator supplied all positions and events.

## Automated checks
**npm run build** type-checked the frontend and backend and generated the browser and server bundles. **npm test** passed all 14 reported tests, including the seven nested API checks. Coverage includes:

- Valid and invalid trip transitions, concurrent creation, actor/notes and event history.
- GPS drift, duplicate/out-of-order positions, implausible jumps, approximate speed, long gaps and the minimum stop duration.
- Regional visibility across multiple endpoints, role restrictions, private sessions, logout and language preference.
- Inbox creation, simulated outbound channel, acknowledgement idempotency, evidence entry and duplicate receipt handling.
- Disabled routing without a provider and persistence of a deterministic provider test response.
- Six daily/monthly report types, CSV and printable Tamil reports, scoped exports and audit records.
- Translation values, Tamil labels, source identifiers, CSV cell handling and Indian calendar boundaries.

**scripts/verify-release.mjs** exercises the built app in a browser. It creates a new persistent database, checks the 50-vehicle dashboard, searches FL-005, switches to Tamil and back, and completes the manual trip workflow. It sends and acknowledges a message, downloads a CSV and renders the Tamil report to PDF. It checks the Tamil overview at a 390-pixel viewport, copies a cold backup into a new folder, restarts from that copy and verifies the acknowledged message and account survived. The test uses scratch data outside the release folder.

To repeat the browser exercise, provide a local installation of playwright-core and a Chromium browser. Set FLEET_PLAYWRIGHT_MODULE to the absolute path of the installed playwright-core module, FLEET_BROWSER to the browser executable and optionally FLEET_VERIFY_DIR to an existing scratch directory. From the project root run:

```sh
node scripts/verify-release.mjs
```

To rebuild a distributable archive after installing the development dependencies and running the build, use Python 3:

```sh
python scripts/package.py Fleet-Control.zip
```

## Items for the pilot
The hardware protocol, physical lorry dimensions and restrictions, real OSRM dataset, paid toll provider, external messaging, and Tamil transport terminology require field or human validation. No production credentials or real tracker records were available. Docker/PostGIS and the sample HTTPS proxy are supplied for a separate deployment acceptance run. The verified runtime here used the included local database.
