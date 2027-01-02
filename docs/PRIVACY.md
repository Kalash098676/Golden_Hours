# Patient data and privacy

**A draft, not legal advice, and no claim that GoldenHour follows any law.** Points marked **[lawyer]** are for a lawyer to confirm, with India's
Digital Personal Data Protection Act (DPDP Act) and the rules for medical records in mind. No real patient data may be entered before that.

GoldenHour never asks for a patient's name, age or medical history. It asks for a phone number only on the booking page of the simulation, which does not
exist with `FLEET_MODE=real`. But an address together with "critical, heart" can still tell
who somebody is. So it is treated as patient data.

## Data map

"Real" means a server with `FLEET_MODE=real`. The public demo has only made-up patients, **except on the booking page**: whoever uses it may write an own
phone number and place. So those are treated like the data of a real patient, and are deleted much earlier.

| What | Why | Who sees it | Where | How long |
|---|---|---|---|---|
| Exact place, address, landmark, floor, notes of a real call | The crew has to find the patient | The driver of that call. Dispatchers and admins only when they ask, and each look is written down. Dispatchers of one hospital only for their own calls | `emergencies` | Deleted after `PATIENT_DATA_DAYS`, 30 by default. An admin can delete it earlier **[lawyer: how long?]** |
| Booking page: phone number, exact place, four yes or no answers | The crew can phone and find the person | The driver of that call. Dispatchers and admins only when they ask, and each look is written down. Hospitals see no number and no exact place | `emergencies`, `liveState` | Deleted from the call when the trip ends. If the server stops in between, at its next start. A rough area stays |
| Private link of a booking | Following the own ambulance | Whoever has the link | Only a hash, in `emergencies` and `liveState` | Ends with the trip |
| The box around a hospital, from the browser of an admin | The road map of that hospital, if OpenStreetMap refuses our server | OpenStreetMap (Overpass). Its servers see the internet address of the admin | Not on our server | As OpenStreetMap decides |
| A search for an address while registering a hospital | Finding the hospital on the map | OpenStreetMap (Nominatim), only after pressing Search | Not on our server | As OpenStreetMap decides |
| Nearest crossing and driven roads | Finding the route | The crossing: dispatchers and admins | `emergencies` | Deleted together with the place. A rough area of about 1 km stays |
| Kind of emergency, urgency, times, hospital, ambulance | Dispatching, reports | Dispatchers, admins, the hospital the patient goes to | `emergencies` | No limit yet **[lawyer]** |
| In shadow mode: which ambulance and hospital the program and the dispatcher chose, the reason from a list, gaps in the location | Comparing them | Dispatchers and admins | `emergencies` | No limit yet **[lawyer]** |
| Calls that were not entered: time, reason from a list, username | Honest reports | Admins and dispatchers, only as numbers | `missedCalls` | No limit yet **[lawyer]** |
| Past call records of a hospital: time and exact place | Testing the prediction | Whoever runs `ml/evaluate_calls.py` | A file on one computer, never on the server | Delete it after the test **[lawyer]** |
| Open calls | Going on after a restart | Nobody, only the server | `liveState` | Until the call is closed and the state is saved again |
| Place of an ambulance during duty. With a GPS tracker also off duty, inside the service area | Choosing the ambulance, arrival times | Dispatchers, admins, the driver | Only in memory. Times and routes are saved with the call | Until sharing stops |
| Logins of staff: username, password hash, name if an admin wrote it | Knowing who did something | Admins. A hospital sees its drivers | `users` | Until somebody deletes them. A disabled login stays **[lawyer]** |
| Message address of a driver's phone | Ringing for a new call | Nobody, only the server | `pushSubscriptions` | Until logout, or when the browser maker says it has ended |
| Phone number in a vehicle | SMS when nobody answers | Admins | `ambulances` | Until an admin removes it |
| Steps pressed without network: codes and times, no place | Sending them later | The driver | On the phone | Until sent, at most 24 hours |
| Who accepted or declined a call, with a reason from a list | Finding the next crew | Dispatchers, admins | `emergencies` | No limit yet **[lawyer]** |
| Place of somebody who presses "My location" on the map | Finding oneself | Only this person | In the open page, never sent to our server. The provider of the map pictures sees which part is looked at | Until the page closes |
| Requests to simulated signals: ambulance, junction, urgency, times | Checking the rules | Dispatchers, admins | `priorityRequests` | 30 days |
| Who did or looked at what | Finding misuse | Admins | `auditLog` | 180 days |
| Urgency that a driver chose, with the username | Finding mistakes | The hospital of the driver or patient | `emergencies` | No limit yet **[lawyer]** |
| Registration of a hospital: name, place, departments, beds, ambulances, password hash | Checking the request | Admins | `registrations` | No limit yet **[lawyer]** |
| Network address of a visitor | Stopping guesses and floods | Nobody | Only in memory. The hosts keep their own logs | Until the server restarts |

**Copies.** A backup of the database holds deleted places until the backup itself is deleted. `npm run backup` encrypts its files and deletes its own
ones after `BACKUP_KEEP_DAYS` (30), so a place can exist for up to 60 days in total. After a restore, places that an admin deleted by hand have to be deleted again.

**Other companies.** Vercel serves the pages, Render runs the server, MongoDB Atlas holds the database, and OpenStreetMap sends the map pictures: it
sees the network address and which part of the map somebody looks at, and the address that is searched for on the registration page. An alert goes to the chat you choose. It never names a patient or a place, and
a test checks this. A message to a locked phone goes through the browser's maker (Google, Apple, Mozilla or Microsoft) and is empty. If a driver opens the navigation app, **that app's
company gets the exact place of the patient**; the page says so. **[lawyer: contracts, and in which country the data may be]**

## What the software does

- Asks only for what the crew needs, and every detail is optional.
- Hides the exact place from everybody but the driver of the call, until somebody asks for it.
- Writes down who looked, without writing down the place.
- Keeps places out of the server log, alerts and the activity log. `backend/test/privacy.test.js` follows a made-up patient through all of them.
- Deletes places by itself once an hour, and earlier if an admin wants it.

## What it cannot do

- It cannot stop somebody from writing a name into the notes, or from copying a place by hand.
- It cannot delete one patient's data from a backup.
- A driver who had the call may remember or photograph it.

## Draft of a notice for patients and callers

> **[lawyer: the whole text, its languages, and when it has to be given in an emergency]**
>
> We are testing a system that suggests which ambulance and hospital are closest. People still decide. For your call we save where help is needed, what
> kind of emergency it is, and when the ambulance arrived. We do not save your name or phone number in this system. **[change this if patients can book by themselves]**
>
> The crew and the dispatchers of *[hospital]* can see the place. We delete the exact place after *[30]* days. We do not sell your data.
>
> You can ask to see or delete your data, or complain: *[name, phone and email of the person at the hospital]*.

## Open questions for the lawyer

1. Who is responsible for the data, the hospital or GoldenHour, and which contract is needed?
2. On which ground may the data be used in an emergency, when nobody can be asked first?
3. How long must or may each kind of data be kept? Do the rules for medical records apply?
4. What has to happen after a leak, whom do we tell, and how fast?
5. May the data be stored outside India?
6. What do drivers have to be told about sharing their location, and may they refuse?
7. Is special care needed for children?
