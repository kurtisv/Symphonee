// Symphonee Mobile : modele de la page Accueil. Fonctions pures : des donnees reelles du PC entrent, un modele d'affichage sort.
// REGLE : rien n'est invente. Une source muette (null) donne « indisponible » ou null, jamais 0, jamais une heure, jamais un etat suppose.
// Le meme fichier s'execute dans le navigateur (window.SymHome) et dans Node (tests).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(); else root.SymHome = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var STAGE = { discover: 'Découverte', 'plan-review': 'Revue du plan', implement: 'Implémentation', verify: 'Vérification locale', 'code-review': 'Revue de code', repair: 'Réparation', coach: 'Aide de Claude', done: 'Terminée' };
  var PARK = { credit: 'limite d’usage atteinte', quota: 'quota atteint', window: 'hors créneau du plan', restart: 'reprise après redémarrage', environment: 'environnement indisponible', 'qwen-paused': 'Qwen en pause', owner: 'en attente de votre décision' };
  var BLOCKING = { credit: 1, quota: 1, environment: 1, owner: 1 };
  var AI = { qwen: { name: 'Qwen', role: 'Exécution locale' }, claude: { name: 'Claude', role: 'Assistance, reprise et enseignement' }, codex: { name: 'Codex', role: 'Revue et validation technique' } };
  var AI_ORDER = ['qwen', 'claude', 'codex'];

  function has(v) { return v !== undefined && v !== null && v !== '' && !(typeof v === 'number' && isNaN(v)); }
  function arr(x) { return Array.isArray(x) ? x : []; }
  function clip(s, n) { s = String(s == null ? '' : s); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
  function aiOf(name) { var n = String(name || '').toLowerCase(); if (/qwen|ollama-mind|local/.test(n)) return 'qwen'; if (/claude/.test(n)) return 'claude'; if (/codex|gpt/.test(n)) return 'codex'; return null; }
  function stageLabel(s) { return s ? (STAGE[s] || String(s)) : '—'; }
  function pad(n) { return String(n).padStart(2, '0'); }
  function hm(ts) { var d = new Date(ts); return isNaN(d) ? '' : d.getHours() + ' h ' + pad(d.getMinutes()); }
  function dayHm(ts, now) {
    var d = new Date(ts); if (isNaN(d)) return '';
    var a = new Date(now), same = d.getFullYear() === a.getFullYear() && d.getMonth() === a.getMonth() && d.getDate() === a.getDate();
    if (same) return hm(ts);
    var months = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
    return d.getDate() + ' ' + months[d.getMonth()] + ' ' + hm(ts);
  }
  function dur(ms) {
    if (!(ms >= 0)) return null;
    if (ms < 60000) return Math.max(1, Math.round(ms / 1000)) + ' s';
    var m = Math.round(ms / 60000);
    return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + pad(m % 60);
  }
  function startOfDay(now) { var d = new Date(now); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); }
  function periodStart(now, period) { return period === '7d' ? now - 7 * 86400000 : period === '30d' ? now - 30 * 86400000 : startOfDay(now); }
  var PERIOD_LABEL = { today: 'Aujourd’hui', '7d': '7 jours', '30d': '30 jours' };

  function isOpen(it) { return !!it && (it.status === 'waiting' || it.status === 'conflict'); }
  function running(p) { return !!(p && p.enabled && p.active && !p.active.waitingStage); }

  // ---------- indicateurs ----------
  function kpis(inp, period) {
    var now = inp.now, start = periodStart(now, period), pilots = inp.facts ? arr(inp.facts.pilots) : null;
    var out = { period: period, periodLabel: PERIOD_LABEL[period], completed: null, running: null, waiting: null, blocked: null, terminals: null, work: null, notes: [] };
    if (pilots) {
      var done = 0, oldest = null;
      pilots.forEach(function (p) {
        arr(p.history).forEach(function (h) {
          var t = Date.parse(h.at); if (isNaN(t)) return;
          if (oldest === null || t < oldest) oldest = t;
          if (h.outcome === 'completed' && t >= start) done++;
        });
      });
      out.completed = done;
      if (oldest !== null && oldest > start && period !== 'today') out.notes.push('Historique conservé depuis le ' + dayHm(oldest, now) + ' : le total peut être incomplet.');
      out.running = pilots.filter(running).length;
      var queued = 0, parkedWait = 0, parkedBlocked = 0;
      pilots.forEach(function (p) {
        queued += arr(p.queue).length;
        if (p.active && p.active.waitingStage) { if (BLOCKING[p.active.parkReason]) parkedBlocked++; else parkedWait++; }
      });
      out.waiting = queued + parkedWait;
      var openDec = inp.decisions ? arr(inp.decisions.items).filter(isOpen).length : null;
      out.blocked = parkedBlocked + (openDec || 0);
      if (openDec === null) out.notes.push('Décisions en attente non lues : le total des tâches bloquées peut être incomplet.');
    }
    if (inp.agents) out.terminals = inp.agents.filter(function (a) { return a.alive !== false; }).length;
    // Temps de travail autonome : durees des taches confiees aux IA par les autopilotes, conservees seulement depuis le dernier demarrage de Symphonee.
    if (inp.tasks) {
      var ts = inp.tasks.filter(function (t) { return /mind-autopilot/.test(String(t.from || '')) && t.startedAt; }), total = 0, n = 0, since = null;
      ts.forEach(function (t) {
        if (since === null || t.createdAt < since) since = t.createdAt;
        if (t.completedAt && t.completedAt >= start) { total += t.completedAt - Math.max(t.startedAt, start); n++; }
      });
      if (n) out.work = { ms: total, text: dur(total), n: n, atLeast: since !== null && since > start, since: since };
    }
    return out;
  }

  // ---------- missions ----------
  function nextAction(p, now) {
    var a = p.active, pipe = arr(p.pipeline), hasVerify = pipe.indexOf('verify') >= 0;
    if (a.waitingStage) {
      var why = PARK[a.parkReason] || (a.parkReason ? String(a.parkReason) : null);
      var when = p.nextAt && p.nextAt > now ? ' vers ' + hm(p.nextAt) : '';
      return 'Reprise de « ' + stageLabel(a.waitingStage) + ' »' + when + (why ? ' (' + why + ')' : '');
    }
    var verdict = (/VERDICT:\s*(\w+)/.exec(a.reviewVerdict || '') || [])[1];
    switch (a.stage) {
      case 'discover': return 'Revue du plan par Codex';
      case 'plan-review': return 'Implémentation';
      case 'implement': return hasVerify ? 'Vérification locale' : 'Revue de code par Codex';
      case 'verify': return 'Revue de code par Codex';
      case 'code-review': return verdict === 'PASS' ? 'Validation du changement' : verdict === 'FAIL' ? 'Réparation' : 'Selon le verdict de Codex';
      case 'repair': return hasVerify ? 'Nouvelle vérification locale' : 'Nouvelle revue de code';
      case 'coach': return 'Nouvelle tentative de Qwen';
      default: return null;
    }
  }
  function agentOf(p) {
    var a = p.active; if (!a || a.waitingStage) return null;
    var last = arr(a.trace).filter(function (t) { return t.kind === 'dispatch'; }).slice(-1)[0];
    var ex = aiOf(last && last.executor) || aiOf(a.currentProvider);
    if (!ex && a.implementer && (a.stage === 'implement' || a.stage === 'repair')) ex = aiOf(a.implementer);
    return ex;
  }
  function steps(p) { return arr(p.pipeline).filter(function (s) { return s !== 'repair' && s !== 'done'; }); }
  function whyIdle(p, inp, now) {
    var dp = inp.dayPlan, openDec = inp.decisions ? arr(inp.decisions.items).filter(function (x) { return isOpen(x) && x.pilot === p.id; }) : [];
    if (!p.enabled) return 'Autopilote arrêté (activé et arrêté depuis le PC).';
    if (openDec.length) return 'En attente de votre décision (' + openDec.length + ').';
    if (dp && dp.enabled) {
      if (dp.hoursOpenNow === false) return 'Plage réservée au PC' + (dp.nextHoursOpen ? ' jusqu’à ' + hm(dp.nextHoursOpen) : '') + '.';
      if (dp.pace && dp.pace.known && dp.pace.ok === false) return dp.pace.hardStop ? 'Plafond de la limite hebdomadaire atteint (la marge est gardée pour vous).' : 'Allocation du jour consommée : reprise demain.';
      var holder = arr(dp.pilots).filter(function (q) { return q.running && q.id !== p.id; })[0];
      if (holder) return 'Cède le créneau à ' + (holder.label || holder.id) + ' (une seule tâche à la fois).';
    }
    if (p.status === 'quota') return 'Limite d’usage atteinte' + (p.nextAt && p.nextAt > now ? ' : reprise vers ' + hm(p.nextAt) : '.');
    var last = arr(p.history).slice(-1)[0];
    if (last && last.outcome === 'no-task' && Date.parse(last.at) > now - 3 * 3600000) return 'Aucune tâche trouvée à la dernière recherche (' + hm(Date.parse(last.at)) + ').';
    if (p.nextAt && p.nextAt > now) return 'Prochain passage vers ' + hm(p.nextAt) + '.';
    return 'La raison n’est pas disponible.';
  }
  function missions(inp) {
    var now = inp.now, out = { active: [], idle: [] };
    if (!inp.facts) return null;
    arr(inp.facts.pilots).forEach(function (p) {
      if (p.factsError) return;
      var project = p.repoName || p.label;
      if (p.active && p.active.plan) {
        var a = p.active, plan = a.plan, pipe = steps(p), cur = a.waitingStage || a.stage, idx = pipe.indexOf(cur === 'repair' || cur === 'coach' ? 'implement' : cur);
        var checks = a.verify && a.verify.results ? a.verify.results : [];
        var verdict = (/VERDICT:\s*(\w+)/.exec(a.reviewVerdict || '') || [])[1] || null;
        out.active.push({
          pilot: p.id, label: p.label, project: project, title: plan.title || null, objective: plan.objective || plan.title || null,
          agent: agentOf(p), parked: !!a.waitingStage, stage: cur, stageLabel: stageLabel(cur), steps: pipe.map(stageLabel), stepIndex: idx,
          since: a.startedAt || null,
          attempts: { repairs: a.repairs, repairsMax: p.limits ? p.limits.repairs : null, planRevisions: a.planRevisions, planRevisionsMax: p.limits ? p.limits.planRevisions : null },
          results: { checks: checks.map(function (r) { return { name: r.name, ok: r.ok }; }), verifyRunning: !!(a.verify && a.verify.running), verifyCurrent: a.verify && a.verify.current || null, verdict: verdict, verdictText: a.reviewVerdict || null },
          next: nextAction(p, now), parkReason: a.parkReason || null
        });
      } else if (p.active) {
        out.active.push({ pilot: p.id, label: p.label, project: project, title: null, objective: 'Recherche d’une tâche à corriger', agent: agentOf(p), parked: !!p.active.waitingStage, stage: p.active.waitingStage || p.active.stage,
          stageLabel: stageLabel(p.active.waitingStage || p.active.stage), steps: steps(p).map(stageLabel), stepIndex: steps(p).indexOf(p.active.waitingStage || p.active.stage), since: p.active.startedAt || null,
          attempts: { repairs: 0, repairsMax: null, planRevisions: 0, planRevisionsMax: null }, results: { checks: [], verifyRunning: false, verifyCurrent: null, verdict: null, verdictText: null }, next: nextAction(p, now), parkReason: p.active.parkReason || null });
      } else {
        out.idle.push({ pilot: p.id, label: p.label, project: project, reason: whyIdle(p, inp, now), next: arr(p.queue)[0] ? 'Ensuite : ' + arr(p.queue)[0].title : null, queue: arr(p.queue).length });
      }
    });
    return out;
  }

  // ---------- les trois IA ----------
  function usageLine(name, w, now) { return name + ' : ' + Math.round(w.usedPct) + ' %' + (w.resetsAt ? ' (remise à zéro ' + dayHm(w.resetsAt, now) + ')' : ''); }
  function ais(inp) {
    var now = inp.now, F = inp.facts, pilots = F ? arr(F.pilots) : [], out = [];
    AI_ORDER.forEach(function (id) {
      var meta = AI[id], card = { id: id, name: meta.name, role: meta.role, availability: { kind: 'idle', text: 'Disponibilité inconnue (mesure indisponible).' }, mission: 'Aucune mission en cours.', lastActivity: null, limits: [] };
      // mission actuelle : etape en cours confiee a cette IA
      pilots.forEach(function (p) { if (running(p) && agentOf(p) === id) card.mission = (p.repoName || p.label) + ' : ' + (p.active.plan ? clip(p.active.plan.title, 80) : 'recherche') + ' (' + stageLabel(p.active.stage) + ')'; });
      // derniere activite reelle : registre d'appels des pilotes
      var best = null;
      pilots.forEach(function (p) { Object.keys(p.lastCalls || {}).forEach(function (cli) { if (aiOf(cli) !== id) return; var c = p.lastCalls[cli]; if (!best || c.at > best.at) best = { at: c.at, stage: c.stage, outcome: c.outcome, project: p.repoName || p.label }; }); });
      // Les appels de Qwen (local) ne sont pas dans le registre d'appels : on lit aussi les evenements des pilotes.
      pilots.forEach(function (p) { arr(p.events).forEach(function (e) { var t = Date.parse(e.at); if (isNaN(t) || eventAi(e) !== id) return; if (!best || t > best.at) best = { at: t, stage: e.stage, outcome: null, project: p.repoName || p.label }; }); });
      if (best) card.lastActivity = { at: best.at, text: (best.stage ? stageLabel(best.stage) + ' · ' : '') + (best.project || '') + (best.outcome === 'completed' ? '' : best.outcome ? ' (' + best.outcome + ')' : '') };
      if (!F) { out.push(card); return; }
      var parkedCredit = pilots.filter(function (p) { return p.active && p.active.waitingStage && (p.active.parkReason === 'credit' || p.status === 'quota'); })[0];
      var budgetLines = pilots.map(function (p) { var b = p.budget && p.budget.byProvider; var k = b && Object.keys(b).filter(function (c) { return aiOf(c) === id; })[0]; return k ? b[k] : null; }).filter(Boolean);
      if (budgetLines.length) { var calls = 0, tok = 0; budgetLines.forEach(function (b) { calls += b.calls || 0; tok += b.tokens || 0; }); card.limits.push('Aujourd’hui : ' + calls + (calls > 1 ? ' appels' : ' appel') + (tok ? ', ' + Math.round(tok / 1000) + ' k jetons' : '') + '.'); }
      if (id === 'qwen') {
        var q = F.ai && F.ai.qwen;
        if (!q) card.availability = { kind: 'idle', text: 'État de LM Studio non lu.' };
        else if (!q.reachable) card.availability = { kind: 'err', text: 'Indisponible : ' + (q.error || 'LM Studio injoignable') + '.' };
        else if (q.loaded && q.loaded.length) { card.availability = { kind: 'ok', text: q.loaded[0].id + ' chargé' + (q.loaded[0].context ? ' · contexte ' + q.loaded[0].context + ' jetons' : '') + '.' }; if (q.loaded[0].context) card.limits.push('Contexte limité à ' + q.loaded[0].context + ' jetons.'); }
        else card.availability = { kind: 'wait', text: 'LM Studio répond, mais aucun modèle n’est chargé.' };
        var qs = pilots.map(function (p) { return p.qwen; }).filter(Boolean)[0];
        if (qs) { card.limits.push('Jusqu’à ' + qs.maxFiles + ' fichiers et ' + Math.round(qs.maxBytes / 1000) + ' Ko par tâche.'); card.limits.push(qs.maxRepairs + ' réparations et ' + qs.maxResumes + ' reprises au maximum.'); }
        card.limits.push('Ne valide jamais son propre travail : la revue est faite par Codex.');
      } else {
        var r = F.ai && F.ai[id];
        if (parkedCredit && id === 'claude') card.availability = { kind: 'wait', text: 'Limite atteinte' + (parkedCredit.nextAt && parkedCredit.nextAt > now ? ' : reprise vers ' + hm(parkedCredit.nextAt) : '') + '.' };
        else if (!r || !r.ok) card.availability = { kind: 'idle', text: 'Disponibilité inconnue : ' + ((r && r.error) || 'mesure indisponible') + '.' };
        else {
          var over = arr(r.windows).filter(function (w) { return w.usedPct >= 100; })[0];
          if (over || r.reached) card.availability = { kind: 'err', text: 'Limite atteinte (' + (over ? over.name : r.reached) + ').' };
          else card.availability = { kind: 'ok', text: 'Utilisé : ' + arr(r.windows).map(function (w) { return w.name + ' ' + Math.round(w.usedPct) + ' %'; }).join(' · ') + (r.ageMin > 30 ? ' (mesure datée de ' + r.ageMin + ' min)' : '') + '.' };
        }
        if (r && r.ok) arr(r.windows).forEach(function (w) { card.limits.push(usageLine('Limite ' + w.name, w, now)); });
        if (id === 'claude') { var dp = inp.dayPlan; if (dp && dp.enabled && dp.pace && dp.pace.known) card.limits.push('Les pilotes s’arrêtent à ' + dp.pace.ceiling + ' % de la limite 7 jours (marge de ' + dp.reservePct + ' % pour vous).'); }
        if (id === 'codex') card.limits.push('Relit et valide : n’écrit jamais le code.');
      }
      out.push(card);
    });
    return out;
  }

  // ---------- alertes prioritaires ----------
  var LEVEL = { err: 0, wait: 1, info: 2 };
  function alerts(inp) {
    var now = inp.now, F = inp.facts, pilots = F ? arr(F.pilots) : [], list = [];
    function add(a) { a.order = list.length; list.push(a); }
    var silent = ['facts', 'agents', 'tasks', 'decisions', 'dayPlan', 'jobs', 'pending'].filter(function (k) { return !inp[k]; });
    if (inp.sessionLost) add({ id: 'session', level: 'err', title: 'Session expirée', cause: 'Le PC ne reconnaît plus ce téléphone.', consequence: 'Plus aucune donnée ne peut être lue.', solution: 'Se reconnecter avec le code d’appairage.' });
    else if (silent.length === 7) add({ id: 'offline', level: 'err', title: 'Le PC ne répond pas', cause: 'Aucune des sources de Symphonee n’a répondu.', consequence: 'Les données affichées ne sont pas à jour.', solution: 'Vérifier que Symphonee est lancé sur le PC et que le téléphone est sur le même réseau privé.' });
    else if (silent.length) add({ id: 'partial', level: 'wait', title: 'Connexion partielle', cause: silent.length + ' source(s) n’ont pas répondu : ' + silent.join(', ') + '.', consequence: 'Certaines informations sont marquées « indisponible ».', solution: 'Elles reviennent seules au prochain rafraîchissement.' });
    pilots.forEach(function (p) {
      var a = p.active;
      if (p.factsError) add({ id: 'facts-' + p.id, level: 'wait', title: p.label + ' : état illisible', cause: p.factsError, consequence: 'Ce pilote n’est pas affiché.', solution: 'Consulter le journal du PC.' });
      if (p.error) add({ id: 'err-' + p.id, level: 'err', title: p.label + ' : erreur', cause: p.error, consequence: 'Le pilote peut être arrêté.', solution: 'Consulter l’autopilote sur le PC.' });
      if ((a && a.waitingStage && (a.parkReason === 'credit' || a.parkReason === 'quota')) || p.status === 'quota') {
        var ev = arr(p.events).filter(function (e) { return e.kind === 'credit'; })[0];
        add({ id: 'credit-' + p.id, level: 'wait', title: p.label + ' : limite d’usage atteinte', cause: ev ? clip(ev.msg, 170) : 'Le fournisseur a signalé une limite d’usage.', consequence: a && a.plan ? 'La tâche « ' + clip(a.plan.title, 70) + ' » est en pause.' : 'Le pilote ne peut pas démarrer de nouvelle étape.',
          solution: p.nextAt && p.nextAt > now ? 'Reprise automatique vers ' + hm(p.nextAt) + '.' : 'Attendre la remise à zéro de la limite.' });
      }
      if (a && a.waitingStage && a.parkReason === 'qwen-paused') add({ id: 'qwen-' + p.id, level: 'wait', title: p.label + ' : Qwen en pause', cause: 'Le modèle local a été interrompu (panne ou limite de pas).', consequence: 'L’étape « ' + stageLabel(a.waitingStage) + ' » attend.', solution: 'Reprise automatique' + (p.nextAt && p.nextAt > now ? ' vers ' + hm(p.nextAt) : '') + '.' });
      var b = p.budget;
      if (b && (b.remainingCalls === 0 || (b.dailyTokenBudget && b.remainingTokenBudget !== null && b.remainingTokenBudget < b.dailyTokenBudget * 0.1))) add({ id: 'budget-' + p.id, level: 'wait', title: p.label + ' : budget du jour presque épuisé', cause: b.remainingCalls + ' appel(s) et ' + Math.round((b.remainingTokenBudget || 0) / 1000) + ' k jetons restants.', consequence: 'Aucune nouvelle étape ne démarre une fois le budget épuisé.', solution: 'Le budget revient demain.' });
    });
    var q = F && F.ai && F.ai.qwen;
    if (q && !q.reachable && pilots.some(function (p) { return p.qwen; })) add({ id: 'qwen-down', level: 'err', title: 'Qwen indisponible', cause: q.error || 'LM Studio injoignable.', consequence: 'Le développement local est arrêté.', solution: 'Démarrer LM Studio sur le PC et charger le modèle.' });
    ['claude', 'codex'].forEach(function (id) {
      var r = F && F.ai && F.ai[id];
      if (r && r.ok) { var hi = arr(r.windows).filter(function (w) { return w.usedPct >= 90; })[0]; if (hi) add({ id: 'usage-' + id, level: hi.usedPct >= 100 ? 'err' : 'wait', title: AI[id].name + ' : ' + Math.round(hi.usedPct) + ' % de la limite ' + hi.name, cause: 'La mesure d’usage approche ou atteint le plafond.', consequence: 'Les étapes confiées à ' + AI[id].name + ' peuvent s’arrêter.', solution: hi.resetsAt ? 'Remise à zéro ' + dayHm(hi.resetsAt, now) + '.' : 'Attendre la remise à zéro.' }); }
    });
    var dp = inp.dayPlan;
    if (dp && dp.enabled && dp.pace && dp.pace.known && dp.pace.ok === false) add({ id: 'pace', level: 'wait', title: dp.pace.hardStop ? 'Plafond hebdomadaire atteint' : 'Allocation du jour consommée', cause: 'Les pilotes ont atteint ' + (dp.pace.hardStop ? dp.pace.ceiling + ' % de la limite 7 jours.' : 'leur part de la limite pour aujourd’hui.'), consequence: 'Aucune nouvelle étape ne démarre ; les étapes en cours se terminent.', solution: dp.pace.hardStop ? 'Reprise après la remise à zéro du ' + dayHm(dp.pace.resetsAt, now) + '.' : 'Reprise demain matin.' });
    var openDec = inp.decisions ? arr(inp.decisions.items).filter(isOpen) : [];
    if (openDec.length) add({ id: 'decisions', level: 'wait', title: openDec.length + (openDec.length > 1 ? ' autorisations requises' : ' autorisation requise'), cause: (openDec[0].pilotLabel || openDec[0].pilot || '') + ' : ' + clip(openDec[0].question, 150), consequence: 'La tâche est mise de côté ; le pilote continue avec une autre.', solution: 'Répondre dans « Mes décisions ».', action: { label: 'Répondre', go: 'autopilotes' } });
    var pend = inp.pending ? arr(inp.pending) : [];
    if (pend.length) add({ id: 'pending', level: 'wait', title: pend.length + (pend.length > 1 ? ' actions à valider sur le PC' : ' action à valider sur le PC'), cause: clip(((pend[0].action && pend[0].action.type) || '?') + ' : ' + ((pend[0].action && pend[0].action.value) || ''), 150), consequence: 'Rien n’est exécuté tant que vous n’avez pas validé.', solution: 'Valider ou refuser sur le PC (jamais depuis le téléphone).' });
    arr(inp.jobs).forEach(function (j) {
      var lr = j.lastRun; if (j.enabled === false || !lr || (lr.status !== 'error' && lr.status !== 'failed')) return;
      add({ id: 'job-' + j.id, level: 'wait', title: 'Boucle « ' + clip(j.name || j.id, 50) + ' » en erreur', cause: lr.tail ? clip(lr.tail, 150) : 'Le dernier passage s’est terminé en erreur.', consequence: 'Ce passage n’a pas abouti.', solution: 'Consulter le journal de la boucle sur le PC.' });
    });
    list.sort(function (x, y) { return LEVEL[x.level] - LEVEL[y.level] || x.order - y.order; });
    return list;
  }

  // ---------- activite recente ----------
  // Quelle IA est a l'origine d'un evenement (null si c'est l'autopilote ou un controle local).
  function eventAi(e) {
    var a = aiOf(e.cli); if (a) return a;
    // « Qwen not used for ... » = l'autopilote a decide de NE PAS utiliser Qwen : ce n'est pas une activite de Qwen.
    if (e.kind === 'qwen') return /not used/i.test(e.msg) ? null : 'qwen';
    if (e.kind === 'decision' && /codex/i.test(e.msg)) return 'codex';
    return null;
  }
  function eventAgent(e) {
    var a = eventAi(e); if (a) return AI[a].name;
    if (e.kind === 'verify') return 'Contrôles locaux';
    if (/claude/i.test(e.msg) && e.kind !== 'lesson') return 'Claude';
    if (/codex/i.test(e.msg) && e.kind !== 'lesson') return 'Codex';
    return 'Autopilote';
  }
  // Messages techniques anglais frequents, traduits ; tout le reste est montre tel quel.
  function frMsg(m) {
    var x;
    if ((x = /^Codex (plan|code) review: (PASS|FAIL)/.exec(m))) return 'Revue ' + (x[1] === 'plan' ? 'du plan' : 'de code') + ' par Codex : ' + (x[2] === 'PASS' ? 'validée' : 'refusée');
    if ((x = /^Local verification (PASSED|FAILED|started)\s*:?\s*(.*)$/.exec(m))) return 'Vérification locale ' + (x[1] === 'PASSED' ? 'réussie' : x[1] === 'FAILED' ? 'échouée' : 'lancée') + (x[2] ? ' : ' + x[2] : '');
    if ((x = /^Decision dec_\w+ accord\s*:\s*la tache reprend\s*\(?(.*?)\)?$/.exec(m))) return 'Décision reçue : la tâche reprend' + (x[1] ? ' (' + x[1] + ')' : '');
    if ((x = /^Qwen not used for (\w[\w-]*):\s*(.*)$/.exec(m))) return 'Qwen non utilisé pour « ' + stageLabel(x[1]) + ' » : ' + x[2];
    if (/^Qwen \(local\) develops in its isolated worktree/.test(m)) return 'Qwen développe dans un espace de travail isolé';
    if ((x = /^Restart during (\w[\w-]*): automatic resume (\d+\/\d+)/.exec(m))) return 'Redémarrage pendant « ' + stageLabel(x[1]) + ' » : reprise automatique ' + x[2];
    if ((x = /^Day plan: no slot for this pilot now/.exec(m))) return 'Plan de la journée : ce pilote cède le créneau';
    return m;
  }
  function eventResult(e) {
    var m = String(e.msg || '');
    switch (e.kind) {
      case 'decision': return /PASS/.test(m) ? { kind: 'ok', label: 'Validé' } : /FAIL|NO-GO/.test(m) ? { kind: 'err', label: 'Refusé' } : { kind: 'info', label: 'Avis' };
      case 'verify': return /PASSED/.test(m) ? { kind: 'ok', label: 'Réussie' } : /FAILED/.test(m) ? { kind: 'err', label: 'Échec' } : { kind: 'info', label: 'En cours' };
      case 'complete': return /^completed/.test(m) ? { kind: 'ok', label: 'Terminée' } : /no-task/.test(m) ? { kind: 'idle', label: 'Rien à faire' } : { kind: 'err', label: /review-rejected/.test(m) ? 'Rejetée' : /verify-failed/.test(m) ? 'Vérification échouée' : /plan-rejected/.test(m) ? 'Plan refusé' : 'Archivée' };
      case 'credit': return { kind: 'wait', label: 'Limite' };
      case 'owner': return { kind: 'info', label: 'Décision' };
      case 'lesson': return { kind: 'learn', label: 'Leçon' };
      case 'dispatch': return { kind: 'info', label: 'Lancée' };
      case 'resumed': return { kind: 'ok', label: 'Reprise' };
      case 'schedule': return { kind: 'idle', label: 'Planifié' };
      default: return { kind: 'info', label: 'Info' };
    }
  }
  function eventAction(e, agent) {
    var m = String(e.msg || '');
    if (e.kind === 'dispatch') return 'Étape « ' + stageLabel(e.stage) + ' » confiée à ' + agent;
    if (e.kind === 'complete') return 'Tâche : ' + clip(m.replace(/^[a-z-]+:\s*/i, ''), 90);
    return clip(frMsg(m), 120);
  }
  function activity(inp, limit) {
    if (!inp.facts) return null;
    var rows = [];
    arr(inp.facts.pilots).forEach(function (p) { arr(p.events).forEach(function (e) { var t = Date.parse(e.at); if (isNaN(t)) return; var ag = eventAgent(e); rows.push({ at: t, agent: ag, project: p.repoName || p.label, action: eventAction(e, ag), result: eventResult(e), kind: e.kind }); }); });
    rows.sort(function (a, b) { return b.at - a.at; });
    return rows.slice(0, limit || 12);
  }

  // ---------- missions terminees et blocages ----------
  function finished(inp, period) {
    if (!inp.facts) return null;
    var start = periodStart(inp.now, period), rows = [];
    arr(inp.facts.pilots).forEach(function (p) { arr(p.history).forEach(function (h) { var t = Date.parse(h.at); if (h.outcome === 'completed' && !isNaN(t) && t >= start) rows.push({ at: t, title: h.title, project: p.repoName || p.label, commit: h.commit, checks: arr(h.verified), repairs: h.repairs }); }); });
    rows.sort(function (a, b) { return b.at - a.at; });
    return rows;
  }

  // ---------- synthese en quatre lignes : que fait Symphonee, qu'a-t-il termine, pourquoi est-il a l'arret, que fera-t-il ensuite ----------
  function summary(inp) {
    var ms = missions(inp); if (!ms) return null;
    var running = ms.active.filter(function (m) { return !m.parked; }), parked = ms.active.filter(function (m) { return m.parked; });
    var done = kpis(inp, 'today').completed;
    var doing = running.length ? running.map(function (m) { return m.project + ' : ' + m.stageLabel + (m.agent && AI[m.agent] ? ' (' + AI[m.agent].name + ')' : ''); }).join(' · ') : 'Aucune mission en cours.';
    var stopped = parked.map(function (m) { return m.project + ' : ' + m.next; }).concat(ms.idle.map(function (i) { return i.project + ' : ' + i.reason; }));
    var nxt = (running[0] && running[0].next) || (parked[0] && parked[0].next) || (ms.idle[0] && ms.idle[0].next) || null;
    return [
      { id: 'doing', label: 'En ce moment', text: doing, kind: running.length ? 'info' : 'idle' },
      { id: 'done', label: 'Terminé aujourd’hui', text: done === null ? 'Indisponible' : done === 0 ? 'Aucune tâche terminée pour le moment.' : done + (done > 1 ? ' tâches terminées.' : ' tâche terminée.'), kind: done ? 'ok' : 'idle' },
      { id: 'stopped', label: 'À l’arrêt', text: stopped.length ? stopped.slice(0, 2).join(' · ') + (stopped.length > 2 ? ' (+ ' + (stopped.length - 2) + ')' : '') : 'Rien n’est arrêté.', kind: stopped.length ? 'wait' : 'ok' },
      { id: 'next', label: 'Ensuite', text: nxt || 'Non déterminé.', kind: 'idle' }
    ];
  }

  function header(inp) {
    var keys = ['facts', 'agents', 'tasks', 'decisions', 'dayPlan', 'jobs', 'pending'], ok = keys.filter(function (k) { return inp[k]; }).length;
    var al = alerts(inp), n = al.filter(function (a) { return a.level !== 'info'; }).length;
    var conn = inp.sessionLost ? { kind: 'err', text: 'Session expirée' } : ok === 0 ? { kind: 'err', text: 'PC injoignable' } : ok < keys.length ? { kind: 'wait', text: 'Connexion partielle' } : { kind: 'ok', text: 'Connecté au PC' };
    return { connection: conn, syncAt: ok ? inp.syncAt || null : null, notifications: n };
  }

  function build(inp, opts) {
    opts = opts || {}; var period = opts.period || 'today';
    return { header: header(inp), summary: summary(inp), kpis: kpis(inp, period), missions: missions(inp), ais: ais(inp), alerts: alerts(inp), activity: activity(inp, 12), finished: finished(inp, period), period: period };
  }

  return { build: build, summary: summary, kpis: kpis, missions: missions, ais: ais, alerts: alerts, activity: activity, finished: finished, header: header, periodStart: periodStart, aiOf: aiOf, stageLabel: stageLabel, hm: hm, dayHm: dayHm, dur: dur, PERIOD_LABEL: PERIOD_LABEL };
});
