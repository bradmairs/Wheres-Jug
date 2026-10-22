// Comments, reactions and "please verify this" requests on runs.
export const REACTIONS = ['🔥', '💀', '🧟', '👑', '😂', '🤡'];

export function registerSocialRoutes(api, ctx) {
  const { db, fail, requireUser, str, audit, runLabel } = ctx;

  const runOr404 = (id) => db.prepare('SELECT * FROM scores WHERE id = ?').get(Number(id)) ?? fail(404, 'No such run.');
  const inSquad = (row, userId) => row.user_id === userId || row.submitted_by === userId
    || JSON.parse(row.teammates || '[]').some((t) => t.userId === userId);

  function social(scoreId, me) {
    const comments = db.prepare(`
      SELECT c.id, c.body, c.created_at, c.user_id, u.display_name, u.perk
      FROM run_comments c JOIN users u ON u.id = c.user_id
      WHERE c.score_id = ? ORDER BY c.id`).all(scoreId).map((c) => ({
      id: c.id,
      body: c.body,
      createdAt: c.created_at,
      user: { id: c.user_id, name: c.display_name, perk: c.perk },
      canDelete: !!me && (me.role === 'admin' || me.id === c.user_id),
    }));
    const rows = db.prepare('SELECT emoji, user_id FROM run_reactions WHERE score_id = ?').all(scoreId);
    const reactions = REACTIONS.map((emoji) => {
      const mine = rows.filter((r) => r.emoji === emoji);
      return { emoji, count: mine.length, mine: !!me && mine.some((r) => r.user_id === me.id) };
    });
    return { comments, reactions };
  }

  api.get('/scores/:id/social', (req, res) => {
    res.json(social(runOr404(req.params.id).id, req.user));
  });

  api.post('/scores/:id/comments', requireUser, (req, res) => {
    const row = runOr404(req.params.id);
    const body = str(req.body.body, 500, 'Comment') ?? fail(400, 'Write something first.');
    db.prepare('INSERT INTO run_comments (score_id, user_id, body) VALUES (?, ?, ?)').run(row.id, req.user.id, body);
    res.status(201).json(social(row.id, req.user));
  });

  api.delete('/comments/:id', requireUser, (req, res) => {
    const comment = db.prepare('SELECT * FROM run_comments WHERE id = ?').get(Number(req.params.id))
      ?? fail(404, 'No such comment.');
    if (comment.user_id !== req.user.id && req.user.role !== 'admin') fail(403, 'You can only delete your own comments.');
    db.prepare('DELETE FROM run_comments WHERE id = ?').run(comment.id);
    if (comment.user_id !== req.user.id) {
      audit(req, 'comment.delete', runLabel(runOr404(comment.score_id)), `“${comment.body.slice(0, 80)}”`);
    }
    res.json(social(comment.score_id, req.user));
  });

  // Toggles: reacting again with the same emoji takes it back.
  api.post('/scores/:id/reactions', requireUser, (req, res) => {
    const row = runOr404(req.params.id);
    const emoji = String(req.body.emoji ?? '');
    if (!REACTIONS.includes(emoji)) fail(400, 'Unknown reaction.');
    const removed = db.prepare('DELETE FROM run_reactions WHERE score_id = ? AND user_id = ? AND emoji = ?')
      .run(row.id, req.user.id, emoji).changes;
    if (!removed) {
      db.prepare('INSERT INTO run_reactions (score_id, user_id, emoji) VALUES (?, ?, ?)').run(row.id, req.user.id, emoji);
    }
    res.json(social(row.id, req.user));
  });

  api.post('/scores/:id/request-verification', requireUser, (req, res) => {
    const row = runOr404(req.params.id);
    if (!inSquad(row, req.user.id)) fail(403, 'Only someone in the squad can ask for this run to be verified.');
    if (row.verified) fail(400, 'This run is already verified.');
    db.prepare("UPDATE scores SET verify_requested_at = COALESCE(verify_requested_at, datetime('now')) WHERE id = ?")
      .run(row.id);
    audit(req, 'run.verify-request', runLabel(row));
    res.json({ ok: true });
  });
}
