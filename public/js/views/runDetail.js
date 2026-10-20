import { api } from '../api.js';
import { state, dataChanged } from '../app.js';
import { html, $, fmtNum, fmtTime, fmtDate, roundMark, playerLink, openModal, confirmDialog, toast } from '../ui.js';
import { openRunForm } from './runForm.js';

const canEdit = (s) => state.me && (state.isAdmin() || s.player?.id === state.me.id || s.submittedBy?.id === state.me.id);

// YouTube / Twitch links get an embedded player; anything else is a plain link.
function embedFor(url) {
  try {
    const u = new URL(url);
    let yt = null;
    if (/(^|\.)youtube\.com$/.test(u.hostname)) yt = u.searchParams.get('v') ?? u.pathname.match(/\/(?:shorts|live|embed)\/([\w-]+)/)?.[1];
    if (u.hostname === 'youtu.be') yt = u.pathname.slice(1);
    if (yt && /^[\w-]{6,20}$/.test(yt)) {
      return html`<iframe style="width:100%;aspect-ratio:16/9;border:0;border-radius:8px" src="https://www.youtube-nocookie.com/embed/${yt}"
        allow="encrypted-media; picture-in-picture" allowfullscreen title="Proof video"></iframe>`;
    }
  } catch {
    // not a URL we can embed
  }
  return null;
}

// Per-member numbers for a co-op run; hidden when nobody entered any.
function squadTable(s) {
  if (s.playerCount === 1) return '';
  const members = [s.player, ...s.teammates].filter(Boolean);
  if (!members.some((m) => (m.kills ?? m.points ?? m.downs) != null)) return '';
  return html`<table class="squad-stats">
    <thead><tr><th>Squad</th><th>Kills</th><th>Points</th><th>Downs</th></tr></thead>
    <tbody>${members.map((m) => html`<tr>
      <td>${m.userId || m === s.player ? html`<a href="#/players/${m.id ?? m.userId}">${m.name}</a>` : m.name}</td>
      <td class="num">${fmtNum(m.kills)}</td><td class="num">${fmtNum(m.points)}</td><td class="num">${m.downs ?? '—'}</td>
    </tr>`)}</tbody>
  </table>`;
}

export function openRunDetail(s) {
  if (!s) return;
  const map = state.mapById(s.mapId);
  const embed = s.proofUrl ? embedFor(s.proofUrl) : null;
  const team = s.playerCount > 1 ? 'Team ' : '';
  const m = openModal({
    title: `${map.name} — ${s.playerCount === 1 ? 'Solo' : `${s.playerCount}-player`}`,
    body: html`
      <div class="row" style="gap:24px;align-items:center">
        ${map.rankBy === 'points'
          ? html`<span class="round round-lg">${fmtNum(s.points)}</span>`
          : html`<div><div class="label">Round</div>${roundMark(s.round, 'round-lg')}</div>`}
        <div class="squad">
          ${playerLink(s.player, 40)}
          ${s.teammates.map((t) => (t.userId ? html`<a class="muted" href="#/players/${t.userId}">+ ${t.name}</a>` : html`<span class="muted">+ ${t.name}</span>`))}
        </div>
        <div class="grow"></div>
        <div class="flags">
          ${s.easterEgg ? html`<span class="badge badge-ok">🥚 ${map.easterEgg}</span>` : ''}
          ${s.verified ? html`<span class="badge badge-ok">✓ Verified</span>` : html`<span class="badge">Unverified</span>`}
        </div>
      </div>
      <div class="detail-grid">
        <div><span>${team}Points</span>${fmtNum(s.points)}</div>
        <div><span>${team}Kills</span>${fmtNum(s.kills)}</div>
        <div><span>${team}Downs</span>${s.downs ?? '—'}</div>
        <div><span>Game time</span>${fmtTime(s.timeSeconds)}</div>
        <div><span>Platform</span>${s.platform ?? '—'}</div>
        <div><span>Played</span>${fmtDate(s.achievedOn)}</div>
      </div>
      ${squadTable(s)}
      ${s.notes ? html`<p class="type" style="white-space:pre-wrap">“${s.notes}”</p>` : ''}
      ${embed ?? ''}
      ${s.proofUrl && !embed ? html`<p><a href="${s.proofUrl}" target="_blank" rel="noopener noreferrer nofollow">📹 Watch proof ↗</a></p>` : ''}
      ${s.proofImage ? html`<a href="${s.proofImage}" target="_blank" rel="noopener"><img class="proof-img" src="${s.proofImage}" alt="Proof screenshot" style="margin-top:12px"></a>` : ''}
      <p class="dim" style="font-size:.8rem;margin-top:16px">Logged ${fmtDate(s.createdAt)}${s.submittedBy && s.submittedBy.id !== s.player?.id ? ` by ${s.submittedBy.name}` : ''}.</p>
      <div class="row" style="justify-content:flex-end;margin-top:8px">
        ${state.isAdmin() ? html`<button class="btn btn-sm" data-verify>${s.verified ? 'Unverify' : '✓ Verify'}</button>` : ''}
        ${canEdit(s) ? html`<button class="btn btn-sm" data-edit>Edit</button><button class="btn btn-sm btn-danger" data-delete>Delete</button>` : ''}
      </div>`,
  });

  $('[data-edit]', m.el)?.addEventListener('click', () => {
    m.close();
    openRunForm({ score: s });
  });
  $('[data-delete]', m.el)?.addEventListener('click', async () => {
    m.close();
    if (!(await confirmDialog('Delete run?', 'This removes the run from every leaderboard. There is no undo.', { ok: 'Delete' }))) return;
    try {
      await api.del(`/scores/${s.id}`);
      toast('Run deleted.');
      await dataChanged();
    } catch (err) {
      toast(err.message, 'err');
    }
  });
  $('[data-verify]', m.el)?.addEventListener('click', async () => {
    try {
      await api.post(`/scores/${s.id}/verify`, { verified: !s.verified });
      m.close();
      toast(s.verified ? 'Run unverified.' : 'Run verified ✓');
      await dataChanged();
    } catch (err) {
      toast(err.message, 'err');
    }
  });
}
