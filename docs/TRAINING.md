# Short training for the shadow pilot

One page for each role. Practise on the staging server with made-up patients. **Never practise with a real patient's data.**
No one has done this training yet, so the times below are guesses.

## Everyone

- GoldenHour **only watches**. It sends nobody, and it can be wrong. Its traffic is made up.
- Work exactly as before. If GoldenHour is in the way, leave it.
- One login for each person. Never share it.

## Dispatcher (about 30 minutes)

1. **Dispatch first**, in the usual way. Then turn to GoldenHour.
2. On the live map, click the place of the patient. Choose the kind and urgency, then **Record call**. Write no name and no diagnosis in the notes.
3. **Which ambulance did you send?** Choose it and press **Record**. If it left more than 2 minutes ago, tick the box. For a vehicle that is not in the list, choose "A vehicle that is not in GoldenHour".
4. Now you see what GoldenHour would have done. If it was different, choose the reason that fits best. **Being different is not a mistake.** Your reasons are the most useful result.
5. Record the hospital as soon as you know it, before the ambulance leaves the patient.
6. If the plan changes: "The ambulance has changed" or "The hospital has changed".
7. No time to enter a call? Later, open **Note a call that was not entered**.
8. At the start of a shift: tick the crews on duty.

Practise: one normal call, one with a different ambulance, one with a vehicle that is not in the list, one cancelled call, one with the server switched off (paper form).

**Do not change your decision because of the suggestion.** If you ever did, tell the person who leads the pilot. That is a reason to stop.

## Crew (about 5 minutes)

- The vehicle has a tracker. It shows where the vehicle is, also between calls.
- You need no phone and no login. GoldenHour never tells you anything. If someone says "GoldenHour says so", ask the dispatcher.
- Tell the dispatcher if the tracker was unplugged.

## Hospital staff (about 5 minutes)

- You hear of patients in your usual way. The GoldenHour page does not show them.
- At the first login you connect an app on your phone, such as Google Authenticator. Later you type its code after the password.
- Phone lost? Call the admin, who resets this step.
- Report free beds on that page if you can. An old number counts as unknown.

## Admin and person on call (about 1 hour)

1. Read [INCIDENT_RESPONSE.md](INCIDENT_RESPONSE.md) and fill in the names.
2. Make a login for each person, pair the trackers, and compare each number with the vehicle.
3. Make a backup and restore it into an empty database.
4. Switch the server off once on staging, and see that the alert arrives.
5. Each week: compare the calls with the hospital's register, read the activity log, and open the report under **Analytics**.
