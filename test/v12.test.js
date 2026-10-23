import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../server/app.js';

let server;
let base;
let dataDir;

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wheres-jug-v12-'));
  server = createApp({ dataDir }).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  server.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

function client() {
  let cookie = '';
  const call = async (method, url, body) => {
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
    const buf = Buffer.from(await res.arrayBuffer());
    let json = null;
    try { json = JSON.parse(buf.toString()); } catch { /* binary */ }
    return { status: res.status, body: json, buf };
  };
  return call;
}

const admin = client();
const alice = client();
const bob = client();
const anon = client();
const ids = {};
const run = (who, body) => who('POST', '/api/scores', body).then((r) => {
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.score;
});

test('setup: admin and two players', async () => {
  await admin('POST', '/api/setup', { username: 'boss', password: 'element115', displayName: 'Richtofen' });
  for (const [u, d] of [['alice', 'Dempsey'], ['bob', 'Nikolai']]) {
    ids[u] = (await admin('POST', '/api/admin/users', { username: u, password: 'password1', displayName: d })).body.user.id;
  }
  await alice('POST', '/api/login', { username: 'alice', password: 'password1' });
  await bob('POST', '/api/login', { username: 'bob', password: 'password1' });
});

test('SQL ranking matches the documented order, with paging', async () => {
  // Same round: faster time wins; no time ranks after a time; then points.
  const made = [];
  for (const [round, time, points] of [[30, null, 900], [30, '2:00:00', 100], [30, '1:30:00', 50], [31, null, null],
    [30, '1:30:00', 80], [12, '0:40:00', 5], [30, null, 1000]]) {
    made.push(await run(admin, { mapId: 'kino-der-toten', playerCount: 1, round, time, points }));
  }
  const all = (await anon('GET', '/api/maps/kino-der-toten/board?best=0')).body;
  const expected = [...made].sort((a, b) => (b.round - a.round)
    || ((a.timeSeconds ?? Infinity) - (b.timeSeconds ?? Infinity))
    || ((b.points ?? -1) - (a.points ?? -1)) || a.id - b.id).map((s) => s.id);
  assert.deepEqual(all.rows.map((s) => s.id), expected);
  assert.deepEqual(all.rows.map((s) => s.rank), [1, 2, 3, 4, 5, 6, 7]);

  const page2 = (await anon('GET', '/api/maps/kino-der-toten/board?best=0&limit=3&offset=3')).body;
  assert.equal(page2.total, 7);
  assert.deepEqual(page2.rows.map((s) => s.id), expected.slice(3, 6));
  assert.deepEqual(page2.rows.map((s) => s.rank), [4, 5, 6]);

  // The map record is the board's first row.
  const maps = (await anon('GET', '/api/maps')).body.maps;
  assert.equal(maps.find((m) => m.id === 'kino-der-toten').solo.id, expected[0]);
  assert.equal(maps.find((m) => m.id === 'kino-der-toten').runs, 7);
});

test('co-op board filters by size and platform on the server', async () => {
  await run(alice, { mapId: 'moon', playerCount: 2, round: 20, platform: 'PC', teammates: [{ userId: ids.bob }] });
  await run(alice, { mapId: 'moon', playerCount: 3, round: 25, platform: 'PS5', teammates: [{ name: 'Takeo' }] });
  const size3 = (await anon('GET', '/api/maps/moon/board?mode=coop&size=3')).body;
  assert.deepEqual(size3.rows.map((s) => s.round), [25]);
  const pc = (await anon('GET', '/api/maps/moon/board?mode=coop&platform=PC')).body;
  assert.deepEqual(pc.rows.map((s) => s.round), [20]);
});

test('monthly and seasonal boards', async () => {
  for (const [date, round] of [['2025-01-15', 40], ['2025-02-03', 35], ['2025-05-20', 50]]) {
    await run(alice, { mapId: 'origins', playerCount: 1, round, achievedOn: date });
  }
  const today = await run(alice, { mapId: 'origins', playerCount: 1, round: 10 });
  const board = (period) => anon('GET', `/api/maps/origins/board?best=0&period=${period}`).then((r) => r.body.rows.map((s) => s.round));
  assert.deepEqual(await board('all'), [50, 40, 35, 10]);
  assert.deepEqual(await board('2025-02'), [35]);
  assert.deepEqual(await board('2025-Q1'), [40, 35]);
  assert.deepEqual(await board('2025-Q2'), [50]);
  assert.deepEqual(await board('month'), [10]);
  assert.equal((await anon('GET', '/api/maps/origins/board?period=nope')).status, 400);

  const info = (await anon('GET', '/api/maps/origins')).body;
  assert.equal(info.periods.months[0], info.periods.month);
  assert.ok(info.periods.months.includes('2025-05'));
  assert.match(info.periods.season, /^\d{4}-Q[1-4]$/);

  const stats = (await anon('GET', '/api/stats')).body;
  const top = stats.month.top;
  assert.ok(top.length > 0 && top.length <= 5);
  assert.ok(top.every((s) => (s.achievedOn ?? s.createdAt).startsWith(stats.month.period)));
  assert.ok(top.every((s) => s.mapId !== 'dead-ops-arcade'));
  assert.deepEqual(top.map((s) => s.round), [...top.map((s) => s.round)].sort((x, y) => y - x));
  assert.ok(top[0].round >= today.round);
});

test('characters per squad member, validated per map', async () => {
  const solo = await run(alice, { mapId: 'mob-of-the-dead', playerCount: 1, round: 30, playerStats: { character: 'Weasel' } });
  assert.equal(solo.player.character, 'Weasel');
  const coop = await run(alice, {
    mapId: 'mob-of-the-dead', playerCount: 3, round: 22,
    playerStats: { character: 'Finn', kills: 300 },
    teammates: [{ userId: ids.bob, character: 'Sal' }, { name: 'Guest', character: 'Billy' }],
  });
  assert.deepEqual([coop.player.character, ...coop.teammates.map((t) => t.character)], ['Finn', 'Sal', 'Billy']);
  assert.equal(coop.teammates[0].username, 'bob');

  const bad = [
    { playerStats: { character: 'Dempsey' } },
    { playerCount: 2, playerStats: { character: 'Finn' }, teammates: [{ name: 'X', character: 'Finn' }] },
  ];
  for (const b of bad) {
    assert.equal((await alice('POST', '/api/scores', { mapId: 'mob-of-the-dead', playerCount: 1, round: 5, ...b })).status, 400);
  }
  assert.equal((await alice('POST', '/api/scores', {
    mapId: 'nuketown-zombies', playerCount: 1, round: 5, playerStats: { character: 'Dempsey' },
  })).status, 400);

  const profile = (await anon('GET', `/api/players/${ids.alice}`)).body;
  const weasel = profile.characters.find((c) => c.character === 'Weasel');
  assert.deepEqual([weasel.runs, weasel.highestRound], [1, 30]);
  assert.equal(profile.characters.find((c) => c.character === 'Finn').kills, 300);
  const bobProfile = (await anon('GET', `/api/players/${ids.bob}`)).body;
  assert.ok(bobProfile.characters.some((c) => c.character === 'Sal'));
});

test('editing can move a run to another map', async () => {
  const s = await run(alice, { mapId: 'moon', playerCount: 1, round: 8, easterEgg: true });
  assert.equal(s.easterEgg, true);
  const moved = await alice('PUT', `/api/scores/${s.id}`, { mapId: 'town', playerCount: 1, round: 8, easterEgg: true });
  assert.equal(moved.status, 200, JSON.stringify(moved.body));
  assert.equal(moved.body.score.mapId, 'town');
  assert.equal(moved.body.score.easterEgg, false, 'Town has no main Easter egg');
  assert.equal((await alice('PUT', `/api/scores/${s.id}`, { mapId: 'nope', playerCount: 1, round: 8 })).status, 400);
});

test('profile runs are paginated and keep a full timeline for charts', async () => {
  const first = (await anon('GET', `/api/players/${ids.alice}`)).body;
  assert.ok(first.total > first.runs.length || first.runs.length <= 25);
  assert.equal(first.timeline.length, first.total);
  const second = (await anon('GET', `/api/players/${ids.alice}/runs?offset=2&limit=2`)).body;
  assert.deepEqual(second.runs.map((r) => r.id), [...first.timeline].sort((a, b) => b.id - a.id).slice(2, 4).map((r) => r.id));
});

test('comments and reactions', async () => {
  const s = await run(alice, { mapId: 'buried', playerCount: 1, round: 33 });
  assert.equal((await anon('POST', `/api/scores/${s.id}/comments`, { body: 'nice' })).status, 401);
  let social = (await bob('POST', `/api/scores/${s.id}/comments`, { body: 'Leroy carried you' })).body;
  assert.equal(social.comments[0].body, 'Leroy carried you');
  assert.equal((await bob('POST', `/api/scores/${s.id}/comments`, { body: '   ' })).status, 400);
  const commentId = social.comments[0].id;
  assert.equal((await alice('DELETE', `/api/comments/${commentId}`)).status, 403);

  social = (await alice('POST', `/api/scores/${s.id}/reactions`, { emoji: '🔥' })).body;
  assert.deepEqual(social.reactions.find((r) => r.emoji === '🔥'), { emoji: '🔥', count: 1, mine: true });
  social = (await bob('POST', `/api/scores/${s.id}/reactions`, { emoji: '🔥' })).body;
  assert.equal(social.reactions.find((r) => r.emoji === '🔥').count, 2);
  social = (await alice('POST', `/api/scores/${s.id}/reactions`, { emoji: '🔥' })).body;
  assert.deepEqual(social.reactions.find((r) => r.emoji === '🔥'), { emoji: '🔥', count: 1, mine: false });
  assert.equal((await alice('POST', `/api/scores/${s.id}/reactions`, { emoji: '<script>' })).status, 400);

  const row = (await anon('GET', '/api/maps/buried/board')).body.rows[0];
  assert.equal(row.commentCount, 1);
  // Admins can remove anyone's comment, and that gets logged.
  social = (await admin('DELETE', `/api/comments/${commentId}`)).body;
  assert.equal(social.comments.length, 0);
});

test('squad members can ask an admin to verify a run', async () => {
  const s = await run(alice, { mapId: 'die-rise', playerCount: 2, round: 41, teammates: [{ userId: ids.bob }] });
  const outsider = client();
  await admin('POST', '/api/admin/users', { username: 'carl', password: 'password1' });
  await outsider('POST', '/api/login', { username: 'carl', password: 'password1' });
  assert.equal((await outsider('POST', `/api/scores/${s.id}/request-verification`)).status, 403);
  assert.equal((await bob('POST', `/api/scores/${s.id}/request-verification`)).status, 200);

  assert.equal((await admin('GET', '/api/me')).body.pendingVerifications, 1);
  assert.equal((await alice('GET', '/api/me')).body.pendingVerifications, undefined);
  const queue = (await admin('GET', '/api/admin/runs?filter=requested')).body;
  assert.deepEqual(queue.runs.map((r) => r.id), [s.id]);
  assert.equal(queue.runs[0].verifyRequested, true);
  const unverified = (await admin('GET', '/api/admin/runs?filter=unverified&limit=5')).body;
  assert.equal(unverified.runs[0].id, s.id, 'requested runs come first');
  assert.equal(unverified.runs.length, 5);
  assert.ok(unverified.total > 5);

  await admin('POST', `/api/scores/${s.id}/verify`, { verified: true });
  assert.equal((await admin('GET', '/api/me')).body.pendingVerifications, 0);
  assert.equal((await bob('POST', `/api/scores/${s.id}/request-verification`)).status, 400);
});

test('invite links', async () => {
  assert.equal((await alice('POST', '/api/admin/invites', {})).status, 403);
  const { token, invite } = (await admin('POST', '/api/admin/invites', { role: 'player', note: 'For Takeo', days: 3 })).body;
  assert.equal(invite.status, 'active');

  // Works for guests even in private mode.
  await admin('PUT', '/api/admin/settings', { publicView: false });
  const guest = client();
  assert.equal((await guest('GET', `/api/invites/${token}`)).body.note, 'For Takeo');
  assert.equal((await guest('POST', `/api/invites/${token}/accept`, { username: 'alice', password: 'password1' })).status, 409);
  const accepted = await guest('POST', `/api/invites/${token}/accept`, {
    username: 'takeo', displayName: 'Takeo', password: 'banzai99', perk: 'deadshot',
  });
  assert.equal(accepted.status, 201, JSON.stringify(accepted.body));
  assert.equal((await guest('GET', '/api/me')).body.user.username, 'takeo');
  assert.equal((await guest('GET', '/api/maps')).status, 200, 'the new account is logged in');
  await admin('PUT', '/api/admin/settings', { publicView: true });

  const again = client();
  assert.equal((await again('GET', `/api/invites/${token}`)).status, 404);
  assert.equal((await again('POST', `/api/invites/${token}/accept`, { username: 'takeo2', password: 'banzai99' })).status, 404);

  const list = (await admin('GET', '/api/admin/invites')).body.invites;
  assert.equal(list.find((i) => i.id === invite.id).usedBy.name, 'Takeo');

  // Expired and revoked links stop working.
  const old = (await admin('POST', '/api/admin/invites', { days: 1 })).body;
  const db = new DatabaseSync(path.join(dataDir, 'wheres-jug.db'));
  db.prepare('UPDATE invites SET expires_at = 0 WHERE id = ?').run(old.invite.id);
  db.close();
  assert.equal((await anon('GET', `/api/invites/${old.token}`)).status, 404);
  const revoked = (await admin('POST', '/api/admin/invites', {})).body;
  assert.equal((await admin('DELETE', `/api/admin/invites/${revoked.invite.id}`)).status, 200);
  assert.equal((await anon('GET', `/api/invites/${revoked.token}`)).status, 404);
  assert.equal((await admin('DELETE', `/api/admin/invites/${invite.id}`)).status, 400, 'used invites stay on record');
});

test('admin activity log records who changed what', async () => {
  assert.equal((await alice('GET', '/api/admin/activity')).status, 403);
  const { entries, total } = (await admin('GET', '/api/admin/activity?limit=200')).body;
  const actions = entries.map((e) => e.action);
  for (const a of ['user.create', 'run.edit', 'run.verify', 'run.verify-request', 'comment.delete',
    'invite.create', 'invite.accept', 'invite.revoke', 'settings.update']) {
    assert.ok(actions.includes(a), `missing ${a}`);
  }
  assert.equal(total, entries.length);
  const moved = entries.find((e) => e.action === 'run.edit' && e.details?.startsWith('moved from'));
  assert.equal(moved.actorName, 'Dempsey');
  assert.match(moved.target, /Town$/);
  const accept = entries.find((e) => e.action === 'invite.accept');
  assert.equal(accept.actorName, 'Takeo');
});

test('backups: create, download, restore (logs everyone out), upload-restore', async () => {
  const before = (await anon('GET', '/api/stats')).body.totals.runs;
  const { backup } = (await admin('POST', '/api/admin/backups')).body;
  assert.match(backup.name, /-manual\.db$/);
  const dl = await admin('GET', `/api/admin/backups/${backup.name}/download`);
  assert.equal(dl.buf.subarray(0, 15).toString(), 'SQLite format 3');
  assert.equal((await admin('GET', '/api/admin/backups/..%2Fwheres-jug.db/download')).status, 404);
  assert.equal((await alice('GET', '/api/admin/backups')).status, 403);

  // Change something, then restore.
  await run(alice, { mapId: 'farm', playerCount: 1, round: 99 });
  assert.equal((await anon('GET', '/api/stats')).body.totals.runs, before + 1);
  const restored = await admin('POST', `/api/admin/backups/${backup.name}/restore`);
  assert.deepEqual(restored.body, { ok: true, loggedOut: true });
  assert.equal((await anon('GET', '/api/stats')).body.totals.runs, before);
  assert.equal((await alice('GET', '/api/me')).body.user, null, 'sessions are cleared');
  await admin('POST', '/api/login', { username: 'boss', password: 'element115' });
  const names = (await admin('GET', '/api/admin/backups')).body.backups.map((b) => b.reason);
  assert.ok(names.includes('pre-restore'));
  const log = (await admin('GET', '/api/admin/activity')).body.entries;
  assert.equal(log[0].action, 'backup.restore');
  assert.ok(log.some((e) => e.action === 'backup.create'), 'the activity log survives a restore');

  // Restore an uploaded file, including one from before v1.1 (no owner_stats column).
  const oldFile = path.join(dataDir, 'old.db');
  const old = new DatabaseSync(oldFile);
  old.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT, display_name TEXT, password_hash TEXT, role TEXT,
      perk TEXT, disabled INTEGER, created_at TEXT, last_login TEXT);
    CREATE TABLE scores (id INTEGER PRIMARY KEY, map_id TEXT, user_id INTEGER, submitted_by INTEGER, player_count INTEGER,
      round INTEGER, points INTEGER, kills INTEGER, downs INTEGER, time_seconds INTEGER, platform TEXT, teammates TEXT,
      easter_egg INTEGER, proof_url TEXT, proof_image TEXT, notes TEXT, achieved_on TEXT, verified INTEGER,
      created_at TEXT, updated_at TEXT);
  `);
  const adminRow = new DatabaseSync(path.join(dataDir, 'wheres-jug.db'), { readOnly: true })
    .prepare("SELECT * FROM users WHERE username = 'boss'").get();
  old.prepare(`INSERT INTO users VALUES (?, ?, ?, ?, 'admin', 'juggernog', 0, '2024-01-01 00:00:00', NULL)`)
    .run(adminRow.id, 'boss', 'Old Boss', adminRow.password_hash);
  old.prepare(`INSERT INTO scores VALUES (1, 'moon', ?, ?, 1, 77, NULL, NULL, NULL, NULL, NULL, '[]', 0, NULL, NULL, NULL,
    '2024-02-02', 0, '2024-02-02 00:00:00', '2024-02-02 00:00:00')`).run(adminRow.id, adminRow.id);
  old.close();
  const fd = new FormData();
  fd.set('backup', new Blob([fs.readFileSync(oldFile)]), 'old.db');
  const up = await admin('POST', '/api/admin/backups/upload-restore', fd);
  assert.equal(up.status, 200, JSON.stringify(up.body));
  const moon = (await anon('GET', '/api/maps/moon/board')).body.rows;
  assert.deepEqual(moon.map((s) => [s.round, s.player.name, s.player.kills]), [[77, 'Old Boss', null]]);

  // Junk files are rejected and nothing changes.
  await admin('POST', '/api/login', { username: 'boss', password: 'element115' });
  const junk = new FormData();
  junk.set('backup', new Blob(['definitely not sqlite']), 'junk.db');
  const rejected = await admin('POST', '/api/admin/backups/upload-restore', junk);
  assert.equal(rejected.status, 400);
  assert.equal((await anon('GET', '/api/stats')).body.totals.runs, 1);
});

test('PS3 was replaced by PS5, including runs logged as PS3', async () => {
  const fresh = client();
  await fresh('POST', '/api/login', { username: 'boss', password: 'element115' });
  assert.ok((await anon('GET', '/api/config')).body.platforms.includes('PS5'));
  assert.ok(!(await anon('GET', '/api/config')).body.platforms.includes('PS3'));
  assert.equal((await fresh('POST', '/api/scores', { mapId: 'town', playerCount: 1, round: 9, platform: 'PS3' })).status, 400);
  const s = await run(fresh, { mapId: 'town', playerCount: 1, round: 9, platform: 'PS5' });

  // A run stored as PS3 before the change becomes PS5 when the app next opens the database.
  const raw = new DatabaseSync(path.join(dataDir, 'wheres-jug.db'));
  raw.prepare("UPDATE scores SET platform = 'PS3' WHERE id = ?").run(s.id);
  raw.close();
  const reopened = createApp({ dataDir });
  assert.equal(reopened.locals.db.prepare('SELECT platform FROM scores WHERE id = ?').get(s.id).platform, 'PS5');
});
