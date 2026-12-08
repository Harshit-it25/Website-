'use strict';
const fs = require('fs');
const crypto = require('crypto');
const { connect, col, hashCode, newCode: gen, close } = require('./db');
const sems = new Set(require('./courses.json').map(c => c.sem));

const file = process.argv[2], reset = process.argv.includes('--reset');
if (!file) { console.error('Usage: node import-roster.js roster.csv [--reset]'); process.exit(1); }
const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
if (!/^prn\s*,\s*sem/i.test(lines[0])) { console.error('First line must be: prn,sem'); process.exit(1); }

(async () => {
  await connect();
  const { roster } = col();
  const out = ['prn,sem,access_code'];
  let added = 0, skipped = 0, bad = 0;

  for (const l of lines.slice(1)) {
    const [p, s] = l.split(',').map(x => x.trim());
    const prn = (p || '').toLowerCase();
    if (!/^[a-z0-9._@-]{3,40}$/.test(prn) || !sems.has(s)) { bad++; console.error('Skipped invalid row: ' + l); continue; }
    const existing = await roster.findOne({ prn }, { projection: { _id: 1 } });
    if (existing && !reset) { skipped++; continue; }
    const code = gen(), salt = crypto.randomBytes(16).toString('hex');
    await roster.updateOne(
      { prn },
      { $set: { prn, sem: s, salt, code_hash: hashCode(code, salt).toString('hex') }, $setOnInsert: { name: '' } },
      { upsert: true }
    );
    out.push(`${prn},${s},${code}`);
    added++;
  }

  const name = `credentials-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')}.csv`;
  fs.writeFileSync(name, out.join('\n') + '\n', { mode: 0o600 });
  console.log(`Added/reset ${added}, skipped existing ${skipped}, invalid ${bad}. Credentials: ${name}\nShare each code privately, then delete this file.`);
  await close();
})().catch(err => { console.error(err.message); process.exit(1); });
