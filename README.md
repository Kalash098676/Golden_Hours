# GoldenHour

[![Tests](https://github.com/Kalash098676/Golden_Hours/actions/workflows/tests.yml/badge.svg)](https://github.com/Kalash098676/Golden_Hours/actions/workflows/tests.yml)

**For private hospitals with their own ambulances: where they should wait, which patient is coming, and how much priority each patient
needs.**

GoldenHour simulates ambulances on the real roads of Indiranagar, Bengaluru. It finds better waiting spots,
turns signals green ahead of an ambulance, and measures what each of them saves and costs. In the simulation, where ambulances
wait matters more than green lights, and the two work best together.

| 400 simulated patients | Average trip | Saved |
|---|---|---|
| Starting spots, normal signals | 492 s | |
| Green lights only | 470 s | 23 s |
| Better waiting spots only | 435 s | 57 s |
| **Both together** | **416 s** | **76 s** |

The starting spots were random and worse than average. Compared with an average random layout, both together
save 61 s. [All results and their limits](#result-better-waiting-spots-help-more-than-green-lights) are below.

**This is a simulation.** Roads, one-way rules, signal locations and hospital
names come from OpenStreetMap. Ambulances, emergencies, traffic, signal
timings, beds and hospital specialties are made up. Nothing here is evidence of
real-world time savings.

**Try it:** [golden-hours-tawny.vercel.app](https://golden-hours-tawny.vercel.app/). The live simulation there needs no login.

![Home page: "Every Second Matters. Every Location Counts." beside a map of Indiranagar with the route of an ambulance](docs/images/home.png)

## The problem

An ambulance often loses its time before it meets the first red light:

- It starts too far away, because it waits where its hospital is, not where calls are likely.
- When some ambulances are busy, nobody notices which area is left without one.
- Traffic changes the fastest route, and red lights stop the ambulance.
- The hospital learns late who is coming and how urgent it is.

GoldenHour works on all four, and measures each of them on its own, so it is clear which one helps how much.

## What works, what is simulated and what is planned

| Works | Simulated | Planned, needs partners |
|---|---|---|
| Choosing waiting spots, sending ambulances, finding and changing routes | Ambulances without a phone, and their speed | A live GPS feed from real ambulances |
| Live map, and pages for admins, dispatchers, hospitals and drivers | Calls, and the prediction that was learned from them | Real call records |
| A phone or tracker that moves an ambulance by GPS, with its age and exactness. Search, own place and ruler on the map | Traffic, and the model that was trained on it | Real traffic data |
| Rules for signal priority, by severity. Each request is tracked, with its answer | The traffic lights and the controller that answers | Signal controllers of the city, with its approval |
| Reports, activity log, accounts and roles | Beds, specialties of hospitals, plans | Hospital systems, payment |

The steps to get there are under [Path to a real pilot](#path-to-a-real-pilot).

## Pitch and demo

**30 seconds:**

"GoldenHour simulates ambulances for private hospitals that run their own. It shows where ambulances should wait, which
patient is coming and how urgent it is. The crew sets the patient's condition with one tap, and each patient gets only as
much signal priority as they need. For 400 simulated patients on the real roads of Indiranagar, better waiting spots saved
57 seconds per trip, green lights 23, and both together 76. We start with hospitals. City traffic police are a later partner."

**2 minutes:** the [full script with times and words](docs/DEMO.md#2-minute-demo) has these steps.

1. **Live simulation:** show the coverage of six ambulances, then the planned waiting spots.
2. **Driver's phone:** start a trip for a patient, and choose Critical with a reason. The driver gets a full green corridor.
3. **Hospital page:** the patient appears with type, severity and arrival time.
4. **Driver's phone:** change the patient to Normal. The signals and the hospital page follow.
5. **Solution page:** what each severity saves, and what it costs other drivers.

**If the server or the internet is slow:** the [live simulation](#the-public-demo) needs no server and keeps running without internet once it is
open. The script has a [backup plan](docs/DEMO.md#if-the-server-or-the-internet-is-slow) with a demo that uses only this.

| Question | Short answer |
|---|---|
| What if a driver always chooses Critical? | The app does not block it. Raising a patient to Critical needs a reason, every choice is logged, and the hospital sees how often each driver chose it. That is not proof of misuse. |
| Bengaluru already has signal priority, so why this? | The city switches real signals, and we do not replace that. We help a hospital decide where ambulances wait, and show it who is coming. |
| Is the data real? | Roads, signal locations and hospital names are. Traffic, calls, ambulances, signal timings and beds are made up. |
| Who waits longer because of this? | 117 of 400 simulated patients, because an ambulance had moved away from them. And all other drivers together, by about 18 seconds for a critical trip. |

[Longer answers and more questions](docs/DEMO.md#hard-questions)

## Result: better waiting spots help more than green lights

Where should free ambulances wait? Here the planned spots saved more time than the corridor, and both
together saved the most. Each row is the average trip, from the call to the hospital, for the same 400
simulated patients:

| Case | Average trip | Saved, with 95% interval | 9 of 10 trips are faster than | Trips that got slower |
|---|---|---|---|---|
| Current spots, normal signals | 492.2 s | | 706.7 s | |
| Green corridor only | 469.5 s | 22.6 s (20.0 to 25.2) | 669.7 s | 0 |
| Planned spots only | 435.2 s | 57.0 s (46.9 to 67.1) | 559.8 s | 123 |
| **Both** | **416.1 s** | **76.0 s (65.7 to 86.4)** | **528.9 s** | **117** |

**Read this with care:**

- The current spots were picked at random, and they are worse than average. Compared with the average of
  20 random layouts, planned spots save 41.7 s instead of 57.0 s. Parking at the hospitals gives the same 41.7 s.
- Better spots do not help everyone. About 3 in 10 patients waited longer, because an ambulance moved away from them.
- Every place is equally likely to need help. That is an assumption, because we have no real call data.
- Each patient is the only call at that moment, so all six ambulances are free. The [next experiment](#result-planned-spots-also-help-on-whole-busy-days) changes that.

**How the spots are chosen:** one backwards Dijkstra search per possible patient gives the drive from
everywhere. The planner then adds the spot that lowers the average drive most, six times, and swaps single
spots while that helps. This finds a good answer, but does not prove that it is the best one. The spots were chosen with
400 patients and tested on 400 others at different places.

`npm run experiment:placement` in `backend` repeats it in about 2 minutes. All numbers are in
[docs/placement.json](docs/placement.json).

**On the map**, the Coverage tab colours each road by the drive from the closest free ambulance, now and
with planned spots. When some ambulances are busy, the page suggests moving a free one if that shortens
the average drive by at least 15 seconds. A moving ambulance gets no green lights, and a new call can still take it.

## Result: planned spots also help on whole, busy days

The experiment above gives each patient six free ambulances. Here an ambulance can be busy when the next patient calls. The real
engine runs 30 whole days for each of six methods and four kinds of day: 720 simulated days. The table shows the average
response time, from the call until an ambulance is with the patient:

| Kind of day | Current spots | + green lights | Planned spots | Planned + green lights | Planned spots save, against current spots | Against parking at the hospitals |
|---|---|---|---|---|---|---|
| Normal day | 182.4 s | 177.1 s | 119.1 s | 116.9 s | 63.2 s (60.3 to 66.1) | 56.9 s (53.9 to 59.8) |
| Sudden surge: 4 times the calls for 2 hours | 550.6 s | 525.1 s | 505.7 s | 478.8 s | 44.6 s (29.0 to 60.3) | 48.9 s (29.6 to 68.2) |
| Heavy traffic | 280.0 s | 274.7 s | 198.2 s | 194.1 s | 81.7 s (76.5 to 86.9) | 83.4 s (77.9 to 89.0) |
| 2 of 6 ambulances missing for 12 hours | 214.9 s | 209.5 s | 174.3 s | 169.8 s | 40.5 s (34.9 to 46.2) | 47.2 s (40.0 to 54.3) |

The brackets are 95% intervals. On a normal day 91.7% of patients are reached within 4 minutes instead of 69.5%.
The [Results page](https://golden-hours-tawny.vercel.app/#/results/days) also shows the median, P90, critical patients, utilization, map coverage, random spots and more.

**Read this with care:**

- **In a surge, better spots do not solve the problem.** The average improves, but the slowest 10% do not clearly change, and about as many
  patients are not reached within 30 minutes (375 of 5110, 368 with the current spots). About one in three patients finds no free ambulance at first.
- **Green lights alone shorten the response by only about 5 seconds** on the other three kinds of day. They help more on the way to the hospital, which this number does not include.
- The calls are made up: about 120 a day, more in the morning and evening, equally likely everywhere. With real calls the numbers would differ.
- Every method includes that ambulances drive back to their spot after a trip. On the live map they do this only when it is turned on.
- The planned spots do not change during the day, and nobody moves an ambulance to close a gap.

**Why the comparison is fair:** every method gets the same calls, traffic jams and missing ambulances. Random spots are new every day. Calls
come only from places that were not used to choose the planned spots. A patient who is never reached would count with 3 hours. One day is one value in
the statistics, because patients of the same day affect each other. The test flips the signs of the daily differences at random 10,000 times, and
Holm's method corrects for all 72 comparisons. Days, methods and tests were fixed before the first full run.

`npm run experiment:days` in `backend` repeats it in about 35 minutes. All numbers and assumptions are in [docs/days.json](docs/days.json).

## Result: knowing where calls come from helps too

Until now the planner treated every place alike. Here, calls come more often from some areas, and the areas change with the time of day. The planner
learns this from earlier calls. **All these calls are simulated**, because we have no real call records.

**1. Predicting the calls.** Six methods learn from weeks 1-20, weeks 21-24 pick the winner, and weeks 25-28 give the scores. Lower is better:

| Method | Weeks 21-24 | Weeks 25-28 |
|---|---|---|
| The same everywhere (used until now) | 1.780 | 1.848 |
| Plain average | 1.367 | 1.365 |
| Smoothed average | 1.043 | 1.054 |
| k-means | 1.159 | 1.173 |
| DBSCAN | 1.095 | 1.108 |
| **Random forest (used)** | 1.039 | 1.059 |

The random forest won on the weeks that decide. On the last weeks the much simpler smoothed average is slightly better, so these two are a tie.

**2. Choosing the spots.** The search starts with one good spot after the other and then swaps spots until nothing improves. Simulated annealing and a genetic
algorithm found plans that were on average only 0.1 seconds better, and needed about three times as long. So they are not used.

**3. Seven planners** ran on weeks 21-24. The rule was fixed before: of all planners within 3 seconds of the fastest, take the one with the least driving. It chose
new spots every 4 hours, from the expected calls and from how often ambulances are busy. Extra rules for gaps and for badly served areas did not make it faster.

**4. The final test** on weeks 25-28, with green lights for everyone. Average response time:

| Kind of day | Parked at hospitals | All places equal | **Expected calls (used)** | Always moving | Expected calls save, against all places equal |
|---|---|---|---|---|---|
| Normal day | 159.2 s | 125.8 s | 105.4 s | 102.6 s | 20.5 s (17.2 to 23.8) |
| Sudden surge | 471.3 s | 445.2 s | 424.5 s | 406.1 s | 22.1 s (4.7 to 39.6), could be luck |
| Heavy traffic | 254.7 s | 204.1 s | 171.6 s | 166.6 s | 32.1 s (26.6 to 37.6) |
| 2 of 6 ambulances missing | 198.7 s | 168.4 s | 147.4 s | 133.5 s | 20.7 s (15.9 to 25.4) |

**Read this with care:**

- On a normal day 94.4% of patients are reached within 4 minutes, 91.4% when all places count the same.
- **In a surge the gain is not certain**, and the slowest 10% do not clearly improve.
- **Always moving is faster still**, most of all when ambulances are missing. But each ambulance then drives 143 minutes a day without a patient instead of 69. That
  costs fuel and rest, so it is not used. Whether that is the right choice is for an ambulance service to decide.
- The areas are fixed by rules that we made up. Real demand can be harder to predict, and then the gain is smaller.

On the map, **Coverage > Move ambulances to planned spots by themselves** uses these spots. It never moves an ambulance with a real driver.
`npm run experiment:planner -- choose` and `npm run experiment:planner` in `backend` repeat steps 3 and 4 in about an hour. All numbers are in
[docs/planner-choice.json](docs/planner-choice.json) and [docs/planner.json](docs/planner.json).

## Result: a short lead time costs other drivers little

The lead time is how early a light may turn green for the ambulance. This experiment adds queues of other
vehicles, which also hold up the ambulance, and runs 400 patients with each setting:

![Chart: time saved stops growing after 10 seconds of lead time, while the waiting of others keeps growing](docs/cost.svg)

| Lead time | Ambulance saves, with 95% interval | All other drivers together wait longer, with 95% interval |
|---|---|---|
| 5 s | 22.6 s (20.0 to 25.2) | 11.6 vehicle-seconds (3.8 to 19.4) |
| **10 s (recommended, used by the live map)** | **25.0 s (22.2 to 27.8)** | **17.5 vehicle-seconds (9.0 to 26.0)** |
| 20 s | 25.2 s (22.4 to 28.1) | 36.9 vehicle-seconds (27.5 to 46.3) |
| 30 s | 25.2 s (22.4 to 28.1) | 89.0 vehicle-seconds (70.4 to 107.5) |
| 45 s | 25.2 s (22.4 to 28.1) | 206.6 vehicle-seconds (171.0 to 242.2) |

**The rule for the recommendation** is the shortest lead time with at least 90% of the largest saving. It is
a close call: 5 s reaches 89.7%. 10 seconds
fits the signals: a light needs at most 5 s of minimum green, 3 s of yellow and 2 s of all-red to switch.
A real city would need more, because GPS positions and arrival times are not exact.

**Signals help by severity.** One rule in `backend/src/core/signals/policy.js` decides this for the live map, the races and the demo.
Every change still goes through yellow, all-red and the minimum green. The same 400 patients, 10 s of lead time:

| Severity | What signals do | Ambulance saves, with 95% interval | All other drivers together wait longer, with 95% interval |
|---|---|---|---|
| Critical | Lights turn green early (full corridor) | 25.0 s (22.2 to 27.8) | 17.5 vehicle-seconds (9.0 to 26.0) |
| Serious | A green light stays on. No other green is cut short | 11.0 s (9.0 to 12.9) | 6.8 vehicle-seconds (4.1 to 9.6) |
| Normal | Nothing | 0.0 s (0.0 to 0.0) | 0.0 vehicle-seconds (0.0 to 0.0) |

A full corridor for everyone would give every row the numbers of the first one. For serious patients the rule keeps 11.0 of
25.0 seconds. Against careful drivers it keeps 2.1 of 7.1 seconds, so it helps little there. These signals have only two directions, so once the
other road has had its normal green, the ambulance's road is next anyway. In practice, "limited" therefore means a longer green.
The other tables on this page are for critical patients.

**Against careful drivers the corridor saves much less.** Real ambulances often slow down and pass red lights
instead of waiting. Against that baseline a 10 s corridor saves 7.1 s (6.4 to 7.8), not 25.0 s. Its other
benefit is that ambulances no longer pass red lights: 1.2 per trip before, none after.

**Waiting spots still matter more.** With queues, the planned spots alone save 57.8 s, and 54.7 s when ambulances
drive carefully. Together with a 10 s corridor it is 78.5 s and 60.5 s.

**Assumptions. None of these were measured in Bengaluru:**

- Arrivals at the busiest hour, per direction: 1000 vehicles per hour on primary roads, 800 on secondary, 400 on
  tertiary and 120 on others. Other hours follow the made-up rush hours of the traffic model.
- Each lane lets 1800 vehicles per hour through on green. Primary and secondary roads have two lanes, others one.
- Vehicles arrive evenly. Queues take no space, so they never block another junction, and drivers do not change route.
- An ambulance that waits cannot overtake the queue. A careful one goes around it at 15 km/h and needs 5 s to
  check at red. What this costs crossing traffic is not counted.
- Other drivers are counted until 10 minutes after the slowest trip. Longer changed nothing in our checks.

With 10% more traffic the recommendation stays 10 s. With half the traffic, 5 s is already enough if ambulances wait
at red. Those two checks use 100 patients each. The live map, the races and the other two experiments do not include queues.

`npm run experiment:cost` in `backend` repeats it in about 6 minutes. All numbers are in [docs/cost.json](docs/cost.json).

## Result: green lights alone, in 100 races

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
saves the race closest to the average, and the road shapes for the maps on the home page.
`npm run record:scenarios` then records one typical patient in all four cases for the player on the results page.
The data for each race is in [docs/experiment.json](docs/experiment.json).

## How this differs from existing systems

Bengaluru already has signal priority for ambulances. Its adaptive signals (B-ATCS) are linked to ePath, a part of
the traffic police platform ASTraM ([Deccan Herald](https://www.deccanherald.com/amp/story/opinion/how-bengaluru-rewired-its-traffic-signals-to-beat-gridlock-3832080),
[case study, April 2026](https://indianinfrastructure.com/2026/04/06/smart-mobility-a-case-study-of-the-bengaluru-adaptive-traffic-control-system/)).
GoldenHour does not replace that. It is the planning and testing layer: it shows where ambulances should wait and
which settings to use, before a city changes real signals.

Moving ambulances to better waiting spots is not a new idea either. There is
[research on it](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC10729233/). What GoldenHour adds is a fair comparison of
waiting spots and green lights, with the same patients, on one city's roads.

## Path to a real pilot

No pilot has started, and no hospital, tracker or signal is connected. The software for step 1 is built: in shadow mode GoldenHour watches,
and its suggestion stays hidden until the real decision is recorded ([docs/SHADOW_PILOT.md](docs/SHADOW_PILOT.md), with [runbooks](docs/RUNBOOKS.md) and [training](docs/TRAINING.md)).
It was tried only with fake trackers and made-up patients. [docs/PILOT_READINESS.md](docs/PILOT_READINESS.md) lists what is missing before a hospital could even watch along, and
what is done. Steps 4 and 5 must work before the first real signal changes.

1. **Watch first:** read a live GPS feed and only make suggestions. Compare them with what really happened.
2. **Use real data:** past call times and places, vehicle counts, real signal timings, and spots where ambulances may legally park.
3. **Connect through the city:** send requests to the existing signal controllers, which keep their own yellow, all-red and minimum green.
4. **Fail safely:** if a GPS position is old or jumps, the request ends and the signal returns to its normal cycle.
5. **Police decide:** traffic police can cancel any request by hand, and every request is logged with its reason.

## Screenshots

| Live map | Race |
|---|---|
| ![Live map with ambulances, routes and signals](docs/images/live-map.webp) | ![Two maps side by side, the left ambulance has waited at a red light, the right one has not](docs/images/race.webp) |

![Analytics page with response times, a trend by day and tables, filled with generated example trips](docs/images/analytics.jpg)

## Features

- Video guide: seven chapters filmed in the real app, with steps that follow the video
- Live demo without a login: the same engine runs in the visitor's browser
- Public home page with a comparison to try: place a patient, choose the traffic, and the engine handles the patient in the usual way and in
  GoldenHour's way, also when the usual way is faster. The results page plays one recorded emergency in four scenarios
- Live map over WebSockets, with the simulation running only on the server
- Dijkstra and A* with a hand-written priority queue, compared side by side
- Dispatch by road travel time, with a queue ordered by severity and waiting time
- Dispatchers see how long each free ambulance needs, can send another one, compare up to three routes, and cancel a call
- Map filters for each kind of symbol, free and busy ambulances with their arrival times, and one marker with a count where several overlap
- Heatmap of where calls are expected in this part of the day (learned from simulated calls), and a panel with the trip of a chosen ambulance
- Coverage map, planned waiting spots, and a suggested move when ambulances are busy
- Signals that always pass through yellow and all-red, with ranked conflicts
- Predicted traffic, congestion added by an admin, and rerouting
- Race view: the same trip with normal signals and with the corridor, and a comparison of four ways to let ambulances wait, with the best value marked
- One design for all roles: a menu that folds on a computer and moves to the bottom edge of a phone, states with a word and a colour,
  search in long lists, and texts that say what is missing when a list is empty
- Analytics of all saved trips: average, median and slowest 10% of the response times, dispatch and travel times, how busy each ambulance was,
  places with the most calls, and a trend by day or hour, compared with the period before
- Filters by time, type, severity and area, and downloads as CSV and PDF (made in the browser, without another service)
- JWT login with four roles: admin, dispatcher, hospital and driver
- Hospital accounts with a dashboard, driver logins and demo plans (no payment)
- A real phone on the live map, through an invitation link
- Driver page in English, Hindi and Kannada
- Drivers confirm their ambulance, set a location and go on duty before they get calls. A phone's GPS can move the ambulance
- Signals help by severity, and the driver sees which priority is active and why
- The driver confirms or changes the severity once with the patient. Critical needs a reason. Every change is saved with old and
  new value, reason, username and time, and never with a patient's name
- A driver without a job can start a trip for a patient found on the way
- Activity log for admins: who logged in or changed what, and when
- Admin overview with live and saved numbers and the state of the server, and dispatcher accounts
- Hospitals see who is coming, when, and who has arrived

## Architecture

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
- Every request and live message is described in [docs/API.md](docs/API.md).

### Speed

| Measured | Result |
|---|---|
| One step of the simulation, six calls at once | 0.2 ms, 10 steps per second |
| One live message | 2.4 kB, before compression |
| Options for another ambulance or route | about 2 ms |
| Coverage of the whole map, once for each new hour of the simulation | about 0.2 s |
| Headline of the home page, new visitor, slow 4G | 1.7 s |

These are from one laptop on 30 December 2026. A small server is slower. Files with a fingerprint in their name are kept by the browser for a
year. The map library, the engine and the road data load only on pages that need them.

## From a call to the hospital

| Step | On the page | What happens |
|---|---|---|
| `WAITING` | Waiting for an ambulance | The call is saved. Its place must be near a road of the map. Critical calls go first, then the oldest |
| `TO_PATIENT` | To patient | The free ambulance with the shortest drive in the traffic now gets it, and a bed is reserved |
| `ON_SCENE` | On scene | The crew helps the patient and confirms how urgent it is |
| `TO_HOSPITAL` | To hospital | The fastest route to the nearest suitable hospital with a free bed |
| `COMPLETED` | Completed | The ambulance is free again |
| `CANCELLED` | Cancelled | A dispatcher closed the call before anyone reached the patient |

- **No double assignment.** Every change goes through one world in memory, one after the other. A dispatcher sends along which ambulance the
  page showed. If someone else changed the call in the meantime, the server refuses.
- **Another hospital.** A dispatcher can send the patient to another hospital until the ambulance arrives there.
- **Real hospitals answer.** With `FLEET_MODE=real`, a hospital reports its free beds and accepts or refuses each patient. A number of beds counts for
  2 hours, then it is unknown and never shown as free. After a refusal the next hospital is suggested. If the ambulance already drives there,
  a dispatcher has to decide.
- **Crews answer.** Only when GoldenHour really sends ambulances (`FLEET_MODE=real`, `SHADOW_MODE=off`): the phone of a crew rings, and they accept or say why
  they cannot. After 30 seconds without an answer the next ambulance is asked, up to three. Then a dispatcher has to decide. The dispatcher can change it at any time.
- **Where a place comes from.** The panel of an ambulance says `LIVE GPS` (a tracker), `PHONE GPS`, `STALE LOCATION`, `GPS SIGNAL LOST`, `OFF DUTY` or `SIMULATED`. A made-up place is never called live.
- **Requests to signals.** Each request goes from sent to acknowledged, approved and green, or it is rejected, expired or offline. "Green" needs a report from the
  controller about the light itself. The only controller is a simulated one. With real ambulances there is none, and nothing can reach a real traffic light.
- **No network.** What a driver presses waits on the phone and is sent once, in order, with the time it was pressed.
- **Routes.** The page shows the route now and up to two others, with driving time, length, traffic jams and signals. The expected wait at red
  is an average from the signal timings, not a forecast. A route that a dispatcher chose stays, unless traffic makes it clearly slower than it was.
- **With a phone,** arriving and leaving are noticed from its place. If GPS is wrong, the driver taps a button. "Arrived" is refused more than 500 m away.

### Three kinds of signal control

| | State here |
|---|---|
| Simulated control | **Works.** The lights on the map follow the rules |
| Recommendations | **Work in the simulation.** The Signals tab shows what the rules would ask from the next signal of each ambulance |
| Real signal controllers | **Not connected.** This needs approval, equipment and tests by the city, see [Path to a real pilot](#path-to-a-real-pilot) |

## The public demo

`#/demo` needs no account, backend or database. A Web Worker runs the engine from `backend/src/core`
in the browser and sends the page the same messages as the server, so both use the same rules and
the same map. The road data loads only when someone opens the demo.

**The story** is a fixed list of two calls and one traffic jam in `backend/data/story.json`.
Everything that follows from them is decided by the engine. Afterwards the same calls play again with the
ambulances at the planned waiting spots. The result card compares three measured trips of the critical patient (normal
signals, corridor only, corridor with planned spots) and shows the average of the 400 test patients below them.

The story is arranged. `npm run find:story` in `backend` takes the first match where every situation really happens and the
planned spots help the critical patient. This patient gains more than average, mostly because the ambulance from
the planned spot misses the jam. The card says so.

**The map** is drawn from the project's own road data, so it needs no map service, account or key. The live map
and the race use OpenStreetMap's tiles, or another provider if `VITE_TILE_URL` is set.

The frontend build reads files from `backend` and `ml`. On Vercel, keep "Include files outside the
root directory in the Build Step" switched on (it is by default).

## A real phone on the map

On the live map, open **Dispatch**, choose **Invite a phone** and open the link on a phone. After its owner agrees, the
phone moves on the map as an extra marker. It is only shown: it is not sent to patients and changes no signals.

- **The real place stays private by default.** The phone itself moves its position to the middle of the map and sends only
  that. Outside the simulated area it always does this.
- **Nothing is saved.** The server keeps the newest position in memory and drops it when the phone stops, or after 30 silent seconds.
- **The link is the permission.** It has a random code, works for 2 hours, and ends at once with **Stop all phones**.
  Only admins and dispatchers see phones.

Browsers share a location only with `https` websites, so use the published website for this and not your computer's address.

## Drivers: setup, duty and GPS

After the login, a driver sees a checklist: confirm the ambulance and its hospital, set the location, go on duty.

- **Who gets calls** is one rule in `backend/src/core/duty.js`: on duty, and in demo mode or with a phone that sent its place in the
  last 30 seconds. An ambulance that no driver has confirmed yet is run by the simulator and gets calls, so the live map
  also works without drivers. Ambulances of a registered hospital start off duty.
- **With GPS**, the phone moves the ambulance and the simulator does not. The driver agrees first. Outside Indiranagar nothing is
  sent, and the page offers demo mode. Use simulation speed 1x, because a real phone cannot drive faster.
- **Without GPS**, the driver taps the map or uses demo mode. Then the simulator drives.
- **One tap per step.** If the phone does not notice that the crew has arrived or left, the driver taps the button of the current step.
- **A silent phone** gets no new calls and no help from signals after 30 seconds, and the driver sees a warning. The trip goes on, and
  the driver can let the simulator finish it. The saved trip then says so and is left out of the average times. A dispatcher can close
  a trip whose phone stays silent after reaching the patient.
- **No connection.** After 5 seconds without news from the server, the driver page says that it is not live and hides arrival times and
  signal priority. The page can be installed on a phone, but nothing is stored for use without internet.
- **No location history.** The server keeps only the newest place, in memory. The roads of a GPS trip are left out of the saved trip.
  Duty and mode are saved, so a restart puts no one back to work. The patient's place and signal conflicts are saved as for every trip.

## Registering a hospital

Anyone can open **Register your hospital** (`#/register`) and send a hospital with one to five ambulances.

1. The request waits. Nothing changes in the simulation yet. The hospital gets a private address that shows the answer.
2. An admin approves or rejects it under **Manage > Requests**.
3. After approval, the hospital and its ambulances join the live simulation. The private address shows the hospital's username.
4. The hospital logs in and adds its drivers. An ambulance gets its first call after its driver has gone on duty.

The hospital chooses its own password. Only a salted hash is stored, and it leaves the request once an admin decides.
If the hospital forgets it, an admin resets it under **Manage > Hospitals**. The new one is shown once, and old logins end.
The private address is also stored only as a hash. At most 20 requests can wait, and at most 20 can be sent per hour.
Places must be in Indiranagar. The planned waiting spots stay at six, because they were calculated for six ambulances.

### What a hospital account can do

- **See only its own data:** free beds, its ambulances and drivers with their duty, patients on the way to it with type, severity and
  arrival time, and its severity log. The server builds this list in `backend/src/http/hospitalView.js`. If another hospital's
  ambulance brings a patient, its code and driver are not shown.
- **Manage drivers:** each driver gets an own random password. It is shown once and saved only as a hash. Disabling a driver or
  resetting a password ends open logins at once. If a driver is disabled during a trip, a simulated trip goes on. A trip with GPS stays open without a location, until a dispatcher closes it.
- **Notice critical patients:** a new critical patient is shown in a red box, with a sound if the hospital switched it on.
- **See how often each driver chose critical** in the last 30 days, out of all patients the driver assessed. This is information, not
  proof of misuse: some drivers get more critical patients, and confirming a reported "critical" counts too.
- **Choose a demo plan. No payment, nothing is sold.** A plan only limits how many ambulances the hospital can add. An expired
  plan blocks new ambulances, but never a trip or a login.

| Demo plan | Ambulances | Days |
|---|---|---|
| Trial, for new hospitals | 5 | 14 |
| Basic | 8 | 30 |
| Pro | 12 | 30 |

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

| Setting in `backend/.env` | Needed | Meaning |
|---|---|---|
| `MONGODB_URI` | Yes | Address of the database, with its password |
| `JWT_SECRET` | Yes, at least 32 characters | Signs logins. `npm run setup:env` makes one |
| `MONGODB_DB` | No, `goldenhour` | Name of the database |
| `HOST`, `PORT` | No, `127.0.0.1` and `4000` | Where the server listens. On Render it accepts visitors from outside by itself |
| `ALLOWED_ORIGINS` | When online | Websites that may use the server, separated by commas |
| `SIM_SPEED` | No, `1` | Speed at the start: 1, 5 or 10 |
| `FLEET_MODE` | No, `simulation` | `real`: no simulated ambulances. Only those on duty with a real location count. Real time, no signals, every arrival time is an estimate, and nobody can pause or speed up time |
| `SHADOW_MODE` | No, `on` with `FLEET_MODE=real` | `on`: GoldenHour only watches real ambulances. People dispatch as usual and record what they decided, see [docs/SHADOW_PILOT.md](docs/SHADOW_PILOT.md). `off`: it sends them itself, which was never proven safe |
| `SERVICE_AREA` | No, the whole road map | `south,west,north,east`: where drivers can share their place while they are free. On a trip they are followed everywhere |
| `AMBULANCE_SHARING` | No, `all` | Only with `FLEET_MODE=real`. `own`: an ambulance serves only the patients of its own hospital, unless a dispatcher decides otherwise |
| `ALERT_WEBHOOK_URL` | No | Where the server sends problems: a webhook of Slack, Discord or Google Chat, or an ntfy topic. Keep it secret. `npm run test:alert` tries it |
| `BACKUP_PASSWORD`, `BACKUP_FOLDER`, `BACKUP_KEEP_DAYS` | For `npm run backup` | Password of at least 12 characters, folder (`backups`) and days until own files are deleted (`30`) |
| `TRACKER_SECRET` | No | Only with `FLEET_MODE=real`: lets GPS trackers in vehicles send places, see [docs/LOCATION_SOURCE.md](docs/LOCATION_SOURCE.md) |
| `PUSH_PRIVATE_KEY` | No | Only for sending real crews: rings a locked phone. `npm run make:push-key` makes it |
| `SMS_PROVIDER` | No | If a crew does not answer. Only `fake` exists: it writes into the log and reaches nobody |
| `DISPATCH_PHONE` | No | The number that a driver calls with one tap |
| `STANDBY` | No, `off` | `on`: a second server waits and takes over, see [docs/OPERATIONS.md](docs/OPERATIONS.md#8-a-second-server) |
| `PATIENT_DATA_DAYS` | No, `30` | Only with `FLEET_MODE=real`: days until the exact place of a patient is deleted from a closed call |
| `SEED_ADMIN_PASSWORD`, `SEED_DISPATCHER_PASSWORD`, `SEED_DRIVER_PASSWORD` | For `npm run seed` | First passwords. `npm run setup:env` makes them |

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
| `dispatcher` | `SEED_DISPATCHER_PASSWORD=` | Create emergencies, choose ambulance and hospital, live map, races, analytics. An admin can also add dispatchers who see only one hospital |
| `hospital1` and so on | Chosen in the registration form | Only its own ambulances, drivers, incoming patients, severity log and plan |
| `driver1` to `driver6` | `SEED_DRIVER_PASSWORD=` | Only their own ambulance, route and current job, including the patient's severity |

The server checks the role on every REST route and filters every WebSocket
message. Hiding buttons in the browser is only for convenience.

`npm run seed` puts the starting data and passwords back, including changes made on
the Manage page to seeded ambulances, hospitals and signals.

Run `npm test` in `backend` or `frontend`. GitHub Actions runs every test on each push.

**Browser test:** a hospital registers, an admin approves it, its driver goes on duty and changes a patient from critical to normal,
and the test checks the signals and the hospital page each time. It needs Google Chrome and `npm install` in all three folders:

```powershell
cd e2e
npm install
npm test
```

It starts its own servers on ports 4100 and 5174, with new random passwords, and never reads `backend/.env`. On your computer it
keeps its data in memory. On GitHub it uses an empty MongoDB that exists only for that run. `E2E_MONGODB_URI` accepts only a
database on the same computer, because the test deletes the database `goldenhour_e2e` before it starts.

**Video guide:** the page `#/guide` shows seven short videos of the real app, one for each kind of user. After the app has changed,
film them again with `npm run guide` in `e2e`. It takes about four minutes, uses the same storage in memory, and writes the videos to
`frontend/public/guide` and the steps to `frontend/src/data/guide.json`. What is clicked and explained is in `e2e/guide/chapters.js`.

`npm run import:osm` (in backend) downloads
the roads again, but you do not need it: `graph.json` is already saved. If you
do run it, run `npm run seed` afterwards so all locations match the new roads.

## Put it online

The frontend can run on Vercel and the backend on Render. The browser then talks to Render directly.

| Where | Setting | Value |
|---|---|---|
| Render | Root directory, build, start | `backend`, `npm install`, `npm start` |
| Render | `MONGODB_URI`, `JWT_SECRET` | The same values as in `backend/.env` |
| Render | `ALLOWED_ORIGINS` | The Vercel address, such as `https://example.vercel.app` |
| Vercel | Root directory | `frontend` |
| Vercel | `VITE_BACKEND_URL` | The Render address, such as `https://example.onrender.com` |
| Vercel (optional) | `VITE_STANDBY_URL` | The address of a second server. The page changes to it when the first one does not answer |
| Vercel (optional) | `VITE_TILE_URL`, `VITE_TILE_CREDIT` | Another provider for the map pictures, such as `https://tiles.example.com/{z}/{x}/{y}.png?key=...`, and its name. The key is visible to visitors, so limit it to your address |
| Vercel (optional) | `SITE_URL` | Your own domain, for link previews. Without it, the project's Vercel address is used |

On Render, use `/api/alive` as the health check. **Not** `/api/health`: that one answers 503 when the database is out of reach, and a
restart would then lose the calls that are not saved yet.

A server for real ambulances needs its own database: see [docs/OPERATIONS.md](docs/OPERATIONS.md), also for backups, new versions and the load test.

### Monitoring and alerts

| Who notices | What | How you hear about it |
|---|---|---|
| The server, every 30 seconds | Database down, calls not saved, many failed requests, a crash, calls that a restart ended. With `FLEET_MODE=real` also a call waiting more than 5 minutes, a lost ambulance on a trip, a patient without a hospital, a refusal during the drive, and a call without an ambulance of its own hospital | In its log as `ALERT`, and in your chat if `ALERT_WEBHOOK_URL` is set |
| GitHub, about every 15 minutes ([uptime.yml](.github/workflows/uptime.yml)) | The server or the website is gone, or `/api/health` reports a problem | An email from GitHub to whoever last changed the schedule |
| The pages of users | Errors in the browser | In the server log as `PAGE ERROR` |

Alerts contain no patients, places or names. A failed request shows an error code that you can search for in the server log.
GitHub stops scheduled checks in a public repository after 60 days without a change. For real use this is not enough: use a paid
monitoring service with checks every minute and someone on call.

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
.venv\Scripts\python train_demand.py
.venv\Scripts\python -m unittest discover tests
.venv\Scripts\python evaluate_calls.py real/calls.csv   # past calls of a hospital, see docs/SHADOW_PILOT.md
```

`train_demand.py` learns where calls are expected. Then run `npm run load:predictions` and `npm run plan:spots` in `backend` and restart the server.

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

## Security

| Protection | How it works |
|---|---|
| Passwords | Salted `scrypt` hashes. A new password is shown once and never logged |
| Logins | Signed JWT for 8 hours. Logging out, disabling a login or resetting a password ends it on the server at once |
| Second login step | A code from an app. With `FLEET_MODE=real`, admins and dispatchers must use it. In the demo, an admin can turn it on under **Manage > Users** |
| One login per person | An admin adds dispatchers, hospital staff and other admins. With `FLEET_MODE=real`, the shared logins of the demo do not work |
| Places of real patients | Hidden until somebody asks, every look is written down, deleted after `PATIENT_DATA_DAYS`. See [docs/PRIVACY.md](docs/PRIVACY.md) |
| Roles | Checked on the server for every route and every WebSocket message. A test tries each route with each role |
| Guessing passwords | 10 failures per visitor and username, and 50 per visitor, in 15 minutes |
| Floods | 600 requests per visitor and minute, 50 open sockets per visitor, 60 messages per socket in 10 seconds, 20 kB per request |
| Input | Only known fields with checked types and ranges, and places on the map |
| Other websites | Only the addresses in `ALLOWED_ORIGINS` may use the API and the sockets |
| Browser | A content security policy lets pages run only their own scripts. Pages cannot be shown inside another website |
| Activity log | Logins and changes by admins, dispatchers and hospitals, under **Manage > Activity**. Kept for 180 days |
| Each push | GitHub looks for mistakes (ESLint), secrets in Git, and packages with known problems |

Who could attack what is in [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md). If an admin loses the phone with the codes, run
`npm run reset:two-factor -- admin` in `backend` and restart the server. After a new `JWT_SECRET`, everyone with a second step needs this.

The page policy is made in `frontend/vite.config.js` and the headers in `frontend/vercel.json` and
`backend/src/http/securityHeaders.js`. A page that should load something from a new address needs that address in the policy.

## Known limits

- The demo runs on one server. A second one that takes over (`STANDBY=on`) was tried only on one computer. The live state is saved every 2 seconds and at every step of a call, and a restart continues the open calls.
  The place of a real phone is not saved, so the driver has to share it again. When a new version starts while the old one still runs, a call
  that the old one accepts in that time is not continued. It is listed under "Ended without confirmation".
- `FLEET_MODE=real` is not ready for real ambulances, see [docs/PILOT_READINESS.md](docs/PILOT_READINESS.md). It uses real time, checks every GPS
  reading, shows no signals and calls every time an estimate. But traffic is still made up, so an estimate can be far off,
  and bed numbers are only as good as what each hospital reports. Changing this setting ends the open calls, which are
  then listed under "Ended without confirmation".
- The search on the map knows only the hospitals, streets, junctions and ambulances of our area. Other addresses would need an outside service, which would then see them.
  There are no satellite pictures and the map cannot be turned. The speed and direction of a phone are shown only if the phone knows them.
- Accepting calls, ringing a locked phone and the second server were tried only with made-up calls. No push message has reached a real phone, no real SMS service is
  built in, and the limits (30 seconds, three crews) are guesses. A page cannot send its place while the phone is locked: that needs a tracker in the vehicle.
- Shadow mode does not show how much time could be saved, because no ambulance follows its suggestions. It depends on dispatchers who record every call.
- **No real patients yet.** The exact place of a real patient is deleted after `PATIENT_DATA_DAYS`, but no lawyer has read [docs/PRIVACY.md](docs/PRIVACY.md),
  and the kind of emergency, its times and a rough area are kept without a limit. Drivers and hospital staff log in with a password alone.
- In the demo, all seeded drivers share one password.
- A hospital that does not answer is not replaced by another one, and no patient is turned around without a dispatcher. The 2 hours for bed numbers are a guess.
- A call can be at most 300 m away from a road on the map. The map covers only a small part of Bengaluru.
- Two calls close together give a warning only for calls of the last half hour within 150 m, and only for pages that send a request key.
- The time of the server is trusted. If its clock is set forward, waiting times look longer than they were.
- GPS trackers in vehicles were tried only with a fake one. A step is noticed after three places, so with one every 10 seconds its time is about 20 to 30 seconds late.
- No backup is made by itself, and backups still hold places of patients that were deleted since. The restore was tested on a real MongoDB only by the tests on GitHub.
- Alerts reach a chat only if `ALERT_WEBHOOK_URL` is set, and nobody is on call. Errors in a visitor's browser are only written to the log of
  the server, see [Monitoring and alerts](#monitoring-and-alerts).
- Each junction has two phases, without separate turn signals. Turn restrictions are ignored.
- Queues of other vehicles exist only in the cost experiment, not on the live map or in races.
- Ambulances drive exactly at the predicted speed, so predictions are never wrong here.
- A driver who starts the setup and leaves keeps the ambulance off duty. An admin can remove it and add it again with the same code.
- With GPS, a light near a waiting ambulance can stay green for a long time, because the phone does not say if the crew is about to drive.
- The expected wait at signals leaves out other cars, and it counts none for critical patients, although a light sometimes cannot switch in time.
- A phone shares its location only while the page is open. The page keeps the screen on where the browser allows it, and says so where
  it does not. Closing the page, locking the phone or opening another app stops sharing. GPS inside a building can be wrong by many metres.
- The Hindi and Kannada texts have not been checked by a native speaker yet.
- A token stays valid for up to 8 hours, or 7 days for a driver who chose "Keep me logged in on this phone". Logging out,
  disabling a driver or resetting a password cancels it on the server, but changing a role in the database does not.
- A hospital that forgets its password has to ask an admin for a new one. No email is sent. The six drivers from `npm run seed` still share one password.
- Limits are counted in memory, so a restart clears them. Failed logins are counted per visitor and username, and per visitor. On Render the visitor's address is read from `X-Forwarded-For`, from the right,
  and only past private and Cloudflare addresses, because the left part can be faked. An attacker with many addresses gets more tries.
- Trips for patients found by a driver are left out of the average times, because nobody had to wait for the ambulance.
- Analytics count simulated seconds, at any simulation speed. A report uses at most the newest 5,000 trips of the chosen time, and says so.
- How busy ambulances were is measured between the first and the last call of every run of the server, because idle time before and after is not saved.

Map data © OpenStreetMap contributors, available under the
[ODbL](https://www.openstreetmap.org/copyright).

## License

The code is under the [MIT License](LICENSE). The road data in `backend/data` comes from OpenStreetMap and stays under the ODbL.
The three photos in `frontend/public/photos` are from Wikimedia Commons, cropped and resized, under CC BY-SA:
[Trafic In Bangalore](https://commons.wikimedia.org/wiki/File:Trafic_In_Bangalore.jpg) by Diptiprakashpalai (3.0),
[Vengalloor Junction](https://commons.wikimedia.org/wiki/File:Vengalloor_Junction,_Thodupuzha_DSC02638_05.jpg) by Ranjithsiji (4.0) and
[Ambulance (2026) 04](https://commons.wikimedia.org/wiki/File:Ambulance_(2026)_04.jpg) by Gpkp (4.0).
