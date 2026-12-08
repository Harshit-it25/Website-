'use strict';
const { describe, it, before, after } = require('node:test'), assert = require('node:assert/strict');
const { startServer, login, adminLogin } = require('./helpers');
let s; before(async () => { s = await startServer([['v001', 'V'], ['v002', 'V']]); }); after(() => s.stop());

describe('brute-force protection', () => {
  it('locks a PRN after 5 wrong codes, even for the correct code', async () => {
    let last; for (let i = 0; i < 6; i++) last = (await s.call('x', '/api/login', { prn: 'v001', code: 'BADBADBAD1' })).status;
    assert.equal(last, 429);
    assert.equal((await s.call('x', '/api/login', { prn: 'v001', code: s.creds.v001 })).status, 429);
  });
  it('other students are not affected by one PRN being locked', async () => {
    assert.equal((await login(s, 'v002')).status, 200);
  });
  it('admin reset clears the student lockout', async () => {
    await adminLogin(s);
    const r = await s.call('adm', '/api/admin/reset-code', { prn: 'v001' });
    assert.equal((await s.call('x', '/api/login', { prn: 'v001', code: r.body.code })).status, 200);
  });
  it('admin login locks after 5 wrong passwords, even for the right one', async () => {
    let last; for (let i = 0; i < 6; i++) last = (await s.call('a2', '/api/admin/login', { password: 'wrong-password-x' })).status;
    assert.equal(last, 429);
    assert.equal((await adminLogin(s)).status, 429);
  });
});
