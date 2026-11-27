# Working on Where's Jug?

Read [README.md](README.md) first. Where's Jug? follows the same versioning as the other apps (SirisOS, SirisLearn).

## Versions and shipping (Brad's standing instructions)

- **Bump the version in every pull request.** Versions are **Section.Feature.Fix** (e.g. 2.6.1), the same rule as SirisOS and SirisAI: `scripts/bump-version.sh fix` (+0.0.1) for a fix or minor change; `scripts/bump-version.sh feature` (+0.1.0) for a new feature or a bigger upgrade; `scripts/bump-version.sh section` (+1.0.0) only for a significant new section. Fill in the `docs/releases/<version>.md` it starts. If CI's version check says main has moved on, run `scripts/bump-version.sh rebase`. See [docs/releases.md](docs/releases.md).
- Merging a `VERSION` change tags `v<version>` and publishes the GitHub release by itself.
- **Merge and deploy automatically**: open the pull request, wait for CI to go green, merge it (squash) and deploy, without being asked. Never merge red.

## Checks before pushing

- `npm test` (API tests, node:test)
- After changing `scripts/generate-map-art.mjs`, rerun it and commit the regenerated `public/img/maps/*.svg`.

## Things to keep true

- All page output goes through the escaping `html` template in `public/js/ui.js`; only use `raw()` for markup built in code.
- Uploads are PNG/JPEG/WebP/GIF only (never SVG) and are served from `DATA_DIR/uploads`.
- Keep at least one active admin; the API refuses to demote, disable or delete the last one.
- All data lives in `DATA_DIR` (`./data`, bind-mounted by `docker-compose.yml`), including `backups/`.
- Leaderboard ranking exists twice: `RANK_ORDER` (SQL) and `compareScores` (JS) in `server/app.js`. Change them together; `test/v12.test.js` checks they agree.
- Schema changes are additive migrations in `server/db.js` (`ADD COLUMN`, `CREATE TABLE IF NOT EXISTS`), and backup restore copies only shared columns, so older backups still restore.
- Fonts are bundled in `public/fonts` (from @fontsource, licenses alongside). Don't add requests to external hosts.
- Screenshot reading lives in `server/scan.js` (Ollama call, JSON-schema reply, cleaning) and `server/psn.js` (fuzzy PSN matching). The model's reply is untrusted: it's cleaned to numbers and short names before use, and the form only pre-fills (the user always submits). Tests use a fake Ollama (`test/scan.test.js`), so CI never needs a model.
- The progress chart colours (`.chart-wrap` in `style.css`) were checked with the dataviz palette validator against the panel surface. Re-check them if you change them.

## Siris: record what you build (Brad's standing instruction)

Siris is Brad's second brain, the private repo `bradmairs/Siris-Second-Brain`, and his manual for rebuilding everything. When a session in this repo builds, changes, deploys or retires a feature, record it in Siris before finishing, without being asked:

- Follow `plugins/siris-brain/skills/learn/SKILL.md` in that repo. In a cloud session, attach it first (owner `bradmairs`, repo `Siris-Second-Brain`, push access). Always write through its engine (`tools/brain.py learn`), never by editing notes directly, then commit and push.
- Add to this app's note, **"Wheres-Jug"**, so it gets a dated update instead of a duplicate.
- Capture what changed and why, the version, how to deploy or update it, the settings that matter (names only), and lessons learned. Never write secrets.
- End your reply with one line, e.g. `🧠 Siris learned: [[Wheres-Jug]] (updated)`.
