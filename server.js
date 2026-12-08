'use strict';
const express = require('express'), crypto = require('crypto'), path = require('path');
const { db, hashCode, hashCodeAsync, newCode, save, backup } = require('./db');
const COURSES = require('./courses.json');
const { cats: CATS, q: QS } = require('./public/questions.json');

const PROD = process.env.NODE_ENV === 'production';
const ADMIN_PW = process.env.ADMIN_PASSWORD || '';
if (ADMIN_PW.length < 12) { console.error('Set ADMIN_PASSWORD (at least 12 characters).'); process.exit(1); }
const MIN = 5, NQ = QS.length, WIN = 15 * 60e3;
const catIdx = Object.fromEntries(CATS.map(c => [c.k, QS.map((q, i) => q[0] === c.k ? i : -1).filter(i => i >= 0)]));

const log = o => console.log(JSON.stringify({ t: new Date().toISOString(), ...o }));   // never log bodies, codes or ratings
const ah = fn => (req, res, next) => fn(req, res, next).catch(next);
const app = express();
app.disable('x-powered-by');
if (process.env.TRUST_PROXY) app.set('trust proxy', 1);

/* ---------- headers ---------- */
app.use((req, res, next) => {
  res.set({
    'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()', 'Cross-Origin-Opener-Policy': 'same-origin'
  });
  if (PROD) res.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  if (req.path.startsWith('/api/')) res.set('Cache-Control', 'no-store');
  next();
});
app.use((req, res, next) => { if (!req.path.startsWith('/api/')) return next(); const t = process.hrtime.bigint();
  res.on('finish', () => log({ m: req.method, p: req.path, s: res.statusCode, ms: Number((process.hrtime.bigint() - t) / 1000000n) })); next(); });
// CSRF defence in depth (cookies are also SameSite=Strict): same-origin + JSON only for writes
app.use((req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD') return next();
  const o = req.headers.origin;
  try { if (!o || new URL(o).host !== req.headers.host) return res.status(403).json({ error: 'Forbidden.' }); }
  catch (e) { return res.status(403).json({ error: 'Forbidden.' }); }
  if (!req.is('application/json')) return res.status(415).json({ error: 'Unsupported.' });
  next();
});
app.use(express.json({ limit: '20kb' }));
app.use('/api', (req, res, next) => { bump('api:' + req.ip); if (over('api:' + req.ip, 3000)) return res.status(429).json({ error: 'Too many requests. Please wait a few minutes.' }); next(); });

/* ---------- rate limiting (in memory) ---------- */
const bucket = new Map();
const bump = (k, win = WIN) => { const t = Date.now(); let e = bucket.get(k); if (!e || e.r < t) { e = { n: 0, r: t + win }; bucket.set(k, e); } e.n++; };
const over = (k, max) => { const e = bucket.get(k); return !!e && e.r > Date.now() && e.n >= max; };

/* ---------- sessions (random 256-bit token, httpOnly, SameSite=Strict, idle + absolute expiry) ---------- */
const sessions = new Map();
const cookies = req => Object.fromEntries((req.headers.cookie || '').split(';').map(s => s.trim().split('=')).filter(a => a[0]).map(([k, ...v]) => [k, v.join('=')]));
const setCookie = (res, name, val, ms) => res.append('Set-Cookie', `${name}=${val}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${Math.floor(ms / 1000)}${PROD ? '; Secure' : ''}`);
function start(req, res, name, data, idle) {
  const old = cookies(req)[name]; if (old) sessions.delete(old);          // no session fixation
  const t = crypto.randomBytes(32).toString('hex'), now = Date.now();
  sessions.set(t, { ...data, name, idle, exp: now + idle, abs: now + 8 * 3600e3 });
  setCookie(res, name, t, idle);
}
function end(req, res, name) { const t = cookies(req)[name]; if (t) sessions.delete(t); setCookie(res, name, '', 0); }
const auth = name => (req, res, next) => {
  const t = cookies(req)[name], s = t && sessions.get(t), now = Date.now();
  if (!s || s.name !== name || s.exp < now || s.abs < now) { if (t) sessions.delete(t); return res.status(401).json({ error: 'Please sign in.' }); }
  s.exp = now + s.idle; req.user = s; req.token = t; next();
};
setInterval(() => { const t = Date.now(); for (const [k, s] of sessions) if (s.exp < t || s.abs < t) sessions.delete(k); for (const [k, e] of bucket) if (e.r < t) bucket.delete(k); }, 60e3).unref();

const getSetting = k => (db.prepare('SELECT v FROM settings WHERE k=?').get(k) || {}).v;
const sha = s => crypto.createHash('sha256').update(String(s)).digest();
const DUMMY = crypto.randomBytes(16).toString('hex');

/* ---------- student ---------- */
const me = u => ({ prn: u.prn, name: u.name || '', sem: u.sem, courses: COURSES.filter(c => c.sem === u.sem),
  done: db.prepare('SELECT course FROM submissions WHERE prn=?').all(u.prn).map(r => r.course), closed: getSetting('closed') === '1' });

app.post('/api/login', ah(async (req, res) => {
  const prn = String(req.body.prn || '').trim().toLowerCase().slice(0, 40);
  const name = String(req.body.name || '').trim().replace(/\s+/g, ' ').slice(0, 80);
  const sem = String(req.body.sem || '').trim().toUpperCase().slice(0, 10);
  if (over('ip:' + req.ip, 100) || over('prn:' + prn, 10)) return res.status(429).json({ error: 'Too many attempts. Try again in 15 minutes.' });
  if (!/^[a-z0-9._@-]{3,40}$/i.test(prn)) return res.status(400).json({ error: 'Enter a valid PRN (3 to 40 characters).' });
  if (name.length < 2) return res.status(400).json({ error: 'Enter your full name.' });
  if (!COURSES.some(c => c.sem === sem)) return res.status(400).json({ error: 'Select a valid semester.' });
  let row = db.prepare('SELECT * FROM roster WHERE prn=?').get(prn);
  if (row && row.sem !== sem) { bump('ip:' + req.ip); bump('prn:' + prn); return res.status(401).json({ error: 'PRN is registered under a different semester.' }); }
  if (!row) {
    db.prepare("INSERT INTO roster(prn,name,sem,salt,code_hash) VALUES(?,?,?,'','')").run(prn, name, sem);
    row = { prn, sem };
  } else if (row.name !== name) {
    db.prepare('UPDATE roster SET name=? WHERE prn=?').run(name, prn);
  }
  start(req, res, 'sid', { prn: row.prn, name, sem: row.sem }, 60 * 60e3);
  res.json(me({ prn: row.prn, name, sem: row.sem }));
}));
app.post('/api/logout', (req, res) => { end(req, res, 'sid'); res.json({ ok: true }); });
// Right to delete: removes the roster entry (PRN + access code) and the record of which courses were submitted.
// Ratings are stored with no link to the student, so they cannot be traced back or removed.
const delAccount = db.transaction(prn => { db.prepare('DELETE FROM submissions WHERE prn=?').run(prn); db.prepare('DELETE FROM roster WHERE prn=?').run(prn); });
app.post('/api/account/delete', auth('sid'), (req, res) => { delAccount(req.user.prn); end(req, res, 'sid'); res.json({ ok: true }); });
app.post('/api/account/change-code', auth('sid'), ah(async (req, res) => {
  const prn = req.user.prn, cur = String(req.body.current || '').trim().toUpperCase(), nw = String(req.body.next || '').trim().toUpperCase();
  if (over('prn:' + prn, 5)) return res.status(429).json({ error: 'Too many attempts. Try again in 15 minutes.' });
  const row = db.prepare('SELECT * FROM roster WHERE prn=?').get(prn);
  if (!row || !crypto.timingSafeEqual(await hashCodeAsync(cur.slice(0, 32), row.salt), Buffer.from(row.code_hash, 'hex'))) { bump('prn:' + prn); return res.status(403).json({ error: 'Current access code is incorrect.' }); }
  if (nw.length < 10 || nw.length > 32 || new Set(nw).size < 4) return res.status(400).json({ error: 'New access code must be 10 to 32 characters and not repetitive.' });
  if (nw === cur) return res.status(400).json({ error: 'New access code must be different from the current one.' });
  const salt = crypto.randomBytes(16).toString('hex');
  db.prepare('UPDATE roster SET salt=?, code_hash=? WHERE prn=?').run(salt, (await hashCodeAsync(nw, salt)).toString('hex'), prn);
  for (const [k, s] of sessions) if (s.prn === prn && k !== req.token) sessions.delete(k);   // sign out other devices
  log({ event: 'code_changed' }); res.json({ ok: true });
}));
app.get('/api/me', auth('sid'), (req, res) => res.json(me(req.user)));

app.post('/api/submit', auth('sid'), (req, res) => {
  if (getSetting('closed') === '1') return res.status(403).json({ error: 'The feedback window is closed.' });
  const { course, answers, comment } = req.body || {};
  const c = COURSES.find(c => c.code === course && c.sem === req.user.sem);
  if (!c) return res.status(400).json({ error: 'Invalid course.' });
  if (!Array.isArray(answers) || answers.length !== NQ || !answers.every(a => Number.isInteger(a) && a >= 1 && a <= 5))
    return res.status(400).json({ error: 'Answer all questions with a rating from 1 to 5.' });
  try { save(req.user.prn, c.code, answers, typeof comment === 'string' ? comment.trim().slice(0, 1000) : ''); }
  catch (e) { if (String(e.code).startsWith('SQLITE_CONSTRAINT')) return res.status(409).json({ error: 'You have already submitted feedback for this course.' }); throw e; }
  res.json({ ok: true });
});

/* ---------- admin: aggregates only ---------- */
const f1 = x => x.toFixed(1);
function summary() {
  const closed = getSetting('closed') === '1';
  const tot = Object.fromEntries(db.prepare('SELECT sem,COUNT(*) n FROM roster GROUP BY sem').all().map(r => [r.sem, r.n]));
  const filled = Object.fromEntries(db.prepare('SELECT course,COUNT(*) n FROM submissions GROUP BY course').all().map(r => [r.course, r.n]));
  const byCourse = {}; for (const r of db.prepare('SELECT course,answers FROM ratings').all()) (byCourse[r.course] ||= []).push(JSON.parse(r.answers));
  const P = [['Semester', 'Course Code', 'Course', 'Instructor', 'Total Students', 'Filled', 'Pending', 'Fill %']];
  const S = [['Semester', 'Course Code', 'Course', 'Instructor', 'Responses', ...CATS.map(c => `${c.k} ${c.name} %`), 'Overall % (weighted)']];
  for (const c of COURSES) {
    const t = tot[c.sem] || 0, f = filled[c.code] || 0, R = byCourse[c.code] || [], n = R.length;
    P.push([c.sem, c.code, c.title, c.instructor, t, f, Math.max(t - f, 0), t ? f1(f / t * 100) : '0.0']);
    const hide = !closed ? 'After window closes' : n < MIN ? `Hidden (<${MIN})` : null;
    if (hide) { S.push([c.sem, c.code, c.title, c.instructor, n, ...CATS.map(() => hide), hide]); continue; }
    let overall = 0;
    const cell = CATS.map(k => { const ix = catIdx[k.k], mean = R.reduce((s, r) => s + ix.reduce((a, i) => a + r[i], 0), 0) / (n * ix.length); overall += k.w * mean / 5; return f1(mean / 5 * 100); });
    S.push([c.sem, c.code, c.title, c.instructor, n, ...cell, f1(overall)]);
  }
  const courseCnt = {}; for (const c of COURSES) courseCnt[c.sem] = (courseCnt[c.sem] || 0) + 1;
  const students = db.prepare('SELECT r.prn, r.name, r.sem, COUNT(s.course) AS submitted FROM roster r LEFT JOIN submissions s ON s.prn = r.prn GROUP BY r.prn ORDER BY r.sem, r.prn').all()
    .map(r => [r.prn, r.name || '\u2014', r.sem, `${r.submitted} / ${courseCnt[r.sem] || 0}`, r.submitted >= (courseCnt[r.sem] || 0) && (courseCnt[r.sem] || 0) > 0 ? 'Completed' : r.submitted > 0 ? 'In progress' : 'Not started']);
  const ST = [['PRN', 'Name', 'Semester', 'Submitted', 'Status'], ...students];
  return { closed, min: MIN, roster: Object.values(tot).reduce((a, b) => a + b, 0), P, S, ST };
}
app.post('/api/admin/login', (req, res) => {
  if (over('adm:' + req.ip, 5) || over('adm:all', 30)) return res.status(429).json({ error: 'Too many attempts. Try again in 15 minutes.' });
  if (!crypto.timingSafeEqual(sha(req.body.password || ''), sha(ADMIN_PW))) { bump('adm:' + req.ip); bump('adm:all'); log({ event: 'admin_login', ok: false }); return res.status(401).json({ error: 'Wrong password.' }); }
  start(req, res, 'asid', { admin: true }, 20 * 60e3); log({ event: 'admin_login', ok: true });
  res.json({ ok: true });
});
app.post('/api/admin/logout', (req, res) => { end(req, res, 'asid'); res.json({ ok: true }); });
app.get('/api/admin/summary', auth('asid'), (req, res) => res.json(summary()));
app.post('/api/admin/reset-code', auth('asid'), (req, res) => {
  const prn = String(req.body.prn || '').trim().toLowerCase().slice(0, 40);
  if (!db.prepare('SELECT 1 FROM roster WHERE prn=?').get(prn)) return res.status(404).json({ error: 'No student with that PRN in the roster.' });
  const code = newCode(), salt = crypto.randomBytes(16).toString('hex');
  db.prepare('UPDATE roster SET salt=?, code_hash=? WHERE prn=?').run(salt, hashCode(code, salt).toString('hex'), prn);
  for (const [k, s] of sessions) if (s.prn === prn) sessions.delete(k);   // old code stops working immediately
  bucket.delete('prn:' + prn);                                           // clears any lockout
  log({ event: 'admin_reset_code', prn }); res.json({ prn, code });
});
app.post('/api/admin/close', auth('asid'), (req, res) => { db.prepare("INSERT OR REPLACE INTO settings(k,v) VALUES('closed','1')").run(); log({ event: 'window_closed' }); res.json({ ok: true }); });
const csvCell = v => { v = String(v); if (/^[=+@]/.test(v)) v = "'" + v; return `"${v.replace(/"/g, '""')}"`; };
const sendCsv = (res, name, T) => { res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}"` }); res.send(T.map(r => r.map(csvCell).join(',')).join('\r\n')); };
const filterSem = (T, col, sem) => sem ? [T[0], ...T.slice(1).filter(r => r[col] === sem)] : T;
const semParam = req => {
  const s = String(req.query.sem || '').trim().toUpperCase();
  return COURSES.some(c => c.sem === s) ? s : '';
};
app.get('/api/admin/participation.csv', auth('asid'), (req, res) => { const s = semParam(req); sendCsv(res, s ? `participation-sem-${s}.csv` : 'participation.csv', filterSem(summary().P, 0, s)); });
app.get('/api/admin/rating_summary.csv', auth('asid'), (req, res) => { const s = semParam(req); sendCsv(res, s ? `rating_summary-sem-${s}.csv` : 'rating_summary.csv', filterSem(summary().S, 0, s)); });
app.get('/api/admin/students.csv', auth('asid'), (req, res) => { const s = semParam(req); sendCsv(res, s ? `students-sem-${s}.csv` : 'students.csv', filterSem(summary().ST, 2, s)); });

/* ---------- static + errors ---------- */
app.get('/healthz', (req, res) => { try { db.prepare('SELECT 1').get(); res.json({ ok: true }); } catch (e) { res.status(503).json({ ok: false }); } });
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));
app.use(express.static(path.join(__dirname, 'public'), { dotfiles: 'ignore', index: 'index.html', extensions: ['html'] }));
app.use((req, res) => res.status(404).sendFile(path.join(__dirname, 'public', '404.html')));
app.use((err, req, res, next) => { if (err.type === 'entity.parse.failed' || err.type === 'entity.too.large') return res.status(400).json({ error: 'Bad request.' }); const id = crypto.randomBytes(4).toString('hex'); console.error(JSON.stringify({ ref: id, time: new Date().toISOString(), method: req.method, path: req.path, error: err.message })); res.status(500).json({ error: `Something went wrong on our side (ref ${id}). Please try again, or tell the department office this reference.` }); });
process.on('unhandledRejection', e => console.error(JSON.stringify({ unhandled: String(e && e.message || e) })));
backup().catch(e => console.error('Backup failed: ' + e.message));
setInterval(() => backup().catch(e => console.error('Backup failed: ' + e.message)), 24 * 3600e3).unref();
const srv = app.listen(process.env.PORT === undefined ? 3000 : +process.env.PORT, () => console.log('Feedback portal running on port ' + srv.address().port));
