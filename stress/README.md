# Stress testing Hebtus

A small kit for learning how this backend behaves under load: a bulk data seeder and [k6](https://k6.io)
scenarios. Nothing here changes the application.

```
stress/
├── seed-bulk.js        # generates ~5k events, ~11k tickets, ~100k bookings, 500 users + fixtures.json
├── fixtures.json       # (generated, git-ignored) pre-signed JWTs and IDs used by the scripts
└── k6/
    ├── common.js       # shared config, thresholds, request helpers
    ├── browse.js       # anonymous browsing, ramping up to 400 req/s
    ├── auth.js         # logins (bcrypt), ramping up to 40 req/s
    ├── creator.js      # authenticated creator dashboards, up to 100 req/s
    ├── booking-race.js # 50 buyers, 1 seat: correctness under concurrency
    └── soak.js         # realistic mix at 30 req/s for 1 hour
```

## 1. Prerequisites

- **k6**: `winget install k6 --source winget` (or `choco install k6`), then check with `k6 version`.
- **MongoDB** server binaries (`mongod`). Any local install works.
- Optional, for profiling the server: `npx clinic` (clinic.js).

## 2. Run it

Use two terminals (PowerShell shown). Everything uses your local MongoDB (`127.0.0.1:27017`) but in a
**separate database, `hebtus_stress`**. The seeder drops and recreates that database, and refuses to run
on any database whose name doesn't contain "stress", so your `Hebtus` data is never touched.

**Terminal 1: seed, then start the API in "stress" mode**
```powershell
npm run stress:seed

$env:NODE_ENV = 'stress'            # utils/email.js only sends in development/production, so no emails go out
$env:PORT = '3000'
$env:DATABASE_DEPLOY = 'mongodb://127.0.0.1:27017/hebtus_stress'
# Dummy credentials: keeps bookings from uploading QR codes to Cloudinary, and satisfies the OAuth setup
$env:CLOUD_NAME = 'disabled'; $env:CLOUD_KEY = 'disabled'; $env:CLOUD_KEY_SECRET = 'disabled'
$env:GOOGLE_CLIENT_ID = 'disabled'; $env:GOOGLE_CLIENT_SECRET = 'disabled'
$env:FACEBOOK_CLIENT_ID = 'disabled'; $env:FACEBOOK_CLIENT_SECRET = 'disabled'
node server.js
```
- **Check the server's first log line says `Connecting to the deployed DB`.** If it says `local DB`,
  `NODE_ENV` isn't `stress` in that terminal. The server then falls back to `config.env`
  (`NODE_ENV=development`, `DATABASE_LOCAL`), connects to your normal database, and every pre-signed token
  gets a 401 "user no longer exists". The `$env:` lines only apply to the terminal you typed them in.
- Environment variables take precedence over `config.env`, so your normal config is untouched. The rest
  (including `JWT_SECRET`) still comes from `config.env`.
- **The seeder and the server must use the same `JWT_SECRET`**, because the seeder pre-signs the login
  tokens. Both read it from `config.env`. If you set `$env:JWT_SECRET` in one terminal, set it in the other
  too, or the scripts get 401s.
- Seed size is configurable: `STRESS_USERS`, `STRESS_EVENTS`, `STRESS_BOOKINGS`.

Optional: run the stress database in its **own** `mongod` so load tests don't share a server with your dev
databases. Start one on another port and point both `STRESS_DATABASE` and `DATABASE_DEPLOY` at it:
```powershell
mkdir $env:TEMP\hebtus-stress-db -Force
& "C:\Program Files\MongoDB\Server\6.0\bin\mongod.exe" --port 27999 --dbpath $env:TEMP\hebtus-stress-db
# then, in the other terminals: $env:STRESS_DATABASE / $env:DATABASE_DEPLOY = 'mongodb://127.0.0.1:27999/hebtus_stress'
```

**Terminal 2: run a scenario**
```powershell
npm run stress:browse      # or stress:auth, stress:creator, stress:race, stress:soak
k6 run -e PEAK_RATE=100 stress/k6/browse.js   # every script accepts overrides like this
```
`stress:race` resets the race ticket first (`npm run stress:reset-race`), so it can be re-run.

## 3. Reading k6 results

| Metric | Meaning |
|---|---|
| `http_req_duration` `p(95)` | 95% of requests were faster than this. **Watch percentiles, not the average.** |
| `http_req_duration{name:...}` | The same, per endpoint (requests are tagged by name in `common.js`) |
| `http_req_failed` | Share of requests with an unexpected status |
| `dropped_iterations` | Arrival-rate scenarios only: requests k6 *couldn't start* because all VUs were stuck waiting. The server has fallen behind. |
| `vus` / `vus_max` | How many virtual users k6 needed. It climbs as responses slow down. |
| ✓ / ✗ next to thresholds | Pass/fail against the targets (`p(95) < 500ms`, `< 1%` errors). The exit code is non-zero if any fail. |

The scripts use **arrival-rate** executors: they start N requests per second regardless of how slow the
server gets, like real users who don't wait for each other. With closed VU loops, a slow server would
quietly receive fewer requests and look healthier than it is.

## 4. Watching the server while a test runs

- **Node process**: Task Manager CPU and memory for `node.exe`. A single process can only use one core.
- **Event loop**: `npx clinic doctor --autocannon [ -c 20 /api/v1/events ] -- node server.js` diagnoses
  whether slowness comes from CPU, I/O or the event loop. `npx clinic flame -- node server.js` shows a
  flamegraph of CPU time.
- **MongoDB**, in `mongosh "mongodb://127.0.0.1:27017/hebtus_stress"`:
  ```js
  db.setProfilingLevel(1, { slowms: 50 })                 // log queries slower than 50 ms
  db.system.profile.find().sort({ millis: -1 }).limit(5)  // the worst ones
  db.tickets.find({ eventID: ObjectId("...") }).explain("executionStats")  // COLLSCAN = no index used
  ```
  Also `mongostat` and `mongotop` (add `--port` if you use a separate mongod) for live operations per second.

## 5. Baseline (measured on the dev laptop)

Measured with the default seed by replaying the scenarios' requests at **10 concurrent requests**, which is
very light load. Your k6 numbers at higher rates will be worse; that's the point.

| Endpoint | p50 | p95 |
|---|---|---|
| `GET /events` (list, category, date range) | ~80 ms | 110–180 ms |
| `GET /events?online=true` | 45 ms | 60 ms |
| `GET /events/:id` | 27 ms | 34 ms |
| **`GET /events?free=true`** | **4.2 s** | **5.0 s** |
| `GET /creators/events` | 260 ms | 400 ms |
| `GET /events/:id/sales?netsales=true` | 205 ms | 265 ms |
| **`POST /login`** | **2.7 s** | **2.7 s** (≈ 3–4 logins/s in total) |

Two findings worth understanding:

1. **Logins slow down everything.** `GET /events/:id` took **7 ms alone, but 1.2 s while 5 logins
   were running**. bcrypt (cost 12, pure-JS `bcryptjs`) keeps the single Node thread busy, so every other
   request waits in line.
2. **Overselling (now fixed).** With 50 buyers racing for 1 seat, **3–15 bookings succeeded**, and the
   ticket's `currentReservations` still said **1**. The booking hook in `models/bookingModel.js` read the
   ticket, added in memory, then saved, so concurrent saves overwrote each other (*lost updates*). That's
   why `booking-race.js` counts the bookings themselves rather than trusting the counter. After switching
   to an atomic conditional update (experiment 4), every run gives exactly 1 winner and 49 "sold out".

## 6. Experiments to try

Form a hypothesis, change **one thing**, re-run the **same** scenario, compare. Run each test 2–3 times;
the first run warms caches.

1. **Indexes.** `tickets.eventID`, `bookings.eventID`, `bookings.ticketID` and `notifications.attendeeID`
   have no indexes, so lookups scan whole collections. In mongosh:
   ```js
   db.tickets.createIndex({ eventID: 1 })
   db.bookings.createIndex({ eventID: 1 })
   db.bookings.createIndex({ ticketID: 1 })
   ```
   Then re-run `creator.js` and `browse.js`, and watch `events_free` especially. Drop them again with
   `db.tickets.dropIndex({ eventID: 1 })` to compare. (To keep them for good, declare them in the schemas.)
2. **More cores.** Run the API as a cluster: `npx pm2 start server.js -i max`, then `npx pm2 logs`, and
   `npx pm2 delete all` to stop it. Re-run `auth.js`. Logins should scale with cores, because the app is
   stateless (JWT).
3. **Cheaper hashing.** Temporarily lower the cost in `models/userModel.js`
   (`bcrypt.hash(this.password, 12)` → `10`) and reseed. Every step down roughly halves the time. This is a
   security trade-off, which is why real systems scale out instead.
4. **Fix the race. ✅ Done.** The booking hook in `models/bookingModel.js` now reserves seats with one
   atomic, conditional update
   (`Ticket.findOneAndUpdate({ _id, $expr: { $lte: [{ $add: ['$currentReservations', qty] }, '$capacity'] } }, { $inc: ... })`),
   and `booking-race.js` reports exactly 1 successful booking. Try it the other way round: temporarily
   restore the read/add/save version, re-run, and watch the oversell come back. The Jest test
   `never sell more seats than a ticket has` in `__test__/regressionTests/` covers it too.
5. **Write-on-read.** Every `GET /events` first runs an `updateMany`
   (`Event.makeDuePrivateEventsPublic`). Move it to a timer in `server.js` and compare `browse.js`.
6. **Deep pagination.** Request `?page=200`. `skip()` still walks all the skipped documents.

## 7. Caveats

- Running k6 and the server on the **same machine** makes them compete for CPU, so numbers are pessimistic
  and noisy. Use them to compare before and after a change, not as absolute capacity.
- Don't stress test third-party services (Cloudinary, SendGrid, Google, Facebook). That's why their
  credentials are dummies above.
- Clean up: stop `mongod` (Ctrl+C) and delete `%TEMP%\hebtus-stress-db`.
