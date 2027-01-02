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
4. If OpenStreetMap does not answer, it is tried up to 5 times, after 30 seconds, 2, 10 and 30 minutes. Then the area is `FAILED`, with the reason. An admin can start it again. If OpenStreetMap refused the server, a browser can help, see below.
5. After a restart an unfinished map starts again.

### If the server cannot download

The public servers of OpenStreetMap refuse many addresses of cloud providers. On 2 January 2027 a free server at Render got no answer from the first one and "too many requests" from the second, while both
answered a normal computer within seconds. There are three ways around it.

**1. The browser of an admin (nothing to install).** The server always tries first. If it is refused and an admin has the page **Manage** open, that browser does the work by itself:

1. It borrows the map. The server answers with the question for OpenStreetMap (the same `roadQuery()`) and the box. For 5 minutes nobody else builds this map.
2. It asks each public server once, leaves out the points outside the box, compresses the rest and uploads it.
3. The server checks everything and builds the map in its usual thread. Then the area is `READY`.

The page shows each step. It builds one map at a time and starts each only once by itself. After a failure it waits at least a minute, and then **Build map now** under **Manage > Areas** tries again. The button also works for a map
that has failed and for one from an older version. Meanwhile the hospital reads "Your map is waiting for an administrator". Server and browser share one queue, so a map is never built twice. A map is never replaced during an open
call, also not if the call comes during the upload. The old map works until the new one is ready.

**2. An own or paid server.** Set `OVERPASS_URL`. It is asked before the public ones. Browsers never learn this address.

**3. A command.** On a computer with `backend/.env`: `npm run build:areas` in `backend`. It builds every new map that waits or has failed and saves it in the same database, also while the server runs.

Measured on 2 January 2027 with real roads, a server that could not reach OpenStreetMap and 256 MB for JavaScript:

| Area of 3 km in Delhi, through the browser | |
|---|---|
| From the approval to the ready map | 13 s |
| Upload | 0.6 MB, unpacked 4.5 MB |
| Most memory of the server | 234 MB, 129 MB before |
| Map | 12,033 roads, signals at 86 junctions: the same as when the server downloads them |

The largest area that can be chosen, 5 km in Mumbai, is an upload of about 1.4 MB, 8 MB unpacked. The limits are 8 and 50 MB.

## Which roads a map has

**A margin.** Roads are downloaded up to `AREA_MARGIN_KM` (1 km) outside the box around the service area, because the fastest way can lead just outside. The service area stays as it was:
a patient, a call or an ambulance's starting place in the margin is refused. The dashed border on the map is the box of the service area.

**Who may drive there.** `access`, `vehicle`, `motor_vehicle` and `emergency` are read in this order, and the last one that is known decides. So `emergency=yes` or `designated` opens a road.

- Closed (`no`): the road is not on the map.
- Private: used only to reach a start or an end on it, never to drive through. `destination`, `customers`, `delivery`, `permit`, `military` and the like count the same.
- Distance and time are never raised for a private road. Only the choice of roads changes.

**Forbidden turns.** All `no_` and `only_` rules for left, right and straight on, and `no_u_turn`, if they belong to one crossing. `except=emergency` switches a rule off. Not used, but counted and shown to an
admin under "Manage": rules over several roads (a via way), rules for some hours, and incomplete ones.

- The search remembers the road on which it arrives (`core/routing/ruledSearch.js`). Every search uses it: choosing an ambulance, the drawn way, new ways and alternatives.
- A map without private roads and forbidden turns uses the old search, so Indiranagar and its results are exactly as before.
- Roads that the rules cut off from the rest are left out when the map is built. Should a place still have no way, the call waits, and the dispatcher and the patient read why. The area goes on.

**Not read:** service roads and driveways (`highway=service`), gates and bollards, and limits for height, weight or hours. So a campus that has only service roads is reached at the nearest larger road.

## Maps from an older version

Each area has a `mapFormat`. If it is lower than `areas/mapFormat.js` says, or missing, the map is built again in the background: one at a time, after all new hospitals, and never with an open call in that area (it looks
again after a minute). The old map is used until the new one is complete. Then the area stops for a moment, changes to it and starts again, and open pages load the new roads.

If it fails, the old map stays, and an admin reads the reason under "Manage". It is tried again later. Hospitals, ambulances, calls and trips are never deleted, and signal times that an admin changed stay. Only the
file of the old map is deleted, after the new one is in use.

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

| Radius | Crossings, Delhi / Mumbai | Roads, both directions as one | Junctions with signals | Memory | Saved | Sent to a page | Load after a start | Choosing an ambulance |
|---|---|---|---|---|---|---|---|---|
| 1 km | 1648 / 2494 | 2252 / 3187 | 21 / 29 | 4 / 6 MB | 0.2 MB | 0.1 MB | 0.05 s | 0.01 s |
| 2 km | 3864 / 5759 | 5491 / 7411 | 46 / 57 | 8 / 10 MB | 0.5 MB | 0.2 MB | 0.1 s | 0.01 s |
| 3 km | 8491 / 12023 | 12033 / 15462 | 86 / 113 | 17 / 21 MB | 1.1 MB | 0.4 MB | 0.4 s | 0.03 s |
| 4 km | 14493 / 18295 | 20319 / 23895 | 109 / 193 | 25 / 29 MB | 1.8 MB | 0.6 MB | 0.6 s | 0.05 s |
| 5 km | 20776 / 23623 | 28941 / 30902 | 145 / 245 | 31 / 31 MB | 2.3 MB | 0.8 MB | 0.8 s | 0.06 s |

All with the margin of 1 km. It adds 30 to 40% more roads to an area of 5 km, and makes those of an area of 1 km about four times as many. An area of 5 km still needs
no more memory than before the margin, because the points of a two-way road are now kept only once.

Choosing one of five ambulances in an area of 5 km, the same places and the same data (middle of 25 tries, longest in brackets):

| | Before the margin and the rules | Now |
|---|---|---|
| Delhi | 25 ms (42) | 52 ms (70) |
| Mumbai | 33 ms (43) | 57 ms (84) |

Sending it, with the way to the patient and to the hospital, takes about 0.2 s, like before. Laptop times change from run to run by about a third.

**5 km is the most that can be chosen** (`MAX_AREA_RADIUS_KM`). While an ambulance is chosen nothing else happens on the server, and a rented server can be
several times slower than this laptop.

## How many areas a server can hold

Registered areas that nobody uses cost only space in the database. What counts is how many run at the same time: those with an open page, an open call, or
use in the last `AREA_IDLE_MINUTES`.

Measured with the complete server and a local MongoDB on a laptop, real roads of Mumbai, and a map that was built for each area in between. "Peak" is the most
memory of the whole program, also while the next map was built.

| Areas running, besides Indiranagar | JavaScript memory | Whole program | Peak |
|---|---|---|---|
| None | 27 MB | 107 MB | 123 MB |
| 1, 2 of 5 km | 76, 124 MB | 249, 355 MB | 339, 485 MB |
| 1, 2, 3, 4, 5 of 3 km | 52, 76, 100, 125, 125 MB | 196, 317, 254, 367, 392 MB | 249, 340, 375, 391, 432 MB |

A server with 512 MB gives JavaScript about 256 MB by default, and the measurement used that limit. So the size counts, not only the number: `MAX_LIVE_ROADS` (65,000) lets **two**
areas of 5 km in a dense city run, or **four** of 3 km. With a third one of 5 km the peak was 581 MB, which is too much. Of smaller areas, `MAX_LIVE_AREAS` (6, with Indiranagar) lets
five run. If all are in use, the next visitor reads "This server is busy with other hospitals". An area with an open call never stops.

Building a map needs the most memory, for a few seconds. Its thread may use about 200 MB, and a map that needs more fails alone. The peak of 485 MB is close to 512 MB, so keep to
3 km on such a server if you can.

These numbers are from Windows. **They were not measured on Render.** With two areas of 5 km the program used about 10% of one core of this laptop, and a small rented
server has only a part of a core, so the processor can be the limit before the memory.

## Tried with real maps

On 2 January 2027, with the complete server, a local MongoDB and OpenStreetMap: one made-up hospital in Delhi and one in Mumbai, with a radius of 2.5 km and two ambulances each.

| | Delhi | Mumbai |
|---|---|---|
| Map ready after the approval | 3 s | 6 to 22 s, after Delhi |
| Roads with the margin, junctions with signals | 8270, 75 | 11157, 91 |
| Booked ambulance: to the patient, then to the hospital | 1.1 km, 2.4 km | 1.8 km, 1.6 km |

![Delhi](images/area-delhi.png)
![Mumbai](images/area-mumbai.png)

The map of Delhi was then replaced by one from the version before (3540 roads), and the server started again with an open call. It kept the old map while the call was open, and had the new one
after the call was cancelled. No hospital, ambulance or call was lost.

### Compared with OSRM

Ten random routes in each city, areas of 5 km, against the public server of [OSRM](https://project-osrm.org), which also uses OpenStreetMap. "Same road" is the part of our way that lies on theirs.

| | Delhi: ours, OSRM, difference, same road | Mumbai: ours, OSRM, difference, same road |
|---|---|---|
| 1 | 3.50, 3.32 km, 6%, 74% | 9.34, 9.31 km, 0%, 73% |
| 2 | 9.54, 9.65 km, -1%, 65% | 6.83, 7.86 km, -13%, 68% |
| 3 | 4.75, 4.93 km, -4%, 68% | 5.80, 5.79 km, 0%, 100% |
| 4 | 2.13, 2.13 km, 0%, 100% | 5.23, 5.03 km, 4%, 87% |
| 5 | 7.84, 8.44 km, -7%, 21% | 8.54, 8.30 km, 3%, 80% |
| 6 | 4.12, 4.12 km, 0%, 100% | 9.68, 9.65 km, 0%, 23% |
| 7 | 9.66, 10.22 km, -5%, 75% | 2.41, 2.41 km, 0%, 100% |
| 8 | 11.88, 11.86 km, 0%, 100% | 12.16, 12.18 km, 0%, 48% |
| 9 | 7.79, 7.84 km, -1%, 93% | 10.58, 10.58 km, 0%, 90% |
| 10 | **4.40, 5.59 km, -21%, 6%** | 10.52, 10.19 km, 3%, 85% |

Only Delhi 10 differs by more than 15%. OSRM stays on the large Vande Mataram Marg, which it takes to be fast. We take the shorter way over Dev Prakash Shastri Road. OSRM itself needs 536 s for its way and 540 s for
ours, so both are equally good, and no road or rule is missing. Such a comparison cannot show whether the times are right: neither knows the traffic.

Of 250 random routes in each area, the old maps used a closed road in 23 to 75, a private shortcut in 1 to 29 and a forbidden turn in up to 3. The new maps use none. The margin made the worst detour
up to 1.5 times faster, but only a few routes in a hundred change because of it.

Not tried: a registration, a booking or a phone's GPS on the published site, the real address search (the tests use a made-up answer), and a server at Render.
