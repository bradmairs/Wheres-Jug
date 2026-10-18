import { api } from '../api.js';
import { state } from '../app.js';
import { html, $, $$, fmtNum, fmtTime, fmtDate, roundMark, playerLink, gameBadge, empty } from '../ui.js';
import { openRunForm } from './runForm.js';
import { openRunDetail } from './runDetail.js';

export function squadCell(s) {
  return html`<div class="squad">
    ${playerLink(s.player)}
    ${s.teammates.length ? html`<div class="squad-mates">${s.teammates.map((t) => (t.userId
      ? html`<a href="#/players/${t.userId}">+ ${t.name}</a>`
      : html`<span>+ ${t.name}</span>`))}</div>` : ''}
  </div>`;
}

export function flags(s) {
  return html`<div class="flags">
    ${s.easterEgg ? html`<span class="badge badge-ok" title="Main Easter egg completed">🥚 EE</span>` : ''}
    ${s.verified ? html`<span class="badge badge-ok" title="Verified by an admin">✓</span>` : ''}
    ${s.proofUrl || s.proofImage ? html`<span class="badge" title="Has proof">📹</span>` : ''}
  </div>`;
}

export async function mapView(root, [id], query, stale) {
  await state.loadMaps();
  const tab = query.get('mode') === 'coop' ? 'coop' : 'solo';
  let size = 'all';
  let platform = '';
  let best = true;

  let data = await api.get(`/maps/${id}`);
  if (stale()) return;
  const { map } = data;
  const points = map.rankBy === 'points';

  root.innerHTML = String(html`
    <section class="hero" style="--hero-img:url('${map.image}');min-height:360px">
      <div class="row" style="margin-bottom:10px">${gameBadge(map.game)}<span class="badge">${map.release}</span>
        ${points ? html`<span class="badge">Ranked by score</span>` : ''}</div>
      <h1>${map.name}</h1>
      <p class="type">${map.blurb}</p>
      <div class="hero-meta">
        <div><span>Location</span>${map.location}</div>
        <div><span>Crew</span>${map.crew}</div>
        <div><span>Wonder weapon</span>${map.wonderWeapon}</div>
        ${map.easterEgg ? html`<div><span>Main Easter egg</span>🥚 ${map.easterEgg}</div>` : ''}
      </div>
      <div class="stat-strip">
        <div class="stat stat-red"><div class="stat-value">${data.stats.runs}</div><div class="stat-label">Runs</div></div>
        <div class="stat"><div class="stat-value">${data.stats.players}</div><div class="stat-label">Survivors</div></div>
        ${points ? '' : html`<div class="stat"><div class="stat-value">${data.stats.averageRound ?? '—'}</div><div class="stat-label">Average round</div></div>`}
        <div class="stat"><div class="stat-value">${fmtNum(data.stats.totalKills)}</div><div class="stat-label">Kills</div></div>
        ${map.easterEgg ? html`<div class="stat stat-115"><div class="stat-value">${data.stats.easterEggs}</div><div class="stat-label">Easter eggs</div></div>` : ''}
      </div>
    </section>

    <div class="board-controls">
      <div class="seg" id="mode-seg">
        <button data-mode="solo">Solo</button><button data-mode="coop">Co-op</button>
      </div>
      <div class="chips" id="size-chips"></div>
      <select id="platform" style="width:auto">
        <option value="">All platforms</option>
        ${state.config.platforms.map((p) => html`<option>${p}</option>`)}
      </select>
      <label class="check"><input type="checkbox" id="best" checked> Best run per survivor</label>
      <span class="grow"></span>
      <a class="btn btn-sm btn-ghost" href="/api/maps/${map.id}/scores.csv" download>⬇ CSV</a>
      ${state.me ? html`<button class="btn btn-red" id="log-here">＋ Log a ${map.name} run</button>` : ''}
    </div>
    <div id="board"></div>
  `);

  let mode = tab;
  const draw = () => {
    $$('#mode-seg button', root).forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
    $('#size-chips', root).innerHTML = mode === 'coop'
      ? String(html`${['all', '2', '3', '4'].map((n) => html`<button class="chip ${size === n ? 'on' : ''}" data-size="${n}">${n === 'all' ? 'Any size' : `${n} players`}</button>`)}`)
      : '';
    const rows = data[mode]
      .filter((s) => mode === 'solo' || size === 'all' || s.playerCount === Number(size))
      .filter((s) => !platform || s.platform === platform);
    const board = $('#board', root);
    if (!rows.length) {
      board.innerHTML = String(empty(mode === 'solo' ? '🧍' : '👥',
        `No ${mode === 'solo' ? 'solo' : 'co-op'} runs yet${platform ? ` on ${platform}` : ''}. The record is wide open.`));
      return;
    }
    // Re-number after filtering so rank 1 is always the top visible row.
    board.innerHTML = String(html`<div class="table-wrap"><table class="board">
      <thead><tr>
        <th>#</th><th>${mode === 'solo' ? 'Survivor' : 'Squad'}</th>
        <th>${points ? 'Score' : 'Round'}</th>${points ? html`<th>Round</th>` : html`<th>Points</th>`}
        <th>Kills</th><th>Downs</th><th>Game time</th>${mode === 'coop' ? html`<th>Size</th>` : ''}<th>Platform</th><th>Date</th><th></th>
      </tr></thead>
      <tbody>${rows.map((s, i) => html`<tr data-id="${s.id}">
        <td><span class="rank ${i < 3 ? `rank-${i + 1}` : ''}">${i + 1}</span></td>
        <td>${squadCell(s)}</td>
        <td>${points ? html`<span class="round">${fmtNum(s.points)}</span>` : roundMark(s.round)}</td>
        <td class="num">${points ? (s.round ?? '—') : fmtNum(s.points)}</td>
        <td class="num">${fmtNum(s.kills)}</td>
        <td class="num">${s.downs ?? '—'}</td>
        <td class="num">${fmtTime(s.timeSeconds)}</td>
        ${mode === 'coop' ? html`<td class="num">${s.playerCount}P</td>` : ''}
        <td class="muted">${s.platform ?? '—'}</td>
        <td class="muted num">${fmtDate(s.achievedOn ?? s.createdAt)}</td>
        <td>${flags(s)}</td>
      </tr>`)}</tbody>
    </table></div>`);
  };

  const reload = async () => {
    data = await api.get(`/maps/${id}?best=${best ? 1 : 0}`);
    draw();
  };

  $('#mode-seg', root).addEventListener('click', (e) => {
    if (!e.target.dataset.mode) return;
    mode = e.target.dataset.mode;
    history.replaceState(null, '', `#/maps/${id}${mode === 'coop' ? '?mode=coop' : ''}`);
    draw();
  });
  $('#size-chips', root).addEventListener('click', (e) => {
    if (!e.target.dataset.size) return;
    size = e.target.dataset.size;
    draw();
  });
  $('#platform', root).addEventListener('change', (e) => {
    platform = e.target.value;
    draw();
  });
  $('#best', root).addEventListener('change', (e) => {
    best = e.target.checked;
    reload();
  });
  $('#board', root).addEventListener('click', (e) => {
    if (e.target.closest('a')) return;
    const row = e.target.closest('tr[data-id]');
    if (row) openRunDetail(data[mode].find((s) => s.id === Number(row.dataset.id)));
  });
  $('#log-here', root)?.addEventListener('click', () => openRunForm({ mapId: map.id, playerCount: mode === 'coop' ? 2 : 1 }));
  draw();
}
