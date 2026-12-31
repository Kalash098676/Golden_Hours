# The shadow pilot

GoldenHour watches real ambulances and writes down what it would have done. People dispatch as they always do. **No pilot has started, no hospital has agreed,
and everything here was tried only with fake trackers and made-up patients.**

Also needed: [INCIDENT_RESPONSE.md](INCIDENT_RESPONSE.md) for trouble, [TRAINING.md](TRAINING.md) for the people, [DEPLOYMENT.md](DEPLOYMENT.md) for the server.

## What it does

`SHADOW_MODE` is on by itself with `FLEET_MODE=real`. Only `SHADOW_MODE=off` turns it off, and nothing has shown that this is safe.

| Step | Who | What GoldenHour does |
|---|---|---|
| 1. A call comes in and is dispatched in the usual way | Dispatcher | Nothing |
| 2. The call is entered | Dispatcher | Saves its own choice of ambulance and hospital with the estimated drives, and shows **nothing** of it |
| 3. The real ambulance is recorded, later the real hospital | Dispatcher | Then shows its own choice. If it was different, it asks for a reason from a list |
| 4. The drive | Nobody | Follows the vehicle's tracker and notes arrivals and gaps |

The server itself makes sure that nothing leaves: drivers cannot log in, crews get no live messages, hospitals see no patients and cannot answer, and
nobody can move an ambulance or choose a route. `shadowMode` in `backend/test` checks each of these.

## What it cannot show

- **How much time could be saved.** No ambulance followed a suggestion. The report never says so.
- **An estimate is measured from the moment of recording.** If the vehicle left more than 2 minutes earlier, tick the box, and the trip is left out.
- **Arrivals are noticed 20 to 30 seconds late** with one place every 10 seconds. The first 30 seconds of a gap are not counted.
- **Two calls at once:** until the first ambulance is recorded, GoldenHour can suggest the same one for both.
- **Only the first decision counts**, because the suggestion is visible afterwards. A wrong click counts as a different choice.
- **Forgotten calls.** Someone has to compare with the hospital's own register, each week.

The report is under **Analytics**. Every number has its sample size, and a warning below 30. That limit is a rule of thumb.

## Past call records

A file of past calls tells whether calls can be predicted here at all. In `ml`:

```powershell
.venv\Scripts\python evaluate_calls.py --make-fake real/FAKE-calls.csv   # made-up calls, to try it
.venv\Scripts\python evaluate_calls.py real/calls.csv
```

- Columns: `time` (Indian time, `2026-01-31 14:05`), `lat`, `lon`, and if you like `type` and `severity`. **Any other column is refused**, because of patient data.
- At least 12 whole weeks and 100 calls in the last 4 weeks, inside our map. These limits are guesses.
- The model and the simple averages learn from the early weeks. The last 4 weeks decide: "better", "worse" or "cannot tell".
- Nothing is saved or sent, and the server keeps its simulated model. Places of patients are personal data: a lawyer has to agree first, also for this file.

## Before the first day

All must be "yes". **None is yet.**

| | Who |
|---|---|
| Written agreement with the hospital, also that nobody relies on GoldenHour | You and the hospital |
| A lawyer has read [PRIVACY.md](PRIVACY.md), and the crews know that vehicles are followed | You |
| The pilot server runs, a backup was restored, and alerts reach a person | You |
| Names for each hour: who answers alerts, who leads the pilot at the hospital | You and the hospital |
| The area of the hospital is on the map. Today it is about 3 x 3 km of Indiranagar | You, then code |
| Trackers are fitted with the consent of the owner, and paired under **Manage > Ambulances** with their equipment | Hospital and tracker seller |
| Every vehicle was followed for a day with a written protocol: route, arrival times by a watch, gaps | You and the crews |
| One backup a day is scheduled, and its alert was tried | You |
| Everybody knows who to call when something is wrong, and in which order: [INCIDENT_RESPONSE.md](INCIDENT_RESPONSE.md) | You and the hospital |
| The numbers under [Go or no-go](#go-or-no-go-for-leaving-shadow-mode) are agreed in writing | Hospital, a doctor, a lawyer |
| Traffic police: **not needed**, because nothing asks a real signal. Needed before anybody plans that | |
| Dispatchers did the [training](TRAINING.md) with made-up calls, and paper forms lie ready | Hospital |

## Stop at once

Stop the pilot, and go on without GoldenHour, if one of these happens:

- Someone was dispatched, delayed or sent to another hospital **because of** GoldenHour.
- Recording a call kept a dispatcher from a patient.
- Data of a patient was seen by someone who should not see it.
- A crew or a hospital got an instruction from GoldenHour.

## Go or no-go for leaving shadow mode

**These numbers are proposals.** The hospital, a doctor and a lawyer have to agree on them before the pilot starts, not afterwards. All must be met:

| | Go only if | Where to look |
|---|---|---|
| Length | 8 weeks or more, with nights and weekends | Report |
| Size | 200 or more compared calls, and 30 or more that were critical | Report, "By urgency" |
| Missed calls | At most 5% of the hospital's own register | Register, by hand |
| Estimate to the patient | Usual error at most 2 minutes, and at most 5 in 9 of 10 trips | Report |
| Location | No place for at most 5% of the time on trips | Report |
| Different choices | A doctor and a dispatcher looked at **every** one. In none would the suggestion have harmed the patient | By hand |
| Wrong data as a reason | At most 2% of the calls | Report |
| Server | The targets for the pilot in [DEPLOYMENT.md](DEPLOYMENT.md#6-proposed-targets) were met | Alerts, uptime |
| Safety | None of the reasons to stop, and every hazard of [PILOT_READINESS.md](PILOT_READINESS.md) closed | Pilot plan |
| Stage G | Accepting calls, loud alerts, offline steps and a second server are tried on the road with real phones and two servers. They are built, but only tried on one computer | Pilot plan |

A high agreement is **not** on the list. Agreeing with people does not show that a suggestion is good, and a different choice is not a mistake.

A "go" means only this: talk about a next, supervised step. It does not mean that GoldenHour is safe to dispatch by itself.
