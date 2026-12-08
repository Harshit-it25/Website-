'use strict';
// Browser tests. Needs a Chromium: run `npx playwright-core install chromium` once, or set CHROME_PATH.
const { describe, it, before, after } = require('node:test'), assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const { startServer, ADMIN_PW } = require('../helpers');

let s, browser;
const exe = process.env.CHROME_PATH || undefined;
before(async () => {
  s = await startServer(['a', 'b', 'c', 'd'].map(x => ['e2e-' + x, 'V']));
  browser = await chromium.launch({ executablePath: exe });
});
after(async () => { if (browser) await browser.close(); s.stop(); });

async function page(opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 }, bypassCSP: true, ...opts }); // bypassCSP only so axe can be injected
  const pg = await ctx.newPage(); pg.errors = [];
  pg.on('pageerror', e => pg.errors.push(e.message));
  pg.on('requestfailed', r => pg.errors.push('FAILED ' + r.url()));
  pg.on('response', r => { if (r.status() >= 500) pg.errors.push('5xx ' + r.url()); });
  return pg;
}
const signIn = async (pg, prn) => { await pg.goto(s.base); await pg.fill('#prn', prn); await pg.fill('#code', s.creds[prn]); await pg.click('#go1'); await pg.waitForSelector('.cl'); };
const fillAll = async pg => { for (let i = 0; i < 21; i++) await pg.check(`input[name=q${i}][value="${1 + (i % 5)}"]`, { force: true }); };
const axeScan = async (pg, label) => {
  await pg.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
  const r = await pg.evaluate(() => axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa'] }));
  const bad = r.violations.filter(v => ['serious', 'critical'].includes(v.impact));
  assert.equal(bad.length, 0, `${label}: ` + bad.map(v => `${v.id} (${v.nodes.map(n => n.target.join(' ')).slice(0, 3).join('; ')})`).join(' | '));
};

describe('student flow', () => {
  it('validates the sign-in form and rejects a wrong code with a clear message', async () => {
    const pg = await page(); await pg.goto(s.base);
    await pg.click('#go1'); assert.match(await pg.innerText('#e1'), /Enter your PRN/);
    await pg.fill('#prn', 'e2e-a'); await pg.fill('#code', 'abc'); await pg.click('#go1'); assert.match(await pg.innerText('#e1'), /access code/);
    await pg.fill('#code', 'WRONGCODE1'); await pg.click('#go1'); await pg.waitForSelector('#e1:has-text("Invalid")');
    assert.deepEqual(pg.errors.filter(e => !/40[13]/.test(e)), []);
  });
  it('Enter key submits the sign-in form', async () => {
    const pg = await page(); await pg.goto(s.base); await pg.fill('#prn', 'e2e-a'); await pg.fill('#code', s.creds['e2e-a']); await pg.press('#code', 'Enter');
    await pg.waitForSelector('.cl');
  });
  it('shows onboarding, flags unanswered questions, then submits and marks the course done', async () => {
    const pg = await page(); await signIn(pg, 'e2e-b');
    assert.match(await pg.innerText('.steps'), /Pick a course/);
    await pg.click('button[data-c=SC3211]'); await pg.waitForSelector('#sub');
    await pg.click('#sub'); assert.match(await pg.innerText('#m'), /21 questions still unanswered/); assert.equal(await pg.locator('.qr.miss').count(), 21);
    await fillAll(pg); assert.match(await pg.innerText('#pt'), /21 of 21/);
    await pg.fill('#cm', 'e2e comment'); assert.match(await pg.innerText('#cc'), /11 \/ 1000/);
    await pg.click('#sub'); await pg.waitForSelector('.ok'); assert.match(await pg.innerText('.ok'), /Cyber Security.*submitted/);
    assert.match(await pg.innerText('button[data-c=SC3211] .st'), /Submitted/);
    await pg.click('button[data-c=SC3211]'); assert.match(await pg.innerText('#form'), /already submitted/);
    assert.deepEqual(pg.errors, []);
  });
  it('session survives a reload and sign out ends it', async () => {
    const pg = await page(); await signIn(pg, 'e2e-c'); await pg.reload(); await pg.waitForSelector('.cl');
    await pg.click('#out'); await pg.waitForSelector('#go1');
    await pg.reload(); await pg.waitForSelector('#go1');
  });
  it('changes the access code from the UI and signs in with the new one', async () => {
    const pg = await page(); await signIn(pg, 'e2e-d'); await pg.click('#chc'); await pg.waitForSelector('#cy');
    await pg.fill('#c0', s.creds['e2e-d']); await pg.fill('#c1', 'my-new-secret-1'); await pg.fill('#c2', 'does-not-match'); await pg.click('#cy'); assert.match(await pg.innerText('#ce'), /do not match/);
    await pg.fill('#c2', 'my-new-secret-1'); await pg.click('#cy'); await pg.waitForSelector('.ok'); assert.match(await pg.innerText('.ok'), /changed/);
    await pg.click('#out'); await pg.fill('#prn', 'e2e-d'); await pg.fill('#code', 'my-new-secret-1'); await pg.click('#go1'); await pg.waitForSelector('.cl');
  });
  it('deletes the account from the UI after confirmation', async () => {
    const pg = await page(); await signIn(pg, 'e2e-a'); await pg.click('#del'); await pg.waitForSelector('#dy');
    await pg.click('#dn'); await pg.waitForSelector('.steps'); await pg.click('#del'); await pg.click('#dy');
    await pg.waitForSelector('#go1'); assert.match(await pg.innerText('.notice'), /deleted/);
  });
});

describe('responsive layout', () => {
  for (const [name, w, h] of [['phone', 360, 740], ['tablet', 768, 1024]]) it(`no horizontal scrolling on ${name}`, async () => {
    const pg = await page({ viewport: { width: w, height: h } });
    const overflow = async () => pg.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    await pg.goto(s.base); assert.ok(await overflow() <= 0, 'sign-in');
    await signIn(pg, 'e2e-b'); assert.ok(await overflow() <= 0, 'course list');
    await pg.click('button[data-c=SC3311]'); await pg.waitForSelector('#sub'); assert.ok(await overflow() <= 0, 'rating form');
    const tap = await pg.evaluate(() => Math.min(...[...document.querySelectorAll('.sc span')].map(e => e.getBoundingClientRect().width)));
    assert.ok(tap >= 32, 'rating buttons at least 32px wide: ' + tap);
  });
});

describe('accessibility (WCAG 2.1 AA, serious and critical issues)', () => {
  it('sign-in, course list, rating form, delete confirm', async () => {
    const pg = await page(); await pg.goto(s.base); await axeScan(pg, 'sign-in');
    await signIn(pg, 'e2e-b'); await axeScan(pg, 'course list');
    await pg.click('button[data-c=SC3311]'); await pg.waitForSelector('#sub'); await axeScan(pg, 'rating form');
    await pg.click('#sub'); await axeScan(pg, 'rating form with errors');
    await pg.click('#chc'); await axeScan(pg, 'change code');
  });
  it('admin screens and static pages', async () => {
    const pg = await page(); await pg.goto(s.base); await pg.click('#tA'); await axeScan(pg, 'admin sign-in');
    await pg.fill('#pw', ADMIN_PW); await pg.click('#go'); await pg.waitForSelector('.who'); await axeScan(pg, 'admin');
    for (const p of ['/privacy', '/terms', '/no-such-page']) { await pg.goto(s.base + p); await axeScan(pg, p); }
  });
});

// Last on purpose: closing the feedback window blocks further submissions.
describe('admin flow', () => {
  it('signs in, resets a code, closes the window, shows reports and download links', async () => {
    const pg = await page(); await pg.goto(s.base); await pg.click('#tA'); await pg.fill('#pw', 'wrong-password'); await pg.click('#go'); await pg.waitForSelector('#e:has-text("Wrong")');
    await pg.fill('#pw', ADMIN_PW); await pg.click('#go'); await pg.waitForSelector('#cl');
    assert.equal(await pg.locator('.stat').count(), 4); assert.equal(await pg.locator('.br').count(), 16); assert.equal(await pg.locator('.rc.off').count(), 16, 'ratings hidden while window is open');
    await pg.fill('#rp', 'e2e-c'); await pg.click('#rb'); await pg.waitForSelector('.code'); assert.match(await pg.innerText('.code'), /^[A-Z2-9]{10}$/);
    await pg.fill('#rp', 'ghost'); await pg.click('#rb'); await pg.waitForSelector('#ro .err');
    await pg.click('#cl'); await pg.click('#no'); await pg.click('#cl'); await pg.click('#yes'); await pg.waitForSelector('text=Closed');
    assert.equal(await pg.locator('.rc.off').count(), 16, 'courses with under 5 responses stay hidden after close'); assert.match(await pg.innerText('.hid >> nth=0'), /Hidden/);
    assert.equal(await pg.locator('a[href$="rating_summary.csv"]').count(), 1);
    await pg.click('#aout'); await pg.waitForSelector('#pw');
  });
});
