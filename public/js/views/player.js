import { api } from '../api.js';
import { state } from '../app.js';
import { html, raw, $, fmtNum, fmtDate, timeAgo, roundMark, perkBadge, mapImg, empty } from '../ui.js';
import { openRunDetail } from './runDetail.js';
import { flags } from './map.js';
import { progressChart } from './progressChart.js';

const pbCell = (rec, map, isRecord) => {
  if (!rec) return html`<span class="dim">—</span>`;
  return html`<span class="row" style="gap:6px">
    ${map.rankBy === 'points' ? html`<span class="round" style="font-size:1.4rem">${fmtNum(rec.points)}</span>` : roundMark(rec.round)}
    ${isRecord ? html`<span class="trophy" title="Map record">🏆</span>` : ''}
    ${rec.easterEgg ? html`<span title="Easter egg">🥚</span>` : ''}
  </span>`;
};

export async function playerView(root, [id], _query, stale) {
  const [data] = await Promise.all([api.get(`/players/${id}`), state.loadMaps()]);
  if (stale()) return;
  const { player: p, bests, achievements, characters, timeline } = data;
  let runs = data.runs;
  const defs = new Map(state.config.achievements.map((a) => [a.id, a]));
  const unlocked = achievements.filter((a) => a.unlocked).length;
  const favourite = [...bests].sort((a, b) => b.runs - a.runs)[0];
  const favMap = favourite?.runs ? state.mapById(favourite.mapId) : null;

  root.innerHTML = String(html`<div id="profile">
    <section class="hero" style="${favMap ? `--hero-img:url('${favMap.image}')` : ''}">
      <div class="profile-head">
        ${perkBadge(p.perk, 96)}
        <div>
          <div class="eyebrow">Survivor file</div>
          <h1 style="margin-bottom:4px">${p.displayName}</h1>
          <div class="muted">@${p.username}${p.psnUsername ? html` · 🎮 ${p.psnUsername}` : ''} ${p.role === 'admin' ? html`<span class="badge badge-admin">Admin</span>` : ''}
            ${p.disabled ? html`<span class="badge badge-off">Disabled</span>` : ''}
            · joined ${fmtDate(p.createdAt)}${p.lastLogin ? ` · last seen ${timeAgo(p.lastLogin)}` : ''}</div>
          ${favMap ? html`<div class="muted type" style="margin-top:6px">Favourite map: ${favMap.name}</div>` : ''}
        </div>
        <span class="grow"></span>
        <a class="btn" href="#/compare?a=${p.id}">⚔ Challenge</a>
      </div>
      <div class="stat-strip">
        <div class="stat stat-red"><div class="stat-value">${p.highestRound ?? '—'}</div><div class="stat-label">Highest round</div></div>
        <div class="stat"><div class="stat-value">${p.records}</div><div class="stat-label">Records held</div></div>
        <div class="stat"><div class="stat-value">${p.runs}</div><div class="stat-label">Runs</div></div>
        <div class="stat"><div class="stat-value">${fmtNum(p.totalKills)}</div><div class="stat-label">Kills</div></div>
        <div class="stat stat-115"><div class="stat-value">${p.easterEggs}</div><div class="stat-label">Easter eggs</div></div>
        <div class="stat"><div class="stat-value">${p.mapsPlayed}/${bests.length}</div><div class="stat-label">Maps played</div></div>
      </div>
    </section>

    <section class="section">
      <div class="section-head"><h2>Achievements</h2><span class="muted">${unlocked} / ${achievements.length} unlocked</span></div>
      <div class="medals">${achievements.map((a) => {
        const d = defs.get(a.id);
        return html`<div class="medal ${a.unlocked ? 'on' : ''}" title="${d.description}">
          <div class="ico">${d.icon}</div>
          <div class="grow"><div class="name">${d.name}</div><div class="desc">${d.description}</div>
            ${a.unlocked ? '' : html`<div class="progress"><div style="width:${Math.round(a.progress * 100)}%"></div></div>`}</div>
        </div>`;
      })}</div>
    </section>

    <section class="section" id="progress"></section>

    ${characters.length ? html`<section class="section">
      <div class="section-head"><h2>Characters</h2><span class="muted">Who ${p.displayName} plays as</span></div>
      <div class="table-wrap"><table class="board" style="min-width:420px">
        <thead><tr><th>Character</th><th>Runs</th><th>Highest round</th><th>Kills</th></tr></thead>
        <tbody>${characters.map((c) => html`<tr style="cursor:default">
          <td><strong>${c.character}</strong></td><td class="num">${c.runs}</td>
          <td>${c.highestRound ? roundMark(c.highestRound) : html`<span class="dim">—</span>`}</td>
          <td class="num">${fmtNum(c.kills)}</td>
        </tr>`)}</tbody>
      </table></div>
    </section>` : ''}

    <section class="section">
      <div class="section-head"><h2>Personal bests</h2></div>
      <div class="table-wrap"><table class="board">
        <thead><tr><th>Map</th><th>Solo best</th><th>Co-op best</th><th>Runs</th></tr></thead>
        <tbody>${['bo1', 'bo2'].map((g) => html`
          <tr style="cursor:default"><td colspan="4" class="eyebrow" style="padding-top:16px">${g === 'bo1' ? 'Black Ops' : 'Black Ops II'}</td></tr>
          ${bests.filter((b) => state.mapById(b.mapId).game === g).map((b) => {
            const map = state.mapById(b.mapId);
            return html`<tr data-map="${map.id}">
              <td><a class="row" style="text-decoration:none;flex-wrap:nowrap" href="#/maps/${map.id}">
                <span style="width:72px;flex-shrink:0">${mapImg(map)}</span><strong>${map.name}</strong></a></td>
              <td ${b.solo ? raw(`data-run="${b.solo.id}" data-activate tabindex="0"`) : ''}>${pbCell(b.solo, map, b.soloRecord)}</td>
              <td ${b.coop ? raw(`data-run="${b.coop.id}" data-activate tabindex="0"`) : ''}>${pbCell(b.coop, map, b.coopRecord)}</td>
              <td class="num muted">${b.runs || '—'}</td>
            </tr>`;
          })}`)}
        </tbody>
      </table></div>
    </section>

    <section class="section">
      <div class="section-head"><h2>Run history</h2><span class="muted">${data.total} run${data.total === 1 ? '' : 's'}</span></div>
      <div id="history"></div>
    </section>
  </div>`);

  const byId = new Map([...bests.flatMap((b) => [b.solo, b.coop]).filter(Boolean), ...runs].map((s) => [s.id, s]));
  const historyRow = (s) => {
    const map = state.mapById(s.mapId);
    const me = s.player?.id === p.id ? s.player : s.teammates.find((t) => t.userId === p.id);
    return html`<tr data-run="${s.id}" data-activate tabindex="0" aria-label="${map.name} run: open details">
      <td>${map.name}</td>
      <td>${map.rankBy === 'points' ? fmtNum(s.points) : roundMark(s.round)}</td>
      <td class="muted">${s.playerCount === 1 ? 'Solo' : [s.player?.name, ...s.teammates.map((t) => t.name)].join(', ')}</td>
      ${showChars ? html`<td class="muted">${me?.character ?? '—'}</td>` : ''}
      <td class="num">${fmtNum(s.kills)}</td>
      <td class="num muted">${fmtDate(s.achievedOn ?? s.createdAt)}</td>
      <td>${flags(s)}</td>
    </tr>`;
  };
  // Characters are no longer entered; the column only appears for older runs that have one.
  let showChars = false;
  const drawHistory = () => {
    showChars = runs.some((s) => [s.player, ...s.teammates].some((m) => m?.character));
    $('#history', root).innerHTML = String(runs.length
      ? html`<div class="table-wrap"><table class="board">
        <thead><tr><th>Map</th><th>Result</th><th>Squad</th>${showChars ? html`<th>Played as</th>` : ''}<th>Kills</th><th>Date</th><th></th></tr></thead>
        <tbody>${runs.map(historyRow)}</tbody></table></div>
        ${runs.length < data.total ? html`<div class="load-more"><button class="btn" id="more-runs">Show more (${runs.length} of ${data.total})</button></div>` : ''}`
      : empty('🧟', 'No runs logged yet.'));
  };
  drawHistory();
  progressChart($('#progress', root), timeline);

  $('#profile', root).addEventListener('click', async (e) => {
    if (e.target.id === 'more-runs') {
      e.target.disabled = true;
      const next = await api.get(`/players/${p.id}/runs?offset=${runs.length}`);
      runs = [...runs, ...next.runs];
      next.runs.forEach((s) => byId.set(s.id, s));
      drawHistory();
      return;
    }
    if (e.target.closest('a') || e.target.closest('#progress')) return;
    const cell = e.target.closest('[data-run]');
    if (cell?.dataset.run) openRunDetail(byId.get(Number(cell.dataset.run)));
  });
}
