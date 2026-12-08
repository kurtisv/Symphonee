// Symphonee Mobile : page Autopilotes = centre de supervision du travail autonome (Qwen, Claude, Codex). Principe : terminer les missions UNE PAR UNE.
// Tout vient de l'etat reel des pilotes (/api/mind/autopilot-view, /missions, /autopilot-stats, /autopilot-inbox). Les etats techniques (quota, waiting, error)
// sont traduits par le serveur selon leur signification reelle dans le code. Le telephone observe et REPOND aux decisions ; il ne demarre, n'arrete ni ne reprend
// un pilote (reserve au PC). Securite : DOM par textContent ; aucun jeton ni stockage navigateur ; reponse aux decisions = route existante avec confirmation si risque eleve.
window.SymMobilePages = window.SymMobilePages || {};
window.SymMobilePages.autopilotes = function (M) {
  'use strict';
  var UI = window.SymUI, A = window.SymAuto;
  if (!UI || !A) { M.content.replaceChildren(M.card('Autopilotes', M.muted('Composants indisponibles : rechargez la page.'))); return null; }
  var h = M.h, stopped = false, timers = [];
  var TABS = [['vue', 'Vue'], ['mission', 'Mission'], ['decisions', 'Décisions'], ['historique', 'Historique'], ['stats', 'Stats']];
  var hinted = window.SymMobileHint; window.SymMobileHint = null;
  var S = { tab: ['vue', 'mission', 'decisions', 'historique', 'stats'].indexOf(hinted) >= 0 ? hinted : 'vue', pilot: null, period: 'all', filter: 'all', hpilot: '', missions: [], matched: 0, offset: 0, open: {}, openDec: {}, confirm: null, pending: 0 };
  var tabsEl = h('div', 'chips scroll mind-tabs ap-tabs'), body = h('div', 'mind-body');
  tabsEl.setAttribute('role', 'tablist'); tabsEl.setAttribute('aria-label', 'Sections des autopilotes');
  M.content.replaceChildren(tabsEl, body);

  // ---------- helpers : quatre etats par bloc ----------
  function stateBox(kind, text, retry) {
    var d = h('div', 'state ' + kind); d.appendChild(h('div', 'state-t', text));
    if (retry) { var b = h('button', 'btn inline', 'Réessayer'); b.type = 'button'; b.addEventListener('click', retry); d.appendChild(b); }
    return d;
  }
  function load(box, url, render, opt) {
    opt = opt || {};
    var token = (box._tok = (box._tok || 0) + 1), done = false;
    box.replaceChildren(stateBox('loading', opt.loading || 'Chargement…'));
    function fail(msg) { if (done || stopped || box._tok !== token) return; done = true; box.replaceChildren(stateBox('err', msg, function () { load(box, url, render, opt); })); }
    var t = setTimeout(function () { fail('Le PC met trop de temps à répondre.'); }, opt.timeout || 25000); timers.push(t);
    M.api(opt.method || 'GET', url, opt.body).then(function (r) {
      clearTimeout(t); if (done || stopped || box._tok !== token) return;
      if (!r || r.status !== 200 || !r.json || r.json.error) { fail(r && r.json && r.json.error ? 'Le PC a répondu : ' + String(r.json.error).slice(0, 120) : 'Le PC n’a pas pu répondre (code ' + (r ? r.status : '?') + ').'); return; }
      done = true; var out;
      try { out = render(r.json); } catch (e) { box.replaceChildren(stateBox('err', 'Affichage impossible.', function () { load(box, url, render, opt); })); return; }
      if (out) box.replaceChildren(out); else box.replaceChildren(stateBox('empty', opt.empty || 'Rien à afficher.'));
    }).catch(function (e) { clearTimeout(t); if (e && e.message === 'session') return; fail('Pas de connexion avec le PC.'); });
  }
  function chipRow(items, current, onPick, label) {
    var row = h('div', 'chips scroll'); row.setAttribute('role', 'tablist'); row.setAttribute('aria-label', label);
    items.forEach(function (it) { var b = h('button', 'chip' + (it[0] === current ? ' on' : ''), it[1]); b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', it[0] === current ? 'true' : 'false'); b.addEventListener('click', function () { onPick(it[0]); }); row.appendChild(b); });
    return row;
  }
  function note(kind, text) { var a = h('div', 'alert ' + kind); a.appendChild(h('div', 'alert-b', text)); return a; }
  function pillRow(items) { var r = h('div', 'pillrow'); items.forEach(function (p) { if (p) r.appendChild(UI.pill(p[0], p[1])); }); return r; }
  function kv(k, v) { var d = h('div', 'ap-kv'); d.appendChild(h('span', 'ap-k', k)); d.appendChild(h('span', 'ap-v', v)); return d; }
  function section(title, child) { var c = h('section', 'card'); c.appendChild(h('h2', null, title)); if (child) c.appendChild(child); return c; }
  function stepper(steps) {
    var ol = h('ol', 'journey cycle');
    A.cycleView(steps).forEach(function (s) {
      var li = h('li', 'j-' + (s.kind === 'ok' ? 'ok' : s.kind === 'info' ? 'wait' : s.kind === 'err' ? 'err' : 'idle')); li.appendChild(h('span', 'j-dot'));
      var tx = h('span', 'j-t'); tx.appendChild(h('span', 'j-l', s.label + (s.badge ? ' · ' + s.badge : ''))); if (s.detail) tx.appendChild(h('span', 'j-w', s.detail)); li.appendChild(tx); ol.appendChild(li);
    });
    return ol;
  }
  function goTab(t, pilot) { if (pilot) S.pilot = pilot; S.tab = t; draw(); window.scrollTo && window.scrollTo(0, 0); }

  // ---------- Vue d'ensemble ----------
  function pilotCard(p, now) {
    var c = h('section', 'card ap-pilot'), g = A.groupView(p.group), st = p.state || {};
    c.appendChild(h('h2', null, p.label));
    c.appendChild(pillRow([[g.kind, g.label], p.qwen ? ['learn', 'Qwen en premier'] : null]));
    c.appendChild(h('div', 'ap-state', st.label || 'Indisponible'));
    if (st.reason) c.appendChild(h('p', 'ap-p', st.reason));
    if (st.consequence) c.appendChild(h('p', 'ap-p dim', 'Conséquence : ' + st.consequence));
    c.appendChild(kv('Reprise', A.resumeLine(st, now)));
    if (p.project) c.appendChild(kv('Projet', p.project));
    if (p.plan) c.appendChild(kv('Créneau (plan de la journée)', p.plan.slotOpen ? 'à son tour de travailler' : 'attend son tour'));
    if (p.window) c.appendChild(kv('Fenêtre de travail', p.window.start + '–' + p.window.end + (p.window.open ? ' (ouverte)' : ' (fermée)')));
    if (p.today) c.appendChild(kv('Aujourd’hui', A.nf(p.today.completed) + ' terminée(s) · ' + A.nf(p.today.discoveries) + ' recherche(s) · plafond de sécurité ' + A.nf(p.limits && p.limits.dailyCompletions) + ' (pas un objectif)'));
    if (p.active) c.appendChild(kv('Mission en cours', p.active.title));
    else if (p.queueSize) c.appendChild(kv('Prochaine mission', p.queue[0].title + (p.queueSize > 1 ? ' (+' + (p.queueSize - 1) + ')' : '')));
    if (p.openDecisions) c.appendChild(note('wait', p.openDecisions + ' décision(s) vous attendent.'));
    var b = h('button', 'btn', p.active ? 'Voir la mission' : 'Voir le détail'); b.type = 'button'; b.addEventListener('click', function () { goTab('mission', p.id); }); c.appendChild(b);
    return c;
  }
  function tabVue(root) {
    var ov = h('div'), jobs = h('div');
    root.appendChild(ov);
    load(ov, '/api/mind/autopilot-view', function (o) {
      var out = h('div');
      out.appendChild(note('info', 'Une mission à la fois : un seul pilote travaille à la fois, les autres attendent leur tour. Mieux vaut terminer une mission que d’en ouvrir plusieurs.'));
      out.appendChild(UI.stats(A.counts(o).map(function (c) { return [c.label, A.nf(c.value) || '—', c.kind]; })));
      var head = h('div', 'section-t', 'Autopilotes'); out.appendChild(head);
      if (!o.pilots.length) return stateBox('empty', 'Aucun autopilote configuré.');
      o.pilots.forEach(function (p) { out.appendChild(pilotCard(p, o.now)); });
      if (o.dayPlan) {
        var d = o.dayPlan, pace = d.pace || {}, body2 = h('div');
        body2.appendChild(kv('Plan de la journée', d.enabled ? 'actif' : 'désactivé'));
        if (pace.known) body2.appendChild(kv('Allocation du jour', String(Math.round(pace.usedToday * 10) / 10).replace('.', ',') + ' % utilisés pour ' + String(Math.round(pace.allowedToday * 10) / 10).replace('.', ',') + ' % autorisés' + (pace.ok === false ? ' (dépassée)' : '')));
        if (d.enabled && d.share && d.slot && d.slot.count > 0 && d.slot.sliceMinutes > 0) {
          var hh = d.slot.sliceMinutes / 60, hTxt = (Math.round(hh * 10) / 10).toString().replace('.', ',') + ' h';
          body2.appendChild(kv('Partage des heures ouvertes', 'à parts égales : ' + d.slot.count + (d.slot.count > 1 ? ' pilotes actifs, ' + hTxt + ' chacun' : ' pilote actif, ' + hTxt)));
          var lab = function (id) { var p = o.pilots.filter(function (x) { return x.id === id; })[0]; return p ? (p.label || p.id) : id; };
          var until = new Date(d.slot.endsAt), untilTxt = isNaN(until) ? '' : ' jusqu’à ' + until.toLocaleTimeString('fr-CA', { hour: '2-digit', minute: '2-digit' });
          if (d.slotOwner) body2.appendChild(kv('Tranche en cours', lab(d.slotOwner) + untilTxt));
          if (d.owner && d.owner !== d.slotOwner) body2.appendChild(kv('Créneau prêté à', lab(d.owner) + ' (le pilote de la tranche n’a rien à faire)'));
        }
        if (d.quiet && d.quiet.length) body2.appendChild(kv('Plages réservées à vous', d.quiet.map(function (q) { return q.start + '–' + q.end; }).join(', ')));
        out.appendChild(section('Ma journée', body2));
      }
      var ctl = h('div'); var sup = o.pilots[0] && o.pilots[0].controls;
      if (sup) {
        ctl.appendChild(h('p', 'ap-p', sup.why));
        sup.supported.forEach(function (x) { var b = h('button', 'btn'); b.type = 'button'; b.disabled = true; b.textContent = x + ' · réservé au PC'; ctl.appendChild(b); });
        out.appendChild(section('Commandes', ctl));
      }
      return out;
    }, { loading: 'Lecture des autopilotes…', timeout: 45000 });
    root.appendChild(h('div', 'section-t', 'Boucles planifiées et contrôles périodiques')); root.appendChild(jobs);
    load(jobs, '/api/jobs', function (r) {
      var c = A.classifyJobs(M.arr(r, ['jobs'])), out = h('div');
      var grp = function (title, list, emptyText) {
        var b = h('div'); if (!list.length) b.appendChild(h('p', 'small dim', emptyText));
        list.forEach(function (j) { var row = h('div', 'ap-job'); row.appendChild(h('div', 'ap-job-t', j.name)); row.appendChild(h('div', 'ap-job-s', (j.enabled ? 'Active' : 'Désactivée') + (j.schedule ? ' · ' + j.schedule : '') + (j.lastRunAt ? ' · dernier passage ' + (A.dateFr(Date.parse(j.lastRunAt) || j.lastRunAt) || '') : ''))); b.appendChild(row); });
        return section(title, b);
      };
      out.appendChild(grp('Boucles planifiées', c.loops, 'Aucune boucle planifiée.'));
      out.appendChild(grp('Contrôles périodiques', c.checks, 'Aucun contrôle périodique enregistré sur le PC.'));
      if (c.tasks.length) out.appendChild(grp('Autres tâches planifiées', c.tasks, ''));
      out.appendChild(note('info', 'Une boucle planifiée ou un contrôle périodique n’est pas un autopilote : il lance une commande ou une vérification à heure fixe, sans choisir de mission.'));
      return out;
    }, { loading: 'Lecture des tâches planifiées…', empty: 'Aucune tâche planifiée.' });
  }

  // ---------- Mission ----------
  function tabMission(root) {
    var box = h('div'); root.appendChild(box);
    load(box, '/api/mind/autopilot-view', function (o) {
      var out = h('div'), pilots = o.pilots || [];
      if (!pilots.length) return null;
      if (!S.pilot || !pilots.some(function (p) { return p.id === S.pilot; })) S.pilot = (pilots.filter(function (p) { return p.active; })[0] || pilots[0]).id;
      var holder = h('div'), paint = function () { var p = pilots.filter(function (x) { return x.id === S.pilot; })[0]; holder.replaceChildren(missionBody(p, o.now)); };
      if (pilots.length > 1) out.appendChild(chipRow(pilots.map(function (p) { return [p.id, p.label]; }), S.pilot, function (id) { S.pilot = id; draw(); }, 'Pilote'));
      out.appendChild(holder); paint(); return out;
    }, { loading: 'Lecture de la mission…', timeout: 45000, empty: 'Aucun autopilote.' });
  }
  function missionBody(p, now) {
    var out = h('div'), st = p.state || {}, g = A.groupView(p.group), a = p.active;
    var top = h('section', 'card'); top.appendChild(h('h2', null, a ? a.title : 'Aucune mission en cours'));
    top.appendChild(pillRow([[g.kind, st.label || g.label], a && a.parked ? ['wait', 'En pause'] : null]));
    if (a) {
      var obj = h('p', 'ap-p clamp3', a.objective), more = h('button', 'btn inline', 'Afficher tout'); more.type = 'button';
      more.addEventListener('click', function () { var open = obj.className === 'ap-p clamp3'; obj.className = open ? 'ap-p' : 'ap-p clamp3'; more.textContent = open ? 'Réduire' : 'Afficher tout'; });
      top.appendChild(obj); if (a.objective && a.objective.length > 160) top.appendChild(more);
      top.appendChild(kv('Projet', a.project || 'Indisponible')); top.appendChild(kv('Agent responsable', agentName(a))); top.appendChild(kv('Démarrée', a.startedAt ? A.dateFr(a.startedAt) : 'Indisponible'));
      top.appendChild(kv('Durée', a.durationMs !== null ? A.durationFr(a.durationMs) : 'Indisponible')); top.appendChild(kv('Étape actuelle', a.stageLabel || 'Indisponible'));
      top.appendChild(kv('Tentatives', 'réparations ' + a.attempts.repairs + ' sur ' + (a.attempts.repairsLimit === null ? '?' : a.attempts.repairsLimit) + ' · révisions du plan ' + a.attempts.planRevisions + ' sur ' + (a.attempts.planRevisionsLimit === null ? '?' : a.attempts.planRevisionsLimit)));
      if (a.next) top.appendChild(kv('Prochaine action', a.next));
    } else {
      top.appendChild(h('p', 'ap-p', st.reason || ''));
      if (p.queueSize) { top.appendChild(h('div', 'l-k', 'Missions en attente')); p.queue.forEach(function (q) { top.appendChild(h('p', 'ap-p', '• ' + q.title)); }); }
    }
    top.appendChild(kv('Reprise', A.resumeLine(st, now)));
    if (st.consequence) top.appendChild(kv('Conséquence', st.consequence));
    out.appendChild(top);
    if (!a) return out;
    out.appendChild(section('Cycle de travail', stepper(a.cycle)));
    var at = a.attempts, tb = h('div');
    tb.appendChild(kv('Passages de Qwen', String(at.qwenRuns))); tb.appendChild(kv('Refus de Codex', at.codexRefusals + ' sur ' + at.codexReviews + ' verdict(s)'));
    tb.appendChild(kv('Corrections demandées / faites', at.correctionsAsked + ' / ' + at.correctionsDone)); tb.appendChild(kv('Reprises par Claude', String(at.claudeTakeovers))); tb.appendChild(kv('Aides de Claude', String(at.coaching)));
    if (a.results.length) a.results.forEach(function (r) { tb.appendChild(h('p', 'ap-p', r)); });
    if (at.reasons.length) { tb.appendChild(h('div', 'l-k', 'Raisons des échecs')); at.reasons.forEach(function (r) { tb.appendChild(h('p', 'ap-p', r.who + ' : ' + r.text)); }); }
    out.appendChild(section('Tentatives', tb));
    var eb = h('div'); a.escalation.forEach(function (x) { eb.appendChild(h('p', 'ap-p', '• ' + x)); }); out.appendChild(section('Si la mission dépasse les limites', eb));
    return out;
  }
  function agentName(a) { var m = { qwen: 'Qwen', claude: 'Claude', codex: 'Codex' }; return (a.agent && (m[a.agent] || a.agent)) || a.implementer || 'Indisponible'; }

  // ---------- Decisions ----------
  function answer(it, choice, text, box) {
    box.replaceChildren(stateBox('loading', 'Envoi de votre réponse…'));
    M.api('POST', '/api/mind/autopilot/decisions/answer', { pilot: it.pilot, suspendedId: it.suspendedId, decisionId: it.decisionId, choice: choice, text: text || undefined }).then(function (r) {
      if (stopped) return;
      if (r && r.json && r.json.ok) { S.confirm = null; draw(); return; }
      box.replaceChildren(stateBox('err', 'Réponse non prise en compte : ' + (r && r.json && r.json.error ? String(r.json.error).slice(0, 120) : 'code ' + (r ? r.status : '?')), function () { draw(); }));
    }).catch(function (e) { if (e && e.message === 'session') return; box.replaceChildren(stateBox('err', 'Pas de connexion avec le PC : votre réponse n’a pas été envoyée.', function () { draw(); })); });
  }
  function decisionCard(it) {
    var c = h('section', 'card ap-dec'), info = it.info || {}, rk = A.riskView(info), stv = A.statusView(it.status);
    c.appendChild(h('h2', null, it.task || 'Mission sans titre'));
    c.appendChild(pillRow([[rk.kind, rk.label], [stv.kind, stv.label], ['idle', it.pilotLabel || it.pilot]]));
    c.appendChild(h('div', 'l-k', 'Contexte')); c.appendChild(h('p', 'ap-p', (it.categoryLabel || it.category) + (it.stage ? ' · étape : ' + it.stage : '')));
    c.appendChild(h('div', 'l-k', 'Question')); c.appendChild(h('p', 'ap-p', it.question));
    if (info.policy) { c.appendChild(h('div', 'l-k', 'Ce que fait le système')); c.appendChild(h('p', 'ap-p', info.policy)); }
    if (info.recommendation) { c.appendChild(h('div', 'l-k', 'Recommandation')); c.appendChild(h('p', 'ap-p', info.recommendation)); }
    c.appendChild(h('div', 'l-k', 'Si vous acceptez')); c.appendChild(h('p', 'ap-p', info.ifAccepted || 'Conséquence non précisée par le système.'));
    c.appendChild(h('div', 'l-k', 'Si vous refusez')); c.appendChild(h('p', 'ap-p', info.ifRefused || ''));
    if (!A.isOpen(it)) { if (it.answer) c.appendChild(h('p', 'ap-p dim', 'Votre réponse : ' + (it.answer.choice === 'allow' ? 'autorisé' : it.answer.choice === 'refuse' ? 'refusé' : String(it.answer.choice)) + '. La mission reprend à son prochain passage.')); return c; }
    var slot = h('div', 'ap-actions'), txt = null;
    if (it.allowText) { txt = h('input'); txt.type = 'text'; txt.placeholder = 'Précision (facultatif)'; txt.setAttribute('aria-label', 'Précision pour la réponse'); c.appendChild(txt); }
    (it.options || []).forEach(function (o) {
      var key = it.decisionId + ':' + o.id, risky = rk.confirm && o.id === 'allow', b = h('button', 'btn ' + (o.id === 'allow' ? (risky ? 'danger' : 'ok') : ''), o.label); b.type = 'button';
      b.addEventListener('click', function () {
        if (risky && S.confirm !== key) { S.confirm = key; b.textContent = 'Confirmer : ' + o.label; return; }
        answer(it, o.id, txt ? txt.value.trim() : '', slot);
      });
      slot.appendChild(b);
    });
    if (rk.confirm) c.appendChild(note('err', 'Opération sensible : une confirmation supplémentaire vous sera demandée avant d’autoriser.'));
    c.appendChild(slot);
    return c;
  }
  function tabDecisions(root) {
    var box = h('div'); root.appendChild(box);
    load(box, '/api/mind/autopilot-inbox', function (r) {
      var items = Array.isArray(r.items) ? r.items : [], open = items.filter(A.isOpen), rest = items.filter(function (x) { return !A.isOpen(x); }), out = h('div');
      out.appendChild(note('info', open.length ? open.length + ' décision(s) à traiter. Les opérations sensibles (suppression, secrets, contournement de vérification, déploiement, push, fusion) demandent toujours votre accord explicite.' : 'Aucune décision n’attend votre réponse.'));
      open.forEach(function (it) { out.appendChild(decisionCard(it)); });
      if (rest.length) { out.appendChild(h('div', 'section-t', 'Réponses données')); rest.forEach(function (it) { out.appendChild(decisionCard(it)); }); }
      if (Array.isArray(r.history) && r.history.length) {
        var hb = h('div'); r.history.slice(0, 8).forEach(function (x) { hb.appendChild(h('p', 'ap-p', (x.at ? (A.dateFr(Date.parse(x.at)) || '') + ' · ' : '') + (x.task || x.question || 'Décision') + ' — ' + (x.status || ''))); });
        out.appendChild(section('Historique des décisions', hb));
      }
      return out;
    }, { loading: 'Lecture des décisions…', empty: 'Aucune décision.' });
  }

  // ---------- Historique ----------
  function missionCard(m) {
    var c = h('article', 'lesson'), id = m.pilot + ':' + (m.key || m.at);
    c.appendChild(h('div', 'l-t', m.title));
    c.appendChild(pillRow([[m.kind, m.final], m.takenOver ? ['wait', 'Reprise par Claude'] : null, ['idle', m.pilot]]));
    c.appendChild(h('div', 'l-m', [m.at ? A.dateFr(m.at) : null, m.durationMs ? 'étalée sur ' + A.durationFr(m.durationMs) : null, m.implementer ? 'écrite par : ' + m.implementer : null].filter(Boolean).join(' · ')));
    if (m.why) { c.appendChild(h('div', 'l-k', m.verified ? 'Note' : 'Pourquoi')); c.appendChild(h('div', 'l-p clamp3', m.why)); }
    c.appendChild(h('div', 'l-k', 'Codex')); c.appendChild(h('div', 'l-p', m.codex.verdicts.length ? m.codex.verdicts.map(function (v) { return v === 'PASS' ? 'validé' : 'refusé'; }).join(' → ') : 'Aucun verdict enregistré'));
    c.appendChild(h('div', 'l-k', 'Tests'));
    c.appendChild(h('div', 'l-p', (m.tests.names.length ? m.tests.names.join(', ') : 'Aucun test enregistré') + (m.tests.proofFiles.length ? ' · preuve : ' + m.tests.proofFiles.join(', ') + (m.tests.failsBefore && m.tests.passesAfter ? ' (échoue avant, passe après)' : '') : '')));
    c.appendChild(h('div', 'l-k', 'Fichiers'));
    c.appendChild(h('div', 'l-p', (m.filesCited.length ? 'cités par le plan : ' + m.filesCited.join(', ') : 'aucun fichier cité') + ' · liste des fichiers modifiés non enregistrée' + (m.commit ? ' · commit ' + m.commit : '')));
    c.appendChild(h('div', 'l-k', 'Apprentissages')); c.appendChild(h('div', 'l-p', m.learned === null ? 'Non relevé' : m.learned + ' leçon(s) enregistrée(s) pendant la mission'));
    var tog = h('button', 'btn inline', S.open[id] ? 'Masquer le cycle' : 'Voir le cycle et les tentatives'); tog.type = 'button';
    var more = h('div'); more.hidden = !S.open[id];
    more.appendChild(stepper(m.cycle));
    var at = m.attempts; more.appendChild(h('p', 'ap-p', 'Tentatives : réparations ' + at.repairs + (at.repairsLimit !== null ? '/' + at.repairsLimit : '') + ' · refus de Codex ' + at.codexRefusals + ' · corrections demandées ' + at.correctionsAsked + ' · reprises de Claude ' + at.claudeTakeovers));
    at.reasons.forEach(function (r) { more.appendChild(h('p', 'ap-p dim', r.who + ' : ' + r.text)); });
    tog.addEventListener('click', function () { S.open[id] = !S.open[id]; more.hidden = !S.open[id]; tog.textContent = S.open[id] ? 'Masquer le cycle' : 'Voir le cycle et les tentatives'; });
    c.appendChild(tog); c.appendChild(more);
    return c;
  }
  function tabHistorique(root) {
    var res = h('div');
    root.appendChild(chipRow(A.missionFilters(), S.filter, function (k) { S.filter = k; draw(); }, 'Filtre'));
    var run = function (append) {
      if (!append) { S.offset = 0; S.missions = []; }
      load(res, A.missionsUrl({ kind: S.filter, offset: S.offset, limit: 15 }), function (r) {
        S.matched = r.matched; S.missions = S.missions.concat(r.items); S.offset = S.missions.length;
        var out = h('div'), c = r.counts || {};
        out.appendChild(h('p', 'small', r.total + ' missions au total · ' + (c.verified || 0) + ' réussies et vérifiées · ' + (c.notVerified || 0) + ' terminées mais non vérifiées · ' + (c.failed || 0) + ' échouées · ' + (c.taken || 0) + ' reprises par Claude'));
        if (!S.matched) return stateBox('empty', 'Aucune mission dans cette catégorie.');
        S.missions.forEach(function (m) { out.appendChild(missionCard(m)); });
        if (S.missions.length < S.matched) { var b = h('button', 'btn', 'Voir plus'); b.type = 'button'; b.addEventListener('click', function () { run(true); }); out.appendChild(b); }
        return out;
      }, { loading: 'Lecture des missions…', timeout: 30000, empty: 'Aucune mission.' });
    };
    root.appendChild(res); run(false);
  }

  // ---------- Statistiques ----------
  function tabStats(root) {
    var box = h('div'); root.appendChild(box);
    load(box, '/api/mind/autopilot-stats', function (s) {
      var out = h('div'), grid = h('div', 'kpi-grid'), per = h('div');
      var paint = function () {
        grid.replaceChildren();
        A.statCards(s, S.period).forEach(function (k) { var c = h('div', 'kpi ' + k.kind); c.appendChild(h('div', 'k-l', k.label)); c.appendChild(k.value === null ? h('div', 'k-v dim', 'Indisponible') : h('div', 'k-v', k.value)); c.appendChild(h('div', 'k-s', k.sub)); grid.appendChild(c); });
        per.replaceChildren(chipRow([['d7', '7 jours'], ['d30', '30 jours'], ['all', 'Tout']], S.period, function (k) { S.period = k; paint(); }, 'Période'));
      };
      paint(); out.appendChild(per); out.appendChild(grid);
      if (s.verifiedByDay && s.verifiedByDay.length > 1) { var c = h('div'); c.appendChild(UI.barChart(s.verifiedByDay.map(function (x) { return x.n; }), 'ok', 'Missions vérifiées par jour')); c.appendChild(h('div', 'axis', A.dayFr(s.verifiedByDay[0].day) + ' → ' + A.dayFr(s.verifiedByDay[s.verifiedByDay.length - 1].day))); out.appendChild(section('Missions vérifiées par jour', c)); }
      out.appendChild(note('info', s.note));
      return out;
    }, { loading: 'Calcul des statistiques…', timeout: 30000, empty: 'Aucune statistique.' });
  }

  // ---------- onglets ----------
  var RENDER = { vue: tabVue, mission: tabMission, decisions: tabDecisions, historique: tabHistorique, stats: tabStats };
  function draw() {
    tabsEl.replaceChildren();
    TABS.forEach(function (t) {
      var label = t[1], b = h('button', 'chip' + (t[0] === S.tab ? ' on' : ''), label); b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', t[0] === S.tab ? 'true' : 'false');
      b.addEventListener('click', function () { if (S.tab === t[0]) return; S.tab = t[0]; draw(); }); tabsEl.appendChild(b);
    });
    body.replaceChildren(); RENDER[S.tab](body);
  }
  draw();
  return function () { stopped = true; timers.forEach(clearTimeout); timers = []; };
};
