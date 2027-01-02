# Deployment

How to put GoldenHour online, update it, go back and watch it. **Only the demo is online.** For a pilot nothing has been set up yet: no server, no paid
service and nobody on call. **GoldenHour is not ready for real ambulances**, see [PILOT_READINESS.md](PILOT_READINESS.md).

## 1. Three separate places

| | Demo (runs today) | Staging | Pilot |
|---|---|---|---|
| For | Visitors | Trying a new version | The hospital |
| `FLEET_MODE` | `simulation` | `real`, with made-up patients only | `real` |
| `SHADOW_MODE` | Not used | `on` (happens by itself) | `on` (happens by itself) |
| Database, `JWT_SECRET`, `BACKUP_PASSWORD`, logins, alert address | Own | Own | Own |
| Website | Vercel project of today | Own project | Own project |

Use a separate database **cluster and user** for the pilot, not only another name, so that the demo's password cannot open it.

The first start marks a database as `real` or `simulation`. A server of the other kind then refuses to start. A real server also refuses an unmarked
database with simulated ambulances or calls.

1. Create the database, and a server with its own settings (all names are in `backend/.env.example`). Health check path: `/api/alive`.
2. Run `npm run seed`, `npm run load:predictions`, then start. The seed adds the made-up ambulances of the demo as "not confirmed". Remove them in **Fleet** and add the real ones.
3. Build the website with `VITE_BACKEND_URL`, `VITE_TILE_URL` and `VITE_TILE_CREDIT`.
4. Make a backup and restore it once **before** the first day.

## 2. Backup and restore

How, how often, and what can be lost: [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md). Do it once before the first day.

## 3. New version and way back

1. Try it on staging. All tests on GitHub are green.
2. Make a backup.
3. If the server says that the database is older, stop it, run `npm run migrate` to see the changes, then `npm run migrate -- --yes`.
4. Deploy at a quiet time, with no open call. The open calls continue after a restart, but phones have to share their place again.
5. Look at `/api/health`, log in, look at the map.

**Back:** choose the last good version in Render (Rollback) and in Vercel (Instant Rollback). If a migration ran, the older version refuses the database. Then restore the
backup from step 2 into a new database. What happened after it is lost there, so copy it from paper.

There are two migrations today. The first one gives the database a number. The second one writes the default area into every record without one and makes the unique indexes
per area. Both delete no record, and can run twice.

If OpenStreetMap refuses the server, log in as an admin and open **Manage**. Your browser then builds the waiting maps. Or run `npm run build:areas` on your computer, see
[MULTI_AREA.md](MULTI_AREA.md#if-the-server-cannot-download).

Maps of hospitals from an older version need no command. The server builds them again in the background after the start, see [MULTI_AREA.md](MULTI_AREA.md#maps-from-an-older-version).

## 4. When something is wrong

| What you see | What to do |
|---|---|
| "Calls are not being saved" | **Use the paper process** until the message is gone. Do not restart the server: that loses what is not saved |
| Everything else in the pilot | [INCIDENT_RESPONSE.md](INCIDENT_RESPONSE.md), also for the people at the hospital |
| Alert "The database does not answer" | Look at the status of the database provider. Do not restart the server |
| The server is gone | Paper process. Render starts it again. If it does not come back, go back to the last version |
| "The database belongs to ..." at the start | `MONGODB_URI` or `MONGODB_DB` points to the wrong place. Do not change the mark |

An alert is repeated every 10 minutes with real ambulances while the problem lasts. Somebody must be named for each hour, day and night. **Nobody is named yet.**

## 5. Load test

The numbers and how to repeat them are in [TESTING.md](TESTING.md#load-test). Run it on the rented server before the first day.

## 6. Proposed targets

Proposals for you and the hospital. None has been measured in real use.

| | Shadow pilot | Before real dispatch |
|---|---|---|
| Server reachable | 99.5% of a month (about 3.6 hours missing) | 99.9% (about 43 minutes), needs a standby |
| Call saved to ambulance suggested, 99% | 2 seconds | 2 seconds |
| Age of a place on the map, 99% | 10 seconds with network | 10 seconds with network |
| Problem noticed by a person | 15 minutes | 5 minutes, day and night |
| Working again after a fault | 4 hours | 5 minutes |
| Data lost at most when the database is destroyed | 24 hours (one backup a day) | 1 minute, needs a database with continuous backup |

## 7. What it would cost

US dollars a month, without tax, from the providers' own pages on 2026-12-31. **Nothing was ordered.** Prices for a server or database in India were not shown there.

| | Smallest that fits | Stronger |
|---|---|---|
| Server that never sleeps | [Render](https://render.com/pricing) 0.5 processor, 512 MB: $7 | 1 processor, 2 GB: $25 |
| Database | [MongoDB Atlas](https://www.mongodb.com/pricing) Flex: up to $30, [8 daily copies](https://www.mongodb.com/docs/atlas/backup/cloud-backup/flex-cluster-backup/). MongoDB describes it for development and testing | Dedicated: from $56.94 |
| Map pictures | [Stadia Maps](https://stadiamaps.com/pricing/) Starter: $20 | [MapTiler](https://www.maptiler.com/cloud/pricing/) Flex: $30 and more with use |
| Check every minute from outside | [UptimeRobot](https://uptimerobot.com/pricing/) Solo: $9 to $10. SMS and calls cost extra | Team: $35 to $41, checks every 30 seconds |
| **Together** | **up to about $67** | **from about $147** |

Not included: staging, the website (check if Vercel's free plan allows this use), SMS to drivers, and the person on call. OpenStreetMap's own tiles are free, but
[their rules](https://operations.osmfoundation.org/policies/tiles/) promise nothing and say that commercial services may lose access at any time.

My suggestion: the smallest server for the shadow pilot after the load test has passed on it, the dedicated database as soon as real patients are entered, and
a service that calls the person on duty.

## 8. A second server

Not needed for the shadow pilot. Before real dispatch it is.

**How it works.** Both servers use one database. One holds a lease of 15 seconds, renews it every 3 and decides. The other one waits and refuses every request
with `STANDBY`. A leader that cannot renew stops deciding 3 seconds **before** its lease ends, so two never decide at once. Each lease has a higher number than the
one before, and calls are saved only with the newest number. An old server that wakes up cannot overwrite them.

**Setting it up**

1. Two servers with the same version and the same settings, above all `JWT_SECRET`, the database and `STANDBY=on`.
2. Either a load balancer that asks `/api/ready`, or `VITE_BACKEND_URL` and `VITE_STANDBY_URL` for the website. The address of the trackers can only be one, so trackers need the load balancer.
3. Try it before the first day and after each new version: play a made-up call, stop the leader, watch the call go on.

**What was seen.** On one computer with a real MongoDB, the standby led 16 seconds after the leader was killed in the middle of a trip, with the same crew, answer and call.

**What is left**

- **It was never tried on two rented servers.**
- During those seconds nobody can enter or change a call: paper process. Phones share their place again by themselves, but a driver may have to tap once.
- The database is still only one. If it does not answer for about 12 seconds, the leader stops too. Without a standby the server would go on from memory.
- Settings such as who is on duty are guarded by the lease, but not by its number like calls are.
- It costs a second server, see above, and perhaps a load balancer.

## 9. Settings

`npm run setup:env` in `backend` creates the file `backend/.env` with random secrets. It is never in Git. On Render the same names are set under Environment.
A server with a wrong setting stops at once and says which one.

| Setting in `backend/.env` | Needed | Meaning |
|---|---|---|
| `MONGODB_URI` | Yes | Address of the database, with its password |
| `JWT_SECRET` | Yes, at least 32 characters | Signs logins. `npm run setup:env` makes one |
| `MONGODB_DB` | No, `goldenhour` | Name of the database |
| `HOST`, `PORT` | No, `127.0.0.1` and `4000` | Where the server listens. On Render it accepts visitors from outside by itself |
| `ALLOWED_ORIGINS` | When online | Websites that may use the server, separated by commas |
| `SIM_SPEED` | No, `1` | Speed at the start: 1, 5 or 10 |
| `FLEET_MODE` | No, `simulation` | `real`: no simulated ambulances. Only those on duty with a real location count. Real time, no signals, every arrival time is an estimate, and nobody can pause or speed up time |
| `SHADOW_MODE` | No, `on` with `FLEET_MODE=real` | `on`: GoldenHour only watches real ambulances. People dispatch as usual and record what they decided, see [SHADOW_PILOT.md](SHADOW_PILOT.md). `off`: it sends them itself, which was never proven safe |
| `MAX_AREA_RADIUS_KM` | No, `5` | The largest service area that a hospital can choose when it registers, in km around it. Only in the simulation, see [MULTI_AREA.md](MULTI_AREA.md) |
| `MAX_LIVE_AREAS` | No, `6` | How many areas may run at the same time, with the built-in one. Protects the memory of the server |
| `AREA_MARGIN_KM` | No, `1` | How far outside the service area the road map goes, from 0 to 3 km, because the fastest way can lead just outside. Nobody is fetched there. A map that is built already keeps its margin |
| `MAX_LIVE_ROADS` | No, `65000` | How many roads the areas of hospitals that run at the same time may have together, about 100 MB. That is two areas of 5 km in a dense city, or four of 3 km. More needs a larger server |
| `AREA_IDLE_MINUTES` | No, `10` | An area without visitors and without an open call stops after this time, and starts again when somebody needs it |
| `OVERPASS_URL` | No | An own or paid Overpass server for the maps of hospitals, as a complete `https` address. Asked before the public ones. Treat it as a secret if it contains a key: it never gets to the website or the log |
| `SERVICE_AREA` | No, the whole road map | `south,west,north,east`: where drivers can share their place while they are free. On a trip they are followed everywhere |
| `AMBULANCE_SHARING` | No, `all` | Only with `FLEET_MODE=real`. `own`: an ambulance serves only the patients of its own hospital, unless a dispatcher decides otherwise |
| `ALERT_WEBHOOK_URL` | No | Where the server sends problems: a webhook of Slack, Discord or Google Chat, or an ntfy topic. Keep it secret. `npm run test:alert` tries it |
| `BACKUP_PASSWORD`, `BACKUP_FOLDER`, `BACKUP_KEEP_DAYS` | For `npm run backup` | Password of at least 12 characters, folder (`backups`) and days until own files are deleted (`30`) |
| `TRACKER_SECRET` | No | Only with `FLEET_MODE=real`: lets GPS trackers in vehicles send places, see [LOCATION_SOURCE.md](LOCATION_SOURCE.md) |
| `PUSH_PRIVATE_KEY` | No | Only for sending real crews: rings a locked phone. `npm run make:push-key` makes it |
| `SMS_PROVIDER` | No | If a crew does not answer. Only `fake` exists: it writes into the log and reaches nobody |
| `DISPATCH_PHONE` | No | The number that a driver calls with one tap |
| `STANDBY` | No, `off` | `on`: a second server waits and takes over, see [DEPLOYMENT.md](DEPLOYMENT.md#8-a-second-server) |
| `PATIENT_DATA_DAYS` | No, `30` | Only with `FLEET_MODE=real`: days until the exact place of a patient is deleted from a closed call |
| `SEED_ADMIN_PASSWORD`, `SEED_DISPATCHER_PASSWORD`, `SEED_DRIVER_PASSWORD` | For `npm run seed` | First passwords. `npm run setup:env` makes them |

For the tests in a browser: `E2E_MONGODB_URI`, see [TESTING.md](TESTING.md). For the website:

| Where | Setting | Value |
|---|---|---|
| Vercel | `VITE_BACKEND_URL` | The Render address, such as `https://example.onrender.com` |
| Vercel (optional) | `VITE_STANDBY_URL` | The address of a second server. The page changes to it when the first one does not answer |
| Vercel (optional) | `VITE_TILE_URL`, `VITE_TILE_CREDIT` | Another provider for the map pictures, such as `https://tiles.example.com/{z}/{x}/{y}.png?key=...`, and its name. The key is visible to visitors, so limit it to your address |
| Vercel (optional) | `SITE_URL` | Your own domain, for link previews. Without it, the project's Vercel address is used |

## 10. Monitoring and alerts

| Who notices | What | How you hear about it |
|---|---|---|
| The server, every 30 seconds | Database down, calls not saved, many failed requests, 30 failed logins in 5 minutes, a crash, calls that a restart ended. With `FLEET_MODE=real` also a call waiting more than 5 minutes, a lost ambulance on a trip, a patient without a hospital, a refusal during the drive, a call without an ambulance of its own hospital, a critical patient with a basic ambulance, and no backup for 26 hours | In its log as `ALERT`, and in your chat if `ALERT_WEBHOOK_URL` is set |
| GitHub, about every 15 minutes ([uptime.yml](../.github/workflows/uptime.yml)) | The server or the website is gone, or `/api/health` reports a problem | An email from GitHub to whoever last changed the schedule |
| The pages of users | Errors in the browser | In the server log as `PAGE ERROR` |

Alerts contain no patients, places or names. A failed request shows an error code that you can search for in the server log.
GitHub stops scheduled checks in a public repository after 60 days without a change. For real use this is not enough: use a paid
monitoring service with checks every minute and someone on call.

Vercel reads `VITE_BACKEND_URL` while building, so deploy again after changing it. MongoDB Atlas must
allow connections from Render under **Network Access**.

**The log.** Each change, each failure and each answer slower than a second is one line of JSON with `at`, `level`, `event`, `id`, `route`, `status` and `ms`. The `id` is
also in the answer (`X-Request-Id`) and in the message of an error. Search for these words in `event`: `REQUEST FAILED`, `SERVER STOPPED`, `ENGINE STOPPED`, `CALL STOPPED`,
`RACE STOPPED`, `ALERT`, `PAGE ERROR`. Addresses are left out, because a link can hold a secret code. Messages at the start and some rare problems are still plain text.

## 11. The demo on Vercel and Render

The frontend can run on Vercel and the backend on Render. The browser then talks to Render directly.

| Where | Setting | Value |
|---|---|---|
| Render | Root directory, build, start | `backend`, `npm install`, `npm start` |
| Render | `MONGODB_URI`, `JWT_SECRET` | The same values as in `backend/.env` |
| Render | `ALLOWED_ORIGINS` | The Vercel address, such as `https://example.vercel.app` |
| Render | Health check path | `/api/alive` |
| Vercel | Root directory | `frontend` |
| Vercel | `VITE_BACKEND_URL` | The Render address, such as `https://example.onrender.com` |

On Render, use `/api/alive` as the health check. **Not** `/api/health`: that one answers 503 when the database is out of reach, and a
restart would then lose the calls that are not saved yet.

A server for real ambulances needs its own places: see section 1.

**Going back** works as in section 3. GitHub runs all tests on each push, but Vercel and Render do not wait for them. In Render, "After CI Checks Pass" under Auto-Deploy
makes it wait. **That is not switched on as far as this project knows.**
