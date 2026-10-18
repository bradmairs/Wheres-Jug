import { api } from '../api.js';
import { state, dataChanged, navigate } from '../app.js';
import { html, $, $$, fmtTime, openModal, toast } from '../ui.js';

let playersCache = null;
const loadPlayers = async () => {
  playersCache ??= (await api.get('/players')).players.filter((p) => !p.disabled);
  return playersCache;
};
export const forgetPlayers = () => {
  playersCache = null;
};

// Opens the add/edit form. Pass { score } to edit, or { mapId, playerCount } to prefill a new run.
export async function openRunForm({ score = null, mapId = null, playerCount = 1 }) {
  if (!state.me) return navigate('/login');
  const [maps, players] = await Promise.all([state.loadMaps(), loadPlayers()]);
  const editing = !!score;
  const v = score ?? { mapId: mapId ?? '', playerCount, teammates: [], player: { id: state.me.id } };
  const today = new Date().toISOString().slice(0, 10);

  const m = openModal({
    title: editing ? 'Edit run' : 'Log a run',
    body: html`
      <form class="form" id="run-form" novalidate>
        <div class="form-grid">
          <label class="field" style="grid-column:1/-1"><span>Map</span>
            <select name="mapId" required ${editing ? 'disabled' : ''}>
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
        <div id="mates" class="form-grid"></div>
        <datalist id="player-names">${players.map((p) => html`<option value="${p.displayName}">`)}</datalist>

        <div class="form-grid">
          <label class="field"><span id="round-label">Round</span><input type="number" name="round" min="1" max="1000" inputmode="numeric" value="${v.round ?? ''}"></label>
          <label class="field"><span id="points-label">Points</span><input type="text" name="points" inputmode="numeric" placeholder="e.g. 1,250,000" value="${v.points ?? ''}"></label>
          <label class="field"><span>Kills</span><input type="text" name="kills" inputmode="numeric" value="${v.kills ?? ''}"></label>
          <label class="field"><span>Downs</span><input type="number" name="downs" min="0" value="${v.downs ?? ''}"></label>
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
  const mateValues = v.teammates.map((t) => t.name);

  const syncMap = () => {
    const map = state.mapById(form.mapId.value);
    const pts = map?.rankBy === 'points';
    $('#round-label', form).textContent = pts ? 'Round (optional)' : 'Round';
    $('#points-label', form).textContent = pts ? 'Score' : 'Points';
    $('#ee-row', form).hidden = !map?.easterEgg;
    $('#ee-name', form).textContent = map?.easterEgg ?? '';
  };
  const syncCount = () => {
    $$('#pc-seg button', form).forEach((b) => b.classList.toggle('on', Number(b.dataset.n) === count));
    $$('#mates input', form).forEach((inp, i) => { mateValues[i] = inp.value; });
    $('#mates', form).innerHTML = String(html`${Array.from({ length: count - 1 }, (_, i) => html`
      <label class="field"><span>Teammate ${i + 1}</span>
        <input type="text" list="player-names" data-mate placeholder="Survivor name" value="${mateValues[i] ?? ''}" maxlength="32">
      </label>`)}
      ${count > 1 ? html`<small class="dim" style="grid-column:1/-1">Names that match a registered survivor link the run to their profile too.</small>` : ''}`);
  };
  form.mapId.addEventListener('change', syncMap);
  $('#pc-seg', form).addEventListener('click', (e) => {
    if (!e.target.dataset.n) return;
    count = Number(e.target.dataset.n);
    syncCount();
  });
  syncMap();
  syncCount();

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#run-error', form);
    err.textContent = '';
    const mapIdValue = editing ? v.mapId : form.mapId.value;
    if (!mapIdValue) {
      err.textContent = 'Pick a map.';
      return;
    }
    const ownerId = form.userId ? Number(form.userId.value) : v.player?.id ?? state.me.id;
    const teammates = $$('[data-mate]', form).map((inp) => inp.value.trim()).filter(Boolean).map((name) => {
      const match = players.find((p) => p.displayName.toLowerCase() === name.toLowerCase() && p.id !== ownerId);
      return match ? { userId: match.id } : { name };
    });

    const fd = new FormData();
    fd.set('mapId', mapIdValue);
    fd.set('playerCount', String(count));
    fd.set('teammates', JSON.stringify(teammates));
    for (const k of ['round', 'points', 'kills', 'downs', 'time', 'platform', 'achievedOn', 'proofUrl', 'notes']) {
      fd.set(k, form[k].value);
    }
    fd.set('easterEgg', form.easterEgg.checked ? 'true' : 'false');
    if (form.userId) fd.set('userId', form.userId.value);
    if (form.proofImage.files[0]) fd.set('proofImage', form.proofImage.files[0]);
    if (form.removeProofImage?.checked) fd.set('removeProofImage', 'true');

    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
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
