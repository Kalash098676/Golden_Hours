# When something goes wrong

Short steps for the shadow pilot. **Patients come first: dispatch as usual, always.** GoldenHour only watches, so nobody has to repair it during a call.
These steps were never practised with a hospital.

| Fill in before the first day | Name and number |
|---|---|
| On call for GoldenHour, day | not named yet |
| On call for GoldenHour, night | not named yet |
| Leads the pilot at the hospital | not named yet |
| Tracker company | not named yet |

## The server is down

*The page does not load, says "offline", or an alert came.*

1. **Dispatcher:** go on as usual. Write calls on the [paper form](#paper-form). Tell the person on call.
2. **On call:** open `/api/health` of the server.
   - No answer: look at the page of the host. Is it starting again? If the last version is the cause, go back to the one before, see [DEPLOYMENT.md](DEPLOYMENT.md).
   - `database: unavailable`: look at the page of the database provider. **Do not restart the server**, that loses what is not saved.
   - `calls: not saved`: the same. Paper until it says `saved`.
3. **When it works again:** look at "Ended without confirmation" on the live map. Open calls go on by themselves.
4. Enter the paper calls as **Note a call that was not entered**, reason "GoldenHour did not work". Do not enter them as new calls: the times would be wrong.
5. Write down when it began, when somebody noticed, and when it ended.

## A tracker is silent, or a phone is lost

*The ambulance says "no location".*

1. **Dispatcher:** go on as usual, by radio or phone. Record the trip. It counts as a gap.
2. After the trip, ask the crew: is the tracker plugged in, does its light work?
3. **On call:** look under **Manage > Ambulances** when it was last heard, and why its places were not used.
4. Silent for a day: call the tracker company, and take the crew off duty in GoldenHour so that it is not suggested.

**A phone with the login codes of a dispatcher, an admin or a hospital is lost:** make sure on the phone or in person who is asking. Then an admin opens **Manage > Users** and resets the second step. That ends the logins of this person.
If the only admin lost it, run `npm run reset:two-factor` in `backend`.

## A crew does not answer

*Only when GoldenHour sends ambulances itself, not in the shadow pilot.*

1. **Dispatcher:** phone the crew as soon as the call says "has not answered". If they go, press **The crew said yes on the phone**. If not, choose another ambulance.
2. "No crew has taken this call": choose yourself, now, and phone.
3. Afterwards, ask why: phone silent, page closed, messages not turned on?

## The location is wrong

*An ambulance is shown where it is not, or a patient's pin is wrong.*

1. **Dispatcher:** trust the crew and the caller, never the map.
2. Wrong ambulance: probably the tracker belongs to another vehicle. **On call:** compare the numbers, and pair them again when both are free.
3. Wrong pin: cancel the call here with "Reported twice", and enter it again. That changes nothing for the real ambulance.
4. A trip that does not end: close it by hand with a reason. It is then not measured.
5. If a suggestion was different because of this, choose the reason "GoldenHour had wrong data".

## Somebody guesses passwords

*An alert says that many logins fail.*

1. Look at **Manage > Activity**: which usernames?
2. One real person who forgot the password: give a new one. Many names, or one again and again: an attack. The limits hold it back.
3. If a guess could have worked, disable that login, and go on with the next section.

## Data was seen by the wrong person

1. Disable the login under **Manage > Users**. That ends it at once.
2. Do not delete anything. Save the activity log.
3. Call the person who leads the pilot and the lawyer **the same day**. There can be a duty to report it **[for a lawyer to confirm]**.

## Paper form

Print it, and keep 20 at the desk. It holds no name and no phone number. Those stay in the hospital's own register.

| Call number in the register | Came in at | Ambulance | Left at | At the patient | Hospital | At the hospital |
|---|---|---|---|---|---|---|
| | | | | | | |
| | | | | | | |
| | | | | | | |
