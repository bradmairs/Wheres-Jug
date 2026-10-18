import { api } from '../api.js';
import { state } from '../app.js';
import { html, $, fmtNum, roundMark, perkBadge, empty } from '../ui.js';

// Best result on a map in any mode, ranked the same way the leaderboards are.
function bestOf(b, map) {
  const runs = [b.solo, b.coop].filter(Boolean);
  if (!runs.length) return null;
  const key = (s) => (map.rankBy === 'points' ? s.points ?? 0 : s.round ?? 0);
  return runs.sort((x, y) => key(y) - key(x))[0];
}

export async function compareView(root, _params, query, stale) {
  const [{ players }] = await Promise.all([api.get('/players'), state.loadMaps()]);
  if (stale()) return;
  let a = query.get('a') ?? (state.me ? String(state.me.id) : '');
  let b = query.get('b') ?? '';

  const opts = (sel) => html`<option value="">Choose survivor…</option>
    ${players.map((p) => html`<option value="${p.id}" ${String(p.id) === sel ? 'selected' : ''}>${p.displayName}</option>`)}`;

  root.innerHTML = String(html`
    <div class="eyebrow">Settle it</div>
    <h1>Head to Head</h1>
    <p class="muted type">Pick two survivors. Each map goes to whoever has the higher personal best (solo or co-op).</p>
    <div class="grid" style="grid-template-columns:1fr auto 1fr;align-items:center;margin:20px 0">
      <select id="pa">${opts(a)}</select><div class="vs">VS</div><select id="pb">${opts(b)}</select>
    </div>
    <div id="cmp"></div>
  `);

  const draw = async () => {
    const out = $('#cmp', root);
    history.replaceState(null, '', `#/compare?a=${a}&b=${b}`);
    if (!a || !b || a === b) {
      out.innerHTML = String(empty('⚔️', a && a === b ? 'Pick two different survivors.' : 'Pick two survivors to compare.'));
      return;
    }
    const [pa, pb] = await Promise.all([api.get(`/players/${a}`), api.get(`/players/${b}`)]);
    let winsA = 0;
    let winsB = 0;
    const rows = state.maps.map((map) => {
      const ra = bestOf(pa.bests.find((x) => x.mapId === map.id), map);
      const rb = bestOf(pb.bests.find((x) => x.mapId === map.id), map);
      const va = ra ? (map.rankBy === 'points' ? ra.points ?? 0 : ra.round ?? 0) : -1;
      const vb = rb ? (map.rankBy === 'points' ? rb.points ?? 0 : rb.round ?? 0) : -1;
      const winner = va > vb ? 'a' : vb > va ? 'b' : null;
      if (winner === 'a') winsA++;
      if (winner === 'b') winsB++;
      const cell = (r) => (r ? (map.rankBy === 'points' ? fmtNum(r.points) : roundMark(r.round)) : html`<span class="dim">—</span>`);
      return html`<tr style="cursor:default">
        <td class="${winner === 'a' ? 'win' : ''}" style="text-align:right">${winner === 'a' ? '◀ ' : ''}${cell(ra)}</td>
        <td style="text-align:center"><a href="#/maps/${map.id}">${map.name}</a></td>
        <td class="${winner === 'b' ? 'win' : ''}">${cell(rb)}${winner === 'b' ? ' ▶' : ''}</td>
      </tr>`;
    });
    out.innerHTML = String(html`
      <div class="panel" style="margin-bottom:16px">
        <div class="grid" style="grid-template-columns:1fr auto 1fr;align-items:center;text-align:center">
          <div>${perkBadge(pa.player.perk, 64)}<h3 style="margin-top:8px">${pa.player.displayName}</h3></div>
          <div class="cmp-score"><span class="${winsA > winsB ? 'win' : ''}">${winsA}</span> – <span class="${winsB > winsA ? 'win' : ''}">${winsB}</span></div>
          <div>${perkBadge(pb.player.perk, 64)}<h3 style="margin-top:8px">${pb.player.displayName}</h3></div>
        </div>
        <p class="type muted" style="text-align:center;margin:0">${winsA === winsB
          ? 'Dead even. Time for a tiebreaker on Origins.'
          : `${winsA > winsB ? pa.player.displayName : pb.player.displayName} leads the rivalry.`}</p>
      </div>
      <div class="table-wrap"><table class="board" style="min-width:480px"><tbody>${rows}</tbody></table></div>`);
  };

  $('#pa', root).addEventListener('change', (e) => { a = e.target.value; draw(); });
  $('#pb', root).addEventListener('change', (e) => { b = e.target.value; draw(); });
  await draw();
}
