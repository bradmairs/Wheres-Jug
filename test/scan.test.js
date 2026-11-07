import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/app.js';
import { matchPsn, foldName } from '../server/psn.js';
import { cleanReading } from '../server/scan.js';

// A stand-in for Ollama. It answers like a vision model reading the Ascension game-over screen
// (round 22, technicallyUNC96 and B-rad6491), with one realistic misread: "B-rad649l".
let ollama;
let ollamaUrl;
let reply;
let lastChat;
let chats = 0;
let rejectThink = false;
const SCOREBOARD = {
  found: true,
  round: 22,
  players: [
    { name: 'technicallyUNC96', points: 33340, kills: 217, downs: 15, revives: 0, headshots: 60 },
    { name: 'B-rad649l', points: 79360, kills: 666, downs: 1, revives: 10, headshots: 160 },
  ],
};

let server;
let base;
let dataDir;

before(async () => {
  ollama = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      res.setHeader('content-type', 'application/json');
      if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'qwen2.5vl:7b' }] }));
      if (req.url === '/api/chat') {
        lastChat = JSON.parse(body);
        chats += 1;
        if (rejectThink && 'think' in lastChat) {
          res.statusCode = 400;
          return res.end(JSON.stringify({ error: 'invalid think value' }));
        }
        if (lastChat.model !== 'qwen2.5vl:7b') {
          res.statusCode = 404;
          return res.end(JSON.stringify({ error: `model "${lastChat.model}" not found, try pulling it first` }));
        }
        return res.end(JSON.stringify({ message: { role: 'assistant', content: typeof reply === 'string' ? reply : JSON.stringify(reply) } }));
      }
      res.statusCode = 404;
      res.end('{}');
    });
  }).listen(0);
  await new Promise((r) => ollama.once('listening', r));
  ollamaUrl = `http://127.0.0.1:${ollama.address().port}`;

  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wheres-jug-scan-'));
  server = createApp({ dataDir }).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  server.close();
  ollama.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

function client() {
  let cookie = '';
  return async (method, url, body) => {
    const opts = { method, headers: {} };
    if (cookie) opts.headers.cookie = cookie;
    if (body instanceof FormData) opts.body = body;
    else if (body !== undefined) {
      opts.headers['content-type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    const res = await fetch(base + url, opts);
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, body: await res.json().catch(() => null) };
  };
}
const admin = client();
const justin = client();
const ids = {};
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const shot = () => {
  const fd = new FormData();
  fd.set('image', new Blob([PNG], { type: 'image/png' }), 'gameover.png');
  return fd;
};

test('name matching tolerates misreads but not ambiguity', () => {
  const users = [{ id: 1, psn_username: 'B-rad6491' }, { id: 2, psn_username: 'technicallyUNC96' }];
  assert.equal(foldName('B-rad649l'), foldName('b_RAD6491'));
  assert.equal(matchPsn('B-rad6491', users).user.id, 1);
  assert.equal(matchPsn('B-rad6491', users).exact, true);
  assert.equal(matchPsn('Brad649I', users).user.id, 1, 'dash dropped, I for 1');
  assert.equal(matchPsn('technica11yUNC9G', users).user.id, 2, 'one wrong character on a long name');
  assert.equal(matchPsn('SomeoneElse', users), null);
  assert.equal(matchPsn('', users), null);
  // Two equally close accounts: no guess.
  assert.equal(matchPsn('Brad649', [{ id: 1, psn_username: 'Brad6491' }, { id: 2, psn_username: 'Brad6492' }]), null);
});

test('model replies are cleaned before use', () => {
  const r = cleanReading('```json\n{"found":true,"round":22,"players":[{"name":" X ","points":"1,200","kills":-1,"downs":2,"revives":0,"headshots":9}]}\n```');
  assert.deepEqual(r, { found: true, round: 22, players: [{ name: 'X', points: 1200, kills: null, downs: 2, revives: 0, headshots: 9 }] });
  assert.equal(cleanReading('not json'), null);
  assert.equal(cleanReading('<think>the round looks like 22…</think>\n{"found":true,"round":22,"players":[]}').round, 22);
  assert.equal(cleanReading({ found: false, round: -1, players: [] }).found, false);
  assert.equal(cleanReading({ found: true, round: 9, players: Array(6).fill({ name: 'p', points: 1 }) }).players.length, 4);
});

test('setup: survivors with PSN usernames', async () => {
  await admin('POST', '/api/setup', { username: 'brad', password: 'element115', displayName: 'Brad' });
  ids.justin = (await admin('POST', '/api/admin/users', {
    username: 'justin', password: 'password1', displayName: 'Justin', psnUsername: 'technicallyUNC96',
  })).body.user.id;
  ids.aaron = (await admin('POST', '/api/admin/users', { username: 'aaron', password: 'password1', displayName: 'Aaron' })).body.user.id;
  await justin('POST', '/api/login', { username: 'justin', password: 'password1' });

  // Brad sets his own on his account page.
  const me = await admin('PATCH', '/api/me', { psnUsername: 'B-rad6491' });
  assert.equal(me.body.user.psnUsername, 'B-rad6491');
  // Invalid, duplicate (any case) and clearing.
  assert.equal((await justin('PATCH', '/api/me', { psnUsername: 'x' })).status, 400);
  assert.equal((await justin('PATCH', '/api/me', { psnUsername: '1abc' })).status, 400);
  assert.equal((await justin('PATCH', '/api/me', { psnUsername: 'b-RAD6491' })).status, 409);
  assert.equal((await admin('PATCH', `/api/admin/users/${ids.aaron}`, { psnUsername: 'aaron_z' })).body.user.psnUsername, 'aaron_z');
  assert.equal((await admin('PATCH', `/api/admin/users/${ids.aaron}`, { psnUsername: '' })).body.user.psnUsername, null);
  // Editing other details leaves it alone.
  assert.equal((await justin('PATCH', '/api/me', { displayName: 'Justin' })).body.user.psnUsername, 'technicallyUNC96');
});

test('reading a screenshot is off until an admin sets up Ollama', async () => {
  assert.equal((await justin('GET', '/api/config')).body.scanEnabled, false);
  assert.equal((await justin('POST', '/api/scan', shot())).status, 503);
  assert.equal((await justin('PUT', '/api/admin/settings', { scanEnabled: true })).status, 403);
  assert.equal((await admin('PUT', '/api/admin/settings', { ollamaUrl: 'not a url' })).status, 400);

  const test1 = (await admin('POST', '/api/admin/scan/test', { url: ollamaUrl, model: 'llava:13b' })).body;
  assert.equal(test1.ok, false);
  assert.match(test1.message, /ollama pull llava:13b/);
  const test2 = (await admin('POST', '/api/admin/scan/test', { url: ollamaUrl, model: 'qwen2.5vl:7b' })).body;
  assert.equal(test2.ok, true);

  await admin('PUT', '/api/admin/settings', { ollamaUrl: `${ollamaUrl}/`, ollamaModel: 'qwen2.5vl:7b', scanEnabled: true });
  assert.deepEqual((await admin('GET', '/api/admin/settings')).body,
    { ollamaUrl, ollamaModel: 'qwen2.5vl:7b', scanEnabled: true });
  assert.equal((await justin('GET', '/api/config')).body.scanEnabled, true);
});

test('a game-over screenshot is read and matched to survivors', async () => {
  reply = SCOREBOARD;
  assert.equal((await client()('POST', '/api/scan', shot())).status, 401);
  const res = await justin('POST', '/api/scan', shot());
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.round, 22);
  const [j, b] = res.body.players;
  assert.deepEqual([j.name, j.points, j.kills, j.downs], ['technicallyUNC96', 33340, 217, 15]);
  assert.equal(j.match.username, 'justin');
  assert.equal(j.match.exact, true);
  assert.deepEqual([b.name, b.points, b.kills, b.downs, b.headshots], ['B-rad649l', 79360, 666, 1, 160]);
  assert.equal(b.match.username, 'brad', 'the misread name still finds Brad');
  assert.equal(b.match.exact, false);

  // What was sent to Ollama: the image, a JSON schema and a deterministic setting.
  assert.equal(lastChat.messages[0].images[0], PNG.toString('base64'));
  assert.equal(lastChat.format.type, 'object');
  assert.equal(lastChat.options.temperature, 0);
  assert.equal(lastChat.think, false, 'thinking is turned off');
  assert.equal(lastChat.stream, false);

  // An unknown name comes back unmatched (a guest).
  reply = { ...SCOREBOARD, players: [{ name: 'RandomGuy', points: 5, kills: 1, downs: 0, revives: 0, headshots: 0 }] };
  assert.equal((await justin('POST', '/api/scan', shot())).body.players[0].match, null);
});

test('an Ollama that rejects the think setting is asked again without it', async () => {
  reply = SCOREBOARD;
  rejectThink = true;
  const before = chats;
  const res = await admin('POST', '/api/scan', shot());
  rejectThink = false;
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.round, 22);
  assert.equal(chats - before, 2);
  assert.equal('think' in lastChat, false);
});

test('bad replies and failures give clear errors', async () => {
  reply = { found: false, round: -1, players: [] };
  assert.equal((await admin('POST', '/api/scan', shot())).status, 422);
  reply = 'I think the round is 22';
  assert.equal((await admin('POST', '/api/scan', shot())).status, 502);

  await admin('PUT', '/api/admin/settings', { ollamaModel: 'llava:13b' });
  const missing = await admin('POST', '/api/scan', shot());
  assert.equal(missing.status, 502);
  assert.match(missing.body.error, /ollama pull llava:13b/);

  await admin('PUT', '/api/admin/settings', { ollamaUrl: 'http://127.0.0.1:9', ollamaModel: 'qwen2.5vl:7b' });
  const down = await admin('POST', '/api/scan', shot());
  assert.equal(down.status, 502);
  assert.match(down.body.error, /couldn't be reached/);

  const notImage = new FormData();
  notImage.set('image', new Blob(['<svg/>'], { type: 'image/svg+xml' }), 'x.svg');
  await admin('PUT', '/api/admin/settings', { ollamaUrl });
  assert.equal((await admin('POST', '/api/scan', notImage)).status, 400);
});

test('scans are rate limited per survivor', async () => {
  reply = SCOREBOARD;
  const statuses = [];
  for (let i = 0; i < 6; i++) statuses.push((await justin('POST', '/api/scan', shot())).status);
  assert.ok(statuses.includes(429));
});
