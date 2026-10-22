// "Personal best over time" chart for a player's profile: one map at a time.
// Solo runs are circles (series 1), co-op runs diamonds (series 2); the personal-best
// step line runs through the best result so far. Colors live in .chart-wrap (style.css);
// the pair was checked with the dataviz palette validator against the panel surface.
import { api } from '../api.js';
import { state } from '../app.js';
import { html, raw, $, fmtNum, fmtDate } from '../ui.js';
import { openRunDetail } from './runDetail.js';

const W = 720;
const H = 260;
const M = { top: 18, right: 64, bottom: 30, left: 48 };
const DAY = 86400000;

const compact = (n) => (n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${+(n / 1e3).toFixed(1)}K` : String(n));
function niceMax(v) {
  if (v <= 5) return 5;
  const step = 10 ** Math.floor(Math.log10(v));
  return Math.ceil(v / step) * step;
}

export function progressChart(container, timeline) {
  const counts = new Map();
  for (const r of timeline) counts.set(r.mapId, (counts.get(r.mapId) ?? 0) + 1);
  if (!counts.size) {
    container.innerHTML = '';
    return;
  }
  const mapIds = [...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a));
  container.innerHTML = String(html`
    <div class="section-head"><h2>Progress</h2>
      <select id="chart-map" style="width:auto" aria-label="Map to chart">
        ${mapIds.map((id) => html`<option value="${id}">${state.mapById(id).name} (${counts.get(id)} run${counts.get(id) === 1 ? '' : 's'})</option>`)}
      </select>
    </div>
    <div class="panel chart-wrap"><div id="chart-body"></div></div>`);
  const draw = () => drawMap($('#chart-body', container), timeline.filter((r) => r.mapId === $('#chart-map', container).value));
  $('#chart-map', container).addEventListener('change', draw);
  draw();
}

function drawMap(el, runs) {
  const map = state.mapById(runs[0].mapId);
  const byPoints = map.rankBy === 'points';
  const value = (r) => (byPoints ? r.points : r.round) ?? 0;
  const label = byPoints ? 'Score' : 'Round';
  const sorted = [...runs].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)
    .map((r) => ({ ...r, t: Date.parse(`${r.date}T12:00:00Z`), v: value(r) }));

  let t0 = sorted[0].t;
  let t1 = sorted.at(-1).t;
  if (t1 - t0 < 30 * DAY) {
    const mid = (t0 + t1) / 2;
    t0 = mid - 15 * DAY;
    t1 = mid + 15 * DAY;
  }
  const yMax = niceMax(Math.max(...sorted.map((r) => r.v), 1));
  const x = (t) => M.left + ((t - t0) / (t1 - t0)) * (W - M.left - M.right);
  const y = (v) => H - M.bottom - (v / yMax) * (H - M.top - M.bottom);

  // Personal best so far, as a step line.
  let best = -1;
  const pb = [];
  for (const r of sorted) {
    if (r.v > best) {
      if (pb.length) pb.push([x(r.t), y(best)]);
      best = r.v;
      pb.push([x(r.t), y(best)]);
    }
  }
  pb.push([x(t1), y(best)]);
  const pbPath = pb.map(([px, py], i) => `${i ? 'L' : 'M'}${px.toFixed(1)} ${py.toFixed(1)}`).join(' ');

  const yTicks = Array.from({ length: 5 }, (_, i) => (yMax / 4) * i);
  // Short spans label days; long ones months. Repeated labels are dropped.
  const short = t1 - t0 < 120 * DAY;
  const fmtTick = (t) => new Date(t).toLocaleDateString(undefined, short ? { day: 'numeric', month: 'short' } : { month: 'short', year: '2-digit' });
  const xTicks = Array.from({ length: 5 }, (_, i) => t0 + ((t1 - t0) / 4) * i)
    .filter((t, i, all) => i === 0 || fmtTick(t) !== fmtTick(all[i - 1]));
  const hasSolo = sorted.some((r) => r.playerCount === 1);
  const hasCoop = sorted.some((r) => r.playerCount > 1);
  const describe = (r) => `${fmtDate(r.date)}: ${label.toLowerCase()} ${fmtNum(r.v)}, ${r.playerCount === 1 ? 'solo' : `${r.playerCount}-player`}`;

  const marks = sorted.map((r) => {
    const cx = x(r.t).toFixed(1);
    const cy = y(r.v).toFixed(1);
    const shape = r.playerCount === 1
      ? `<circle cx="${cx}" cy="${cy}" r="5" fill="var(--series-1)" stroke="var(--surface-1)" stroke-width="2"/>`
      : `<rect x="${cx - 5}" y="${cy - 5}" width="10" height="10" transform="rotate(45 ${cx} ${cy})" fill="var(--series-2)" stroke="var(--surface-1)" stroke-width="2"/>`;
    // The transparent circle is the (larger) hover/focus target.
    return `<g class="pt" data-run="${r.id}" tabindex="0" role="button" aria-label="${describe(r).replace(/"/g, '&quot;')}">
      ${shape}<circle cx="${cx}" cy="${cy}" r="12" fill="transparent"/></g>`;
  }).join('');

  el.innerHTML = String(html`
    <div class="chart-legend" aria-hidden="true">
      ${hasSolo ? html`<span><svg width="12" height="12"><circle cx="6" cy="6" r="5" fill="var(--series-1)"/></svg>Solo</span>` : ''}
      ${hasCoop ? html`<span><svg width="12" height="12"><rect x="2" y="2" width="8" height="8" transform="rotate(45 6 6)" fill="var(--series-2)"/></svg>Co-op</span>` : ''}
      <span><svg width="18" height="12"><path d="M1 6H17" stroke="var(--pb-line)" stroke-width="2"/></svg>Personal best</span>
    </div>
    <div class="chart-box">
      <svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img"
        aria-label="${map.name} ${label.toLowerCase()} over time: personal best ${fmtNum(best)} across ${sorted.length} run${sorted.length === 1 ? '' : 's'}">
        ${raw(yTicks.map((v) => `<line x1="${M.left}" x2="${W - M.right}" y1="${y(v)}" y2="${y(v)}" stroke="var(--grid)" stroke-width="1"/>
          <text x="${M.left - 8}" y="${y(v) + 4}" text-anchor="end">${byPoints ? compact(v) : v}</text>`).join(''))}
        ${raw(xTicks.map((t) => `<text x="${x(t)}" y="${H - 8}" text-anchor="middle">${fmtTick(t)}</text>`).join(''))}
        <path d="${pbPath}" fill="none" stroke="var(--pb-line)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
        <text class="value-label" x="${x(t1) + 8}" y="${y(best) + 4}">PB ${byPoints ? compact(best) : best}</text>
        ${raw(marks)}
      </svg>
      <div class="chart-tip" hidden></div>
    </div>
    <details class="chart-table"><summary>View as table</summary>
      <div class="table-wrap" style="margin-top:8px"><table class="board" style="min-width:0">
        <thead><tr><th>Date</th><th>${label}</th><th>Mode</th></tr></thead>
        <tbody>${[...sorted].reverse().map((r) => html`<tr style="cursor:default"><td>${fmtDate(r.date)}</td><td class="num">${fmtNum(r.v)}</td>
          <td>${r.playerCount === 1 ? 'Solo' : `${r.playerCount}-player`}</td></tr>`)}</tbody>
      </table></div>
    </details>`);

  const box = $('.chart-box', el);
  const tip = $('.chart-tip', el);
  const show = (g) => {
    const r = sorted.find((s) => s.id === Number(g.dataset.run));
    tip.innerHTML = String(html`<strong>${fmtNum(r.v)}</strong>${fmtDate(r.date)} · ${r.playerCount === 1 ? 'Solo' : `${r.playerCount}-player`}`);
    tip.hidden = false;
    const pt = g.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    const left = Math.min(Math.max(pt.left - b.left + pt.width / 2 - tip.offsetWidth / 2, 0), b.width - tip.offsetWidth);
    tip.style.left = `${left}px`;
    tip.style.top = `${pt.top - b.top - tip.offsetHeight - 8}px`;
  };
  const hide = () => { tip.hidden = true; };
  for (const g of el.querySelectorAll('.pt')) {
    g.addEventListener('mouseenter', () => show(g));
    g.addEventListener('focus', () => show(g));
    g.addEventListener('mouseleave', hide);
    g.addEventListener('blur', hide);
    const open = async () => openRunDetail((await api.get(`/scores/${g.dataset.run}`)).score);
    g.addEventListener('click', open);
    g.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        open();
      }
    });
    g.style.cursor = 'pointer';
  }
}
