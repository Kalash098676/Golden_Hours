# API

The server speaks JSON over HTTP under `/api`, and sends live news over a WebSocket at `/ws`.
`backend/test/apiDocs.test.js` checks that this page lists exactly the routes that exist.

## Basics

- **Login:** send `Authorization: Bearer <token>`. The token comes from `POST /api/auth/login` and is valid for 8 hours
  (7 days for a driver who chose to stay logged in).
- **Places** are `[latitude, longitude]` and must be within 300 m of a road on the map.
- **Severity** is `1` critical, `2` serious or `3` normal. **Type** is `cardiac`, `accident`, `stroke`, `maternity` or `other`.
- **Unknown fields are refused**, so a typing mistake never goes unnoticed.
- **Changes** by admins, dispatchers and hospitals are written to the activity log.

A failed request answers with a code for programs and a message for people:

```json
{ "error": { "code": "OUTSIDE_AREA", "message": "That point is too far from the roads in this simulation" } }
```

| Status | Meaning |
|---|---|
| 400 | Something in the request is wrong |
| 401 / 403 | Not logged in / this role may not do it |
| 404 | It does not exist |
| 409 | Not possible at the moment, such as removing an ambulance that is on a trip |
| 410 | The link of a phone has ended |
| 413 | More than 20 kB |
| 429 | Too many requests, failed logins or registrations |
| 500 | A mistake in the server. The details are only in its log |

**Staff** below means admin and dispatcher.

## Without a login

| Request | What it does |
|---|---|
| `GET /api/health` | For monitoring: 200 if the database answers and calls are being saved, otherwise 503 |
| `GET /api/alive` | For the host: 200 as long as the server runs |
| `POST /api/client-errors` | `message`, `page`, `source`. An error on a page, only written to the server log |
| `POST /api/auth/login` | `username`, `password`, `keep` (drivers only). Gives `token` and `user` |
| `GET /api/registrations/places` | Junctions to choose from in the registration form |
| `POST /api/registrations` | A hospital asks to join: `name`, `position`, `specialties`, `totalBeds`, `ambulances` (1 to 5 places), `password`. Gives a private `code` |
| `POST /api/registrations/status` | `code`. Says if the request waits, was approved or was rejected |
| `POST /api/phone/position` | `code` of an invitation, `position`. For a guest phone on the live map |
| `POST /api/phone/pause` | `code`. Takes the guest phone off the map |

## Every login

| Request | What it does |
|---|---|
| `GET /api/auth/me` | Who is logged in |
| `GET /api/network` | The roads to draw |

## Emergencies

| Request | Role | What it does |
|---|---|---|
| `POST /api/emergencies` | Staff | `position`, `type`, `severity`. The nearest suitable ambulance is sent by itself. `saved` in the answer is false if the database did not store the call within 3 seconds |
| `GET /api/emergencies` | Staff | Saved emergencies, newest first. `limit` (1 to 100), `status` |
| `GET /api/emergencies/:id` | Staff | One saved emergency |
| `GET /api/emergencies/:id/options` | Staff | The free ambulances and how long each would need |
| `POST /api/emergencies/:id/assign` | Staff | `from`: the ambulance that the page showed, or `null`. `to`: the new one. Refused if someone else changed it in the meantime |
| `GET /api/emergencies/:id/routes` | Staff | The route now and up to two others |
| `POST /api/emergencies/:id/route` | Staff | `via`: the road that belongs to the chosen route |
| `POST /api/emergencies/:id/cancel` | Staff | `reason`: `duplicate`, `false_alarm` or `not_needed`. Only until someone has reached the patient |
| `POST /api/emergencies/:id/close` | Staff | `outcome`: `arrived`, `other_vehicle` or `not_needed`. Only after someone has reached the patient, when the phone is silent or no hospital was found. The call ends as `INTERRUPTED` |

## Drivers

Each request is about the driver's own ambulance, which the server takes from the login.

| Request | Role | What it does |
|---|---|---|
| `GET /api/driver/ambulance` | Driver | The code of the ambulance and its hospital |
| `POST /api/driver/confirm` | Driver | "This is my ambulance" |
| `POST /api/driver/location` | Driver | `mode` `GPS` with `position`, sent again and again, or `DEMO` with or without one |
| `POST /api/driver/location/stop` | Driver | The phone stops sharing its place |
| `POST /api/driver/duty` | Driver | `onDuty` true or false |
| `POST /api/driver/step` | Driver | `status`: the step that is finished now, such as `TO_PATIENT` |
| `POST /api/driver/condition` | Driver | `emergencyId`, `severity`, and a `reason` when raising it to critical |
| `POST /api/driver/found-patient` | Driver | `type`, `severity`, `reason`. Starts a trip for a patient found on the way |

## Hospitals

Each request is about the hospital's own data.

| Request | Role | What it does |
|---|---|---|
| `GET /api/hospital` | Hospital | Beds, ambulances and patients on the way |
| `GET /api/hospital/account` | Hospital | Drivers, plan, arrived patients and the severity log |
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
| `POST /api/routes/compare` | Staff | `from`, `to`. Dijkstra and A* side by side |
| `PATCH /api/simulation` | Admin | `paused`, `speed` (1, 5, 10), `hour`, `dayType`, `corridorEnabled`, `corridorThreshold`, `autoMove` |

## Fleet

| Request | Role | What it does |
|---|---|---|
| `GET /api/ambulances` | Staff | All ambulances in service |
| `POST /api/ambulances` | Admin | `code` like `AMB-7`, `position` |
| `PATCH /api/ambulances/:id` | Admin | `position`. A new home |
| `POST /api/ambulances/:id/reposition` | Staff | `nodeId`. It drives there to wait |
| `DELETE /api/ambulances/:id` | Admin | Takes it out of service, not during a trip |
| `GET /api/hospitals` | Staff | All hospitals with their free beds |
| `POST /api/hospitals` | Admin | `name`, `position`, `specialties`, `totalBeds` |
| `PATCH /api/hospitals/:id` | Admin | `specialties`, `totalBeds`, `freeBeds` |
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
| `GET /api/analytics/model` | Staff | How well the traffic model did |

## Administration

| Request | Role | What it does |
|---|---|---|
| `GET /api/overview` | Admin | Live and saved numbers, answer time of the database, memory |
| `GET /api/audit` | Admin | The activity log. `limit`, `before` |
| `GET /api/users` | Admin | Accounts, never with passwords |
| `POST /api/users` | Admin | A new dispatcher. The password is shown once |
| `PATCH /api/users/:id` | Admin | `disabled` true or false, dispatchers only |
| `POST /api/users/:id/password` | Admin | A new password for a dispatcher, shown once |
| `GET /api/registrations` | Admin | Hospitals that wait for an answer |
| `POST /api/registrations/:id/approve` | Admin | The hospital and its ambulances join |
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
| `hospital.updated` | Free beds changed |
| `traffic.updated` | The list of traffic jams |
| `signal.decision` | An ambulance got a green light, or lost against another one |
| `phones.updated` | Guest phones |
| `race.state`, `race.finished` | After `{ "type": "race.subscribe", "payload": { "raceId": "..." } }` |
| `error` | The last message was not understood or not allowed |

Drivers receive only their own ambulance, route and job. Hospitals receive nothing here and use `GET /api/hospital` instead.
