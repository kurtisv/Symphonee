// Symphonee Mobile : modele de la page Autopilotes (fonctions pures, testees dans Node). Aucun acces reseau ni DOM.
// Les explications (etat, motif, reprise) viennent du serveur (mind/autopilot-view.js, fondees sur le code des pilotes) ; ici : formats, groupes, classement des
// taches planifiees, cartes de statistiques. Une valeur absente reste « Indisponible » ; un plafond du jour n'est jamais presente comme un objectif.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(); else root.SymAuto = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  function isNum(n) { return typeof n === 'number' && isFinite(n); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function nf(n) { return isNum(n) ? n.toLocaleString('fr-CA') : null; }
  function pctText(v) { return isNum(v) ? String(v).replace('.', ',') + ' %' : 'Indisponible'; }
  function hm(t) { var d = new Date(t); return pad(d.getHours()) + ' h ' + pad(d.getMinutes()); }
  function dateFr(t) { var d = new Date(t); return isNum(t) && !isNaN(d) ? d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + hm(t) : null; }
  function dayHm(t, now) {
    if (!isNum(t)) return null;
    var d = new Date(t), n = new Date(isNum(now) ? now : Date.now()), same = d.toDateString() === n.toDateString(), tm = new Date(n.getTime() + 86400000).toDateString() === d.toDateString();
    return (same ? 'aujourd’hui' : tm ? 'demain' : d.getDate() + ' ' + MONTHS[d.getMonth()]) + ' à ' + hm(t);
  }
  function dayFr(x) { var d = new Date(String(x).length === 10 ? x + 'T12:00:00Z' : x); return isNaN(d) ? '' : d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()]; }
  function durationFr(ms) {
    if (!isNum(ms) || ms < 0) return null;
    if (ms < 60000) return 'moins d’une minute'; var m = Math.round(ms / 60000); if (m < 60) return m + ' min';
    var h = Math.floor(m / 60), r = m % 60; if (h < 48) return h + ' h' + (r ? ' ' + pad(r) : ''); return Math.round(h / 24) + ' j';
  }
  function resumeLine(st, now) {
    if (!st) return 'Reprise : indisponible';
    if (st.autoResume === true) return st.resumeAt ? 'Reprise automatique prévue ' + dayHm(st.resumeAt, now) : 'Reprise automatique (échéance inconnue)';
    if (st.autoResume === false) return 'Pas de reprise automatique : ' + (st.needsHuman ? 'votre action est nécessaire' : 'à relancer depuis le PC');
    return st.code === 'running' ? 'Rien à reprendre : en cours' : 'Reprise : non applicable';
  }
  var GROUPS = { active: ['ok', 'Actif'], waiting: ['wait', 'En attente'], suspended: ['wait', 'Suspendu'], blocked: ['err', 'Bloqué'], disabled: ['idle', 'Désactivé'] };
  function groupView(g) { var x = GROUPS[g] || ['idle', 'Indisponible']; return { kind: x[0], label: x[1] }; }
  function counts(o) {
    var c = (o && o.counts) || {};
    return [['active', 'Actifs', 'ok'], ['waiting', 'En attente', 'wait'], ['suspended', 'Suspendus', 'wait'], ['blocked', 'Bloqués', 'err'], ['disabled', 'Désactivés', 'idle']].map(function (r) { return { id: r[0], label: r[1], kind: r[2], value: isNum(c[r[0]]) ? c[r[0]] : null }; });
  }

  // Taches planifiees : un autopilote n'est PAS une boucle planifiee ni un controle periodique. Seuls nom, planning, etat et derniere execution partent a l'ecran.
  function classifyJobs(list) {
    var out = { loops: [], checks: [], tasks: [] };
    (Array.isArray(list) ? list : []).forEach(function (j) {
      if (!j || typeof j !== 'object') return;
      var name = String(j.name || j.id || 'Sans nom'), row = { id: j.id || null, name: name.slice(0, 120), schedule: j.schedule || null, enabled: j.enabled !== false, lastRunAt: j.lastRunAt || j.lastRun || null };
      if (/contr[oô]le|v[eé]rif|surveill|check|monitor/i.test(name)) out.checks.push(row);
      else if (j.kind === 'script' || /boucle|loop|cycle/i.test(name)) out.loops.push(row);
      else out.tasks.push(row);
    });
    return out;
  }

  var STEP = { done: ['ok', 'Fait'], active: ['info', 'En cours'], pending: ['idle', 'À venir'], skipped: ['idle', 'Non nécessaire'], failed: ['err', 'Échec'], refused: ['wait', 'Refusé, correction demandée'] };
  function stepView(s) { var x = STEP[s.state] || ['idle', '']; return { id: s.id, label: s.label, state: s.state, kind: x[0], badge: x[1], detail: s.detail || null }; }
  function cycleView(steps) { return (steps || []).map(stepView); }

  var RISK = { high: ['err', 'Risque élevé'], medium: ['wait', 'Risque moyen'], low: ['ok', 'Risque faible'] };
  function riskView(info) { var x = RISK[info && info.risk] || ['idle', 'Risque inconnu']; return { kind: x[0], label: x[1], confirm: !!(info && info.confirm) }; }
  var STATUS = { waiting: ['wait', 'À traiter'], conflict: ['err', 'Conflit à trancher'], 'answered-resume-pending': ['info', 'Réponse donnée, reprise en attente'], 'question-lost': ['err', 'Question perdue'] };
  function statusView(s) { var x = STATUS[s] || ['idle', String(s || 'Inconnu')]; return { kind: x[0], label: x[1] }; }
  function isOpen(it) { return !!it && (it.status === 'waiting' || it.status === 'conflict'); }

  // Cartes de statistiques : « terminee » = reussite VERIFIEE (commit + validation finale de Codex), pas simplement boucle finie.
  function statCards(stats, period) {
    var p = stats && stats.periods && stats.periods[period];
    if (!p) return [];
    var none = !p.missions, sub = function (t) { return none ? 'Aucune mission sur cette période' : t; };
    var v = function (x) { return none ? null : x; };
    return [
      { id: 'verified', label: 'Missions réellement terminées', value: v(nf(p.verified)), sub: sub('commit présent et validé par Codex (sur ' + nf(p.missions) + ' missions)'), kind: p.verified ? 'ok' : 'err' },
      { id: 'rate', label: 'Taux de réussite', value: v(pctText(p.successRate)), sub: sub(nf(p.verified) + ' vérifiées sur ' + nf(p.closed) + ' missions closes (hors interrompues)'), kind: p.successRate > 50 ? 'ok' : p.successRate > 0 ? 'wait' : 'err' },
      { id: 'unverified', label: 'Terminées mais non vérifiées', value: v(nf(p.notVerified)), sub: sub('la boucle s’est arrêtée sans commit ou sans validation finale de Codex'), kind: p.notVerified ? 'wait' : 'ok' },
      { id: 'failed', label: 'Échecs', value: v(nf(p.failed)), sub: sub('tests en échec, plan ou code refusé par Codex, blocage'), kind: p.failed ? 'err' : 'ok' },
      { id: 'human', label: 'Interventions humaines', value: v(nf(p.ownerRequests)), sub: sub('demandes qui vous ont été posées · ' + nf(p.humanAnswers) + ' réponses données par vous (total, toutes périodes)'), kind: 'info' },
      { id: 'claude', label: 'Interventions de Claude', value: v(nf(p.claudeTakeovers)), sub: sub('missions reprises après Qwen · Claude a écrit ' + nf(p.claudeWrote) + ' missions au total'), kind: p.claudeTakeovers ? 'wait' : 'ok' },
      { id: 'qwen', label: 'Réussites autonomes de Qwen', value: v(nf(p.qwenAutonomous)), sub: sub('sur ' + nf(p.qwenMissions) + ' missions confiées à Qwen, sans reprise de Claude et validées par Codex'), kind: p.qwenAutonomous ? 'ok' : 'err' },
    ];
  }
  function missionFilters() { return [['all', 'Toutes'], ['verified', 'Réussies'], ['failed', 'Échouées'], ['suspended', 'Suspendues'], ['taken', 'Reprises par Claude']]; }
  function missionsUrl(f) {
    var q = [], add = function (k, v) { if (v !== undefined && v !== null && String(v) !== '' && v !== 'all') q.push(k + '=' + encodeURIComponent(v)); };
    f = f || {}; add('pilot', f.pilot); add('kind', f.kind); q.push('limit=' + (f.limit || 15)); q.push('offset=' + (f.offset || 0));
    return '/api/mind/missions?' + q.join('&');
  }
  return { nf: nf, pctText: pctText, dayFr: dayFr, dateFr: dateFr, dayHm: dayHm, durationFr: durationFr, resumeLine: resumeLine, groupView: groupView, counts: counts, classifyJobs: classifyJobs, cycleView: cycleView,
    riskView: riskView, statusView: statusView, isOpen: isOpen, statCards: statCards, missionFilters: missionFilters, missionsUrl: missionsUrl };
});
