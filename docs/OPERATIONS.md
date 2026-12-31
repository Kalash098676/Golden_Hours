# Running a pilot server

How to set up, save, restore, update and watch a server for a shadow pilot. **Nothing here has been set up yet**: no pilot server, no paid service and
nobody on call. **GoldenHour is not ready for real ambulances**, see [PILOT_READINESS.md](PILOT_READINESS.md).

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

```powershell
cd backend
npm run backup                             # one encrypted file in BACKUP_FOLDER
npm run backup -- --check <file>           # reads a file completely, needs no database
npm run restore -- <file> <new database>   # only into an empty database, never into the one in use
```

- Without `BACKUP_PASSWORD` a file cannot be opened. Keep the password in a second place, not beside the files.
- Files older than `BACKUP_KEEP_DAYS` (30) are deleted by the next backup. Copies that you move elsewhere are not.
- Nothing starts a backup by itself. Use a scheduled task on a computer that is on, and look at it: a backup that nobody checks is a hope.
- The script reads one collection after the other while the server runs. A call that changes in that minute can be a little older or newer in the file.
- **To go back:** restore into a new name, set `MONGODB_DB` to it, restart the server. The old database stays untouched.
- **After a restore, deleted places of patients are back.** The server deletes the old ones again within the hour. Places that an admin deleted by hand are in the activity
  log of the *old* database: delete them again.

Once a month: restore the newest file into a new database, count the calls, delete that database, write down the date and how long it took.

## 3. New version and way back

1. Try it on staging. All tests on GitHub are green.
2. Make a backup.
3. If the server says that the database is older, stop it, run `npm run migrate` to see the changes, then `npm run migrate -- --yes`.
4. Deploy at a quiet time, with no open call. The open calls continue after a restart, but phones have to share their place again.
5. Look at `/api/health`, log in, look at the map.

**Back:** choose the last good version in Render (Rollback) and in Vercel (Instant Rollback). If a migration ran, the older version refuses the database. Then restore the
backup from step 2 into a new database. What happened after it is lost there, so copy it from paper.

There is only one migration today, and it changes nothing. It gives the database a number.

## 4. When something is wrong

| What you see | What to do |
|---|---|
| "Calls are not being saved" | **Use the paper process** until the message is gone. Do not restart the server: that loses what is not saved |
| Everything else in the pilot | [RUNBOOKS.md](RUNBOOKS.md), also for the people at the hospital |
| Alert "The database does not answer" | Look at the status of the database provider. Do not restart the server |
| The server is gone | Paper process. Render starts it again. If it does not come back, go back to the last version |
| "The database belongs to ..." at the start | `MONGODB_URI` or `MONGODB_DB` points to the wrong place. Do not change the mark |

An alert is repeated every 10 minutes with real ambulances while the problem lasts. Somebody must be named for each hour, day and night. **Nobody is named yet.**

## 5. Load test

`npm run test:load` in `backend` plays 100 phones and 20 dispatchers against the real server code, with storage in memory. The size of the pilot is not decided. This is ten
times a pilot of **10 ambulances, which is an assumption**. 50 calls is the most the server allows at once. Each call was sent twice.

| | 50 ms per save | 1 second per save |
|---|---|---|
| Place of a phone answered, median / 99% | 9 / 38 ms | 7 / 50 ms |
| Ambulance chosen after, median / longest | 30 / 120 ms | 54 / 115 ms |
| New call answered, median / longest | 123 / 186 ms | 3.0 / 3.1 s, marked as "not saved" |
| Between two updates of the map, 99% | 252 ms | 262 ms |
| Calls lost or doubled | 0 of 50 | 0 of 50, but 30 were still waiting to be saved at the end |
| Server | 33% of one processor, 115 MB | 33%, 116 MB |

One run each of 25 and 20 seconds, on a laptop, with phones on the same computer that hardly moved. **It was not run on a rented server.** The smallest paid one has half a processor, probably
slower than this laptop's, so 100 ambulances may be too much for it. Run the test there first.

It found one real fault: 600 requests a minute were allowed for each network address, and a phone sends 30. So 20 phones behind one address
would have locked each other out. Now each login behind an address has its own limit.

| Trouble | Test in `backend/test` |
|---|---|
| Database down, then back | `degradedMode`, `recorder` |
| Restart during a trip | `realTime`, `restore` |
| Clock set back, stall | `realTime`. A clock set *forward* is not noticed |
| Same message twice, or in the wrong order | `duplicateCall`, `gpsQuality` |
| Phone without network | `gpsQuality`, `offlineSteps`, and `stepQueue` in `frontend/test` |
| The leading server is killed during a trip | `failover`, on a real MongoDB |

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
