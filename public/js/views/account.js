import { api } from '../api.js';
import { state, render } from '../app.js';
import { html, $, perkBadge, toast } from '../ui.js';

export function perkPicker(selected) {
  return html`<div class="chips" data-perk-picker>${state.config.perks.map((p) => html`
    <button type="button" class="chip ${p.id === selected ? 'on' : ''}" data-perk="${p.id}" style="display:inline-flex;align-items:center;gap:6px;text-transform:none">
      ${perkBadge(p.id, 22)} ${p.name}</button>`)}</div>`;
}
export function bindPerkPicker(el, onPick) {
  el.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-perk]');
    if (!btn) return;
    el.querySelectorAll('[data-perk]').forEach((b) => b.classList.toggle('on', b === btn));
    onPick(btn.dataset.perk);
  });
}

export async function accountView(root) {
  const me = state.me;
  let perk = me.perk;
  root.innerHTML = String(html`
    <div class="eyebrow">Your file</div>
    <h1>Account</h1>
    <div class="grid grid-2">
      <form class="panel form" id="profile-form">
        <h3 class="panel-title">Profile</h3>
        <label class="field"><span>Display name</span><input type="text" name="displayName" maxlength="32" value="${me.displayName}"></label>
        <label class="field"><span>PSN username</span><input type="text" name="psnUsername" maxlength="16" value="${me.psnUsername ?? ''}"
          placeholder="e.g. B-rad6491" pattern="[A-Za-z][A-Za-z0-9_\\-]{2,15}" title="3–16 letters, numbers, dashes or underscores, starting with a letter" autocomplete="off" spellcheck="false">
          <small>Lets runs read from a game-over screenshot find you.</small></label>
        <div class="field"><span>Perk-a-Cola badge</span>${perkPicker(perk)}</div>
        <div class="row"><button class="btn btn-red">Save profile</button><a class="btn btn-ghost" href="#/players/${me.id}">View my profile</a></div>
      </form>
      <form class="panel form" id="pw-form">
        <h3 class="panel-title">Change password</h3>
        <label class="field"><span>Current password</span><input type="password" name="currentPassword" autocomplete="current-password" required></label>
        <label class="field"><span>New password</span><input type="password" name="newPassword" autocomplete="new-password" minlength="6" required></label>
        <label class="field"><span>Confirm new password</span><input type="password" name="confirm" autocomplete="new-password" required></label>
        <div class="error-text" id="pw-error"></div>
        <div><button class="btn">Update password</button></div>
      </form>
    </div>
  `);

  bindPerkPicker($('[data-perk-picker]', root), (p) => { perk = p; });
  $('#profile-form', root).addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const { user } = await api.patch('/me', { displayName: e.target.displayName.value, perk, psnUsername: e.target.psnUsername.value.trim() });
      state.me = user;
      toast('Profile saved.');
      render();
    } catch (err) {
      toast(err.message, 'err');
    }
  });
  $('#pw-form', root).addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const err = $('#pw-error', root);
    err.textContent = '';
    if (f.newPassword.value !== f.confirm.value) {
      err.textContent = 'New passwords do not match.';
      return;
    }
    try {
      await api.post('/me/password', { currentPassword: f.currentPassword.value, newPassword: f.newPassword.value });
      f.reset();
      toast('Password updated.');
    } catch (ex) {
      err.textContent = ex.message;
    }
  });
}
