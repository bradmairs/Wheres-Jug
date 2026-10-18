# Where's Jug? 🧟

A dark, Zombies-themed high-score leaderboard for every **Call of Duty: Black Ops** and **Black Ops II** Zombies map.

## Features

- **All 20 maps.** Black Ops: Kino der Toten, "Five", Dead Ops Arcade, Ascension, Call of the Dead, Shangri-La, Moon,
  Nacht der Untoten, Verrückt, Shi No Numa, Der Riese. Black Ops II: TranZit, Bus Depot, Town, Farm, Nuketown Zombies,
  Die Rise, Mob of the Dead, Buried, Origins. Each map has its own banner art. Admins can swap any banner for a real
  screenshot.
- **Solo and co-op leaderboards** for each map, with 2-, 3- and 4-player filters, a platform filter, a best-run-per-survivor
  toggle and CSV export. Runs are ranked by round, then faster game time, then points. Dead Ops Arcade is ranked by score.
- **Detailed runs:** round, points, kills, downs, game time, platform, date, teammates, Easter egg completion, a proof
  link (YouTube links embed) or screenshot upload, and notes.
- **Linked teammates.** Co-op runs appear on every registered teammate's profile and count toward their records.
- **Logins managed by an admin.** On first launch you create the admin account. The admin then creates logins, resets
  passwords, promotes or demotes admins, and disables or deletes accounts. Players can log and edit their own runs.
- **Verification.** Admins can mark runs as verified. When a player edits their own run, it loses its verified badge.
- **Survivor profiles** with stats, a personal best for each map, run history and 17 achievements (Round 30 Club,
  Centurion, Lone Wolf, Grand Scheme, Pack-a-Punched…). Each survivor picks a Perk-a-Cola badge.
- **Hall of Fame:** highest round ever, the players holding the most records, overall totals and a recent-activity feed.
- **Head to Head:** compare two survivors' personal bests map by map.
- **Mystery Box:** spin for a random map plus a challenge rule. Watch out for the teddy bear.
- **Admin settings:** site name, a message-of-the-day banner, private mode (members only) and a JSON backup download.

## Running it

Requires **Node.js 22.13+**. The app uses Node's built-in SQLite, so nothing needs compiling.

```bash
npm install
npm start            # http://localhost:3000
```

Open the site and create the admin account. Then go to **Admin → Survivors & logins** to add everyone else.

| Env var         | Default  | Purpose                                                         |
| --------------- | -------- | --------------------------------------------------------------- |
| `PORT`          | `3000`   | HTTP port                                                       |
| `DATA_DIR`      | `./data` | Where the SQLite database and uploaded images are stored        |
| `COOKIE_SECURE` | `false`  | Set `true` when serving over HTTPS so login cookies are Secure  |

### Docker Compose

```bash
docker compose up -d --build   # http://localhost:3000
```

`docker-compose.yml` bind-mounts `./data` (inside the app directory) into the container. The database and every uploaded
image live there, next to the code, so they survive rebuilds and are easy to back up. Change the left side of
`"3000:3000"` to use a different port.

### Backups

All data lives in `DATA_DIR` (`./data` by default, with or without Docker): `wheres-jug.db` plus the `uploads/` folder. To back up, copy that folder while the server
is stopped. **Admin → Settings & backup** also offers a JSON export.

## Versions

The version lives in `VERSION` (currently shown in the site footer). Every pull request bumps it with
`scripts/bump-version.sh patch` (+0.01, fixes) or `scripts/bump-version.sh minor` (+0.1, features), and merging to `main`
tags and publishes the GitHub release. See [docs/releases.md](docs/releases.md).

## Development

```bash
npm run dev                          # restarts on file changes
npm test                             # API tests (node:test)
node scripts/generate-map-art.mjs    # regenerate the built-in map banners
```

- `server/`: Express API (`app.js`), map catalogue (`maps.js`), achievements, auth helpers, database schema.
- `public/`: the front end, written in plain ES modules with no build step. The views are in `public/js/views/`.

Fan-made and not affiliated with Activision or Treyarch. The built-in map banners are original illustrations.
