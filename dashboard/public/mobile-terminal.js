// Symphonee Mobile : page Terminal = espace de communication avec les IA (Claude, Qwen, Codex), a partir des terminaux et echanges REELS du PC.
// Securite : DOM via textContent uniquement ; aucun jeton, aucun stockage navigateur ; le telephone ne peut envoyer qu'UNE ligne de texte par la route
// /api/remote/terminal/command (accord sur le PC selon le mode choisi par le proprietaire) : ni interruption, ni touche speciale, ni piece jointe.
window.SymMobilePages = window.SymMobilePages || {};
window.SymMobilePages.terminal = function (M) {
  'use strict';
  var UI = window.SymUI, ST = window.SymTerm, SH = window.SymHome;
  if (!UI || !ST) { M.content.replaceChildren(M.card('Terminal', M.muted('Composants indisponibles : rechargez la page.'))); return null; }
  var h = M.h, doc = document, MAX_RAW = 200000, nav = typeof navigator !== 'undefined' ? navigator : {};
  var S = { agent: 'claude', termId: null, mode: 'conversation', ws: 'connecting', sessions: null, listFailed: false, tasks: null, facts: null, history: [], pending: [], follow: true, fontSize: 11, bufferEmpty: false, bufferNote: null, expanded: {}, ctxOpen: false, menu: false, sheet: false, busy: false, listening: false, histIdx: -1 };
  var ws = null, retry = 0, timers = [], retryTimer = null, stopped = false, fetchToken = 0, raw = '', feed = ST.createFeed(), xt = null, fallback = null, fsOn = false, recog = null;
  var CMD_MSG = {
    sent: ['ok', 'Envoyé au terminal.'], denied: ['err', 'Commande sensible refusée sur le PC.'], timeout: ['wait', 'Commande sensible : accord non donné sur le PC en 90 s, rien n’a été envoyé.'],
    failed: ['err', 'Échec de l’envoi au terminal.'], CONTROL_CHARS: ['err', 'Une seule ligne de texte, sans caractère spécial.'], EMPTY: ['wait', 'Saisissez une instruction.'], TOO_LONG: ['err', 'Instruction trop longue (2000 caractères maximum).'],
    UNKNOWN_TERMINAL: ['err', 'Ce terminal n’existe plus.'], ALREADY_PENDING: ['wait', 'Une instruction attend déjà votre accord sur le PC.'], TOO_MANY_PENDING: ['wait', 'Trop de demandes en attente sur le PC.']
  };

  // ---------- elements ----------
  var wrap = h('div', 'tpage'), tabsEl = h('div', 'agent-tabs'), chipsEl = h('div', 'chips scroll tchips'), ctxEl = h('section', 'card ctx'), alertsEl = h('div', 't-alerts'),
    modeEl = h('div', 'seg'), conv = h('div', 'conv'), termWrap = h('div', 'termwrap'), host = h('div', 'termhost'), followBtn = h('button', 'follow', 'Revenir en bas'),
    composer = h('div', 'composer');
  tabsEl.setAttribute('role', 'tablist'); tabsEl.setAttribute('aria-label', 'Agents'); modeEl.setAttribute('role', 'tablist'); modeEl.setAttribute('aria-label', 'Mode d’affichage');
  followBtn.type = 'button'; followBtn.hidden = true;
  termWrap.appendChild(host); termWrap.appendChild(followBtn);
  wrap.appendChild(tabsEl); wrap.appendChild(chipsEl); wrap.appendChild(ctxEl); wrap.appendChild(alertsEl); wrap.appendChild(modeEl); wrap.appendChild(conv); wrap.appendChild(termWrap);
  M.content.replaceChildren(wrap);
  if (typeof window.Terminal === 'function') {
    xt = new window.Terminal({ disableStdin: true, cursorBlink: false, fontSize: S.fontSize, scrollback: 5000, cols: 100, rows: 30, theme: { background: '#050A14', foreground: '#D5DEEA', cursor: '#2585FF', selectionBackground: 'rgba(37,133,255,.35)' } });
    xt.open(host);
  } else { fallback = h('pre', null, ''); host.appendChild(fallback); }

  // ---------- donnees ----------
  function session() { return (S.sessions || []).filter(function (s) { return s.id === S.termId; })[0] || null; }
  function assoc() { return ST.associate(S.sessions, S.tasks); }
  function nowMs() { return Date.now(); }
  function homeInput() { return { now: nowMs(), facts: S.facts, tasks: S.tasks, pending: S.pending, decisions: null, dayPlan: null, jobs: null, agents: null }; }
  function missionOf() { if (!SH || !S.facts) return null; var ms = SH.missions(homeInput()); return ms ? (ms.active.filter(function (m) { return m.agent === S.agent && !m.parked; })[0] || null) : null; }
  function workRows() {
    if (!SH || !S.facts) return [];
    var name = ST.agentName(S.agent), m = missionOf();
    return (SH.activity(homeInput(), 40) || []).filter(function (r) { return r.agent === name || (m && r.agent === 'Contrôles locaux'); });
  }
  function getArr(r, keys) { if (Array.isArray(r)) return r; if (r && typeof r === 'object') for (var i = 0; i < keys.length; i++) if (Array.isArray(r[keys[i]])) return r[keys[i]]; return null; }
  function loadSessions() {
    return M.quiet(M.getJson('/api/remote/terminals')).then(function (r) {
      if (stopped) return;
      var list = getArr(r, ['terminals']);
      S.listFailed = !list; if (list) S.sessions = list;
      if (list && (!S.termId || !list.some(function (s) { return s.id === S.termId; }))) { var keep = S.termId; S.termId = ST.pickTerminal(S.agent, assoc(), null) || (list.some(function (s) { return s.id === 'main'; }) ? 'main' : (list[0] && list[0].id) || null); if (S.termId !== keep) selectTerminal(S.termId, true); }
      renderTop();
    });
  }
  function loadAux() {
    return Promise.all([M.quiet(M.getJson('/api/orchestrator/tasks')), M.quiet(M.getJson('/api/mind/home-facts')), M.quiet(M.getJson('/api/permissions/pending'))]).then(function (r) {
      if (stopped) return;
      S.tasks = getArr(r[0], ['tasks']); S.facts = r[1] && !r[1].error ? r[1] : null; S.pending = getArr(r[2], []) || [];
      renderTop(); renderConv();
    });
  }
  function loadHistory() {
    if (!S.termId) return Promise.resolve();
    var id = S.termId;
    return M.quiet(M.getJson('/api/remote/terminal/history?termId=' + encodeURIComponent(id) + '&limit=60')).then(function (r) {
      if (stopped || id !== S.termId) return;
      S.history = r && Array.isArray(r.items) ? r.items.map(function (x) { return { at: x.at, termId: x.termId, outcome: x.outcome, text: ST.redact(x.text) }; }) : S.history; renderConv();
    });
  }
  function poll() { loadSessions(); loadAux(); loadHistory(); }

  // ---------- sortie brute : historique du serveur puis direct, sans doublon ----------
  function writeRaw(text, reset) {
    if (reset) { raw = ''; if (xt) xt.reset(); }
    if (!text) { if (fallback) fallback.textContent = ST.plain(raw); return; }
    raw = (raw + text).slice(-MAX_RAW);
    if (xt) xt.write(text); else if (fallback) fallback.textContent = ST.plain(raw);
    if (S.follow) toBottom();
  }
  function toBottom() { setTimeout(function () { if (stopped) return; host.scrollTop = host.scrollHeight; }, 0); }
  function sizeTerm() {
    var s = session(); if (!xt || !s) return;
    try { xt.resize(Math.min(s.cols || 100, 160), Math.min(s.rows || 30, 60)); } catch (e) { /* taille inchangee */ }
  }
  function fetchBuffer() {
    if (!S.termId) { return; }
    var tok = ++fetchToken, id = S.termId;
    feed.reset(); sizeTerm();
    M.quiet(M.getJson('/api/remote/terminal/buffer?termId=' + encodeURIComponent(id) + '&max=80000')).then(function (r) {
      if (stopped || tok !== fetchToken) return;
      if (r && r.ok) {
        S.bufferNote = r.truncated ? 'Début de l’historique tronqué (le PC ne garde que la fin de la sortie).' : null;
        var text = feed.buffer(r.data, r.endTotal);
        writeRaw(text, true); S.bufferEmpty = !text;
      } else { S.bufferNote = 'Historique indisponible : seule la sortie en direct s’affiche.'; var t2 = feed.buffer('', 0); writeRaw(t2, true); S.bufferEmpty = false; }
      renderTop();
    });
  }

  // ---------- connexion en direct ----------
  function connect() {
    if (stopped) return;
    clearTimeout(retryTimer); S.ws = retry ? 'reconnecting' : 'connecting';
    var sock = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/');
    ws = sock;
    sock.onopen = function () { if (ws !== sock) return; retry = 0; S.ws = 'live'; fetchBuffer(); renderTop(); };
    sock.onmessage = function (e) {
      var m; try { m = JSON.parse(e.data); } catch (x) { return; }
      if (m.type === 'output' && m.termId === S.termId) { var t = feed.chunk(String(m.data), m.end); if (t !== null) { var wasEmpty = S.bufferEmpty; writeRaw(t, false); S.bufferEmpty = false; if (wasEmpty) renderAlerts(); } }
      else if (m.type === 'term-started' || m.type === 'term-exited' || m.type === 'term-ai-resumed') loadSessions();
    };
    sock.onclose = function () {
      if (ws !== sock || stopped) return;
      S.ws = 'reconnecting'; retry = Math.min(retry + 1, 6); renderTop();
      retryTimer = setTimeout(connect, 1000 * retry);
    };
  }
  function reconnectNow() { retry = 0; clearTimeout(retryTimer); var old = ws; ws = null; if (old) { try { old.close(); } catch (e) {} } connect(); }
  function onVisible() { if (!doc.hidden && S.ws !== 'live') reconnectNow(); else if (!doc.hidden) poll(); }
  doc.addEventListener('visibilitychange', onVisible);

  // ---------- selection ----------
  function selectTerminal(id, silent) {
    S.termId = id; S.history = []; S.bufferEmpty = false; S.bufferNote = null; S.histIdx = -1;
    fetchBuffer();
    if (!silent) { renderTop(); renderConv(); renderComposer(); }
    loadHistory();
  }
  function selectAgent(id) {
    S.agent = id;
    var t = ST.pickTerminal(id, assoc(), S.termId);
    if (t && t !== S.termId) selectTerminal(t, true);
    renderTop(); renderConv(); renderComposer();
  }
  function setMode(m) { S.mode = m; renderMode(); if (m === 'console') { setTimeout(function () { try { if (xt) xt.refresh(0, xt.rows - 1); } catch (e) {} toBottom(); }, 30); } else scrollConvBottom(true); }

  // ---------- rendu : haut de page ----------
  function renderTabs() {
    var a = assoc(); tabsEl.replaceChildren();
    ST.AGENTS.forEach(function (ag) {
      var info = a[ag.id], n = info.terminals.length, b = h('button', 'agent-tab' + (S.agent === ag.id ? ' on' : '')); b.type = 'button';
      b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', S.agent === ag.id ? 'true' : 'false');
      var top = h('div', 'at-top'); top.appendChild(h('span', 'dot ' + (n ? 'ok' : info.tasks ? 'info' : 'idle'))); top.appendChild(h('span', 'at-n', ag.name)); b.appendChild(top);
      b.appendChild(h('span', 'at-s', S.sessions ? (n ? n + (n > 1 ? ' terminaux' : ' terminal') : 'aucun terminal') + (info.tasks ? ' · ' + info.tasks + (info.tasks > 1 ? ' tâches' : ' tâche') : '') : 'indisponible'));
      b.addEventListener('click', function () { selectAgent(ag.id); });
      tabsEl.appendChild(b);
    });
  }
  function renderChips() {
    chipsEl.replaceChildren();
    if (!S.sessions) { chipsEl.appendChild(UI.unavailable(S.listFailed ? 'Terminaux indisponibles.' : 'Chargement des terminaux…')); return; }
    if (!S.sessions.length) { chipsEl.appendChild(M.muted('Aucun terminal ouvert sur le PC.')); return; }
    S.sessions.forEach(function (s) {
      var b = ST.badgeOf(s), c = h('button', 'chip' + (S.termId === s.id ? ' on' : ''), s.id); c.type = 'button';
      c.appendChild(h('span', 'chip-b', b.label)); if (s.project) c.title = s.project;
      c.addEventListener('click', function () { selectTerminal(s.id); });
      chipsEl.appendChild(c);
    });
  }
  function renderCtx() {
    var rows = ST.context({ now: nowMs(), agent: S.agent, session: session(), ws: S.ws, tasks: S.tasks, facts: S.facts, mission: missionOf() });
    var conn = rows.filter(function (r) { return r.id === 'connection'; })[0], proj = rows.filter(function (r) { return r.id === 'project'; })[0];
    ctxEl.replaceChildren();
    var head = h('div', 'card-head'), t = h('div', 'ctx-t'); t.appendChild(h('h2', null, 'Contexte de travail'));
    t.appendChild(h('div', 'small', (S.termId ? S.termId : 'aucun terminal') + ' · ' + proj.value)); head.appendChild(t);
    var right = h('div', 'ctx-r'); right.appendChild(UI.pill(conn.kind || 'idle', conn.value, conn.kind === 'ok'));
    var tg = h('button', 'link', S.ctxOpen ? 'Réduire' : 'Détails'); tg.type = 'button'; tg.addEventListener('click', function () { S.ctxOpen = !S.ctxOpen; renderCtx(); }); right.appendChild(tg); head.appendChild(right);
    ctxEl.appendChild(head);
    if (S.ctxOpen) rows.forEach(function (r) { var k = h('div', 'kv'); k.appendChild(h('span', 'kv-l', r.label)); var v = h('span', 'kv-v'); if (r.kind) v.appendChild(UI.pill(r.kind, r.value)); else v.textContent = r.value; k.appendChild(v); ctxEl.appendChild(k); });
  }
  function renderAlerts() {
    var list = ST.alerts({ agent: S.agent, selected: S.termId, session: session(), ws: S.ws, pending: S.pending, bufferEmpty: S.bufferEmpty, listFailed: S.listFailed, homeAlerts: SH && S.facts ? SH.alerts(homeInput()) : [], sessionLost: false });
    alertsEl.replaceChildren();
    list.slice(0, 4).forEach(function (a) {
      var box = h('div', 'alert ' + a.level); box.setAttribute('role', a.level === 'err' ? 'alert' : 'status'); box.appendChild(UI.icon(a.level === 'info' ? 'info' : 'alert', 20));
      var b = h('div', 'alert-body'); b.appendChild(h('div', 'alert-t', a.title));
      [['Cause', a.cause], ['Conséquence', a.consequence], ['Solution', a.solution]].forEach(function (x) { if (!x[1]) return; var l = h('div', 'alert-line'); l.appendChild(h('b', null, x[0] + ' : ')); l.appendChild(doc.createTextNode(x[1])); b.appendChild(l); });
      if (a.id === 'ws' && S.ws === 'closed') { var rb = h('button', 'btn primary', 'Reconnecter'); rb.type = 'button'; rb.addEventListener('click', reconnectNow); b.appendChild(rb); }
      box.appendChild(b); alertsEl.appendChild(box);
    });
    if (S.bufferNote) alertsEl.appendChild(h('div', 'small note', S.bufferNote));
  }
  function renderMode() {
    modeEl.replaceChildren();
    [['conversation', 'Conversation'], ['console', 'Console']].forEach(function (m) {
      var b = h('button', 'seg-b' + (S.mode === m[0] ? ' on' : ''), m[1]); b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', S.mode === m[0] ? 'true' : 'false');
      b.addEventListener('click', function () { setMode(m[0]); }); modeEl.appendChild(b);
    });
    conv.hidden = S.mode !== 'conversation'; termWrap.hidden = S.mode !== 'console';
  }
  function renderTop() { renderTabs(); renderChips(); renderCtx(); renderAlerts(); renderMode(); renderComposer(); }

  // ---------- rendu : conversation ----------
  function nearBottom() { var c = M.content; return !c || c.scrollHeight - c.scrollTop - c.clientHeight < 140 || !c.clientHeight; }
  function scrollConvBottom(force) { var c = M.content; if (!c) return; setTimeout(function () { if (!stopped && (force || S.follow)) c.scrollTop = c.scrollHeight; }, 20); }
  function copyText(text, done) {
    function fallbackCopy() { try { var ta = h('textarea'); ta.value = text; ta.setAttribute('readonly', 'readonly'); ta.style.position = 'fixed'; ta.style.opacity = '0'; doc.body.appendChild(ta); ta.select(); var ok = doc.execCommand && doc.execCommand('copy'); doc.body.removeChild(ta); done(!!ok); } catch (e) { done(false); } }
    if (nav.clipboard && nav.clipboard.writeText) nav.clipboard.writeText(text).then(function () { done(true); }, fallbackCopy); else fallbackCopy();
  }
  var canCopy = !!((nav.clipboard && nav.clipboard.writeText) || (doc.queryCommandSupported && doc.queryCommandSupported('copy')));
  function copyBtn(getText) {
    var b = h('button', 'icon-btn'); b.type = 'button'; b.setAttribute('aria-label', 'Copier'); b.appendChild(UI.icon('file', 16));
    b.addEventListener('click', function () { copyText(getText(), function (ok) { b.setAttribute('aria-label', ok ? 'Copié' : 'Copie impossible'); b.className = 'icon-btn ' + (ok ? 'done' : 'fail'); setTimeout(function () { b.className = 'icon-btn'; }, 1500); }); });
    return b;
  }
  function toggle(id, btnText, more) { var b = h('button', 'link', S.expanded[id] ? 'Réduire' : btnText); b.type = 'button'; b.addEventListener('click', function () { S.expanded[id] = !S.expanded[id]; renderConv(); }); return b; }
  function msgHead(left, pills, time, copy) {
    var hd = h('div', 'msg-h'); hd.appendChild(h('span', 'msg-who', left)); var r = h('span', 'msg-r'); pills.forEach(function (p) { r.appendChild(p); }); if (time) r.appendChild(h('span', 'msg-t', time)); if (copy && canCopy) r.appendChild(copy); hd.appendChild(r); return hd;
  }
  function itemNode(i) {
    var t = ST.dayHm(i.at, nowMs()), box;
    if (i.type === 'instruction') {
      box = h('div', 'msg user'); box.appendChild(msgHead('Vous', [UI.pill(i.outcome.kind, i.outcome.label)], t, copyBtn(function () { return i.text; }))); box.appendChild(h('div', 'msg-b', i.text));
    } else if (i.type === 'task-instruction') {
      box = h('div', 'msg sys'); box.appendChild(msgHead(i.title, [], t)); box.appendChild(h('div', 'small', i.summary + (i.model ? ' · modèle ' + i.model : '')));
      box.appendChild(toggle(i.id, 'Voir l’instruction')); if (S.expanded[i.id]) { var p = h('pre', 'msg-pre', i.body); box.appendChild(p); if (canCopy) box.appendChild(copyBtn(function () { return i.body; })); }
    } else if (i.type === 'task-result') {
      box = h('div', 'msg agent'); var pills = [UI.pill(i.state.kind, i.state.label, i.running)]; if (i.verdict) pills.push(UI.pill(/FAIL|NO-GO/.test(i.verdict) ? 'err' : /PASS|TENABLE|GO/.test(i.verdict) ? 'ok' : 'info', 'Verdict : ' + i.verdict));
      box.appendChild(msgHead(i.who, pills, t, copyBtn(function () { return i.body || i.summary || ''; })));
      box.appendChild(h('div', 'msg-b', i.summary || (i.running ? 'Réponse en cours…' : i.empty ? 'Aucune réponse textuelle enregistrée pour cette tâche.' : '')));
      if (i.error) box.appendChild(UI.alertBox('err', 'Erreur', i.error));
      box.appendChild(toggle(i.id, 'Détails techniques'));
      if (S.expanded[i.id]) { i.details.forEach(function (d) { var k = h('div', 'kv'); k.appendChild(h('span', 'kv-l', d[0])); k.appendChild(h('span', 'kv-v', d[1])); box.appendChild(k); }); if (i.body && i.body.length > (i.summary || '').length) box.appendChild(h('pre', 'msg-pre', i.body)); }
    } else {
      box = h('div', 'msg work'); var row = h('div', 'work-r'); row.appendChild(h('span', 'work-a', i.action)); row.appendChild(UI.pill(i.result.kind === 'idle' ? 'idle' : i.result.kind, i.result.label)); box.appendChild(row);
      box.appendChild(h('div', 'small', t + ' · ' + i.agent + ' · ' + i.project));
    }
    return box;
  }
  function renderConv() {
    var stick = nearBottom();
    var s = session(), tb = ST.badgeOf(s).agent, here = !!s && tb === S.agent, foreign = !!s && !!tb && tb !== S.agent;
    var items = ST.conversation({ agent: S.agent, termId: S.termId, history: S.history, includeInstructions: !foreign, tasks: S.tasks || [], work: workRows(), now: nowMs() });
    conv.replaceChildren();
    conv.appendChild(h('div', 'conv-note small', 'Conversation : vos instructions envoyées depuis le téléphone et les échanges de l’autopilote avec ' + ST.agentName(S.agent) + '. '
      + (here ? 'Ses réponses dans le terminal ' + S.termId + ' restent dans le mode Console : Symphonee ne découpe pas une sortie brute en messages.'
        : foreign ? 'Le terminal ' + S.termId + ' exécute ' + ST.badgeOf(s).label + ' : les instructions qui lui sont envoyées sont dans l’onglet ' + ST.badgeOf(s).label + '.' : '')));
    if (S.tasks === null && !S.history.length) conv.appendChild(UI.unavailable('Échanges de l’autopilote indisponibles.'));
    if (!items.length) { var e = h('div', 'conv-empty'); e.appendChild(UI.icon('terminal', 28)); e.appendChild(h('div', 'conv-empty-t', 'Aucun échange enregistré pour ' + ST.agentName(S.agent))); e.appendChild(h('div', 'small', 'Envoyez une instruction ci-dessous, ou ouvrez le mode Console pour voir la sortie brute du terminal.')); conv.appendChild(e); }
    items.forEach(function (i) { conv.appendChild(itemNode(i)); });
    if (S.mode === 'conversation' && stick) scrollConvBottom(true);
  }

  // ---------- zone de communication ----------
  var input = h('input'); input.type = 'text'; input.maxLength = 2000; input.setAttribute('autocomplete', 'off'); input.setAttribute('autocapitalize', 'sentences'); input.setAttribute('spellcheck', 'false'); input.setAttribute('enterkeyhint', 'send'); input.setAttribute('aria-label', 'Instruction à envoyer');
  var sendBtn = h('button', 'btn primary icon'); sendBtn.type = 'button'; sendBtn.setAttribute('aria-label', 'Envoyer'); sendBtn.appendChild(UI.icon('send', 22));
  var micBtn = null, SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  var histBtn = h('button', 'icon-btn big'); histBtn.type = 'button'; histBtn.setAttribute('aria-label', 'Historique des instructions'); histBtn.appendChild(UI.icon('clock', 20));
  var moreBtn = h('button', 'icon-btn big'); moreBtn.type = 'button'; moreBtn.setAttribute('aria-label', 'Plus d’options'); moreBtn.appendChild(UI.icon('sliders', 20));
  var targetEl = h('div', 'composer-t'), resEl = h('div', 'composer-res'), sheetEl = h('div', 'sheet'), menuEl = h('div', 'sheet menu'), row = h('div', 'composer-row');
  sheetEl.hidden = true; menuEl.hidden = true;
  if (SR) { micBtn = h('button', 'icon-btn big'); micBtn.type = 'button'; micBtn.setAttribute('aria-label', 'Dicter'); micBtn.appendChild(UI.icon('mic', 20)); }
  row.appendChild(histBtn); row.appendChild(input); if (micBtn) row.appendChild(micBtn); row.appendChild(sendBtn); row.appendChild(moreBtn);
  composer.appendChild(sheetEl); composer.appendChild(menuEl); composer.appendChild(resEl); composer.appendChild(targetEl); composer.appendChild(row);
  doc.body.appendChild(composer); if (doc.body.classList) doc.body.classList.add('has-composer');

  function showRes(kind, title, text) { resEl.replaceChildren(UI.alertBox(kind, title, text)); }
  function histTexts() { var seen = {}, out = []; S.history.slice().reverse().forEach(function (x) { if (!seen[x.text]) { seen[x.text] = 1; out.push(x.text); } }); return out; }
  function renderComposer() {
    var s = session(), b = ST.badgeOf(s), ok = !!S.termId && !!s;
    input.disabled = !ok || S.busy; sendBtn.disabled = !ok || S.busy;
    input.placeholder = ok ? 'Instruction…' : 'Choisir un terminal';
    targetEl.textContent = ok ? 'Vers le terminal ' + S.termId + ' · ' + b.label + (s.project ? ' · ' + s.project : '') : 'Aucun terminal sélectionné';
    renderSheet(); renderMenu();
  }
  function renderSheet() {
    sheetEl.hidden = !S.sheet; sheetEl.replaceChildren(); if (!S.sheet) return;
    sheetEl.appendChild(h('div', 'sheet-t', 'Instructions envoyées depuis le téléphone'));
    var list = histTexts().slice(0, 15);
    if (!list.length) sheetEl.appendChild(h('div', 'small', S.history.length === 0 ? 'Aucune instruction envoyée à ce terminal depuis un téléphone.' : ''));
    list.forEach(function (t) { var b = h('button', 'sheet-i', ST.clip(t, 120)); b.type = 'button'; b.addEventListener('click', function () { input.value = t; S.sheet = false; renderSheet(); input.focus && input.focus(); }); sheetEl.appendChild(b); });
  }
  function menuItem(label, fn, disabled, note) { var b = h('button', 'sheet-i' + (disabled ? ' off' : ''), label); b.type = 'button'; b.disabled = !!disabled; if (!disabled) b.addEventListener('click', fn); var w = h('div', 'mi'); w.appendChild(b); if (note) w.appendChild(h('div', 'small', note)); return w; }
  function renderMenu() {
    menuEl.hidden = !S.menu; menuEl.replaceChildren(); if (!S.menu) return;
    if (doc.fullscreenEnabled && wrap.requestFullscreen) menuEl.appendChild(menuItem(fsOn ? 'Quitter le plein écran' : 'Plein écran', toggleFs));
    menuEl.appendChild(menuItem('Copier la sortie du terminal', function () { copyText(ST.plain(raw), function (ok) { showRes(ok ? 'ok' : 'err', ok ? 'Sortie copiée.' : 'Copie impossible sur cet appareil.'); }); S.menu = false; renderMenu(); }, !canCopy || !raw, !canCopy ? 'Le presse-papiers n’est pas disponible.' : !raw ? 'Aucune sortie à copier.' : null));
    menuEl.appendChild(menuItem('Texte plus grand', function () { fontSize(1); }, S.fontSize >= 16)); menuEl.appendChild(menuItem('Texte plus petit', function () { fontSize(-1); }, S.fontSize <= 8));
    menuEl.appendChild(menuItem('Reconnecter', function () { S.menu = false; renderMenu(); reconnectNow(); }));
    menuEl.appendChild(menuItem('Interrompre (Ctrl+C) / reprendre', null, true, 'Réservé au PC : le téléphone ne peut envoyer qu’une ligne de texte, sans touche spéciale.'));
  }
  function fontSize(d) { S.fontSize = Math.max(8, Math.min(16, S.fontSize + d)); if (xt) { try { if (xt.options) xt.options.fontSize = S.fontSize; else if (xt.setOption) xt.setOption('fontSize', S.fontSize); } catch (e) {} } host.style.fontSize = S.fontSize + 'px'; renderMenu(); }
  function toggleFs() { if (!doc.fullscreenElement) { wrap.requestFullscreen().catch(function () { showRes('err', 'Plein écran refusé par le navigateur.'); }); } else if (doc.exitFullscreen) doc.exitFullscreen(); }
  function onFs() { fsOn = !!doc.fullscreenElement; renderMenu(); }
  doc.addEventListener('fullscreenchange', onFs);

  function send() {
    var text = input.value; if (!S.termId || S.busy) return;
    if (!text.trim()) { showRes('wait', CMD_MSG.EMPTY[1]); return; }
    S.busy = true; renderComposer(); showRes('info', 'Envoi en cours…', 'Une commande sensible attend votre accord sur le PC (90 s au maximum).');
    var id = S.termId;
    M.api('POST', '/api/remote/terminal/command', { termId: id, text: text }).then(function (r) {
      var j = r.json || {}, m = CMD_MSG[j.status === 'refused' ? j.code : j.status];
      if (m) showRes(m[0], m[1]); else showRes('err', 'Réponse inattendue (HTTP ' + r.status + ').');
      if (j.status === 'sent') { input.value = ''; S.histIdx = -1; }
      if (j.status) loadHistory();
    }).catch(function (e) { if (e && e.message !== 'session') showRes('err', 'Connexion impossible.', 'Rien n’a été envoyé si ce message reste.'); }).then(function () { S.busy = false; renderComposer(); });
  }
  sendBtn.addEventListener('click', send);
  input.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { e.preventDefault && e.preventDefault(); send(); return; }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { var l = histTexts(); if (!l.length) return; e.preventDefault && e.preventDefault(); S.histIdx = Math.max(-1, Math.min(l.length - 1, S.histIdx + (e.key === 'ArrowUp' ? 1 : -1))); input.value = S.histIdx < 0 ? '' : l[S.histIdx]; }
  });
  input.addEventListener('focus', function () { setTimeout(function () { if (!stopped) { if (S.mode === 'conversation') scrollConvBottom(true); else toBottom(); } }, 300); });
  histBtn.addEventListener('click', function () { S.sheet = !S.sheet; S.menu = false; renderSheet(); renderMenu(); });
  moreBtn.addEventListener('click', function () { S.menu = !S.menu; S.sheet = false; renderMenu(); renderSheet(); });
  if (micBtn) micBtn.addEventListener('click', function () {
    if (S.listening && recog) { try { recog.stop(); } catch (e) {} return; }
    try {
      recog = new SR(); recog.lang = 'fr-FR'; recog.interimResults = true; recog.maxAlternatives = 1; S.listening = true; micBtn.className = 'icon-btn big on'; showRes('info', 'Dictée en cours…', 'Parlez, puis appuyez sur Envoyer : rien n’est envoyé sans votre validation.');
      recog.onresult = function (ev) { var t = ''; for (var i = 0; i < ev.results.length; i++) t += ev.results[i][0].transcript; input.value = t.slice(0, 2000); };
      recog.onerror = function (ev) { var map = { 'not-allowed': 'Micro refusé : autorisez-le dans les réglages du navigateur.', 'service-not-allowed': 'Dictée non autorisée par le navigateur.', 'no-speech': 'Rien entendu.', network: 'Dictée indisponible : réseau requis.', 'audio-capture': 'Aucun micro détecté.' }; showRes('err', map[ev.error] || 'Dictée interrompue (' + ev.error + ').'); };
      recog.onend = function () { S.listening = false; micBtn.className = 'icon-btn big'; };
      recog.start();
    } catch (e) { S.listening = false; micBtn.className = 'icon-btn big'; showRes('err', 'Dictée indisponible sur cet appareil.'); }
  });
  host.addEventListener('scroll', function () { var near = host.scrollHeight - host.scrollTop - host.clientHeight < 40 || !host.clientHeight; S.follow = near; followBtn.hidden = near; });
  followBtn.addEventListener('click', function () { S.follow = true; followBtn.hidden = true; toBottom(); });

  // ---------- demarrage et nettoyage ----------
  renderTop(); renderConv();
  loadSessions().then(function () { loadAux(); loadHistory(); }); connect();
  timers.push(setInterval(function () { if (!doc.hidden) poll(); }, 10000));
  return function cleanup() {
    stopped = true; clearTimeout(retryTimer); timers.forEach(clearInterval);
    var sock = ws; ws = null; if (sock) { try { sock.close(); } catch (e) {} }
    if (xt) { try { xt.dispose(); } catch (e) {} }
    if (recog) { try { recog.abort && recog.abort(); } catch (e) {} }
    doc.removeEventListener('visibilitychange', onVisible); doc.removeEventListener('fullscreenchange', onFs);
    if (doc.fullscreenElement && doc.exitFullscreen) { try { doc.exitFullscreen(); } catch (e) {} }
    if (composer.parentNode) composer.parentNode.removeChild(composer);
    if (doc.body.classList) doc.body.classList.remove('has-composer');
  };
};
