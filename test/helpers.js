'use strict';
// Starts a real server on a random port with a throwaway database and a generated roster.
const { spawn, execFileSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const ROOT = path.join(__dirname, '..');
const ADMIN_PW = 'test-admin-passphrase';
const { q: QS, cats: CATS } = require('../public/questions.json');

async function startServer(roster) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb-'));
  const env = { ...process.env, ADMIN_PASSWORD: ADMIN_PW, DB_PATH: path.join(dir, 'test.db'), PORT: '0', NODE_ENV: 'test' };
  fs.writeFileSync(path.join(dir, 'roster.csv'), 'prn,sem\n' + roster.map(r => r.join(',')).join('\n') + '\n');
  execFileSync('node', [path.join(ROOT, 'import-roster.js'), path.join(dir, 'roster.csv')], { cwd: dir, env, stdio: 'pipe' });
  const cf = fs.readdirSync(dir).find(f => f.startsWith('credentials-'));
  const creds = Object.fromEntries(fs.readFileSync(path.join(dir, cf), 'utf8').trim().split('\n').slice(1).map(l => { const [p, , c] = l.split(','); return [p, c]; }));
  const proc = spawn('node', [path.join(ROOT, 'server.js')], { cwd: dir, env });
  const port = await new Promise((res, rej) => {
    let buf = ''; proc.stdout.on('data', d => { buf += d; const m = buf.match(/running on port (\d+)/); if (m) res(+m[1]); });
    proc.on('exit', c => rej(new Error('server exited ' + c))); setTimeout(() => rej(new Error('server start timeout')), 15000);
  });
  const base = 'http://127.0.0.1:' + port, jar = {};
  async function call(who, p, body, opt = {}) {
    const h = { 'Content-Type': opt.contentType || 'application/json' };
    if (!opt.noOrigin) h.Origin = opt.origin || base;
    if (jar[who]) h.Cookie = jar[who];
    const r = await fetch(base + p, { method: body === undefined ? 'GET' : 'POST', headers: h, body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)) });
    const sc = r.headers.get('set-cookie'); if (sc) { const c = sc.split(';')[0]; jar[who] = c.endsWith('=') ? undefined : c; }
    const text = await r.text(); let json; try { json = JSON.parse(text); } catch (e) { json = null; }
    return { status: r.status, body: json, text, headers: r.headers, setCookie: sc };
  }
  const stop = () => { proc.kill(); fs.rmSync(dir, { recursive: true, force: true }); };
  return { base, creds, call, stop, dir, env, jar, dbPath: env.DB_PATH };
}
const login = (s, prn) => s.call(prn, '/api/login', { prn, code: s.creds[prn] });
const adminLogin = s => s.call('adm', '/api/admin/login', { password: ADMIN_PW });
// answers: fixed value for every statement, or per-category values e.g. {A:5, other:1}; question 0 is separate
const answers = (v, q0) => QS.map((q, i) => i === 0 && q0 !== undefined ? q0 : (typeof v === 'object' ? (v[q[0]] ?? v.other) : v));
const randomAnswers = () => QS.map(() => 1 + Math.floor(Math.random() * 5));
module.exports = { startServer, login, adminLogin, answers, randomAnswers, ADMIN_PW, ROOT, QS, CATS };
