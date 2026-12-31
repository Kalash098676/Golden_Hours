# Threat model

What could be attacked, by whom, and what stands in the way. Written for the planned shadow pilot, not checked by a security company.

**Worth protecting:** the right ambulance goes to the right place, the places of patients, the logins, and that the system is there.

| Who | What they could try | What stands in the way | Test | What is left |
|---|---|---|---|---|
| Stranger on the internet | Guess passwords | Limits per visitor and username. Real staff also need a code from an app | `security`, `twoFactor` | Drivers and hospital staff have no second step |
| | Flood the server | Limits on requests, sockets and sizes | `security` | A large attack needs protection from the host |
| | Read data without a login | Every route needs a login and a role | `access` | |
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
