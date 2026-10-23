import { api } from './api.js';
import { html, $, setPerks, perkBadge, toast, loading } from './ui.js';
import { homeView } from './views/home.js';
import { mapsView } from './views/maps.js';
import { mapView } from './views/map.js';
import { playersView } from './views/players.js';
import { playerView } from './views/player.js';
import { compareView } from './views/compare.js';
import { boxView } from './views/box.js';
import { adminView } from './views/admin.js';
import { accountView } from './views/account.js';
import { loginView, setupView, inviteView } from './views/auth.js';
import { openRunForm } from './views/runForm.js';

export const state = {
  config: null,
  me: null,
  pendingVerifications: 0,
  maps: null,
  async loadMaps(force = false) {
    if (!this.maps || force) this.maps = (await api.get('/maps')).maps;
    return this.maps;
  },
  mapById(id) {
    return this.maps?.find((m) => m.id === id);
  },
  isAdmin() {
    return this.me?.role === 'admin';
  },
};

const routes = [
  [/^\/$/, homeView, 'home'],
  [/^\/maps$/, mapsView, 'maps'],
  [/^\/maps\/([\w-]+)$/, mapView, 'maps'],
  [/^\/players$/, playersView, 'players'],
  [/^\/players\/(\d+)$/, playerView, 'players'],
  [/^\/compare$/, compareView, 'compare'],
  [/^\/box$/, boxView, 'box'],
  [/^\/admin$/, adminView, 'admin', 'admin'],
  [/^\/account$/, accountView, 'account', 'user'],
  [/^\/login$/, loginView, 'login'],
  [/^\/setup$/, setupView, 'setup'],
  [/^\/invite\/([\w-]+)$/, inviteView, 'login'],
];

export const navigate = (path) => {
  if (location.hash === `#${path}`) render();
  else location.hash = path;
};

function currentPath() {
  const [path, query = ''] = (location.hash.slice(1) || '/').split('?');
  return { path, query: new URLSearchParams(query) };
}

function renderNav(section) {
  const me = state.me;
  const link = (href, label, key) => html`<a href="${href}" class="${section === key ? 'active' : ''}">${label}</a>`;
  $('#nav').innerHTML = String(html`
    ${link('#/', 'Hall of Fame', 'home')}
    ${link('#/maps', 'Maps', 'maps')}
    ${link('#/players', 'Survivors', 'players')}
    ${link('#/compare', 'Head to Head', 'compare')}
    ${link('#/box', 'Mystery Box', 'box')}
    ${me && me.role === 'admin'
      ? html`<a href="#/admin" class="${section === 'admin' ? 'active' : ''}">Admin${state.pendingVerifications
        ? html`<span class="nav-badge" title="Runs waiting for verification">${state.pendingVerifications}</span>` : ''}</a>`
      : ''}
    <span class="spacer"></span>
    ${me
      ? html`
        <button class="btn btn-red btn-sm" id="nav-log-run">＋ Log a run</button>
        <a class="user-chip" href="#/account" title="Your account">${perkBadge(me.perk, 28)}<span>${me.displayName}</span></a>
        <button class="link" id="nav-logout">Log out</button>`
      : link('#/login', 'Log in', 'login')}
  `);
  $('#nav-log-run')?.addEventListener('click', () => openRunForm({}));
  $('#nav-logout')?.addEventListener('click', async () => {
    await api.post('/logout');
    state.me = null;
    toast('Logged out. See you next game.');
    navigate('/');
  });
}

export function applyConfig() {
  const { siteName, motd } = state.config;
  $('#brand-name').textContent = siteName;
  $('#app-version').textContent = `v${state.config.version}`;
  document.title = `${siteName} — Black Ops Zombies Leaderboard`;
  const banner = $('#motd');
  banner.hidden = !motd;
  banner.textContent = motd ?? '';
}

let renderToken = 0;
export async function render() {
  const token = ++renderToken;
  const { path, query } = currentPath();
  const root = $('#view');
  $('#nav').classList.remove('open');

  if (state.config.needsSetup && path !== '/setup') return navigate('/setup');
  const open = path === '/login' || path === '/setup' || path.startsWith('/invite/');
  if (!state.config.publicView && !state.me && !open) return navigate('/login');

  const match = routes.map(([re, view, section, needs]) => ({ m: path.match(re), view, section, needs })).find((r) => r.m);
  renderNav(match?.section);
  if (!match) {
    root.innerHTML = String(html`<div class="empty"><span class="big">🧟</span>Nothing here but zombies. <a href="#/">Head back to safety.</a></div>`);
    return;
  }
  if (match.needs === 'user' && !state.me) return navigate('/login');
  if (match.needs === 'admin' && !state.isAdmin()) {
    root.innerHTML = String(html`<div class="empty"><span class="big">🔒</span>Admins only.</div>`);
    return;
  }

  root.innerHTML = String(loading());
  try {
    await match.view(root, match.m.slice(1), query, () => token !== renderToken);
  } catch (err) {
    if (token !== renderToken) return;
    if (err.status === 401) return navigate('/login');
    root.innerHTML = String(html`<div class="empty"><span class="big">☠️</span>${err.message}</div>`);
  }
  if (token === renderToken) window.scrollTo({ top: 0, behavior: 'instant' });
}

// Re-reads who is logged in (and, for admins, how many runs are waiting) without a page load.
export async function refreshMe() {
  const me = await api.get('/me');
  state.me = me.user;
  state.pendingVerifications = me.pendingVerifications ?? 0;
}

// Called after a run is added/edited/deleted so cached map stats refresh.
export async function dataChanged() {
  state.maps = null;
  if (state.isAdmin()) await refreshMe();
  await render();
}

async function boot() {
  const [config, me] = await Promise.all([api.get('/config'), api.get('/me')]);
  state.config = config;
  state.me = me.user;
  state.pendingVerifications = me.pendingVerifications ?? 0;
  setPerks(config.perks);
  applyConfig();
  $('#nav-toggle').addEventListener('click', () => {
    const open = $('#nav').classList.toggle('open');
    $('#nav-toggle').setAttribute('aria-expanded', String(open));
  });
  window.addEventListener('hashchange', render);
  await render();
}

boot().catch((err) => {
  $('#view').innerHTML = String(html`<div class="empty"><span class="big">☠️</span>Could not reach the server: ${err.message}</div>`);
});
