// Database backups: a nightly automatic copy, manual ones, download, and restore.
// Backups are consistent SQLite snapshots (VACUUM INTO) kept in DATA_DIR/backups.
// Uploaded images (DATA_DIR/uploads) are not inside them.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import multer from 'multer';
import { SESSION_COOKIE } from './auth.js';

const NAME_RE = /^wheres-jug-(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3})-(auto|manual|pre-restore|uploaded)\.db$/;
const KEEP = { auto: 14, manual: 10, 'pre-restore': 5, uploaded: 5 };
const DAY_MS = 24 * 60 * 60 * 1000;
// Restored in this order (parents first). Sessions are cleared and the activity log is kept as is.
const DATA_TABLES = ['users', 'scores', 'map_images', 'settings', 'run_comments', 'run_reactions', 'invites'];
const quote = (s) => s.replaceAll("'", "''");
const ident = (s) => `"${s.replaceAll('"', '""')}"`;

export function createBackups({ db, dataDir }) {
  const dir = path.join(dataDir, 'backups');
  fs.mkdirSync(dir, { recursive: true });

  const stamp = () => new Date().toISOString().replace(/:/g, '-').replace('.', '-').replace('Z', '');

  function list() {
    return fs.readdirSync(dir)
      .map((name) => {
        const m = NAME_RE.exec(name);
        if (!m) return null;
        const st = fs.statSync(path.join(dir, name));
        return { name, reason: m[2], createdAt: st.mtime.toISOString(), size: st.size };
      })
      .filter(Boolean)
      .sort((a, b) => b.name.localeCompare(a.name));
  }

  function prune(reason) {
    for (const old of list().filter((b) => b.reason === reason).slice(KEEP[reason])) {
      fs.rmSync(path.join(dir, old.name), { force: true });
    }
  }

  function create(reason) {
    const name = `wheres-jug-${stamp()}-${reason}.db`;
    db.exec(`VACUUM INTO '${quote(path.join(dir, name))}'`);
    prune(reason);
    return list().find((b) => b.name === name);
  }

  function file(name) {
    if (!NAME_RE.test(String(name))) return null;
    const full = path.join(dir, name);
    return fs.existsSync(full) ? full : null;
  }

  // A file is restorable if it's a healthy SQLite database with this app's core tables.
  function validate(full) {
    const fd = fs.openSync(full, 'r');
    const header = Buffer.alloc(16);
    fs.readSync(fd, header, 0, 16, 0);
    fs.closeSync(fd);
    if (header.toString('latin1') !== 'SQLite format 3\0') throw new Error("That file isn't a Where's Jug? backup.");
    const check = new DatabaseSync(full, { readOnly: true });
    try {
      const tables = new Set(check.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => r.name));
      if (!tables.has('users') || !tables.has('scores')) throw new Error("That file isn't a Where's Jug? backup.");
      if (check.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') throw new Error('That backup is damaged.');
    } finally {
      check.close();
    }
  }

  // Replaces all data with the backup's, in one transaction. A safety copy is taken first.
  function restore(full) {
    validate(full);
    const safety = create('pre-restore');
    const columns = (schema, table) => db.prepare(`PRAGMA ${schema}.table_info(${ident(table)})`).all().map((c) => c.name);
    db.exec('PRAGMA foreign_keys = OFF');
    try {
      db.exec(`ATTACH DATABASE '${quote(full)}' AS b`);
      try {
        db.exec('BEGIN');
        try {
          const inBackup = new Set(db.prepare("SELECT name FROM b.sqlite_master WHERE type = 'table'").all().map((r) => r.name));
          for (const t of [...DATA_TABLES].reverse()) db.exec(`DELETE FROM main.${ident(t)}`);
          db.exec('DELETE FROM main.sessions');
          for (const t of DATA_TABLES) {
            if (!inBackup.has(t)) continue;
            const theirs = new Set(columns('b', t));
            // Columns added since the backup was taken keep their defaults.
            const shared = columns('main', t).filter((c) => theirs.has(c)).map(ident).join(', ');
            db.exec(`INSERT INTO main.${ident(t)} (${shared}) SELECT ${shared} FROM b.${ident(t)}`);
          }
          if (db.prepare('PRAGMA main.foreign_key_check').all().length) {
            throw new Error('That backup has broken links between its tables, so nothing was changed.');
          }
          db.exec('COMMIT');
        } catch (err) {
          db.exec('ROLLBACK');
          throw err;
        }
      } finally {
        db.exec('DETACH DATABASE b');
      }
    } finally {
      db.exec('PRAGMA foreign_keys = ON');
    }
    return safety;
  }

  // Checks hourly and takes an automatic backup when the newest one is a day old.
  function schedule() {
    const tick = () => {
      const newest = list().find((b) => b.reason === 'auto');
      if (!newest || Date.now() - Date.parse(newest.createdAt) >= DAY_MS) {
        try {
          create('auto');
        } catch (err) {
          console.error('Automatic backup failed:', err);
        }
      }
    };
    setTimeout(tick, 5000).unref();
    setInterval(tick, 60 * 60 * 1000).unref();
  }

  return { dir, list, create, file, validate, restore, schedule, keep: KEEP };
}

export function registerBackupRoutes(admin, ctx) {
  const { backups, fail, audit } = ctx;
  const upload = multer({
    storage: multer.diskStorage({
      destination: backups.dir,
      filename: (_req, _file, cb) => cb(null, `wheres-jug-${new Date().toISOString().replace(/:/g, '-')
        .replace('.', '-').replace('Z', '')}-uploaded.db`),
    }),
    limits: { fileSize: 500 * 1024 * 1024, files: 1 },
  });

  const loggedOut = (res) => {
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    res.json({ ok: true, loggedOut: true });
  };
  const restoreOr400 = (full) => {
    try {
      return backups.restore(full);
    } catch (err) {
      fail(400, err.message);
    }
  };

  admin.get('/backups', (req, res) => {
    res.json({ backups: backups.list(), keep: backups.keep });
  });

  admin.post('/backups', (req, res) => {
    const backup = backups.create('manual');
    audit(req, 'backup.create', backup.name);
    res.status(201).json({ backup });
  });

  admin.get('/backups/:name/download', (req, res) => {
    const full = backups.file(req.params.name) ?? fail(404, 'No such backup.');
    res.download(full, req.params.name);
  });

  admin.post('/backups/upload-restore', upload.single('backup'), (req, res) => {
    if (!req.file) fail(400, 'Choose a backup file first.');
    try {
      backups.validate(req.file.path);
    } catch (err) {
      fs.rmSync(req.file.path, { force: true });
      fail(400, err.message);
    }
    restoreOr400(req.file.path);
    audit(req, 'backup.restore', req.file.originalname || 'uploaded file');
    loggedOut(res);
  });

  admin.post('/backups/:name/restore', (req, res) => {
    const full = backups.file(req.params.name) ?? fail(404, 'No such backup.');
    restoreOr400(full);
    audit(req, 'backup.restore', req.params.name);
    loggedOut(res);
  });
}
