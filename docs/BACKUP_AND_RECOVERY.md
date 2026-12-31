# Backup and recovery

**Today there is no schedule and no backup of the live demo.** The program can make and restore backups, and tests do both on a real MongoDB with made-up data. Somebody
has to start it, keep the files and try a restore.

## Making and restoring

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

## Proposed schedule for a pilot

| What | How often | Who |
|---|---|---|
| `npm run backup` on a computer that is on, by a scheduled task | Every day | Not named yet |
| Copy the newest file to a second place, without the password | Every day | Not named yet |
| Restore into a new database, count, delete, write down the time | Every month | Not named yet |

With `FLEET_MODE=real` the server sends an alert once a day if there was no backup in the last 26 hours, and **Manage > Overview** shows how old the last one is. It sees only
that a file was finished, not where it lies or whether it was moved away.

## What can be lost

| What happened | What is lost | What to do |
|---|---|---|
| The server restarts | Nothing that was saved. Open calls go on. Phones share their place again | Look at "Ended without confirmation" on the live map |
| The database does not answer | Nothing, as long as the server runs: it keeps calls and tries again. A restart in that time loses them | Paper process. **Do not restart** |
| The database is destroyed | Everything since the last backup, up to a day | Restore into a new database, enter the calls from paper |
| A wrong version is online | Nothing, if no migration ran | Go back, see [DEPLOYMENT.md](DEPLOYMENT.md#3-new-version-and-way-back) |
| The password of the backups is lost | **Every backup** | Nothing helps. Keep it in two places |

Steps for people during an outage are in [INCIDENT_RESPONSE.md](INCIDENT_RESPONSE.md).

## What was tested

`backup` and `realMongo` in `backend/test`: a complete copy comes back equal, a damaged file and a wrong password are refused, a database that is not empty is refused, and a
demo cannot start on a copy of real data. **Never tested:** a copy of the live demo, a large database, and how long a restore takes on a rented one.
