/* HamPrep — offline ham radio exam trainer.
 * Question pools: NCVEC public-domain pools (Technician 2026–2030, General 2023–2027, Extra 2024–2028).
 * Progress lives in localStorage (per browser). No network needed once cached.
 */
{
'use strict';

/* ---------- helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = x => Math.round((x || 0) * 100) + '%';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const L4 = 'ABCD';
const POOLS = [['tech', 'Technician'], ['general', 'General'], ['extra', 'Extra']];
const INSTALL_URL = 'https://bosesean.github.io/hamprep/'; // the installable (offline) copy on GitHub Pages
const main = $('#main');

const IC = {
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  next: '<path d="M9 5l7 7-7 7"/>',
  star: '<path d="M12 3.6l2.6 5.2 5.8.9-4.2 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.2-4.1 5.8-.9z"/>',
  flag: '<path d="M5 21V4h11l-2 4 2 4H5"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7"/>',
  cards: '<rect x="3" y="7" width="13" height="14" rx="2"/><path d="M8 3h11a2 2 0 0 1 2 2v12"/>',
  exam: '<path d="M9 3h6v3H9zM8 4.5H6a1 1 0 0 0-1 1V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V5.5a1 1 0 0 0-1-1h-2M9 13l2 2 4-4"/>',
  redo: '<path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4.5h4.5"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  play: '<path d="M7 5v14l12-7z"/>'
};
const ic = (n, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[n]}</svg>`;

const dkey = (d = new Date()) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const fmtClock = ms => { const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
const fmtDur = s => s >= 3600 ? Math.floor(s / 3600) + ' 小时 ' + Math.round(s % 3600 / 60) + ' 分' : s >= 60 ? Math.round(s / 60) + ' 分钟' : Math.round(s) + ' 秒';
const fmtDate = t => { const d = new Date(t); return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };

/* ---------- storage (falls back to memory if the browser blocks it) ---------- */
const store = (() => {
  const mem = {};
  let ok = false;
  try { localStorage.setItem('hp.t', '1'); localStorage.removeItem('hp.t'); ok = true; } catch (e) { /* blocked */ }
  return {
    ok, fail: false,
    get(k) { try { const v = ok ? localStorage.getItem(k) : mem[k]; return v == null ? null : JSON.parse(v); } catch (e) { return null; } },
    set(k, v) { const s = JSON.stringify(v); mem[k] = s; if (!ok) return; try { localStorage.setItem(k, s); } catch (e) { this.fail = true; } },
    del(k) { delete mem[k]; try { if (ok) localStorage.removeItem(k); } catch (e) { /* ignore */ } }
  };
})();

const cfg = Object.assign({ pool: 'tech', shuffle: true, auto: true, order: 'random', fs: 1 }, store.get('hp.cfg') || {});
const saveCfg = () => store.set('hp.cfg', cfg);
const applyFs = () => document.documentElement.style.setProperty('--fs', cfg.fs);

/* ---------- pool data ---------- */
const DATA = {};
function prep(p) {
  p.byId = {}; p.byGroup = {}; p.bySub = {}; p.order = [];
  for (const s of p.subs) { p.bySub[s.id] = []; for (const g of s.groups) { p.byGroup[g] = []; p.order.push(g); } }
  p.qs.forEach((q, i) => {
    q.i = i; q.g = q.id.slice(0, 3); q.s = q.id.slice(0, 2);
    p.byId[q.id] = q; p.byGroup[q.g].push(q); p.bySub[q.s].push(q);
  });
  p.sub = {}; for (const s of p.subs) p.sub[s.id] = s;
  return p;
}
async function loadPool(k) {
  if (DATA[k]) return DATA[k];
  let p = window.HAMPREP_DATA && window.HAMPREP_DATA[k];
  if (!p) {
    const r = await fetch('data/' + k + '.json');
    if (!r.ok) throw new Error('data/' + k + '.json → HTTP ' + r.status);
    p = await r.json();
  }
  return (DATA[k] = prep(p));
}
const figSrc = f => (window.HAMPREP_FIGS && window.HAMPREP_FIGS[f]) || ('fig/' + f + '.png');

/* ---------- learner state ---------- */
const blank = () => ({ v: 1, tick: 0, qs: {}, days: {}, exams: [], snaps: [], log: [] });
const STATES = {};
const stateOf = k => STATES[k] || (STATES[k] = Object.assign(blank(), store.get('hp.s.' + k) || {}));
let cur = { key: null, P: null, S: null };
const save = () => store.set('hp.s.' + cur.key, cur.S);
const NOQ = Object.freeze({ n: 0, c: 0, h: '', b: 0, d: 0, t: 0, m: 0 });
const qst = id => cur.S.qs[id] || NOQ;
const qmut = id => cur.S.qs[id] || (cur.S.qs[id] = { n: 0, c: 0, h: '', b: 0, d: 0, t: 0, m: 0 });

/* Chance of answering a question right next time, from its last 8 results.
   Starts at 0.25 (blind guess); a right answer closes 60% of the gap to 1, a wrong one keeps 30%. */
function pOf(h) { let p = 0.25; for (const ch of h) p = ch === '1' ? p + (1 - p) * 0.6 : p * 0.3; return p; }
const MASTER = 0.85;

/* Exam = one random question from every group, so a group's chance is the mean of its questions.
   Pass probability = P(sum of independent Bernoulli(group chance) >= pass mark). */
function metrics() {
  const P = cur.P, S = cur.S, pq = {}, pg = {}, perSub = {};
  let seen = 0, mastered = 0, missed = 0, marked = 0;
  for (const q of P.qs) {
    const st = S.qs[q.id];
    const p = st && st.n ? pOf(st.h) : 0.25;
    pq[q.id] = p;
    if (st && st.n) { seen++; if (p >= MASTER) mastered++; if (st.h.slice(-1) === '0') missed++; }
    if (st && st.m) marked++;
  }
  for (const g of P.order) { const a = P.byGroup[g]; pg[g] = a.reduce((s, q) => s + pq[q.id], 0) / a.length; }
  for (const s of P.subs) {
    const list = P.bySub[s.id];
    let sn = 0, ms = 0, n = 0, c = 0;
    for (const q of list) { const st = S.qs[q.id]; if (st && st.n) { sn++; n += st.n; c += st.c; if (pq[q.id] >= MASTER) ms++; } }
    perSub[s.id] = { exp: s.groups.reduce((a, g) => a + pg[g], 0), k: s.groups.length, n: list.length, seen: sn, mastered: ms, att: n, cor: c };
  }
  let dist = [1];
  for (const g of P.order) {
    const p = pg[g], nd = new Array(dist.length + 1).fill(0);
    for (let k = 0; k < dist.length; k++) { nd[k] += dist[k] * (1 - p); nd[k + 1] += dist[k] * p; }
    dist = nd;
  }
  let apt = 0; for (let k = P.pass; k < dist.length; k++) apt += dist[k];
  const exp = P.order.reduce((a, g) => a + pg[g], 0);
  return { apt: Math.min(1, apt), exp, pq, pg, perSub, seen, mastered, missed, marked, total: P.qs.length };
}

/* Spacing is counted in answers ("ticks"), not clock time: a miss comes back 3–5 answers later,
   each right answer pushes the next showing further out. */
const IV = [0, 12, 40, 120, 300, 700, 1500];
function record(id, ok, mode, ms) {
  const S = cur.S, st = qmut(id), first = !st.n;
  S.tick++; st.n++; if (ok) st.c++;
  st.h = (st.h + (ok ? '1' : '0')).slice(-8); st.t = Date.now();
  if (ok) { st.b = first ? 2 : Math.min(st.b + 1, 6); st.d = S.tick + IV[st.b]; }
  else { st.b = 0; st.d = S.tick + 3 + Math.floor(Math.random() * 3); }
  const sec = Math.max(1, Math.min(90, Math.round((ms || 0) / 1000)));
  const k = dkey(), d = S.days[k] || (S.days[k] = [0, 0, 0]);
  d[0]++; if (ok) d[1]++; d[2] += sec;
  S.log.push([Math.round(Date.now() / 1000), id, ok ? 1 : 0, mode, sec]);
  if (S.log.length > 6000) S.log.splice(0, 1000);
  if (S.tick % 10 === 0) snap();
}
function snap() {
  const m = metrics(), S = cur.S;
  const last = S.snaps[S.snaps.length - 1];
  if (last && last[4] === S.tick) return;
  S.snaps.push([Math.round(Date.now() / 1000), Math.round(m.apt * 1000), m.seen, Math.round(m.exp * 10), S.tick]);
  if (S.snaps.length > 400) S.snaps = S.snaps.filter((x, i) => i % 2 === 0 || i > 300);
}

function pickNext(list, lastId) {
  const S = cur.S, t = S.tick, fresh = [];
  let due = null, dueK = Infinity, ahead = null, aheadK = Infinity;
  for (const q of list) {
    if (q.id === lastId && list.length > 1) continue;
    const st = S.qs[q.id];
    if (!st || !st.n) { fresh.push(q); continue; }
    if (st.d <= t) { const k = st.d * 10 + st.b; if (k < dueK) { dueK = k; due = q; } }
    else { const k = st.d + st.b * 5; if (k < aheadK) { aheadK = k; ahead = q; } }
  }
  if (due) return due;
  if (fresh.length) return cfg.order === 'seq' ? fresh[0] : fresh[Math.floor(Math.random() * fresh.length)];
  return ahead || list[0];
}

/* "All these choices are correct" style answers keep their slot when shuffling. */
const ANCHOR = /^(all these (choices|answers) are correct|none of these choices is correct)/i;
function makePerm(q) {
  const idx = [0, 1, 2, 3];
  if (!cfg.shuffle) return idx;
  const free = idx.filter(i => !ANCHOR.test(q.a[i]));
  for (let i = free.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [free[i], free[j]] = [free[j], free[i]]; }
  let k = 0;
  return idx.map(i => ANCHOR.test(q.a[i]) ? i : free[k++]);
}

/* ---------- small UI pieces ---------- */
function toast(msg) {
  const t = document.createElement('div');
  t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = msg;
  document.body.append(t);
  setTimeout(() => t.remove(), 1800);
}
function dialog(title, html, actions) {
  const d = document.createElement('div');
  d.className = 'dlg';
  d.innerHTML = `<div class="box" role="dialog" aria-modal="true" aria-label="${esc(title)}"><h3>${esc(title)}</h3><div>${html}</div><div class="acts">${actions.map((a, i) => `<button class="btn ${a.cls || ''}" data-i="${i}">${esc(a.label)}</button>`).join('')}</div></div>`;
  d.addEventListener('click', e => {
    const b = e.target.closest('button[data-i]');
    if (b) { const a = actions[+b.dataset.i]; if (!(a.fn && a.fn(d) === true)) d.remove(); }
    else if (e.target === d) d.remove();
  });
  document.body.append(d);
  const f = d.querySelector('.btn.pri') || d.querySelector('.btn');
  if (f) f.focus();
  return d;
}
function copyText(txt, area) {
  const fallback = () => {
    if (area) { area.focus(); area.select(); try { if (document.execCommand('copy')) return toast('已复制'); } catch (e) { /* ignore */ } }
    toast('已全选，请手动复制');
  };
  try { navigator.clipboard.writeText(txt).then(() => toast('已复制'), fallback); } catch (e) { fallback(); }
}
const dots = h => `<span class="dots" aria-label="最近 ${Math.min(5, h.length)} 次作答">${[...h.slice(-5).padStart(5, ' ')].map(c => `<i class="${c === '1' ? 'o' : c === '0' ? 'x' : ''}"></i>`).join('')}</span>`;
function starBtn(id) {
  const on = !!qst(id).m;
  return `<button class="ib sm star ${on ? 'on' : ''}" data-act="star" data-id="${id}" aria-pressed="${on}" aria-label="${on ? '取消收藏' : '收藏'}">${ic('star', on ? 'fill' : '')}</button>`;
}
const figHtml = f => `<button class="fig" data-act="zoom" data-f="${esc(f)}" aria-label="放大 Figure ${esc(f.toUpperCase())}"><img src="${esc(figSrc(f))}" alt="Figure ${esc(f.toUpperCase())}">Figure ${esc(f.toUpperCase())} · 点按放大</button>`;
function openZoom(f) {
  const z = document.createElement('div');
  z.className = 'zoom';
  z.innerHTML = `<div class="zbar"><span>Figure ${esc(f.toUpperCase())}</span><button class="btn sm" data-z="big">放大</button><button class="ib" data-z="x" aria-label="关闭">${ic('x')}</button></div><div class="zimg"><img src="${esc(figSrc(f))}" alt="Figure ${esc(f.toUpperCase())}"></div>`;
  z.addEventListener('click', e => {
    const b = e.target.closest('[data-z]');
    if (!b) return;
    if (b.dataset.z === 'x') z.remove();
    else { z.classList.toggle('big'); b.textContent = z.classList.contains('big') ? '适应宽度' : '放大'; }
  });
  document.body.append(z);
}
function ansList(q, perm, st) {
  return `<ol class="ans ${st.done ? 'done' : ''}">${perm.map((oi, pos) => {
    let c = '';
    if (st.done) { if (oi === q.c) c = 'ok'; else if (pos === st.pick) c = 'bad'; }
    else if (st.sel === pos) c = 'sel';
    return `<li><button data-act="ans" data-pos="${pos}" class="${c}" ${st.done ? 'disabled' : ''}><span class="L">${L4[pos]}</span><span class="tx">${esc(q.a[oi])}</span></button></li>`;
  }).join('')}</ol>`;
}
const xpText = q => q.x.split('\n').map(t => `<p>${esc(t)}</p>`).join('');
const xpBox = q => q.x ? `<div class="xp"><div class="xh">讲解</div>${xpText(q)}</div>` : '';
const xpFold = q => q.x ? `<details class="xpd"><summary data-act="xpt">讲解</summary><div class="xb">${xpText(q)}</div></details>` : '';
const topBar = (title, back) => `<div class="band"><div class="wrap tb">${back ? `<button class="ib" data-act="${back}" aria-label="返回">${ic('back')}</button>` : ''}<h1>${esc(title)}</h1></div></div>`;

/* S-meter style gauge */
function gauge(v) {
  const R = 112, cx = 130, cy = 128, a = Math.PI * (1 - Math.max(0, Math.min(1, v)));
  const x = cx + R * Math.cos(a), y = cy - R * Math.sin(a);
  let ticks = '';
  for (let i = 0; i <= 20; i++) {
    const t = Math.PI * (1 - i / 20), big = i % 5 === 0, r1 = R - 16, r2 = R - (big ? 28 : 22);
    ticks += `<line class="tk" x1="${(cx + r1 * Math.cos(t)).toFixed(1)}" y1="${(cy - r1 * Math.sin(t)).toFixed(1)}" x2="${(cx + r2 * Math.cos(t)).toFixed(1)}" y2="${(cy - r2 * Math.sin(t)).toFixed(1)}" stroke-width="${big ? 2 : 1.2}"/>`;
  }
  const arc = v > 0.004 ? `<path class="va" d="M${cx - R} ${cy} A${R} ${R} 0 0 1 ${x.toFixed(1)} ${y.toFixed(1)}" fill="none" stroke-width="14" stroke-linecap="round"/>` : '';
  return `<svg class="gauge" viewBox="0 0 260 142" role="img" aria-label="通过率预测 ${pct(v)}">
    <path class="tr" d="M${cx - R} ${cy} A${R} ${R} 0 0 1 ${cx + R} ${cy}" fill="none" stroke-width="14" stroke-linecap="round"/>${arc}${ticks}
    <text class="gl" x="${cx - R + 42}" y="${cy + 4}" text-anchor="middle">0</text><text class="gl" x="${cx}" y="${cy - R + 44}" text-anchor="middle">50</text><text class="gl" x="${cx + R - 42}" y="${cy + 4}" text-anchor="middle">100</text>
    <text class="gv" x="${cx}" y="${cy - 8}" text-anchor="middle">${Math.round(v * 100)}<tspan font-size="30">%</tspan></text></svg>`;
}

/* ---------- routing ---------- */
let view = 'home';
const SESSION_VIEWS = ['study', 'flash', 'exam', 'result'];
function go(v) { if (location.hash !== '#' + v) location.hash = v; else route(); }
function route() {
  clearTimeout(autoT);
  const v = (location.hash || '#home').slice(1);
  const was = view;
  view = VIEWS[v] ? v : 'home';
  if (was !== view && (was === 'study' || was === 'flash') && !SESSION_VIEWS.includes(view)) endSess();
  document.body.classList.toggle('sess', SESSION_VIEWS.includes(view));
  document.querySelectorAll('nav.tabs button').forEach(b => { if (b.dataset.v === view) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  VIEWS[view]();
  if (was !== view) window.scrollTo(0, 0);
}

/* ---------- home ---------- */
const openSubs = new Set();
let summary = null;
function renderHome() {
  const P = cur.P, S = cur.S, m = metrics(), td = S.days[dkey()] || [0, 0, 0];
  const ex = exam && exam.key === cur.key ? exam : null;
  main.innerHTML = `
  <div class="band"><div class="wrap">
    <div class="tb"><h1 class="logo">HamPrep</h1><span id="offpill"></span></div>
    <div class="seg" role="group" aria-label="选择题库">${POOLS.map(([k, n]) => `<button data-act="pool" data-k="${k}" aria-pressed="${k === cur.key}">${n}</button>`).join('')}</div>
    <div class="hero">
      ${gauge(m.apt)}
      <div class="glab">通过率预测</div>
      <div class="exp">预计得分 <b>${m.exp.toFixed(1)}</b> / ${P.examSize} · 及格 ${P.pass}</div>
      ${m.seen && m.seen < m.total * 0.7 ? `<div class="why">没见过的 ${m.total - m.seen} 题按瞎猜 25% 估算，覆盖更多题通过率才会上来</div>` : ''}
    </div>
    <div class="kpis">
      <div class="kpi"><b>${pct(m.seen / m.total)}</b><span>已见 ${m.seen}/${m.total}</span></div>
      <div class="kpi"><b>${pct(m.mastered / m.total)}</b><span>已掌握 ${m.mastered}</span></div>
      <div class="kpi"><b>${td[0]}</b><span>今日 · ${Math.round(td[2] / 60)} 分钟</span></div>
    </div>
    <button class="cta" data-act="study">${m.seen ? '继续学习' : '开始学习'} ${ic('next')}</button>
  </div></div>
  <div class="wrap">
    ${summary ? `<div class="banner"><span>刚才 <b>${summary.n}</b> 题，答对 <b>${summary.ok}</b>（${pct(summary.ok / summary.n)}）· 通过率 ${pct(summary.a0)} → <b>${pct(summary.a1)}</b></span><button class="ib sm" data-act="dismiss" aria-label="关闭">${ic('x')}</button></div>` : ''}
    ${ex ? `<button class="banner act" data-act="resume">${ic('exam')}<span>还有一场没交卷的模拟考试（已答 ${ex.ans.filter(a => a != null).length}/${ex.ids.length}），继续</span>${ic('next')}</button>` : ''}
    ${!store.ok ? `<div class="banner"><span>这个浏览器不允许保存数据：进度只在本次打开期间有效，关掉就没了。</span></div>` : ''}
    <div class="modes">
      <button class="mode" data-act="flash">${ic('cards')}<span><b>闪卡</b><small>看题想答案，自评</small></span></button>
      <button class="mode" data-act="exam">${ic('exam')}<span><b>模拟考试</b><small>${P.examSize} 题 · 及格 ${P.pass}</small></span></button>
      <button class="mode" data-act="missed">${ic('redo')}<span><b>错题复习</b><small>${m.missed} 题</small></span></button>
      <button class="mode" data-act="marked">${ic('star')}<span><b>收藏</b><small>${m.marked} 题</small></span></button>
    </div>
    <h2>分项进度</h2>
    <p class="note">百分比是这一部分考题的预计答对率。点开可以按组练习。</p>
    ${P.subs.map(s => subRow(s, m)).join('')}
    <p class="foot">${esc(P.source)} · ${P.qs.length} 题 · 适用于 ${esc(P.valid[0])} 至 ${esc(P.valid[1])} 的考试。题目为 NCVEC 公有领域题库。</p>
  </div>`;
  paintOff();
}
function subRow(s, m) {
  const ps = m.perSub[s.id], open = openSubs.has(s.id), P = cur.P;
  return `<div class="sub">
    <button class="srow" data-act="subx" data-id="${s.id}" aria-expanded="${open}">
      <b class="sid">${s.id}</b>
      <span class="stt">${esc(s.title)}<small>${ps.k} 道考题 · 已见 ${ps.seen}/${ps.n}</small><span class="bar"><i style="width:${(ps.exp / ps.k * 100).toFixed(1)}%"></i></span></span>
      <span class="pct">${pct(ps.exp / ps.k)}</span>
    </button>
    ${open ? `<div class="groups">${s.groups.map(g => `<div class="grow"><p><b>${g}</b> ${esc(P.groups[g])}<span class="bar"><i style="width:${(m.pg[g] * 100).toFixed(1)}%"></i></span></p><button class="chip" data-act="grp" data-id="${g}">练 ${pct(m.pg[g])}</button></div>`).join('')}
      <div class="gacts"><button class="btn sm pri" data-act="subst" data-id="${s.id}">${ic('play')} 学习整个 ${s.id}</button><button class="btn sm" data-act="subfl" data-id="${s.id}">${ic('cards')} 闪卡</button></div></div>` : ''}
  </div>`;
}

/* ---------- study / flashcards ---------- */
let sess = null, autoT = 0;
function scopeList(sc) {
  const P = cur.P;
  switch (sc.type) {
    case 'sub': return P.bySub[sc.id] || [];
    case 'group': return P.byGroup[sc.id] || [];
    case 'missed': return P.qs.filter(q => qst(q.id).h.slice(-1) === '0');
    case 'marked': return P.qs.filter(q => qst(q.id).m);
    case 'ids': return sc.ids.map(id => P.byId[id]).filter(Boolean);
    default: return P.qs;
  }
}
function scopeTitle(sc) {
  const P = cur.P;
  switch (sc.type) {
    case 'sub': return sc.id + ' · ' + P.sub[sc.id].title;
    case 'group': return sc.id + ' 组';
    case 'missed': return '错题复习';
    case 'marked': return '收藏的题';
    case 'ids': return sc.title || '自选题目';
    default: return '智能学习 · ' + P.name;
  }
}
function startSess(mode, sc = { type: 'all' }) {
  const list = scopeList(sc);
  if (!list.length) return toast(sc.type === 'marked' ? '还没有收藏的题' : sc.type === 'missed' ? '目前没有错题' : '这个范围没有题目');
  sess = { mode, sc, list, title: (mode === 'flash' ? '闪卡 · ' : '') + scopeTitle(sc), n: 0, ok: 0, apt0: metrics().apt, key: cur.key, q: null };
  nextQ();
  go(mode);
}
function nextQ() {
  const q = pickNext(sess.list, sess.q && sess.q.id);
  Object.assign(sess, { q, perm: makePerm(q), done: false, pick: null, okNow: false, rev: false, t0: Date.now() });
}
function endSess() {
  if (sess && sess.n && sess.key === cur.key) {
    snap(); save();
    summary = { n: sess.n, ok: sess.ok, a0: sess.apt0, a1: metrics().apt };
  }
  sess = null;
}
function sessBar() {
  const m = metrics();
  const scoped = sess.sc.type !== 'all';
  const got = scoped ? sess.list.filter(q => qst(q.id).h.slice(-1) === '1').length : 0;
  return `<div class="band"><div class="wrap tb"><button class="ib" data-act="exit" aria-label="结束">${ic('x')}</button><h1>${esc(sess.title)}</h1><span class="sc" aria-label="本轮答对/作答"><span class="o">${sess.ok}</span>/${sess.n}</span></div>
    <div class="wrap sub2"><span>通过率 <b>${pct(m.apt)}</b></span><span>已见 <b>${m.seen}/${m.total}</b></span>${scoped ? `<span>本范围最近答对 <b>${got}/${sess.list.length}</b></span>` : ''}</div>
    <div class="prog"><i style="width:${(m.seen / m.total * 100).toFixed(1)}%"></i></div></div>`;
}
function qMeta(q) {
  const st = qst(q.id);
  return `<div class="qmeta"><span class="qid">${q.id}</span><span class="gt">${esc(cur.P.groups[q.g])}</span>${dots(st.h)}${starBtn(q.id)}</div>`;
}
function renderStudy() {
  if (!sess || sess.mode !== 'study' || sess.key !== cur.key) return startSess('study');
  const q = sess.q, st = qst(q.id);
  const after = sess.done
    ? `<div class="fb ${sess.okNow ? 'ok' : 'bad'}" role="status">${ic(sess.okNow ? 'check' : 'x')}${sess.okNow ? '回答正确' : (sess.pick == null ? '正确答案是 ' : '答错了 · 正确答案是 ') + L4[sess.perm.indexOf(q.c)]}</div>
       ${xpBox(q)}
       <p class="hist">这道题累计答过 ${st.n} 次，答对 ${st.c} 次</p>
       <button class="btn pri wide" data-act="next">下一题 ${ic('next')}</button>`
    : `<div class="row2"><button class="btn" data-act="idk">不知道，看答案</button><span class="hint">键盘：A–D 或 1–4 作答，Enter 下一题，S 收藏</span></div>`;
  main.innerHTML = sessBar() + `<div class="wrap"><section>${qMeta(q)}<p class="qt">${esc(q.q)}</p>${q.f ? figHtml(q.f) : ''}${ansList(q, sess.perm, sess)}${after}</section></div>`;
}
function answer(pos) {
  if (!sess || sess.done || view !== 'study') return;
  const q = sess.q, ok = pos != null && sess.perm[pos] === q.c;
  Object.assign(sess, { done: true, pick: pos, okNow: ok });
  sess.n++; if (ok) sess.ok++;
  record(q.id, ok, 's', Date.now() - sess.t0);
  save();
  renderStudy();
  clearTimeout(autoT);
  if (ok && cfg.auto) autoT = setTimeout(() => { if (view === 'study' && sess && sess.done) goNext(); }, 900);
  else { const f = $('.fb'); if (f && f.scrollIntoView) f.scrollIntoView({ block: 'nearest' }); }
}
function goNext() {
  clearTimeout(autoT);
  if (!sess) return;
  nextQ();
  VIEWS[view]();
  window.scrollTo(0, 0);
}
function renderFlash() {
  if (!sess || sess.mode !== 'flash' || sess.key !== cur.key) return startSess('flash');
  const q = sess.q;
  main.innerHTML = sessBar() + `<div class="wrap"><section>${qMeta(q)}<p class="qt">${esc(q.q)}</p>${q.f ? figHtml(q.f) : ''}
    ${sess.rev
      ? ansList(q, sess.perm, { done: true, pick: null }) + xpBox(q) + `<div class="fl2"><button class="btn bad" data-act="fno">${ic('x')} 没想起来</button><button class="btn pri" data-act="fyes">${ic('check')} 我会</button></div><p class="hint">键盘：1 / ← 没想起来，2 / → 我会</p>`
      : `<p class="note">先在心里回答，再翻开看。</p><button class="btn pri wide reveal" data-act="reveal">显示答案</button><p class="hint">键盘：空格 显示答案</p>`}
  </section></div>`;
}
function flashGrade(ok) {
  if (!sess || !sess.rev || view !== 'flash') return;
  sess.n++; if (ok) sess.ok++;
  record(sess.q.id, ok, 'f', Date.now() - sess.t0);
  save();
  goNext();
}

/* ---------- practice exam ---------- */
let exam = store.get('hp.exam');
const saveExam = () => exam ? store.set('hp.exam', exam) : store.del('hp.exam');
let resIdx = null, timer = 0;
function startExam() {
  const P = cur.P;
  const ids = P.order.map(g => { const a = P.byGroup[g]; return a[Math.floor(Math.random() * a.length)].id; });
  exam = { key: cur.key, ids, perms: ids.map(id => makePerm(P.byId[id])), ans: ids.map(() => null), fl: ids.map(() => 0), t0: Date.now(), i: 0 };
  saveExam();
  go('exam');
}
function renderExam() {
  if (!exam || exam.key !== cur.key || !cur.P.byId[exam.ids[0]]) { exam = exam && exam.key === cur.key ? null : exam; saveExam(); return go('home'); }
  const P = cur.P, i = exam.i, q = P.byId[exam.ids[i]], n = exam.ids.length, done = exam.ans.filter(a => a != null).length;
  main.innerHTML = `<div class="band"><div class="wrap tb"><button class="ib" data-act="home" aria-label="暂时离开（进度会保存）">${ic('x')}</button><h1>模拟考试</h1><span class="timer" id="etimer">${fmtClock(Date.now() - exam.t0)}</span><button class="btn sm on" data-act="submit">交卷</button></div>
    <div class="wrap sub2"><span>${esc(P.name)} · ${n} 题 · 及格 ${P.pass}</span><span>已答 <b>${done}/${n}</b></span></div></div>
  <div class="wrap">
    <div class="enav" id="enav">${exam.ids.map((id, k) => `<button data-act="ego" data-i="${k}" class="${exam.ans[k] != null ? 'a' : ''} ${k === i ? 'c' : ''} ${exam.fl[k] ? 'f' : ''}" aria-label="第 ${k + 1} 题">${k + 1}</button>`).join('')}</div>
    <section>
      <div class="qmeta"><span class="qno">第 ${i + 1} / ${n} 题</span><span class="gt">${q.g}</span><span></span><button class="ib sm ${exam.fl[i] ? 'on' : ''}" data-act="eflag" aria-pressed="${!!exam.fl[i]}" aria-label="标记这题，稍后检查">${ic('flag', exam.fl[i] ? 'fill' : '')}</button></div>
      <p class="qt">${esc(q.q)}</p>${q.f ? figHtml(q.f) : ''}
      ${ansList(q, exam.perms[i], { sel: exam.ans[i] })}
      <div class="enext"><button class="btn" data-act="eprev" ${i === 0 ? 'disabled' : ''}>${ic('back')} 上一题</button><button class="btn pri" data-act="enext">${i === n - 1 ? '检查并交卷' : '下一题'} ${ic('next')}</button></div>
      <p class="hint">键盘：A–D 选择，← → 翻题，F 标记</p>
    </section>
  </div>`;
  const c = $('#enav .c');
  if (c) { const nav = $('#enav'); nav.scrollLeft = c.offsetLeft - nav.clientWidth / 2 + c.clientWidth / 2; }
  clearInterval(timer);
  timer = setInterval(() => { const el = $('#etimer'); if (!el || !exam || view !== 'exam') return clearInterval(timer); el.textContent = fmtClock(Date.now() - exam.t0); }, 1000);
}
function selExam(pos) {
  if (!exam || view !== 'exam') return;
  const first = exam.ans[exam.i] == null;
  exam.ans[exam.i] = pos;
  saveExam();
  renderExam();
  if (first && exam.i < exam.ids.length - 1) setTimeout(() => { if (view === 'exam' && exam) { exam.i++; saveExam(); renderExam(); } }, 280);
}
function askSubmit() {
  if (!exam) return;
  const left = exam.ans.filter(a => a == null).length, fl = exam.fl.filter(Boolean).length;
  dialog('交卷？', `<p>${left ? `还有 <b>${left}</b> 题没作答，未答按错误计。` : '所有题目都已作答。'}${fl ? ` 你标记了 ${fl} 题待检查。` : ''}</p>`,
    [{ label: '继续检查' }, { label: '交卷', cls: 'pri', fn: () => { gradeExam(); } }]);
}
function gradeExam() {
  const P = cur.P, secs = Math.round((Date.now() - exam.t0) / 1000);
  const answered = exam.ans.filter(a => a != null).length || 1;
  const per = Math.min(90, secs / answered) * 1000;
  let s = 0; const subs = {}, ans = [];
  exam.ids.forEach((id, k) => {
    const q = P.byId[id], pos = exam.ans[k], oi = pos == null ? -1 : exam.perms[k][pos], ok = oi === q.c;
    if (ok) s++;
    ans.push(oi);
    const b = subs[q.s] || (subs[q.s] = [0, 0]); b[1]++; if (ok) b[0]++;
    if (pos != null) record(id, ok, 'e', per);
  });
  cur.S.exams.push({ t: exam.t0, d: secs, s, n: exam.ids.length, ids: exam.ids, ans, subs });
  if (cur.S.exams.length > 100) cur.S.exams.shift();
  snap(); save();
  exam = null; saveExam();
  resIdx = null;
  go('result');
}
function renderResult() {
  const P = cur.P, list = cur.S.exams, ex = list[resIdx == null ? list.length - 1 : resIdx];
  if (!ex) return go('home');
  const pass = ex.s >= P.pass;
  const wrong = ex.ids.map((id, k) => ({ q: P.byId[id], oi: ex.ans[k] })).filter(w => w.q && w.oi !== w.q.c);
  main.innerHTML = `<div class="band"><div class="wrap tb"><button class="ib" data-act="${resIdx == null ? 'home' : 'tostats'}" aria-label="关闭">${ic('x')}</button><h1>考试结果 · ${esc(P.name)}</h1></div>
    <div class="wrap res"><div class="big ${pass ? '' : 'f'}">${pass ? '通过' : '未通过'}</div><div class="score"><b>${ex.s}</b> / ${ex.n}</div><p>及格线 ${P.pass} · 用时 ${fmtDur(ex.d)} · ${fmtDate(ex.t)}</p></div></div>
  <div class="wrap">
    <div class="row2">${wrong.length ? `<button class="btn pri" data-act="exwrong">${ic('redo')} 练 ${wrong.length} 道错题</button>` : ''}<button class="btn" data-act="newexam">${ic('exam')} 再考一次</button></div>
    <h2>各部分得分</h2>
    ${P.subs.map(s => { const b = ex.subs[s.id] || [0, 0]; return `<div class="rsub"><b class="sid">${s.id}</b><span>${esc(s.title)}<span class="bar"><i style="width:${b[1] ? (b[0] / b[1] * 100).toFixed(1) : 0}%"></i></span></span><span class="pct sm">${b[0]}/${b[1]}</span></div>`; }).join('')}
    <h2>错题 ${wrong.length}</h2>
    ${wrong.length ? wrong.map(w => `<article class="bq"><div class="qmeta"><span class="qid">${w.q.id}</span><span class="gt"></span><span></span>${starBtn(w.q.id)}</div><p class="bqt">${esc(w.q.q)}</p>${w.q.f ? `<button class="figt" data-act="zoom" data-f="${esc(w.q.f)}">查看 Figure ${esc(w.q.f.toUpperCase())}</button>` : ''}
      <ol class="opts">${w.q.a.map((a, i) => `<li class="${i === w.q.c ? 'ok' : ''}" ${i === w.oi ? 'style="background:var(--badbg)"' : ''}><b>${L4[i]}</b><span>${esc(a)}${i === w.oi ? ' <small>（你的答案）</small>' : ''}</span></li>`).join('')}</ol>${w.oi < 0 ? '<p class="hist">未作答</p>' : ''}${xpBox(w.q)}</article>`).join('') : '<p class="empty">全对，漂亮。</p>'}
  </div>`;
}

/* ---------- browse ---------- */
const br = { q: '', f: 'all', sub: '', show: true, lim: 40 };
let brT = 0;
function renderBrowse() {
  const P = cur.P;
  main.innerHTML = topBar('题库 · ' + P.name) + `<div class="wrap">
    <div class="sbox">${ic('search')}<input id="bq" class="search" type="search" enterkeyhint="search" placeholder="搜题号或关键词，如 T5A、ohm" value="${esc(br.q)}" autocomplete="off" aria-label="搜索题目"></div>
    <div class="chips" role="group" aria-label="筛选">${[['all', '全部'], ['new', '没见过'], ['miss', '错题'], ['weak', '未掌握'], ['mast', '已掌握'], ['mark', '收藏']].map(([k, l]) => `<button class="chip" data-act="bf" data-k="${k}" aria-pressed="${br.f === k}">${l}</button>`).join('')}</div>
    <div class="brow"><select id="bsub" class="sel" aria-label="按部分筛选"><option value="">全部 ${P.subs.length} 个部分</option>${P.subs.map(s => `<option value="${s.id}" ${br.sub === s.id ? 'selected' : ''}>${s.id} · ${esc(s.title)}</option>`).join('')}</select>
      <label class="tg"><input type="checkbox" class="sw" id="bshow" ${br.show ? 'checked' : ''}> 显示答案</label></div>
    <div id="bhead" class="bhead"></div>
    <div id="blist" class="${br.show ? '' : 'hide'}"></div>
  </div>`;
  drawBrowse();
}
function browseItems() {
  const P = cur.P, terms = br.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return P.qs.filter(q => {
    if (br.sub && q.s !== br.sub) return false;
    const st = qst(q.id), p = st.n ? pOf(st.h) : 0;
    if (br.f === 'new' && st.n) return false;
    if (br.f === 'miss' && st.h.slice(-1) !== '0') return false;
    if (br.f === 'mark' && !st.m) return false;
    if (br.f === 'weak' && p >= MASTER) return false;
    if (br.f === 'mast' && p < MASTER) return false;
    if (!terms.length) return true;
    const hay = (q.id + ' ' + q.q + ' ' + q.a.join(' ')).toLowerCase();
    return terms.every(t => hay.includes(t));
  });
}
function drawBrowse() {
  const items = browseItems(), shown = items.slice(0, br.lim);
  $('#bhead').innerHTML = `<span>${items.length} 题</span>${items.length ? `<button class="btn sm pri" data-act="bstudy">${ic('play')} 练习这 ${items.length} 题</button>` : ''}`;
  $('#blist').innerHTML = (items.length ? shown.map(bItem).join('') : '<p class="empty">没有符合条件的题目</p>')
    + (items.length > br.lim ? `<div class="row2"><button class="btn wide" data-act="bmore">再显示 ${Math.min(40, items.length - br.lim)} 题（共 ${items.length}）</button></div>` : '');
}
function bItem(q) {
  const st = qst(q.id);
  return `<article class="bq" data-act="brev">
    <div class="qmeta"><span class="qid">${q.id}</span><span class="gt">${q.r ? esc(q.r) : ''}</span>${dots(st.h)}${starBtn(q.id)}</div>
    <p class="bqt">${esc(q.q)}</p>
    ${q.f ? `<button class="figt" data-act="zoom" data-f="${esc(q.f)}">查看 Figure ${esc(q.f.toUpperCase())}</button>` : ''}
    <ol class="opts">${q.a.map((a, i) => `<li class="${i === q.c ? 'ok' : ''}"><b>${L4[i]}</b><span>${esc(a)}</span></li>`).join('')}</ol>
    ${xpFold(q)}
    ${st.n ? `<p class="hist">答过 ${st.n} 次 · 对 ${st.c} 次</p>` : ''}
  </article>`;
}

/* ---------- stats ---------- */
function renderStats() {
  const P = cur.P, S = cur.S, m = metrics();
  let n = 0, ok = 0, sec = 0;
  for (const d of Object.values(S.days)) { n += d[0]; ok += d[1]; sec += d[2]; }
  const last = S.log.slice(-50), recent = last.length ? last.filter(x => x[2]).length / last.length : 0;
  const best = S.exams.reduce((a, e) => Math.max(a, e.s), 0), passed = S.exams.filter(e => e.s >= P.pass).length;
  const tiles = [
    ['通过率预测', pct(m.apt)], ['预计得分', m.exp.toFixed(1) + ' / ' + P.examSize],
    ['累计答题', n.toLocaleString()], ['总正确率', n ? pct(ok / n) : '—'],
    ['最近 50 题', last.length ? pct(recent) : '—'], ['学习时长', fmtDur(sec)],
    ['连续学习', streak(S.days) + ' 天'], ['模拟考试', S.exams.length ? `${passed}/${S.exams.length} 通过` : '—']
  ];
  const weak = P.order.slice().sort((a, b) => m.pg[a] - m.pg[b]).slice(0, 6);
  const missed = P.qs.filter(q => qst(q.id).n > qst(q.id).c).sort((a, b) => {
    const A = qst(a.id), B = qst(b.id);
    return (B.n - B.c) - (A.n - A.c) || m.pq[a.id] - m.pq[b.id];
  }).slice(0, 10);
  main.innerHTML = topBar('统计 · ' + P.name) + `<div class="wrap">
    <div class="tiles">${tiles.map(t => `<div class="tile"><b>${t[1]}</b><span>${t[0]}</span></div>`).join('')}</div>
    <h2>进步曲线</h2>${trend(S.snaps, m)}
    <h2>每日答题（近 14 天）</h2>${dayBars(S.days)}
    <h2>各部分</h2>
    ${P.subs.map(s => { const x = m.perSub[s.id]; return `<div class="rsub"><b class="sid">${s.id}</b><span>${esc(s.title)}<small class="note" style="display:block;margin:0">已见 ${x.seen}/${x.n} · 正确率 ${x.att ? pct(x.cor / x.att) : '—'} · 预计 ${x.exp.toFixed(1)}/${x.k}</small><span class="bar"><i style="width:${(x.exp / x.k * 100).toFixed(1)}%"></i></span></span><span class="pct sm">${pct(x.exp / x.k)}</span></div>`; }).join('')}
    <h2>最薄弱的 6 组</h2>
    ${weak.map(g => `<div class="lrow"><p class="clamp"><b>${g}</b>${esc(P.groups[g])}</p><button class="chip" data-act="grp" data-id="${g}">练 ${pct(m.pg[g])}</button></div>`).join('')}
    <h2>最常答错</h2>
    ${missed.length ? missed.map(q => { const st = qst(q.id); return `<div class="lrow"><p class="clamp"><b>${q.id}</b>${esc(q.q)}</p><small>错 ${st.n - st.c}/${st.n}</small></div>`; }).join('') + `<div class="row2"><button class="btn pri" data-act="missedtop">${ic('redo')} 练习这 ${missed.length} 题</button></div>` : '<p class="note">还没有答错过的题。</p>'}
    <h2>模拟考试记录</h2>
    ${S.exams.length ? S.exams.map((e, i) => [e, i]).reverse().map(([e, i]) => `<button class="erow" data-act="exview" data-i="${i}"><b>${e.s}/${e.n}</b><span>${fmtDate(e.t)}<small style="display:block">用时 ${fmtDur(e.d)}</small></span><span class="tag ${e.s >= P.pass ? '' : 'f'}">${e.s >= P.pass ? '通过' : '未通过'}</span></button>`).join('') : '<p class="note">还没考过。考一次能看到自己在真实题量下的表现。</p>'}
  </div>`;
}
function streak(days) {
  const d = new Date();
  if (!days[dkey(d)]) d.setDate(d.getDate() - 1);
  let n = 0;
  while (days[dkey(d)] && days[dkey(d)][0]) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
function trend(snaps, m) {
  const pts = snaps.slice();
  const nowT = cur.S.tick;
  if (!pts.length || pts[pts.length - 1][4] !== nowT) pts.push([0, Math.round(m.apt * 1000), m.seen, 0, nowT]);
  if (pts.length < 2) return '<p class="note">答几十题后这里会画出通过率和已见比例的变化（每 10 题记一个点）。</p>';
  const total = cur.P.qs.length, t0 = pts[0][4], t1 = pts[pts.length - 1][4] || 1, span = Math.max(1, t1 - t0);
  const xy = (x, y) => `${((x - t0) / span * 100).toFixed(2)},${(100 - y).toFixed(2)}`;
  const a = pts.map(p => xy(p[4], p[1] / 10)).join(' ');
  const s = pts.map(p => xy(p[4], p[2] / total * 100)).join(' ');
  return `<div class="legend"><span><i></i>通过率预测</span><span><i class="s"></i>已见题目比例</span></div>
    <div class="chart">${[25, 50, 75, 100].map(y => `<div class="gl" style="top:${100 - y}%"><span>${y}%</span></div>`).join('')}
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-label="通过率与已见比例随答题数变化"><polyline points="${s}" fill="none" stroke="var(--coral)" stroke-width="2" vector-effect="non-scaling-stroke"/><polyline points="${a}" fill="none" stroke="var(--hi)" stroke-width="2.5" vector-effect="non-scaling-stroke"/></svg></div>
    <div class="axis"><span>第 ${t0} 题</span><span>第 ${t1} 题</span></div>`;
}
function dayBars(days) {
  const arr = [];
  const d = new Date();
  d.setDate(d.getDate() - 13);
  for (let i = 0; i < 14; i++) { const k = dkey(d); arr.push([d.getDate(), days[k] || [0, 0, 0]]); d.setDate(d.getDate() + 1); }
  const max = Math.max(10, ...arr.map(x => x[1][0]));
  if (!arr.some(x => x[1][0])) return '<p class="note">还没有答题记录。</p>';
  return `<div class="days">${arr.map(([day, v]) => `<div title="${v[0]} 题，对 ${v[1]}">${v[0] ? `<span>${v[0]}</span>` : ''}${v[0] > v[1] ? `<i class="x" style="height:${((v[0] - v[1]) / max * 100).toFixed(1)}%"></i>` : ''}${v[1] ? `<i style="height:${(v[1] / max * 100).toFixed(1)}%"></i>` : ''}</div>`).join('')}</div>
    <div class="dlab">${arr.map(([day]) => `<span>${day}</span>`).join('')}</div>
    <div class="legend" style="margin-top:8px"><span><i style="background:var(--ok)"></i>答对</span><span><i class="s"></i>答错</span></div>`;
}

/* ---------- prefs ---------- */
function renderPrefs() {
  const sw = (k, t, s) => `<label class="pref"><span><b>${t}</b><small>${s}</small></span><input type="checkbox" class="sw" data-pref="${k}" ${cfg[k] ? 'checked' : ''}></label>`;
  const seg = (k, opts) => `<div class="seg2" role="group">${opts.map(([v, l]) => `<button data-act="setv" data-k="${k}" data-v="${v}" aria-pressed="${String(cfg[k]) === String(v)}">${l}</button>`).join('')}</div>`;
  main.innerHTML = topBar('设置') + `<div class="wrap">
    <h2>学习</h2>
    ${sw('shuffle', '打乱选项顺序', '避免靠位置记答案；“All these choices are correct”这类选项留在原位')}
    ${sw('auto', '答对后自动下一题', '答错时会停下来，让你看清正确答案和讲解。想每题都看讲解就关掉')}
    <div class="pref"><span><b>新题出现顺序</b><small>智能学习里第一次见到的题</small></span>${seg('order', [['random', '随机'], ['seq', '按题号']])}</div>
    <div class="pref"><span><b>字号</b><small>题目和选项的大小</small></span>${seg('fs', [[0.92, '小'], [1, '中'], [1.12, '大']])}</div>
    <h2>离线使用</h2>
    <div id="offbox"></div>
    <h2>进度备份</h2>
    <p class="note">进度只存在这台设备的这个浏览器里。换设备、或从 Claude 里的预览换到安装版时，用导出、导入把记录搬过去。</p>
    <div class="row2"><button class="btn" data-act="export">导出进度</button><button class="btn" data-act="import">导入进度</button></div>
    <h2>重置</h2>
    <button class="btn bad" data-act="reset">清空 ${esc(cur.P.name)} 的学习记录</button>
    <h2>关于题库</h2>
    ${POOLS.map(([k]) => DATA[k]).filter(Boolean).map(p => `<p class="src"><b>${esc(p.name)}</b> · ${p.element} · ${p.qs.length} 题 · ${esc(p.source)} · 适用 ${esc(p.valid[0])} 至 ${esc(p.valid[1])}</p>`).join('')}
    <p class="note">题目、选项和图来自 NCVEC 题库委员会发布的公有领域题库，已去掉官方勘误撤下的题。考试时每组随机抽 1 题，所以“通过率预测”按组计算。</p>
    <p class="note">讲解是本应用原创的中文说明，由 AI 撰写并复核过，仍可能有错漏；以题库官方答案为准。</p>
    <p class="note">题库 JSON 与图片整理自 russolsen/ham_radio_question_pool（Apache-2.0）；字体 Inter Tight（SIL OFL 1.1）。与 HamStudy.org 无关。</p>
    <p class="note">HamPrep 1.1</p>
  </div>`;
  paintOff();
}
function exportData() {
  const data = { app: 'hamprep', v: 1, at: new Date().toISOString(), cfg, pools: {} };
  for (const [k] of POOLS) { const s = stateOf(k); if (s.tick || Object.keys(s.qs).length) data.pools[k] = s; }
  const txt = JSON.stringify(data);
  const acts = [{ label: '关闭' }, { label: '复制', cls: 'pri', fn: d => { copyText(txt, $('textarea', d)); return true; } }];
  if (off.mode !== 'blocked') acts.splice(1, 0, { label: '存成文件', fn: () => { try { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: 'application/json' })); a.download = 'hamprep-progress-' + dkey() + '.json'; document.body.append(a); a.click(); a.remove(); } catch (e) { toast('这里不能下载，请用复制'); } return true; } });
  dialog('导出进度', `<p class="note">共 ${Math.max(1, Math.round(txt.length / 1024))} KB。复制后存到备忘录，或发给自己；在另一个版本里点「导入进度」粘贴。</p><textarea readonly>${esc(txt)}</textarea>`, acts);
}
function importDialog() {
  const d = dialog('导入进度', `<p class="note">粘贴导出的内容，或选择导出的 .json 文件。会覆盖这里对应题库的记录。</p><textarea id="imtxt" placeholder='{"app":"hamprep", …}'></textarea><input type="file" id="imfile" accept=".json,application/json,text/plain">`,
    [{ label: '取消' }, { label: '导入', cls: 'pri', fn: dd => {
      let data;
      try { data = JSON.parse($('#imtxt', dd).value); } catch (e) { toast('内容不是有效的导出数据'); return true; }
      if (!data || data.app !== 'hamprep' || !data.pools) { toast('内容不是 HamPrep 的导出数据'); return true; }
      let n = 0;
      for (const [k] of POOLS) if (data.pools[k]) { STATES[k] = Object.assign(blank(), data.pools[k]); store.set('hp.s.' + k, STATES[k]); n++; }
      cur.S = stateOf(cur.key); sess = null; summary = null;
      toast(n ? `已导入 ${n} 个题库的记录` : '里面没有记录');
      route();
    } }]);
  $('#imfile', d).addEventListener('change', e => {
    const f = e.target.files && e.target.files[0];
    if (f) f.text().then(t => { $('#imtxt', d).value = t; });
  });
}
function askReset() {
  dialog('清空学习记录？', `<p>会删掉 <b>${esc(cur.P.name)}</b> 的全部答题记录、收藏、统计和考试记录，不能撤销。其他题库不受影响。</p>`,
    [{ label: '取消' }, { label: '清空', cls: 'bad', fn: () => {
      STATES[cur.key] = blank(); cur.S = STATES[cur.key]; save();
      if (exam && exam.key === cur.key) { exam = null; saveExam(); }
      sess = null; summary = null; toast('已清空'); route();
    } }]);
}

/* ---------- offline (service worker) ---------- */
const off = { mode: 'checking', cached: 0, total: 0, persist: null, err: '' };
const framed = (() => { try { return window.self !== window.top; } catch (e) { return true; } })() || !!window.claude;
const standalone = (() => { try { return matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; } catch (e) { return false; } })();
const OFF_LABEL = { checking: ['检查中', 'c'], caching: ['正在缓存', 'c'], ready: ['离线就绪', ''], single: ['离线单文件', ''], blocked: ['在线预览', 'w'], none: ['未缓存', 'w'], error: ['缓存未完成', 'w'] };
function paintOff() {
  const p = $('#offpill');
  if (p) { const [t, c] = OFF_LABEL[off.mode]; p.className = 'pill ' + c; p.textContent = t; }
  const b = $('#offbox');
  if (!b) return;
  const txt = {
    checking: '正在检查…',
    caching: '正在把题库和图片存到本机（需要联网）。',
    ready: `${off.total} 个文件已存到本机，断网也能打开。${standalone ? '' : '建议用浏览器菜单「安装应用 / 添加到主屏幕」，以后从图标打开。'}起飞前开一次飞行模式试一下最保险。`,
    single: '这是单文件版：题库和图都装在这个 HTML 文件里，不联网也能用。进度存在当前浏览器里。',
    blocked: '你正在 Claude 里预览：这里不允许 Service Worker，没法离线缓存。要在飞机上用，请用手机浏览器打开下面的安装版，等首页显示「离线就绪」后安装到主屏幕；用电脑的话也可以直接打开单文件版 hamprep-offline.html。',
    none: '当前打开方式不支持离线缓存：需要用 https 网址打开安装版；如果是直接打开的本地文件，请改用单文件版 hamprep-offline.html。',
    error: off.err || '缓存没有完成。'
  }[off.mode];
  b.innerHTML = `<div class="offst"><b>${OFF_LABEL[off.mode][0]}</b><p>${esc(txt)}</p>${off.persist === false && off.mode === 'ready' ? '<p>浏览器没有给“持久存储”，长时间不用时数据可能被清理。重要进度记得导出。</p>' : ''}${off.mode === 'blocked' ? `<p><a href="${INSTALL_URL}" target="_blank" rel="noopener">打开安装版 ${esc(INSTALL_URL.replace(/^https:\/\//, ''))}</a></p>` : ''}</div>${['ready', 'error', 'caching'].includes(off.mode) ? '<button class="btn sm" data-act="offcheck">重新检查</button>' : ''}`;
}
function swStatus(reg) {
  return new Promise(res => {
    const w = reg.active || reg.waiting || reg.installing;
    if (!w) return res(null);
    const ch = new MessageChannel(), t = setTimeout(() => res(null), 3000);
    ch.port1.onmessage = e => { clearTimeout(t); res(e.data); };
    w.postMessage({ type: 'status' }, [ch.port2]);
  });
}
async function initOffline(force) {
  if (window.HAMPREP_DATA) { off.mode = 'single'; return paintOff(); }
  if (framed) { off.mode = 'blocked'; return paintOff(); } // inside Claude's viewer: service workers are not allowed there
  try {
    if (!('serviceWorker' in navigator) || !window.isSecureContext) { off.mode = framed ? 'blocked' : 'none'; return paintOff(); }
    let reg = await navigator.serviceWorker.register('sw.js');
    off.mode = 'caching'; paintOff();
    if (force) { try { await reg.update(); } catch (e) { /* offline */ } }
    reg = await Promise.race([navigator.serviceWorker.ready, sleep(45000).then(() => null)]);
    if (!reg) { off.mode = 'error'; off.err = '缓存超时。保持联网，稍后点「重新检查」。'; return paintOff(); }
    for (let i = 0; i < 10; i++) {
      const s = await swStatus(reg);
      if (s) { off.total = s.total; off.cached = s.cached; if (s.total && s.cached >= s.total) { off.mode = 'ready'; break; } }
      await sleep(1500);
    }
    if (off.mode !== 'ready') { off.mode = 'error'; off.err = `只存好了 ${off.cached}/${off.total} 个文件。保持联网，稍后点「重新检查」。`; }
  } catch (e) {
    off.mode = framed ? 'blocked' : 'none'; off.err = String(e && e.message || e);
  }
  try { if (off.mode === 'ready' && navigator.storage && navigator.storage.persist) off.persist = await navigator.storage.persist(); } catch (e) { /* ignore */ }
  paintOff();
}

/* ---------- actions ---------- */
function switchPool(k) {
  if (!DATA[k] || k === cur.key) return;
  if (sess) endSess();
  summary = null; resIdx = null;
  cfg.pool = k; saveCfg();
  setPool(k);
  openSubs.clear();
  route();
}
function setPool(k) { cur = { key: k, P: DATA[k], S: stateOf(k) }; }
function toggleStar(id, el) {
  const st = qmut(id);
  st.m = st.m ? 0 : 1;
  save();
  if (el) el.outerHTML = starBtn(id);
  toast(st.m ? '已收藏' : '已取消收藏');
}
const ACT = {
  nav: el => go(el.dataset.v),
  pool: el => switchPool(el.dataset.k),
  study: () => startSess('study'),
  flash: () => startSess('flash'),
  exam: () => {
    if (exam && exam.key === cur.key) dialog('还有没交卷的考试', '<p>继续上次的模拟考试，还是放弃它重新开始？</p>', [{ label: '取消' }, { label: '重新开始', fn: () => { startExam(); } }, { label: '继续', cls: 'pri', fn: () => { go('exam'); } }]);
    else startExam();
  },
  newexam: () => startExam(),
  resume: () => go('exam'),
  missed: () => startSess('study', { type: 'missed' }),
  marked: () => startSess('study', { type: 'marked' }),
  subx: el => { const id = el.dataset.id; if (openSubs.has(id)) openSubs.delete(id); else openSubs.add(id); renderHome(); },
  subst: el => startSess('study', { type: 'sub', id: el.dataset.id }),
  subfl: el => startSess('flash', { type: 'sub', id: el.dataset.id }),
  grp: el => startSess('study', { type: 'group', id: el.dataset.id }),
  ans: el => { if (view === 'exam') selExam(+el.dataset.pos); else answer(+el.dataset.pos); },
  idk: () => answer(null),
  next: () => goNext(),
  star: (el, e) => { e.stopPropagation(); toggleStar(el.dataset.id, el); },
  exit: () => go('home'),
  home: () => go('home'),
  tostats: () => go('stats'),
  dismiss: () => { summary = null; renderHome(); },
  reveal: () => { if (sess) { sess.rev = true; renderFlash(); } },
  fyes: () => flashGrade(true),
  fno: () => flashGrade(false),
  zoom: (el, e) => { e.stopPropagation(); openZoom(el.dataset.f); },
  ego: el => { exam.i = +el.dataset.i; saveExam(); renderExam(); },
  eprev: () => { if (exam && exam.i > 0) { exam.i--; saveExam(); renderExam(); } },
  enext: () => { if (!exam) return; if (exam.i < exam.ids.length - 1) { exam.i++; saveExam(); renderExam(); window.scrollTo(0, 0); } else askSubmit(); },
  eflag: () => { if (exam) { exam.fl[exam.i] = exam.fl[exam.i] ? 0 : 1; saveExam(); renderExam(); } },
  submit: () => askSubmit(),
  exwrong: () => { const list = cur.S.exams, ex = list[resIdx == null ? list.length - 1 : resIdx]; startSess('study', { type: 'ids', ids: ex.ids.filter((id, k) => ex.ans[k] !== (cur.P.byId[id] || {}).c), title: '考试错题' }); },
  exview: el => { resIdx = +el.dataset.i; go('result'); },
  missedtop: () => {
    const ids = cur.P.qs.filter(q => qst(q.id).n > qst(q.id).c).sort((a, b) => (qst(b.id).n - qst(b.id).c) - (qst(a.id).n - qst(a.id).c)).slice(0, 10).map(q => q.id);
    startSess('study', { type: 'ids', ids, title: '最常答错的题' });
  },
  bf: el => { br.f = el.dataset.k; br.lim = 40; renderBrowse(); },
  bmore: () => { br.lim += 40; drawBrowse(); },
  bstudy: () => startSess('study', { type: 'ids', ids: browseItems().map(q => q.id), title: '题库筛选' }),
  brev: el => el.classList.toggle('rev'),
  xpt: () => {}, // the <summary> opens its <details>; keep the click from toggling the card
  setv: el => { const k = el.dataset.k; cfg[k] = k === 'fs' ? +el.dataset.v : el.dataset.v; saveCfg(); applyFs(); renderPrefs(); },
  export: () => exportData(),
  import: () => importDialog(),
  reset: () => askReset(),
  offcheck: () => { off.mode = 'checking'; paintOff(); initOffline(true); }
};
const VIEWS = { home: renderHome, study: renderStudy, flash: renderFlash, exam: renderExam, result: renderResult, browse: renderBrowse, stats: renderStats, prefs: renderPrefs };

document.addEventListener('click', e => {
  if (e.target.closest('.dlg,.zoom')) return;
  const el = e.target.closest('[data-act]');
  if (!el || !ACT[el.dataset.act]) return;
  ACT[el.dataset.act](el, e);
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset && t.dataset.pref) { cfg[t.dataset.pref] = t.checked; saveCfg(); }
  else if (t.id === 'bsub') { br.sub = t.value; br.lim = 40; drawBrowse(); }
  else if (t.id === 'bshow') { br.show = t.checked; $('#blist').classList.toggle('hide', !br.show); }
});
document.addEventListener('input', e => {
  if (e.target.id !== 'bq') return;
  clearTimeout(brT);
  brT = setTimeout(() => { br.q = e.target.value; br.lim = 40; drawBrowse(); }, 150);
});
document.addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey || (e.target.closest && e.target.closest('input,textarea,select'))) return;
  const ov = document.querySelector('.zoom,.dlg');
  if (ov) { if (e.key === 'Escape') ov.remove(); return; }
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  const idx = k.length === 1 ? ('abcd'.includes(k) ? 'abcd'.indexOf(k) : '1234'.indexOf(k)) : -1;
  let hit = true;
  if (view === 'study' && sess) {
    if (!sess.done && idx >= 0) answer(idx);
    else if (!sess.done && (k === '?' || k === '0')) answer(null);
    else if (sess.done && (k === 'Enter' || k === ' ' || k === 'ArrowRight' || k === 'n')) goNext();
    else if (k === 's') toggleStar(sess.q.id, $('.qmeta .star'));
    else if (k === 'Escape') go('home');
    else hit = false;
  } else if (view === 'flash' && sess) {
    if (!sess.rev && (k === ' ' || k === 'Enter')) ACT.reveal();
    else if (sess.rev && (k === '1' || k === 'ArrowLeft' || k === 'x')) flashGrade(false);
    else if (sess.rev && (k === '2' || k === 'ArrowRight' || k === 'Enter' || k === ' ')) flashGrade(true);
    else if (k === 's') toggleStar(sess.q.id, $('.qmeta .star'));
    else if (k === 'Escape') go('home');
    else hit = false;
  } else if (view === 'exam' && exam) {
    if (idx >= 0) selExam(idx);
    else if (k === 'ArrowRight') ACT.enext();
    else if (k === 'ArrowLeft') ACT.eprev();
    else if (k === 'f') ACT.eflag();
    else hit = false;
  } else hit = false;
  if (hit) e.preventDefault();
});
addEventListener('claude:export', e => {
  try { e.detail.setRows('#blist', cur.P.qs.map(q => ({ '题号': q.id, '题目': q.q, A: q.a[0], B: q.a[1], C: q.a[2], D: q.a[3], '答案': L4[q.c] }))); } catch (er) { /* not in Claude */ }
});

/* ---------- boot ---------- */
async function boot(hot) {
  applyFs();
  try { await Promise.all(POOLS.map(([k]) => loadPool(k))); }
  catch (e) {
    main.innerHTML = `<div class="wrap"><h2>题库没加载出来</h2><p class="note">${esc(e.message || e)}</p><p class="note">如果现在没网，说明离线缓存还没完成：联网后重新打开一次，等首页显示「离线就绪」。如果你是直接双击打开的 index.html，浏览器不允许读取旁边的数据文件，请改用单文件版 hamprep-offline.html。</p></div>`;
    return;
  }
  setPool(DATA[cfg.pool] ? cfg.pool : 'tech');
  if (hot && hot.br) Object.assign(br, hot.br, { lim: 40 });
  addEventListener('hashchange', route);
  route();
  initOffline(false);
  try { const h = window.claude && window.claude.hot; if (h && h.snapshot) h.snapshot(() => ({ br: { q: br.q, f: br.f, sub: br.sub, show: br.show } })); } catch (e) { /* ignore */ }
}
const H = window.claude && window.claude.hot;
if (H && H.ready) H.ready(d => boot(d || {})); else boot((H && H.data) || {});
}
