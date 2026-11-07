// Matching names read off a game-over screen to survivors' PSN usernames.
// A photo of a TV is read imperfectly, so names are compared loosely: case and punctuation
// are ignored, look-alike characters are folded (o/0, i/l/1), and a character or two may differ
// on longer names. Only a single clear best match counts.

export const PSN_RE = /^[A-Za-z][A-Za-z0-9_-]{2,15}$/;

const FOLD = { o: '0', i: '1', l: '1' };
export const foldName = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '').replace(/[oil]/g, (c) => FOLD[c]);

function distance(a, b) {
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const up = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = up;
    }
  }
  return prev[b.length];
}

// users: rows with a psn_username. Returns { user, exact } or null.
export function matchPsn(name, users) {
  const read = foldName(name);
  if (!read) return null;
  let best = null;
  let bestDistance = Infinity;
  let tied = false;
  for (const u of users) {
    const d = distance(read, foldName(u.psn_username));
    if (d < bestDistance) {
      best = u;
      bestDistance = d;
      tied = false;
    } else if (d === bestDistance) {
      tied = true;
    }
  }
  const allowed = read.length >= 10 ? 2 : read.length >= 6 ? 1 : 0;
  if (!best || tied || bestDistance > allowed) return null;
  // "Exact" means letter for letter (ignoring case); anything else is shown as a close match to check.
  return { user: best, exact: String(name).trim().toLowerCase() === String(best.psn_username).toLowerCase() };
}
