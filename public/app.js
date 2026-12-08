'use strict';
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let QS, ME = null, CODE = '', FLASH = '', NOTE = '';

async function api(url, body) {
  const o = { credentials: 'same-origin', headers: { 'Content-Type': 'application/json' } };
  if (body !== undefined) { o.method = 'POST'; o.body = JSON.stringify(body); }
  let r; try { r = await fetch(url, o); } catch (e) { const x = new Error('Cannot reach the server. Check your internet connection and try again.'); x.status = 0; throw x; }
  let j = {}; try { j = await r.json(); } catch (e) {}
  if (!r.ok) { const e = new Error(j.error || 'Something went wrong.'); e.status = r.status; throw e; }
  return j;
}
function tab(a) { $('student').hidden = a; $('admin').hidden = !a; $('tS').className = a ? '' : 'on'; $('tA').className = a ? 'on' : ''; if (a) renderAdmin(); }
$('tS').onclick = () => tab(false); $('tA').onclick = () => tab(true);

/* ---------- Student ---------- */
function renderStudent() {
  const el = $('student');
  if (!ME) {
    el.innerHTML = `<div class="panel narrow"><h2>Sign in to give feedback</h2>
     ${NOTE ? `<div class="notice">${esc(NOTE)}</div>` : ''}
     <label class="f">PRN<input id="prn" autocomplete="username" autocapitalize="off" maxlength="40"></label>
     <label class="f">Name<input id="name" autocomplete="name" maxlength="80"></label>
     <label class="f">Semester<select id="sem"><option value="">Select semester</option><option value="III">Semester III</option><option value="V">Semester V</option></select></label>
     <div class="notice">Your PRN and name are used only to identify your semester and stop duplicate submissions. They are never stored with your ratings.</div>
     <button class="btn pri" id="go1">Sign in</button><div id="e1" class="err" role="alert"></div>
     <p class="note" style="margin-top:14px">By signing in you accept the <a href="terms.html">Terms</a> and <a href="privacy.html">Privacy Policy</a>.</p></div>`;
    const go = async () => {
      const prn = $('prn').value.trim(), name = $('name').value.trim(), sem = $('sem').value, e1 = $('e1');
      $('prn').removeAttribute('aria-invalid'); $('name').removeAttribute('aria-invalid'); $('sem').removeAttribute('aria-invalid');
      if (!/^[a-z0-9._@-]{3,40}$/i.test(prn)) { $('prn').setAttribute('aria-invalid', 'true'); e1.textContent = 'Enter your PRN (letters and numbers only).'; return $('prn').focus(); }
      if (name.length < 2) { $('name').setAttribute('aria-invalid', 'true'); e1.textContent = 'Enter your full name.'; return $('name').focus(); }
      if (!sem) { $('sem').setAttribute('aria-invalid', 'true'); e1.textContent = 'Select your semester.'; return $('sem').focus(); }
      const b = $('go1'); b.disabled = true; b.textContent = 'Signing in\u2026'; e1.textContent = '';
      try { ME = await api('/api/login', { prn, name, sem }); NOTE = ''; CODE = ''; FLASH = ''; renderStudent(); }
      catch (e) { b.disabled = false; b.textContent = 'Sign in'; e1.textContent = e.message; }
    };
    $('go1').onclick = go; $('name').onkeydown = e => { if (e.key === 'Enter') go(); };
    return;
  }
  const isDone = c => ME.done.includes(c.code), list = ME.courses, done = list.filter(isDone).length;
  el.innerHTML = `<div class="who">Signed in as <b>${esc(ME.name ? `${ME.name} (${ME.prn})` : ME.prn)}</b> &middot; Semester ${esc(ME.sem)}<a href="#" id="out">Sign out</a><a href="#" id="del">Delete my account</a></div>
   <div class="grid"><aside class="panel"><h2>Your courses <span>${done} of ${list.length} submitted</span></h2><div class="bt side" role="img" aria-label="${done} of ${list.length} submitted"><i style="width:${list.length ? done / list.length * 100 : 0}%"></i></div><ul class="cl">` +
    list.map(c => `<li><button data-c="${esc(c.code)}" class="${c.code == CODE ? 'on' : ''}"><span class="ct">${esc(c.title)}</span><span class="cm">${esc(c.code)} &middot; ${esc(c.instructor)}</span><span class="st ${isDone(c) ? 'd' : ''}">${isDone(c) ? '&#10003; Submitted' : 'Pending'}</span></button></li>`).join('') +
    `</ul></aside><section id="form"></section></div>`;
  $('out').onclick = async e => { e.preventDefault(); try { await api('/api/logout', {}); } catch (x) {} ME = null; CODE = ''; renderStudent(); };
  $('del').onclick = e => { e.preventDefault(); CODE = ''; renderStudent(); $('form').innerHTML = `<div class="panel"><h2>Delete my account</h2><p>This removes your PRN, access code and the record of which courses you submitted. Ratings you already submitted stay, because they are anonymous and cannot be linked to you. You cannot sign in again unless the department adds you back.</p><button class="btn danger pri" id="dy">Yes, delete my account</button> <button class="btn" id="dn">Cancel</button><div id="de" class="err" role="alert"></div></div>`;
    $('dn').onclick = () => renderStudent();
    $('dy').onclick = async () => { $('dy').disabled = true; try { await api('/api/account/delete', {}); ME = null; NOTE = 'Your account has been deleted.'; renderStudent(); } catch (x) { $('dy').disabled = false; $('de').textContent = x.message; } };
    $('form').scrollIntoView({ behavior: 'smooth' }); };
  document.querySelectorAll('.cl button').forEach(b => b.onclick = () => { CODE = b.dataset.c; FLASH = ''; renderStudent(); if (innerWidth < 760) $('form').scrollIntoView({ behavior: 'smooth' }); });
  const f = $('form'), c = list.find(c => c.code == CODE);
  if (ME.closed) { f.innerHTML = '<div class="panel empty"><p>The feedback window is closed.</p></div>'; return; }
  if (!list.length) { f.innerHTML = '<div class="panel empty"><p>No courses are set up for your semester yet. Please contact the department office.</p></div>'; return; }
  if (!c) { f.innerHTML = FLASH || done ? `<div class="panel empty">${FLASH ? `<p class="ok"><b>${esc(FLASH)}</b></p>` : ''}<p>${done == list.length ? 'You have submitted feedback for every course. Thank you.' : 'Select the next course from the list.'}</p></div>`
    : `<div class="panel"><h2>How it works</h2><ol class="steps"><li>Pick a course from the list.</li><li>Rate ${QS.q.length} statements from 1 to 5. It takes about 5 minutes.</li><li>Submit. Your answers are anonymous and cannot be traced back to you.</li></ol><p class="note">Repeat for each course. You can sign out and come back later.</p></div>`; return; }
  if (isDone(c)) { f.innerHTML = `<div class="panel empty"><p>You have already submitted feedback for ${esc(c.title)}.</p></div>`; return; }
  buildForm(c, f);
}
function buildForm(c, f) {
  const N = QS.q.length;
  let h = `<div class="panel"><div class="ch"><span class="cm">${esc(c.code)} &middot; ${esc(c.type)} &middot; ${c.credits} credit${c.credits > 1 ? 's' : ''}</span><div class="ctitle">${esc(c.title)}</div><span class="cm" style="font-size:13px">Instructor: <b>${esc(c.instructor)}</b></span></div>
   <div class="notice">Responses are anonymous. Admins see only course averages, only after the feedback window closes, and only when 5 or more students have responded.</div>
   <div class="stk"><div class="legend"><span><b>1</b> Strongly disagree</span><span><b>2</b> Disagree</span><span><b>3</b> Neutral</span><span><b>4</b> Agree</span><span><b>5</b> Strongly agree</span></div>
   <div class="ptxt" id="pt">0 of ${N} answered</div><div class="bar"><i id="pb"></i></div></div>`;
  [['0', 'About you (not part of the evaluation)'], ...QS.cats.map(k => [k.k, k.k + '. ' + k.name])].forEach(([k, t]) => {
    h += `<fieldset><legend>${esc(t)}</legend>`;
    QS.q.forEach((q, i) => { if (q[0] != k) return;
      h += `<div class="qr" id="r${i}"><div>${i}. ${esc(q[1])}</div><div class="sc">` + [1, 2, 3, 4, 5].map(v => `<label><input type="radio" name="q${i}" value="${v}" aria-label="${v}"><span>${v}</span></label>`).join('') + '</div></div>'; });
    h += '</fieldset>'; });
  h += `<label class="f" style="margin-top:8px">Comments (optional)<textarea id="cm" rows="3" maxlength="1000"></textarea><div class="counter" id="cc">0 / 1000</div></label>
   <p class="note" style="margin-top:-8px">Comments are not included in any admin report. Please do not write your name or PRN.</p>
   <button class="btn pri" id="sub">Submit feedback</button><div id="m" class="err"></div></div>`;
  f.innerHTML = h; $('cm').oninput = () => { $('cc').textContent = $('cm').value.length + ' / 1000'; };
  f.onchange = e => { const n = QS.q.filter((_, i) => document.querySelector(`input[name=q${i}]:checked`)).length;
    $('pt').textContent = n + ' of ' + N + ' answered'; $('pb').style.width = n / N * 100 + '%';
    const r = e.target.closest && e.target.closest('.qr'); if (r) r.classList.remove('miss'); };
  $('sub').onclick = () => submit(c);
}
async function submit(c) {
  const ans = QS.q.map((_, i) => { const r = document.querySelector(`input[name=q${i}]:checked`); return r ? +r.value : 0; });
  const miss = ans.map((v, i) => v ? -1 : i).filter(i => i >= 0);
  document.querySelectorAll('.qr').forEach(r => r.classList.remove('miss'));
  if (miss.length) { miss.forEach(i => $('r' + i).classList.add('miss')); $('r' + miss[0]).scrollIntoView({ behavior: 'smooth', block: 'center' });
    $('m').textContent = miss.length + ' question' + (miss.length > 1 ? 's' : '') + ' still unanswered (highlighted).'; return; }
  $('sub').disabled = true; $('sub').textContent = 'Submitting\u2026';
  try { await api('/api/submit', { course: c.code, answers: ans, comment: $('cm').value }); }
  catch (e) {
    if (e.status == 401) { ME = null; NOTE = 'Your session expired. Please sign in again.'; return renderStudent(); }
    if (e.status == 409) { ME.done.push(c.code); CODE = ''; return renderStudent(); }
    $('sub').disabled = false; $('sub').textContent = 'Submit feedback'; $('m').textContent = e.message; return;
  }
  ME.done.push(c.code); CODE = ''; FLASH = 'Feedback for ' + c.title + ' submitted.'; renderStudent(); scrollTo({ top: 0, behavior: 'smooth' });
}

/* ---------- Admin ---------- */
const table = (T, label) => `<div class="scroll" tabindex="0" role="region" aria-label="${esc(label)}"><table>` + T.map((r, i) => '<tr>' + r.map(v => i ? `<td>${esc(v)}</td>` : `<th>${esc(v)}</th>`).join('') + '</tr>').join('') + '</table></div>';
function adminLogin(msg) {
  $('admin').innerHTML = `<div class="panel narrow"><h2>Admin sign in</h2>${msg ? `<div class="notice">${esc(msg)}</div>` : ''}<label class="f">Password<input id="pw" type="password" autocomplete="current-password"></label><button class="btn pri" id="go">Sign in</button><div id="e" class="err"></div></div>`;
  const go = async () => { const b = $('go'); b.disabled = true; b.textContent = 'Signing in\u2026'; try { await api('/api/admin/login', { password: $('pw').value }); renderAdmin(); } catch (e) { b.disabled = false; b.textContent = 'Sign in'; $('e').textContent = e.message; } };
  $('go').onclick = go; $('pw').onkeydown = e => { if (e.key === 'Enter') go(); };
}
// Builds the charts from the same tables that feed the CSV downloads. Plain HTML/CSS bars, no chart library.
const CATN = ['Regularity', 'Planning', 'Effectiveness', 'Assessment', 'Support'];
const bar = (pct, label) => `<div class="bt" role="img" aria-label="${esc(label)}"><i style="width:${Math.max(0, Math.min(100, +pct || 0))}%"></i></div>`;
function dash(d) {
  const P = d.P.slice(1), S = d.S.slice(1), sems = [...new Set(P.map(r => r[0]))];
  const roster = Object.values(Object.fromEntries(P.map(r => [r[0], r[4]]))).reduce((a, b) => a + b, 0);
  const possible = P.reduce((a, r) => a + r[4], 0), filled = P.reduce((a, r) => a + r[5], 0);
  const stats = [[roster, 'Students on roster'], [filled, `Feedback forms submitted of ${possible}`], [(possible ? filled / possible * 100 : 0).toFixed(1) + '%', 'Overall completion'], [d.closed ? 'Closed' : 'Open', 'Feedback window']]
    .map(([v, l]) => `<div class="stat"><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join('');
  const bars = sems.map(m => `<h3 class="sem">Semester ${esc(m)}</h3>` + P.filter(r => r[0] == m).map(r =>
    `<div class="br"><div class="bl"><b>${esc(r[2])}</b><span>${esc(r[1])} &middot; ${esc(r[3])}</span></div>${bar(r[7], r[7] + ' percent filled')}<div class="bv">${r[5]} of ${r[4]} <small>${esc(r[7])}%</small></div></div>`).join('')).join('');
  const cards = sems.map(m => `<h3 class="sem">Semester ${esc(m)}</h3><div class="rcs">` + S.filter(r => r[0] == m).map(r => {
    const head = `<div class="rt">${esc(r[2])}</div><div class="rs">${esc(r[1])} &middot; ${esc(r[3])}</div>`, n = `<div class="rs">${r[4]} response${r[4] == 1 ? '' : 's'}</div>`;
    if (!/^\d/.test(r[10])) return `<div class="rc off">${head}<div class="hid">${esc(r[5])}</div>${n}</div>`;
    return `<div class="rc">${head}<div class="big">${esc(r[10])}<small>%</small></div>${n}` +
      CATN.map((c, i) => `<div class="mb"><span>${c}</span>${bar(r[5 + i], c + ' ' + r[5 + i] + ' percent')}<span>${esc(r[5 + i])}</span></div>`).join('') + '</div>';
  }).join('') + '</div>').join('');
  const hasRatings = S.some(r => /^\d/.test(r[10]));
  const plot = (() => {
    if (!S.length) return '';
    const W = 720, L = 190, R = 70, T = 26, B = 24, rowH = 26, H = T + B + S.length * rowH, pw = W - L - R;
    const maxV = hasRatings ? 100 : Math.max(d.min * 2, ...S.map(r => +r[4] || 0), 10);
    const ticks = hasRatings ? [0, 25, 50, 75, 100] : [0, d.min, maxV];
    const grid = ticks.map(v => {
      const x = L + (v / maxV) * pw, dashAttr = !hasRatings && v === d.min ? ' stroke-dasharray="4 3" stroke="var(--o)"' : ' stroke="#eadfdf"';
      return `<line x1="${x}" y1="${T - 4}" x2="${x}" y2="${H - B}"${dashAttr} stroke-width="1"/><text x="${x}" y="${T - 9}" text-anchor="middle" font-size="11" fill="#6b5d5d">${esc(v)}${hasRatings ? '%' : ''}</text>`;
    }).join('');
    const rows = S.map((r, i) => {
      const y = T + i * rowH, val = hasRatings ? (/^\d/.test(r[10]) ? +r[10] : 0) : (+r[4] || 0);
      const bw = Math.max(0, Math.min(pw, (val / maxV) * pw));
      const lbl = `${r[1]} ${r[2]}`.slice(0, 26) + (`${r[1]} ${r[2]}`.length > 26 ? '\u2026' : '');
      const valTxt = hasRatings ? (/^\d/.test(r[10]) ? `${r[10]}% (${r[4]})` : `<${d.min} (${r[4]})`) : `${r[4]} resp`;
      const fill = hasRatings ? (/^\d/.test(r[10]) ? 'var(--m)' : '#d9cece') : (val >= d.min ? 'var(--m)' : 'var(--o)');
      return `<text x="${L - 8}" y="${y + 16}" text-anchor="end" font-size="11.5" fill="#2b1f1f">${esc(lbl)}</text>` +
        `<rect x="${L}" y="${y + 5}" width="${pw}" height="14" rx="4" fill="#efe6e6"/>` +
        `<rect x="${L}" y="${y + 5}" width="${bw}" height="14" rx="4" fill="${fill}"/>` +
        `<text x="${L + pw + 8}" y="${y + 16}" font-size="11.5" fill="#4a3d3d">${esc(valTxt)}</text>`;
    }).join('');
    const title = hasRatings ? 'Overall subject rating (%)' : `Responses collected (dashed line = ${d.min} minimum to publish)`;
    return `<div class="plot-wrap"><div class="plot-title">${esc(title)}</div><svg viewBox="0 0 ${W} ${H}" class="plot" role="img" aria-label="${esc(title)}">${grid}${rows}</svg></div>`;
  })();
  return { stats, bars, cards, plot };
}
async function renderAdmin(msg) {
  $('admin').innerHTML = '<div class="panel loading">Loading\u2026</div>';
  let d; try { d = await api('/api/admin/summary'); } catch (e) { return e.status == 401 ? adminLogin(msg) : ($('admin').innerHTML = `<div class="panel err">${esc(e.message)}</div>`); }
  const sems = [...new Set(d.P.slice(1).map(r => r[0]))];
  const csvBtns = (base, label) => `<p class="csv-row"><a class="btn pri" href="${base}" download>${esc(label)}</a> ` +
    sems.map(m => `<a class="btn" href="${base}?sem=${encodeURIComponent(m)}" download>Sem ${esc(m)} CSV</a>`).join(' ') + '</p>';
  $('admin').innerHTML = `<div class="who">Signed in as admin<a href="#" id="aout">Sign out</a></div>
   ${d.roster ? '' : '<div class="notice">No students have been loaded yet. Run <b>node import-roster.js roster.csv</b> on the server.</div>'}
   <div class="stats">${dash(d).stats}</div>
   <div class="panel"><h2>Feedback window <span>${d.closed ? 'Closed' : 'Open'}</span></h2>${d.closed
     ? '<p class="note">Submissions are closed and rating summaries are published below.</p>'
     : `<p class="note">Rating summaries stay hidden while the window is open, so that averages cannot be used to work out an individual rating. Close the window to stop submissions and publish results. This cannot be undone from this screen.</p><div id="cw"><button class="btn" id="cl">Close window and publish results</button></div>`}</div>
   <div class="panel"><h2>Reset a student access code</h2><div class="row2"><label class="f">PRN<input id="rp" maxlength="40" autocomplete="off"></label><button class="btn" id="rb">Reset code</button></div><div id="ro" role="alert"></div><p class="note">Use this when a student loses their code or is locked out. The old code stops working immediately. The new code is shown once.</p></div>
   <div class="panel"><h2>1. Participation <span>counts only</span></h2>${dash(d).bars}
    <details><summary>Show table</summary>${table(d.P, 'Participation table')}</details>${csvBtns('/api/admin/participation.csv', 'Download participation CSV (All)')}</div>
   <div class="panel"><h2>2. Subject ratings <span>minimum ${d.min} responses</span></h2>${dash(d).plot}${dash(d).cards}
    <details><summary>Show table</summary>${table(d.S, 'Rating summary table')}</details>${csvBtns('/api/admin/rating_summary.csv', 'Download rating summary CSV (All)')}
   <p class="note">Category % = mean score / 5 x 100. Overall = A 10% + B 25% + C 30% + D 25% + E 10%. Question 0 is excluded. No individual ratings or comments are exported.</p></div>
   <div class="panel"><h2>3. Students <span>${Math.max(0, (d.ST || []).length - 1)} on roster</span></h2>
    <label class="f" style="max-width:320px;margin-bottom:10px">Filter students<input id="sf" placeholder="Search by PRN, name, semester, or status" autocomplete="off"></label>
    <div id="stbl">${table(d.ST || [['PRN', 'Name', 'Semester', 'Submitted', 'Status']], 'Student list')}</div>
    ${csvBtns('/api/admin/students.csv', 'Download students CSV (All)')}</div>`;
  if ($('sf')) $('sf').oninput = () => {
    const q = $('sf').value.trim().toLowerCase(), rows = (d.ST || []).slice(1).filter(r => !q || r.some(v => String(v).toLowerCase().includes(q)));
    $('stbl').innerHTML = rows.length ? table([d.ST[0], ...rows], 'Student list') : '<p class="note">No matching students.</p>';
  };
  $('aout').onclick = async e => { e.preventDefault(); try { await api('/api/admin/logout', {}); } catch (x) {} renderAdmin(); };
  $('rb').onclick = async () => { const ro = $('ro'), prn = $('rp').value.trim(); if (!prn) { ro.innerHTML = '<span class="err">Enter a PRN.</span>'; return; }
    $('rb').disabled = true;
    try { const r = await api('/api/admin/reset-code', { prn }); ro.innerHTML = `<div class="notice">New access code for <b>${esc(r.prn)}</b> (shown once, share it privately):<br><span class="code">${esc(r.code)}</span></div>`; $('rp').value = ''; }
    catch (e) { if (e.status == 401) return renderAdmin('Your session expired. Please sign in again.'); ro.innerHTML = `<span class="err">${esc(e.message)}</span>`; }
    $('rb').disabled = false; };
  if ($('cl')) $('cl').onclick = () => { $('cw').innerHTML = '<span class="err">Close the window for all students?</span> <button class="btn pri" id="yes">Yes, close it</button> <button class="btn" id="no">Cancel</button>';
    $('no').onclick = () => renderAdmin();
    $('yes').onclick = async () => { try { await api('/api/admin/close', {}); } catch (e) {} renderAdmin(); }; };
}

(async () => {
  $('student').innerHTML = '<div class="panel loading">Loading\u2026</div>';
  try { QS = await (await fetch('questions.json')).json(); } catch (e) { $('student').innerHTML = '<div class="panel err">Could not load the form. Check your connection and refresh the page.</div>'; return; }
  try { ME = await api('/api/me'); } catch (e) {}
  renderStudent();
})();
