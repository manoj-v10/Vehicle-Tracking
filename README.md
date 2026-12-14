# Fleet Control
A bilingual English–Tamil control room for 50 **simulated** heavy vehicles in Tamil Nadu. The ZIP contains the complete TypeScript source, compiled app, SQL migrations, local map, fonts, runtime dependencies and tests.

## Run on Windows
1. Choose **Extract All** and open the extracted **Fleet-Control** folder. Keep the files together in a writable folder.
2. Double-click **START-FLEET.cmd**. The launcher uses Node.js **22.14 or newer**. If necessary, install Node.js from [the Node.js download page](https://nodejs.org/en/download).
3. On first use, wait for the console to display **First sign-in**. Sign in as **admin** with the unique password printed there. Save the password. The browser opens at **http://127.0.0.1:4317** once the demo is ready.
4. Keep the console open while using the app. Press **Ctrl+C** to stop it. Run the same launcher again to reopen the saved fleet.

The local release starts offline with packaged runtime dependencies. It needs no npm installation, Docker account, map key, SIM or GPS tracker. Initial setup seeds the fleet and its recent history. A simulator refreshes positions every 12 seconds.

## Run from a terminal
From the extracted folder on Windows, macOS or Linux:

```sh
node --env-file-if-exists=.env dist/server.js
```

Open **http://127.0.0.1:4317**. On the first run the terminal prints the administrator password. A first-run message about a missing optional .env is harmless. To recover administrator access, stop the server, run the command below and save the newly printed password. If FLEET_ADMIN_PASSWORD is set, that setting supplies the password.

```sh
node --env-file-if-exists=.env dist/server.js --reset-admin
```

The local PostgreSQL-compatible PGlite database is in **data/**. Scope this directory and the launcher console to the intended local user. Run a single app process per data folder. Set PORT in a copy of .env.example if port 4317 is busy. The address printed by the launcher reflects the configured port.

## Try the dashboard
- **Fleet overview** shows six API counts, a zoomable map, the selected vehicle and recent alerts. Select a map marker or a vehicle ID. The schematic and dashed planned corridors are illustrative.
- **Vehicle register** supports vehicle/driver search, status filters, sorting, all specified telemetry columns and authorised exports. Open a unit to inspect the GPS trail, time stamps, calculated distance, stop rules, trip history and evidence.
- **Trip controls** support creation, start, pause, resume and completion. FL-005 starts without a trip. Enter a note and use it to try the full sequence. GPS stops are recorded independently.
- **Operations inbox** filters by vehicle, severity, type, date and acknowledgement. Open **More details** for recipient, delivery and acknowledgement history. Dispatchers can send an in-app message.
- **Reports** provides daily or monthly summaries, trips, speed events, offline periods, toll reconciliation and acknowledgements. Select **Export CSV** or **Print / save PDF**. Choose **Save as PDF** in the browser print dialog. Report days use India Standard Time.
- **User access** lets an administrator create an account, choose its role and restrict it to a region. Sign in as that user in another browser profile to try the scope. Supervisors can export and record toll evidence. Dispatchers operate trips and send messages. All three roles can acknowledge visible messages.
- The top-bar language switch preserves the page, search, filters and selected vehicle. It also saves the account preference. Vehicle registrations, driver names, receipt references and free text retain their source values.

## Edit, rebuild and test
The release bundles production dependencies. Install development tools from the lockfile to edit and test the code.

```sh
npm ci
npm test
npm run build
npm start
```

On Windows PowerShell, use **npm.cmd** if the local execution policy blocks npm.ps1. The build checks TypeScript and bundles React, Leaflet, fonts and the Express server. The automated suite uses an isolated in-memory database and generated test credentials.

## Deployment and integrations
See **docs/architecture.md** for the HLD, ERD, screens, API, data processing and delivery stages. See **docs/operations.md** for PostgreSQL/PostGIS, Docker, HTTPS, backup/restore, OSRM, map tiles and pilot dependencies. See **docs/verification.md** for release checks and their limits.

All seeded identities, registrations, trajectories and operational events are demo records. The data source is the simulator in both the local and Docker configurations. Real tracker ingestion, FASTag settlement and outbound SMS/WhatsApp require approved integrations. The app records a manual toll only when an authorised user enters an amount and receipt reference.
