// "Fill from screenshot": a photo of the Zombies game-over scoreboard is read by a vision model
// running in Ollama, and the names on it are matched to survivors by PSN username.
// The image goes only to the Ollama server set in Admin → Settings.
import multer from 'multer';
import { matchPsn } from './psn.js';

const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const TIMEOUT_MS = 180_000;
const STATS = ['points', 'kills', 'downs', 'revives', 'headshots'];
const MAX = { points: 2_000_000_000, kills: 1_000_000_000, downs: 100_000, revives: 100_000, headshots: 1_000_000_000 };

// Ollama turns this schema into a grammar, so the reply is always this shape.
// Unreadable numbers come back as -1 (plain integers are better supported than nullable ones).
const SCHEMA = {
  type: 'object',
  properties: {
    found: { type: 'boolean' },
    round: { type: 'integer' },
    players: {
      type: 'array',
      items: {
        type: 'object',
        properties: Object.fromEntries([['name', { type: 'string' }], ...STATS.map((k) => [k, { type: 'integer' }])]),
        required: ['name', ...STATS],
      },
    },
  },
  required: ['found', 'round', 'players'],
};

const PROMPT = `This image is a photo or screenshot of the end-of-game scoreboard from Call of Duty: Black Ops or Black Ops II Zombies.
It usually says "GAME OVER" and "You Survived N Rounds", above a table with one row per player and the columns Points, Kills, Downs, Revives and Headshots.

Read it exactly and reply with JSON:
- "found": true only if this really is a Zombies game-over scoreboard.
- "round": the N in "You Survived N Rounds", or -1 if you can't see it.
- "players": one object per scoreboard row, top to bottom, with "name" (the player's gamertag exactly as shown, keeping capitals, digits, dashes and underscores) and the numbers "points", "kills", "downs", "revives" and "headshots". Use -1 for any number you can't read.
Never invent players or numbers. If it isn't a scoreboard, reply with found false, round -1 and an empty players list.`;

function cleanNumber(v, max) {
  const n = typeof v === 'string' ? Number(v.replace(/[,\s]/g, '')) : v;
  return Number.isInteger(n) && n >= 0 && n <= max ? n : null;
}

// Turns the model's reply into something safe to show and prefill, whatever it said.
export function cleanReading(raw) {
  let data = raw;
  if (typeof raw === 'string') {
    // Thinking that leaks into the reply (older Ollama, or a model ignoring think: false) is dropped.
    const text = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '');
    try {
      data = JSON.parse(text);
    } catch {
      return null;
    }
  }
  if (!data || typeof data !== 'object') return null;
  const players = (Array.isArray(data.players) ? data.players : [])
    .map((p) => ({
      name: String(p?.name ?? '').trim().slice(0, 32),
      ...Object.fromEntries(STATS.map((k) => [k, cleanNumber(p?.[k], MAX[k])])),
    }))
    .filter((p) => p.name)
    .slice(0, 4);
  return {
    found: data.found !== false && (players.length > 0 || cleanNumber(data.round, 1000) != null),
    round: cleanNumber(data.round, 1000) || null,
    players,
  };
}

export async function askOllama({ url, model, image }) {
  const deadline = AbortSignal.timeout(TIMEOUT_MS);
  const chat = async (think) => {
    try {
      const res = await fetch(`${url.replace(/\/+$/, '')}/api/chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model,
          stream: false,
          // Reading a scoreboard needs no reasoning: thinking models (qwen3.5, …) answer far faster with it off.
          ...(think === false ? { think: false } : {}),
          format: SCHEMA,
          options: { temperature: 0 },
          messages: [{ role: 'user', content: PROMPT, images: [image.toString('base64')] }],
        }),
        signal: deadline,
      });
      return { res, body: await res.json().catch(() => ({})) };
    } catch (err) {
      const why = err.name === 'TimeoutError' ? 'it took longer than 3 minutes to answer' : "it couldn't be reached";
      throw Object.assign(new Error(`Couldn't read the screenshot: the Ollama server at ${url} ${why}.`), { status: 502, expose: true });
    }
  };
  let { res, body } = await chat(false);
  // An Ollama that doesn't accept the think setting gets the request again without it.
  if (res.status === 400 && /think/i.test(body.error ?? '')) ({ res, body } = await chat(undefined));
  if (!res.ok) {
    const missing = res.status === 404 || /not found/i.test(body.error ?? '');
    throw Object.assign(new Error(missing
      ? `Ollama doesn't have the model “${model}” yet. Pull it on the Ollama server with: ollama pull ${model}`
      : `Ollama couldn't read the screenshot: ${body.error ?? `HTTP ${res.status}`}`), { status: 502, expose: true });
  }
  return body.message?.content ?? '';
}

export function registerScanRoutes(api, admin, ctx) {
  const { db, fail, requireUser, scanSettings } = ctx;
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 12 * 1024 * 1024, files: 1 },
    fileFilter: (_req, file, cb) => cb(null, IMAGE_TYPES.has(file.mimetype)),
  });
  // A vision model is slow and heavy: a few reads per minute per person is plenty.
  const recent = new Map();
  const allowScan = (userId) => {
    const now = Date.now();
    const times = (recent.get(userId) ?? []).filter((t) => now - t < 60_000);
    if (times.length >= 5) return false;
    recent.set(userId, [...times, now]);
    return true;
  };

  api.post('/scan', requireUser, upload.single('image'), async (req, res) => {
    const { enabled, url, model } = scanSettings();
    if (!enabled) fail(503, 'Reading screenshots is turned off. An admin can set it up in Admin → Settings.');
    if (!req.file) fail(400, 'Choose a PNG, JPEG or WebP screenshot.');
    if (!allowScan(req.user.id)) fail(429, 'Slow down — wait a minute before reading another screenshot.');

    const reading = cleanReading(await askOllama({ url, model, image: req.file.buffer }));
    if (!reading) fail(502, "The model's answer didn't make sense. Try a sharper, straighter photo of the scoreboard.");
    if (!reading.found) fail(422, "That doesn't look like a Zombies game-over scoreboard. Try a clearer photo.");

    const withPsn = db.prepare('SELECT * FROM users WHERE psn_username IS NOT NULL AND disabled = 0').all();
    res.json({
      round: reading.round,
      players: reading.players.map((p) => {
        const m = matchPsn(p.name, withPsn);
        return {
          ...p,
          match: m && {
            id: m.user.id, displayName: m.user.display_name, username: m.user.username,
            psnUsername: m.user.psn_username, perk: m.user.perk, exact: m.exact,
          },
        };
      }),
      model,
    });
  });

  // Checks the Ollama server answers and has the chosen model.
  admin.post('/scan/test', async (req, res) => {
    const { url, model } = { ...scanSettings(), ...req.body };
    if (!url) fail(400, 'Enter the Ollama server address first.');
    let tags;
    try {
      const r = await fetch(`${String(url).replace(/\/+$/, '')}/api/tags`, { signal: AbortSignal.timeout(10_000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      tags = await r.json();
    } catch (err) {
      return res.json({ ok: false, message: `Couldn't reach Ollama at ${url} (${err.message}).` });
    }
    const models = (tags.models ?? []).map((m) => m.name);
    const has = models.some((n) => n === model || n === `${model}:latest` || (!model.includes(':') && n.startsWith(`${model}:`)));
    res.json({
      ok: has,
      models,
      message: has ? `Connected — ${model} is ready.` : `Connected, but ${model} isn't installed. Run: ollama pull ${model}`,
    });
  });
}
