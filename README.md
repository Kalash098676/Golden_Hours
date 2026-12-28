# GoldenHour

[![Tests](https://github.com/Kalash098676/Golden_Hours/actions/workflows/tests.yml/badge.svg)](https://github.com/Kalash098676/Golden_Hours/actions/workflows/tests.yml)

An ambulance green corridor **simulator** for Indiranagar, Bengaluru. Drop an
emergency on the map: the system picks an ambulance and a hospital, finds the
fastest route, turns signals green ahead of the ambulance, and compares the
trip with and without the corridor.

**This is a simulation.** Roads, one-way rules, signal locations and hospital
names come from OpenStreetMap. Ambulances, emergencies, traffic, signal
timings, beds and hospital specialties are made up. Nothing here is evidence of
real-world time savings.

![Home page: a recorded race with normal signals and the green corridor on one map](docs/images/home.jpg)

## Result: 100 simulated races

![Chart: 33 of 100 races saved no time, and the rest saved between 1 and 112 seconds](docs/experiment.svg)

| 100 paired races, same conditions on both sides | |
|---|---|
| Average time saved | 24.9 s, or 4.7% of the trip |
| 95% confidence interval for that average | 19.6 to 30.1 s |
| Median | 17.7 s |
| Races where the corridor was faster | 67 |
| Races with no difference | 33 |
| Races where it was slower | 0 |

Each race has a random patient location, emergency type, hour, day type and signal
state. In all 33 races with no difference, the trip met no red light even with
normal signals, so there was nothing to save. The normal side waits at every red light, which may overstate the
saving, and the extra waiting for other drivers is not counted.

`npm run experiment` in `backend` repeats exactly these races without a database. It also
saves the race closest to the average, which the home page replays.
The data for each race is in [docs/experiment.json](docs/experiment.json).

## Screenshots

| Live map | Race |
|---|---|
| ![Live map with ambulances, routes and signals](docs/images/live-map.jpg) | ![Two maps side by side, the corridor side has arrived first](docs/images/race.jpg) |

![Analytics page with average times and bar charts](docs/images/analytics.jpg)

## Features

- Live demo without a login: the same engine runs in the visitor's browser
- Public home page that replays a recorded race, with no login or server needed
- Live map over WebSockets, with the simulation running only on the server
- Dijkstra and A* with a hand-written priority queue, compared side by side
- Dispatch by road travel time, with a queue ordered by severity and waiting time
- Signals that always pass through yellow and all-red, with ranked conflicts
- Predicted traffic, congestion added by an admin, and rerouting
- Race view: the same trip with normal signals and with the corridor
- Analytics drawn with plain SVG
- JWT login with three roles

## Architecture

```
React + Leaflet  <-- WebSocket: state, 5 per second --  Node server
                 --- REST: commands and lists ------->    |
                                                          |- src/core   pure rules: engine, routing, signals, race
                                                          |- src/sim    runs the core on a clock, saves in the background
                                                          |- src/http   Express routes, validation, role checks
                                                          |- src/ws     sockets, and what each role may see
                                                          `- src/db     the only code that talks to MongoDB

Python (offline) --> predictions.json --> MongoDB --> road graph in memory
```

- `src/core` knows nothing about Express or MongoDB. `tick(graph, world)`
  returns the next world, so tests can run whole trips in milliseconds.
- The server simulates 10 ticks per second and sends 5 updates. The browser
  draws slightly in the past and slides markers between known positions.
- The simulation never waits for the database. Failed saves are retried.

## The public demo

`#/demo` needs no account, backend or database. A Web Worker runs the engine from `backend/src/core`
in the browser and sends the page the same messages as the server, so both use the same rules and
the same map. The road data loads only when someone opens the demo.

**The 60-second story** is a fixed list of two calls and one traffic jam in `backend/data/story.json`.
Everything that follows from them is decided by the engine. `npm run find:story` in `backend` finds the
list again if the rules change: it takes the first match where every situation really happens, and it
never looks at the time saved. The result card compares the same story with and without the corridor,
including the patient who had to wait.

The frontend build reads files from `backend` and `ml`. On Vercel, keep "Include files outside the
root directory in the Build Step" switched on (it is by default).

## Setup

You need Node.js 22.9 or newer and a MongoDB database (Atlas or local).

```powershell
cd backend
npm install
npm run setup:env          # creates .env with random secrets
# now set MONGODB_URI in backend/.env
npm run seed
npm run load:predictions
npm run dev
```

In a second terminal:

```powershell
cd frontend
npm install
npm run dev
```

### Log in

Open http://localhost:5173 and choose **Log in**. Each installation has its own random passwords, created
by `npm run setup:env`. To see yours, run this in `backend`:

```powershell
Select-String "^SEED_" .env
```

| Username | Password: the value after | Can do |
|---|---|---|
| `admin` | `SEED_ADMIN_PASSWORD=` | Everything below, plus ambulances, hospitals, signals, traffic and simulation speed |
| `dispatcher` | `SEED_DISPATCHER_PASSWORD=` | Create emergencies, live map, races, analytics |
| `driver1` to `driver6` | `SEED_DRIVER_PASSWORD=` | Only their own ambulance, route and current job |

The server checks the role on every REST route and filters every WebSocket
message. Hiding buttons in the browser is only for convenience.

`npm run seed` puts the starting data and passwords back, including changes made on
the Manage page to seeded ambulances, hospitals and signals.

Run `npm test` in either folder. GitHub Actions runs every test on each push. `npm run import:osm` (in backend) downloads
the roads again, but you do not need it: `graph.json` is already saved. If you
do run it, run `npm run seed` afterwards so all locations match the new roads.

There is a [2-minute demo script](docs/DEMO.md).

## Put it online

The frontend can run on Vercel and the backend on Render. The browser then talks to Render directly.

| Where | Setting | Value |
|---|---|---|
| Render | Root directory, build, start | `backend`, `npm install`, `npm start` |
| Render | `MONGODB_URI`, `JWT_SECRET` | The same values as in `backend/.env` |
| Render | `ALLOWED_ORIGINS` | The Vercel address, such as `https://example.vercel.app` |
| Vercel | Root directory | `frontend` |
| Vercel | `VITE_BACKEND_URL` | The Render address, such as `https://example.onrender.com` |

Vercel reads `VITE_BACKEND_URL` while building, so deploy again after changing it. MongoDB Atlas must
allow connections from Render under **Network Access**.

## How a race stays fair

Both sides are separate worlds built from the same inputs: ambulance, hospital,
traffic, start time and seed. The seed sets where each signal is in its cycle.
Traffic is frozen at the start, because otherwise the slower side could reach a
new hour and drive in different traffic. A test checks that both sides use the same
roads and that all the time saved comes from shorter waits at red.

**Assumption:** on the normal side the ambulance waits at every red light. Real
ambulances often pass red lights carefully, so the result may overstate the
time saved.

## Traffic model

`ml/` creates 8 weeks of simulated travel times and compares three models.
Weeks 1-6 train them, week 7 picks the best one and week 8 gives the scores:

| Model | MAE | RMSE |
|---|---|---|
| Historical average (baseline) | 0.155 | 0.237 |
| Linear regression | 0.174 | 0.257 |
| **Random forest (used)** | **0.137** | **0.213** |

Errors are in "slowdown" units: 2.0 means a road takes twice as long as when
it is empty. **The traffic is simulated, so these scores say nothing about
real roads.**

The predictions are already saved in `ml/output/predictions.json`, so you only
need Python to train the model again:

```powershell
cd ml
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
.venv\Scripts\python generate_data.py
.venv\Scripts\python train.py
.venv\Scripts\python -m unittest discover tests
```

Then run `npm run load:predictions` in `backend` and restart the server.

## Libraries

| Library | Why |
|---|---|
| express, ws | HTTP routes and WebSockets |
| mongodb | Official database driver |
| jsonwebtoken | Signs and checks logins |
| react, vite, leaflet | Interface, build tool, map |
| @fontsource/barlow | Fonts, served with the site |
| scikit-learn, pandas, numpy | Traffic model, offline only |

Password hashing uses `scrypt`, which is built into Node.

## Known limits

- The live state is in memory: a restart ends active trips, and only one server can run.
- Each junction has two phases, without separate turn signals. Turn restrictions are ignored.
- The cost of the corridor to other traffic is not measured.
- Ambulances drive exactly at the predicted speed, so predictions are never wrong here.
- A token stays valid for up to 8 hours. Changing a user's role does not cancel it.
- Analytics cover completed trips only, at any simulation speed.

Map data © OpenStreetMap contributors, available under the
[ODbL](https://www.openstreetmap.org/copyright).
