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
    ${s.commentCount ? html`<span class="badge" title="${s.commentCount} comment${s.commentCount === 1 ? '' : 's'}">💬 ${s.commentCount}</span>` : ''}
    ${!s.verified && s.verifyRequested ? html`<span class="badge badge-admin" title="Verification requested">⏳</span>` : ''}
  </div>`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function periodLabel(p) {
  let m = /^(\d{4})-(\d{2})$/.exec(p);
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  m = /^(\d{4})-Q([1-4])$/.exec(p);
  if (m) return `Season ${m[2]} ${m[1]} (${MONTHS[m[2] * 3 - 3]}–${MONTHS[m[2] * 3 - 1]})`;
  return 'All time';
}
const seasonOf = (month) => `${month.slice(0, 4)}-Q${Math.floor((Number(month.slice(5, 7)) - 1) / 3) + 1}`;

const PAGE = 50;

export async function mapView(root, [id], query, stale) {
  await state.loadMaps();
  let mode = query.get('mode') === 'coop' ? 'coop' : 'solo';
  let period = query.get('period') ?? 'all';
  let size = 'all';
  let platform = '';
  let best = true;
  let rows = [];
  let total = 0;

  const data = await api.get(`/maps/${id}`);
  if (stale()) return;
  const { map, periods } = data;
  const points = map.rankBy === 'points';
  // Past months and seasons with runs, plus the current ones even when empty.
  const months = [...new Set([periods.month, ...periods.months])];
  const seasons = [...new Set([periods.season, ...periods.months.map(seasonOf)])].sort().reverse();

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
      <select id="period" class="period-select" aria-label="Period">
        <option value="all">All time</option>
        <optgroup label="Months">${months.map((p) => html`<option value="${p}">${p === periods.month ? `This month (${periodLabel(p)})` : periodLabel(p)}</option>`)}</optgroup>
        <optgroup label="Seasons">${seasons.map((p) => html`<option value="${p}">${p === periods.season ? `This season — ${periodLabel(p)}` : periodLabel(p)}</option>`)}</optgroup>
      </select>
      <div class="chips" id="size-chips"></div>
      <select id="platform" style="width:auto" aria-label="Platform">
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
  $('#period', root).value = [...months, ...seasons].includes(period) ? period : 'all';
  period = $('#period', root).value;

  // Game time is no longer entered; older runs that have one still show it.
  let showTime = false;
  const rowHtml = (s) => html`<tr data-id="${s.id}" data-activate tabindex="0" aria-label="Rank ${s.rank}: open run details">
    <td><span class="rank ${s.rank <= 3 ? `rank-${s.rank}` : ''}">${s.rank}</span></td>
    <td>${squadCell(s)}</td>
    <td>${points ? html`<span class="round">${fmtNum(s.points)}</span>` : roundMark(s.round)}</td>
    <td class="num">${points ? (s.round ?? '—') : fmtNum(s.points)}</td>
    <td class="num">${fmtNum(s.kills)}</td>
    <td class="num">${s.downs ?? '—'}</td>
    ${showTime ? html`<td class="num">${fmtTime(s.timeSeconds)}</td>` : ''}
    ${mode === 'coop' ? html`<td class="num">${s.playerCount}P</td>` : ''}
    <td class="muted">${s.platform ?? '—'}</td>
    <td class="muted num">${fmtDate(s.achievedOn ?? s.createdAt)}</td>
    <td>${flags(s)}</td>
  </tr>`;

  const draw = () => {
    $$('#mode-seg button', root).forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
    $('#size-chips', root).innerHTML = mode === 'coop'
      ? String(html`${['all', '2', '3', '4'].map((n) => html`<button class="chip ${size === n ? 'on' : ''}" data-size="${n}">${n === 'all' ? 'Any size' : `${n} players`}</button>`)}`)
      : '';
    const board = $('#board', root);
    if (!rows.length) {
      const when = period === 'all' ? '' : ` in ${periodLabel(period).replace(/ \(.*\)$/, '')}`;
      board.innerHTML = String(empty(mode === 'solo' ? '🧍' : '👥',
        `No ${mode === 'solo' ? 'solo' : 'co-op'} runs${when}${platform ? ` on ${platform}` : ''} yet. The record is wide open.`));
      return;
    }
    showTime = rows.some((s) => s.timeSeconds != null);
    board.innerHTML = String(html`<div class="table-wrap"><table class="board">
      <caption class="sr-only">${map.name} ${mode === 'solo' ? 'solo' : 'co-op'} leaderboard, ${periodLabel(period)}</caption>
      <thead><tr>
        <th>#</th><th>${mode === 'solo' ? 'Survivor' : 'Squad'}</th>
        <th>${points ? 'Score' : 'Round'}</th>${points ? html`<th>Round</th>` : html`<th>Points</th>`}
        <th>Kills</th><th>Downs</th>${showTime ? html`<th>Game time</th>` : ''}${mode === 'coop' ? html`<th>Size</th>` : ''}<th>Platform</th><th>Date</th><th></th>
      </tr></thead>
      <tbody>${rows.map(rowHtml)}</tbody>
    </table></div>
    ${rows.length < total ? html`<div class="load-more"><button class="btn" id="more">Show more (${rows.length} of ${total})</button></div>` : ''}`);
  };

  // Each change of filter fetches page one again; "Show more" appends the next page.
  let requestId = 0;
  const load = async (append = false) => {
    const mine = ++requestId;
    const params = new URLSearchParams({
      mode, period, best: best ? '1' : '0', offset: String(append ? rows.length : 0), limit: String(PAGE),
    });
    if (mode === 'coop' && size !== 'all') params.set('size', size);
    if (platform) params.set('platform', platform);
    const res = await api.get(`/maps/${id}/board?${params}`);
    // Ignore answers to superseded filters, or arriving after the user left the page.
    if (mine !== requestId || stale()) return;
    rows = append ? [...rows, ...res.rows] : res.rows;
    total = res.total;
    draw();
  };
  const syncUrl = () => {
    const q = new URLSearchParams();
    if (mode === 'coop') q.set('mode', 'coop');
    if (period !== 'all') q.set('period', period);
    history.replaceState(null, '', `#/maps/${id}${q.size ? `?${q}` : ''}`);
  };

  $('#mode-seg', root).addEventListener('click', (e) => {
    if (!e.target.dataset.mode) return;
    mode = e.target.dataset.mode;
    syncUrl();
    load();
  });
  $('#period', root).addEventListener('change', (e) => {
    period = e.target.value;
    syncUrl();
    load();
  });
  $('#size-chips', root).addEventListener('click', (e) => {
    if (!e.target.dataset.size) return;
    size = e.target.dataset.size;
    load();
  });
  $('#platform', root).addEventListener('change', (e) => {
    platform = e.target.value;
    load();
  });
  $('#best', root).addEventListener('change', (e) => {
    best = e.target.checked;
    load();
  });
  $('#board', root).addEventListener('click', (e) => {
    if (e.target.id === 'more') {
      e.target.disabled = true;
      load(true);
      return;
    }
    if (e.target.closest('a')) return;
    const row = e.target.closest('tr[data-id]');
    if (row) openRunDetail(rows.find((s) => s.id === Number(row.dataset.id)));
  });
  $('#log-here', root)?.addEventListener('click', () => openRunForm({ mapId: map.id, playerCount: mode === 'coop' ? 2 : 1 }));
  await load();
}
