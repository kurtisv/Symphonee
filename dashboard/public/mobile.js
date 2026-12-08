// Symphonee Mobile : interface telephone (meme serveur, memes donnees que le PC).
// Securite : aucun jeton, jamais d'innerHTML avec des donnees du serveur (textContent seulement).
(function () {
  'use strict';
  var content = document.getElementById('content');
  var status = document.getElementById('status');
  var buttons = Array.prototype.slice.call(document.querySelectorAll('.nav-bar .col'));
  var homeTimer = null;
  var leave = null; // nettoyage de la page module affichee (WebSocket, minuteries, zone de saisie)
  var current = 'home';
  var UI = window.SymUI; // composants (mobile-ui.js)
  var SH = window.SymHome; // modele de l'Accueil (mobile-home-model.js)
  // Page modules written as separate small files register here: window.SymMobilePages.<name> = function (M, ...) {...}
  window.SymMobilePages = window.SymMobilePages || {};

  // ---------- utilitaires d'affichage ----------
  function h(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = String(text);
    return e;
  }
  function card(title, body) {
    var c = h('section', 'card');
    c.appendChild(h('h2', null, title));
    if (body) c.appendChild(body);
    return c;
  }
  function muted(text) { return h('p', 'muted', text); }
  function pre(text) { return h('pre', null, text); }
  function row(left, right, cls) {
    var r = h('div', 'row' + (cls ? ' ' + cls : ''));
    r.appendChild(h('span', 'l', left));
    if (right !== undefined && right !== null && right !== '') r.appendChild(h('span', 'r', right));
    return r;
  }
  function list(rows, empty) {
    var d = h('div');
    if (!rows.length) d.appendChild(muted(empty || 'Rien a afficher.'));
    rows.forEach(function (x) { d.appendChild(x); });
    return d;
  }
  function loading() { var d = h('div'); d.appendChild(muted('Chargement...')); return d; }
  function clip(s, n) { s = String(s == null ? '' : s); return s.length > n ? s.slice(0, n - 1) + '...' : s; }
  function hhmm(ts) { var d = new Date(ts); return isNaN(d) ? '' : d.toLocaleTimeString('fr-CA', { hour: '2-digit', minute: '2-digit' }); }
  // Heure seule si c'est aujourd'hui, « Hier » ou la date sinon : jamais une heure sans son jour.
  function when(ts) {
    var d = new Date(ts); if (!ts || isNaN(d)) return '';
    var t = hhmm(ts), now = new Date(), day = function (x) { return new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(); };
    var diff = Math.round((day(now) - day(d)) / 86400000);
    if (diff === 0) return t;
    if (diff === 1) return 'Hier ' + t;
    return d.toLocaleDateString('fr-CA', { day: 'numeric', month: 'short' }) + ' ' + t;
  }
  function arr(x, keys) {
    if (Array.isArray(x)) return x;
    if (x && typeof x === 'object') for (var i = 0; i < (keys || []).length; i++) if (Array.isArray(x[keys[i]])) return x[keys[i]];
    return [];
  }

  // ---------- reseau (cookie de session uniquement) ----------
  function api(method, url, body) {
    var opt = { method: method, credentials: 'same-origin', headers: {} };
    if (body !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
    return fetch(url, opt).then(function (r) {
      if (r.status === 401) { window.location.replace('/remote'); throw new Error('session'); }
      return r.json().catch(function () { return null; }).then(function (j) { return { status: r.status, json: j }; });
    });
  }
  function getJson(url) { return api('GET', url).then(function (r) { return r.json; }); }
  function quiet(p) { return p.catch(function (e) { if (e && e.message === 'session') throw e; return null; }); }

  // ---------- Accueil ----------
  // Tout ce qui est affiche vient d'une reponse reelle du PC. Une source qui ne repond pas est signalee « Indisponible » ; rien n'est devine.
  // Une decision attend l'utilisateur seulement tant qu'elle est ouverte ; une decision deja repondue attend la reprise du pilote, pas l'utilisateur.
  function isOpen(it) { return it && (it.status === 'waiting' || it.status === 'conflict'); }
  function nf(n) { return typeof n === 'number' && isFinite(n) ? n.toLocaleString('fr-CA') : null; }
  function ledgerKind(outcome) { var k = UI.statusKind(outcome).kind; return k === 'idle' ? 'wait' : k; }

  // L'Accueil repond a quatre questions en moins de cinq secondes : que fait Symphonee, qu'a-t-il termine, pourquoi est-il arrete, que fera-t-il ensuite.
  // Le calcul est dans mobile-home-model.js (SymHome) ; ici seulement la lecture des sources et le dessin.
  var homeState = { period: 'today', panel: null };
  var HOME_SRC = [['facts', '/api/mind/home-facts'], ['agents', '/api/orchestrator/agents'], ['tasks', '/api/orchestrator/tasks'], ['decisions', '/api/mind/autopilot/decisions'],
    ['dayPlan', '/api/mind/day-plan'], ['jobs', '/api/jobs'], ['pending', '/api/permissions/pending']];

  function sectionTitle(text, icon) { var t = h('div', 'section-t'); if (icon) t.appendChild(UI.icon(icon, 16)); t.appendChild(h('span', null, text)); return t; }
  function kv(label, value) { var r = h('div', 'kv'); r.appendChild(h('span', 'kv-l', label)); var v = h('span', 'kv-v'); if (value && value.nodeType) v.appendChild(value); else v.textContent = String(value == null ? '—' : value); r.appendChild(v); return r; }
  function pillFor(kind, text, live) { return UI.pill(kind, text, live); }

  function periodBar(model, box) {
    var bar = h('div', 'seg'); bar.setAttribute('role', 'tablist'); bar.setAttribute('aria-label', 'Période');
    [['today', 'Aujourd’hui'], ['7d', '7 jours'], ['30d', '30 jours']].forEach(function (p) {
      var b = h('button', 'seg-b' + (homeState.period === p[0] ? ' on' : ''), p[1]); b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', homeState.period === p[0] ? 'true' : 'false');
      b.addEventListener('click', function () { homeState.period = p[0]; homeState.panel = null; loadHome(box); });
      bar.appendChild(b);
    });
    return bar;
  }

  function dashboard(k) {
    var c = h('section', 'card hero');
    var head = h('div', 'card-head'); head.appendChild(h('h2', null, 'Tableau de bord')); head.appendChild(h('span', 'small', k.periodLabel)); c.appendChild(head);
    var w = k.work;
    c.appendChild(UI.stats([
      ['Terminées · ' + k.periodLabel.toLowerCase(), k.completed, 'ok'], ['En cours', k.running, 'info'], ['En attente', k.waiting, 'wait'], ['Bloquées', k.blocked, k.blocked ? 'err' : 'ok'],
      ['Terminaux connectés', k.terminals, 'info'], ['Temps de travail autonome', w ? (w.atLeast ? '≥ ' : '') + w.text : null, 'learn']
    ]));
    var notes = k.notes.slice();
    if (w && w.atLeast) notes.push('≥ : temps mesuré depuis ' + SH.dayHm(w.since, Date.now()) + ' (démarrage de Symphonee) ; la durée avant cette heure n’est pas conservée.');
    if (!w) notes.push('Temps de travail autonome : non mesurable (aucune tâche terminée mesurée sur cette période).');
    notes.push('« En cours », « En attente » et « Bloquées » montrent l’état actuel ; seule « Terminées » suit la période.');
    notes.forEach(function (n) { c.appendChild(h('div', 'small note', n)); });
    return c;
  }

  var SHORT = { 'Découverte': 'Recherche', 'Revue du plan': 'Plan', 'Implémentation': 'Code', 'Vérification locale': 'Tests', 'Revue de code': 'Revue' };
  function stepper(m) {
    var wrap = h('div', 'steps');
    m.steps.forEach(function (label, i) {
      var state = i < m.stepIndex ? 'done' : i === m.stepIndex ? (m.parked ? 'pause' : 'now') : 'todo';
      var s = h('div', 'stp ' + state); s.appendChild(h('span', 'st')); s.appendChild(h('span', 'stl', SHORT[label] || label)); wrap.appendChild(s);
    });
    return wrap;
  }
  function missionCard(m) {
    var c = h('section', 'card mission' + (m.parked ? ' parked' : ''));
    var head = h('div', 'card-head'); head.appendChild(h('h2', null, m.project)); head.appendChild(m.parked ? pillFor('wait', 'En pause') : pillFor('info', 'En cours', true)); c.appendChild(head);
    c.appendChild(h('p', 'mission-obj', m.title || m.objective || 'Objectif indisponible.'));
    if (m.title && m.objective && m.objective !== m.title) {
      var det = h('div', 'mission-detail clamp3', m.objective), more = h('button', 'link', 'Voir le détail'); more.type = 'button';
      more.addEventListener('click', function () { var open = det.className.indexOf('clamp3') < 0; det.className = open ? 'mission-detail clamp3' : 'mission-detail'; more.textContent = open ? 'Voir le détail' : 'Réduire'; });
      c.appendChild(det); c.appendChild(more);
    }
    if (m.steps.length && m.stepIndex >= 0) c.appendChild(stepper(m));
    var ai = m.agent ? SH.aiOf(m.agent) : null, names = { qwen: 'Qwen (local)', claude: 'Claude', codex: 'Codex' };
    c.appendChild(kv('Agent responsable', m.agent ? names[ai] || m.agent : 'Aucun (pause)'));
    c.appendChild(kv('Étape', m.stageLabel + (m.since ? ' · mission depuis ' + SH.hm(m.since) : '')));
    var at = m.attempts, parts = [];
    if (at.repairsMax !== null) parts.push('Réparations ' + at.repairs + ' / ' + at.repairsMax);
    if (at.planRevisionsMax !== null) parts.push('révisions du plan ' + at.planRevisions + ' / ' + at.planRevisionsMax);
    if (parts.length) c.appendChild(kv('Tentatives', parts.join(' · ')));
    var res = h('div', 'pills');
    m.results.checks.forEach(function (x) { res.appendChild(UI.pill(x.ok ? 'ok' : 'err', (x.ok ? '✓ ' : '✗ ') + x.name)); });
    if (m.results.verifyRunning) res.appendChild(UI.pill('info', 'Vérification en cours' + (m.results.verifyCurrent ? ' : ' + m.results.verifyCurrent : ''), true));
    if (m.results.verdict) res.appendChild(UI.pill(m.results.verdict === 'PASS' ? 'ok' : 'err', 'Codex : ' + (m.results.verdict === 'PASS' ? 'validé' : m.results.verdict === 'FAIL' ? 'refusé' : m.results.verdict)));
    c.appendChild(kv('Résultats', res.children.length ? res : 'Aucun résultat pour cette étape.'));
    c.appendChild(kv('Ensuite (prévu)', m.next || 'Non déterminé'));
    return c;
  }
  function missionsBlock(ms) {
    var d = h('div');
    d.appendChild(sectionTitle('Mission actuelle', 'bolt'));
    if (!ms) { d.appendChild(card('Missions', UI.unavailable('Missions indisponibles : l’état des autopilotes n’a pas pu être lu.'))); return d; }
    ms.active.forEach(function (m) { d.appendChild(missionCard(m)); });
    if (!ms.active.length) {
      var c = h('section', 'card'); c.appendChild(h('h2', null, 'Aucune mission active'));
      ms.idle.forEach(function (i) {
        var e = h('div', 'pilot'), hd = h('div', 'pilot-head'); hd.appendChild(h('div', 'pilot-name', i.project)); hd.appendChild(pillFor('idle', 'Inactif')); e.appendChild(hd);
        e.appendChild(h('div', 'pilot-why', i.reason));
        if (i.next) e.appendChild(h('div', 'small', i.next + (i.queue > 1 ? ' (+ ' + (i.queue - 1) + ' en file)' : '')));
        c.appendChild(e);
      });
      if (!ms.idle.length) c.appendChild(muted('Aucun autopilote configuré.'));
      d.appendChild(c);
    }
    return d;
  }

  function aiCard(a) {
    var c = h('section', 'card ai ai-' + a.id), head = h('div', 'card-head');
    var t = h('div', 'ai-t'); t.appendChild(h('h2', null, a.name)); t.appendChild(h('div', 'small', a.role)); head.appendChild(t);
    head.appendChild(pillFor(a.availability.kind, a.availability.kind === 'ok' ? 'Disponible' : a.availability.kind === 'err' ? 'Indisponible' : a.availability.kind === 'wait' ? 'Limité' : 'Inconnu'));
    c.appendChild(head);
    c.appendChild(h('p', 'ai-av', a.availability.text));
    c.appendChild(kv('Mission', a.mission));
    c.appendChild(kv('Dernière activité', a.lastActivity ? SH.dayHm(a.lastActivity.at, Date.now()) + ' · ' + a.lastActivity.text : 'Aucune activité enregistrée'));
    if (a.limits.length) {
      var ul = h('ul', 'limits'), shown = a.limits.slice(0, 2), rest = a.limits.slice(2);
      shown.forEach(function (l) { ul.appendChild(h('li', null, l)); });
      c.appendChild(h('div', 'kv-l small', 'Limitations connues'));
      c.appendChild(ul);
      if (rest.length) {
        var more = h('ul', 'limits'); more.hidden = true; rest.forEach(function (l) { more.appendChild(h('li', null, l)); });
        var b = h('button', 'link', 'Voir ' + rest.length + ' de plus'); b.type = 'button';
        b.addEventListener('click', function () { more.hidden = !more.hidden; b.textContent = more.hidden ? 'Voir ' + rest.length + ' de plus' : 'Réduire'; });
        c.appendChild(more); c.appendChild(b);
      }
    }
    return c;
  }
  function aisBlock(list) {
    var d = h('div'); d.appendChild(sectionTitle('État des intelligences artificielles', 'mind'));
    list.forEach(function (a) { d.appendChild(aiCard(a)); });
    return d;
  }

  function alertCard(a) {
    var box = h('div', 'alert ' + a.level); box.setAttribute('role', a.level === 'err' ? 'alert' : 'status');
    box.appendChild(UI.icon(a.level === 'err' || a.level === 'wait' ? 'alert' : 'info', 20));
    var b = h('div', 'alert-body'); b.appendChild(h('div', 'alert-t', a.title));
    [['Cause', a.cause], ['Conséquence', a.consequence], ['Solution', a.solution]].forEach(function (x) { var l = h('div', 'alert-line'); l.appendChild(h('b', null, x[0] + ' : ')); l.appendChild(document.createTextNode(x[1])); b.appendChild(l); });
    if (a.action) { var btn = h('button', 'btn primary', a.action.label); btn.type = 'button'; btn.addEventListener('click', function () { go(a.action.go, a.id === 'decisions' ? 'decisions' : undefined); }); b.appendChild(btn); }
    box.appendChild(b);
    return box;
  }
  function alertsBlock(list) {
    var d = h('div'); d.id = 'alerts-anchor'; d.appendChild(sectionTitle('Alertes prioritaires', 'alert'));
    if (!list.length) d.appendChild(UI.alertBox('ok', 'Aucune alerte', 'Rien ne demande votre attention en ce moment.'));
    else list.slice(0, 6).forEach(function (a) { d.appendChild(alertCard(a)); });
    if (list.length > 6) d.appendChild(h('div', 'small', '+ ' + (list.length - 6) + ' autres alertes moins urgentes.'));
    return d;
  }

  function activityBlock(rows) {
    var d = h('div'); d.appendChild(sectionTitle('Activité récente', 'activity'));
    var c = h('section', 'card');
    if (!rows) c.appendChild(UI.unavailable('Activité indisponible.'));
    else c.appendChild(UI.timeline(rows.map(function (r) { return { time: SH.dayHm(r.at, Date.now()), title: r.action, text: r.agent + ' · ' + r.project + ' · ' + r.result.label, kind: r.result.kind === 'idle' ? '' : r.result.kind }; }), 'Aucune activité enregistrée.'));
    d.appendChild(c); return d;
  }

  function panelFinished(model) {
    var c = h('section', 'card'); c.appendChild(h('h2', null, 'Missions terminées · ' + model.kpis.periodLabel.toLowerCase()));
    if (!model.finished) c.appendChild(UI.unavailable('Historique indisponible.'));
    else if (!model.finished.length) c.appendChild(muted('Aucune mission terminée sur cette période.'));
    else model.finished.slice(0, 15).forEach(function (f) {
      var e = h('div', 'pilot'), hd = h('div', 'pilot-head'); hd.appendChild(h('div', 'pilot-name', clip(f.title, 90))); hd.appendChild(UI.pill('ok', 'Terminée')); e.appendChild(hd);
      e.appendChild(h('div', 'pilot-sub', f.project + ' · ' + SH.dayHm(f.at, Date.now()) + (f.commit ? ' · commit ' + f.commit : '') + (f.repairs ? ' · ' + f.repairs + ' réparation(s)' : '')));
      if (f.checks.length) { var p = h('div', 'pills'); f.checks.forEach(function (x) { p.appendChild(UI.pill('ok', '✓ ' + x)); }); e.appendChild(p); }
      c.appendChild(e);
    });
    return c;
  }
  function panelBlocked(model) {
    var c = h('section', 'card'); c.appendChild(h('h2', null, 'Blocages'));
    var bl = model.alerts.filter(function (a) { return a.level !== 'info' && !/^(partial|offline)$/.test(a.id); });
    if (!bl.length) c.appendChild(UI.alertBox('ok', 'Aucun blocage', 'Aucune tâche n’attend une limite, une décision ou une validation.'));
    else bl.forEach(function (a) { c.appendChild(alertCard(a)); });
    return c;
  }
  function quickBlock(model, inp, box) {
    var d = h('div'); d.appendChild(sectionTitle('Actions rapides', 'bolt'));
    var openDec = inp.decisions ? arr(inp.decisions, ['items']).filter(isOpen).length : null, k = model.kpis;
    var grid = h('div', 'quick');
    function tile(icon, label, sub, fn, on) {
      var b = h('button', 'qk' + (on ? ' on' : '')); b.type = 'button'; b.appendChild(UI.icon(icon, 22)); b.appendChild(h('span', 'qk-l', label)); b.appendChild(h('span', 'qk-s', sub)); b.addEventListener('click', fn); grid.appendChild(b);
    }
    tile('terminal', 'Terminaux', k.terminals === null ? 'indisponible' : k.terminals + ' connecté' + (k.terminals > 1 ? 's' : ''), function () { go('terminal'); });
    tile('check', 'Décisions', openDec === null ? 'indisponible' : openDec + ' à traiter', function () { go('autopilotes', 'decisions'); });
    tile('activity', 'Missions terminées', k.completed === null ? 'indisponible' : k.completed + ' · ' + k.periodLabel.toLowerCase(), function () { homeState.panel = homeState.panel === 'done' ? null : 'done'; renderHome(box, model, inp); }, homeState.panel === 'done');
    tile('alert', 'Blocages', k.blocked === null ? 'indisponible' : k.blocked + ' en cours', function () { homeState.panel = homeState.panel === 'blocked' ? null : 'blocked'; renderHome(box, model, inp); }, homeState.panel === 'blocked');
    d.appendChild(grid);
    if (homeState.panel === 'done') d.appendChild(panelFinished(model)); else if (homeState.panel === 'blocked') d.appendChild(panelBlocked(model));
    d.appendChild(h('div', 'small note', 'Démarrer, arrêter ou régler un autopilote se fait depuis le PC : le téléphone consulte, ouvre les terminaux et répond aux décisions.'));
    return d;
  }

  function updateHeader(hd, n) {
    var kind = hd.connection.kind;
    status.textContent = kind === 'ok' ? 'Connecté' : kind === 'wait' ? 'Partiel' : hd.connection.text === 'Session expirée' ? 'Session expirée' : 'Hors ligne';
    status.className = kind === 'ok' ? 'ok' : kind === 'wait' ? 'wait' : 'err';
    var sync = document.getElementById('sync'); if (sync) sync.textContent = hd.syncAt ? 'Synchro ' + SH.hm(hd.syncAt) : 'Aucune synchro';
    var cnt = document.getElementById('bellCount'); if (cnt) { cnt.textContent = n ? String(n) : ''; cnt.hidden = !n; }
  }

  // Les quatre questions de l'Accueil, en quatre lignes, avant tout le reste.
  function glance(rows) {
    var c = h('section', 'card glance'), ic = { doing: 'bolt', done: 'check', stopped: 'clock', next: 'chevron' };
    rows.forEach(function (r) {
      var e = h('div', 'gl-row'); e.appendChild(UI.icon(ic[r.id] || 'info', 18, 'gl-ico ' + r.kind));
      var b = h('div', 'gl-b'); b.appendChild(h('div', 'gl-l', r.label)); b.appendChild(h('div', 'gl-t', r.text)); e.appendChild(b); c.appendChild(e);
    });
    return c;
  }

  function renderHome(box, model, inp) {
    box.replaceChildren();
    if (model.summary) box.appendChild(glance(model.summary));
    box.appendChild(periodBar(model, box));
    box.appendChild(dashboard(model.kpis));
    box.appendChild(missionsBlock(model.missions));
    box.appendChild(aisBlock(model.ais));
    box.appendChild(alertsBlock(model.alerts));
    box.appendChild(activityBlock(model.activity));
    box.appendChild(quickBlock(model, inp, box));
  }

  function loadHome(box) {
    return Promise.all(HOME_SRC.map(function (s) { return quiet(getJson(s[1])); })).then(function (r) {
      if (current !== 'home') return;
      var inp = { now: Date.now(), syncAt: Date.now() };
      HOME_SRC.forEach(function (s, i) {
        var v = r[i];
        if (v && typeof v === 'object' && !Array.isArray(v) && v.error && s[0] !== 'dayPlan') v = null; // une reponse d'erreur n'est pas une donnee
        if (s[0] === 'agents') v = v ? arr(v) : null; else if (s[0] === 'tasks') v = v ? arr(v, ['tasks']) : null; else if (s[0] === 'jobs' || s[0] === 'pending') v = v ? arr(v) : null;
        inp[s[0]] = v === undefined ? null : v;
      });
      var model = SH.build(inp, { period: homeState.period });
      renderHome(box, model, inp);
      updateHeader(model.header, model.header.notifications);
    }).catch(function (e) {
      if (e && e.message === 'session') return;
      status.textContent = 'Hors ligne'; status.className = 'err';
    });
  }

  function showHome() {
    var box = h('div');
    box.appendChild(muted('Chargement…'));
    content.replaceChildren(box);
    loadHome(box);
    homeTimer = setInterval(function () { if (current === 'home') loadHome(box); }, 10000);
  }

  // ---------- Terminal ----------
  // Page dediee (mobile-terminal.js) : agents, sessions reelles, conversation et console. Elle rend une fonction de nettoyage appelee en la quittant.
  function showTerminal() { modulePage('terminal', 'Terminal'); }

  // ---------- Mind ----------
  // Memoire partagee : chiffres, recherche, apprentissages et souvenirs viennent du PC. Une source muette est signalee « indisponible ».
  // La page Mind est dans mobile-mind.js (modele : mobile-mind-model.js) : graphe agrege, evolution, progression de Qwen, lecons.
  function showMind() { modulePage('mind', 'Mind'); }

  // La page Autopilotes est dans mobile-autopilot.js (modele : mobile-autopilot-model.js) : supervision, mission, decisions, historique, statistiques.
  function showAutopilots() { modulePage('autopilotes', 'Autopilotes'); }

  // ---------- Projets ----------
  // Lecture seule : l'etat git et les pull requests viennent du PC. Une source muette est signalee, jamais remplacee par du vide.
  var FILE_ST = { M: 'Modifié', A: 'Ajouté', D: 'Supprimé', '??': 'Nouveau', R: 'Renommé', U: 'Conflit' };
  function fileStatus(x) { var k = String(x == null ? '' : x).trim(); return FILE_ST[k] || k; }
  function showProjects() {
    var box = h('div');
    content.replaceChildren(box);
    var chips = h('div', 'chips scroll'), detail = h('div');
    chips.appendChild(muted('Chargement…'));
    box.appendChild(card('Projets', chips));
    box.appendChild(detail);
    function open(name) {
      Array.prototype.forEach.call(chips.children, function (b) { b.className = 'chip' + (b.textContent === name ? ' on' : ''); });
      detail.replaceChildren(muted('Chargement…'));
      var q = '?repo=' + encodeURIComponent(name);
      Promise.all([quiet(getJson('/api/git/status' + q)), quiet(getJson('/api/git/branches' + q)), quiet(getJson('/api/git/log' + q + '&count=8')), quiet(getJson('/api/github/pulls' + q + '&state=open'))]).then(function (r) {
        detail.replaceChildren();
        var s = r[0];
        // Synthese du depot
        var hero = h('section', 'card hero'), head = h('div', 'card-head');
        head.appendChild(h('h2', null, name));
        if (s && s.branch) head.appendChild(UI.pill('info', s.branch));
        hero.appendChild(head);
        if (!s) hero.appendChild(UI.unavailable('État du dépôt indisponible.'));
        else {
          var files = arr(s.files);
          hero.appendChild(s.clean ? UI.pill('ok', 'Aucune modification') : UI.pill('wait', files.length + (files.length > 1 ? ' fichiers modifiés' : ' fichier modifié')));
          if (files.length) {
            hero.appendChild(list(files.slice(0, 12).map(function (f) { return row(clip(f.path || f.file || f.name || (typeof f === 'string' ? f : JSON.stringify(f)), 44), fileStatus(f.status || f.x)); })));
            if (files.length > 12) hero.appendChild(h('div', 'small', '+ ' + (files.length - 12) + ' autres fichiers'));
          }
        }
        detail.appendChild(hero);
        // Derniers commits
        if (!r[2]) detail.appendChild(card('Derniers commits', UI.unavailable('Historique indisponible.')));
        else detail.appendChild(card('Derniers commits', UI.timeline(arr(r[2], ['commits']).map(function (c) {
          var at = c.date || c.authorDate || c.committedAt;
          return { time: at ? when(at) : null, title: clip(c.message || c.subject || c.title || '', 80), text: String(c.hash || c.sha || '').slice(0, 7) + (c.author ? ' · ' + (c.author.name || c.author) : ''), kind: 'info' };
        }), 'Aucun commit.')));
        // Branches
        if (!r[1]) detail.appendChild(card('Branches', UI.unavailable('Branches indisponibles.')));
        else {
          var br = arr(r[1], ['branches']);
          detail.appendChild(card('Branches (' + br.length + ')', list(br.slice(0, 15).map(function (b) {
            var d = h('div', 'row'); d.appendChild(h('span', 'l', clip(typeof b === 'string' ? b : (b.name || ''), 48)));
            if (b.current) d.appendChild(UI.pill('info', 'Actuelle'));
            return d;
          }), 'Aucune branche lisible.')));
        }
        // Fichiers (lecture seule)
        var fbtn = h('button', 'btn', 'Parcourir les fichiers (lecture seule)'); fbtn.type = 'button';
        var fbox = h('div');
        fbtn.addEventListener('click', function () {
          var f = window.SymMobilePages && window.SymMobilePages.files;
          if (typeof f !== 'function') { fbox.replaceChildren(UI.unavailable('Navigateur de fichiers indisponible.')); return; }
          try { f(M, name, fbox); } catch (e) { fbox.replaceChildren(UI.alertBox('err', 'Erreur du navigateur de fichiers.')); }
        });
        detail.appendChild(card('Fichiers', (function () { var d = h('div'); d.appendChild(fbtn); d.appendChild(fbox); return d; })()));
        // Pull requests
        var prs = arr(r[3], ['pulls', 'pullRequests', 'items']);
        detail.appendChild(card('Pull requests ouvertes (' + prs.length + ')', list(prs.slice(0, 10).map(function (p) { return row('#' + p.number + ' ' + clip(p.title, 40), p.author || (p.user && p.user.login) || ''); }),
          (r[3] && r[3].error) ? 'Indisponible : ' + r[3].error : !r[3] ? 'Pull requests indisponibles.' : 'Aucune pull request ouverte.')));
      });
    }
    quiet(getJson('/api/repos')).then(function (repos) {
      var names = repos && typeof repos === 'object' ? Object.keys(repos) : [];
      chips.replaceChildren();
      if (!repos) { chips.appendChild(UI.unavailable('Projets indisponibles.')); return; }
      if (!names.length) chips.appendChild(muted('Aucun projet.'));
      names.forEach(function (n) { var b = h('button', 'chip', n); b.type = 'button'; b.addEventListener('click', function () { open(n); }); chips.appendChild(b); });
      if (names.length) open(names[0]);
    });
  }

  // Helpers given to the page modules (settings, files). Read-only API access, no token.
  var M = { h: h, card: card, muted: muted, pre: pre, row: row, list: list, clip: clip, hhmm: hhmm, when: when, arr: arr, api: api, getJson: getJson, quiet: quiet, content: content, status: status };
  function modulePage(name, title) {
    var f = window.SymMobilePages && window.SymMobilePages[name];
    if (typeof f !== 'function') { content.replaceChildren(card(title, muted('Indisponible.'))); return; }
    try { var r = f(M); if (typeof r === 'function') leave = r; } catch (e) { content.replaceChildren(card(title, muted('Cette page a rencontré une erreur.'))); }
  }

  // ---------- navigation ----------
  var pages = {
    settings: function () { modulePage('settings', 'Réglages'); }, home: showHome, terminal: showTerminal, mind: showMind, autopilotes: showAutopilots, projets: showProjects };
  // `hint` : onglet a ouvrir dans la page (ex. « decisions ») ; lu une seule fois par la page.
  function go(name, hint) {
    window.SymMobileHint = hint || null;
    if (!UI || !SH) { current = name; content.replaceChildren(card('Interface incomplète', muted('Les composants de l’interface n’ont pas pu être chargés. Rechargez la page.'))); return; }
    clearInterval(homeTimer); homeTimer = null;
    if (leave) { try { leave(); } catch (e) { /* page deja nettoyee */ } leave = null; }
    current = name;
    buttons.forEach(function (b) {
      if (b.getAttribute('data-page') === name) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    (pages[name] || pages.home)();
  }
  buttons.forEach(function (b) { b.addEventListener('click', function () { go(b.getAttribute('data-page')); }); });
  var gear = document.getElementById('gear');
  if (gear) gear.addEventListener('click', function () { go('settings'); });
  var bell = document.getElementById('bell');
  if (bell) bell.addEventListener('click', function () {
    if (current !== 'home') go('home');
    var tries = 0, t = setInterval(function () { var el = document.getElementById('alerts-anchor'); tries++; if (el) { clearInterval(t); if (el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); } else if (tries > 20) clearInterval(t); }, 150);
  });
  go('home');
})();
