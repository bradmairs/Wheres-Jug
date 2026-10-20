import { MAPS, MAP_BY_ID } from './maps.js';

const roundMaps = (runs) => runs.filter((s) => MAP_BY_ID.get(s.mapId)?.rankBy === 'round' && s.round != null);
const maxRound = (runs) => Math.max(0, ...roundMaps(runs).map((s) => s.round));
const EE_MAPS = MAPS.filter((m) => m.easterEgg);

// Each check gets the player's runs (solo + every co-op run they were in) and per-map bests.
export const ACHIEVEMENTS = [
  { id: 'first-blood', name: 'First Blood', icon: '🩸', description: 'Log your first run.' },
  { id: 'round-15', name: 'Hellhound Fodder', icon: '🐕', description: 'Reach round 15 on any map.' },
  { id: 'round-30', name: 'Round 30 Club', icon: '🔥', description: 'Reach round 30 on any map.' },
  { id: 'round-50', name: 'Half Century', icon: '💀', description: 'Reach round 50 on any map.' },
  { id: 'round-100', name: 'Centurion', icon: '👑', description: 'Reach round 100 on any map.' },
  { id: 'lone-wolf', name: 'Lone Wolf', icon: '🐺', description: 'Reach round 30 solo.' },
  { id: 'full-squad', name: 'Full Squad', icon: '🧟', description: 'Finish a 4-player game.' },
  { id: 'untouchable', name: 'Untouchable', icon: '🛡️', description: 'Reach round 25 without going down.' },
  { id: 'marathon', name: 'Marathon Runner', icon: '⏱️', description: 'Survive a game lasting 5+ hours.' },
  { id: 'body-count', name: 'Body Count', icon: '🔫', description: 'Rack up 10,000 total kills.' },
  { id: 'arcade-ace', name: 'Arcade Ace', icon: '🕹️', description: 'Score 1,000,000 points in Dead Ops Arcade.' },
  { id: 'ee-hunter', name: 'Easter Egg Hunter', icon: '🥚', description: 'Complete a main Easter egg.' },
  { id: 'ee-master', name: 'Grand Scheme', icon: '🌒', description: `Complete the Easter egg on all ${EE_MAPS.length} maps that have one.` },
  { id: 'bo1-tour', name: 'Ultimis Tour', icon: '🎞️', description: 'Log a run on every Black Ops map.' },
  { id: 'bo2-tour', name: 'Victis Tour', icon: '🚌', description: 'Log a run on every Black Ops II map.' },
  { id: 'record-holder', name: 'Record Holder', icon: '🏆', description: 'Hold a map record (solo or co-op).' },
  { id: 'record-hoarder', name: 'Pack-a-Punched', icon: '⚡', description: 'Hold 5 map records at once.' },
];

export function computeAchievements(runs, bests, killsIn = (s) => s.kills ?? 0) {
  const best = maxRound(runs);
  const records = bests.reduce((n, b) => n + (b.soloRecord ? 1 : 0) + (b.coopRecord ? 1 : 0), 0);
  const eeDone = new Set(runs.filter((s) => s.easterEgg).map((s) => s.mapId));
  const kills = runs.reduce((a, s) => a + killsIn(s), 0);
  const checks = {
    'first-blood': [runs.length, 1],
    'round-15': [best, 15],
    'round-30': [best, 30],
    'round-50': [best, 50],
    'round-100': [best, 100],
    'lone-wolf': [maxRound(runs.filter((s) => s.playerCount === 1)), 30],
    'full-squad': [runs.some((s) => s.playerCount === 4) ? 1 : 0, 1],
    untouchable: [maxRound(runs.filter((s) => s.downs === 0)), 25],
    marathon: [Math.max(0, ...runs.map((s) => s.timeSeconds ?? 0)), 5 * 3600],
    'body-count': [kills, 10000],
    'arcade-ace': [Math.max(0, ...runs.filter((s) => s.mapId === 'dead-ops-arcade').map((s) => s.points ?? 0)), 1_000_000],
    'ee-hunter': [eeDone.size, 1],
    'ee-master': [EE_MAPS.filter((m) => eeDone.has(m.id)).length, EE_MAPS.length],
    'bo1-tour': [MAPS.filter((m) => m.game === 'bo1' && runs.some((s) => s.mapId === m.id)).length,
      MAPS.filter((m) => m.game === 'bo1').length],
    'bo2-tour': [MAPS.filter((m) => m.game === 'bo2' && runs.some((s) => s.mapId === m.id)).length,
      MAPS.filter((m) => m.game === 'bo2').length],
    'record-holder': [records, 1],
    'record-hoarder': [records, 5],
  };
  return ACHIEVEMENTS.map((a) => {
    const [value, goal] = checks[a.id];
    return { id: a.id, unlocked: value >= goal, progress: Math.min(1, value / goal) };
  });
}
