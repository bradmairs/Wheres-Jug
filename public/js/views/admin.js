import { api } from '../api.js';
import { state, applyConfig, render } from '../app.js';
import { html, $, $$, fmtNum, timeAgo, perkBadge, roundMark, mapImg, openModal, confirmDialog, toast, empty } from '../ui.js';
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
      <button data-tab="runs">Verify runs</button>
      <button data-tab="maps">Map images</button>
      <button data-tab="settings">Settings &amp; backup</button>
    </div>
    <div id="admin-body"></div>
  `);
  const body = $('#admin-body', root);
  const show = async () => {
    $$('#admin-tabs button', root).forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
    history.replaceState(null, '', `#/admin?tab=${tab}`);
    body.innerHTML = '';
    await { users: usersTab, runs: runsTab, maps: mapsTab, settings: settingsTab }[tab](body);
  };
  $('#admin-tabs', root).addEventListener('click', (e) => {
    if (!e.target.dataset.tab) return;
    tab = e.target.dataset.tab;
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
      <button class="btn btn-red" id="new-user">＋ New login</button>
    </div>
    <div class="table-wrap"><table class="board">
      <thead><tr><th>Survivor</th><th>Username</th><th>Role</th><th>Status</th><th>Runs</th><th>Last login</th><th></th></tr></thead>
      <tbody>${users.map((u) => html`<tr data-id="${u.id}">
        <td><span class="player-link">${perkBadge(u.perk, 30)}<span class="player-name">${u.displayName}</span></span>
          ${u.id === state.me.id ? html` <span class="badge">You</span>` : ''}</td>
        <td class="muted">@${u.username}</td>
        <td>${u.role === 'admin' ? html`<span class="badge badge-admin">Admin</span>` : html`<span class="badge">Player</span>`}</td>
        <td>${u.disabled ? html`<span class="badge badge-off">Disabled</span>` : html`<span class="badge badge-ok">Active</span>`}</td>
        <td class="num">${u.runs}</td>
        <td class="muted">${u.lastLogin ? timeAgo(u.lastLogin) : 'Never'}</td>
        <td style="white-space:nowrap"><button class="btn btn-sm" data-edit>Manage</button></td>
      </tr>`)}</tbody>
    </table></div>`);

  $('#new-user', body).addEventListener('click', () => userForm(null, () => usersTab(body)));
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

// ------------------------------------------------------------------- runs
async function runsTab(body) {
  const [{ runs }] = await Promise.all([api.get('/admin/runs'), state.loadMaps()]);
  let onlyPending = true;
  const draw = () => {
    const list = runs.filter((s) => !onlyPending || !s.verified);
    body.innerHTML = String(html`
      <div class="section-head">
        <label class="check"><input type="checkbox" id="pending" ${onlyPending ? 'checked' : ''}> Only show unverified runs</label>
        <span class="muted">${runs.filter((s) => !s.verified).length} waiting for verification</span>
      </div>
      ${list.length ? html`<div class="table-wrap"><table class="board">
        <thead><tr><th>Map</th><th>Result</th><th>Player</th><th>Proof</th><th>Logged</th><th></th></tr></thead>
        <tbody>${list.map((s) => {
          const map = state.mapById(s.mapId);
          return html`<tr data-id="${s.id}">
            <td>${map.name} <span class="muted">${s.playerCount === 1 ? 'Solo' : `${s.playerCount}P`}</span></td>
            <td>${map.rankBy === 'points' ? fmtNum(s.points) : roundMark(s.round)}</td>
            <td>${s.player?.name ?? '—'}${s.teammates.length ? html` <span class="muted">+${s.teammates.length}</span>` : ''}</td>
            <td>${s.proofUrl || s.proofImage ? '📹 Yes' : html`<span class="dim">None</span>`}</td>
            <td class="muted">${timeAgo(s.createdAt)}</td>
            <td style="white-space:nowrap">
              <button class="btn btn-sm" data-verify="${s.verified ? 0 : 1}">${s.verified ? 'Unverify' : '✓ Verify'}</button>
            </td>
          </tr>`;
        })}</tbody></table></div>` : empty('✅', 'Nothing waiting. Every run has been checked.')}`);
    $('#pending', body).addEventListener('change', (e) => { onlyPending = e.target.checked; draw(); });
    $$('tbody tr', body).forEach((tr) => tr.addEventListener('click', async (e) => {
      const s = runs.find((r) => r.id === Number(tr.dataset.id));
      const btn = e.target.closest('[data-verify]');
      if (!btn) return openRunDetail(s);
      try {
        await api.post(`/scores/${s.id}/verify`, { verified: btn.dataset.verify === '1' });
        s.verified = btn.dataset.verify === '1';
        state.maps = null;
        draw();
      } catch (err) {
        toast(err.message, 'err');
      }
    }));
  };
  draw();
}

// ------------------------------------------------------------------- maps
async function mapsTab(body) {
  const maps = await state.loadMaps(true);
  body.innerHTML = String(html`
    <p class="muted">Every map ships with built-in artwork. Upload a screenshot or loading screen (PNG/JPEG/WebP/GIF, up to 8 MB)
      or paste an https:// image link to use your own banner for that map's leaderboard.</p>
    <div class="grid grid-2">${maps.map((m) => html`
      <div class="panel admin-map" data-map="${m.id}">
        ${mapImg(m, m.name)}
        <div class="form" style="gap:8px">
          <strong>${m.name}</strong>
          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" data-file>
          <div class="row" style="flex-wrap:nowrap"><input type="url" placeholder="https://… image link" data-url><button class="btn btn-sm" data-save-url>Use</button></div>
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
      fd.set('image', file);
      try {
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

// --------------------------------------------------------------- settings
async function settingsTab(body) {
  const c = state.config;
  body.innerHTML = String(html`
    <div class="grid grid-2">
      <form class="panel form" id="settings-form">
        <h3 class="panel-title">Site</h3>
        <label class="field"><span>Site name</span><input type="text" name="siteName" maxlength="40" value="${c.siteName}"></label>
        <label class="field"><span>Message of the day</span><textarea name="motd" maxlength="280" placeholder="Shown as a radio transmission at the top of every page. Leave empty to hide.">${c.motd}</textarea></label>
        <label class="check"><input type="checkbox" name="publicView" ${c.publicView ? 'checked' : ''}> Anyone can view the leaderboards without logging in</label>
        <small class="dim">Turn this off to make the whole site members-only. Posting runs always needs a login.</small>
        <div><button class="btn btn-red">Save settings</button></div>
      </form>
      <div class="panel form">
        <h3 class="panel-title">Backup</h3>
        <p class="muted" style="margin:0">Download every account (no passwords), run and setting as JSON. For a full restore-able backup,
          copy the <code>data/</code> folder (database + uploaded images) while the server is stopped.</p>
        <div><a class="btn" href="/api/admin/export" download>⬇ Download JSON backup</a></div>
        <p class="muted" style="margin:0">Each map leaderboard also has a CSV export button.</p>
      </div>
    </div>`);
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
}

