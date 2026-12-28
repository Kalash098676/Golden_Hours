# GoldenHour

An ambulance green corridor **simulator** for Indiranagar, Bengaluru.
Status: Phase 2 of 5 (emergencies, ambulance and hospital assignment, routing).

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

Map data © OpenStreetMap contributors, available under the
[ODbL](https://www.openstreetmap.org/copyright).
