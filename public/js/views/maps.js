import { state } from '../app.js';
import { html, $, $$, fmtNum, roundMark, mapImg, gameBadge } from '../ui.js';

function recordCell(label, rec, map) {
  if (!rec) return html`<div class="mini-record"><div class="label">${label}</div><div class="who">Unclaimed</div></div>`;
  const names = [rec.player?.name, ...rec.teammates.map((t) => t.name)].filter(Boolean).join(', ');
  return html`<div class="mini-record">
    <div class="label">${label}</div>
    ${map.rankBy === 'points' ? html`<span class="round">${fmtNum(rec.points)}</span>` : roundMark(rec.round)}
    <div class="who" title="${names}">${names}</div>
  </div>`;
}

export const mapCard = (m) => html`
  <a class="map-card" href="#/maps/${m.id}" style="--accent:${m.accent}">
    <div class="map-card-img">
      ${mapImg(m, m.name)}
      <div class="map-card-tags">${gameBadge(m.game)}${m.easterEgg ? html`<span class="badge" title="Has a main Easter egg">🥚</span>` : ''}</div>
    </div>
    <div class="map-card-body">
      <h3 class="map-card-title">${m.name}</h3>
      <div class="map-card-sub">${m.release} · ${m.runs} run${m.runs === 1 ? '' : 's'}</div>
      <div class="map-card-records">
        ${recordCell('Solo record', m.solo, m)}
        ${recordCell('Co-op record', m.coop, m)}
      </div>
    </div>
  </a>`;

export async function mapsView(root, _params, query, stale) {
  const maps = await state.loadMaps(true);
  if (stale()) return;
  let game = query.get('game') ?? 'all';
  let search = '';

  root.innerHTML = String(html`
    <div class="eyebrow">Choose your map</div>
    <h1>Zombies Maps</h1>
    <p class="muted type">${maps.filter((m) => m.game === 'bo1').length} Black Ops maps and
      ${maps.filter((m) => m.game === 'bo2').length} Black Ops II maps. Pick one to see its solo and co-op leaderboards.</p>
    <div class="board-controls">
      <div class="seg" id="game-seg">
        <button data-game="all">All</button><button data-game="bo1">Black Ops</button><button data-game="bo2">Black Ops II</button>
      </div>
      <input type="search" id="map-search" placeholder="Search maps…" style="max-width:260px">
    </div>
    <div id="map-grid"></div>
  `);

  const draw = () => {
    $$('#game-seg button', root).forEach((b) => b.classList.toggle('on', b.dataset.game === game));
    const q = search.toLowerCase();
    const list = maps.filter((m) => (game === 'all' || m.game === game)
      && (!q || `${m.name} ${m.location} ${m.release}`.toLowerCase().includes(q)));
    const groups = game === 'all' ? ['bo1', 'bo2'] : [game];
    $('#map-grid', root).innerHTML = String(html`${groups.map((g) => {
      const items = list.filter((m) => m.game === g);
      if (!items.length) return '';
      return html`<section class="section" style="margin-top:24px">
        <div class="section-head"><h2>${g === 'bo1' ? 'Black Ops' : 'Black Ops II'}</h2></div>
        <div class="grid grid-3">${items.map(mapCard)}</div>
      </section>`;
    })}${list.length ? '' : html`<div class="empty"><span class="big">🔦</span>No maps match that search.</div>`}`);
  };

  $('#game-seg', root).addEventListener('click', (e) => {
    if (!e.target.dataset.game) return;
    game = e.target.dataset.game;
    draw();
  });
  $('#map-search', root).addEventListener('input', (e) => {
    search = e.target.value.trim();
    draw();
  });
  draw();
}
