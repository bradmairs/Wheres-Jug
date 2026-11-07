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
import { registerSocialRoutes, REACTIONS } from './social.js';
import { registerInviteRoutes } from './invites.js';
import { createBackups, registerBackupRoutes } from './backups.js';
import { registerScanRoutes } from './scan.js';
import { PSN_RE } from './psn.js';

const ROOT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
// The one app version (see docs/releases.md); bumped by scripts/bump-version.sh.
export const VERSION = fs.readFileSync(path.join(ROOT_DIR, 'VERSION'), 'utf8').trim();
const IMAGE_TYPES = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif' };
const DEFAULT_SETTINGS = {
  siteName: "Where's Jug?",
  motd: 'Welcome back, survivor. Grab Juggernog, hit the box, and go set a record.',
  publicView: 'true',
  // Reading game-over screenshots with a vision model in Ollama (Admin → Settings).
  ollamaUrl: process.env.OLLAMA_URL ?? '',
  ollamaModel: process.env.OLLAMA_MODEL || 'qwen2.5vl:7b',
  scanEnabled: process.env.OLLAMA_URL ? 'true' : 'false',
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

export function createApp({ dataDir, secureCookies = false, autoBackups = false } = {}) {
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
    psnUsername: u.psn_username ?? null,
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
    const stats = (o) => ({
      kills: o.kills ?? null, points: o.points ?? null, downs: o.downs ?? null, character: o.character ?? null,
    });
    const teammates = JSON.parse(row.teammates || '[]').map((t) => {
      const u = t.userId ? users.get(t.userId) : null;
      return u
        ? { userId: u.id, name: u.display_name, username: u.username, perk: u.perk, ...stats(t) }
        : { userId: null, name: t.name, ...stats(t) };
    });
    // A solo run's own numbers are the player's numbers; the character is always in owner_stats.
    const ownerStats = JSON.parse(row.owner_stats || '{}');
    const playerStats = row.player_count === 1
      ? { ...stats(row), character: ownerStats.character ?? null }
      : stats(ownerStats);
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
      verifyRequested: !!row.verify_requested_at && !row.verified,
      commentCount: row.comment_count ?? 0,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      player: player
        ? { id: player.id, name: player.display_name, username: player.username, perk: player.perk, ...playerStats }
        : null,
      submittedBy: submitter ? { id: submitter.id, name: submitter.display_name } : null,
    };
  }

  // Every score query selects these columns, so serializeScore always has the comment count.
  const SCORE_COLS = 's.*, (SELECT COUNT(*) FROM run_comments c WHERE c.score_id = s.id) AS comment_count';
  // Ranking in SQL; must match compareScores below (a test checks they agree).
  const POINTS_MAPS = MAPS.filter((m) => m.rankBy === 'points').map((m) => `'${m.id}'`).join(', ');
  const RANK_ORDER = `
    CASE WHEN s.map_id IN (${POINTS_MAPS}) THEN COALESCE(s.points, -1) ELSE COALESCE(s.round, 0) END DESC,
    CASE WHEN s.map_id IN (${POINTS_MAPS}) THEN 0 ELSE COALESCE(s.time_seconds, 9e15) END ASC,
    COALESCE(s.points, -1) DESC, s.id ASC`;
  // The day a run counts for: when it was played, or when it was logged.
  const RUN_DATE = "COALESCE(s.achieved_on, date(s.created_at))";
  const INVOLVES = `(s.user_id = :uid OR EXISTS (
    SELECT 1 FROM json_each(s.teammates) j WHERE json_extract(j.value, '$.userId') = :uid))`;

  const queryScores = (sql, params = {}) => {
    const users = usersById();
    return db.prepare(`SELECT ${SCORE_COLS} FROM scores s ${sql}`).all(params).map((r) => serializeScore(r, users));
  };
  const allScores = () => queryScores('ORDER BY s.created_at, s.id');
  const scoreById = (id) => queryScores('WHERE s.id = :id', { id })[0] ?? null;

  // Periods for monthly and seasonal boards: 'all', 'YYYY-MM', 'YYYY-Qn' (seasons are calendar quarters).
  const pad = (n) => String(n).padStart(2, '0');
  function currentPeriods(now = new Date()) {
    const y = now.getUTCFullYear();
    return { month: `${y}-${pad(now.getUTCMonth() + 1)}`, season: `${y}-Q${Math.floor(now.getUTCMonth() / 3) + 1}` };
  }
  function periodFilter(period) {
    if (!period || period === 'all') return { sql: '1', params: {} };
    const p = currentPeriods()[period] ?? period;
    let m = /^(\d{4})-(\d{2})$/.exec(p);
    if (m && Number(m[2]) >= 1 && Number(m[2]) <= 12) {
      return { sql: `substr(${RUN_DATE}, 1, 7) = :period`, params: { period: p } };
    }
    m = /^(\d{4})-Q([1-4])$/.exec(p);
    if (m) {
      const y = Number(m[1]);
      const q = Number(m[2]);
      const start = `${y}-${pad(q * 3 - 2)}-01`;
      const end = q === 4 ? `${y + 1}-01-01` : `${y}-${pad(q * 3 + 1)}-01`;
      return { sql: `${RUN_DATE} >= :pstart AND ${RUN_DATE} < :pend`, params: { pstart: start, pend: end } };
    }
    fail(400, 'Unknown period.');
  }

  const page = (q, { limit: def = 50, max = 200 } = {}) => ({
    offset: Math.max(0, Number.parseInt(q.offset, 10) || 0),
    limit: Math.min(max, Math.max(1, Number.parseInt(q.limit, 10) || def)),
  });

  // Admin activity log.
  function audit(req, action, target, details = null) {
    db.prepare('INSERT INTO audit_log (actor_id, actor_name, action, target, details) VALUES (?, ?, ?, ?, ?)')
      .run(req.user?.id ?? null, req.user?.display_name ?? null, action, target ?? null,
        details == null ? null : String(details).slice(0, 500));
  }
  const runLabel = (row) => `run #${row.id ?? row} on ${MAP_BY_ID.get(row.map_id ?? row.mapId)?.name ?? 'unknown map'}`;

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

  function rankList(scores, map, { best, sorted: presorted = false }) {
    const sorted = presorted ? scores : [...scores].sort(compareScores(map));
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

  // The all-time solo and co-op record on every map, without loading every run.
  function mapRecords() {
    const users = usersById();
    const counts = new Map(db.prepare('SELECT map_id, COUNT(*) AS n FROM scores GROUP BY map_id').all()
      .map((r) => [r.map_id, r.n]));
    const result = Object.fromEntries(MAPS.map((m) => [m.id, { runs: counts.get(m.id) ?? 0, solo: null, coop: null }]));
    const rows = db.prepare(`
      SELECT * FROM (
        SELECT ${SCORE_COLS}, ROW_NUMBER() OVER (PARTITION BY s.map_id, s.player_count > 1 ORDER BY ${RANK_ORDER}) AS rn
        FROM scores s
      ) WHERE rn = 1`).all();
    for (const row of rows) {
      if (!result[row.map_id]) continue;
      result[row.map_id][row.player_count > 1 ? 'coop' : 'solo'] = serializeScore(row, users);
    }
    return result;
  }
  const recordHolders = (records) => {
    const counts = new Map();
    for (const r of Object.values(records)) {
      for (const rec of [r.solo, r.coop]) {
        if (!rec) continue;
        for (const key of memberKeys(rec).filter((k) => k.startsWith('u'))) counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
    return counts;
  };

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
  // PSN online IDs: 3–16 letters, digits, dashes or underscores, starting with a letter. Unique per survivor.
  function validatePsn(v, userId = null) {
    if (v === undefined) return undefined;
    const s = String(v ?? '').trim();
    if (!s) return null;
    if (!PSN_RE.test(s)) fail(400, 'PSN usernames are 3–16 letters, numbers, dashes or underscores, starting with a letter.');
    const taken = db.prepare('SELECT id, display_name FROM users WHERE psn_username = ? COLLATE NOCASE').get(s);
    if (taken && taken.id !== userId) fail(409, `${taken.display_name} already uses the PSN username ${s}.`);
    return s;
  }
  const scanSettings = () => ({
    enabled: getSetting('scanEnabled') === 'true' && !!getSetting('ollamaUrl'),
    url: getSetting('ollamaUrl'),
    model: getSetting('ollamaModel'),
  });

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

    const characters = new Set();
    const memberStats = (o, who) => {
      const out = {};
      const character = str(o?.character, 40, `${who} character`);
      if (character) {
        if (!map.characters.includes(character)) fail(400, `${character} isn't playable on ${map.name}.`);
        if (characters.has(character)) fail(400, `${character} can only be picked once per run.`);
        characters.add(character);
        out.character = character;
      }
      const kills = int(o?.kills, `${who} kills`);
      const points = int(o?.points, `${who} points`, { max: 2_000_000_000 });
      const downs = int(o?.downs, `${who} downs`, { max: 100000 });
      if (kills != null) out.kills = kills;
      if (points != null) out.points = points;
      if (downs != null) out.downs = downs;
      return out;
    };
    let ownerStats = {};
    if (body.playerStats) {
      let raw;
      try {
        raw = typeof body.playerStats === 'string' ? JSON.parse(body.playerStats) : body.playerStats;
      } catch {
        fail(400, 'Player stats were not sent correctly.');
      }
      ownerStats = memberStats(raw, 'Your');
      // Solo runs keep their numbers on the run itself; only the character is per member.
      if (playerCount === 1) ownerStats = ownerStats.character ? { character: ownerStats.character } : {};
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
    if (req.user || OPEN_PATHS.has(req.path) || req.path.startsWith('/invites/') || getSetting('publicView') === 'true') {
      return next();
    }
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
      reactions: REACTIONS,
      scanEnabled: scanSettings().enabled,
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

  const pendingVerifications = () => db.prepare(
    'SELECT COUNT(*) AS n FROM scores WHERE verify_requested_at IS NOT NULL AND verified = 0').get().n;
  api.get('/me', (req, res) => res.json({
    user: publicUser(req.user),
    pendingVerifications: req.user?.role === 'admin' ? pendingVerifications() : undefined,
  }));

  api.patch('/me', requireUser, (req, res) => {
    const displayName = validateDisplayName(req.body.displayName, req.user.display_name);
    const perk = validatePerk(req.body.perk) ?? req.user.perk;
    const psn = validatePsn(req.body.psnUsername, req.user.id);
    db.prepare('UPDATE users SET display_name = ?, perk = ?, psn_username = ? WHERE id = ?')
      .run(displayName, perk, psn === undefined ? req.user.psn_username : psn, req.user.id);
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
    const records = mapRecords();
    res.json({
      maps: MAPS.map((m) => ({ ...m, image: mapImage(m.id), ...records[m.id] })),
    });
  });

  api.get('/maps/:id', (req, res) => {
    const map = MAP_BY_ID.get(req.params.id) ?? fail(404, 'No such map.');
    const agg = db.prepare(`
      SELECT COUNT(*) AS runs, AVG(s.round) AS avg_round, SUM(s.easter_egg) AS eggs, SUM(COALESCE(s.kills, 0)) AS kills
      FROM scores s WHERE s.map_id = ?`).get(map.id);
    const players = db.prepare(`
      SELECT COUNT(*) AS n FROM (
        SELECT 'u' || s.user_id FROM scores s WHERE s.map_id = :map
        UNION
        SELECT CASE WHEN json_extract(j.value, '$.userId') IS NOT NULL THEN 'u' || json_extract(j.value, '$.userId')
          ELSE 'n' || lower(json_extract(j.value, '$.name')) END
        FROM scores s, json_each(s.teammates) j WHERE s.map_id = :map
      )`).get({ map: map.id }).n;
    const months = db.prepare(`SELECT DISTINCT substr(${RUN_DATE}, 1, 7) AS m FROM scores s WHERE s.map_id = ? ORDER BY m DESC`)
      .all(map.id).map((r) => r.m);
    res.json({
      map: { ...map, image: mapImage(map.id) },
      stats: {
        runs: agg.runs,
        players,
        averageRound: agg.avg_round == null ? null : Math.round(agg.avg_round),
        easterEggs: agg.eggs ?? 0,
        totalKills: agg.kills ?? 0,
      },
      periods: { ...currentPeriods(), months },
    });
  });

  // One page of a map leaderboard. Filters run in SQL; "best run per survivor" dedupes after ranking.
  api.get('/maps/:id/board', (req, res) => {
    const map = MAP_BY_ID.get(req.params.id) ?? fail(404, 'No such map.');
    const mode = req.query.mode === 'coop' ? 'coop' : 'solo';
    const where = ['s.map_id = :map', mode === 'coop' ? 's.player_count > 1' : 's.player_count = 1'];
    const params = { map: map.id };
    if (mode === 'coop' && ['2', '3', '4'].includes(req.query.size)) {
      where.push('s.player_count = :size');
      params.size = Number(req.query.size);
    }
    if (req.query.platform) {
      where.push('s.platform = :platform');
      params.platform = String(req.query.platform);
    }
    const period = periodFilter(req.query.period);
    where.push(period.sql);
    Object.assign(params, period.params);
    const ranked = rankList(queryScores(`WHERE ${where.join(' AND ')} ORDER BY ${RANK_ORDER}`, params), map,
      { best: req.query.best !== '0', sorted: true });
    const { offset, limit } = page(req.query);
    res.json({ rows: ranked.slice(offset, offset + limit), total: ranked.length, offset, limit });
  });

  const squadStatsText = (s) => [s.player, ...s.teammates]
    .filter((m) => m && (m.kills ?? m.points ?? m.downs) != null)
    .map((m) => `${m.name}: ${[['kills', m.kills], ['points', m.points], ['downs', m.downs]]
      .filter(([, v]) => v != null).map(([k, v]) => `${v} ${k}`).join(', ')}`)
    .join('; ');

  api.get('/maps/:id/scores.csv', (req, res) => {
    const map = MAP_BY_ID.get(req.params.id) ?? fail(404, 'No such map.');
    const scores = rankList(queryScores(`WHERE s.map_id = :map ORDER BY ${RANK_ORDER}`, { map: map.id }), map,
      { best: false, sorted: true });
    const cell = (v) => {
      let s = v == null ? '' : String(v);
      if (/^[=+\-@]/.test(s)) s = `'${s}`;
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const header = ['Rank', 'Player', 'Players', 'Teammates', 'Round', 'Points', 'Kills', 'Downs', 'Game time (s)',
      'Easter egg', 'Platform', 'Date', 'Verified', 'Proof', 'Squad stats', 'Characters'];
    const rows = scores.map((s) => [s.rank, s.player?.name, s.playerCount, s.teammates.map((t) => t.name).join('; '),
      s.round, s.points, s.kills, s.downs, s.timeSeconds, s.easterEgg ? 'yes' : '', s.platform, s.achievedOn,
      s.verified ? 'yes' : '', s.proofUrl, s.playerCount > 1 ? squadStatsText(s) : '',
      [s.player, ...s.teammates].filter((m) => m?.character).map((m) => `${m.name}: ${m.character}`).join('; ')]);
    res.type('text/csv').attachment(`${map.id}-leaderboard.csv`)
      .send([header, ...rows].map((r) => r.map(cell).join(',')).join('\n'));
  });

  api.get('/stats', (req, res) => {
    const records = mapRecords();
    const recordCounts = recordHolders(records);
    const users = usersById();
    const leaders = [...recordCounts.entries()]
      .map(([k, n]) => ({ user: users.get(Number(k.slice(1))), records: n }))
      .filter((x) => x.user && !x.user.disabled)
      .sort((a, b) => b.records - a.records)
      .slice(0, 5)
      .map((x) => ({ id: x.user.id, name: x.user.display_name, perk: x.user.perk, records: x.records }));
    const roundMaps = `s.map_id NOT IN (${POINTS_MAPS}) AND s.round IS NOT NULL`;
    const highest = queryScores(`WHERE ${roundMaps} ORDER BY s.round DESC, s.id ASC LIMIT 1`)[0] ?? null;
    const totals = db.prepare(`SELECT COUNT(*) AS runs, SUM(COALESCE(s.kills, 0)) AS kills, SUM(s.easter_egg) AS eggs
      FROM scores s`).get();
    const { month } = currentPeriods();
    const thisMonth = periodFilter('month');
    res.json({
      totals: {
        runs: totals.runs,
        players: db.prepare('SELECT COUNT(*) AS n FROM users WHERE disabled = 0').get().n,
        kills: totals.kills ?? 0,
        easterEggs: totals.eggs ?? 0,
        mapsPlayed: Object.values(records).filter((r) => r.runs > 0).length,
      },
      highest,
      leaders,
      month: {
        period: month,
        top: queryScores(`WHERE ${roundMaps} AND ${thisMonth.sql} ORDER BY ${RANK_ORDER} LIMIT 5`, thisMonth.params),
      },
      recent: queryScores('ORDER BY s.id DESC LIMIT 12'),
    });
  });

  // Per-player totals in one query: every run a player owns or was a registered teammate on.
  function playerTotals() {
    const rows = db.prepare(`
      WITH members AS (
        SELECT s.id AS score_id, s.user_id AS uid FROM scores s
        UNION
        SELECT s.id, json_extract(j.value, '$.userId') FROM scores s, json_each(s.teammates) j
        WHERE json_extract(j.value, '$.userId') IS NOT NULL
      )
      SELECT m.uid, COUNT(*) AS runs, COUNT(DISTINCT s.map_id) AS maps,
        MAX(CASE WHEN s.map_id NOT IN (${POINTS_MAPS}) THEN s.round END) AS highest
      FROM members m JOIN scores s ON s.id = m.score_id GROUP BY m.uid`).all();
    return new Map(rows.map((r) => [r.uid, r]));
  }
  const playerSummary = (user, totals, holders) => ({
    ...publicUser(user),
    runs: totals.get(user.id)?.runs ?? 0,
    highestRound: totals.get(user.id)?.highest ?? null,
    records: holders.get(`u${user.id}`) ?? 0,
    mapsPlayed: totals.get(user.id)?.maps ?? 0,
  });

  api.get('/players', (req, res) => {
    const totals = playerTotals();
    const holders = recordHolders(mapRecords());
    const showDisabled = req.user?.role === 'admin';
    const users = db.prepare('SELECT * FROM users ORDER BY display_name COLLATE NOCASE').all()
      .filter((u) => showDisabled || !u.disabled);
    res.json({ players: users.map((u) => playerSummary(u, totals, holders)) });
  });

  const RUNS_PAGE = 25;
  const playerRunsPage = (userId, offset, limit) => ({
    runs: queryScores(`WHERE ${INVOLVES} ORDER BY s.id DESC LIMIT :limit OFFSET :offset`, { uid: userId, limit, offset }),
    total: db.prepare(`SELECT COUNT(*) AS n FROM scores s WHERE ${INVOLVES}`).get({ uid: userId }).n,
  });

  api.get('/players/:id', (req, res) => {
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(req.params.id));
    if (!user || (user.disabled && req.user?.role !== 'admin')) fail(404, 'No such player.');
    const records = mapRecords();
    const mine = queryScores(`WHERE ${INVOLVES} ORDER BY s.id`, { uid: user.id });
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
    const memberIn = (s) => (s.player?.id === user.id ? s.player : s.teammates.find((t) => t.userId === user.id));
    const byCharacter = new Map();
    for (const s of mine) {
      const character = memberIn(s)?.character;
      if (!character) continue;
      const c = byCharacter.get(character) ?? { character, runs: 0, highestRound: null, kills: 0 };
      c.runs += 1;
      if (MAP_BY_ID.get(s.mapId).rankBy === 'round' && s.round != null) c.highestRound = Math.max(c.highestRound ?? 0, s.round);
      c.kills += personalKills(s, user.id);
      byCharacter.set(character, c);
    }
    res.json({
      player: {
        ...playerSummary(user, playerTotals(), recordHolders(records)),
        totalKills: mine.reduce((a, s) => a + personalKills(s, user.id), 0),
        easterEggs: mine.filter((s) => s.easterEgg).length,
        lastLogin: req.user?.role === 'admin' ? user.last_login : undefined,
      },
      bests,
      achievements: computeAchievements(mine, bests, (s) => personalKills(s, user.id)),
      characters: [...byCharacter.values()].sort((a, b) => b.runs - a.runs || a.character.localeCompare(b.character)),
      // Compact history for the progress charts.
      timeline: mine.map((s) => ({
        id: s.id, mapId: s.mapId, date: s.achievedOn ?? s.createdAt.slice(0, 10), round: s.round, points: s.points,
        playerCount: s.playerCount,
      })),
      ...playerRunsPage(user.id, 0, RUNS_PAGE),
    });
  });

  api.get('/players/:id/runs', (req, res) => {
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(req.params.id));
    if (!user || (user.disabled && req.user?.role !== 'admin')) fail(404, 'No such player.');
    const { offset, limit } = page(req.query, { limit: RUNS_PAGE });
    res.json(playerRunsPage(user.id, offset, limit));
  });

  api.get('/scores/:id', (req, res) => {
    res.json({ score: scoreById(Number(req.params.id)) ?? fail(404, 'No such run.') });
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
    res.status(201).json({ score: scoreById(Number(info.lastInsertRowid)) });
  }));

  api.put('/scores/:id', requireUser, maybeUpload('proofImage'), cleanupOnError((req, res) => {
    const existing = db.prepare('SELECT * FROM scores WHERE id = ?').get(Number(req.params.id)) ?? fail(404, 'No such run.');
    if (!canEdit(req.user, existing)) fail(403, 'You can only edit your own runs.');
    const v = validateScore({ ...req.body, mapId: req.body.mapId || existing.map_id }, { me: req.user, existing });
    let proofImage = existing.proof_image;
    if (req.file) proofImage = `/uploads/${req.file.filename}`;
    else if (bool(req.body.removeProofImage)) proofImage = null;
    // Edits by non-admins need re-verifying.
    const verified = req.user.role === 'admin' ? existing.verified : 0;
    db.prepare(`
      UPDATE scores SET map_id = ?, user_id = ?, player_count = ?, round = ?, points = ?, kills = ?, downs = ?, time_seconds = ?,
        platform = ?, teammates = ?, owner_stats = ?, easter_egg = ?, proof_url = ?, proof_image = ?, notes = ?, achieved_on = ?,
        verified = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(v.map_id, v.user_id, v.player_count, v.round, v.points, v.kills, v.downs, v.time_seconds, v.platform, v.teammates,
      v.owner_stats, v.easter_egg, v.proof_url, proofImage, v.notes, v.achieved_on, verified, existing.id);
    if (proofImage !== existing.proof_image) removeUpload(existing.proof_image);
    audit(req, 'run.edit', runLabel({ id: existing.id, map_id: v.map_id }),
      v.map_id !== existing.map_id ? `moved from ${MAP_BY_ID.get(existing.map_id).name}` : null);
    res.json({ score: scoreById(existing.id) });
  }));

  api.delete('/scores/:id', requireUser, (req, res) => {
    const existing = db.prepare('SELECT * FROM scores WHERE id = ?').get(Number(req.params.id)) ?? fail(404, 'No such run.');
    if (!canEdit(req.user, existing)) fail(403, 'You can only delete your own runs.');
    db.prepare('DELETE FROM scores WHERE id = ?').run(existing.id);
    removeUpload(existing.proof_image);
    audit(req, 'run.delete', runLabel(existing),
      `round ${existing.round ?? '—'}, ${existing.player_count === 1 ? 'solo' : `${existing.player_count} players`}`);
    res.json({ ok: true });
  });

  api.post('/scores/:id/verify', requireAdmin, (req, res) => {
    const verified = bool(req.body.verified) ? 1 : 0;
    const existing = db.prepare('SELECT * FROM scores WHERE id = ?').get(Number(req.params.id)) ?? fail(404, 'No such run.');
    // Verifying (or deciding not to) answers any pending request.
    db.prepare('UPDATE scores SET verified = ?, verify_requested_at = NULL WHERE id = ?').run(verified, existing.id);
    audit(req, verified ? 'run.verify' : 'run.unverify', runLabel(existing));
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
    const info = db.prepare('INSERT INTO users (username, display_name, password_hash, role, perk, psn_username) VALUES (?, ?, ?, ?, ?, ?)')
      .run(username, validateDisplayName(req.body.displayName, username), hashPassword(password), role,
        validatePerk(req.body.perk) ?? PERKS[Math.floor(Math.random() * PERKS.length)].id, validatePsn(req.body.psnUsername) ?? null);
    audit(req, 'user.create', `@${username}`, role === 'admin' ? 'as admin' : null);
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
    const psn = validatePsn(req.body.psnUsername, user.id);
    db.prepare('UPDATE users SET username = ?, display_name = ?, role = ?, disabled = ?, perk = ?, psn_username = ? WHERE id = ?').run(
      username, validateDisplayName(req.body.displayName, user.display_name), role, disabled ? 1 : 0,
      validatePerk(req.body.perk) ?? user.perk, psn === undefined ? user.psn_username : psn, user.id);
    if (req.body.password) {
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(validatePassword(req.body.password)), user.id);
    }
    if (disabled || req.body.password) {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
      if (user.id === req.user.id && !disabled) startSession(res, user.id);
    }
    const changes = [
      username !== user.username && `username → @${username}`,
      role !== user.role && `role → ${role}`,
      disabled !== !!user.disabled && (disabled ? 'disabled' : 're-enabled'),
      req.body.password && 'password reset',
      psn !== undefined && (psn ?? null) !== (user.psn_username ?? null) && (psn ? `PSN → ${psn}` : 'PSN removed'),
    ].filter(Boolean);
    audit(req, 'user.update', `@${user.username}`, changes.join(', ') || 'profile details');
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
    audit(req, 'user.delete', `@${user.username}`, `${proofs.length} run(s) removed`);
    res.json({ ok: true });
  });

  // Runs waiting for an admin: requested ones first (oldest request first), then newest.
  admin.get('/runs', (req, res) => {
    const filter = ['requested', 'unverified', 'all'].includes(req.query.filter) ? req.query.filter : 'unverified';
    const where = { requested: 's.verify_requested_at IS NOT NULL AND s.verified = 0', unverified: 's.verified = 0', all: '1' }[filter];
    const { offset, limit } = page(req.query, { limit: 30 });
    res.json({
      runs: queryScores(`WHERE ${where} ORDER BY (s.verify_requested_at IS NULL OR s.verified = 1), s.verify_requested_at,
        s.id DESC LIMIT :limit OFFSET :offset`, { limit, offset }),
      total: db.prepare(`SELECT COUNT(*) AS n FROM scores s WHERE ${where}`).get().n,
      counts: {
        requested: pendingVerifications(),
        unverified: db.prepare('SELECT COUNT(*) AS n FROM scores WHERE verified = 0').get().n,
      },
    });
  });

  admin.get('/activity', (req, res) => {
    const { offset, limit } = page(req.query, { limit: 50 });
    res.json({
      entries: db.prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT ? OFFSET ?').all(limit, offset).map((e) => ({
        id: e.id, at: e.at, actorId: e.actor_id, actorName: e.actor_name, action: e.action, target: e.target, details: e.details,
      })),
      total: db.prepare('SELECT COUNT(*) AS n FROM audit_log').get().n,
    });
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
    audit(req, 'map.image', map.name, req.file ? 'uploaded an image' : 'linked an image');
    res.json({ image });
  }));

  admin.delete('/maps/:id/image', (req, res) => {
    const map = MAP_BY_ID.get(req.params.id) ?? fail(404, 'No such map.');
    const previous = db.prepare('SELECT image FROM map_images WHERE map_id = ?').get(map.id)?.image;
    db.prepare('DELETE FROM map_images WHERE map_id = ?').run(map.id);
    removeUpload(previous);
    audit(req, 'map.image-reset', map.name);
    res.json({ image: mapImage(map.id) });
  });

  admin.get('/settings', (req, res) => {
    res.json({
      ollamaUrl: getSetting('ollamaUrl'), ollamaModel: getSetting('ollamaModel'), scanEnabled: getSetting('scanEnabled') === 'true',
    });
  });

  admin.put('/settings', (req, res) => {
    if (req.body.siteName !== undefined) setSetting('siteName', str(req.body.siteName, 40, 'Site name') ?? DEFAULT_SETTINGS.siteName);
    if (req.body.motd !== undefined) setSetting('motd', str(req.body.motd, 280, 'Message of the day') ?? '');
    if (req.body.publicView !== undefined) setSetting('publicView', bool(req.body.publicView) ? 'true' : 'false');
    if (req.body.ollamaUrl !== undefined) {
      const url = str(req.body.ollamaUrl, 200, 'Ollama address') ?? '';
      if (url && !/^https?:\/\/[^\s/]+(\/\S*)?$/i.test(url)) fail(400, 'The Ollama address must look like http://host:11434');
      setSetting('ollamaUrl', url.replace(/\/+$/, ''));
    }
    if (req.body.ollamaModel !== undefined) {
      setSetting('ollamaModel', str(req.body.ollamaModel, 100, 'Model') ?? DEFAULT_SETTINGS.ollamaModel);
    }
    if (req.body.scanEnabled !== undefined) setSetting('scanEnabled', bool(req.body.scanEnabled) ? 'true' : 'false');
    audit(req, 'settings.update', null, Object.keys(req.body).filter((k) => k in DEFAULT_SETTINGS).join(', '));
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

  const ctx = {
    db, dataDir, fail, HttpError, audit, str, int, bool, page, publicUser, startSession, scoreById, runLabel,
    requireUser, requireAdmin, validateUsername, validatePassword, validateDisplayName, validatePerk, PERKS, scanSettings,
  };
  const backups = createBackups({ db, dataDir });
  registerSocialRoutes(api, ctx);
  registerInviteRoutes(api, admin, ctx);
  registerBackupRoutes(admin, { ...ctx, backups });
  registerScanRoutes(api, admin, ctx);
  if (autoBackups) backups.schedule();

  api.use('/admin', admin);
  api.use((_req, _res, next) => next(new HttpError(404, 'Not found.')));

  app.use('/api', api);
  app.use('/uploads', privacyGate, express.static(uploadDir, { maxAge: '7d', fallthrough: false }));
  app.use(express.static(PUBLIC_DIR, { maxAge: '1h' }));
  app.get('/{*splat}', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'index.html')));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, _next) => {
    if (req.file?.path) fs.rm(req.file.path, { force: true }, () => {});
    let status = err.status ?? err.statusCode ?? 500;
    let message = err.message;
    if (err instanceof multer.MulterError) {
      status = 400;
      message = err.code === 'LIMIT_FILE_SIZE' ? 'That file is too large.' : 'Upload failed.';
    } else if (status >= 500 && !(err instanceof HttpError) && !err.expose) {
      // Unexpected failures are logged and hidden; deliberate ones (HttpError, expose) keep their message.
      console.error(err);
      message = 'Something went wrong on the server.';
    } else if (status >= 500) {
      console.warn(`${req.method} ${req.path}: ${message}`);
    }
    res.status(status).json({ error: message });
  });

  app.locals.db = db;
  app.locals.backups = backups;
  return app;
}
