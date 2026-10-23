import { api } from '../api.js';
import { state, dataChanged, navigate } from '../app.js';
import { html, $, $$, fmtTime, openModal, toast, prepareImage } from '../ui.js';

let playersCache = null;
const loadPlayers = async () => {
  playersCache ??= (await api.get('/players')).players.filter((p) => !p.disabled);
  return playersCache;
};
export const forgetPlayers = () => {
  playersCache = null;
};

const STATS = ['kills', 'points', 'downs'];
const pickerValue = (p) => `${p.displayName} (@${p.username})`;

// Turns what was typed in a teammate box into a linked account, a guest name, or a problem to fix.
function resolveMate(value, players, ownerId) {
  const v = value.trim();
  if (!v) return null;
  const others = players.filter((p) => p.id !== ownerId);
  const handle = /\(@([\w.-]+)\)\s*$/.exec(v) ?? /^@([\w.-]+)$/.exec(v);
  if (handle) {
    const p = players.find((x) => x.username.toLowerCase() === handle[1].toLowerCase());
    if (!p) return { error: `No survivor is @${handle[1]}.` };
    if (p.id === ownerId) return { error: "That's the run's owner." };
    return { userId: p.id, label: `Linked to @${p.username}` };
  }
  const byName = others.filter((p) => p.displayName.toLowerCase() === v.toLowerCase());
  if (byName.length > 1) return { error: `${byName.length} survivors are called “${v}” — pick one from the list.` };
  const p = byName[0] ?? others.find((x) => x.username.toLowerCase() === v.toLowerCase());
  return p ? { userId: p.id, label: `Linked to @${p.username}` } : { name: v, label: 'Guest (no account)' };
}

// Opens the add/edit form. Pass { score } to edit, or { mapId, playerCount } to prefill a new run.
export async function openRunForm({ score = null, mapId = null, playerCount = 1 }) {
  if (!state.me) return navigate('/login');
  const [maps, players] = await Promise.all([state.loadMaps(), loadPlayers()]);
  const editing = !!score;
  let v = score ?? { mapId: mapId ?? '', playerCount, teammates: [], player: { id: state.me.id } };
  const today = new Date().toISOString().slice(0, 10);
  // A co-op total that was added up from the squad is shown blank, so editing a member re-adds it.
  if (editing && v.playerCount > 1) {
    v = { ...v };
    for (const k of STATS) {
      const parts = [v.player?.[k], ...v.teammates.map((t) => t[k])].filter((x) => x != null);
      if (parts.length && parts.reduce((a, b) => a + b, 0) === v[k]) v[k] = null;
    }
  }

  const m = openModal({
    title: editing ? 'Edit run' : 'Log a run',
    body: html`
      <form class="form" id="run-form" novalidate>
        <div class="form-grid">
          <label class="field" style="grid-column:1/-1"><span>Map</span>
            <select name="mapId" required>
              <option value="">Choose a map…</option>
              ${['bo1', 'bo2'].map((g) => html`<optgroup label="${g === 'bo1' ? 'Black Ops' : 'Black Ops II'}">
                ${maps.filter((x) => x.game === g).map((x) => html`<option value="${x.id}" ${x.id === v.mapId ? 'selected' : ''}>${x.name}</option>`)}
              </optgroup>`)}
            </select>
          </label>
          ${state.isAdmin() ? html`<label class="field" style="grid-column:1/-1"><span>Player (admin)</span>
            <select name="userId">${players.map((p) => html`<option value="${p.id}" ${p.id === v.player?.id ? 'selected' : ''}>${p.displayName} (@${p.username})</option>`)}</select>
          </label>` : ''}
        </div>

        <div class="field"><span>Players</span>
          <div class="seg" id="pc-seg">${[1, 2, 3, 4].map((n) => html`<button type="button" data-n="${n}">${n === 1 ? 'Solo' : `${n} players`}</button>`)}</div>
        </div>
        <div id="mates"></div>
        <datalist id="player-names">${players.map((p) => html`<option value="${pickerValue(p)}">`)}</datalist>

        <div class="form-grid">
          <label class="field"><span id="round-label">Round</span><input type="number" name="round" min="1" max="1000" inputmode="numeric" value="${v.round ?? ''}"></label>
          <label class="field"><span id="points-label">Points</span><input type="text" name="points" inputmode="numeric" data-total="e.g. 1,250,000" placeholder="e.g. 1,250,000" value="${v.points ?? ''}"></label>
          <label class="field"><span id="kills-label">Kills</span><input type="text" name="kills" inputmode="numeric" data-total="" value="${v.kills ?? ''}"></label>
          <label class="field"><span id="downs-label">Downs</span><input type="number" name="downs" min="0" data-total="" value="${v.downs ?? ''}"></label>
          <label class="field"><span>Game time</span><input type="text" name="time" placeholder="h:mm:ss" value="${v.timeSeconds != null ? fmtTime(v.timeSeconds) : ''}"></label>
          <label class="field"><span>Platform</span>
            <select name="platform"><option value="">—</option>${state.config.platforms.map((p) => html`<option ${p === v.platform ? 'selected' : ''}>${p}</option>`)}</select>
          </label>
          <label class="field"><span>Date played</span><input type="date" name="achievedOn" max="${today}" value="${v.achievedOn ?? (editing ? '' : today)}"></label>
        </div>

        <label class="check" id="ee-row" hidden><input type="checkbox" name="easterEgg" ${v.easterEgg ? 'checked' : ''}> <span>Completed the main Easter egg: <strong id="ee-name"></strong></span></label>

        <div class="form-grid">
          <label class="field"><span>Proof link</span><input type="url" name="proofUrl" placeholder="YouTube / Twitch / clip URL" value="${v.proofUrl ?? ''}"></label>
          <label class="field"><span>Proof screenshot</span><input type="file" name="proofImage" accept="image/png,image/jpeg,image/webp,image/gif">
            <small>Big screenshots are shrunk before upload.</small>
            ${v.proofImage ? html`<label class="check" style="font-size:.85rem"><input type="checkbox" name="removeProofImage"> Remove current screenshot</label>` : ''}
          </label>
        </div>
        <label class="field"><span>Notes</span><textarea name="notes" maxlength="500" placeholder="Strategy, loadout, how you died…">${v.notes ?? ''}</textarea></label>
        ${editing && !state.isAdmin() && v.verified ? html`<p class="dim">Editing will remove the verified badge until an admin checks it again.</p>` : ''}
        <div class="error-text" id="run-error"></div>
        <div class="row" style="justify-content:flex-end">
          <button type="button" class="btn btn-ghost" data-close>Cancel</button>
          <button class="btn btn-red" type="submit">${editing ? 'Save changes' : 'Submit run'}</button>
        </div>
      </form>`,
  });

  const form = $('#run-form', m.el);
  let count = v.playerCount;
  // Squad rows keep what was typed while the player count or map changes. Row 0 is the run owner.
  const statOf = (o) => ({
    kills: o?.kills ?? '', points: o?.points ?? '', downs: o?.downs ?? '', character: o?.character ?? '',
  });
  const squad = [
    v.playerCount > 1 ? statOf(v.player) : { ...statOf(null), character: v.player?.character ?? '' },
    ...v.teammates.map((t) => ({ name: t.userId && t.username ? `${t.name} (@${t.username})` : t.name, ...statOf(t) })),
  ];
  const ownerId = () => (form.userId ? Number(form.userId.value) : v.player?.id ?? state.me.id);
  const ownerName = () => players.find((p) => p.id === ownerId())?.displayName ?? v.player?.name ?? state.me.displayName;
  const currentMap = () => state.mapById(form.mapId.value);
  const pointsWord = () => (currentMap()?.rankBy === 'points' ? 'Score' : 'Points');

  const readSquad = () => {
    $$('[data-row]', form).forEach((row) => {
      const entry = (squad[Number(row.dataset.row)] ??= {});
      $$('input, select', row).forEach((inp) => { entry[inp.dataset.stat ?? 'name'] = inp.value; });
    });
  };
  const characterSelect = (entry, who) => {
    const chars = currentMap()?.characters ?? [];
    if (!chars.length) return '';
    return html`<select class="char-select" data-stat="character" aria-label="${who} character">
      <option value="">Character…</option>
      ${chars.map((c) => html`<option ${c === entry?.character ? 'selected' : ''}>${c}</option>`)}
    </select>`;
  };
  const statInputs = (entry, who) => html`${STATS.map((k) => html`
    <input type="text" inputmode="numeric" data-stat="${k}" value="${entry?.[k] ?? ''}"
      placeholder="${k[0].toUpperCase() + k.slice(1)}" aria-label="${who} ${k}">`)}`;
  const linkState = (row) => {
    const input = $('[data-mate]', row);
    const out = $('.link-state', row);
    if (!input || !out) return;
    const r = resolveMate(input.value, players, ownerId());
    out.textContent = r ? r.error ?? r.label : '';
    out.className = `link-state${r?.userId ? ' linked' : ''}${r?.error ? ' warn' : ''}`;
  };

  const renderSquad = () => {
    $$('#pc-seg button', form).forEach((b) => b.classList.toggle('on', Number(b.dataset.n) === count));
    const coop = count > 1;
    const hasChars = (currentMap()?.characters ?? []).length > 0;
    $('#kills-label', form).textContent = coop ? 'Team kills' : 'Kills';
    $('#downs-label', form).textContent = coop ? 'Team downs' : 'Downs';
    $('#points-label', form).textContent = coop ? `Team ${pointsWord().toLowerCase()}` : pointsWord();
    $$('[data-total]', form).forEach((inp) => { inp.placeholder = coop ? 'Blank = add up squad' : inp.dataset.total; });
    const cls = `squad-row${hasChars ? ' with-char' : ''}`;
    if (!coop) {
      $('#mates', form).innerHTML = hasChars ? String(html`
        <div class="squad-grid"><div class="${cls}" data-row="0" style="grid-template-columns:minmax(130px,1fr) minmax(160px,1.4fr)">
          <div class="squad-who">${ownerName()} <span class="dim">played as</span></div>${characterSelect(squad[0], ownerName())}
        </div></div>`) : '';
      return;
    }
    $('#mates', form).innerHTML = String(html`
      <div class="squad-grid">
        <div class="squad-head${hasChars ? ' with-char' : ''}"><span>Squad</span>${hasChars ? html`<span>Character</span>` : ''}<span>Kills</span><span>Points</span><span>Downs</span></div>
        <div class="${cls}" data-row="0">
          <div class="squad-who">${ownerName()} <span class="dim">(owner)</span></div>${characterSelect(squad[0], ownerName())}${statInputs(squad[0], ownerName())}
        </div>
        ${Array.from({ length: count - 1 }, (_, i) => html`<div class="${cls}" data-row="${i + 1}">
          <div class="mate-cell">
            <input type="text" list="player-names" data-mate placeholder="Teammate ${i + 1}" value="${squad[i + 1]?.name ?? ''}" maxlength="60" aria-label="Teammate ${i + 1} name">
            <span class="link-state"></span>
          </div>
          ${characterSelect(squad[i + 1], `Teammate ${i + 1}`)}${statInputs(squad[i + 1], `Teammate ${i + 1}`)}
        </div>`)}
        <small class="dim">Pick teammates from the list to link the run to their profile, or type any name for a guest. Character, kills, points and downs are all optional.</small>
      </div>`);
    $$('[data-row]', form).forEach(linkState);
  };
  const syncMap = () => {
    const map = currentMap();
    $('#round-label', form).textContent = map?.rankBy === 'points' ? 'Round (optional)' : 'Round';
    $('#ee-row', form).hidden = !map?.easterEgg;
    $('#ee-name', form).textContent = map?.easterEgg ?? '';
    readSquad();
    renderSquad();
  };

  form.mapId.addEventListener('change', syncMap);
  form.userId?.addEventListener('change', () => {
    readSquad();
    renderSquad();
  });
  $('#pc-seg', form).addEventListener('click', (e) => {
    if (!e.target.dataset.n) return;
    readSquad();
    count = Number(e.target.dataset.n);
    renderSquad();
  });
  $('#mates', form).addEventListener('input', (e) => {
    if (e.target.matches('[data-mate]')) linkState(e.target.closest('[data-row]'));
  });
  syncMap();

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#run-error', form);
    err.textContent = '';
    const mapIdValue = form.mapId.value;
    if (!mapIdValue) {
      err.textContent = 'Pick a map.';
      return;
    }
    readSquad();
    const stats = (entry) => Object.fromEntries([...STATS, 'character']
      .map((k) => [k, String(entry?.[k] ?? '').trim()]).filter(([, val]) => val !== ''));
    const teammates = [];
    for (const t of squad.slice(1, count)) {
      const r = resolveMate(t?.name ?? '', players, ownerId());
      if (!r) continue;
      if (r.error) {
        err.textContent = r.error;
        return;
      }
      teammates.push({ ...(r.userId ? { userId: r.userId } : { name: r.name }), ...stats(t) });
    }

    const fd = new FormData();
    fd.set('mapId', mapIdValue);
    fd.set('playerCount', String(count));
    fd.set('teammates', JSON.stringify(teammates));
    fd.set('playerStats', JSON.stringify(count > 1 ? stats(squad[0]) : { character: squad[0]?.character ?? '' }));
    for (const k of ['round', 'points', 'kills', 'downs', 'time', 'platform', 'achievedOn', 'proofUrl', 'notes']) {
      fd.set(k, form[k].value);
    }
    fd.set('easterEgg', form.easterEgg.checked ? 'true' : 'false');
    if (form.userId) fd.set('userId', form.userId.value);
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      if (form.proofImage.files[0]) fd.set('proofImage', await prepareImage(form.proofImage.files[0]));
      if (form.removeProofImage?.checked) fd.set('removeProofImage', 'true');
      if (editing) await api.put(`/scores/${v.id}`, fd);
      else await api.post('/scores', fd);
      m.close();
      const map = state.mapById(mapIdValue);
      toast(editing ? 'Run updated.' : `Run logged on ${map.name}! 🧟`);
      state.maps = null;
      if (!editing && location.hash !== `#/maps/${mapIdValue}`) navigate(`/maps/${mapIdValue}${count > 1 ? '?mode=coop' : ''}`);
      else await dataChanged();
    } catch (ex) {
      err.textContent = ex.message;
    } finally {
      btn.disabled = false;
    }
  });
}
