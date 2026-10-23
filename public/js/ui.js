// Tiny templating + UI helpers. Every interpolation in html`` is escaped unless wrapped in raw().

class Raw {
  constructor(s) { this.s = s; }
  toString() { return this.s; }
}
export const raw = (s) => new Raw(String(s));

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (v) => {
  if (v == null || v === false) return '';
  if (v instanceof Raw) return v.s;
  if (Array.isArray(v)) return v.map(esc).join('');
  return String(v).replace(/[&<>"']/g, (c) => ESC[c]);
};
export const html = (strings, ...vals) =>
  raw(strings.reduce((out, s, i) => out + s + (i < vals.length ? esc(vals[i]) : ''), ''));

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// ------------------------------------------------------------ formatting
export const fmtNum = (n) => (n == null ? '—' : Number(n).toLocaleString());
export function fmtTime(sec) {
  if (sec == null) return '—';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}
export function fmtDate(d) {
  if (!d) return '—';
  const date = new Date(d.length === 10 ? `${d}T12:00:00` : `${d.replace(' ', 'T')}Z`);
  return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}
export function timeAgo(d) {
  if (!d) return '';
  const diff = (Date.now() - new Date(`${d.replace(' ', 'T')}Z`).getTime()) / 1000;
  if (diff < 60) return 'just now';
  const units = [[31536000, 'y'], [2592000, 'mo'], [86400, 'd'], [3600, 'h'], [60, 'm']];
  for (const [s, u] of units) if (diff >= s) return `${Math.floor(diff / s)}${u} ago`;
  return 'just now';
}

// ------------------------------------------------------------ game visuals
const PERK_LABEL = {
  juggernog: 'JUG', 'speed-cola': 'SPD', 'quick-revive': 'QR', 'double-tap': 'DT', 'stamin-up': 'STM',
  'phd-flopper': 'PhD', deadshot: 'DS', 'mule-kick': 'MK', tombstone: 'TS', 'whos-who': 'WW',
  'electric-cherry': 'EC', 'vulture-aid': 'VA',
};
let perkColors = {};
export const setPerks = (perks) => {
  perkColors = Object.fromEntries(perks.map((p) => [p.id, p.color]));
};
export const perkBadge = (perk, size = 32) =>
  html`<span class="perk" style="--c:${perkColors[perk] ?? '#c1121f'};--size:${size}px" title="${perk}">${PERK_LABEL[perk] ?? '?'}</span>`;

export const playerLink = (p, size = 28) => (p
  ? html`<a class="player-link" href="#/players/${p.id}">${perkBadge(p.perk, size)}<span class="player-name">${p.name}</span></a>`
  : html`<span class="dim">Deleted player</span>`);

// Rounds 1–5 are drawn as chalk tally marks, like the in-game round counter.
export function roundMark(n, cls = '') {
  if (n == null) return html`<span class="dim">—</span>`;
  if (n <= 5) {
    const strokes = [];
    for (let i = 0; i < Math.min(n, 4); i++) {
      const x = 6 + i * 9;
      strokes.push(`<path d="M${x} 4 Q${x + 1.5} 20 ${x - 1} 36" />`);
    }
    if (n === 5) strokes.push('<path d="M0 30 Q20 18 40 8" />');
    return raw(`<svg class="tally ${cls}" viewBox="-2 0 44 40" aria-label="Round ${n}" role="img"><g fill="none" stroke="#ff2b2b" stroke-width="4" stroke-linecap="round">${strokes.join('')}</g></svg>`);
  }
  return html`<span class="round ${cls}">${n}</span>`;
}

export const scoreValue = (s, map) => (map?.rankBy === 'points'
  ? html`<span class="round">${fmtNum(s.points)}</span>`
  : roundMark(s.round));

export const gameBadge = (game) => html`<span class="badge badge-${game}">${game === 'bo1' ? 'Black Ops' : 'Black Ops II'}</span>`;

// Images that fail to load (dead links, removed uploads) fall back to the built-in map art.
document.addEventListener('error', (e) => {
  const img = e.target;
  if (img.tagName === 'IMG' && img.dataset.fallback && img.src !== new URL(img.dataset.fallback, location.href).href) {
    img.src = img.dataset.fallback;
  }
}, true);
export const mapImg = (map, alt = '') =>
  html`<img src="${map.image}" data-fallback="/img/maps/${map.id}.svg" alt="${alt}" loading="lazy">`;

// ------------------------------------------------------------ toasts & modals
export function toast(message, kind = 'ok') {
  const el = document.createElement('div');
  el.className = `toast toast-${kind}`;
  el.textContent = message;
  $('#toasts').append(el);
  setTimeout(() => el.remove(), 3800);
}

export function openModal({ title, body, wide = false }) {
  const root = $('#modal-root');
  // Focus goes back to whatever opened the modal (a row, a button) when it closes.
  const opener = document.activeElement;
  root.innerHTML = String(html`
    <div class="modal-backdrop">
      <div class="modal" role="dialog" aria-modal="true" aria-label="${title}" style="${wide ? 'width:min(900px,100%)' : ''}">
        <div class="modal-head"><h2>${title}</h2><button class="icon-btn" data-close aria-label="Close">✕</button></div>
        <div class="modal-body">${body}</div>
      </div>
    </div>`);
  const backdrop = $('.modal-backdrop', root);
  const close = () => {
    root.innerHTML = '';
    document.removeEventListener('keydown', onKey);
    if (opener?.isConnected) opener.focus();
  };
  const onKey = (e) => e.key === 'Escape' && close();
  document.addEventListener('keydown', onKey);
  backdrop.addEventListener('mousedown', (e) => e.target === backdrop && close());
  $$('[data-close]', root).forEach((b) => b.addEventListener('click', close));
  const first = $('input, select, textarea', root);
  first?.focus();
  return { el: $('.modal', root), close };
}

export function confirmDialog(title, message, { danger = true, ok = 'Confirm' } = {}) {
  return new Promise((resolve) => {
    const m = openModal({
      title,
      body: html`<p>${message}</p>
        <div class="row" style="justify-content:flex-end;margin-top:20px">
          <button class="btn btn-ghost" data-no>Cancel</button>
          <button class="btn ${danger ? 'btn-red' : ''}" data-yes>${ok}</button>
        </div>`,
    });
    $('[data-no]', m.el).onclick = () => { m.close(); resolve(false); };
    $('[data-yes]', m.el).onclick = () => { m.close(); resolve(true); };
  });
}

// Rows and cards that open something on click also open on Enter/Space when focused.
// Mark them with data-activate and tabindex="0".
document.addEventListener('keydown', (e) => {
  if ((e.key !== 'Enter' && e.key !== ' ') || !e.target.matches?.('[data-activate]')) return;
  e.preventDefault();
  e.target.click();
});

// Shrinks big photos/screenshots in the browser before upload: longest side 1920px, WebP/JPEG.
// GIFs (possibly animated) and images that are already small go up untouched.
export async function prepareImage(file, { maxSide = 1920, quality = 0.85 } = {}) {
  if (!file || file.type === 'image/gif' || !window.createImageBitmap) return file;
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return file;
  }
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  if (scale === 1 && file.size < 1.5 * 1024 * 1024) return file;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/webp', quality))
    ?? await new Promise((r) => canvas.toBlob(r, 'image/jpeg', quality));
  if (!blob || blob.size >= file.size) return file;
  const ext = blob.type === 'image/webp' ? 'webp' : 'jpg';
  return new File([blob], `${file.name.replace(/\.[^.]+$/, '') || 'image'}.${ext}`, { type: blob.type });
}

export const loading = (text = 'Loading…') => html`<div class="loading">${text}</div>`;
export const empty = (icon, text) => html`<div class="empty"><span class="big">${icon}</span>${text}</div>`;
