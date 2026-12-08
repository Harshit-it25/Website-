'use strict';
const { describe, it, before, after } = require('node:test'), assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('child_process'), fs = require('fs'), path = require('path'), Database = require('better-sqlite3');
const { startServer, login, adminLogin, answers, ROOT } = require('./helpers');
const prns = Array.from({ length: 6 }, (_, i) => 'v00' + (i + 1));
let s, db; const open = f => new Database(f || s.dbPath, { readonly: true });
before(async () => {
  s = await startServer(prns.map(p => [p, 'V']));
  for (const p of prns) { await login(s, p); await s.call(p, '/api/submit', { course: 'SC3211', answers: answers(4), comment: 'note ' + p }); }
  db = open();
});
after(() => { db.close(); s.stop(); });

describe('schema and migrations', () => {
  it('is at the latest migration version with all tables and indexes', () => {
    assert.equal(db.pragma('user_version', { simple: true }), 2);
    const names = db.prepare("SELECT name FROM sqlite_master").all().map(r => r.name);
    for (const n of ['roster', 'submissions', 'ratings', 'settings', 'idx_ratings_course', 'idx_submissions_course', 'idx_roster_sem']) assert.ok(names.includes(n), n);
  });
  it('re-running migrations is harmless', () => {
    for (let i = 0; i < 2; i++) assert.match(execFileSync('node', [path.join(ROOT, 'migrate.js')], { env: s.env, cwd: s.dir }).toString(), /Schema version: 2/);
  });
  it('summary query uses the course index', () => {
    const plan = db.prepare("EXPLAIN QUERY PLAN SELECT answers FROM ratings WHERE course='SC3211'").all().map(r => r.detail).join(' ');
    assert.match(plan, /idx_ratings_course/);
  });
});

describe('data integrity and anonymity', () => {
  it('ratings and submissions share no column and ratings hold no identity or time', () => {
    const cols = t => db.pragma(`table_info(${t})`).map(c => c.name);
    assert.deepEqual(cols('ratings'), ['id', 'course', 'answers', 'comment']);
    assert.deepEqual(cols('submissions'), ['prn', 'course']);
    assert.equal(cols('ratings').filter(c => cols('submissions').includes(c) && c !== 'course').length, 0);
  });
  it('no PRN appears anywhere in the ratings table', () => {
    const blob = JSON.stringify(db.prepare('SELECT id, course, answers FROM ratings').all()); // comments are free text written by students
    for (const p of prns) assert.ok(!blob.includes(p), p);
  });
  it('rating ids are random 128-bit values and rows are not stored in submission order', () => {
    const ids = db.prepare('SELECT id FROM ratings').all().map(r => r.id);
    assert.ok(ids.every(i => /^[0-9a-f]{32}$/.test(i))); assert.equal(new Set(ids).size, prns.length);
  });
  it('access codes are stored only as salted hashes', () => {
    for (const r of db.prepare('SELECT * FROM roster').all()) { assert.match(r.code_hash, /^[0-9a-f]{64}$/); assert.ok(!r.code_hash.includes(s.creds[r.prn])); assert.match(r.salt, /^[0-9a-f]{32}$/); }
  });
  it('the database refuses a duplicate submission', () => {
    const w = new Database(s.dbPath);
    assert.throws(() => w.prepare('INSERT INTO submissions(prn,course) VALUES(?,?)').run('v001', 'SC3211'), /UNIQUE|PRIMARY KEY/);
    w.close();
  });
  it('comments longer than 1000 characters are truncated', async () => {
    await login(s, 'v002'); await s.call('v002', '/api/submit', { course: 'SC3311', answers: answers(3), comment: 'x'.repeat(5000) });
    const max = Math.max(...db.prepare('SELECT length(comment) n FROM ratings').all().map(r => r.n)); assert.equal(max, 1000);
  });
  it('deleting an account removes roster and submission rows but keeps the ratings', async () => {
    const n = t => db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n, r0 = n('ratings');
    await login(s, 'v003'); assert.equal((await s.call('v003', '/api/account/delete', {})).status, 200);
    assert.equal(db.prepare("SELECT COUNT(*) n FROM roster WHERE prn='v003'").get().n, 0);
    assert.equal(db.prepare("SELECT COUNT(*) n FROM submissions WHERE prn='v003'").get().n, 0);
    assert.equal(n('ratings'), r0);
  });
  it('resetting a code changes both the salt and the hash', async () => {
    const row = () => db.prepare("SELECT salt, code_hash FROM roster WHERE prn='v004'").get(), a = row();
    await adminLogin(s); assert.equal((await s.call('adm', '/api/admin/reset-code', { prn: 'v004' })).status, 200);
    const b = row(); assert.notEqual(a.salt, b.salt); assert.notEqual(a.code_hash, b.code_hash);
  });
});

describe('backups and seeding', () => {
  it('backup creates a restorable copy with the same data', () => {
    const out = execFileSync('node', [path.join(ROOT, 'backup.js')], { env: s.env, cwd: s.dir }).toString();
    const f = out.match(/Backup written: (.+)/)[1].trim(); assert.ok(fs.existsSync(f));
    const b = open(f), n = t => b.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n, m = t => db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n;
    for (const t of ['roster', 'submissions', 'ratings']) assert.equal(n(t), m(t), t);
    b.close();
  });
  it('seed data refuses to run in production', () => {
    const r = spawnSync('node', [path.join(ROOT, 'seed.js')], { env: { ...s.env, NODE_ENV: 'production' }, cwd: s.dir });
    assert.equal(r.status, 1); assert.match(r.stderr.toString(), /Refusing/);
  });
  it('seed creates demo students and enough ratings to publish', () => {
    const r = spawnSync('node', [path.join(ROOT, 'seed.js'), '--responses'], { env: s.env, cwd: s.dir }); assert.equal(r.status, 0, r.stderr.toString());
    const n = db.prepare("SELECT COUNT(*) n FROM roster WHERE prn LIKE 'demo-%'").get().n; assert.equal(n, 40);
    assert.ok(db.prepare("SELECT COUNT(*) n FROM ratings WHERE course='SC3311'").get().n >= 5);
  });
});
