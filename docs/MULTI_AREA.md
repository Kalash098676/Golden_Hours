# Many hospitals, each with its own area

GoldenHour began with one area, Indiranagar in Bengaluru. Now each hospital that registers chooses its own service area and gets its own map,
ambulances, patients, routes and **simulated** signals. Nobody edits code for a new hospital.

## The plan

| Phase | What it adds |
|---|---|
| 1. Areas | The collection `areas`, road maps from OpenStreetMap for any place, saved compressed in the database, built one at a time in the background |
| 2. One world per area | An area manager. Each area has its own road graph, world, saved state, signals and priority desk. Every record carries an `areaId` |
| 3. Registration | A hospital chooses its place and radius on a map. After the approval the map is built by itself |
| 4. The right map | The server says where the map of a user is. No fixed centre is left in the pages |
| 5. Booking | A public link for each hospital, and a private tracking link for each patient |
| 6. Route and lights | The road route to the patient and on to the hospital, distance along the road, and each simulated signal on the way |
| 7. Tests | Two hospitals in two cities from the registration to the arrival, and attempts to reach the other one |

## Decisions

- **One area for each hospital that registers.** Two areas may overlap. Each then has its own copy of the same crossing.
- **Indiranagar is the default area** (`indiranagar`). Its map, predictions, planned spots and published results stay files of the program, as before.
- **The server decides the area.** It is written in the signed login. What a browser sends counts only for an admin, who may switch.
- **The engine in `backend/src/core` stays.** It always got the road graph and the world as input, so each area simply has its own.
- **Other areas have no predictions.** Ambulances drive there at the speed limit, or at an assumed speed for the kind of road. Planned spots, the heatmap and
  automatic moves need predictions too, so they are switched off there.
- **Signals come only from OpenStreetMap.** If none are marked there, the pages say so. None are invented.
- **`FLEET_MODE=real` keeps one area.** New areas exist only in the simulation.

## How a map is built

1. An admin approves the hospital. Its area is `PENDING`.
2. The queue takes one area at a time: `BUILDING`. A thread of its own downloads the roads and builds the graph, so that calls elsewhere go on.
3. The hospital and its ambulances must be within 300 m of a road. Then the map is saved in GridFS (`areaGraphs`), and the area is `READY`.
4. If OpenStreetMap does not answer, it is tried up to 5 times, after 30 seconds, 2, 10 and 30 minutes. Then the area is `FAILED`, with the reason. An admin can start it again.
5. After a restart an unfinished map starts again.

## How large an area can be

Measured on a laptop with real roads around the middle of Delhi and Mumbai, with `backend/scripts/measureAreas.js`:

| Radius | Crossings, Delhi / Mumbai | Junctions with signals | Memory | Saved | Sent to a page | Load after a start | Choosing an ambulance |
|---|---|---|---|---|---|---|---|
| 1 km | 366 / 745 | 3 / 11 | 1 / 2 MB | 0.1 MB | 0.02 MB | 0.1 s | 0.04 s |
| 2 km | 1671 / 2517 | 21 / 29 | 4 / 7 MB | 0.2 MB | 0.1 MB | 0.2 s | 0.1 s |
| 3 km | 3930 / 5840 | 46 / 57 | 9 / 13 MB | 0.5 MB | 0.2 MB | 0.4 s | 0.1 s |
| 4 km | 8550 / 12110 | 86 / 113 | 20 / 25 MB | 1.1 MB | 0.4 MB | 0.6 s | 0.3 s |
| 5 km | 14654 / 18434 | 109 / 193 | 31 / 35 MB | 1.8 MB | 0.6 MB | 0.8 s | 0.3 s |

**5 km is the most that can be chosen** (`MAX_AREA_RADIUS_KM`). While an ambulance is chosen nothing else happens on the server, and a rented server can be
several times slower than this laptop.
