import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export function openDatabase(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, 'wheres-jug.db'));
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id            INTEGER PRIMARY KEY,
      username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
      display_name  TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role          TEXT NOT NULL DEFAULT 'player' CHECK (role IN ('admin', 'player')),
      perk          TEXT NOT NULL DEFAULT 'juggernog',
      disabled      INTEGER NOT NULL DEFAULT 0,
      created_at    TEXT NOT NULL DEFAULT (datetime('now')),
      last_login    TEXT
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS scores (
      id           INTEGER PRIMARY KEY,
      map_id       TEXT NOT NULL,
      user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      submitted_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      player_count INTEGER NOT NULL CHECK (player_count BETWEEN 1 AND 4),
      round        INTEGER,
      points       INTEGER,
      kills        INTEGER,
      downs        INTEGER,
      time_seconds INTEGER,
      platform     TEXT,
      teammates    TEXT NOT NULL DEFAULT '[]',
      easter_egg   INTEGER NOT NULL DEFAULT 0,
      proof_url    TEXT,
      proof_image  TEXT,
      notes        TEXT,
      achieved_on  TEXT,
      verified     INTEGER NOT NULL DEFAULT 0,
      created_at   TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS scores_map ON scores(map_id);
    CREATE INDEX IF NOT EXISTS scores_user ON scores(user_id);

    CREATE TABLE IF NOT EXISTS map_images (
      map_id TEXT PRIMARY KEY,
      image  TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);
  // v1.1: per-member kills/points/downs for the run owner (teammates keep theirs in scores.teammates).
  // v1.2: the owner's character also lives in owner_stats.
  const columns = db.prepare('PRAGMA table_info(scores)').all().map((c) => c.name);
  if (!columns.includes('owner_stats')) db.exec("ALTER TABLE scores ADD COLUMN owner_stats TEXT NOT NULL DEFAULT '{}'");
  if (!columns.includes('verify_requested_at')) db.exec('ALTER TABLE scores ADD COLUMN verify_requested_at TEXT');

  // v1.2: comments and reactions on runs, invite links, the admin activity log.
  db.exec(`
    CREATE TABLE IF NOT EXISTS run_comments (
      id         INTEGER PRIMARY KEY,
      score_id   INTEGER NOT NULL REFERENCES scores(id) ON DELETE CASCADE,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      body       TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS run_comments_score ON run_comments(score_id);

    CREATE TABLE IF NOT EXISTS run_reactions (
      score_id INTEGER NOT NULL REFERENCES scores(id) ON DELETE CASCADE,
      user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      emoji    TEXT NOT NULL,
      PRIMARY KEY (score_id, user_id, emoji)
    );

    CREATE TABLE IF NOT EXISTS invites (
      id         INTEGER PRIMARY KEY,
      token_hash TEXT NOT NULL UNIQUE,
      role       TEXT NOT NULL DEFAULT 'player' CHECK (role IN ('admin', 'player')),
      note       TEXT,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at INTEGER NOT NULL,
      used_at    TEXT,
      used_by    INTEGER REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS audit_log (
      id         INTEGER PRIMARY KEY,
      at         TEXT NOT NULL DEFAULT (datetime('now')),
      actor_id   INTEGER,
      actor_name TEXT,
      action     TEXT NOT NULL,
      target     TEXT,
      details    TEXT
    );
  `);
  // v1.3: PSN usernames, used to match survivors to names read off game-over screenshots.
  const userColumns = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!userColumns.includes('psn_username')) db.exec('ALTER TABLE users ADD COLUMN psn_username TEXT');
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS users_psn ON users (psn_username COLLATE NOCASE)
    WHERE psn_username IS NOT NULL`);

  // v1.21: PS3 was replaced by PS5 in the platform list.
  db.exec("UPDATE scores SET platform = 'PS5' WHERE platform = 'PS3'");
  return db;
}
