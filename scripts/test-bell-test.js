/* scripts/test-bell-test.js — 铃铛试听按钮与三阶段倒计时铃声测试 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'style.css'), 'utf8');
const src = fs.readFileSync(path.join(root, 'app.js'), 'utf8');

let fails = 0;
function check(label, ok, extra) {
  if (!ok) fails++;
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra !== undefined ? '  actual=' + JSON.stringify(extra) : ''));
}

check('index.html has bell icon button', html.includes('id="btnBellTest"') && html.includes('aria-controls="bellPanel"'));
check('index.html has all 3 countdown bell stages', html.includes('data-bell="warn30"') && html.includes('data-bell="tick"') && html.includes('data-bell="end"'));
check('style.css styles .bell-panel', css.includes('.bell-panel') && css.includes('.bell-panel-item'));

function makeNode(tag) {
  const attrs = {};
  const n = {
    tagName: (tag || 'div').toUpperCase(),
    textContent: '', _html: '', value: '', title: '', disabled: false, hidden: false,
    offsetWidth: 0,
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
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return k in attrs ? attrs[k] : null; },
    focus() {}, blur() {},
    closest() { return null; },
    getBoundingClientRect() { return { top: 0, left: 0, width: 100, height: 100 }; },
    querySelector(sel) {
      if (!this._q.has(sel)) this._q.set(sel, makeNode('div'));
      return this._q.get(sel);
    },
    querySelectorAll() { return []; },
  };
  Object.defineProperty(n, 'innerHTML', {
    get() { return this._html; },
    set(v) { this._html = String(v); this.children.length = 0; this._q.clear(); },
  });
  return n;
}

const byId = new Map();
function el(id) {
  if (!byId.has(id)) { const n = makeNode('div'); n.id = id; byId.set(id, n); }
  return byId.get(id);
}

// 预置三个试听按钮项，方便测试点击委托和 playing 高亮
const bellItems = ['warn30', 'tick', 'end'].map((kind) => {
  const item = makeNode('button');
  item.dataset.bell = kind;
  item.closest = (sel) => (sel === '.bell-panel-item' ? item : sel === '#bellPanel' ? el('bellPanel') : null);
  return item;
});
el('bellPanel').querySelectorAll = (sel) => {
  if (sel === '.bell-panel-item') return bellItems;
  if (sel === '.bell-panel-item.playing') return bellItems.filter(i => i.classList.contains('playing'));
  return [];
};
el('btnBellTest').closest = (sel) => (sel === '#btnBellTest' ? el('btnBellTest') : null);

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
document.body.dataset = {};

const store = new Map();
const localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: k => store.delete(k),
};

const oscLog = [];
let pendingTimers = [];
let nextTimerId = 1;
const sandbox = {
  document, localStorage, console,
  setTimeout(fn, ms) {
    const id = nextTimerId++;
    pendingTimers.push({ id, fn, ms });
    return id;
  },
  clearTimeout(id) {
    pendingTimers = pendingTimers.filter(t => t.id !== id);
  },
  setInterval() { return 1; },
  clearInterval() {},
  requestAnimationFrame() { return 1; },
  cancelAnimationFrame() {},
  performance: { now: () => 0 },
  navigator: { userAgent: 'node' },
};
sandbox.window = sandbox;
sandbox.window.AudioContext = function () {
  return {
    state: 'running', currentTime: 0, resume() {}, destination: {},
    createOscillator() {
      const entry = { type: '', freq: 0 };
      const osc = {
        get type() { return entry.type; },
        set type(v) { entry.type = v; },
        frequency: {
          get value() { return entry.freq; },
          set value(v) { entry.freq = v; },
        },
        connect(n) { return n; },
        start() { oscLog.push({ type: entry.type, freq: entry.freq }); },
        stop() {},
      };
      return osc;
    },
    createGain() {
      return {
        gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {}, linearRampToValueAtTime() {} },
        connect(n) { return n; },
      };
    },
  };
};

vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'timer-core.js'), 'utf8'), sandbox, { filename: 'timer-core.js' });
vm.runInContext(src, sandbox, { filename: 'app.js' });

// 1. 打开 / 关闭浮层
el('btnBellTest').click();
check('clicking bell opens panel', el('bellPanel').classList.contains('open') && el('btnBellTest').getAttribute('aria-expanded') === 'true');
check('volume readout initialized to 100%', el('bellPanelVol').textContent === '音量 100%', el('bellPanelVol').textContent);
check('note hidden when unmuted and volume > 0', el('bellPanelNote').hidden === true);

// 2. 试听 30 秒提醒
oscLog.length = 0;
el('bellPanel').dispatch('click', { target: bellItems[0] });
check('warn30 emits 520Hz triangle', oscLog.length === 1 && oscLog[0].freq === 520 && oscLog[0].type === 'triangle', oscLog);
check('warn30 marks item playing and keeps panel open', bellItems[0].classList.contains('playing') && el('bellPanel').classList.contains('open'));

// 3. 试听最后 10 秒逐秒
oscLog.length = 0;
el('bellPanel').dispatch('click', { target: bellItems[1] });
check('tick emits 880Hz square', oscLog.length === 1 && oscLog[0].freq === 880 && oscLog[0].type === 'square', oscLog);

// 4. 试听时间到结束铃（含延迟的 660Hz 与 440Hz 两声）
oscLog.length = 0;
pendingTimers = [];
el('bellPanel').dispatch('click', { target: bellItems[2] });
const scheduledDelays = pendingTimers.filter(t => t.ms === 260 || t.ms === 560).map(t => t.ms);
// 执行两个延迟音
pendingTimers.filter(t => t.ms === 260 || t.ms === 560).forEach(t => t.fn());
check('end bell schedules 260ms and 560ms follow-up notes', scheduledDelays.join(',') === '260,560', scheduledDelays);
check('end bell emits 880/660/440 sine+square pairs', oscLog.map(o => o.freq).join(',') === '880,880,660,660,440,440', oscLog.map(o => o.freq));

// 5. 静音状态下仍可试听，且显示静音提示、不改静音状态
el('btnSound').click();
check('muted state shows muted hint in bell panel', el('bellPanelNote').hidden === false && el('bellPanelNote').textContent.includes('静音'), el('bellPanelNote').textContent);
oscLog.length = 0;
el('bellPanel').dispatch('click', { target: bellItems[0] });
check('muted test still plays preview tone', oscLog.length === 1 && oscLog[0].freq === 520, oscLog);
check('muted toggle stays off after preview', !el('btnSound').classList.contains('active'));

// 6. 关闭逐秒音开关时显示「已关闭」标签
el('swTick').click();
check('tick off badge becomes visible when swTick toggled off', el('bellTickOff').hidden === false);

// 7. 音量为 0% 时不发声并提示调大音量
el('volumeRange').value = '0';
el('volumeRange').dispatch('input', { target: el('volumeRange') });
check('volume 0% updates readout and warning note', el('bellPanelVol').textContent === '音量 0%' && el('bellPanelNote').hidden === false && el('bellPanelNote').textContent.includes('0%'), [el('bellPanelVol').textContent, el('bellPanelNote').textContent]);
oscLog.length = 0;
el('bellPanel').dispatch('click', { target: bellItems[0] });
check('volume 0% emits no oscillator', oscLog.length === 0, oscLog);

// 8. Esc 与点击外部关闭浮层
document.dispatch('keydown', { key: 'Escape' });
check('Escape closes bell panel', !el('bellPanel').classList.contains('open') && el('btnBellTest').getAttribute('aria-expanded') === 'false');
el('btnBellTest').click();
document.dispatch('click', { target: makeNode('main') });
check('outside click closes bell panel', !el('bellPanel').classList.contains('open'));

console.log(fails === 0 ? '\nALL PASS' : '\n' + fails + ' FAILED');
process.exit(fails === 0 ? 0 : 1);
