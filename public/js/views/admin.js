import { api } from '../api.js';
import { state, applyConfig, render, refreshMe, navigate } from '../app.js';
import {
  html, $, $$, fmtNum, fmtDate, timeAgo, perkBadge, roundMark, mapImg, openModal, confirmDialog, toast, empty, prepareImage,
} from '../ui.js';
import { perkPicker, bindPerkPicker } from './account.js';
import { forgetPlayers } from './runForm.js';
import { openRunDetail } from './runDetail.js';

let tab = 'users';

export async function adminView(root, _params, query) {
  tab = query.get('tab') ?? tab;
  root.innerHTML = String(html`
    <div class="eyebrow">Group 935 clearance</div>
    <h1>Admin</h1>
    <div class="tabs" id="admin-tabs">
      <button data-tab="users">Survivors &amp; logins</button>
      <button data-tab="runs">Verify runs${state.pendingVerifications ? html`<span class="nav-badge">${state.pendingVerifications}</span>` : ''}</button>
      <button data-tab="maps">Map images</button>
      <button data-tab="activity">Activity</button>
      <button data-tab="settings">Settings &amp; backup</button>
    </div>
    <div id="admin-body"></div>
  `);
  const body = $('#admin-body', root);
  const show = async () => {
    $$('#admin-tabs button', root).forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
    history.replaceState(null, '', `#/admin?tab=${tab}`);
    // Each tab gets a fresh container, so listeners from the previous tab don't linger.
    const pane = document.createElement('div');
    body.replaceChildren(pane);
    await ({ users: usersTab, runs: runsTab, maps: mapsTab, activity: activityTab, settings: settingsTab }[tab] ?? usersTab)(pane);
  };
  $('#admin-tabs', root).addEventListener('click', (e) => {
    const btn = e.target.closest('[data-tab]');
    if (!btn) return;
    tab = btn.dataset.tab;
    show();
  });
  await show();
}

// ------------------------------------------------------------------ users
async function usersTab(body) {
  const { users } = await api.get('/admin/users');
  body.innerHTML = String(html`
    <div class="section-head">
      <p class="muted" style="margin:0">${users.length} account${users.length === 1 ? '' : 's'}. Players can log runs and edit their own; admins can manage everything.</p>
      <div class="row"><button class="btn" id="new-invite">🎟️ Invite link</button><button class="btn btn-red" id="new-user">＋ New login</button></div>
    </div>
    <div class="table-wrap"><table class="board">
      <thead><tr><th>Survivor</th><th>Username</th><th>PSN</th><th>Role</th><th>Status</th><th>Runs</th><th>Last login</th><th></th></tr></thead>
      <tbody>${users.map((u) => html`<tr data-id="${u.id}">
        <td><span class="player-link">${perkBadge(u.perk, 30)}<span class="player-name">${u.displayName}</span></span>
          ${u.id === state.me.id ? html` <span class="badge">You</span>` : ''}</td>
        <td class="muted">@${u.username}</td>
        <td class="muted">${u.psnUsername ?? '—'}</td>
        <td>${u.role === 'admin' ? html`<span class="badge badge-admin">Admin</span>` : html`<span class="badge">Player</span>`}</td>
        <td>${u.disabled ? html`<span class="badge badge-off">Disabled</span>` : html`<span class="badge badge-ok">Active</span>`}</td>
        <td class="num">${u.runs}</td>
        <td class="muted">${u.lastLogin ? timeAgo(u.lastLogin) : 'Never'}</td>
        <td style="white-space:nowrap"><button class="btn btn-sm" data-edit>Manage</button></td>
      </tr>`)}</tbody>
    </table></div>`);

  $('#new-user', body).addEventListener('click', () => userForm(null, () => usersTab(body)));
  $('#new-invite', body).addEventListener('click', () => inviteForm(() => usersTab(body)));
  const invites = document.createElement('section');
  invites.className = 'section';
  body.append(invites);
  await invitesPanel(invites, () => usersTab(body));
  $$('[data-edit]', body).forEach((btn) => btn.addEventListener('click', (e) => {
    const id = Number(e.target.closest('tr').dataset.id);
    userForm(users.find((u) => u.id === id), () => usersTab(body));
  }));
}

function userForm(user, done) {
  const editing = !!user;
  let perk = user?.perk ?? state.config.perks[Math.floor(Math.random() * state.config.perks.length)].id;
  const self = user?.id === state.me.id;
  const m = openModal({
    title: editing ? `Manage ${user.displayName}` : 'New login',
    body: html`
      <form class="form" id="user-form">
        <div class="form-grid">
          <label class="field"><span>Username</span><input type="text" name="username" required value="${user?.username ?? ''}" autocomplete="off"></label>
          <label class="field"><span>Display name</span><input type="text" name="displayName" maxlength="32" value="${user?.displayName ?? ''}" placeholder="Shown on leaderboards"></label>
          <label class="field"><span>PSN username</span><input type="text" name="psnUsername" maxlength="16" value="${user?.psnUsername ?? ''}"
            placeholder="Optional" pattern="[A-Za-z][A-Za-z0-9_\\-]{2,15}" title="3–16 letters, numbers, dashes or underscores, starting with a letter" autocomplete="off" spellcheck="false"></label>
          <label class="field"><span>${editing ? 'Reset password' : 'Password'}</span>
            <input type="text" name="password" ${editing ? '' : 'required'} autocomplete="off" placeholder="${editing ? 'Leave blank to keep current' : 'At least 6 characters'}">
            <small>Share it with them privately — they can change it under Account.</small></label>
          <label class="field"><span>Role</span>
            <select name="role"><option value="player">Player</option><option value="admin" ${user?.role === 'admin' ? 'selected' : ''}>Admin</option></select>
          </label>
        </div>
        <div class="field"><span>Perk-a-Cola badge</span>${perkPicker(perk)}</div>
        ${editing && !self ? html`<label class="check"><input type="checkbox" name="disabled" ${user.disabled ? 'checked' : ''}> Disable this login (keeps their runs, blocks sign-in)</label>` : ''}
        <div class="error-text" id="user-error"></div>
        <div class="row">
          ${editing && !self ? html`<button type="button" class="btn btn-danger" id="delete-user">Delete account</button>` : ''}
          <span class="grow"></span>
          <button type="button" class="btn btn-ghost" data-close>Cancel</button>
          <button class="btn btn-red">${editing ? 'Save' : 'Create login'}</button>
        </div>
      </form>`,
  });
  bindPerkPicker($('[data-perk-picker]', m.el), (p) => { perk = p; });

  $('#user-form', m.el).addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const payload = {
      username: f.username.value.trim(),
      displayName: f.displayName.value.trim() || f.username.value.trim(),
      role: f.role.value,
      perk,
      psnUsername: f.psnUsername.value.trim(),
    };
    if (f.password.value) payload.password = f.password.value;
    if (f.disabled) payload.disabled = f.disabled.checked;
    try {
      if (editing) await api.patch(`/admin/users/${user.id}`, payload);
      else await api.post('/admin/users', payload);
      m.close();
      forgetPlayers();
      toast(editing ? 'Saved.' : `Login created for ${payload.displayName}.`);
      if (self) state.me = (await api.get('/me')).user;
      if (self && payload.role !== 'admin') return render();
      done();
    } catch (err) {
      $('#user-error', m.el).textContent = err.message;
    }
  });

  $('#delete-user', m.el)?.addEventListener('click', async () => {
    m.close();
    const ok = await confirmDialog(`Delete ${user.displayName}?`,
      `This deletes the account and all ${user.runs} of their runs. Co-op runs they were a teammate on keep their name. To keep their runs, disable the login instead.`,
      { ok: 'Delete forever' });
    if (!ok) return;
    try {
      await api.del(`/admin/users/${user.id}`);
      forgetPlayers();
      state.maps = null;
      toast('Account deleted.');
      done();
    } catch (err) {
      toast(err.message, 'err');
    }
  });
}

// ---------------------------------------------------------------- invites
const inviteUrl = (token) => `${location.origin}/#/invite/${token}`;

async function invitesPanel(el, refresh) {
  const { invites } = await api.get('/admin/invites');
  const label = { active: html`<span class="badge badge-ok">Active</span>`, used: html`<span class="badge">Used</span>`, expired: html`<span class="badge badge-off">Expired</span>` };
  el.innerHTML = String(html`
    <div class="section-head"><h2>Invite links</h2>
      <span class="muted">Send a link; they pick their own username and password. Each link works once.</span></div>
    ${invites.length ? html`<div class="table-wrap"><table class="board" style="min-width:560px">
      <thead><tr><th>Note</th><th>Role</th><th>Status</th><th>Created</th><th>Expires / used</th><th></th></tr></thead>
      <tbody>${invites.map((i) => html`<tr style="cursor:default">
        <td>${i.note ?? html`<span class="dim">—</span>`}</td>
        <td>${i.role === 'admin' ? html`<span class="badge badge-admin">Admin</span>` : 'Player'}</td>
        <td>${label[i.status]}</td>
        <td class="muted">${timeAgo(i.createdAt)}${i.createdBy ? ` by ${i.createdBy}` : ''}</td>
        <td class="muted">${i.usedBy ? html`by <a href="#/players/${i.usedBy.id}">${i.usedBy.name}</a>` : fmtDate(i.expiresAt.slice(0, 10))}</td>
        <td>${i.status === 'used' ? '' : html`<button class="btn btn-sm btn-danger" data-revoke="${i.id}">${i.status === 'active' ? 'Revoke' : 'Remove'}</button>`}</td>
      </tr>`)}</tbody></table></div>` : html`<p class="dim">No invite links yet.</p>`}`);
  $$('[data-revoke]', el).forEach((b) => b.addEventListener('click', async () => {
    try {
      await api.del(`/admin/invites/${b.dataset.revoke}`);
      toast('Invite link removed.');
      refresh();
    } catch (err) {
      toast(err.message, 'err');
    }
  }));
}

function inviteForm(done) {
  const m = openModal({
    title: 'New invite link',
    body: html`<form class="form" id="invite-form">
      <div class="form-grid">
        <label class="field"><span>Note (who it's for)</span><input type="text" name="note" maxlength="60" placeholder="e.g. Takeo"></label>
        <label class="field"><span>Role</span><select name="role"><option value="player">Player</option><option value="admin">Admin</option></select></label>
        <label class="field"><span>Expires after</span><select name="days">
          ${[1, 3, 7, 14, 30].map((d) => html`<option value="${d}" ${d === 7 ? 'selected' : ''}>${d} day${d === 1 ? '' : 's'}</option>`)}</select></label>
      </div>
      <div id="invite-result"></div>
      <div class="error-text" id="invite-error"></div>
      <div class="row" style="justify-content:flex-end"><button type="button" class="btn btn-ghost" data-close>Close</button>
        <button class="btn btn-red" id="invite-create">Create link</button></div>
    </form>`,
  });
  $('#invite-form', m.el).addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      const { token } = await api.post('/admin/invites', { note: f.note.value, role: f.role.value, days: Number(f.days.value) });
      $('#invite-create', m.el).remove();
      $('#invite-result', m.el).innerHTML = String(html`
        <div class="field"><span>Send this link — it's only shown once</span>
          <div class="invite-link"><input type="text" readonly value="${inviteUrl(token)}" id="invite-url"><button type="button" class="btn" id="copy-invite">Copy</button></div>
        </div>`);
      const input = $('#invite-url', m.el);
      input.select();
      $('#copy-invite', m.el).addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(input.value);
          toast('Invite link copied.');
        } catch {
          input.select();
          toast('Press Ctrl/Cmd+C to copy.');
        }
      });
      done();
    } catch (err) {
      $('#invite-error', m.el).textContent = err.message;
    }
  });
}

// ------------------------------------------------------------------- runs
async function runsTab(body) {
  await state.loadMaps();
  let filter = state.pendingVerifications ? 'requested' : 'unverified';
  let runs = [];
  let total = 0;
  let counts = { requested: 0, unverified: 0 };
  const load = async (append = false) => {
    const res = await api.get(`/admin/runs?filter=${filter}&offset=${append ? runs.length : 0}`);
    runs = append ? [...runs, ...res.runs] : res.runs;
    total = res.total;
    counts = res.counts;
    draw();
  };
  const draw = () => {
    body.innerHTML = String(html`
      <div class="section-head">
        <div class="seg" id="run-filter">
          <button data-f="requested">Requested (${counts.requested})</button>
          <button data-f="unverified">Unverified (${counts.unverified})</button>
          <button data-f="all">All runs</button>
        </div>
        <span class="muted">Requested runs come first, oldest request at the top.</span>
      </div>
      ${runs.length ? html`<div class="table-wrap"><table class="board">
        <thead><tr><th>Map</th><th>Result</th><th>Player</th><th>Proof</th><th>Logged</th><th></th></tr></thead>
        <tbody>${runs.map((s) => {
          const map = state.mapById(s.mapId);
          return html`<tr data-id="${s.id}" data-activate tabindex="0" aria-label="${map.name} run by ${s.player?.name ?? 'deleted player'}: open details">
            <td>${map.name} <span class="muted">${s.playerCount === 1 ? 'Solo' : `${s.playerCount}P`}</span>
              ${s.verifyRequested ? html` <span class="badge badge-admin">⏳ Requested</span>` : ''}</td>
            <td>${map.rankBy === 'points' ? fmtNum(s.points) : roundMark(s.round)}</td>
            <td>${s.player?.name ?? '—'}${s.teammates.length ? html` <span class="muted">+${s.teammates.length}</span>` : ''}</td>
            <td>${s.proofUrl || s.proofImage ? '📹 Yes' : html`<span class="dim">None</span>`}</td>
            <td class="muted">${timeAgo(s.createdAt)}</td>
            <td style="white-space:nowrap">
              <button class="btn btn-sm" data-verify="${s.verified ? 0 : 1}">${s.verified ? 'Unverify' : '✓ Verify'}</button>
              ${s.verifyRequested ? html`<button class="btn btn-sm btn-ghost" data-verify="0" title="Clear the request without verifying">Decline</button>` : ''}
            </td>
          </tr>`;
        })}</tbody></table></div>
        ${runs.length < total ? html`<div class="load-more"><button class="btn" id="more">Show more (${runs.length} of ${total})</button></div>` : ''}`
        : empty('✅', filter === 'requested' ? 'No verification requests waiting.' : 'Nothing here. Every run has been checked.')}`);
    $$('#run-filter button', body).forEach((b) => b.classList.toggle('on', b.dataset.f === filter));
  };
  body.addEventListener('click', async (e) => {
    const f = e.target.closest('[data-f]');
    if (f) {
      filter = f.dataset.f;
      return load();
    }
    if (e.target.id === 'more') {
      e.target.disabled = true;
      return load(true);
    }
    const tr = e.target.closest('tr[data-id]');
    if (!tr) return;
    const s = runs.find((r) => r.id === Number(tr.dataset.id));
    const btn = e.target.closest('[data-verify]');
    if (!btn) return openRunDetail(s);
    try {
      await api.post(`/scores/${s.id}/verify`, { verified: btn.dataset.verify === '1' });
      state.maps = null;
      await refreshMe();
      toast(btn.dataset.verify === '1' ? 'Run verified ✓' : 'Done.');
      await load();
    } catch (err) {
      toast(err.message, 'err');
    }
  });
  await load();
}

// ------------------------------------------------------------------- maps
async function mapsTab(body) {
  const maps = await state.loadMaps(true);
  body.innerHTML = String(html`
    <p class="muted">Every map ships with built-in artwork. Upload a screenshot or loading screen (PNG/JPEG/WebP/GIF; big images are
      shrunk before upload) or paste an https:// image link to use your own banner for that map's leaderboard.</p>
    <div class="grid grid-2">${maps.map((m) => html`
      <div class="panel admin-map" data-map="${m.id}">
        ${mapImg(m, m.name)}
        <div class="form" style="gap:8px">
          <strong>${m.name}</strong>
          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" data-file aria-label="Upload ${m.name} image">
          <div class="row" style="flex-wrap:nowrap"><input type="url" placeholder="https://… image link" data-url aria-label="${m.name} image link"><button class="btn btn-sm" data-save-url>Use</button></div>
          ${m.image.startsWith('/img/maps/') ? html`<small class="dim">Using built-in artwork</small>` : html`<button class="btn btn-sm btn-ghost" data-reset>Reset to built-in art</button>`}
        </div>
      </div>`)}</div>`);

  const done = async (msg) => {
    toast(msg);
    state.maps = null;
    await mapsTab(body);
  };
  $$('[data-map]', body).forEach((card) => {
    const id = card.dataset.map;
    $('[data-file]', card).addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const fd = new FormData();
      try {
        fd.set('image', await prepareImage(file));
        await api.post(`/admin/maps/${id}/image`, fd);
        await done('Map image updated.');
      } catch (err) {
        toast(err.message, 'err');
      }
    });
    $('[data-save-url]', card).addEventListener('click', async () => {
      try {
        await api.post(`/admin/maps/${id}/image`, { url: $('[data-url]', card).value.trim() });
        await done('Map image updated.');
      } catch (err) {
        toast(err.message, 'err');
      }
    });
    $('[data-reset]', card)?.addEventListener('click', async () => {
      await api.del(`/admin/maps/${id}/image`);
      await done('Back to the built-in artwork.');
    });
  });
}

// --------------------------------------------------------------- activity
const ACTION_TEXT = {
  'run.edit': 'edited', 'run.delete': 'deleted', 'run.verify': 'verified', 'run.unverify': 'unverified',
  'run.verify-request': 'asked to verify', 'comment.delete': 'deleted a comment on',
  'user.create': 'created login', 'user.update': 'changed', 'user.delete': 'deleted login',
  'invite.create': 'created invite', 'invite.revoke': 'revoked invite', 'invite.accept': 'joined via invite as',
  'map.image': 'changed the banner for', 'map.image-reset': 'reset the banner for',
  'settings.update': 'updated settings', 'backup.create': 'made a backup', 'backup.restore': 'restored backup',
};

async function activityTab(body) {
  let entries = [];
  let total = 0;
  const load = async () => {
    const res = await api.get(`/admin/activity?offset=${entries.length}`);
    entries = [...entries, ...res.entries];
    total = res.total;
    body.innerHTML = String(html`
      <p class="muted">Who changed what: run edits, deletions and verifications, account changes, invites, settings and backups.</p>
      ${entries.length ? html`<div class="activity">${entries.map((e) => html`<div class="activity-row">
        <div class="when" title="${e.at} UTC">${timeAgo(e.at)}</div>
        <div><strong>${e.actorName ?? 'System'}</strong> ${ACTION_TEXT[e.action] ?? e.action} ${e.target ?? ''}
          ${e.details ? html`<span class="muted"> — ${e.details}</span>` : ''}</div>
      </div>`)}</div>
      ${entries.length < total ? html`<div class="load-more"><button class="btn" id="more">Show more (${entries.length} of ${total})</button></div>` : ''}`
        : empty('📋', 'Nothing logged yet.')}`);
    $('#more', body)?.addEventListener('click', (ev) => {
      ev.target.disabled = true;
      load();
    });
  };
  await load();
}

// --------------------------------------------------------------- settings
const fmtSize = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const REASON = { auto: 'Automatic', manual: 'Manual', 'pre-restore': 'Before a restore', uploaded: 'Uploaded' };

async function settingsTab(body) {
  const c = state.config;
  const [{ backups }, ai] = await Promise.all([api.get('/admin/backups'), api.get('/admin/settings')]);
  body.innerHTML = String(html`
    <div class="grid grid-2">
      <form class="panel form" id="scan-form" style="grid-column:1/-1">
        <h3 class="panel-title">📷 Read game-over screenshots (Ollama)</h3>
        <p class="muted" style="margin:0">When logging a run, survivors can upload a photo of the game-over scoreboard. A vision model
          running in your own <strong>Ollama</strong> server reads the round and each player's points, kills and downs, and
          players are matched by their PSN username. The photo goes only to this Ollama server.</p>
        <label class="check"><input type="checkbox" name="scanEnabled" ${ai.scanEnabled ? 'checked' : ''}> Turn on “Fill from screenshot”</label>
        <div class="form-grid">
          <label class="field"><span>Ollama address</span><input type="url" name="ollamaUrl" value="${ai.ollamaUrl}" placeholder="http://ollama:11434">
            <small>With the bundled Docker service: http://ollama:11434. On this computer: http://host.docker.internal:11434.</small></label>
          <label class="field"><span>Vision model</span><input type="text" name="ollamaModel" value="${ai.ollamaModel}" placeholder="qwen2.5vl:7b">
            <small>Any Ollama model that reads images, e.g. qwen2.5vl:7b, gemma3:12b or llama3.2-vision.</small></label>
        </div>
        <div class="row"><button class="btn btn-red">Save</button><button type="button" class="btn" id="scan-test">Test connection</button>
          <span class="muted" id="scan-result" role="status"></span></div>
      </form>
      <form class="panel form" id="settings-form">
        <h3 class="panel-title">Site</h3>
        <label class="field"><span>Site name</span><input type="text" name="siteName" maxlength="40" value="${c.siteName}"></label>
        <label class="field"><span>Message of the day</span><textarea name="motd" maxlength="280" placeholder="Shown as a radio transmission at the top of every page. Leave empty to hide.">${c.motd}</textarea></label>
        <label class="check"><input type="checkbox" name="publicView" ${c.publicView ? 'checked' : ''}> Anyone can view the leaderboards without logging in</label>
        <small class="dim">Turn this off to make the whole site members-only. Posting runs always needs a login.</small>
        <div><button class="btn btn-red">Save settings</button></div>
      </form>
      <div class="panel form">
        <h3 class="panel-title">Backups</h3>
        <p class="muted" style="margin:0">The database is backed up automatically once a day (the last 14 are kept) into
          <code>data/backups</code>. Uploaded images live in <code>data/uploads</code> and aren't inside backups — copy that folder too.</p>
        <div class="row">
          <button class="btn" id="backup-now">💾 Back up now</button>
          <label class="btn btn-ghost" style="position:relative">⬆ Restore from file
            <input type="file" id="restore-file" accept=".db,application/octet-stream,application/x-sqlite3" style="position:absolute;inset:0;opacity:0;cursor:pointer" aria-label="Restore from a backup file"></label>
          <a class="btn btn-ghost" href="/api/admin/export" download>⬇ JSON export</a>
        </div>
        ${backups.length ? html`<div class="table-wrap"><table class="board backup-list" style="min-width:0">
          <thead><tr><th>When</th><th>Type</th><th>Size</th><th></th></tr></thead>
          <tbody>${backups.map((b) => html`<tr style="cursor:default">
            <td title="${b.createdAt}">${new Date(b.createdAt).toLocaleString()}</td>
            <td class="muted">${REASON[b.reason]}</td><td class="muted num">${fmtSize(b.size)}</td>
            <td><a class="btn btn-sm btn-ghost" href="/api/admin/backups/${encodeURIComponent(b.name)}/download" download>Download</a>
              <button class="btn btn-sm" data-restore="${b.name}">Restore</button></td>
          </tr>`)}</tbody></table></div>` : html`<p class="dim">No backups yet — the first automatic one runs shortly after the server starts.</p>`}
      </div>
    </div>`);

  const scanForm = $('#scan-form', body);
  $('#scan-test', body).addEventListener('click', async (e) => {
    const out = $('#scan-result', body);
    e.target.disabled = true;
    out.textContent = 'Checking…';
    try {
      const r = await api.post('/admin/scan/test', { url: scanForm.ollamaUrl.value.trim(), model: scanForm.ollamaModel.value.trim() });
      out.textContent = `${r.ok ? '✓' : '⚠'} ${r.message}`;
    } catch (err) {
      out.textContent = `⚠ ${err.message}`;
    } finally {
      e.target.disabled = false;
    }
  });
  scanForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api.put('/admin/settings', {
        scanEnabled: scanForm.scanEnabled.checked, ollamaUrl: scanForm.ollamaUrl.value.trim(), ollamaModel: scanForm.ollamaModel.value.trim(),
      });
      state.config = await api.get('/config');
      toast(state.config.scanEnabled ? 'Screenshot reading is on.' : 'Saved. Screenshot reading is off.');
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  $('#settings-form', body).addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      await api.put('/admin/settings', { siteName: f.siteName.value, motd: f.motd.value, publicView: f.publicView.checked });
      state.config = await api.get('/config');
      applyConfig();
      toast('Settings saved.');
    } catch (err) {
      toast(err.message, 'err');
    }
  });
  $('#backup-now', body).addEventListener('click', async () => {
    try {
      await api.post('/admin/backups');
      toast('Backup saved.');
      await settingsTab(body);
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  // Restoring replaces everything and signs everyone out, the admin included.
  const restored = async (send) => {
    const ok = await confirmDialog('Restore this backup?',
      'Everything — survivors, runs, comments and settings — is replaced with the backup. A safety copy of the current data is saved first, and everyone (you too) is logged out.',
      { ok: 'Restore' });
    if (!ok) return;
    try {
      await send();
      state.me = null;
      state.maps = null;
      state.config = await api.get('/config');
      applyConfig();
      toast('Backup restored. Log in again.');
      navigate('/login');
    } catch (err) {
      toast(err.message, 'err');
    }
  };
  $$('[data-restore]', body).forEach((b) => b.addEventListener('click', () => restored(() => api.post(`/admin/backups/${encodeURIComponent(b.dataset.restore)}/restore`))));
  $('#restore-file', body).addEventListener('change', (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const fd = new FormData();
    fd.set('backup', file);
    restored(() => api.post('/admin/backups/upload-restore', fd));
  });
}
