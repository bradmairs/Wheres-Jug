import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/app.js';

let server;
let base;
let dataDir;

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wheres-jug-test-'));
  server = createApp({ dataDir }).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  server.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

// Minimal cookie-jar client.
function client() {
  let cookie = '';
  return async (method, url, body, headers = {}) => {
    const opts = { method, headers: { ...headers } };
    if (cookie) opts.headers.cookie = cookie;
    if (body instanceof FormData) opts.body = body;
    else if (body !== undefined) {
      opts.headers['content-type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    const res = await fetch(base + url, opts);
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* csv etc. */ }
    return { status: res.status, body: json, text };
  };
}

const admin = client();
const alice = client();
const anon = client();
let aliceId;
let bobId;

test('first run requires setup and creates the admin', async () => {
  const config = (await anon('GET', '/api/config')).body;
  assert.equal(config.needsSetup, true);
  assert.equal(config.version, fs.readFileSync(new URL('../VERSION', import.meta.url), 'utf8').trim());
  const res = await admin('POST', '/api/setup', { username: 'boss', password: 'element115', displayName: 'Richtofen' });
  assert.equal(res.status, 201);
  assert.equal(res.body.user.role, 'admin');
  assert.equal((await anon('POST', '/api/setup', { username: 'x', password: 'abcdefg' })).status, 409);
  assert.equal((await anon('GET', '/api/config')).body.needsSetup, false);
});

test('admin creates logins; players cannot', async () => {
  const a = await admin('POST', '/api/admin/users', { username: 'alice', password: 'jugger123', displayName: 'Dempsey' });
  assert.equal(a.status, 201);
  aliceId = a.body.user.id;
  const b = await admin('POST', '/api/admin/users', { username: 'bob', password: 'speedcola', displayName: 'Nikolai' });
  bobId = b.body.user.id;
  assert.equal((await admin('POST', '/api/admin/users', { username: 'ALICE', password: 'whatever1' })).status, 409);

  assert.equal((await alice('POST', '/api/login', { username: 'alice', password: 'nope' })).status, 401);
  assert.equal((await alice('POST', '/api/login', { username: 'alice', password: 'jugger123' })).status, 200);
  assert.equal((await alice('GET', '/api/admin/users')).status, 403);
  assert.equal((await anon('GET', '/api/admin/users')).status, 401);
});

test('lists all 20 Black Ops 1 & 2 maps', async () => {
  const { body } = await anon('GET', '/api/maps');
  assert.equal(body.maps.length, 20);
  assert.equal(body.maps.filter((m) => m.game === 'bo1').length, 11);
  assert.equal(body.maps.filter((m) => m.game === 'bo2').length, 9);
  assert.ok(body.maps.every((m) => m.image.startsWith('/img/maps/')));
});

test('logs solo and co-op runs and ranks them', async () => {
  assert.equal((await anon('POST', '/api/scores', { mapId: 'moon', playerCount: 1, round: 30 })).status, 401);

  const r1 = await alice('POST', '/api/scores', { mapId: 'moon', playerCount: 1, round: 31, kills: 2000, time: '2:10:00' });
  assert.equal(r1.status, 201, JSON.stringify(r1.body));
  assert.equal(r1.body.score.timeSeconds, 7800);
  await alice('POST', '/api/scores', { mapId: 'moon', playerCount: 1, round: 25 });
  await admin('POST', '/api/scores', { mapId: 'moon', playerCount: 1, round: 31, time: '1:50:00' });

  const coop = await alice('POST', '/api/scores', {
    mapId: 'moon', playerCount: 3, round: 40, easterEgg: true,
    teammates: [{ userId: bobId }, { name: 'Takeo' }],
  });
  assert.equal(coop.status, 201, JSON.stringify(coop.body));
  assert.deepEqual(coop.body.score.teammates.map((t) => t.name), ['Nikolai', 'Takeo']);
  assert.equal(coop.body.score.easterEgg, true);

  const board = {
    solo: (await anon('GET', '/api/maps/moon/board?mode=solo')).body.rows,
    coop: (await anon('GET', '/api/maps/moon/board?mode=coop')).body.rows,
  };
  // Best-per-player: alice's 25 is hidden; tie at 31 broken by faster time.
  assert.deepEqual(board.solo.map((s) => [s.player.name, s.round]), [['Richtofen', 31], ['Dempsey', 31]]);
  assert.equal(board.coop[0].round, 40);
  const all = (await anon('GET', '/api/maps/moon/board?mode=solo&best=0')).body;
  assert.equal(all.rows.length, 3);
  assert.equal(all.total, 3);

  // Co-op run shows up on the teammate's profile, with a record.
  const bob = (await anon('GET', `/api/players/${bobId}`)).body;
  assert.equal(bob.runs.length, 1);
  assert.equal(bob.bests.find((b) => b.mapId === 'moon').coopRecord, true);
  assert.ok(bob.achievements.find((a) => a.id === 'ee-hunter').unlocked);
});

test('co-op runs keep optional kills/points/downs for each squad member', async () => {
  const res = await alice('POST', '/api/scores', {
    mapId: 'origins', playerCount: 3, round: 30,
    playerStats: { kills: 900, points: 250000, downs: 1 },
    teammates: [{ userId: bobId, kills: 700, downs: 2 }, { name: 'Takeo', points: 180000 }],
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const s = res.body.score;
  assert.deepEqual([s.player.kills, s.player.points, s.player.downs], [900, 250000, 1]);
  assert.deepEqual(s.teammates.map((t) => [t.name, t.kills, t.points, t.downs]),
    [['Nikolai', 700, null, 2], ['Takeo', null, 180000, null]]);
  // Blank team totals are filled from the squad.
  assert.deepEqual([s.kills, s.points, s.downs], [1600, 430000, 3]);

  // Explicit totals win, and members can be left blank entirely.
  const explicit = await alice('POST', '/api/scores', {
    mapId: 'origins', playerCount: 2, round: 12, kills: 5000, teammates: [{ name: 'Takeo', kills: 10 }],
  });
  assert.equal(explicit.body.score.kills, 5000);
  assert.equal(explicit.body.score.player.kills, null);

  // Profiles count each member's own kills when they were entered.
  const bob = (await anon('GET', `/api/players/${bobId}`)).body;
  const originsRun = bob.runs.find((r) => r.id === s.id);
  assert.equal(originsRun.teammates.find((t) => t.userId === bobId).kills, 700);
  assert.equal(bob.player.totalKills, 700 + (bob.runs.filter((r) => r.id !== s.id).reduce((a, r) => a + (r.kills ?? 0), 0)));

  assert.equal((await alice('POST', '/api/scores', {
    mapId: 'origins', playerCount: 2, round: 5, teammates: [{ name: 'X', kills: -4 }],
  })).status, 400);

  // Clean up so later ranking tests are unaffected.
  await alice('DELETE', `/api/scores/${s.id}`);
  await alice('DELETE', `/api/scores/${explicit.body.score.id}`);
});

test('rejects invalid runs', async () => {
  const bad = [
    { mapId: 'nope', playerCount: 1, round: 5 },
    { mapId: 'moon', playerCount: 1 },
    { mapId: 'moon', playerCount: 5, round: 5 },
    { mapId: 'moon', playerCount: 2, round: 5, teammates: [{ name: 'a' }, { name: 'b' }] },
    { mapId: 'moon', playerCount: 1, round: 5, proofUrl: 'javascript:alert(1)' },
    { mapId: 'moon', playerCount: 1, round: 5, time: '1:99' },
    { mapId: 'moon', playerCount: 1, round: 5, userId: bobId },
    { mapId: 'dead-ops-arcade', playerCount: 1 },
  ];
  for (const body of bad) {
    const res = await alice('POST', '/api/scores', body);
    assert.ok(res.status === 400 || res.status === 403, `${JSON.stringify(body)} -> ${res.status}`);
  }
});

test('dead ops arcade ranks by points', async () => {
  await alice('POST', '/api/scores', { mapId: 'dead-ops-arcade', playerCount: 1, points: '1,200,000' });
  await admin('POST', '/api/scores', { mapId: 'dead-ops-arcade', playerCount: 1, points: 900000 });
  const solo = (await anon('GET', '/api/maps/dead-ops-arcade/board')).body.rows;
  assert.deepEqual(solo.map((s) => s.points), [1200000, 900000]);
});

test('only owners and admins can edit/delete; edits clear verification', async () => {
  const run = (await alice('POST', '/api/scores', { mapId: 'origins', playerCount: 1, round: 20 })).body.score;
  const bob = client();
  await bob('POST', '/api/login', { username: 'bob', password: 'speedcola' });
  assert.equal((await bob('PUT', `/api/scores/${run.id}`, { playerCount: 1, round: 99 })).status, 403);
  assert.equal((await bob('DELETE', `/api/scores/${run.id}`)).status, 403);

  assert.equal((await admin('POST', `/api/scores/${run.id}/verify`, { verified: true })).status, 200);
  const edited = await alice('PUT', `/api/scores/${run.id}`, { playerCount: 1, round: 21 });
  assert.equal(edited.body.score.round, 21);
  assert.equal(edited.body.score.verified, false);
  assert.equal((await alice('POST', `/api/scores/${run.id}/verify`, { verified: true })).status, 403);
  assert.equal((await admin('DELETE', `/api/scores/${run.id}`)).status, 200);
});

test('proof screenshots upload as multipart', async () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
  const fd = new FormData();
  fd.set('mapId', 'buried');
  fd.set('playerCount', '1');
  fd.set('round', '15');
  fd.set('proofImage', new Blob([png], { type: 'image/png' }), 'proof.png');
  const res = await alice('POST', '/api/scores', fd);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.match(res.body.score.proofImage, /^\/uploads\/[a-f0-9]+\.png$/);
  const img = await fetch(base + res.body.score.proofImage);
  assert.equal(img.status, 200);

  const svg = new FormData();
  svg.set('mapId', 'buried');
  svg.set('playerCount', '1');
  svg.set('round', '15');
  svg.set('proofImage', new Blob(['<svg/>'], { type: 'image/svg+xml' }), 'x.svg');
  assert.equal((await alice('POST', '/api/scores', svg)).status, 400);
});

test('cross-site writes are blocked', async () => {
  const res = await alice('POST', '/api/scores', { mapId: 'moon', playerCount: 1, round: 2 }, { origin: 'https://evil.example' });
  assert.equal(res.status, 403);
});

test('disabling a login ends its sessions; last admin is protected', async () => {
  assert.equal((await admin('PATCH', `/api/admin/users/${aliceId}`, { disabled: true })).status, 200);
  assert.equal((await alice('GET', '/api/me')).body.user, null);
  assert.equal((await alice('POST', '/api/login', { username: 'alice', password: 'jugger123' })).status, 403);
  await admin('PATCH', `/api/admin/users/${aliceId}`, { disabled: false, password: 'newpass1' });
  assert.equal((await alice('POST', '/api/login', { username: 'alice', password: 'newpass1' })).status, 200);

  const me = (await admin('GET', '/api/me')).body.user;
  assert.equal((await admin('PATCH', `/api/admin/users/${me.id}`, { role: 'player' })).status, 400);
  assert.equal((await admin('DELETE', `/api/admin/users/${me.id}`)).status, 400);
});

test('deleting a user keeps co-op runs readable for teammates', async () => {
  assert.equal((await admin('DELETE', `/api/admin/users/${bobId}`)).status, 200);
  const coop = (await anon('GET', '/api/maps/moon/board?mode=coop')).body.rows;
  assert.deepEqual(coop[0].teammates.map(({ userId, name }) => ({ userId, name })),
    [{ userId: null, name: 'Nikolai' }, { userId: null, name: 'Takeo' }]);
});

test('private mode hides leaderboards from guests', async () => {
  await admin('PUT', '/api/admin/settings', { publicView: false, siteName: 'Group 935' });
  assert.equal((await anon('GET', '/api/maps')).status, 401);
  assert.equal((await anon('GET', '/api/config')).body.siteName, 'Group 935');
  assert.equal((await alice('GET', '/api/maps')).status, 200);
  await admin('PUT', '/api/admin/settings', { publicView: true });
  assert.equal((await anon('GET', '/api/maps')).status, 200);
});

test('map image override and CSV export', async () => {
  const set = await admin('POST', '/api/admin/maps/moon/image', { url: 'https://example.com/moon.jpg' });
  assert.equal(set.body.image, 'https://example.com/moon.jpg');
  assert.equal((await admin('POST', '/api/admin/maps/moon/image', { url: 'http://insecure/x.jpg' })).status, 400);
  const reset = await admin('DELETE', '/api/admin/maps/moon/image');
  assert.equal(reset.body.image, '/img/maps/moon.svg');

  const csv = await anon('GET', '/api/maps/moon/scores.csv');
  assert.equal(csv.status, 200);
  assert.match(csv.text.split('\n')[0], /^Rank,Player,Players/);
});

test('stats endpoint summarises everything', async () => {
  const { body } = await anon('GET', '/api/stats');
  assert.equal(body.highest.round, 40);
  assert.ok(body.totals.runs >= 5);
  assert.ok(body.recent.length > 0);
});
