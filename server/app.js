import express from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase } from './db.js';
import {
  hashPassword, verifyPassword, sha256, newToken, parseCookies, createLimiter,
  SESSION_COOKIE, SESSION_TTL_MS,
} from './auth.js';
import { GAMES, MAPS, MAP_BY_ID, PLATFORMS, PERKS, PERK_IDS } from './maps.js';
import { computeAchievements, ACHIEVEMENTS } from './achievements.js';

const ROOT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
// The one app version (see docs/releases.md); bumped by scripts/bump-version.sh.
export const VERSION = fs.readFileSync(path.join(ROOT_DIR, 'VERSION'), 'utf8').trim();
const IMAGE_TYPES = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif' };
const DEFAULT_SETTINGS = {
  siteName: "Where's Jug?",
  motd: 'Welcome back, survivor. Grab Juggernog, hit the box, and go set a record.',
  publicView: 'true',
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const fail = (status, message) => {
  throw new HttpError(status, message);
};

export function createApp({ dataDir, secureCookies = false } = {}) {
  const db = openDatabase(dataDir);
  const uploadDir = path.join(dataDir, 'uploads');
  fs.mkdirSync(uploadDir, { recursive: true });

  const loginLimiter = createLimiter({ max: 10, windowMs: 15 * 60 * 1000 });

  const upload = multer({
    storage: multer.diskStorage({
      destination: uploadDir,
      filename: (_req, file, cb) => cb(null, crypto.randomBytes(12).toString('hex') + IMAGE_TYPES[file.mimetype]),
    }),
    limits: { fileSize: 8 * 1024 * 1024, files: 1 },
    fileFilter: (_req, file, cb) => {
      if (IMAGE_TYPES[file.mimetype]) cb(null, true);
      else cb(new HttpError(400, 'Images must be PNG, JPEG, WebP or GIF.'));
    },
  });

  // ------------------------------------------------------------ data helpers
  const getSetting = (key) =>
    db.prepare('SELECT value FROM settings WHERE key = ?').get(key)?.value ?? DEFAULT_SETTINGS[key];
  const setSetting = (key, value) =>
    db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run(key, String(value));

  const userCount = () => db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  const adminCount = () =>
    db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND disabled = 0").get().n;

  const publicUser = (u) => u && {
    id: u.id,
    username: u.username,
    displayName: u.display_name,
    perk: u.perk,
    role: u.role,
    disabled: !!u.disabled,
    createdAt: u.created_at,
  };

  const mapImage = (mapId) =>
    db.prepare('SELECT image FROM map_images WHERE map_id = ?').get(mapId)?.image ?? `/img/maps/${mapId}.svg`;

  const removeUpload = (ref) => {
    if (!ref || !ref.startsWith('/uploads/')) return;
    const file = path.join(uploadDir, path.basename(ref));
    fs.rm(file, { force: true }, () => {});
  };

  const usersById = () => new Map(db.prepare('SELECT * FROM users').all().map((u) => [u.id, u]));

  function serializeScore(row, users) {
    const player = users.get(row.user_id);
    const submitter = users.get(row.submitted_by);
    const stats = (o) => ({ kills: o.kills ?? null, points: o.points ?? null, downs: o.downs ?? null });
    const teammates = JSON.parse(row.teammates || '[]').map((t) => {
      const u = t.userId ? users.get(t.userId) : null;
      return u
        ? { userId: u.id, name: u.display_name, perk: u.perk, ...stats(t) }
        : { userId: null, name: t.name, ...stats(t) };
    });
    // A solo run's own numbers are the player's numbers.
    const playerStats = row.player_count === 1
      ? stats(row)
      : stats(JSON.parse(row.owner_stats || '{}'));
    return {
      id: row.id,
      mapId: row.map_id,
      playerCount: row.player_count,
      round: row.round,
      points: row.points,
      kills: row.kills,
      downs: row.downs,
      timeSeconds: row.time_seconds,
      platform: row.platform,
      teammates,
      easterEgg: !!row.easter_egg,
      proofUrl: row.proof_url,
      proofImage: row.proof_image,
      notes: row.notes,
      achievedOn: row.achieved_on,
      verified: !!row.verified,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      player: player ? { id: player.id, name: player.display_name, perk: player.perk, ...playerStats } : null,
      submittedBy: submitter ? { id: submitter.id, name: submitter.display_name } : null,
    };
  }

  const allScores = () => {
    const users = usersById();
    return db.prepare('SELECT * FROM scores ORDER BY created_at, id').all().map((r) => serializeScore(r, users));
  };

  // Ranking: round maps go by round, then faster game time, then points; arcade goes by points.
  const nullsLast = (v, dir) => (v == null ? (dir > 0 ? Infinity : -Infinity) : v);
  function compareScores(map) {
    return (a, b) => {
      if (map.rankBy === 'points') {
        return nullsLast(b.points, -1) - nullsLast(a.points, -1) || a.id - b.id;
      }
      return (b.round ?? 0) - (a.round ?? 0)
        || nullsLast(a.timeSeconds, 1) - nullsLast(b.timeSeconds, 1)
        || nullsLast(b.points, -1) - nullsLast(a.points, -1)
        || a.id - b.id;
    };
  }

  // Everyone who played in a run: the owner plus any teammates.
  const memberKeys = (s) => [
    `u${s.player?.id}`,
    ...s.teammates.map((t) => (t.userId ? `u${t.userId}` : `n${t.name.toLowerCase()}`)),
  ];
  const involvesUser = (s, userId) => s.player?.id === userId || s.teammates.some((t) => t.userId === userId);
  // A player's own kills in a run; falls back to the run total when per-member stats weren't entered.
  const personalKills = (s, userId) => {
    const member = s.player?.id === userId ? s.player : s.teammates.find((t) => t.userId === userId);
    return member?.kills ?? s.kills ?? 0;
  };

  function rankList(scores, map, { best }) {
    const sorted = [...scores].sort(compareScores(map));
    const seen = new Set();
    const out = [];
    for (const s of sorted) {
      if (best) {
        const key = `${s.playerCount}:${memberKeys(s).sort().join('|')}`;
        if (seen.has(key)) continue;
        seen.add(key);
      }
      out.push({ ...s, rank: out.length + 1 });
    }
    return out;
  }

  function mapRecords(scores) {
    const byMap = new Map(MAPS.map((m) => [m.id, []]));
    for (const s of scores) byMap.get(s.mapId)?.push(s);
    const result = {};
    for (const map of MAPS) {
      const list = byMap.get(map.id);
      const cmp = compareScores(map);
      const solo = list.filter((s) => s.playerCount === 1).sort(cmp)[0] ?? null;
      const coop = list.filter((s) => s.playerCount > 1).sort(cmp)[0] ?? null;
      result[map.id] = { runs: list.length, solo, coop };
    }
    return result;
  }

  // ----------------------------------------------------------- validation
  const str = (v, max, label) => {
    if (v == null) return null;
    const s = String(v).trim();
    if (!s) return null;
    if (s.length > max) fail(400, `${label} must be ${max} characters or fewer.`);
    return s;
  };
  const int = (v, label, { min = 0, max = 1e9, required = false } = {}) => {
    if (v == null || v === '') {
      if (required) fail(400, `${label} is required.`);
      return null;
    }
    const n = Number(String(v).replace(/[,\s]/g, ''));
    if (!Number.isInteger(n) || n < min || n > max) fail(400, `${label} must be a whole number from ${min} to ${max}.`);
    return n;
  };
  const bool = (v) => v === true || v === 'true' || v === '1' || v === 'on';

  function parseDuration(v) {
    if (v == null || v === '') return null;
    if (/^\d+$/.test(String(v))) return int(v, 'Game time', { max: 7 * 24 * 3600 });
    const parts = String(v).trim().split(':');
    if (parts.length < 2 || parts.length > 3 || parts.some((p) => !/^\d+$/.test(p))) {
      fail(400, 'Game time must look like 1:23:45 or 45:10.');
    }
    const nums = parts.map(Number);
    const [h, m, s] = nums.length === 3 ? nums : [0, ...nums];
    if (m > 59 || s > 59) fail(400, 'Game time minutes and seconds must be under 60.');
    return h * 3600 + m * 60 + s;
  }

  function validateUsername(v) {
    const s = String(v ?? '').trim();
    if (!/^[a-zA-Z0-9_.-]{3,24}$/.test(s)) fail(400, 'Usernames are 3–24 letters, numbers, dots, dashes or underscores.');
    return s;
  }
  function validatePassword(v) {
    const s = String(v ?? '');
    if (s.length < 6 || s.length > 200) fail(400, 'Passwords must be at least 6 characters.');
    return s;
  }
  const validateDisplayName = (v, fallback) => str(v, 32, 'Display name') ?? fallback;
  function validatePerk(v) {
    if (v == null || v === '') return null;
    if (!PERK_IDS.has(v)) fail(400, 'Unknown perk.');
    return v;
  }

  function validateScore(body, { me, existing }) {
    const mapId = body.mapId ?? existing?.map_id;
    const map = MAP_BY_ID.get(mapId);
    if (!map) fail(400, 'Pick a map.');

    let userId = existing?.user_id ?? me.id;
    if (body.userId != null && body.userId !== '') {
      const requested = int(body.userId, 'Player');
      if (requested !== userId && me.role !== 'admin') fail(403, 'Only admins can log runs for other players.');
      if (!db.prepare('SELECT 1 FROM users WHERE id = ?').get(requested)) fail(400, 'That player does not exist.');
      userId = requested;
    }

    const playerCount = int(body.playerCount, 'Players', { min: 1, max: 4, required: true });
    const round = int(body.round, 'Round', { min: 1, max: 1000, required: map.rankBy === 'round' });

    const memberStats = (o, who) => {
      const out = {};
      const kills = int(o?.kills, `${who} kills`);
      const points = int(o?.points, `${who} points`, { max: 2_000_000_000 });
      const downs = int(o?.downs, `${who} downs`, { max: 100000 });
      if (kills != null) out.kills = kills;
      if (points != null) out.points = points;
      if (downs != null) out.downs = downs;
      return out;
    };
    let ownerStats = {};
    if (playerCount > 1 && body.playerStats) {
      let raw;
      try {
        raw = typeof body.playerStats === 'string' ? JSON.parse(body.playerStats) : body.playerStats;
      } catch {
        fail(400, 'Player stats were not sent correctly.');
      }
      ownerStats = memberStats(raw, 'Your');
    }

    let teammates = [];
    if (playerCount > 1 && body.teammates) {
      let raw;
      try {
        raw = typeof body.teammates === 'string' ? JSON.parse(body.teammates) : body.teammates;
      } catch {
        fail(400, 'Teammates were not sent correctly.');
      }
      if (!Array.isArray(raw)) fail(400, 'Teammates were not sent correctly.');
      for (const t of raw) {
        if (t?.userId) {
          const id = int(t.userId, 'Teammate');
          if (id === userId) fail(400, 'You cannot be your own teammate.');
          if (!db.prepare('SELECT 1 FROM users WHERE id = ?').get(id)) fail(400, 'A teammate account no longer exists.');
          if (teammates.some((x) => x.userId === id)) fail(400, 'The same teammate was listed twice.');
          teammates.push({ userId: id, ...memberStats(t, 'Teammate') });
        } else {
          const name = str(t?.name, 32, 'Teammate name');
          if (name) teammates.push({ name, ...memberStats(t, name) });
        }
      }
      if (teammates.length > playerCount - 1) fail(400, `A ${playerCount}-player game has ${playerCount - 1} teammate(s) at most.`);
    }

    // Co-op totals left blank are filled in from whatever squad numbers were given.
    const squad = [ownerStats, ...teammates];
    const total = (key, given) => {
      if (given != null || playerCount === 1) return given;
      const values = squad.map((m) => m[key]).filter((v) => v != null);
      return values.length ? values.reduce((a, b) => a + b, 0) : null;
    };
    const points = total('points', int(body.points, 'Points', { max: 2_000_000_000 }));
    if (points == null && map.rankBy === 'points') fail(400, 'Points is required.');
    const kills = total('kills', int(body.kills, 'Kills'));
    const downs = total('downs', int(body.downs, 'Downs', { max: 100000 }));

    const platform = str(body.platform, 40, 'Platform');
    if (platform && !PLATFORMS.includes(platform)) fail(400, 'Unknown platform.');

    const proofUrl = str(body.proofUrl, 500, 'Proof link');
    if (proofUrl && !/^https?:\/\/\S+$/i.test(proofUrl)) fail(400, 'Proof link must start with http:// or https://');

    const achievedOn = str(body.achievedOn, 10, 'Date');
    if (achievedOn && (!/^\d{4}-\d{2}-\d{2}$/.test(achievedOn) || Number.isNaN(Date.parse(achievedOn)))) {
      fail(400, 'Date must be YYYY-MM-DD.');
    }

    return {
      map_id: map.id,
      user_id: userId,
      player_count: playerCount,
      round,
      points,
      kills,
      downs,
      owner_stats: JSON.stringify(ownerStats),
      time_seconds: parseDuration(body.time),
      platform,
      teammates: JSON.stringify(teammates),
      easter_egg: map.easterEgg && bool(body.easterEgg) ? 1 : 0,
      proof_url: proofUrl,
      notes: str(body.notes, 500, 'Notes'),
      achieved_on: achievedOn,
    };
  }

  // ------------------------------------------------------------- middleware
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback');

  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Referrer-Policy', 'same-origin');
    res.set('X-Frame-Options', 'DENY');
    next();
  });

  // Reject cross-site writes: browsers always send Origin / Sec-Fetch-Site on these.
  app.use((req, _res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const origin = req.get('origin');
    if (origin) {
      let host;
      try {
        host = new URL(origin).host;
      } catch {
        host = null;
      }
      if (host !== req.get('host')) return next(new HttpError(403, 'Cross-site request blocked.'));
    } else if (req.get('sec-fetch-site') === 'cross-site') {
      return next(new HttpError(403, 'Cross-site request blocked.'));
    }
    next();
  });

  app.use(express.json({ limit: '200kb' }));

  app.use((req, _res, next) => {
    req.user = null;
    const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
    if (token) {
      const row = db.prepare(`
        SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = ? AND s.expires_at > ? AND u.disabled = 0
      `).get(sha256(token), Date.now());
      if (row) req.user = row;
    }
    next();
  });

  const requireUser = (req, _res, next) => (req.user ? next() : next(new HttpError(401, 'Log in first.')));
  const requireAdmin = (req, _res, next) => {
    if (!req.user) return next(new HttpError(401, 'Log in first.'));
    if (req.user.role !== 'admin') return next(new HttpError(403, 'Admins only.'));
    next();
  };

  // Private mode: everything but login/setup/config needs an account.
  const OPEN_PATHS = new Set(['/config', '/login', '/logout', '/setup', '/me']);
  const privacyGate = (req, _res, next) => {
    if (req.user || OPEN_PATHS.has(req.path) || getSetting('publicView') === 'true') return next();
    next(new HttpError(401, 'This leaderboard is private. Log in to view it.'));
  };

  function startSession(res, userId) {
    const token = newToken();
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
    db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
      .run(sha256(token), userId, Date.now() + SESSION_TTL_MS);
    db.prepare("UPDATE users SET last_login = datetime('now') WHERE id = ?").run(userId);
    res.cookie(SESSION_COOKIE, token, {
      httpOnly: true, sameSite: 'lax', secure: secureCookies, maxAge: SESSION_TTL_MS, path: '/',
    });
  }

  // ----------------------------------------------------------------- routes
  const api = express.Router();
  api.use(privacyGate);

  api.get('/config', (req, res) => {
    res.json({
      version: VERSION,
      siteName: getSetting('siteName'),
      motd: getSetting('motd'),
      publicView: getSetting('publicView') === 'true',
      needsSetup: userCount() === 0,
      games: Object.values(GAMES),
      platforms: PLATFORMS,
      perks: PERKS,
      achievements: ACHIEVEMENTS,
    });
  });

  api.post('/setup', (req, res) => {
    if (userCount() > 0) fail(409, 'Setup is already done.');
    const username = validateUsername(req.body.username);
    const password = validatePassword(req.body.password);
    const info = db.prepare(`INSERT INTO users (username, display_name, password_hash, role) VALUES (?, ?, ?, 'admin')`)
      .run(username, validateDisplayName(req.body.displayName, username), hashPassword(password));
    startSession(res, Number(info.lastInsertRowid));
    res.status(201).json({ user: publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid)) });
  });

  api.post('/login', (req, res) => {
    const username = String(req.body.username ?? '').trim();
    const password = String(req.body.password ?? '');
    const key = `${req.ip}|${username.toLowerCase()}`;
    if (!loginLimiter.check(key)) fail(429, 'Too many attempts. Wait a few minutes and try again.');
    const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
    if (!user || !verifyPassword(password, user.password_hash)) fail(401, 'Wrong username or password.');
    if (user.disabled) fail(403, 'This account has been disabled by an admin.');
    loginLimiter.clear(key);
    startSession(res, user.id);
    res.json({ user: publicUser(user) });
  });

  api.post('/logout', (req, res) => {
    const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
    if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    res.json({ ok: true });
  });

  api.get('/me', (req, res) => res.json({ user: publicUser(req.user) }));

  api.patch('/me', requireUser, (req, res) => {
    const displayName = validateDisplayName(req.body.displayName, req.user.display_name);
    const perk = validatePerk(req.body.perk) ?? req.user.perk;
    db.prepare('UPDATE users SET display_name = ?, perk = ? WHERE id = ?').run(displayName, perk, req.user.id);
    res.json({ user: publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id)) });
  });

  api.post('/me/password', requireUser, (req, res) => {
    if (!verifyPassword(String(req.body.currentPassword ?? ''), req.user.password_hash)) {
      fail(400, 'Your current password is wrong.');
    }
    const next = validatePassword(req.body.newPassword);
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(next), req.user.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(req.user.id);
    startSession(res, req.user.id);
    res.json({ ok: true });
  });

  api.get('/maps', (req, res) => {
    const records = mapRecords(allScores());
    res.json({
      maps: MAPS.map((m) => ({ ...m, image: mapImage(m.id), ...records[m.id] })),
    });
  });

  api.get('/maps/:id', (req, res) => {
    const map = MAP_BY_ID.get(req.params.id) ?? fail(404, 'No such map.');
    const scores = allScores().filter((s) => s.mapId === map.id);
    const best = req.query.best !== '0';
    const lists = {
      solo: rankList(scores.filter((s) => s.playerCount === 1), map, { best }),
      coop: rankList(scores.filter((s) => s.playerCount > 1), map, { best }),
    };
    const rounds = scores.map((s) => s.round).filter((r) => r != null);
    res.json({
      map: { ...map, image: mapImage(map.id) },
      ...lists,
      stats: {
        runs: scores.length,
        players: new Set(scores.flatMap(memberKeys)).size,
        averageRound: rounds.length ? Math.round(rounds.reduce((a, b) => a + b, 0) / rounds.length) : null,
        easterEggs: scores.filter((s) => s.easterEgg).length,
        totalKills: scores.reduce((a, s) => a + (s.kills ?? 0), 0),
      },
    });
  });

  const squadStatsText = (s) => [s.player, ...s.teammates]
    .filter((m) => m && (m.kills ?? m.points ?? m.downs) != null)
    .map((m) => `${m.name}: ${[['kills', m.kills], ['points', m.points], ['downs', m.downs]]
      .filter(([, v]) => v != null).map(([k, v]) => `${v} ${k}`).join(', ')}`)
    .join('; ');

  api.get('/maps/:id/scores.csv', (req, res) => {
    const map = MAP_BY_ID.get(req.params.id) ?? fail(404, 'No such map.');
    const scores = rankList(allScores().filter((s) => s.mapId === map.id), map, { best: false });
    const cell = (v) => {
      let s = v == null ? '' : String(v);
      if (/^[=+\-@]/.test(s)) s = `'${s}`;
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const header = ['Rank', 'Player', 'Players', 'Teammates', 'Round', 'Points', 'Kills', 'Downs', 'Game time (s)',
      'Easter egg', 'Platform', 'Date', 'Verified', 'Proof', 'Squad stats'];
    const rows = scores.map((s) => [s.rank, s.player?.name, s.playerCount, s.teammates.map((t) => t.name).join('; '),
      s.round, s.points, s.kills, s.downs, s.timeSeconds, s.easterEgg ? 'yes' : '', s.platform, s.achievedOn,
      s.verified ? 'yes' : '', s.proofUrl, s.playerCount > 1 ? squadStatsText(s) : '']);
    res.type('text/csv').attachment(`${map.id}-leaderboard.csv`)
      .send([header, ...rows].map((r) => r.map(cell).join(',')).join('\n'));
  });

  api.get('/stats', (req, res) => {
    const scores = allScores();
    const records = mapRecords(scores);
    const recordCounts = new Map();
    for (const r of Object.values(records)) {
      for (const rec of [r.solo, r.coop]) {
        if (!rec) continue;
        for (const k of memberKeys(rec).filter((key) => key.startsWith('u'))) {
          recordCounts.set(k, (recordCounts.get(k) ?? 0) + 1);
        }
      }
    }
    const users = usersById();
    const leaders = [...recordCounts.entries()]
      .map(([k, n]) => ({ user: users.get(Number(k.slice(1))), records: n }))
      .filter((x) => x.user && !x.user.disabled)
      .sort((a, b) => b.records - a.records)
      .slice(0, 5)
      .map((x) => ({ id: x.user.id, name: x.user.display_name, perk: x.user.perk, records: x.records }));
    const roundRuns = scores.filter((s) => s.round != null && MAP_BY_ID.get(s.mapId).rankBy === 'round');
    const highest = roundRuns.sort((a, b) => b.round - a.round || a.id - b.id)[0] ?? null;
    res.json({
      totals: {
        runs: scores.length,
        players: db.prepare('SELECT COUNT(*) AS n FROM users WHERE disabled = 0').get().n,
        kills: scores.reduce((a, s) => a + (s.kills ?? 0), 0),
        easterEggs: scores.filter((s) => s.easterEgg).length,
        mapsPlayed: Object.values(records).filter((r) => r.runs > 0).length,
      },
      highest,
      leaders,
      recent: [...scores].sort((a, b) => b.id - a.id).slice(0, 12),
    });
  });

  function playerSummary(user, scores, records) {
    const mine = scores.filter((s) => involvesUser(s, user.id));
    const recordCount = Object.values(records)
      .flatMap((r) => [r.solo, r.coop])
      .filter((rec) => rec && involvesUser(rec, user.id)).length;
    const rounds = mine.filter((s) => MAP_BY_ID.get(s.mapId).rankBy === 'round').map((s) => s.round);
    return {
      ...publicUser(user),
      runs: mine.length,
      highestRound: rounds.length ? Math.max(...rounds) : null,
      records: recordCount,
      mapsPlayed: new Set(mine.map((s) => s.mapId)).size,
    };
  }

  api.get('/players', (req, res) => {
    const scores = allScores();
    const records = mapRecords(scores);
    const showDisabled = req.user?.role === 'admin';
    const users = db.prepare('SELECT * FROM users ORDER BY display_name COLLATE NOCASE').all()
      .filter((u) => showDisabled || !u.disabled);
    res.json({ players: users.map((u) => playerSummary(u, scores, records)) });
  });

  api.get('/players/:id', (req, res) => {
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(req.params.id));
    if (!user || (user.disabled && req.user?.role !== 'admin')) fail(404, 'No such player.');
    const scores = allScores();
    const records = mapRecords(scores);
    const mine = scores.filter((s) => involvesUser(s, user.id));
    const bests = MAPS.map((map) => {
      const runs = mine.filter((s) => s.mapId === map.id);
      const cmp = compareScores(map);
      return {
        mapId: map.id,
        solo: runs.filter((s) => s.playerCount === 1).sort(cmp)[0] ?? null,
        coop: runs.filter((s) => s.playerCount > 1).sort(cmp)[0] ?? null,
        runs: runs.length,
        soloRecord: !!records[map.id].solo && involvesUser(records[map.id].solo, user.id),
        coopRecord: !!records[map.id].coop && involvesUser(records[map.id].coop, user.id),
      };
    });
    res.json({
      player: {
        ...playerSummary(user, scores, records),
        totalKills: mine.reduce((a, s) => a + personalKills(s, user.id), 0),
        easterEggs: mine.filter((s) => s.easterEgg).length,
        lastLogin: req.user?.role === 'admin' ? user.last_login : undefined,
      },
      bests,
      achievements: computeAchievements(mine, bests, (s) => personalKills(s, user.id)),
      runs: [...mine].sort((a, b) => b.id - a.id),
    });
  });

  api.get('/scores/:id', (req, res) => {
    const row = db.prepare('SELECT * FROM scores WHERE id = ?').get(Number(req.params.id)) ?? fail(404, 'No such run.');
    res.json({ score: serializeScore(row, usersById()) });
  });

  const canEdit = (user, row) => user.role === 'admin' || row.user_id === user.id || row.submitted_by === user.id;

  // multer only runs for multipart bodies; JSON bodies pass straight through.
  const maybeUpload = (field) => (req, res, next) =>
    req.is('multipart/form-data') ? upload.single(field)(req, res, next) : next();
  const cleanupOnError = (fn) => (req, res) => {
    try {
      return fn(req, res);
    } catch (err) {
      if (req.file) fs.rm(req.file.path, { force: true }, () => {});
      throw err;
    }
  };

  api.post('/scores', requireUser, maybeUpload('proofImage'), cleanupOnError((req, res) => {
    const v = validateScore(req.body, { me: req.user });
    const info = db.prepare(`
      INSERT INTO scores (map_id, user_id, submitted_by, player_count, round, points, kills, downs, time_seconds,
        platform, teammates, owner_stats, easter_egg, proof_url, proof_image, notes, achieved_on)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(v.map_id, v.user_id, req.user.id, v.player_count, v.round, v.points, v.kills, v.downs, v.time_seconds,
      v.platform, v.teammates, v.owner_stats, v.easter_egg, v.proof_url, req.file ? `/uploads/${req.file.filename}` : null,
      v.notes, v.achieved_on);
    const row = db.prepare('SELECT * FROM scores WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json({ score: serializeScore(row, usersById()) });
  }));

  api.put('/scores/:id', requireUser, maybeUpload('proofImage'), cleanupOnError((req, res) => {
    const existing = db.prepare('SELECT * FROM scores WHERE id = ?').get(Number(req.params.id)) ?? fail(404, 'No such run.');
    if (!canEdit(req.user, existing)) fail(403, 'You can only edit your own runs.');
    const v = validateScore({ ...req.body, mapId: existing.map_id }, { me: req.user, existing });
    let proofImage = existing.proof_image;
    if (req.file) proofImage = `/uploads/${req.file.filename}`;
    else if (bool(req.body.removeProofImage)) proofImage = null;
    // Edits by non-admins need re-verifying.
    const verified = req.user.role === 'admin' ? existing.verified : 0;
    db.prepare(`
      UPDATE scores SET user_id = ?, player_count = ?, round = ?, points = ?, kills = ?, downs = ?, time_seconds = ?,
        platform = ?, teammates = ?, owner_stats = ?, easter_egg = ?, proof_url = ?, proof_image = ?, notes = ?, achieved_on = ?,
        verified = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(v.user_id, v.player_count, v.round, v.points, v.kills, v.downs, v.time_seconds, v.platform, v.teammates,
      v.owner_stats, v.easter_egg, v.proof_url, proofImage, v.notes, v.achieved_on, verified, existing.id);
    if (proofImage !== existing.proof_image) removeUpload(existing.proof_image);
    const row = db.prepare('SELECT * FROM scores WHERE id = ?').get(existing.id);
    res.json({ score: serializeScore(row, usersById()) });
  }));

  api.delete('/scores/:id', requireUser, (req, res) => {
    const existing = db.prepare('SELECT * FROM scores WHERE id = ?').get(Number(req.params.id)) ?? fail(404, 'No such run.');
    if (!canEdit(req.user, existing)) fail(403, 'You can only delete your own runs.');
    db.prepare('DELETE FROM scores WHERE id = ?').run(existing.id);
    removeUpload(existing.proof_image);
    res.json({ ok: true });
  });

  api.post('/scores/:id/verify', requireAdmin, (req, res) => {
    const verified = bool(req.body.verified) ? 1 : 0;
    const info = db.prepare('UPDATE scores SET verified = ? WHERE id = ?').run(verified, Number(req.params.id));
    if (!info.changes) fail(404, 'No such run.');
    res.json({ ok: true, verified: !!verified });
  });

  // ------------------------------------------------------------------ admin
  const admin = express.Router();
  admin.use(requireAdmin);

  admin.get('/users', (req, res) => {
    const counts = new Map(db.prepare('SELECT user_id, COUNT(*) AS n FROM scores GROUP BY user_id').all()
      .map((r) => [r.user_id, r.n]));
    const users = db.prepare('SELECT * FROM users ORDER BY created_at, id').all();
    res.json({
      users: users.map((u) => ({ ...publicUser(u), lastLogin: u.last_login, runs: counts.get(u.id) ?? 0 })),
    });
  });

  admin.post('/users', (req, res) => {
    const username = validateUsername(req.body.username);
    const password = validatePassword(req.body.password);
    const role = req.body.role === 'admin' ? 'admin' : 'player';
    if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) fail(409, 'That username is taken.');
    const info = db.prepare('INSERT INTO users (username, display_name, password_hash, role, perk) VALUES (?, ?, ?, ?, ?)')
      .run(username, validateDisplayName(req.body.displayName, username), hashPassword(password), role,
        validatePerk(req.body.perk) ?? PERKS[Math.floor(Math.random() * PERKS.length)].id);
    res.status(201).json({ user: publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid)) });
  });

  admin.patch('/users/:id', (req, res) => {
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(req.params.id)) ?? fail(404, 'No such user.');
    const role = req.body.role === undefined ? user.role : req.body.role === 'admin' ? 'admin' : 'player';
    const disabled = req.body.disabled === undefined ? !!user.disabled : bool(req.body.disabled);
    const losingAdmin = user.role === 'admin' && !user.disabled && (role !== 'admin' || disabled);
    if (losingAdmin && adminCount() <= 1) fail(400, 'You need at least one active admin.');
    let username = user.username;
    if (req.body.username !== undefined && req.body.username !== user.username) {
      username = validateUsername(req.body.username);
      const clash = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
      if (clash && clash.id !== user.id) fail(409, 'That username is taken.');
    }
    db.prepare('UPDATE users SET username = ?, display_name = ?, role = ?, disabled = ?, perk = ? WHERE id = ?').run(
      username, validateDisplayName(req.body.displayName, user.display_name), role, disabled ? 1 : 0,
      validatePerk(req.body.perk) ?? user.perk, user.id);
    if (req.body.password) {
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(validatePassword(req.body.password)), user.id);
    }
    if (disabled || req.body.password) {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
      if (user.id === req.user.id && !disabled) startSession(res, user.id);
    }
    res.json({ user: publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(user.id)) });
  });

  admin.delete('/users/:id', (req, res) => {
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(req.params.id)) ?? fail(404, 'No such user.');
    if (user.id === req.user.id) fail(400, 'You cannot delete your own account.');
    if (user.role === 'admin' && !user.disabled && adminCount() <= 1) fail(400, 'You need at least one active admin.');
    const proofs = db.prepare('SELECT proof_image FROM scores WHERE user_id = ?').all(user.id);
    // Keep co-op runs readable for the rest of the squad: turn the deleted user into a plain-name teammate.
    const affected = db.prepare(`SELECT id, teammates FROM scores
      WHERE EXISTS (SELECT 1 FROM json_each(scores.teammates) WHERE json_extract(value, '$.userId') = ?)`).all(user.id);
    for (const row of affected) {
      const list = JSON.parse(row.teammates).map(({ userId, ...rest }) => (userId === user.id
        ? { ...rest, name: user.display_name }
        : { userId, ...rest }));
      db.prepare('UPDATE scores SET teammates = ? WHERE id = ?').run(JSON.stringify(list), row.id);
    }
    db.prepare('DELETE FROM users WHERE id = ?').run(user.id);
    proofs.forEach((p) => removeUpload(p.proof_image));
    res.json({ ok: true });
  });

  admin.get('/runs', (req, res) => {
    res.json({ runs: allScores().sort((a, b) => b.id - a.id) });
  });

  admin.post('/maps/:id/image', maybeUpload('image'), cleanupOnError((req, res) => {
    const map = MAP_BY_ID.get(req.params.id) ?? fail(404, 'No such map.');
    let image;
    if (req.file) image = `/uploads/${req.file.filename}`;
    else {
      image = str(req.body.url, 1000, 'Image URL');
      if (!image || !/^https:\/\/\S+$/i.test(image)) fail(400, 'Upload an image or paste an https:// image link.');
    }
    const previous = db.prepare('SELECT image FROM map_images WHERE map_id = ?').get(map.id)?.image;
    db.prepare('INSERT INTO map_images (map_id, image) VALUES (?, ?) ON CONFLICT(map_id) DO UPDATE SET image = excluded.image')
      .run(map.id, image);
    if (previous && previous !== image) removeUpload(previous);
    res.json({ image });
  }));

  admin.delete('/maps/:id/image', (req, res) => {
    const map = MAP_BY_ID.get(req.params.id) ?? fail(404, 'No such map.');
    const previous = db.prepare('SELECT image FROM map_images WHERE map_id = ?').get(map.id)?.image;
    db.prepare('DELETE FROM map_images WHERE map_id = ?').run(map.id);
    removeUpload(previous);
    res.json({ image: mapImage(map.id) });
  });

  admin.put('/settings', (req, res) => {
    if (req.body.siteName !== undefined) setSetting('siteName', str(req.body.siteName, 40, 'Site name') ?? DEFAULT_SETTINGS.siteName);
    if (req.body.motd !== undefined) setSetting('motd', str(req.body.motd, 280, 'Message of the day') ?? '');
    if (req.body.publicView !== undefined) setSetting('publicView', bool(req.body.publicView) ? 'true' : 'false');
    res.json({ ok: true });
  });

  admin.get('/export', (req, res) => {
    const users = db.prepare('SELECT * FROM users').all().map((u) => ({ ...publicUser(u), lastLogin: u.last_login }));
    res.attachment(`wheres-jug-backup-${new Date().toISOString().slice(0, 10)}.json`).json({
      exportedAt: new Date().toISOString(),
      settings: Object.fromEntries(Object.keys(DEFAULT_SETTINGS).map((k) => [k, getSetting(k)])),
      users,
      scores: allScores(),
    });
  });

  api.use('/admin', admin);
  api.use((_req, _res, next) => next(new HttpError(404, 'Not found.')));

  app.use('/api', api);
  app.use('/uploads', privacyGate, express.static(uploadDir, { maxAge: '7d', fallthrough: false }));
  app.use(express.static(PUBLIC_DIR, { maxAge: '1h' }));
  app.get('/{*splat}', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'index.html')));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, _next) => {
    if (req.file) fs.rm(req.file.path, { force: true }, () => {});
    let status = err.status ?? err.statusCode ?? 500;
    let message = err.message;
    if (err instanceof multer.MulterError) {
      status = 400;
      message = err.code === 'LIMIT_FILE_SIZE' ? 'Images must be 8 MB or smaller.' : 'Upload failed.';
    } else if (status >= 500) {
      console.error(err);
      message = 'Something went wrong on the server.';
    }
    res.status(status).json({ error: message });
  });

  app.locals.db = db;
  return app;
}
