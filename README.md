# GoldenHour

An ambulance green corridor **simulator** for Indiranagar, Bengaluru.
Status: Phase 4 of 5 (simulated traffic, travel-time model, rerouting).

The road network and signal locations come from OpenStreetMap. Ambulances,
bed counts and hospital specialties are simulated. The results are not
evidence of real-world time savings.

## Setup

You need Node.js 22.9 or newer and a MongoDB database (Atlas or local).

```powershell
cd backend
npm install
Copy-Item .env.example .env    # then set MONGODB_URI in .env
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

Open http://localhost:5173

Click the map to create an emergency. Use "Compare a route" to see Dijkstra
and A* side by side.

Run `npm test` in either folder. `npm run import:osm` (in backend) downloads
the roads again, but you do not need it: `graph.json` is already saved. If you
do run it, run `npm run seed` afterwards so all locations match the new roads.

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

Map data © OpenStreetMap contributors, available under the
[ODbL](https://www.openstreetmap.org/copyright).
