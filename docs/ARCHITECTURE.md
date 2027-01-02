# Architecture

```mermaid
flowchart LR
  subgraph Browser
    pages["React pages, Leaflet map"]
    demo["Public demo and comparison<br/>src/core in a Web Worker"]
  end
  subgraph Server["Node server"]
    http["src/http<br/>routes, validation, roles"]
    ws["src/ws<br/>live news, what each role may see"]
    sim["src/sim<br/>clock, saves in the background"]
    core["src/core<br/>pure rules: dispatch, routing, spots, signals"]
    db["src/db<br/>the only code that talks to MongoDB"]
  end
  phone["Driver's phone, GPS"] --> http
  pages -- "commands and lists" --> http
  ws -- "state, 5 per second" --> pages
  http --> sim
  sim --> core
  sim --> ws
  http --> db
  sim --> db
  db --> mongo[("MongoDB")]
  ml["ml/ Python, offline<br/>traffic and calls"] -- "predictions.json, demand.json" --> core
```


- `src/core` knows nothing about Express or MongoDB. `tick(graph, world)`
  returns the next world, so tests can run whole trips in milliseconds.
- The server simulates 10 ticks per second and sends 5 updates. The browser
  draws slightly in the past and slides markers between known positions.
- The simulation never waits for the database. Failed saves are retried.
- Every request and live message is described in [API_DOCUMENTATION.md](API_DOCUMENTATION.md).

## Areas

Every hospital that registers gets its own area. `backend/src/areas/manager.js` holds one runtime for each area that is in use: road graph, world, runner, saved
live state, simulated signals and priority desk. It starts when somebody needs it, and stops after `AREA_IDLE_MINUTES` without anybody, never with an open call.
An error restarts only its own area. Maps of hospitals also know closed and private roads and forbidden turns: `core/routing/ruledSearch.js` searches from road to road instead of from crossing to crossing. More is in [MULTI_AREA.md](MULTI_AREA.md).

## The way of a call

With real crews (`FLEET_MODE=real`, `SHADOW_MODE=off`). In the simulation nobody has to accept, and in shadow mode people decide and the program only records.

```mermaid
stateDiagram-v2
  [*] --> WAITING: call saved, checked for doubles
  WAITING --> TO_PATIENT: ambulance chosen, crew asked
  TO_PATIENT --> WAITING: declined or no answer in 30 s, next crew
  TO_PATIENT --> ON_SCENE: arrived
  ON_SCENE --> TO_HOSPITAL: hospital chosen and told, patient on board
  TO_HOSPITAL --> COMPLETED: arrived
  WAITING --> CANCELLED: by a dispatcher
  TO_PATIENT --> CANCELLED: by a dispatcher
  ON_SCENE --> INTERRUPTED: closed by hand
  TO_HOSPITAL --> INTERRUPTED: closed by hand
```

After three crews without a yes, a dispatcher has to choose. Each step keeps its time, and each change by staff is in the activity log.

## The database

MongoDB. `backend/src/db` is the only code that uses it. Unique indexes stop double usernames, ambulance codes and hospital names. Checks of the fields happen in the
program (`backend/src/http/validate.js`), **not** in the database, so a change by hand in the database is not checked.

| Collection | Holds | Deleted |
|---|---|---|
| `emergencies` | Each call with its times, route, decisions and, with real ambulances, the exact place | The place after `PATIENT_DATA_DAYS`, the rest never |
| `ambulances`, `hospitals` | The fleet: code, home, duty, tracker, equipment. Beds, departments, plan | Never, only switched off, because old calls refer to them |
| `users` | Logins with role, password hash and encrypted second step | Never, only disabled |
| `areas` | The service area of each hospital: place, radius, and if its map is ready, see [MULTI_AREA.md](MULTI_AREA.md) | Never |
| `areaGraphs.files`, `areaGraphs.chunks` | The road maps of those areas, compressed (GridFS) | When a newer map of the same area has replaced it |
| `registrations` | Hospitals that asked to join | Never |
| `endedLogins` | Logins that were logged out before their time | When they would have ended |
| `auditLog` | Who changed or looked at what | After 180 days |
| `missedCalls` | Shadow mode: calls that were not entered, with a reason | Never |
| `pushSubscriptions` | Phones that ring for a new call | At logout |
| `priorityRequests`, `signals`, `signalDecisions` | Requests to simulated signals, timings, decisions | Requests after 30 days |
| `congestionEvents`, `segmentPredictions`, `modelMetrics` | Traffic jams that were added, predicted traffic, quality of the model | Never |
| `races` | Results of races | Never |
| `liveState`, `serverLease`, `meta` | The running city for a restart, which server decides, what the database is for and the last backup | Overwritten |

What each piece of patient data is for is in [PRIVACY.md](PRIVACY.md).

## When something fails

| What fails | What happens | What people see |
|---|---|---|
| Database | Calls go on in memory and are saved later. After 10 seconds an alert | "Calls are not being saved" on the map. With real ambulances: use the paper process |
| Server | The host restarts it, open calls go on. Optional: a second server | The page says that it is offline and tries again |
| Internet of a dispatcher | The page connects again and loads what it missed | "Offline", buttons are off |
| Internet of a driver | Steps wait on the phone, in order, with their time. Accepting needs a network | How many entries wait, and a button to phone the dispatcher |
| GPS of an ambulance | No new calls after 30 seconds. A trip goes on and can be closed by hand | "GPS signal lost" with its age, an alert during a trip |
| Routing: outside the map | The ambulance is still followed | "No route available" instead of a time |
| Hospital does not answer, or beds are old | Old numbers count as unknown after 2 hours. A refusal suggests the next hospital | "Has not answered yet", "unknown" |
| Crew does not answer | Next crew after 30 seconds, up to three, then a dispatcher | A warning on the call, an alert |
| Signal controller | Only a simulated one exists. A request without an answer ends as offline | "Controller offline". Signals keep their normal cycle |
| One broken call | It is set aside, the others go on | A warning on that call, an alert |

## Speed

| Measured | Result |
|---|---|
| One step of the simulation, six calls at once | 0.2 ms, 10 steps per second |
| One live message | 2.4 kB, before compression |
| Areas of 1 to 5 km around a hospital: memory and time | See [MULTI_AREA.md](MULTI_AREA.md#how-large-an-area-can-be) |
| Options for another ambulance or route | about 2 ms |
| Coverage of the whole map, once for each new hour of the simulation | about 0.2 s |
| Headline of the home page, new visitor, slow 4G | 1.7 s |

These are from one laptop on 30 December 2026. A small server is slower. Files with a fingerprint in their name are kept by the browser for a
year. The map library, the engine and the road data load only on pages that need them.
