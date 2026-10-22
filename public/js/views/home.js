import { api } from '../api.js';
import { state } from '../app.js';
import { html, fmtNum, timeAgo, roundMark, playerLink, perkBadge, mapImg, empty } from '../ui.js';
import { openRunForm } from './runForm.js';
import { mapCard } from './maps.js';
import { periodLabel } from './map.js';

export function describeRun(s, map) {
  const value = map.rankBy === 'points' ? `${fmtNum(s.points)} points` : `round ${s.round}`;
  const squad = s.playerCount === 1 ? 'solo' : `${s.playerCount}-player`;
  return `${value} ${squad} on ${map.name}`;
}

export async function homeView(root, _params, _query, stale) {
  const [stats, maps] = await Promise.all([api.get('/stats'), state.loadMaps(true)]);
  if (stale()) return;
  const { totals, highest, leaders, recent, month } = stats;
  const highMap = highest && state.mapById(highest.mapId);
  const heroMap = highMap ?? maps.find((m) => m.id === 'origins');

  const featured = [...maps].filter((m) => m.runs > 0).sort((a, b) => b.runs - a.runs).slice(0, 6);
  const showcase = featured.length ? featured : maps.filter((m) => ['kino-der-toten', 'moon', 'origins', 'mob-of-the-dead', 'shangri-la', 'town'].includes(m.id));

  root.innerHTML = String(html`
    <section class="hero" style="--hero-img:url('${heroMap.image}')">
      <div class="eyebrow">Black Ops · Black Ops II · Zombies</div>
      <h1>${state.config.siteName}</h1>
      <p class="type">Every high round, every Easter egg, every 4-player wipe on round 31 — logged and ranked across all
        ${maps.length} Zombies maps from Black Ops and Black Ops II.</p>
      <div class="row" style="margin-top:20px">
        ${state.me
          ? html`<button class="btn btn-red" id="hero-log">＋ Log a run</button>`
          : html`<a class="btn btn-red" href="#/login">Log in to post scores</a>`}
        <a class="btn" href="#/maps">Browse maps</a>
        <a class="btn btn-ghost" href="#/box">🎁 Spin the Mystery Box</a>
      </div>
      <div class="stat-strip">
        <div class="stat stat-red"><div class="stat-value">${fmtNum(totals.runs)}</div><div class="stat-label">Runs logged</div></div>
        <div class="stat"><div class="stat-value">${fmtNum(totals.kills)}</div><div class="stat-label">Zombies killed</div></div>
        <div class="stat stat-115"><div class="stat-value">${fmtNum(totals.easterEggs)}</div><div class="stat-label">Easter eggs done</div></div>
        <div class="stat"><div class="stat-value">${totals.mapsPlayed}/${maps.length}</div><div class="stat-label">Maps conquered</div></div>
        <div class="stat"><div class="stat-value">${fmtNum(totals.players)}</div><div class="stat-label">Survivors</div></div>
      </div>
    </section>

    <div class="grid grid-2 section">
      <div class="panel">
        <h3 class="panel-title">💀 Highest round ever</h3>
        ${highest
          ? html`<div class="spotlight">
              <div>${roundMark(highest.round, 'round-xl')}</div>
              <div>
                <div class="row">${playerLink(highest.player, 36)}
                  ${highest.teammates.length ? html`<span class="muted">+ ${highest.teammates.map((t) => t.name).join(', ')}</span>` : ''}</div>
                <p class="muted" style="margin:.6em 0">${highest.playerCount === 1 ? 'Solo' : `${highest.playerCount}-player`} on
                  <a href="#/maps/${highMap.id}">${highMap.name}</a></p>
                <a class="btn btn-sm" href="#/maps/${highMap.id}">View leaderboard</a>
              </div>
            </div>`
          : empty('🧟', 'No rounds logged yet. Be the first one off the starting room.')}
      </div>
      <div class="panel">
        <h3 class="panel-title">🏆 Most records held</h3>
        ${leaders.length
          ? html`<div class="leaders">${leaders.map((l, i) => html`
              <a class="leader" href="#/players/${l.id}">
                <span class="rank rank-${i + 1}">${i + 1}</span>${perkBadge(l.perk, 30)}<span>${l.name}</span>
                <span class="count">${l.records} 🏆</span>
              </a>`)}</div>`
          : empty('🏆', 'No records yet. Every map is up for grabs.')}
      </div>
    </div>

    <section class="section">
      <div class="section-head"><h2>This month</h2><span class="muted">${periodLabel(month.period)}</span></div>
      ${month.top.length
        ? html`<div class="leaders">${month.top.map((s, i) => {
            const map = state.mapById(s.mapId);
            return html`<a class="leader" href="#/maps/${map.id}?period=month${s.playerCount > 1 ? '&mode=coop' : ''}">
              <span class="rank ${i < 3 ? `rank-${i + 1}` : ''}">${i + 1}</span>${perkBadge(s.player?.perk, 30)}
              <span><strong>${s.player?.name ?? 'Someone'}</strong>${s.teammates.length ? html` <span class="muted">+${s.teammates.length}</span>` : ''}
                <span class="muted"> · ${map.name} · ${s.playerCount === 1 ? 'solo' : `${s.playerCount}P`}</span></span>
              <span class="count" style="color:inherit">${roundMark(s.round)}</span>
            </a>`;
          })}</div>`
        : empty('📅', 'No runs logged this month yet. First one in takes the top spot.')}
    </section>

    <section class="section">
      <div class="section-head"><h2>Map records</h2><a class="btn btn-sm" href="#/maps">All ${maps.length} maps →</a></div>
      <div class="grid grid-3">${showcase.map(mapCard)}</div>
    </section>

    <section class="section">
      <div class="section-head"><h2>Latest transmissions</h2></div>
      ${recent.length
        ? html`<div class="feed">${recent.map((s) => {
            const map = state.mapById(s.mapId);
            return html`<a class="feed-item" href="#/maps/${map.id}">
              ${mapImg(map)}
              <div class="what"><strong>${s.player?.name ?? 'Someone'}</strong>
                ${s.teammates.length ? html`<span class="muted">+${s.teammates.length}</span>` : ''}
                reached ${describeRun(s, map)}
                ${s.easterEgg ? html` <span class="badge badge-ok">🥚 EE</span>` : ''}
                ${s.verified ? html` <span class="badge badge-ok">✓ Verified</span>` : ''}</div>
              <div class="when">${timeAgo(s.createdAt)}</div>
            </a>`;
          })}</div>`
        : empty('📻', 'Radio silence. Nobody has posted a run yet.')}
    </section>
  `);
  root.querySelector('#hero-log')?.addEventListener('click', () => openRunForm({}));
}
