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

## Booking by a patient

Each hospital has a public link, `#/book/<code>`, on its own page. It can be replaced, and an admin can make one for any hospital. The page exists only in the simulation.

- The patient gives a place inside the circle, a phone number, the kind of emergency and four answers. One yes makes the call critical, otherwise it is serious.
- A place outside is refused, and the page shows 112 and 108. The same happens if no hospital of the area can treat this kind of emergency now.
- The engine sends the free ambulance with the shortest time by road. If none is free, the page says so, and the call waits for the next one.
- The private link, `#/track/<code>`, shows only this trip: step, ambulance, distance by road and estimated time. It ends with the trip, and so do the phone number
  and the exact place. See [PRIVACY.md](PRIVACY.md).

## The way on the map

`backend/src/core/tripView.js` describes the whole trip: the road that is driven now, the fastest road from the patient to the chosen hospital (dashed), and each
signal on both. The page of the driver, of the hospital and of the dispatcher show it, with the distance by road and "estimated, without live traffic".

- The place comes from the phone of the driver if it is shared, otherwise from the simulator, and the page says which. A place that is too old is called old, and a patient does not see it at all.
- Signals are called "Simulated". Critical patients get the full corridor, serious ones only keep a green light, and every change goes through yellow and all-red.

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

## How many areas a server can hold

Registered areas that nobody uses cost only space in the database. What counts is how many run at the same time: those with an open page, an open call, or
use in the last `AREA_IDLE_MINUTES`.

Measured with the complete server and a local MongoDB on a laptop, real roads of Mumbai, and a map that was built for each area in between. "Peak" is the most
memory of the whole program, also while the next map was built.

| Areas running, besides Indiranagar | JavaScript memory | Whole program | Peak |
|---|---|---|---|
| None | 28 MB | 104 MB | 121 MB |
| 1, 2, 3, 4 of 5 km | 79, 130, 181, 232 MB | 228, 376, 363, 487 MB | 314, 412, 483, 526 MB |
| 2, 4, 8 of 2 km | 42, 55, 82 MB | 213, 243, 262 MB | 256, 300, 322 MB |

A server with 512 MB gives JavaScript about 256 MB by default. **With that limit, the server stopped at the fifth area of 5 km.** So the size counts, not only the number:
`MAX_LIVE_ROADS` (50,000) lets two areas of 5 km in a dense city run. Of smaller areas, up to 3 km, `MAX_LIVE_AREAS` (6, with Indiranagar) lets five run. If all are in use, the next
visitor reads "This server is busy with other hospitals". An area with an open call never stops.

These numbers are from Windows. **They were not measured on Render.** With four areas of 5 km the program used about 13% of one core of this laptop, and a small rented
server has only a part of a core, so the processor can be the limit before the memory.

## Tried with real maps

On 2 January 2027, with the complete server, a local MongoDB and OpenStreetMap: one made-up hospital in Delhi and one in Mumbai, with a radius of 2.5 km and two ambulances each.

| | Delhi | Mumbai |
|---|---|---|
| Map ready after the approval | 3 s | 27 s, after Delhi |
| Roads, junctions with signals | 3540, 33 | 5137, 43 |
| Booked ambulance: to the patient, then to the hospital | 1.0 km, 1.6 km | 1.7 km, 1.6 km |

![Delhi](images/area-delhi.png)
![Mumbai](images/area-mumbai.png)

Not tried: a registration, a booking or a phone's GPS on the published site, the real address search (the tests use a made-up answer), and a server at Render.
