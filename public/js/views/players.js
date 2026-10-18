import { api } from '../api.js';
import { html, $, perkBadge, empty } from '../ui.js';

export async function playersView(root, _params, _query, stale) {
  const { players } = await api.get('/players');
  if (stale()) return;
  let sort = 'records';
  const sorters = {
    records: (a, b) => b.records - a.records || (b.highestRound ?? 0) - (a.highestRound ?? 0),
    round: (a, b) => (b.highestRound ?? 0) - (a.highestRound ?? 0),
    runs: (a, b) => b.runs - a.runs,
    name: (a, b) => a.displayName.localeCompare(b.displayName),
  };

  root.innerHTML = String(html`
    <div class="eyebrow">The crew</div>
    <h1>Survivors</h1>
    <div class="board-controls">
      <div class="seg" id="sort-seg">
        <button data-sort="records">Records</button><button data-sort="round">Highest round</button>
        <button data-sort="runs">Runs</button><button data-sort="name">Name</button>
      </div>
      <span class="grow"></span>
      <a class="btn" href="#/compare">⚔ Head to head</a>
    </div>
    <div id="player-grid"></div>
  `);

  const draw = () => {
    root.querySelectorAll('#sort-seg button').forEach((b) => b.classList.toggle('on', b.dataset.sort === sort));
    const list = [...players].sort(sorters[sort]);
    $('#player-grid', root).innerHTML = String(list.length
      ? html`<div class="grid grid-3">${list.map((p) => html`
        <a class="panel player-card" href="#/players/${p.id}">
          ${perkBadge(p.perk, 56)}
          <div>
            <h3 style="margin:0">${p.displayName}</h3>
            <div class="meta">@${p.username} ${p.role === 'admin' ? html`<span class="badge badge-admin">Admin</span>` : ''}
              ${p.disabled ? html`<span class="badge badge-off">Disabled</span>` : ''}</div>
            <div class="meta" style="margin-top:6px">
              <span class="trophy">🏆 ${p.records}</span> ·
              Best round <strong>${p.highestRound ?? '—'}</strong> ·
              ${p.runs} run${p.runs === 1 ? '' : 's'} · ${p.mapsPlayed} map${p.mapsPlayed === 1 ? '' : 's'}
            </div>
          </div>
        </a>`)}</div>`
      : empty('🧍', 'No survivors yet.'));
  };
  $('#sort-seg', root).addEventListener('click', (e) => {
    if (!e.target.dataset.sort) return;
    sort = e.target.dataset.sort;
    draw();
  });
  draw();
}
