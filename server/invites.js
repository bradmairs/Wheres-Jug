// Invite links: an admin creates a one-time link and the new survivor picks their own login.
import { sha256, newToken, hashPassword } from './auth.js';

export const INVITE_DAYS = [1, 3, 7, 14, 30];

export function registerInviteRoutes(api, admin, ctx) {
  const {
    db, fail, audit, str, int, publicUser, startSession, validateUsername, validatePassword, validateDisplayName,
    validatePerk, PERKS,
  } = ctx;

  const status = (inv) => (inv.used_at ? 'used' : inv.expires_at < Date.now() ? 'expired' : 'active');
  const serialize = (inv) => ({
    id: inv.id,
    role: inv.role,
    note: inv.note,
    createdAt: inv.created_at,
    createdBy: inv.creator_name ?? null,
    expiresAt: new Date(inv.expires_at).toISOString(),
    usedAt: inv.used_at,
    usedBy: inv.used_by ? { id: inv.used_by, name: inv.user_name } : null,
    status: status(inv),
  });

  // The link stays usable only while it is unused and unexpired.
  const findActive = (token) => {
    const inv = db.prepare('SELECT * FROM invites WHERE token_hash = ?').get(sha256(String(token)));
    if (!inv || status(inv) !== 'active') fail(404, 'This invite link is invalid, used or expired. Ask your admin for a new one.');
    return inv;
  };

  admin.get('/invites', (req, res) => {
    const rows = db.prepare(`
      SELECT i.*, c.display_name AS creator_name, u.display_name AS user_name
      FROM invites i LEFT JOIN users c ON c.id = i.created_by LEFT JOIN users u ON u.id = i.used_by
      ORDER BY i.id DESC LIMIT 50`).all();
    res.json({ invites: rows.map(serialize), days: INVITE_DAYS });
  });

  admin.post('/invites', (req, res) => {
    const role = req.body.role === 'admin' ? 'admin' : 'player';
    const days = int(req.body.days ?? 7, 'Expiry', { min: 1, max: 30 });
    const note = str(req.body.note, 60, 'Note');
    const token = newToken();
    const info = db.prepare('INSERT INTO invites (token_hash, role, note, created_by, expires_at) VALUES (?, ?, ?, ?, ?)')
      .run(sha256(token), role, note, req.user.id, Date.now() + days * 24 * 60 * 60 * 1000);
    audit(req, 'invite.create', note ? `“${note}”` : `invite #${info.lastInsertRowid}`,
      `${role}, expires in ${days} day${days === 1 ? '' : 's'}`);
    const inv = db.prepare('SELECT * FROM invites WHERE id = ?').get(info.lastInsertRowid);
    // The token is only ever shown here; the database keeps its hash.
    res.status(201).json({ invite: serialize({ ...inv, creator_name: req.user.display_name }), token });
  });

  admin.delete('/invites/:id', (req, res) => {
    const inv = db.prepare('SELECT * FROM invites WHERE id = ?').get(Number(req.params.id)) ?? fail(404, 'No such invite.');
    if (inv.used_at) fail(400, 'That invite has already been used.');
    db.prepare('DELETE FROM invites WHERE id = ?').run(inv.id);
    audit(req, 'invite.revoke', inv.note ? `“${inv.note}”` : `invite #${inv.id}`);
    res.json({ ok: true });
  });

  api.get('/invites/:token', (req, res) => {
    const inv = findActive(req.params.token);
    res.json({ role: inv.role, note: inv.note, expiresAt: new Date(inv.expires_at).toISOString() });
  });

  api.post('/invites/:token/accept', (req, res) => {
    const inv = findActive(req.params.token);
    const username = validateUsername(req.body.username);
    const password = validatePassword(req.body.password);
    if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) fail(409, 'That username is taken.');
    let userId;
    db.exec('BEGIN');
    try {
      // Claim the invite first so two people racing the same link can't both use it.
      const claimed = db.prepare("UPDATE invites SET used_at = datetime('now') WHERE id = ? AND used_at IS NULL")
        .run(inv.id).changes;
      if (!claimed) fail(404, 'This invite link has just been used.');
      userId = Number(db.prepare('INSERT INTO users (username, display_name, password_hash, role, perk) VALUES (?, ?, ?, ?, ?)')
        .run(username, validateDisplayName(req.body.displayName, username), hashPassword(password), inv.role,
          validatePerk(req.body.perk) ?? PERKS[Math.floor(Math.random() * PERKS.length)].id).lastInsertRowid);
      db.prepare('UPDATE invites SET used_by = ? WHERE id = ?').run(userId, inv.id);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    req.user = user;
    audit(req, 'invite.accept', `@${username}`, inv.note ? `from invite “${inv.note}”` : null);
    startSession(res, userId);
    res.status(201).json({ user: publicUser(user) });
  });
}
