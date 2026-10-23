import { api } from '../api.js';
import { state, dataChanged } from '../app.js';
import { html, $, fmtNum, fmtTime, fmtDate, timeAgo, roundMark, playerLink, perkBadge, openModal, confirmDialog, toast } from '../ui.js';
import { openRunForm } from './runForm.js';

const canEdit = (s) => state.me && (state.isAdmin() || s.player?.id === state.me.id || s.submittedBy?.id === state.me.id);
const inSquad = (s) => state.me && (canEdit(s) || s.teammates.some((t) => t.userId === state.me.id));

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

// Per-member numbers and characters for a co-op run; hidden when nobody entered any.
function squadTable(s) {
  if (s.playerCount === 1) return '';
  const members = [s.player, ...s.teammates].filter(Boolean);
  const hasStats = members.some((m) => (m.kills ?? m.points ?? m.downs) != null);
  const hasChars = members.some((m) => m.character);
  if (!hasStats && !hasChars) return '';
  return html`<table class="squad-stats">
    <thead><tr><th>Squad</th>${hasChars ? html`<th>Character</th>` : ''}${hasStats ? html`<th>Kills</th><th>Points</th><th>Downs</th>` : ''}</tr></thead>
    <tbody>${members.map((m) => html`<tr>
      <td>${m.userId || m === s.player ? html`<a href="#/players/${m.id ?? m.userId}">${m.name}</a>` : m.name}</td>
      ${hasChars ? html`<td>${m.character ?? '—'}</td>` : ''}
      ${hasStats ? html`<td class="num">${fmtNum(m.kills)}</td><td class="num">${fmtNum(m.points)}</td><td class="num">${m.downs ?? '—'}</td>` : ''}
    </tr>`)}</tbody>
  </table>`;
}

function socialHtml(social) {
  const loggedIn = !!state.me;
  return html`
    <div class="reactions" role="group" aria-label="Reactions">
      ${social.reactions.map((r) => html`<button type="button" class="reaction ${r.mine ? 'mine' : ''}" data-react="${r.emoji}"
        aria-pressed="${r.mine}" ${loggedIn ? '' : 'disabled'} title="${loggedIn ? 'React' : 'Log in to react'}">
        <span>${r.emoji}</span><span class="n">${r.count || ''}</span></button>`)}
    </div>
    <div class="section-label">Comments${social.comments.length ? ` (${social.comments.length})` : ''}</div>
    <div class="comments">
      ${social.comments.length ? social.comments.map((c) => html`<div class="comment">
        ${perkBadge(c.user.perk, 28)}
        <div><a class="who" href="#/players/${c.user.id}">${c.user.name}</a><span class="when">${timeAgo(c.createdAt)}</span>
          <div class="body">${c.body}</div></div>
        ${c.canDelete ? html`<button type="button" class="icon-btn" data-del-comment="${c.id}" aria-label="Delete comment">✕</button>` : html`<span></span>`}
      </div>`) : html`<div class="dim type">No comments yet.</div>`}
    </div>
    ${loggedIn ? html`<form class="comment-form" data-comment-form>
      <input type="text" name="body" maxlength="500" placeholder="Talk some trash…" aria-label="Add a comment" required>
      <button class="btn btn-sm">Post</button>
    </form>` : html`<p class="dim"><a href="#/login">Log in</a> to comment.</p>`}`;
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
          <div class="row" style="gap:8px">${playerLink(s.player, 40)}${s.player?.character ? html`<span class="char-tag">as ${s.player.character}</span>` : ''}</div>
          ${s.teammates.map((t) => (t.userId ? html`<a class="muted" href="#/players/${t.userId}">+ ${t.name}</a>` : html`<span class="muted">+ ${t.name}</span>`))}
        </div>
        <div class="grow"></div>
        <div class="flags">
          ${s.easterEgg ? html`<span class="badge badge-ok">🥚 ${map.easterEgg}</span>` : ''}
          ${s.verified ? html`<span class="badge badge-ok">✓ Verified</span>`
            : s.verifyRequested ? html`<span class="badge badge-admin">⏳ Verification requested</span>` : html`<span class="badge">Unverified</span>`}
        </div>
      </div>
      <div class="detail-grid">
        <div><span>${team}Points</span>${fmtNum(s.points)}</div>
        <div><span>${team}Kills</span>${fmtNum(s.kills)}</div>
        <div><span>${team}Downs</span>${s.downs ?? '—'}</div>
        ${s.timeSeconds != null ? html`<div><span>Game time</span>${fmtTime(s.timeSeconds)}</div>` : ''}
        <div><span>Platform</span>${s.platform ?? '—'}</div>
        <div><span>Played</span>${fmtDate(s.achievedOn)}</div>
      </div>
      ${squadTable(s)}
      ${s.notes ? html`<p class="type" style="white-space:pre-wrap">“${s.notes}”</p>` : ''}
      ${embed ?? ''}
      ${s.proofUrl && !embed ? html`<p><a href="${s.proofUrl}" target="_blank" rel="noopener noreferrer nofollow">📹 Watch proof ↗</a></p>` : ''}
      ${s.proofImage ? html`<a href="${s.proofImage}" target="_blank" rel="noopener"><img class="proof-img" src="${s.proofImage}" alt="Proof screenshot" style="margin-top:12px"></a>` : ''}
      <p class="dim" style="font-size:.8rem;margin-top:16px">Logged ${fmtDate(s.createdAt)}${s.submittedBy && s.submittedBy.id !== s.player?.id ? ` by ${s.submittedBy.name}` : ''}.</p>
      <div id="social"><div class="dim type" style="margin:14px 0">Loading comments…</div></div>
      <div class="row" style="justify-content:flex-end;margin-top:16px">
        ${!s.verified && !s.verifyRequested && inSquad(s) && !state.isAdmin() ? html`<button class="btn btn-sm" data-request>Request verification</button>` : ''}
        ${state.isAdmin() ? html`<button class="btn btn-sm" data-verify>${s.verified ? 'Unverify' : '✓ Verify'}</button>` : ''}
        ${canEdit(s) ? html`<button class="btn btn-sm" data-edit>Edit</button><button class="btn btn-sm btn-danger" data-delete>Delete</button>` : ''}
      </div>`,
  });

  const socialBox = $('#social', m.el);
  let commentsChanged = false;
  const showSocial = (social) => {
    socialBox.innerHTML = String(socialHtml(social));
  };
  api.get(`/scores/${s.id}/social`).then(showSocial).catch((err) => {
    socialBox.innerHTML = String(html`<p class="error-text">${err.message}</p>`);
  });
  socialBox.addEventListener('click', async (e) => {
    const react = e.target.closest('[data-react]');
    const del = e.target.closest('[data-del-comment]');
    try {
      if (react) showSocial(await api.post(`/scores/${s.id}/reactions`, { emoji: react.dataset.react }));
      if (del && (await confirmDialog('Delete comment?', 'It will be removed for everyone.', { ok: 'Delete' }))) {
        showSocial(await api.del(`/comments/${del.dataset.delComment}`));
        commentsChanged = true;
      }
    } catch (err) {
      toast(err.message, 'err');
    }
  });
  socialBox.addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = e.target.body;
    try {
      showSocial(await api.post(`/scores/${s.id}/comments`, { body: input.value }));
      commentsChanged = true;
      $('[data-comment-form] input', socialBox)?.focus();
    } catch (err) {
      toast(err.message, 'err');
    }
  });
  // Comment counts on the leaderboard refresh once the modal closes.
  const observer = new MutationObserver(() => {
    if (m.el.isConnected) return;
    observer.disconnect();
    if (commentsChanged) dataChanged();
  });
  observer.observe($('#modal-root'), { childList: true });

  $('[data-request]', m.el)?.addEventListener('click', async (e) => {
    try {
      await api.post(`/scores/${s.id}/request-verification`);
      e.target.replaceWith(Object.assign(document.createElement('span'), { className: 'badge badge-admin', textContent: '⏳ Requested' }));
      toast('Asked the admins to verify this run.');
    } catch (err) {
      toast(err.message, 'err');
    }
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
