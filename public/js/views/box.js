import { state } from '../app.js';
import { html, $, mapImg } from '../ui.js';
import { openRunForm } from './runForm.js';

const CHALLENGES = [
  'No Juggernog. Good luck.',
  'Box weapons only — no wall buys.',
  'No Pack-a-Punch until round 20.',
  'Starting room only until round 10.',
  'Pistol and knife only for the first 5 rounds.',
  'No perks at all. None.',
  'Only buy perks in alphabetical order.',
  'No Mystery Box. Wall weapons only.',
  'Every down costs the squad a perk — drop one on purpose.',
  'Play it straight. Highest round wins.',
  'Wonder weapon only once you have it.',
  'No power until round 8.',
  'Hit the box every round, no matter what.',
  'Use the first weapon the box gives you. Keep it.',
];

export async function boxView(root, _params, _query, stale) {
  const maps = await state.loadMaps();
  if (stale()) return;
  let game = 'all';
  let spins = 0;

  root.innerHTML = String(html`
    <div class="box-stage">
      <div>
        <div class="eyebrow">950 points</div>
        <h1>Mystery Box</h1>
        <p class="muted type">Can't decide what to play tonight? Let the box choose your map — and a challenge to go with it.</p>
      </div>
      <div class="seg" id="box-game">
        <button data-game="all" class="on">Any map</button><button data-game="bo1">Black Ops</button><button data-game="bo2">Black Ops II</button>
      </div>
      <div class="mystery-box" id="box"><div class="box-reel" id="reel"></div></div>
      <button class="btn btn-red" id="spin" style="font-size:1.1rem;padding:14px 28px">Hit the box</button>
      <div class="box-result" id="result"></div>
    </div>
  `);

  const box = $('#box', root);
  const reel = $('#reel', root);
  const result = $('#result', root);
  const showMap = (m) => {
    reel.innerHTML = String(html`${mapImg(m)}<div class="name">${m.name}</div>`);
  };

  $('#box-game', root).addEventListener('click', (e) => {
    if (!e.target.dataset.game) return;
    game = e.target.dataset.game;
    root.querySelectorAll('#box-game button').forEach((b) => b.classList.toggle('on', b === e.target));
  });

  $('#spin', root).addEventListener('click', () => {
    const pool = maps.filter((m) => game === 'all' || m.game === game);
    const btn = $('#spin', root);
    btn.disabled = true;
    result.innerHTML = '';
    box.classList.add('spinning');
    spins += 1;
    // Like the real box, the teddy bear can show up — but never on the first spin.
    const teddy = spins > 1 && Math.random() < 1 / 8;
    const pick = pool[Math.floor(Math.random() * pool.length)];
    let delay = 50;
    let i = 0;
    const tick = () => {
      showMap(pool[i++ % pool.length]);
      delay *= 1.12;
      if (delay < 420) return setTimeout(tick, delay);
      box.classList.remove('spinning');
      btn.disabled = false;
      if (teddy) {
        reel.innerHTML = '<div class="teddy">🧸</div>';
        result.innerHTML = String(html`<h2>Bye bye!</h2><p class="muted type">The box moved. Try again.</p>`);
        return;
      }
      showMap(pick);
      const challenge = CHALLENGES[Math.floor(Math.random() * CHALLENGES.length)];
      result.innerHTML = String(html`
        <h2>${pick.name}</h2>
        <p class="muted">${pick.blurb}</p>
        <p><span class="challenge">Challenge: ${challenge}</span></p>
        <div class="row" style="justify-content:center;margin-top:16px">
          <a class="btn" href="#/maps/${pick.id}">View leaderboard</a>
          ${state.me ? html`<button class="btn btn-red" id="box-log">＋ Log the run</button>` : ''}
        </div>`);
      $('#box-log', root)?.addEventListener('click', () => openRunForm({ mapId: pick.id }));
    };
    tick();
  });
}
