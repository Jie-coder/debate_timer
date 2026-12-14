// Same-device projection. The host owns all timing, settings and sound.
// No channel, URL or persisted room identity is needed, even for a file:// build.
(() => {
  'use strict';

  const button = document.getElementById('btnProjector');
  const status = document.getElementById('projectorStatus');
  let popup, statusTimer;

  function notify(message, timeout = 4200) {
    clearTimeout(statusTimer);
    status.textContent = message;
    statusTimer = setTimeout(() => { status.textContent = ''; }, timeout);
  }

  function connected(open) {
    button.toggleAttribute('data-open', open);
    const action = open ? '切到投影窗口' : '打开投影窗口';
    button.setAttribute('aria-label', action);
    button.title = action + '，拖到第二块屏幕后双击全屏';
  }

  // Keep this function self-contained: its script runs in the popup's own
  // realm. The audience can detect a closed/reloaded host even after its JS
  // has been destroyed. No match data is used to generate code or markup.
  function audience() {
    'use strict';
    const host = window.opener;
    const original = host.document;
    const body = document.body;
    const el = id => document.getElementById(id);
    const text = (id, value) => {
      const node = el(id);
      if (node.textContent !== value) node.textContent = value;
    };
    const attr = (key, value) => {
      if (body.dataset[key] !== value) body.dataset[key] = value;
    };
    const pad = n => String(n).padStart(2, '0');
    function clock(id, seconds, turn = false) {
      if (!Number.isFinite(seconds)) throw new Error('Invalid clock');
      const n = Math.ceil(Math.max(0, seconds));
      const value = turn ? String(n) : pad(Math.floor(n / 60)) + ':' + pad(n % 60);
      if (id !== 'poolLeft' && (body.dataset.theme === 'flip' || el(id).dataset.flap)) {
        host.DebateFlipFace(el(id), value, n, body.dataset.theme === 'flip');
      } else text(id, value);
      el(id).classList.toggle('warning', n <= (turn ? 5 : 30));
      el(id).classList.toggle('long', !turn && n >= 6000);
      return n;
    }

    function render(s) {
      const mode = ['cover', 'single', 'duel', 'pool'].includes(s.mode) ? s.mode : 'standby';
      attr('theme', s.theme);
      attr('screen', mode);
      text('match', s.matchStage || '');
      text('topic', s.topic || '');
      el('topic').classList.toggle('long-topic', (s.topic || '').length > 36);
      text('stageNumber', mode !== 'cover' && mode !== 'standby' ? s.index + ' / ' + s.total : '');
      text('stageName', mode !== 'cover' && mode !== 'standby' ? s.name : '');
      if (mode === 'cover') {
        text('proName', s.proName || '正方代表队');
        text('conName', s.conName || '反方代表队');
        return;
      }
      if (mode === 'standby') return;

      let left, side = '';
      if (mode === 'single') {
        left = clock('projectorTime', s.remaining);
      } else if (mode === 'duel') {
        side = s.duel.active;
        const pro = clock('proTime', s.duel.pro);
        const con = clock('conTime', s.duel.con);
        left = side === 'pro' ? pro : con;
      } else {
        side = s.pool.active;
        clock('poolTurn', s.pool.turn, true);
        left = clock('poolLeft', s.pool.left);
      }
      attr('side', side);
      text('activeSide', side === 'pro' ? '正方' : side === 'con' ? '反方' : '');
      text('playState', !left ? '时间到' : s.running ? '计时中' : left === s.duration ? '准备' : '已暂停');
    }

    function disconnect() {
      clearInterval(poll);
      document.removeEventListener('visibilitychange', sync);
      attr('screen', 'disconnected');
      document.querySelector('main').replaceChildren();
    }

    function sync() {
      try {
        if (!host || host.closed || host.document !== original) return disconnect();
        host.DebateProjectorPulse();
        render(host.DebateProjectorState());
      } catch {
        // A cross-origin navigation or a missing host must not freeze a live clock.
        disconnect();
      }
    }
    const poll = setInterval(sync, 75);
    document.addEventListener('visibilitychange', sync);
    sync();

    const full = el('screenFull');
    let hideTimer;
    function showFull() {
      full.classList.remove('idle');
      clearTimeout(hideTimer);
      hideTimer = setTimeout(() => full.classList.add('idle'), 2500);
    }
    async function fullscreen() {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await document.documentElement.requestFullscreen();
      } catch {
        text('screenFull', '请用浏览器全屏');
      }
      showFull();
    }
    full.addEventListener('click', fullscreen);
    document.addEventListener('fullscreenchange', () => {
      text('screenFull', document.fullscreenElement ? '退出全屏' : '全屏');
    });
    document.addEventListener('dblclick', e => { if (e.target !== full) fullscreen(); });
    document.addEventListener('keydown', e => {
      if (!e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'f') fullscreen();
    });
    document.addEventListener('pointermove', showFull);
    document.addEventListener('pointerdown', showFull);
    showFull();
  }

  button.addEventListener('click', () => {
    try {
      if (popup && !popup.closed && popup.document.body.dataset.screen !== 'disconnected') {
        popup.focus();
        return;
      }
      const child = window.open('about:blank', '_blank', 'popup,width=1152,height=720');
      if (!child || child.closed) {
        notify('投影窗口被拦截。请允许弹出窗口后，再点「投影」。', 8000);
        return;
      }
      const doc = child.document;
      doc.documentElement.lang = 'zh-CN';
      doc.title = '辩论计时器 · 投影';
      const style = doc.createElement('style');
      style.textContent = projectorCSS;
      doc.head.append(style, doc.importNode(document.getElementById('flipFaceStyle'), true));
      doc.body.append(doc.importNode(document.getElementById('audienceView').content, true));
      const boot = doc.createElement('script');
      boot.textContent = '(' + audience.toString() + ')();';
      doc.body.append(boot);
      boot.remove();
      if (!doc.body.dataset.screen || doc.body.dataset.screen === 'disconnected') {
        child.close();
        throw new Error('Projector failed to start');
      }
      popup = child;
      connected(true);
      notify('投影已打开。拖到第二块屏幕，双击画面或按 F 全屏。');
      child.addEventListener('pagehide', () => {
        if (popup !== child) return;
        popup = null;
        connected(false);
      }, { once: true });
    } catch {
      popup = null;
      connected(false);
      notify('无法连接投影。请检查浏览器的弹窗权限后重试。', 8000);
    }
  });

  // The audience document is intentionally independent of host layout and
  // custom backgrounds. Theme palettes are high contrast, with offline fonts.
  const projectorCSS = `
    * { box-sizing: border-box; margin: 0; }
    body { --bg: #0b1224; --ink: #f7fbff; --accent: #90bcff; --pro: #83beff; --con: #ff90a4; --warn: #ffb84a;
      background: var(--bg); color: var(--ink); font: 700 3vmin/1.3 "Microsoft YaHei UI", "PingFang SC", sans-serif; }
    [data-theme=flip] { --bg:#122723; --ink:#f8edda; --accent:#e8dbb9; --pro:#e8dbb9; --con:#e8dbb9; --warn:#ffb86b; }
    [data-theme=flip] header { border-color:#3d5550; color:#bccfc2; }
    [data-theme=flip] #duel div { background:#0c201b; border:2px solid #3d5550; border-radius:.6vmin; }
    [data-theme=flip][data-side=pro] #pro, [data-theme=flip][data-side=con] #con { border-color:var(--accent); }
    [data-theme=flip][data-side=pro] #pro small::before, [data-theme=flip][data-side=con] #con small::before {
      content:""; display:inline-block; width:.35em; height:.35em; margin:0 .4em .16em 0; background:currentColor; border-radius:50%;
    }
    [data-theme=flip] [data-flap] { color:var(--ink); }
    [data-theme=flip] :is(#single,#pool) [data-flap=cue],
    [data-theme=flip][data-side=pro] #pro:has([data-flap=cue]),
    [data-theme=flip][data-side=con] #con:has([data-flap=cue]) { border-color:var(--warn); color:var(--warn); }
    [data-theme=flip][data-side=pro] #pro:has([data-flap=cue]) :is(small,strong),
    [data-theme=flip][data-side=con] #con:has([data-flap=cue]) :is(small,strong) { color:var(--warn); }
    [data-theme=flip] #duel strong { margin-top:2vmin; }
    [data-theme=flip] #poolLeft:not(:empty) { color:var(--ink); }
    [data-theme=neo] { --bg:#fffdf4; --ink:#101010; --accent:#0040db; --pro:#0040db; --con:#c31556; --warn:#bc2218; }
    [data-theme=academy] { --bg:#fff9ec; --ink:#30251c; --accent:#883024; --pro:#155076; --con:#883024; --warn:#ad2507; font-family:serif; }
    [data-theme=soft] { --bg:#f1f2ff; --ink:#191b3c; --accent:#4145c5; --pro:#2245cb; --con:#b52a70; --warn:#b22409; }
    [data-theme=terminal] { --bg:#001309; --ink:#6aff94; --accent:#69f598; --pro:#69f598; --con:#ffe17a; --warn:#ffab61; font-family:monospace; }
    [data-theme=broadcast] { --bg:#070707; --ink:white; --accent:#ffdb3c; --warn:#ffdb3c; }
    [data-theme=poster] { --bg:linear-gradient(115deg,#0a2062,#211333,#620d21); --ink:#fff; --accent:#fff; --warn:#ffe172; }
    main, #connectionLost { min-height:100vh; min-height:100dvh; display:flex; flex-direction:column; align-items:center; justify-content:center; padding:4vmin 5vw; gap:3vmin; }
    header, footer { display:flex; align-items:center; gap:2vmin; }
    header { width:100%; justify-content:space-between; margin-bottom:auto; font-size:3.5vmin; padding-bottom:2vmin; border-bottom:1px solid currentColor; }
    .projector-identity { display:flex; align-items:center; flex-wrap:wrap; gap:.6vmin 2vmin; min-width:0; }
    .projector-wordmark { flex:none; font:800 clamp(10px,2.5vmin,24px)/1.15 Arial,sans-serif; letter-spacing:.07em; white-space:nowrap; }
    #match:not(:empty) { font-size:clamp(11px,2.5vmin,22px); color:var(--accent); }
    #match:empty { display:none; }
    #stageNumber { flex:none; font-family:Arial,sans-serif; font-variant-numeric:tabular-nums; }
    h1,h2,#match,strong { overflow-wrap:anywhere; }
    #match { min-width:0; white-space:nowrap; text-overflow:ellipsis; overflow:hidden; }
    body:not([data-screen=cover]) h1, h2 {
      display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; overflow:hidden;
    }
    body:not([data-screen=cover]) h1:empty, h2:empty { display:none; }
    h2 { -webkit-line-clamp:1; }
    h1,h2 { text-align:center; text-wrap:balance; }
    h1 { font-size:4vmin; font-weight:500; }
    h2 { font-size:7vmin; color:var(--accent); }
    :empty:is(h1,h2,b) { display:none; }
    footer { margin-top:auto; font-size:4vmin; }
    section, #connectionLost, [data-screen=disconnected] main,
    :is([data-screen=cover],[data-screen=standby]) footer { display:none; }
    [data-screen=disconnected] #connectionLost, [data-screen=cover] #teams,
    [data-screen=duel] #duel, [data-screen=single] #single, [data-screen=pool] #pool,
    [data-screen=standby] #standby { display:flex; }
    #connectionLost, #standby { font-size:8vmin; }
    #connectionLost small { font-size:4vmin; }
    [data-screen=cover] h1 { font-size:clamp(24px,8vmin,140px); font-weight:800; max-width:20em; }
    [data-screen=cover] h1.long-topic { font-size:min(4vw,5vmin); }
    body:not([data-screen=cover]) h1.long-topic { font-size:min(2.1vw,3.6vmin); }
    #teams, #duel { width:100%; text-align:center; justify-content:center; gap:2vw; align-items:center; }
    #teams { margin-block:6vmin auto; }
    #teams div, #duel div { flex:1 1 0; min-width:0; }
    #teams strong { display:block; font-size:5vmin; margin-top:1.2vmin; }
    small { font-size:4vmin; }
    #teams div:first-child small, #pro small, [data-side=pro] #activeSide { color:var(--pro); }
    #teams div:last-child small, #con small, [data-side=con] #activeSide { color:var(--con); }
    #single strong, #pool strong, #duel strong {
      display:block; font:900 min(30vw,45vh)/1.08 Arial,sans-serif;
      font-variant-numeric:tabular-nums; letter-spacing:-.04em;
    }
    #duel div { padding:3vmin 0; border:0.7vmin solid transparent; }
    #duel strong { font-size:min(15vw,32vh); }
    #pool strong { font-size:min(30vw,35vh); }
    body:is([data-screen=duel],[data-screen=pool]) main { gap:2vmin; }
    [data-side=pro] #pro { border-color:var(--pro); }
    [data-side=con] #con { border-color:var(--con); }
    #pool { flex-direction:column; align-items:center; gap:2vmin; font-size:5vmin; }
    .warning { color:var(--warn); }
    .long { font-size:min(21vw,35vh) !important; }
    #duel .long { font-size:min(10vw,25vh) !important; }
    #screenFull { position:fixed; bottom:3vmin; right:3vmin; padding:10px 16px; color:inherit; cursor:pointer;
      font:inherit; font-size:15px; border:1px solid currentColor; border-radius:6px; background:var(--bg); }
    #screenFull.idle:not(:focus-visible) { opacity:0; pointer-events:none; }
    @media (orientation:portrait) {
      body:not([data-screen=cover]) h1.long-topic { font-size:3.5vw; -webkit-line-clamp:4; }
      #teams, #duel { flex-direction:column; gap:3vh; }
      #duel div { width:100%; }
      #duel strong { font-size:min(28vw,18vh); }
      #duel .long { font-size:min(21vw,16vh) !important; }
      #pool strong { font-size:min(45vw,31vh); }
    }
  `;
})();
