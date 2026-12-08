'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto'), { promisify } = require('util');
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data', 'feedback.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true, mode: 0o700 });

function openDatabase(dbPath) {
  try {
    const Database = require('better-sqlite3');
    return new Database(dbPath);
  } catch (err) {
    const { DatabaseSync } = require('node:sqlite');
    const raw = new DatabaseSync(dbPath);
    return {
      exec: sql => raw.exec(sql),
      prepare: sql => raw.prepare(sql),
      pragma(str, opts) {
        if (opts && opts.simple) {
          const row = raw.prepare('PRAGMA ' + str).get();
          return row ? Object.values(row)[0] : undefined;
        }
        raw.exec('PRAGMA ' + str);
      },
      transaction(fn) {
        return (...args) => {
          raw.exec('BEGIN');
          try {
            const res = fn(...args);
            raw.exec('COMMIT');
            return res;
          } catch (e) {
            raw.exec('ROLLBACK');
            throw e;
          }
        };
      },
      async backup(dest) {
        raw.exec(`VACUUM INTO '${String(dest).replace(/'/g, "''")}'`);
      },
      close: () => raw.close()
    };
  }
}

const db = openDatabase(DB_PATH);
db.pragma('journal_mode = WAL');

// Versioned migrations: migrations/NNN_name.sql, applied once each in order. Version is kept in PRAGMA user_version.
function migrate() {
  const dir = path.join(__dirname, 'migrations'), cur = db.pragma('user_version', { simple: true });
  let v = cur;
  for (const f of fs.readdirSync(dir).filter(f => /^\d+_.*\.sql$/.test(f)).sort()) {
    const n = parseInt(f, 10); if (n <= cur) continue;
    db.transaction(() => { db.exec(fs.readFileSync(path.join(dir, f), 'utf8')); db.pragma('user_version = ' + n); })();
    v = n; console.log(JSON.stringify({ event: 'migrated', version: n, file: f }));
  }
  return v;
}
const schemaVersion = migrate();

const hashCode = (code, saltHex) => crypto.scryptSync(code, Buffer.from(saltHex, 'hex'), 32);
const scrypt = promisify(crypto.scrypt);
const hashCodeAsync = (code, saltHex) => scrypt(code, Buffer.from(saltHex, 'hex'), 32); // does not block the event loop
const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from({ length: 10 }, () => A[crypto.randomInt(A.length)]).join('');

// One transaction writes both stores; the rating gets a random key so insertion order cannot be matched to the log.
const insSub = db.prepare('INSERT INTO submissions(prn,course) VALUES(?,?)');
const insRat = db.prepare('INSERT INTO ratings(id,course,answers,comment) VALUES(?,?,?,?)');
const save = db.transaction((prn, course, answers, comment) => {
  insSub.run(prn, course);
  insRat.run(crypto.randomBytes(16).toString('hex'), course, JSON.stringify(answers), comment);
});

// Consistent snapshot of the live database. Keeps the 14 most recent copies.
async function backup() {
  const dir = process.env.BACKUP_DIR || path.join(path.dirname(DB_PATH), 'backups');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const f = path.join(dir, 'feedback-' + new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + '.db');
  await db.backup(f);
  const all = fs.readdirSync(dir).filter(x => /^feedback-.*\.db$/.test(x)).sort();
  while (all.length > 14) fs.unlinkSync(path.join(dir, all.shift()));
  return f;
}
module.exports = { db, schemaVersion, hashCode, hashCodeAsync, newCode, save, backup };
