'use strict';
// Development data only. Usage: node seed.js [--responses]
// Creates 20 demo students per semester (demo-iii-01 ..., demo-v-01 ...). --responses also adds random ratings (8 per course) so reports can be tried.
if (process.env.NODE_ENV === 'production') { console.error('Refusing to seed in production.'); process.exit(1); }
const crypto = require('crypto');
const { db, hashCode, newCode, save } = require('./db');
const COURSES = require('./courses.json');
const put = db.prepare('INSERT OR IGNORE INTO roster(prn,sem,salt,code_hash) VALUES(?,?,?,?)');
const out = []; const students = { III: [], V: [] };
for (const sem of ['III', 'V']) for (let i = 1; i <= 20; i++) {
  const prn = `demo-${sem.toLowerCase()}-${String(i).padStart(2, '0')}`, code = newCode(), salt = crypto.randomBytes(16).toString('hex');
  if (put.run(prn, sem, salt, hashCode(code, salt).toString('hex')).changes) out.push({ prn, sem, code });
  students[sem].push(prn);
}
let rated = 0;
if (process.argv.includes('--responses')) for (const c of COURSES) students[c.sem].slice(0, 8).forEach(prn => {
  try { save(prn, c.code, Array.from({ length: 21 }, () => 1 + crypto.randomInt(5)), ''); rated++; } catch (e) { /* already submitted */ }
});
console.table(out.slice(0, 5)); console.log(`New demo students: ${out.length} (first 5 shown). Demo ratings added: ${rated}.`);
