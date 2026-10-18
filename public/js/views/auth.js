import { api } from '../api.js';
import { state, navigate } from '../app.js';
import { html, $, toast } from '../ui.js';
import { forgetPlayers } from './runForm.js';

export async function loginView(root) {
  if (state.me) return navigate('/');
  root.innerHTML = String(html`
    <div class="auth-wrap">
      <form class="panel form auth-card" id="login-form">
        <img src="/img/jug.svg" alt="" width="64" height="64" style="margin:0 auto;display:block;filter:drop-shadow(0 0 16px rgba(255,43,43,.6))">
        <h1>Log in</h1>
        <p class="muted type" style="text-align:center;margin-top:-6px">Accounts are handed out by your admin.</p>
        <label class="field"><span>Username</span><input type="text" name="username" autocomplete="username" required></label>
        <label class="field"><span>Password</span><input type="password" name="password" autocomplete="current-password" required></label>
        <div class="error-text" id="login-error"></div>
        <button class="btn btn-red">Enter the game</button>
      </form>
    </div>`);
  $('input', root).focus();
  $('#login-form', root).addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      const { user } = await api.post('/login', { username: f.username.value, password: f.password.value });
      state.me = user;
      forgetPlayers();
      toast(`Welcome back, ${user.displayName}.`);
      navigate('/');
    } catch (err) {
      $('#login-error', root).textContent = err.message;
    }
  });
}

export async function setupView(root) {
  if (!state.config.needsSetup) return navigate('/');
  root.innerHTML = String(html`
    <div class="auth-wrap">
      <form class="panel form auth-card" id="setup-form">
        <div class="eyebrow" style="text-align:center">First-time setup</div>
        <h1>Create the admin</h1>
        <p class="muted type" style="text-align:center;margin-top:-6px">This account runs the place: it creates logins for everyone else.</p>
        <label class="field"><span>Username</span><input type="text" name="username" autocomplete="username" required></label>
        <label class="field"><span>Display name</span><input type="text" name="displayName" maxlength="32" placeholder="Shown on leaderboards"></label>
        <label class="field"><span>Password</span><input type="password" name="password" autocomplete="new-password" minlength="6" required></label>
        <div class="error-text" id="setup-error"></div>
        <button class="btn btn-red">Create admin account</button>
      </form>
    </div>`);
  $('#setup-form', root).addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      const { user } = await api.post('/setup', {
        username: f.username.value, displayName: f.displayName.value, password: f.password.value,
      });
      state.me = user;
      state.config.needsSetup = false;
      toast('Admin account created. Now add your squad.');
      navigate('/admin');
    } catch (err) {
      $('#setup-error', root).textContent = err.message;
    }
  });
}
