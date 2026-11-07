# Where's Jug? 🧟

A dark, Zombies-themed high-score leaderboard for every **Call of Duty: Black Ops** and **Black Ops II** Zombies map.

## Features

- **All 20 maps.** Black Ops: Kino der Toten, "Five", Dead Ops Arcade, Ascension, Call of the Dead, Shangri-La, Moon,
  Nacht der Untoten, Verrückt, Shi No Numa, Der Riese. Black Ops II: TranZit, Bus Depot, Town, Farm, Nuketown Zombies,
  Die Rise, Mob of the Dead, Buried, Origins. Each map has its own banner art. Admins can swap any banner for a real
  screenshot.
- **Solo and co-op leaderboards** for each map, with 2-, 3- and 4-player filters, a platform filter, a best-run-per-survivor
  toggle and CSV export. Runs are ranked by round; ties go to points (older runs that
  recorded a game time break ties on the faster time first). Dead Ops Arcade is ranked by score.
- **Detailed runs:** round, points, kills, downs, platform, date, teammates (each with optional kills, points and downs),
  Easter egg completion, a proof screenshot, and notes.
- **Fill from a screenshot:** upload a photo of the game-over scoreboard and a vision model in your own Ollama server reads the
  round and each player's points, kills and downs. Survivors are matched by their **PSN username** (set on the Account page).
- **Linked teammates.** Co-op runs appear on every registered teammate's profile and count toward their records.
- **Logins managed by an admin.** On first launch you create the admin account. The admin then creates logins, resets
  passwords, promotes or demotes admins, and disables or deletes accounts. Players can log and edit their own runs.
- **Verification.** Admins can mark runs as verified. When a player edits their own run, it loses its verified badge.
- **Survivor profiles** with stats, a personal best for each map, run history and 17 achievements (Round 30 Club,
  Centurion, Lone Wolf, Grand Scheme, Pack-a-Punched…). Each survivor picks a Perk-a-Cola badge.
- **Hall of Fame:** highest round ever, the players holding the most records, overall totals and a recent-activity feed.
- **Head to Head:** compare two survivors' personal bests map by map.
- **Mystery Box:** spin for a random map plus a challenge rule. Watch out for the teddy bear.
- **Progress charts:** each profile charts a player's results over time on any map, with a personal-best line.
- **Comments and reactions** on runs. Squad members can **request verification**, and the Admin menu shows how many requests are waiting.
- **Monthly and seasonal boards:** filter any map's leaderboard to a month or a season (calendar quarter). The home page shows this month's top runs.
- **Invite links:** admins send a one-time link and the new survivor picks their own username and password.
- **Admin settings:** site name, a message-of-the-day banner, private mode (members only), an **activity log**, and **backups**: daily automatic copies, on-demand backups, download and restore.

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
| `AUTO_BACKUPS`  | `true`   | Set `false` to turn off the daily automatic database backup     |
| `OLLAMA_URL`    | (none)   | First-run default Ollama address for reading screenshots        |
| `OLLAMA_MODEL`  | `qwen2.5vl:7b` | First-run default vision model                            |

### Docker Compose

```bash
docker compose up -d --build   # http://localhost:3000
```

`docker-compose.yml` bind-mounts `./data` (inside the app directory) into the container. The database and every uploaded
image live there, next to the code, so they survive rebuilds and are easy to back up. Change the left side of
`"3000:3000"` to use a different port.

### Reading screenshots with Ollama

"Fill from a game-over screenshot" sends the photo to a vision model running in **your own** [Ollama](https://ollama.com)
server. It goes nowhere else.

**With Docker Compose**, the optional `ollama` service is included:

```bash
docker compose --profile ai up -d                          # starts the app and Ollama
docker compose exec ollama ollama pull qwen2.5vl:7b        # one-time download of the model (~6 GB)
```

Models are stored in `./ollama`. In **Admin → Settings → Read game-over screenshots**, the address defaults to
`http://ollama:11434`. Press **Test connection** to check that the model is ready. To use an Ollama that's already running
on the same computer, set the address to `http://host.docker.internal:11434` instead. For an Ollama on another machine
(for example one with a GPU), use that machine's address.

The model needs about 8 GB of memory. On a CPU, a read takes about a minute; with a GPU it takes a few seconds.
`qwen2.5vl:3b` is lighter but less accurate. Any Ollama vision model works, such as `gemma3:12b`, `llama3.2-vision` or a thinking model like `qwen3.5` (thinking is turned off for reads).
Always check the numbers it fills in before submitting.

### Backups

All data lives in `DATA_DIR` (`./data` by default, with or without Docker):
- `wheres-jug.db` is the database.
- `uploads/` holds proof screenshots and custom map banners.
- `backups/` holds database backups. One is made automatically each day (the last 14 are kept). Admins can also make one on
  demand from **Admin → Settings & backup**, where every backup can be downloaded or restored. A safety copy is saved
  before each restore.

Backups cover the database only, so copy `uploads/` as well if you want screenshots kept. Copying the whole `data/`
folder while the server is stopped is a complete backup.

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
