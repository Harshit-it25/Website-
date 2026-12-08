'use strict';
// Usage: node import-roster.js roster.csv [--reset]
// roster.csv columns: prn,sem   (sem = III or V). Generates a one-time-distributed access code per student.
// Codes are stored only as salted scrypt hashes. Credentials are written to credentials-<time>.csv (shown once).
const fs = require('fs'), crypto = require('crypto');
const { db, hashCode, newCode: gen } = require('./db');
const sems = new Set(require('./courses.json').map(c => c.sem));
const file = process.argv[2], reset = process.argv.includes('--reset');
if (!file) { console.error('Usage: node import-roster.js roster.csv [--reset]'); process.exit(1); }
const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
if (!/^prn\s*,\s*sem/i.test(lines[0])) { console.error('First line must be: prn,sem'); process.exit(1); }
const get = db.prepare('SELECT 1 FROM roster WHERE prn=?'), put = db.prepare('INSERT OR REPLACE INTO roster(prn,sem,salt,code_hash) VALUES(?,?,?,?)');
const out = ['prn,sem,access_code']; let added = 0, skipped = 0, bad = 0;
db.transaction(() => {
  for (const l of lines.slice(1)) {
    const [p, s] = l.split(',').map(x => x.trim()); const prn = (p || '').toLowerCase();
    if (!/^[a-z0-9._@-]{3,40}$/.test(prn) || !sems.has(s)) { bad++; console.error('Skipped invalid row: ' + l); continue; }
    if (get.get(prn) && !reset) { skipped++; continue; }
    const code = gen(), salt = crypto.randomBytes(16).toString('hex');
    put.run(prn, s, salt, hashCode(code, salt).toString('hex')); out.push(`${prn},${s},${code}`); added++;
  }
})();
const name = `credentials-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')}.csv`;
fs.writeFileSync(name, out.join('\n') + '\n', { mode: 0o600 });
console.log(`Added/reset ${added}, skipped existing ${skipped}, invalid ${bad}. Credentials: ${name}\nShare each code privately, then delete this file.`);
