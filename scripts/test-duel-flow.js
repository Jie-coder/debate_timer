/* Headless harness for app.js — verifies the 交锋/独立 (relay/solo) duel flow.
   Runs app.js against a minimal fake DOM, then drives the rAF loop with a
   controllable timestamp so a 10s stage can be burned down instantly. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const src = fs.readFileSync(process.argv[2] || path.join(path.resolve(__dirname, '..'), 'app.js'), 'utf8');

let nodeSeq = 0;
function makeNode(tag) {
  const n = {
    _id: ++nodeSeq,
    tagName: (tag || 'div').toUpperCase(),
    textContent: '', _html: '', value: '', title: '', disabled: false, draggable: false,
    style: { setProperty() {}, removeProperty() {}, getPropertyValue() { return ''; } },
    dataset: {}, children: [], _h: {}, _q: new Map(),
    classList: {
      _s: new Set(),
      add(...a) { a.forEach(x => this._s.add(x)); },
      remove(...a) { a.forEach(x => this._s.delete(x)); },
      contains(x) { return this._s.has(x); },
      toggle(x, on) { if (on) this._s.add(x); else this._s.delete(x); },
    },
    addEventListener(t, f) { (this._h[t] = this._h[t] || []).push(f); },
    removeEventListener() {},
    dispatch(t, ev) {
      (this._h[t] || []).forEach(f => f(Object.assign({
        target: this, currentTarget: this, preventDefault() {}, stopPropagation() {},
      }, ev)));
    },
    click() { this.dispatch('click', {}); },
    appendChild(c) { this.children.push(c); return c; },
    insertBefore(c) { this.children.push(c); return c; },
    removeChild() {},
    remove() {},
    setAttribute() {}, getAttribute() { return null; },
    focus() {}, blur() {},
    closest() { return null; },
    getBoundingClientRect() { return { top: 0, left: 0, width: 100, height: 100 }; },
    querySelector(sel) {
      if (!this._q.has(sel)) this._q.set(sel, makeNode('div'));
      return this._q.get(sel);
    },
    querySelectorAll() { return []; },
  };
  // assigning innerHTML must drop previously rendered children/queries,
  // otherwise stale rows survive a re-render and hide real bugs
  Object.defineProperty(n, 'innerHTML', {
    get() { return this._html; },
    set(v) {
      this._html = String(v); this.children.length = 0; this._q.clear();
      // The real DOM replaces these nodes (and their handlers) on every render.
      if (this.id === 'stage') {
        for (const id of ['btnResetSingle', 'btnResetPro', 'btnResetCon', 'panelPro', 'panelCon',
          'duelFlowToggle', 'poolReset', 'poolSwitch', 'poolSide_pro', 'poolSide_con']) byId.delete(id);
      }
    },
  });
  return n;
}

const byId = new Map();
function el(id) {
  if (!byId.has(id)) { const n = makeNode('div'); n.id = id; byId.set(id, n); }
  return byId.get(id);
}

const document = {
  body: makeNode('body'),
  documentElement: makeNode('html'),
  fullscreenElement: null,
  _h: {},
  getElementById: el,
  createElement: (t) => makeNode(t),
  querySelector: (s) => el('sel:' + s),
  querySelectorAll: () => [],
  addEventListener(t, f) { (this._h[t] = this._h[t] || []).push(f); },
  dispatch(t, ev) {
    (document._h[t] || []).forEach(f => f(Object.assign({
      target: makeNode('div'), preventDefault() {}, stopPropagation() {},
    }, ev)));
  },
  exitFullscreen() {},
};
document._h = {};
document.addEventListener = (t, f) => { (document._h[t] = document._h[t] || []).push(f); };
document.body.dataset = {};

const store = new Map();
const localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: k => store.delete(k),
};

let rafCb = null;
let clock = 1000;
const pending = new Map();
let timerId = 0;
const sandbox = {
  document, localStorage, console,
  setTimeout(fn, ms) { pending.set(++timerId, { fn, ms }); return timerId; },
  clearTimeout(id) { pending.delete(id); },
  setInterval() { return 1; }, clearInterval() {},
  requestAnimationFrame: (cb) => { rafCb = cb; return 1; },
  cancelAnimationFrame: () => { rafCb = null; },
  performance: { now: () => clock },
  navigator: { userAgent: 'node' },
};
sandbox.window = sandbox;
sandbox.window.AudioContext = function () {
  return {
    state: 'running', currentTime: 0, resume() {}, destination: {},
    createOscillator() { return { type: '', frequency: { value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {}, linearRampToValueAtTime() {} }, connect(n) { return n; }, start() {}, stop() {} }; },
    createGain() { return { gain: { value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {}, linearRampToValueAtTime() {} }, connect(n) { return n; } }; },
  };
};

vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'timer-core.js'), 'utf8'), sandbox, { filename: 'timer-core.js' });
vm.runInContext(src, sandbox, { filename: 'app.js' });

/* ---- helpers to drive the app ---- */
function stageRows() {
  return el('stagesList').children;
}
// innerHTML is not parsed by the fake DOM, so rows are addressed by index.
// Default flow order: 0 首页 1 正方陈词 2 反方质询 3 反方陈词 4 对辩 5 正方陈词 6 自由辩论 7 结辩
const ROW = { '对辩': 4, '自由辩论': 6, '反方质询': 2 };
function rowNamed(name) { return stageRows()[ROW[name]]; }
function key(k, extra) {
  document.dispatch('keydown', Object.assign({ key: k, code: k === ' ' ? 'Space' : 'Key' + k }, extra));
}
function goToStage(name) {
  // walk stages with ArrowRight until the tab for `name` is active
  for (let i = 0; i < 40; i++) {
    const tabs = el('modeTabs').children;
    const active = tabs.find(t => String(t.className || '').includes('active'));
    if (active && active.textContent === name) return true;
    key('ArrowRight');
  }
  return false;
}
function duelSnapshot() {
  return {
    pro: el('proTime').textContent,
    con: el('conTime').textContent,
    proStatus: el('panelPro').querySelector('.duel-status').textContent,
    conStatus: el('panelCon').querySelector('.duel-status').textContent,
    divider: (el('stage').innerHTML.match(/class="duel-divider"[^>]*>([^<]*)</) || [, '?'])[1],
    startLabel: el('startLabel').textContent,
  };
}
// burn `sec` seconds of wall clock through the rAF loop in ~50ms steps.
// The clock is monotonic across calls, like a real rAF timestamp.
function advance(sec) {
  const start = clock;
  const end = start + sec * 1000;
  while (clock < end) {
    if (!rafCb) break; // loop stopped on its own
    clock += 50;
    const cb = rafCb; rafCb = null;
    cb(clock);
  }
  const burned = (clock - start) / 1000;
  clock = end; // keep the clock moving even while paused
  return burned;
}
// treat -00:00 (sub-frame overshoot past zero) as zero
const z = t => (t === '-00:00' ? '00:00' : t);

let fails = 0;
function check(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) fails++;
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + '  actual=' + JSON.stringify(actual) + (ok ? '' : ' expected=' + JSON.stringify(expected)));
}

/* ---- 1. keyword inference on the default flow ---- */
check('对辩 defaults to 交锋', rowNamed('对辩').querySelector('.stage-flow-pill').textContent, '交锋');
check('自由辩论 defaults to 交锋', rowNamed('自由辩论').querySelector('.stage-flow-pill').textContent, '交锋');
check('反方质询 (single) infers 独立', rowNamed('反方质询').querySelector('.stage-flow-pill').textContent, '独立');
check('flow pill hidden on single stages', rowNamed('反方质询').querySelector('.stage-flow-pill').style.visibility, 'hidden');
check('flow pill visible on duel stages', rowNamed('对辩').querySelector('.stage-flow-pill').style.visibility, 'visible');

/* ---- 2. renaming a duel stage re-infers the default ---- */
{
  const r = rowNamed('对辩');
  const input = r.querySelector('.stage-name-input');
  input.value = '一辩质询';
  input.dispatch('input', { target: input });
  check('rename 对辩 -> 一辩质询 flips default to 独立', r.querySelector('.stage-flow-pill').textContent, '独立');
  input.value = '对辩';
  input.dispatch('input', { target: input });
  check('rename back to 对辩 restores 交锋', r.querySelector('.stage-flow-pill').textContent, '交锋');
}

/* ---- 3. explicit toggle sticks and survives a rename ---- */
{
  const r = rowNamed('对辩');
  const pill = r.querySelector('.stage-flow-pill');
  pill.click();
  check('clicking pill flips 对辩 to 独立', pill.textContent, '独立');
  const input = r.querySelector('.stage-name-input');
  input.value = '自由辩论';
  input.dispatch('input', { target: input });
  check('explicit 独立 survives rename to 自由辩论', pill.textContent, '独立');
  check('explicit choice is persisted', JSON.parse(localStorage.getItem('debate-timer-v2')).stages[4].duelFlow, 'solo');
  input.value = '对辩';
  input.dispatch('input', { target: input });
}

/* ---- 4. SOLO: one side hitting zero must NOT hand time to the other ---- */
{
  const r = rowNamed('对辩');                       // already toggled to 独立 above
  const dur = r.querySelector('.stage-dur-input');
  dur.value = '10';
  dur.dispatch('change', { target: dur });
  check('navigated to 对辩', goToStage('对辩'), true);
  check('solo divider reads 独立', duelSnapshot().divider, '独立');
  check('solo start values', [duelSnapshot().pro, duelSnapshot().con], ['00:10', '00:10']);
  key(' ');                                        // start
  const ran = advance(20);
  const s = duelSnapshot();
  check('solo: loop stopped at zero (s)', ran <= 11, true);
  check('solo: 正方 hit zero', z(s.pro), '00:00');
  check('solo: 反方 untouched', s.con, '00:10');
  check('solo: 正方 shows no small status text', s.proStatus, '');
  check('solo: start button back to 开始', s.startLabel, '开始');
  // now hand the clock to 反方 manually
  key('2');
  advance(4);
  const s2 = duelSnapshot();
  check('solo: 反方 runs only after being selected', s2.con, '00:06');
  check('solo: 正方 stays at zero', z(s2.pro), '00:00');
}

/* ---- 5. RELAY: one side hitting zero still auto-continues on the other ---- */
{
  const r = rowNamed('自由辩论');
  const dur = r.querySelector('.stage-dur-input');
  dur.value = '10';
  dur.dispatch('change', { target: dur });
  check('navigated to 自由辩论', goToStage('自由辩论'), true);
  check('relay divider reads 交锋', duelSnapshot().divider, '交锋');
  key(' ');
  advance(14);
  const s = duelSnapshot();
  check('relay: 正方 hit zero', z(s.pro), '00:00');
  check('relay: 反方 auto-continued', s.con, '00:06');
  advance(10);
  const s2 = duelSnapshot();
  check('relay: both exhausted -> stop', [z(s2.pro), z(s2.con), s2.startLabel], ['00:00', '00:00', '开始']);
  check('relay: both sides show no small status text', [s2.proStatus, s2.conStatus], ['', '']);
}

/* ---- 6. time up means stopped: no overtime, no restart past zero ---- */
{
  // 自由辩论 is fully exhausted from section 5
  check('exhausted duel: exact 00:00, never negative', [duelSnapshot().pro, duelSnapshot().con], ['00:00', '00:00']);
  key(' ');
  check('exhausted duel: Space does not restart', [advance(3), duelSnapshot().pro, duelSnapshot().con], [0, '00:00', '00:00']);
  key('1');
  advance(3);
  check('exhausted duel: key 1 does not run 正方 negative', duelSnapshot().pro, '00:00');

  // back to 对辩 (solo): 正方 is at zero, 反方 has 6s left
  check('navigated back to 对辩', goToStage('对辩'), true);
  key('1');
  advance(3);
  check('solo: selecting the exhausted side does not count down', [duelSnapshot().pro, duelSnapshot().con], ['00:00', '00:06']);
  key('2');
  advance(20);
  check('solo: 反方 stops exactly at 00:00', duelSnapshot().con, '00:00');

  // single stage: run past the end, then try to resume
  check('navigated to 反方质询', goToStage('反方质询'), true);
  const dur = rowNamed('反方质询').querySelector('.stage-dur-input');
  dur.value = '10';
  dur.dispatch('change', { target: dur });
  key('r');
  key(' ');
  const ran = advance(20);
  check('single: loop stopped at zero', ran <= 11, true);
  check('single: shows exactly 00:00', el('timeDisplay').textContent, '00:00');
  check('single: start button reads 已结束', el('startLabel').textContent, '已结束');
  key(' ');
  check('single: Space after time up does not restart', [advance(3), el('timeDisplay').textContent], [0, '00:00']);
  key('r');
  check('single: reset restores full time', el('timeDisplay').textContent, '00:10');
}

/* ---- 7. end-of-stage auto flow is single-use and can be cancelled ---- */
{
  const current = () => JSON.parse(localStorage.getItem('debate-timer-v2')).currentId;
  function finishSingle() {
    key(' ');
    advance(9.5);
    check('last half second: positive remaining while running', [el('timeDisplay').textContent, el('startLabel').textContent], ['00:01', '暂停']);
    advance(0.5);
    check('exact zero stops now', [el('timeDisplay').textContent, el('startLabel').textContent], ['00:00', '已结束']);
    const jobs = Array.from(pending.values()).filter(t => t.ms === 1200);
    check('exactly one advance scheduled', jobs.length, 1);
    return jobs[0].fn; // simulate a callback queued immediately before cancellation
  }
  el('swAutoFlow').click();
  const afterNext = finishSingle();
  el('btnNext').click();
  afterNext();
  check('manual next does not double-skip', current(), 's3');
  key('ArrowLeft');
  key('r');
  const afterReset = finishSingle();
  el('btnResetSingle').click();
  afterReset();
  check('reset restores time and label without advancing', [current(), el('timeDisplay').textContent, el('startLabel').textContent], ['s2', '00:10', '开始']);
  const afterDisable = finishSingle();
  el('swAutoFlow').click();
  el('swAutoFlow').click();
  afterDisable();
  check('disabled then re-enabled does not revive pending advance', current(), 's2');
  key('r');
  const advanceOnce = finishSingle();
  advanceOnce();
  advanceOnce();
  check('uninterrupted auto advance fires once', current(), 's3');
  check('auto advance creates no undo', el('btnUndo').disabled, true);
  pending.clear(); // the simulated callback has fired
}

/* ---- 8. keyboard navigation should not act on editor input or key repeat ---- */
{
  for (const opts of [{ repeat: true }, { ctrlKey: true }, { metaKey: true }, { altKey: true },
    { target: { isContentEditable: true } }, { isComposing: true }]) key('ArrowRight', opts);
  key('Tab');
  check('Tab, modifier keys and text editing preserve current stage', JSON.parse(localStorage.getItem('debate-timer-v2')).currentId, 's3');
  check('next-stage preview', [el('stageCounter').textContent, el('nextStageName').textContent], ['3 / 7', '对辩']);
  key('ArrowRight');
  key('r');
  key('s');
  key(' ');
  advance(1);
  check('S switches the duel before start', [duelSnapshot().pro, duelSnapshot().con], ['00:10', '00:09']);
}

/* ---- 9. One correction restores the exact pre-action clock, always paused. ---- */
const view = () => sandbox.DebateProjectorState();
{
  key('z'); // undo S above, even though a second has run on the other side
  check('undo S restores the original side and time', [view().duel, view().running, el('btnUndo').disabled],
    [{ pro: 10, con: 10, active: 'pro' }, false, true]);
  key(' ');
  clock += 1234; // click between frames
  key('2');
  check('switch charges elapsed time to previous speaker', view().duel.pro, 8.766);
  advance(1);
  key('z', { ctrlKey: true, target: makeNode('input') });
  check('native input undo never changes the clock', view().duel.active, 'con');
  key('z', { ctrlKey: true });
  check('Ctrl+Z restores exact fractional solo clock', [view().duel, view().running],
    [{ pro: 8.766, con: 10, active: 'pro' }, false]);
  key('z');
  check('undo consumes a single entry', [view().duel.pro, el('btnUndo').disabled], [8.766, true]);
  el('btnResetPro').click();
  check('individual reset', view().duel.pro, 10);
  el('btnUndo').click();
  check('button undoes individual reset', view().duel.pro, 8.766);
  el('panelCon').click();
  advance(0.5);
  key('z', { metaKey: true });
  check('panel tap is reversible', [view().duel, view().running], [{ pro: 8.766, con: 10, active: 'pro' }, false]);
  key('ArrowRight');
  key(' ');
  advance(0.5);
  key('z');
  check('undo stage jump', [view().id, view().duel.pro, view().running], ['s4', 8.766, false]);
  key('ArrowRight');
  check('wrong stage recovers unspent time too', view().remaining, view().duration);
  key('ArrowRight');
  key('r');
  key(' ');
  advance(3);
  key('2');
  advance(1);
  key('z');
  check('relay correction preserves both sides', [view().duelFlow, view().duel, view().running],
    ['relay', { pro: 7, con: 10, active: 'pro' }, false]);
  el('btnResetAll').click();
  el('duelFlowToggle').click();
  check('flow configuration invalidates undo', el('btnUndo').disabled, true);
}

{
  goToStage('反方质询');
  key('r');
  key(' ');
  advance(3.5);
  const beforeReset = view().remaining;
  el('btnResetSingle').click();
  key(' ');
  advance(10);
  const stale = Array.from(pending.values()).find(t => t.ms === 1200).fn;
  key('z');
  stale();
  check('undo a reset cancels later auto advance', [view().id, view().remaining, view().running], ['s2', beforeReset, false]);
  key(' ');
  advance(6.5);
  key('ArrowLeft');
  key('z');
  check('undo manual previous after zero does not rearm auto advance',
    [view().id, view().remaining, view().running, Array.from(pending.values()).some(t => t.ms === 1200)], ['s2', 0, false, false]);
  check('correction state not in storage', /undo|lastAction|runtimeCache/.test(localStorage.getItem('debate-timer-v2')), false);
}

/* ---- 10. Shared pool side, turn and absolute clock; projection only gets copies. ---- */
{
  el('pool').parentElement = { clientHeight: 0 }; // fake DOM has no layout
  const preset = el('presetList').children.find(e => e.innerHTML.includes('雅哲杯'));
  preset.querySelector('[data-action="load"]').click();
  check('preset load clears correction', el('btnUndo').disabled, true);
  goToStage('自由辩论');
  key(' ');
  advance(3.5);
  const beforeSwitch = view().pool;
  el('poolSide_con').click();
  advance(2);
  key('z');
  check('shared pool switch restores exact turn and total', [view().pool.left, view().pool.turn, view().pool.active, view().running],
    [beforeSwitch.left, beforeSwitch.turn, 'pro', false]);
  const exposed = view();
  const priorPro = exposed.duel.pro;
  exposed.pool.left = 0;
  exposed.duel.pro = 0;
  check('projection snapshot cannot mutate host', [view().pool.left, view().duel.pro], [beforeSwitch.left, priorPro]);
  key(' ');
  document.hidden = true;
  clock += 23000;
  sandbox.DebateProjectorPulse();
  sandbox.DebateProjectorPulse();
  document.hidden = false;
  const seconds = n => Number(n.toFixed(9));
  check('host pulse catches up once across a pool handoff; no auto undo',
    [seconds(view().pool.left), seconds(view().pool.turn), view().pool.active, el('btnUndo').disabled], [573.5, 23.5, 'con', true]);
  advance(1);
  check('resumed rAF does not double count elapsed time', seconds(view().pool.left), 572.5);
  const priorPool = view().pool;
  el('poolReset').click();
  key('z');
  check('pool reset restores both clocks and pauses',
    [view().pool.left, view().pool.turn, view().pool.active, view().running], [priorPool.left, priorPool.turn, 'con', false]);
}

console.log(fails === 0 ? '\nALL PASS' : '\n' + fails + ' FAILED');
process.exit(fails === 0 ? 0 : 1);
