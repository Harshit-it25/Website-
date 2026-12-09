'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { connect, col, hashCode, close } = require('./db');

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const genPassword = () => Array.from({ length: 8 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('');

function readCsv(file) {
  const lines = fs.readFileSync(path.join(__dirname, file), 'utf8')
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean)
    .slice(1);
  return lines.map(l => {
    const [prn, name, sem] = l.split(',').map(x => x.trim());
    return {
      prn: (prn || '').toLowerCase(),
      name: (name || '').replace(/\s+/g, ' ').slice(0, 80),
      sem: (sem || '').toUpperCase()
    };
  }).filter(r => r.prn && r.sem);
}

(async () => {
  await connect();
  const { roster, settings } = col();
  const students = [...readCsv('roster-sem3.csv'), ...readCsv('roster-sem5.csv')];
  const out = [];

  for (const s of students) {
    const password = genPassword();
    const salt = crypto.randomBytes(16).toString('hex');
    const code_hash = hashCode(password, salt).toString('hex');
    await roster.updateOne(
      { prn: s.prn },
      { $set: { prn: s.prn, name: s.name, sem: s.sem, salt, code_hash } },
      { upsert: true }
    );
    out.push({ prn: s.prn.toUpperCase(), name: s.name, sem: s.sem, password });
  }

  await settings.updateOne({ k: 'sem3_roster_imported' }, { $set: { k: 'sem3_roster_imported', v: '1' } }, { upsert: true });
  await settings.updateOne({ k: 'sem5_roster_imported' }, { $set: { k: 'sem5_roster_imported', v: '1' } }, { upsert: true });

  const outJson = path.join(__dirname, 'data', 'student-credentials.json');
  fs.mkdirSync(path.dirname(outJson), { recursive: true });
  fs.writeFileSync(outJson, JSON.stringify(out, null, 2), { mode: 0o600 });
  console.log(`Updated ${out.length} students in MongoDB and wrote ${outJson}`);
  await close();
})().catch(err => {
  console.error(err.message);
  process.exit(1);
});
