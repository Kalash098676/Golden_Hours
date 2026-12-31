# Pilot readiness

**Goal:** a supervised shadow pilot with one private hospital in Bengaluru. GoldenHour watches real ambulances and suggests.
People dispatch by their existing process and never depend on it.

**Status, 31 December 2026: the software of all stages, A to G, is built and tested, but only with made-up data on one computer and on GitHub. Not ready for real
ambulances.** There is no partner, no approval, no pilot server and no real data. Nothing was ever tried with a real tracker, vehicle, crew or hospital.
What each part can do today is in [What exists](#what-exists), what is missing for a pilot in [SHADOW_PILOT.md](SHADOW_PILOT.md#before-the-first-day).

## What exists

**1** built and tested in the complete program. **2** built, but hardly tested as it would be used. **3** partly built. **4** simulated. **5** waits for somebody outside. **6** not built.

| Part | Class | Why |
|---|---|---|
| Calls: entering, doubles, choosing, cancelling, closing, history | 1 | `real.spec.js` plays one with the complete server, `backend/test` the exceptions |
| Crews accept, decline or do not answer | 2 | Accepting is tested in a browser. No real phone was ever woken |
| Hospitals: registration, beds, ICU, accepting, refusing | 2 | Works, but no hospital has used it. **Capacity of an emergency department is not a number of its own (6)** |
| GPS of a phone | 2 | Tested with made-up places in a browser. A test in a vehicle is open |
| GPS trackers | 2, 5 | The door for them is tested with a fake one. No real tracker was connected |
| Routes and times | 1 for the road network, 4 for traffic | Real roads and one-way rules. Traffic is made up, turn restrictions are ignored |
| Priority at signals | 4, 5 | A simulated controller answers. Nothing can reach a real light |
| Equipment of ambulances | 3 | Shown, with a warning for critical patients. The program does not choose by it: that rule has to come from a doctor |
| Shadow mode and its report | 2 | Tested in a browser and with made-up calls. Never used beside a real dispatcher |
| Logins, roles, second step, activity log | 1 | Every route is tried with every role. Drivers have no second step: they see only their own job |
| New password by email | 6 | An admin or the hospital gives a new one by hand |
| Alerts, health checks, numbered log | 2 | Tested. A real chat is set up by nobody yet, and nobody is on call |
| Backup and restore | 2 | Tested with a real MongoDB. No schedule, never done with the live database |
| Second server | 2 | Tested on one computer. Costs money |
| Predicted calls and waiting spots | 4 | Learned from simulated calls |
| Address search outside our area, satellite pictures, own app | 6 | On purpose, see [LOCATION_SOURCE.md](LOCATION_SOURCE.md) and the limits in the [README](../README.md#known-limits) |

Sections 1 and 2 describe the state **before** stage A (commit `c749ea3`), so that every fix can be compared with its problem.

How each finding was checked:

- **Reproduced:** a script ran the real engine, without a server or a database, and the problem happened.
- **Read:** seen in the code, not run.

## 1. The ten findings

All ten are right in substance. Three need a correction: 2, 9 and 10.

| # | Finding | Result | Evidence |
|---|---|---|---|
| 1 | Time | **Confirmed**, reproduced | A stall of 60 s moved the clock by 0.5 s (`simRunner.js`, `MAX_CATCH_UP_SECONDS`). A restart goes on with the old `simTime` (`restore.js`). The clock always starts on a weekday at 09:00 (`travelTimes.js`, `DEFAULT_CLOCK`). The alert for 5 minutes of waiting uses `simTime` too (`monitor.js`) |
| 2 | Patient location | **Confirmed**, reproduced | Only the nearest crossing is kept (`emergencies.js`, `requireNodeNear`). For random points on our map it is 40 m away at the median, 172 m at P90, and up to the limit of 300 m. *Correction:* 300 m is the limit, not the usual error |
| 3 | Duplicate calls | **Confirmed**, reproduced | The same request sent twice sent two ambulances. The server makes the id, and nothing compares calls |
| 4 | Driver acknowledgement | **Confirmed**, reproduced | A driver who never reacted still had the call after 10 minutes. Nobody else was asked, and no alert exists for it while the phone still sends its location |
| 5 | GPS quality | **Confirmed**, reproduced | The phone sends only latitude and longitude. **Three single wrong readings turned a new call into "completed" in 0.8 s**: a jump of 698 m counted as arrived, a shift of 78 m as departed, one reading at the hospital as delivered |
| 6 | Leaving the map | **Confirmed**, read | The page stops sharing outside a box of about 2.2 km around the centre, also during a trip (`shift.js`, `useDriverLocation.js`). The server refuses a place more than 300 m from the nearest crossing |
| 7 | Beds | **Confirmed**, reproduced | A bed became free by itself (`engine.js`, `BED_STAY_SECONDS`). Only an admin can change beds (`fleet.js`). Nothing says how old a number is, and a hospital cannot refuse a patient |
| 8 | Simulated data | **Confirmed**, read | In real mode the green corridor is still on, and the driver page still says what the signals do. Traffic comes from a model of made-up traffic |
| 9 | One bad record | **Confirmed**, reproduced | One call with an unknown place stopped the loop, and a good call beside it stayed without an ambulance. Then the whole server restarts. *Correction:* "No route" cannot happen on today's map, because every crossing can be reached from every other one. It can on a larger map |
| 10 | Ownership | **Partly** | Dispatch and hospital choice ignore the owner: reproduced, the ambulance of one hospital took its patient to another. *Correction:* hospitals already cannot see or change each other's data, and `hospital.test.js` tests this. What is missing: a policy, and staff accounts limited to one hospital |

The README also contradicts itself, as you said. "Known limits" says that no service sends warnings and that browser errors are not
collected. Both have worked since `039d94e`.

### Problems that were not in the list

| # | Problem | How checked | Why it matters |
|---|---|---|---|
| 11 | The time of a call is the time of its first save (`createdAt` in the emergencies repository) | Read | If the database is down, the call seems to come later than it did |
| 12 | The dispatcher can change the ambulance, but not the hospital | Read | "The dispatcher can always override" is not true today |
| 13 | A trip that seems to go on normally cannot be closed by hand (`closeTrip`) | Read | A phone left at the scene keeps the call open |
| 14 | The page sends its last reading again every 2 s until the phone reports an error, which can take 30 s | Read | An old place looks new |
| 15 | After two crashes the server starts without the live state | Read | Right for a demo. With real calls, a bad record must be set aside alone (finding 9) |
| 16 | Calls with exact places are kept forever. Only the activity log expires, after 180 days | Read | Real places of patients need a time limit |
| 17 | Any dispatcher sees every hospital and patient | Read | Fine with one hospital, not with two |

## 2. Hazards

"Harm" assumes real use without a second process. In a shadow pilot the existing process still protects the patient. The harm there is
a wrong record or a misleading suggestion. The names of tests are plans. Those that exist now are listed in section 3.

| ID | Failure | Harm | Protection today | Fix | Test |
|---|---|---|---|---|---|
| H1 | Time stops during a stall or restart | Late help looks fast, the alert for waiting comes late | None | UTC time for every step, passed into the core; day and hour of Asia/Kolkata | `realTime`: stall, restart, weekend, midnight, clock moved back |
| H2 | The crew goes to the crossing, not to the patient | Minutes lost, wrong building | None | Keep pin, address, landmark, floor and access notes; show the pin | `patientPlace`: a pin 250 m from a road reaches the driver unchanged |
| H3 | A retry creates a second call | Two ambulances for one patient, none for the next | A dispatcher can cancel as duplicate | Key per request; warning for a recent call nearby, never a silent merge | `duplicateCall`: same key, same answer, also after a restart |
| H4 | The driver does not notice the call | Nobody goes | A dispatcher may notice and reassign | Offered, accepted, declined, timed out; next ambulance, then the dispatcher | `acknowledge`: every path, and two answers at once |
| H5 | A wrong GPS reading moves the trip on | A patient counts as reached or delivered who is not | A silent phone is noticed after 30 s | Accuracy, time and number of each reading; several good ones in a row | `gpsQuality`: the three readings of finding 5 change nothing |
| H6 | The ambulance leaves the map | Its place is lost during a trip | Alert "sends no location" | Track everywhere during a trip, say "no route available" | `outsideArea`: leave and return during a trip |
| H7 | A bed number is wrong or old | The patient is turned away | None | No timer in real mode; age shown, old means unknown; accept or refuse | `realBeds`: unknown is never shown as free |
| H8 | A simulated value looks real | A crew trusts a green light that does not exist | One line of text on the live map | No corridor in real mode; "estimate" on every ETA | `realLabels`: no signal claims on any page or in any message |
| H9 | One bad record stops everything | All calls stop | Restart, alert, start without the state after two crashes | Set aside that call only, alert the dispatcher | `badRecord`: the call beside it still goes on |
| H10 | The wrong hospital or fleet is chosen | Refused patient, dispute | A dispatcher can change the ambulance only | Policy per pilot; override of the hospital | `ownership`: each policy, each role |
| H11 | The phone locks or loses its battery | Place lost, call unheard | The page keeps the screen on where it can; alert on a trip | Phase 2: native app or vehicle tracker | On real phones, with a written protocol |
| H12 | No network at the driver | Steps lost or sent twice | An error message on the page | Queue on the phone, sent once and in order | `offlineSteps`, and `stepQueue` in `frontend/test`: offline, doubled, reordered |
| H13 | A stolen password | Patient data, false calls | Limited guesses, logins can be ended by an admin | Two-factor login, logout on the server, one account per person | `twoFactor`, `logout` |
| H14 | Patient data leaks | Harm to the patient, legal risk | Few fields; alerts hold no patients or places | Fewest fields, limited roles, log of views, deletion | `privacy`: a marked fake patient appears in no log or alert |
| H15 | The database is down | A call is lost at a restart | Warning on the map, retries, alert | Durable before confirming, or a clear degraded mode | `degradedMode` |
| H16 | The only server is down | No suggestions, no map | Host restarts it, alert | Standby with lease and fencing | `failover` in the middle of a trip |
| H17 | Two servers run at once | Two decisions for one call | The older one cannot save the live state, but still decides | The fence also covers every call and command | `failover`: the old one can no longer write |
| H18 | Staff trust a suggestion too much | A worse decision than without us | None | Shadow mode sends nothing to drivers; suggestions are hidden until the real decision is recorded | `shadowMode`: no driver message can leave |
| H19 | Real calls and demo data mix | Wrong reports, leaked data | Reports skip trips finished by the simulator | Separate server, database and address for the pilot | A pilot server refuses to start with simulated ambulances |
| H20 | A wrong claim about time saved | Bad decision by the partner | `docs.test.js` checks numbers in the pitch | Sample sizes in every report, no savings claims | `shadowReport`: no result without a sample size |

Every hazard except H11 now has passing tests, see the results of [stage A](#result-of-stage-a), [B](#result-of-stage-b), [C](#result-of-stage-c),
[D](#result-of-stage-d), [F](#result-of-stage-f) and [G](#result-of-stage-g). **A test closes no hazard by itself.** H4, H11, H12, H16 and H17 stay open until they were tried on the road,
H14 until a lawyer has read the notice. Open hazards get a named owner before the pilot. Until you name others, that is you.

## 3. Plan

Each fix starts with a failing test and is one small commit. All backend, frontend and browser tests pass after each phase. The
simulation, the public demo and the published results stay as they are: a test compares results for fixed seeds before and after.

### One change to your order

A shadow pilot sends nothing to drivers. So a shadow pilot does not need acknowledgement (4), offline steps or a standby server, but it
cannot start without privacy and login work. I suggest this order. It drops nothing:

| Stage | Contents | Ends when |
|---|---|---|
| **A. Correct and honest records** | Findings 1, 2, 3, 5, 6, 8, 9, 11, 13, 14, README | Hazards H1 to H3, H5, H6, H8, H9 have passing tests |
| **B. Hospital rules** | Findings 7, 10, 12, 17 | H7, H10 |
| **C. Security and privacy** (your Phase 3) | Two-factor login, logout, accounts, retention (16), data map, scans | H13, H14, and a lawyer has read the notice |
| **D. Needed for shadow use** (part of Phase 4) | Separate pilot server, tested backup and restore, always-on hosting, map tiles, load test, on-call alerts | H15, H19 |
| **E. Location source** (part of Phase 2) | Compare app and tracker, you choose, then build | H11 on real vehicles |
| **F. Shadow mode** (your Phase 5) | Suggestions beside real decisions, reports, CSV import, runbooks | H18, H20. **The shadow pilot can start here** |
| **G. Before anyone leaves shadow mode** | Finding 4, loud alerts, offline queue, standby | H4, H12, H16, H17 and the go / no-go criteria |

If you prefer your own order, I follow it. The work is the same, but the shadow pilot starts later.

### Steps of stage A

1. Fixed-seed test that guards the simulation and the published results.
2. Real time: the server passes UTC time into the core. `simTime` stays for the simulation. Old trips stay readable.
3. A failing call is set aside alone (9, 15).
4. GPS readings with accuracy, time and number; several good ones in a row (5, 14).
5. Tracking outside the map during a trip; service area as a setting (6). Measure a larger road map. Today finding the route from a phone
   takes about 3 ms for 4,695 roads and checks every road, so it needs an index first.
6. Exact pin, address, landmark, floor, access notes (2).
7. Key per request and warning for nearby calls (3).
8. No signal claims, "estimate" on every ETA (8).
9. Closing any trip by hand, with a reason (13). Time of the call instead of the first save (11).
10. README corrected.

### Result of stage A

| Hazard | Test in `backend/test` | What is still open |
|---|---|---|
| H1 time | `realTime` | A server clock that is set *forward* is not noticed |
| H2 place | `patientPlace` | Places more than 300 m from a road on our map are refused |
| H3 double calls | `duplicateCall` | The warning covers 150 m and 30 minutes. Both numbers are guesses, to be checked with real calls |
| H5 GPS | `gpsQuality` | The limits (100 m, 50 m, 15 s, three readings) were never tried with real phones |
| H6 outside the map | `outsideArea` | Outside the road map there is no route and no time |
| H8 simulated values | `realLabels`, also in `frontend/test` | Traffic is still made up, so estimates can be far off. Beds: see stage B |
| H9 bad record | `badRecord` | After four crashes the server still starts without the live state |

Also done: finding 11 and 13 (`closeAnyTrip`), 14 (`shareLocation` in `frontend/test`) and 15 (`badRecord`). `unchanged` recomputes four published races
and a fixed city, so a changed simulation is noticed.

One trip with `FLEET_MODE=real` was also played in a browser by hand, with a made-up patient and a fake phone GPS. Since then `e2e/tests/real.spec.js` does it on every push.

**A larger map.** Measured with made-up copies of our map, on one computer:

| Crossings | New call | Phone that left its route |
|---|---|---|
| 1,895 (today) | 4.5 ms | 1.5 ms |
| 17,055 (9 copies) | 62 ms | 26 ms |
| 68,220 (36 copies) | 357 ms | 107 ms |

The loop has 100 ms for each step, so a map of the whole city needs a faster route search first. A district of about nine times
today's map should work, but was only measured, not used.

**New since stage A:** addresses and notes of patients are saved. Since stage C they are deleted after a time. Still **no real patient data before a
lawyer has read [PRIVACY.md](PRIVACY.md)**, not even for a trial.

### Result of stage B

| Hazard | Test in `backend/test` | What is still open |
|---|---|---|
| H7 beds | `realBeds`, `hospitalAnswer` | Someone has to report the beds. The 2 hours are a guess. A hospital that never answers only shows as "has not answered yet" |
| H10 wrong hospital or fleet | `ownership`, `hospitalAnswer` | The hospitals have to agree on the rule. `AMBULANCE_SHARING` is `all` until then |

- **Beds (7).** With real ambulances the timer is off. A hospital or an admin reports the number, and everyone sees how old it is. A hospital with
  an unknown number is suggested only if no other has a confirmed free bed, and the dispatcher is told to call.
- **Answers (7).** A hospital accepts or refuses, with a reason from a fixed list. Before the drive to the hospital, the next one is suggested.
  During the drive nobody is turned around without a dispatcher, who gets a warning.
- **Override (12).** A dispatcher can change the hospital until the patient has arrived, in the simulation too.
- **Policy (10).** `AMBULANCE_SHARING=own` keeps ambulances for the patients of their own hospital. If none may go, a dispatcher is warned
  and can send any.
- **Separate data (17).** An admin can add a dispatcher for one hospital. That login gets nothing about calls, ambulances or beds of others,
  neither over HTTP nor live. Dispatchers without a hospital still see everything.

One call with a made-up patient was played in a browser with `FLEET_MODE=real`: beds reported, accepted, refused, and moved by hand, with two dispatchers
of different hospitals. That was a check by hand, with storage in memory.

### Result of stage C

| Hazard | Test in `backend/test` | What is still open |
|---|---|---|
| H13 stolen password | `twoFactor`, `logout`, `accounts` | Drivers and hospital staff log in with a password alone |
| H14 patient data leaks | `privacy`, `ownership` | **A lawyer has not read anything yet.** Backups keep deleted places (stage D). Someone has to read the activity log |

- **Login.** With real ambulances, admins, dispatchers and hospital staff need a code from an app. Logging out ends the login on the server.
- **One login per person.** An admin adds dispatchers, hospital staff and admins, with a name. The shared logins of the demo are refused.
- **Places of patients (16).** Hidden until a dispatcher asks, each look is written down, deleted after `PATIENT_DATA_DAYS`. The 30 days are a guess.
- **Documents.** [PRIVACY.md](PRIVACY.md) with a data map and a draft notice, and [SECURITY.md](SECURITY.md). Both are drafts.
- **Scans.** Each push is checked for mistakes, secrets in Git, and packages with known problems.

Login, setup of the app, hidden places and logout were also tried once in a browser with `FLEET_MODE=real`, with storage in memory. Deleting old places was
tested with a stand-in for the database, never with a real MongoDB.

### Result of stage D

| Hazard | Test in `backend/test` | What is still open |
|---|---|---|
| H15 database down | `degradedMode`, `realMongo` | A call is still answered before it is saved, see the decision below. Nothing starts a backup by itself, but the server says when one is missing |
| H19 real and demo data mix | `databaseKind`, `realMongo` | **No pilot server exists.** You have to rent and set it up |

- **Separate databases.** A database is marked as real or demo, and a server of the other kind refuses to start.
- **Backup.** One encrypted file, checked after writing. A restore goes only into an empty database. `realMongo` needs a real MongoDB, so it runs on GitHub and is
  skipped on a computer without one. No backup of the live database was made.
- **Versions.** Saved data has a number. A changed format needs `npm run migrate`, and an older program refuses newer data.
- **Outage.** With real ambulances the page and the alert say to use the paper process, and an alert is repeated every 10 minutes.
- **Load.** Ten times an assumed pilot worked on this computer. The test found that 20 phones behind one address would have locked each other out. That is fixed.
- **Map pictures.** The provider is a setting now. None was ordered.
- **Hosting, targets, prices, steps:** [DEPLOYMENT.md](DEPLOYMENT.md). They are proposals.

### Result of stage E, so far

You chose a tracker in the vehicle. **H11 stays open: only a fake tracker was ever connected.**

- The receiving side is built and tested (`tracker` in `backend/test`): pairing, duty without a driver's phone, bad, old, doubled and swapped messages, silence, restart.
- A whole trip with a fake tracker is played in that test. Pairing, a call and a lost signal were also tried once by hand in a browser, with storage in memory.
- Open: which device, how often it reports, the format of its feed, and a test in a real vehicle with a written protocol. See [LOCATION_SOURCE.md](LOCATION_SOURCE.md).

### Result of stage F

| Hazard | Test in `backend/test` | What is still open |
|---|---|---|
| H18 trusting a suggestion too much | `shadowMode` | After the decision the suggestion is visible, so a dispatcher could still change the ambulance. Training says not to |
| H20 wrong claim about time saved | `shadowReport`, also `shadow` in `frontend/test` | Someone can still misread a number. A person has to compare with the hospital's register |

- **Shadow mode** is on by itself with real ambulances. The program sends nobody, drivers cannot log in, and hospitals see no patients.
- **The suggestion** is saved when a call is entered and hidden until the real decision is recorded, also in the lists to choose from.
- **The report** has the error of the estimates (median and 9 of 10 trips), agreement, reasons, gaps and missed calls, each with its sample size. Trips that cannot be measured are counted with the reason.
- **Past calls** are read from a CSV file and tested against simple averages (`ml/evaluate_calls.py`). No real file was ever read.
- **Documents:** [SHADOW_PILOT.md](SHADOW_PILOT.md) with go / no-go, [INCIDENT_RESPONSE.md](INCIDENT_RESPONSE.md), [TRAINING.md](TRAINING.md). The numbers in them are proposals.
- One call was also played by hand in a browser, with fake trackers and storage in memory: entered, recorded, explained, seen in the report.
- **The software for a shadow pilot is there. The pilot cannot start**: see the list "Before the first day" in [SHADOW_PILOT.md](SHADOW_PILOT.md#before-the-first-day).

### Result of stage G

It is used only when GoldenHour really sends ambulances (`SHADOW_MODE=off`). In the shadow pilot it does nothing.

| Hazard | Test in `backend/test` | What is still open |
|---|---|---|
| H4 driver does not notice | `acknowledge`, `crewAlerts` | No real phone was woken. No real SMS service. 30 seconds and three crews are guesses |
| H12 no network | `offlineSteps`, `stepQueue` in `frontend/test` | Accepting needs a network. Otherwise the crew phones the dispatcher |
| H16 server down | `failover`, `standby` | Tried on one computer. Costs a second server |
| H17 two servers | `failover`: the old one can no longer write | Duty and settings are guarded by time only |

- **Accepting.** Offered, accepted, declined with a reason, or no answer after 30 seconds. Then the next ambulance, up to three, then the dispatcher, who can always decide.
  If no other ambulance is free, the silent one keeps the call and the dispatcher is told to phone.
- **Alerts.** The page rings and vibrates. A locked phone gets a push message without any detail. SMS has an interface and a labelled fake.
- **For the driver.** Large buttons, one tap to the dispatcher, hand-off to a navigation app, dark theme. Hindi and Kannada texts need a native speaker.
- One call was also played by hand in a browser with made-up data: offered, accepted, the network cut, two entries sent later.
- **Not built: an app of our own.** This computer has no Android tools, so it could not have been tested.

### Decisions I will bring to you

- **Saving before confirming.** Today an ambulance goes even if the database is down, on purpose. Your Phase 4 wants the opposite. For
  shadow use the difference is small. For real dispatch I suggest: save first, and if that fails, say so loudly and let the dispatcher
  use the paper process.
- **App or tracker** (stage E). Trackers do not depend on a driver's phone, but need the vendor's data feed. Decided: a
  tracker for the shadow pilot. No own app in stage G, see [LOCATION_SOURCE.md](LOCATION_SOURCE.md#an-app-of-our-own-not-built).
- **New services** cost money: hosting that never sleeps, map tiles, SMS, a monitoring service. Prices for the first three are in [DEPLOYMENT.md](DEPLOYMENT.md#7-what-it-would-cost). SMS comes with stage G.
- **New packages**, if any, one by one with a reason.

## 4. Blocked until someone else acts

I can build the interface and a clearly labelled fake for these, not the real thing.

| What | Who |
|---|---|
| Hospital partner, written agreement, contact for each shift | You and the hospital |
| Real call records, bed numbers, rules for refusing patients | Hospital |
| Vehicle tracker feed and its documentation | Hospital or tracker vendor |
| SMS and push accounts | You |
| Consent texts, India's DPDP Act, medical records, liability | **For a lawyer to confirm** |
| Hindi and Kannada texts | Native speakers, ideally ambulance crews |
| Medical review of severity and hospital choice | A doctor of the hospital |
| Real traffic signals | Out of scope. This project never connects to them |

## 5. What this plan does not prove

- The checks ran on this computer with made-up ambulances. No real phone, vehicle, crew or network was involved.
- Passing tests show that known failures are handled. They do not show that the system is safe for patients.
- The ambulance suggestions and ETAs have never been compared with real trips. The shadow pilot exists to find that out.

## 6. Open questions

1. Which hospital, how many ambulances, and what area?
2. Who takes calls today, and with what tool?
3. Driver phones, vehicle GPS trackers, or both?
4. May one hospital's ambulance serve another hospital's patients?
5. Monthly budget, and who is on call at night?

"Not decided yet" is a fine answer. Stage A used today's map as the area. Stage B made the answer to 4 a setting.

## Added on 2026-12-31: corrections by a dispatcher

| Danger | What protects now | Test |
|---|---|---|
| The caller gave a wrong place | "Correct location" on the call. The ambulance gets a new route, the driver sees a warning, and a restart keeps the correction. **The crew still has to be phoned**, because an open navigation app does not hear of it | `placeCorrection.test.js` |
| ICU beds look free but the number is old | A hospital can report them with its free beds. After 2 hours they are unknown. Nothing is decided with them, so a dispatcher has to ask | `realBeds.test.js` |
| A dispatcher believes that a signal request is cancelled | "Cancelled" needs a yes of the controller, otherwise it says offline. Simulated only | `priorityDesk.test.js` |
| A critical patient gets an ambulance without the right equipment | The level is shown when choosing, and a warning stays on the call. If the program chose a basic one, an alert. **Nobody has checked with a doctor what "critical" needs** | `suitability.test.js` |
| Somebody guesses passwords, or no backup is made, and nobody notices | An alert for each | `watch.test.js` |
