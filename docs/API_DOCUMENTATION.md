# API

The server speaks JSON over HTTP under `/api`, and sends live news over a WebSocket at `/ws`.
`backend/test/apiDocs.test.js` checks that this page lists exactly the routes that exist.

## Basics

- **Login:** send `Authorization: Bearer <token>`. The token comes from `POST /api/auth/login` and is valid for 8 hours
  (7 days for a driver who chose to stay logged in).
- **Places** are `[latitude, longitude]` and must be within 300 m of a road on the map. Only an ambulance on a trip may be anywhere.
- **Severity** is `1` critical, `2` serious or `3` normal. **Type** is `cardiac`, `accident`, `stroke`, `maternity` or `other`.
- **Unknown fields are refused**, so a typing mistake never goes unnoticed.
- **Changes** by admins, dispatchers and hospitals are written to the activity log.

A failed request answers with a code for programs and a message for people:

```json
{ "error": { "code": "OUTSIDE_AREA", "message": "That point is too far from the roads on our map" } }
```

| Status | Meaning |
|---|---|
| 400 | Something in the request is wrong |
| 401 / 403 | Not logged in / this role may not do it |
| 404 | It does not exist |
| 409 | Not possible at the moment, such as removing an ambulance that is on a trip |
| 410 | The link of a phone has ended |
| 413 | More than 20 kB, or more than 8 MB of uploaded roads |
| 429 | Too many requests, failed logins or registrations |
| 500 | A mistake in the server. The details are only in its log, under the number in the message |
| 503 | `STANDBY`: this server is not the one that decides, and it changed nothing. Ask the other one |

Every answer has a number in the header `X-Request-Id`. The log of the server has the same number for each change, each failure and each answer that
took more than a second.

**Staff** below means admin and dispatcher.

## Areas

Each login belongs to one service area, which is part of the signed token. Every answer and every live message comes from this area only, and ids
of another one answer 404. An admin can choose an area with the header `X-Area: <id>`, and with `area` in the first WebSocket message. From everybody
else both are ignored. `409 AREA_NOT_READY` means that the map is still being built, `503 AREAS_FULL` that too many areas run at the moment, and
`409 NO_PREDICTIONS` that the area has no predictions, so nothing can be planned there.

## Without a login

| Request | What it does |
|---|---|
| `GET /api/health` | For monitoring: 200 if the database answers and calls are being saved, otherwise 503 |
| `GET /api/alive` | For the host: 200 as long as the server runs |
| `GET /api/ready` | For a load balancer in front of two servers: 200 only from the one that decides, otherwise 503 |
| `POST /api/client-errors` | `message`, `page`, `source`. An error on a page, only written to the server log |
| `POST /api/auth/login` | `username`, `password`, `keep` (drivers only), `code`. Gives `token` and `user`. `CODE_NEEDED`: send it again with the `code` from the app. If `user.mustSetUp` is true, the token works for 15 minutes and only for the two routes below |
| `POST /api/auth/two-factor/start` | Turns on the second login step: staff and hospitals with `FLEET_MODE=real`, otherwise only admins. `password`, unless `mustSetUp`. Gives `secret` and `link` for the app |
| `POST /api/auth/two-factor/confirm` | `code` from the app. Ends the older logins and gives a new `token` and `user` |
| `POST /api/auth/logout` | Ends this login on the server |
| `GET /api/registrations/places` | Junctions to choose from in the registration form |
| `POST /api/booking/open` | `code` from the booking link of a hospital. Its name, the area on the map and the kinds of emergency it can take. Only in the simulation |
| `POST /api/booking` | A patient asks for an ambulance: `code`, `position`, `phone`, `type`, `answers` (`unconscious`, `notBreathing`, `chestPain`, `heavyBleeding`: true or false), `requestKey`. Any true answer means critical, otherwise serious. Gives the private `code` of this trip. The same `requestKey` gives the same trip |
| `POST /api/booking/track` | `code` of one trip: status, ambulance, distance along the road and estimated time. 410 after the trip |
| `GET /api/registrations/options` | `ownArea`: each hospital gets its own area and map. `maxRadiusKm`, `maxAmbulances` |
| `POST /api/registrations` | A hospital asks to join: `name`, `position`, `radiusKm` (only with `ownArea`), `specialties`, `totalBeds`, `ambulances` (1 to 5 places), `password`. Gives a private `code` |
| `POST /api/registrations/status` | `code`. Says if the request waits, was approved or was rejected, and in `map` if the map of its area is ready |
| `POST /api/phone/area` | `code`. The name, middle and sides of the map that this phone appears on |
| `POST /api/phone/position` | `code` of an invitation, `position`. For a guest phone on the live map |
| `POST /api/phone/pause` | `code`. Takes the guest phone off the map |
| `POST /api/tracker/positions` | `position` and `device`, as [Traccar](https://www.traccar.org/configuration-file/) forwards them in JSON. Needs `Authorization: Bearer` with `TRACKER_SECRET`, not a login. Answers `ignored`: `null`, or why the place was not used |

## Every login

| Request | What it does |
|---|---|
| `GET /api/auth/me` | Who is logged in |
| `GET /api/area` | The own service area: `centre`, `bbox`, `status` of its map, number of roads and signals. Works also while the map is being built |
| `GET /api/network` | The roads to draw, with their names in `streets` |

## Emergencies

| Request | Role | What it does |
|---|---|---|
| `POST /api/emergencies` | Staff | `position`, `type`, `severity`. The nearest suitable ambulance is sent by itself. `saved` in the answer is false if the database did not store the call within 3 seconds. Optional: `address`, `landmark`, `floor`, `access`, `requestKey`, `evenIfNearby`, see below |
| `GET /api/emergencies` | Staff | Saved emergencies, newest first. `limit` (1 to 100), `status` |
| `GET /api/emergencies/:id` | Staff | One saved emergency |
| `GET /api/emergencies/:id/options` | Staff | The free ambulances and how long each would need. With real ambulances also `level`, and `doubt` (`BASIC` or `UNKNOWN`) for a critical patient |
| `POST /api/emergencies/:id/assign` | Staff | `from`: the ambulance that the page showed, or `null`. `to`: the new one. Refused if someone else changed it in the meantime |
| `POST /api/emergencies/:id/accepted` | Staff | `ambulanceId`. The crew said yes by phone or radio. Only with real ambulances |
| `POST /api/emergencies/:id/reason` | Staff | Only in shadow mode: why people decided differently from the suggestion. `part`: `ambulance` or `hospital`. `reason`: from a fixed list |
| `POST /api/emergencies/missed` | Staff | Only in shadow mode: a call that was handled without entering it. `reason`: `too_busy`, `forgotten`, `system_down`, `no_login` or `other`. Optional: `at`, a time of the last 31 days |
| `GET /api/emergencies/:id/patient` | Staff | The exact place, address and notes. For real patients, every other answer has only `hasPatientPlace`. Each look is written to the activity log |
| `DELETE /api/emergencies/:id/patient` | Admin | Deletes the exact place from a closed call of a real patient. This happens by itself after `PATIENT_DATA_DAYS` |
| `GET /api/emergencies/:id/hospitals` | Staff | Every hospital with its drive, beds and refusals |
| `POST /api/emergencies/:id/hospital` | Staff | `from`: the hospital that the page showed, or `null`. `to`: the new one. Possible until the patient has arrived |
| `GET /api/emergencies/:id/routes` | Staff | The route now and up to two others |
| `POST /api/emergencies/:id/route` | Staff | `via`: the road that belongs to the chosen route |
| `POST /api/emergencies/:id/place` | Staff | Corrects a wrong place: `position`, and optionally the fields of an address. An ambulance on its way gets a new route. Only until someone has reached the patient, and not in shadow mode |
| `POST /api/emergencies/:id/cancel` | Staff | `reason`: `duplicate`, `false_alarm` or `not_needed`. Only until someone has reached the patient |
| `POST /api/emergencies/:id/close` | Staff | `outcome`: `arrived`, `other_vehicle` or `not_needed`. Only after someone has reached the patient, when the phone is silent or no hospital was found. With real ambulances also any other trip, with a `reason`: `phone_left`, `steps_not_pressed`, `plan_changed` or `mistake`. The call ends as `INTERRUPTED` |

**A call that is sent twice.** The page makes a `requestKey` (16 to 100 letters, digits, `-` or `_`) for each new call and sends the same one with
every retry. The first request answers 201, every later one 200 with the same call, also after a restart. The same key for another call answers 409
`KEY_USED`. If an open call from the last half hour is within 150 m, the answer is 409 `NEARBY_CALL` with a list `nearby`, and nothing is created.
`evenIfNearby: true` creates it anyway. With `FLEET_MODE=real` the key is required. Without a key there is no check.

**The place.** `pin` in the answer is the exact place that was sent, `position` is the crossing that the route leads to, and `pinMeters` is the distance between them.

## Drivers

Each request is about the driver's own ambulance, which the server takes from the login.

| Request | Role | What it does |
|---|---|---|
| `GET /api/driver/ambulance` | Driver | The code of the ambulance, its hospital and the `serviceArea` (`south, west, north, east`) |
| `POST /api/driver/confirm` | Driver | "This is my ambulance" |
| `POST /api/driver/location` | Driver | `mode` `GPS` with `position`, sent again and again, or `DEMO` with or without one. GPS also has `accuracy` (metres), `capturedAt` and `sentAt` (ms by the clock of the phone) and `sequence`, all four required with `FLEET_MODE=real`. 204, or 200 with `ignored` and `message` if the reading was too old, inaccurate, out of order or an impossible jump. Optional: `speed` (metres a second) and `heading` (degrees from north), only shown to people |
| `POST /api/driver/location/stop` | Driver | The phone stops sharing its place |
| `POST /api/driver/duty` | Driver | `onDuty` true or false |
| `POST /api/driver/step` | Driver | `status`: the step that is finished now, such as `TO_PATIENT`. With real ambulances also `emergencyId` and `agoSeconds`, for a step that waited on the phone. 409 with `STEP_DONE` (it had arrived), `TOO_EARLY` (an earlier step is missing) or `CALL_OVER` |
| `POST /api/driver/condition` | Driver | `emergencyId`, `severity`, and a `reason` when raising it to critical. Also `agoSeconds`, as above |
| `POST /api/driver/answer` | Driver | `emergencyId`, `accept`, and with `false` a `reason`: `crew_busy`, `vehicle_problem` or `other`. Only with real ambulances |
| `GET /api/driver/contact` | Driver | `dispatchPhone` and `pushKey`, or `null` for what is not set up |
| `POST /api/driver/push` | Driver | `endpoint`: where the browser of this phone gets its messages. Only addresses of known browser makers |
| `POST /api/driver/push/stop` | Driver | `endpoint`. No more messages to this phone |
| `POST /api/driver/found-patient` | Driver | `type`, `severity`, `reason`. Starts a trip for a patient found on the way |

GPS finishes a step only after three good readings in a row (within 40 m to arrive, more than 60 m away to leave).
A free ambulance outside the service area is refused. On a trip it is followed everywhere.

## Hospitals

Each request is about the hospital's own data.

| Request | Role | What it does |
|---|---|---|
| `GET /api/hospital` | Hospital | Beds, ambulances and patients on the way |
| `POST /api/hospital/patients/:id/answer` | Hospital | `accept`: true, or false with a `reason`: `no_bed`, `no_specialist`, `no_equipment` or `closed`. Only with real ambulances. After a refusal another hospital is suggested; during the drive to the hospital a dispatcher has to decide |
| `POST /api/hospital/beds` | Hospital | `freeBeds`: free for new patients, without those on the way. Optional `freeIcuBeds`: how many of them are ICU beds. It is only shown. Only with real ambulances. The number counts for 2 hours, then `freeBeds` is `null` everywhere: unknown |
| `GET /api/hospital/account` | Hospital | Drivers, plan, arrived patients and the severity log |
| `GET /api/hospital/booking` | Hospital | The `code` of the public booking link, or null |
| `POST /api/hospital/booking` | Hospital | A new booking link. The old one stops working |
| `GET /api/hospital/map` | Hospital | The ambulances on the way to this hospital: places, roads, simulated signals. Only in the simulation |
| `POST /api/hospital/plan` | Hospital | `plan`. A demo, nothing is paid |
| `POST /api/hospital/ambulances` | Hospital | `position`. Adds an ambulance, if the plan has room |
| `POST /api/hospital/drivers` | Hospital | `ambulanceId`. Gives a new username and password, shown once |
| `PATCH /api/hospital/drivers/:id` | Hospital | `disabled` true or false. Ends open logins |
| `POST /api/hospital/drivers/:id/password` | Hospital | A new password, shown once |

## Coverage, traffic and signals

| Request | Role | What it does |
|---|---|---|
| `GET /api/coverage` | Staff | Coverage now and with planned spots, and a suggested move |
| `GET /api/coverage/expected` | Staff | Where calls are expected in this part of the day |
| `GET /api/traffic/levels` | Staff | How slow each road is now |
| `GET /api/traffic/congestion` | Staff | Active traffic jams |
| `POST /api/traffic/congestion` | Admin | `position`, `radiusMeters` (50 to 500), `multiplier` (1.5 to 10), `durationMinutes` (1 to 120) |
| `DELETE /api/traffic/congestion/:id` | Admin | Ends a jam |
| `GET /api/signals` | Staff | The simulated signals and their timings |
| `PATCH /api/signals/:junctionId` | Admin | New timings |
| `GET /api/signal-decisions` | Staff | Who got a green light, and why. `limit` |
| `GET /api/signal-priority` | Staff | `controller`: `SIMULATED`, or `null` with real ambulances. `requests`: open and newest ended ones, each with `state` and every step |
| `POST /api/signal-priority` | Staff | `ambulanceId`, `junctionId`. Asks again for a signal that this ambulance reaches soon. 200 if it was asked already. 409 `NO_CONTROLLER` with real ambulances. **It never reaches a real traffic light** |
| `POST /api/signal-priority/:id/cancel` | Staff | The simulated light goes back to its normal cycle. `state` is `CANCELLED` only if the controller confirmed it, otherwise `OFFLINE` |
| `POST /api/routes/compare` | Staff | `from`, `to`. Dijkstra and A* side by side |
| `PATCH /api/simulation` | Admin | `paused`, `speed` (1, 5, 10), `hour`, `dayType`, `corridorEnabled`, `corridorThreshold`, `autoMove` |

## Fleet

| Request | Role | What it does |
|---|---|---|
| `GET /api/ambulances` | Staff | All ambulances in service |
| `POST /api/ambulances` | Admin | `code` like `AMB-7`, `position` |
| `PATCH /api/ambulances/:id` | Admin | `position`. A new home |
| `POST /api/ambulances/:id/reposition` | Staff | `nodeId`. It drives there to wait |
| `GET /api/trackers` | Admin | `enabled`, and each GPS tracker that is paired or was heard: `trackerId`, `ambulanceId` or `null`, `seenAt`, `goodAt`, `parked`, `ignored` (why its last place was not used) |
| `POST /api/ambulances/:id/tracker` | Admin | `trackerId`, or `null` to take it away. Only with real ambulances, not during a trip |
| `POST /api/ambulances/:id/duty` | Staff | `onDuty`. Only for an ambulance with a tracker, because then no driver is logged in |
| `POST /api/ambulances/:id/level` | Admin | `level`: `BASIC` or `ADVANCED` life support, or `null` if not known. Only with real ambulances. It is shown and warned about, never used to choose |
| `POST /api/ambulances/:id/phone` | Admin | `number`, or `null`. The phone in the vehicle, for an SMS when nobody answers |
| `DELETE /api/ambulances/:id` | Admin | Takes it out of service, not during a trip |
| `GET /api/hospitals` | Staff | All hospitals with their free beds |
| `POST /api/hospitals` | Admin | `name`, `position`, `specialties`, `totalBeds` |
| `PATCH /api/hospitals/:id` | Admin | `specialties`, `totalBeds`, `freeBeds` |
| `POST /api/hospitals/:id/booking` | Admin | A new booking link for this hospital. The old one stops working |
| `POST /api/hospitals/:id/password` | Admin | A new password for its login, shown once |
| `DELETE /api/hospitals/:id` | Admin | Closes it, unless a patient is on the way |

## Races and analytics

| Request | Role | What it does |
|---|---|---|
| `POST /api/races` | Staff | `position`, `type`, `severity`, and if you like `seed` and `speed` (5, 10, 30) |
| `GET /api/races` | Staff | Finished races. `limit` |
| `GET /api/races/:id` | Staff | One race |
| `GET /api/analytics/summary` | Staff | Totals of all trips and races |
| `GET /api/analytics/report` | Staff | The report. `from`, `to`, `type`, `severity`, `area`, and `offset` for the time zone |
| `GET /api/analytics/trips` | Staff | One line per trip for the CSV, without exact places |
| `GET /api/analytics/shadow` | Staff | The report of the shadow pilot with sample sizes. `from`, `to`. Only `active: false` outside shadow mode |
| `GET /api/analytics/model` | Staff | How well the traffic model did |

## Administration

| Request | Role | What it does |
|---|---|---|
| `GET /api/overview` | Admin | Live and saved numbers, answer time of the database, memory |
| `GET /api/audit` | Admin | The activity log. `limit`, `before` |
| `GET /api/users` | Admin | Accounts, never with passwords |
| `POST /api/users` | Admin | A new login, one for each person. `role`: `dispatcher` (default), `admin` or `hospital`. `person`: whose it is, needed with `FLEET_MODE=real`. `hospitalId`: needed for hospital staff. A dispatcher with one reaches only the calls and ambulances of that hospital. The password is shown once |
| `PATCH /api/users/:id` | Admin | `disabled` true or false. Not for drivers, the main login of a hospital, or yourself |
| `POST /api/users/:id/password` | Admin | A new password, shown once |
| `DELETE /api/users/:id/two-factor` | Admin | Turns off the second login step of someone who lost the phone, also of the main login of a hospital |
| `GET /api/areas` | Admin | All service areas and the state of their maps |
| `POST /api/areas/:id/retry` | Admin | The server tries again to build a map that has failed |
| `POST /api/areas/:id/roads` | Admin | The browser of the admin wants to download the roads of a map that waits, has failed or is outdated. Answers with `query` and `box` for OpenStreetMap and a `code`. For 5 minutes nobody else builds this map. `409`: `MAP_TAKEN`, `MAP_READY` or `OPEN_CALL` |
| `POST /api/areas/:id/roads/:code` | Admin | The roads, as `application/gzip`, without points outside the box. Answers when the map is built. `400 BAD_ROADS`, `409 OPEN_CALL`, `422 MAP_NOT_BUILT` |
| `DELETE /api/areas/:id/roads/:code` | Admin | The browser could not download them, so the map is free again |
| `GET /api/registrations` | Admin | Hospitals that wait for an answer |
| `POST /api/registrations/:id/approve` | Admin | The hospital and its ambulances join. With an own area its map is built now, in the background |
| `POST /api/registrations/:id/reject` | Admin | Forgets the request's password |
| `GET /api/phones` | Staff | Guest phones on the map |
| `POST /api/phones` | Staff | A new invitation link, valid for 2 hours |
| `DELETE /api/phones` | Staff | Ends all invitations |

## WebSocket

Connect to `/ws` from an allowed website. The first message must be the login, within 5 seconds, or the server closes the
connection with code 4401. The token is never part of the address, because addresses end up in logs.

```json
{ "type": "auth", "payload": { "token": "..." } }
```

| Message from the server | Content |
|---|---|
| `auth.ok` | The login worked |
| `auth.ended` | The login is wrong, has expired or was ended. The connection closes right after it |
| `snapshot` | Everything at once: after the login and when the fleet changes |
| `state` | Places of ambulances and signals, 5 times per second |
| `emergency.updated` | One emergency has a new step, ambulance or severity |
| `route.updated` | An ambulance has a new route |
| `trip.updated` | The whole trip of an ambulance: the road from the patient to the hospital, and the simulated signals on the way. Not with real ambulances |
| `emergency.hidden` | Only for a dispatcher of one hospital: this call went to another hospital's ambulance |
| `hospital.updated` | Free beds changed |
| `traffic.updated` | The list of traffic jams |
| `signal.decision` | An ambulance got a green light, or lost against another one |
| `phones.updated` | Guest phones |
| `race.state`, `race.finished` | After `{ "type": "race.subscribe", "payload": { "raceId": "..." } }` |
| `error` | The last message was not understood or not allowed |

With `FLEET_MODE=real`, times in calls are seconds since 1970 (UTC), `signals` is empty, everything about signals is `null`, and `etaSeconds` is an
estimate from made-up traffic. An ambulance has `offMap: true` outside the road map, and `noRoute: true` while no route can be found.
`problems` in a call names steps that the server cannot do by itself, so a person has to act.

A dispatcher who belongs to one hospital receives only the calls and ambulances of that hospital, and only its bed numbers. Over HTTP such a login
reaches only `/area`, `/network`, `/ambulances`, `/hospitals` and `/emergencies`, and calls of other hospitals answer 404.

Drivers receive only their own ambulance, route and job. Hospitals receive nothing here and use `GET /api/hospital` instead.
