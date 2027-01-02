# Security

Written for the planned shadow pilot. **Not checked by a security company**, and no claim that any law or standard is met.

## What protects the system

| Protection | How it works |
|---|---|
| Passwords | Salted `scrypt` hashes. A new password is shown once and never logged |
| Logins | Signed JWT for 8 hours. Logging out, disabling a login or resetting a password ends it on the server at once |
| Second login step | A code from an app. With `FLEET_MODE=real`, admins, dispatchers and hospital staff must use it. In the demo, an admin can turn it on under **Manage > Users** |
| One login per person | An admin adds dispatchers, hospital staff and other admins. With `FLEET_MODE=real`, the shared logins of the demo do not work |
| Places of real patients | Hidden until somebody asks, every look is written down, deleted after `PATIENT_DATA_DAYS`. See [PRIVACY.md](PRIVACY.md) |
| Areas | Each hospital works in its own area. The area is part of the signed login. What a browser sends counts only for an admin, who may switch |
| Booking links | Random codes, which travel in the body of a request and not in an address, because addresses end up in logs. A hospital can replace its link. The private link of a trip is kept only as a hash and ends with the trip |
| Roles | Checked on the server for every route and every WebSocket message. A test tries each route with each role |
| Guessing passwords | 10 failures per visitor and username, and 50 per visitor, in 15 minutes |
| Floods | 600 requests per visitor and minute, 50 open sockets per visitor, 60 messages per socket in 10 seconds, 20 kB per request, apart from the roads of a map. Bookings: 3 per visitor in 10 minutes, one open call per phone number, 10 open ones per area |
| Input | Only known fields with checked types and ranges, and places on the map |
| Uploaded roads | If OpenStreetMap refuses the server, the browser of an admin brings the roads of a map. Only an admin, only for a map that is needed, and only with the code of a loan. One at a time, at most 8 MB, and 50 MB unpacked. A thread with its own memory limit checks every entry and that every point is inside the box of the area. What does not fit is refused as a whole |
| Other websites | Only the addresses in `ALLOWED_ORIGINS` may use the API and the sockets |
| Browser | A content security policy lets pages run only their own scripts. Pages cannot be shown inside another website |
| Activity log | Logins and changes by admins, dispatchers and hospitals, under **Manage > Activity**. Kept for 180 days |
| Each push | GitHub looks for mistakes (ESLint), secrets in Git, and packages with known problems |

If an admin loses the phone with the codes, run
`npm run reset:two-factor -- admin` in `backend` and restart the server. After a new `JWT_SECRET`, everyone with a second step needs this.

The page policy is made in `frontend/vite.config.js` and the headers in `frontend/vercel.json` and
`backend/src/http/securityHeaders.js`. A page that should load something from a new address needs that address in the policy.

There are no file uploads. Logins travel in a header and not in a cookie, so another website cannot use them (CSRF). The database is asked only with checked values.

## Who may do what

The server decides, not the page. [API_DOCUMENTATION.md](API_DOCUMENTATION.md) names the role of each route, and a test compares it with the code.

| | Admin | Dispatcher | Hospital | Driver |
|---|---|---|---|---|
| See all calls, ambulances and beds | Yes | Yes, or only of one hospital | Only its own ambulances and patients | Only the own job |
| Add, change and cancel calls, choose ambulance and hospital | Yes | Yes | No | No |
| See the exact place of a real patient, or the phone number of a booking | On request, written down | On request, written down | No | During the own call |
| Delete the place of a patient early | Yes | No | No | No |
| Accept or decline a call, press the steps of a trip | No, but can enter a yes from the phone | Same as admin | No | Yes |
| Report beds, accept or refuse a patient | Beds | No | Yes | No |
| Add drivers | No | No | Its own | No |
| Approve hospitals, manage ambulances, trackers, equipment, logins and signals | Yes | No | Only add ambulances | No |
| Read the activity log | Yes | No | No | No |

In shadow mode drivers cannot log in, and hospitals see no patients.

## Threats

What could be attacked, by whom, and what stands in the way.

**Worth protecting:** the right ambulance goes to the right place, the places of patients, the logins, and that the system is there.

| Who | What they could try | What stands in the way | Test | What is left |
|---|---|---|---|---|
| Stranger on the internet | Guess passwords | Limits per visitor and username, an alert for 30 failures in 5 minutes. Real staff also need a code from an app | `security`, `twoFactor`, `watch` | Drivers have no second step. They see only their own job |
| | Flood the server | Limits on requests, sockets and sizes | `security` | A large attack needs protection from the host |
| | Read data without a login | Every route needs a login and a role | `access` | |
| | Send false bookings with a public link | The limits above. A new link stops the old one | `booking` | With many addresses somebody can still fill an area with 10 calls. It is a simulation, so no real ambulance is missing |
| | Follow or read the trip of another patient | Only with the random private link of that trip | `booking` | Whoever gets the link from the patient |
| A hospital, or somebody with its login | Read or change another hospital: a changed id, header or token, or live messages | Every route and message uses only the area of the login | `multiArea`, `twoCities` | |
| Someone with a stolen password | Log in as a dispatcher | The code from the app. An admin can end the login | `twoFactor` | A person can still be tricked into telling a code that is valid now |
| Someone with a stolen token or an open page | Use it later | It ends after 8 hours, at logout, or when an admin disables it | `logout` | Drivers can stay logged in for 7 days on their phone |
| Someone with a stolen driver phone | Follow the call, press wrong steps | Sees only the own ambulance and call. The hospital can end the login | `access` | Until somebody notices |
| | Make our server call other computers through a false message address | Only addresses of known browser makers | `crewAlerts` | |
| Curious or dishonest staff | Look up patients | The place is hidden, each look is written down, dispatchers can be limited to one hospital | `privacy`, `ownership` | Someone has to read the activity log |
| | Send false calls or change trips | One login per person, activity log | `accounts` | Found afterwards, not prevented |
| A bad admin | Everything | Each admin has an own login, and cannot change it | `accounts` | An admin can change other admins. Nobody else is told |
| Someone with a copy of the database | Read patients and passwords | Passwords are salted hashes, the keys for codes are encrypted, places are deleted | `twoFactor`, `privacy` | Places that are not deleted yet are readable. The host encrypts its disks |
| Someone with the server's settings | Make logins for anybody | Settings are not in Git, and a scan checks that | `findSecrets` | They are visible to everyone with access to the host |
| Harmful package | Run its own code | Few packages, fixed versions, a check for known problems on each push | GitHub `checks` | Unknown problems |
| Phone with false GPS | Pretend to be close | Jumps and inaccurate readings are ignored | `gpsQuality` | A careful fake is not noticed |

**Accidents** such as a full bed, a lost network or two servers are in the hazard table of [PILOT_READINESS.md](PILOT_READINESS.md).

## If something happens

1. Disable the login under **Manage > Users**. That ends its open pages at once.
2. If a setting may be known: change `JWT_SECRET`. Everybody has to log in again, and everybody needs `npm run reset:two-factor` and a new code.
3. Read **Manage > Activity** and write down what was seen, before entries expire after 180 days.
4. Tell the hospital. A lawyer has to say who else must be told, and how fast.
