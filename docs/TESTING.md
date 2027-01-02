# Tests

| Tests | Where | What they check |
|---|---|---|
| Rules (unit) | `backend/test`, `frontend/test` | Choice of ambulance and hospital, times, GPS, signals, reports, texts. Fast, without a server |
| Server (integration) | `backend/test` | The real HTTP and WebSocket code with storage in memory: login, every route with every role, a whole call, two requests at once |
| Real database | `backend/test/realMongo.test.js`, `failover.test.js` | Deleting places, logins, backup and restore, a second server taking over |
| Browser (end to end) | `e2e/tests` | People with their own pages: visitor, dispatcher, admin, hospital, driver |
| Real ambulances in a browser | `e2e/tests/real.spec.js` | The complete server with `FLEET_MODE=real`: two login steps, accepting, the hospital's answer, no network, arrival, and shadow mode |
| Many hospitals | `areas`, `multiArea`, `registerArea`, `booking`, `twoCities` in `backend/test` | Maps from made-up answers of OpenStreetMap, two hospitals in two cities from the form to the arrival, and that neither reaches the other one |
| Roads and rules of these maps | `routeRules`, `mapUpgrade` in `backend/test`, `turnRules` in `frontend/test` | Closed and private roads, forbidden turns in every kind of search, the margin, and older maps that are built again only without an open call |
| Predictions | `ml/tests` | The models and the reader for past calls |
| Security | `access`, `security`, `accounts`, `privacy`, `twoFactor` in `backend/test`, and the job `checks` | Roles, floods, wrong tokens, secrets in Git, packages with known problems |
| Load | `npm run test:load` in `backend` | See [below](#load-test) |

## Running them

```powershell
cd backend;  npm test
cd frontend; npm test; npm run build
cd ml;       .venv\Scripts\python -m unittest discover tests
cd e2e;      npm test
```

**Without a MongoDB on your computer, the tests that need one are skipped**, and the output says how many. To run them too, start one and set
`$env:E2E_MONGODB_URI = "mongodb://127.0.0.1:27017"`.

The browser tests need Google Chrome and `npm install` in all three folders. They start their own servers on ports 4100 to 4102 and 5174 to 5176, with new
random passwords, and never read `backend/.env`. Only a database on the same computer is accepted, because the tests delete the databases `goldenhour_e2e`,
`goldenhour_e2e_send` and `goldenhour_e2e_shadow` before they start.

GitHub runs all of this on every push ([tests.yml](../.github/workflows/tests.yml)) with an empty MongoDB, only the load test not.

## Tests that watch the documents

A test fails if a link between these documents is broken, if [API_DOCUMENTATION.md](API_DOCUMENTATION.md) lists other routes or roles than the server has, if a setting is missing in
[DEPLOYMENT.md](DEPLOYMENT.md#9-settings), or a collection in [ARCHITECTURE.md](ARCHITECTURE.md#the-database).

## Load test

`npm run test:load` in `backend` plays 100 phones and 20 dispatchers against the real server code, with storage in memory. The size of the pilot is not decided. This is ten
times a pilot of **10 ambulances, which is an assumption**. 50 calls is the most the server allows at once. Each call was sent twice.

| | 50 ms per save | 1 second per save |
|---|---|---|
| Place of a phone answered, median / 99% | 9 / 38 ms | 7 / 50 ms |
| Ambulance chosen after, median / longest | 30 / 120 ms | 54 / 115 ms |
| New call answered, median / longest | 123 / 186 ms | 3.0 / 3.1 s, marked as "not saved" |
| Between two updates of the map, 99% | 252 ms | 262 ms |
| Calls lost or doubled | 0 of 50 | 0 of 50, but 30 were still waiting to be saved at the end |
| Server | 33% of one processor, 115 MB | 33%, 116 MB |

One run each of 25 and 20 seconds, on a laptop, with phones on the same computer that hardly moved. **It was not run on a rented server.** The smallest paid one has half a processor, probably
slower than this laptop's, so 100 ambulances may be too much for it. Run the test there first.

It found one real fault: 600 requests a minute were allowed for each network address, and a phone sends 30. So 20 phones behind one address
would have locked each other out. Now each login behind an address has its own limit.

| Trouble | Test in `backend/test` |
|---|---|
| Database down, then back | `degradedMode`, `recorder` |
| Restart during a trip | `realTime`, `restore` |
| Clock set back, stall | `realTime`. A clock set *forward* is not noticed |
| Same message twice, or in the wrong order | `duplicateCall`, `gpsQuality` |
| Phone without network | `gpsQuality`, `offlineSteps`, and `stepQueue` in `frontend/test` |
| The leading server is killed during a trip | `failover`, on a real MongoDB |

## What no test shows

- No real phone, vehicle tracker, crew, hospital or mobile network was ever part of a test. Phones and trackers are made up.
- The limits in the rules (30 seconds, 50 metres, 2 hours and others) are guesses. Tests show that they are kept, not that they are right.
- The page is checked in Chrome only. Screen readers were not tried by a person who uses one.
- Passing tests do not make GoldenHour safe for patients.
