// Symphonee Mobile : modele de la page Mind (fonctions pures, testees dans Node). Aucun acces reseau ni DOM ici.
// Regle d'honnetete : une mesure absente reste « Indisponible » avec sa raison ; une moyenne ne depasse jamais les evenements reels ;
// la taille de la memoire n'est jamais presentee comme une preuve d'autonomie de Qwen.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(); else root.SymMind = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  function isNum(n) { return typeof n === 'number' && isFinite(n); }
  function nf(n) { return isNum(n) ? n.toLocaleString('fr-CA') : null; }
  function pctText(v) { return isNum(v) ? String(v).replace('.', ',') + ' %' : 'Indisponible'; }
  // '2026-11-14' (jour UTC) ou horodatage -> « 14 nov. »
  function dayFr(x) {
    var d = typeof x === 'number' ? new Date(x) : new Date(String(x).length === 10 ? x + 'T12:00:00Z' : x);
    if (isNaN(d)) return '';
    return d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()];
  }
  function dateTimeFr(ts) {
    var d = new Date(ts); if (!isNum(ts) || isNaN(d)) return null;
    return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + (d.getHours() < 10 ? '0' : '') + d.getHours() + ' h ' + (d.getMinutes() < 10 ? '0' : '') + d.getMinutes();
  }
  function ago(ts, now) {
    if (!isNum(ts)) return null; var s = Math.max(0, Math.round(((isNum(now) ? now : Date.now()) - ts) / 1000));
    if (s < 90) return 'à l’instant'; if (s < 5400) return 'il y a ' + Math.round(s / 60) + ' min';
    if (s < 129600) return 'il y a ' + Math.round(s / 3600) + ' h'; return 'il y a ' + Math.round(s / 86400) + ' j';
  }

  // ---------- Progression de Qwen ----------
  var VERDICT = { none: ['err', 'Aucune autonomie démontrée'], declining: ['err', 'En recul'], flat: ['wait', 'Pas d’amélioration démontrée'], improving: ['ok', 'En progrès'], insufficient: ['idle', 'Trop tôt pour conclure'] };
  function verdictView(v) {
    var x = v && VERDICT[v.level] || ['idle', 'Indisponible'];
    return { kind: x[0], label: x[1], text: v && v.text ? v.text : 'Aucune mesure disponible.' };
  }
  var PERIODS = [['d7', '7 jours'], ['d30', '30 jours'], ['d90', '90 jours'], ['all', 'Tout']];
  function kpis(progress, period) {
    var p = progress && progress.periods && progress.periods[period];
    if (!p) return [];
    p = Object.assign({ lessonsReused: {}, repeatedErrors: {}, codex: {} }, p);
    var none = !p.missions, empty = 'Aucune mission sur cette période';
    var v = function (val, sub, kind, text) { return { value: none ? null : val, sub: none ? empty : sub, kind: none ? 'idle' : kind, text: text || null }; };
    var s = function (n, one, many) { return nf(n) + ' ' + (n > 1 ? many : one); };
    var un = progress.unavailable || {};
    return [
      Object.assign({ id: 'solo', label: 'Réussite sans Claude' }, v(pctText(p.soloRate), s(p.soloCompleted, 'mission terminée par Qwen seul', 'missions terminées par Qwen seul') + ' sur ' + nf(p.missions), p.soloRate > 0 ? 'ok' : 'err')),
      Object.assign({ id: 'done', label: 'Missions terminées' }, v(nf(p.completed), 'sur ' + s(p.missions, 'mission confiée à Qwen', 'missions confiées à Qwen') + ' (Claude a repris ' + nf(p.handedBack) + ')', p.completed > 0 ? 'info' : 'err')),
      Object.assign({ id: 'corrections', label: 'Corrections reçues' }, v(nf(p.corrections), 'réparations faites par Claude sur son travail', 'wait')),
      Object.assign({ id: 'lessons', label: 'Leçons enregistrées' }, v(nf(p.lessonsRecorded), 'blocages de Qwen et aides de Claude', 'learn')),
      Object.assign({ id: 'reused', label: 'Leçons réutilisées' }, v(nf(p.lessonsReused.missions), 'missions où des leçons lui ont été montrées · ' + nf(p.lessonsReused.completed) + ' terminées, ' + nf(p.lessonsReused.soloCompleted) + ' par Qwen seul', 'learn')),
      Object.assign({ id: 'repeats', label: 'Erreurs répétées' }, v(pctText(p.repeatedErrors.rate), nf(p.repeatedErrors.repeated) + ' sur ' + nf(p.repeatedErrors.of) + ' blocages revus plus d’une fois', p.repeatedErrors.rate > 50 ? 'err' : 'wait')),
      Object.assign({ id: 'takeovers', label: 'Reprises par Claude' }, v(nf(p.takeovers), 'sur ' + s(p.missions, 'mission', 'missions'), p.takeovers > 0 ? 'wait' : 'ok')),
      Object.assign({ id: 'codex', label: 'Validation par Codex' }, v(pctText(p.codex.rate), nf(p.codex.firstPass) + ' validées du premier coup sur ' + nf(p.codex.reviewed) + ' relues', p.codex.rate > 0 ? 'ok' : 'err')),
      { id: 'tokens', label: 'Jetons Claude économisés', value: null, sub: un.claudeTokensSaved || 'Non mesurable.', kind: 'idle', unavailable: true },
    ];
  }
  function weeklyRows(progress) {
    return ((progress && progress.weekly) || []).map(function (w) {
      return { week: w.week, label: 'Semaine du ' + dayFr(w.week), missions: w.missions, solo: w.soloCompleted, takeovers: w.takeovers, soloRate: w.soloRate, codexRate: w.codexRate, codexReviewed: w.codexReviewed };
    });
  }
  // Une tendance n'est donnee qu'avec au moins deux semaines de mesures.
  function trend(rows, key) {
    var pts = rows.filter(function (r) { return isNum(r[key]); });
    if (pts.length < 2) return { kind: 'idle', text: 'Une seule semaine mesurée : pas de tendance.' };
    var a = pts[0][key], b = pts[pts.length - 1][key], d = Math.round((b - a) * 10) / 10;
    if (d > 5) return { kind: 'ok', text: 'En hausse : ' + pctText(a) + ' → ' + pctText(b) };
    if (d < -5) return { kind: 'err', text: 'En baisse : ' + pctText(a) + ' → ' + pctText(b) };
    return { kind: 'wait', text: 'Stable : ' + pctText(a) + ' → ' + pctText(b) };
  }

  // ---------- Evolution ----------
  var SERIES = [['created', 'info'], ['cards', 'learn'], ['lessonsNew', 'learn'], ['updated', 'wait'], ['validated', 'ok'], ['removed', 'idle']];
  function evolutionCards(ev, days) {
    if (!ev || !ev.series || !Array.isArray(ev.days)) return [];
    var n = Math.min(days, ev.days.length), start = ev.days.length - n, from = ev.days[start];
    return SERIES.map(function (pair) {
      var s = ev.series[pair[0]]; if (!s) return null;
      if (s.unavailable || !Array.isArray(s.values)) return { id: pair[0], label: s.label, kind: 'idle', unavailable: s.unavailable || 'Indisponible.' };
      var vals = s.values.slice(start), total = vals.reduce(function (a, b) { return a + b; }, 0);
      var late = s.since && s.since > from;
      return { id: pair[0], label: s.label, kind: pair[1], values: vals, total: total, from: from, to: ev.days[ev.days.length - 1], since: s.since,
        note: late ? 'Données disponibles depuis le ' + dayFr(s.since) + ' : avant, rien n’était enregistré.' : null, source: s.source, empty: total === 0 };
    }).filter(Boolean);
  }

  // ---------- Graphe : positions (deterministes) ----------
  function clusterLayout(clusters, W, H) {
    var list = clusters || [], max = list.reduce(function (m, c) { return Math.max(m, c.size); }, 1), cx = W / 2, cy = H / 2, out = [];
    var inner = Math.min(4, list.length), outer = Math.max(0, list.length - inner);
    list.forEach(function (c, i) {
      var r = 13 + 24 * Math.sqrt(c.size / max), ring = i < inner, n = ring ? inner : outer, k = ring ? i : i - inner;
      var a = (k / Math.max(1, n)) * 2 * Math.PI - Math.PI / 2 + (ring ? 0 : Math.PI / Math.max(2, n)), rx = ring ? W * 0.17 : W * 0.37, ry = ring ? H * 0.17 : H * 0.39;
      out.push({ id: c.id, x: Math.round((cx + rx * Math.cos(a)) * 10) / 10, y: Math.round((cy + ry * Math.sin(a)) * 10) / 10, r: Math.round(r * 10) / 10, size: c.size, label: c.label, kind: c.kind });
    });
    return out;
  }
  function nodeLayout(nodes, W, H) {
    var list = (nodes || []).slice().sort(function (a, b) { return b.degree - a.degree; }), out = [];
    list.forEach(function (n, i) {
      if (i === 0) { out.push({ id: n.id, x: W / 2, y: H / 2, r: 12, label: n.label, kind: n.kind, degree: n.degree }); return; }
      var rest = list.length - 1, ring2 = rest > 14 && i > 14, idx = ring2 ? i - 15 : i - 1, cnt = ring2 ? rest - 14 : Math.min(rest, 14);
      var a = (idx / cnt) * 2 * Math.PI - Math.PI / 2 + (ring2 ? Math.PI / cnt : 0), rx = W * (ring2 ? 0.44 : 0.3), ry = H * (ring2 ? 0.45 : 0.31);
      out.push({ id: n.id, x: Math.round((W / 2 + rx * Math.cos(a)) * 10) / 10, y: Math.round((H / 2 + ry * Math.sin(a)) * 10) / 10, r: 6 + Math.min(6, Math.log10(1 + n.degree)), label: n.label, kind: n.kind, degree: n.degree });
    });
    return out;
  }
  var KIND_FR = { code: 'Code', concept: 'Concept', doc: 'Document', conversation: 'Conversation', drawer: 'Échange', memory: 'Mémoire', note: 'Note', tag: 'Étiquette', repo: 'Dépôt', entity: 'Entité', plugin: 'Extension', recipe: 'Recette', insight: 'Insight' };
  function kindFr(k) { return KIND_FR[k] || k || 'Autre'; }

  // ---------- Lecons ----------
  var VALIDATION = { validated: ['ok', 'Validée par Codex'], rejected: ['err', 'Refusée par Codex'], finding: ['info', 'Constat de Codex'], none: ['idle', 'Pas de validation de Codex'] };
  function validationView(v) { var x = VALIDATION[v && v.status] || VALIDATION.none; return { kind: x[0], label: x[1] }; }
  function lessonsUrl(f) {
    var q = [], add = function (k, v) { if (v !== undefined && v !== null && String(v) !== '') q.push(k + '=' + encodeURIComponent(v)); };
    f = f || {}; add('q', f.q); add('project', f.project); add('agent', f.agent); add('skill', f.skill);
    if (f.days) add('since', new Date((f.now || Date.now()) - f.days * 86400000).toISOString());
    add('limit', f.limit || 20); add('offset', f.offset || 0);
    return '/api/mind/lessons?' + q.join('&');
  }
  function hasFilter(f) { return !!(f && (f.q || f.project || f.agent || f.skill || f.days)); }
  function stepsView(steps) { return (steps || []).map(function (s) { return { id: s.id, label: s.label, at: s.at, done: !!s.done, when: isNum(s.at) ? dateTimeFr(s.at) : null }; }); }
  // La 1re etape manquante est « en attente », les suivantes « pas encore » : on ne colore jamais en vert une etape qui n'a pas eu lieu.
  function stepKinds(steps) {
    var seenGap = false;
    return stepsView(steps).map(function (s) { var kind = s.done ? 'ok' : (seenGap ? 'idle' : 'wait'); if (!s.done) seenGap = true; return Object.assign({}, s, { kind: kind }); });
  }

  return { nf: nf, pctText: pctText, dayFr: dayFr, dateTimeFr: dateTimeFr, ago: ago, verdictView: verdictView, PERIODS: PERIODS, kpis: kpis, weeklyRows: weeklyRows, trend: trend,
    evolutionCards: evolutionCards, clusterLayout: clusterLayout, nodeLayout: nodeLayout, kindFr: kindFr, validationView: validationView, lessonsUrl: lessonsUrl, hasFilter: hasFilter,
    stepsView: stepsView, stepKinds: stepKinds };
});
