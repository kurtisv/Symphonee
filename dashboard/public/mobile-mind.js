// Symphonee Mobile : page Mind. Elle repond a trois questions avec des mesures REELLES du PC : comment la memoire evolue, ce que les agents apprennent,
// et si Qwen devient reellement plus autonome (et pas seulement si Mind grossit).
// Securite : DOM par textContent uniquement ; aucun jeton, aucun stockage navigateur ; lecture seule (seule la recherche /api/mind/recall est un POST autorise).
// Chaque bloc a quatre etats : chargement, erreur (avec « Réessayer »), vide, resultat. Aucun chargement ne peut durer indefiniment (delai maximum).
window.SymMobilePages = window.SymMobilePages || {};
window.SymMobilePages.mind = function (M) {
  'use strict';
  var UI = window.SymUI, MM = window.SymMind;
  if (!UI || !MM) { M.content.replaceChildren(M.card('Mind', M.muted('Composants indisponibles : rechargez la page.'))); return null; }
  var h = M.h, doc = document, NS = 'http://www.w3.org/2000/svg', stopped = false, timers = [];
  var TABS = [['memoire', 'Mémoire'], ['qwen', 'Qwen'], ['evolution', 'Évolution'], ['lecons', 'Leçons'], ['souvenirs', 'Souvenirs']];
  var S = { tab: 'memoire', period: 'all', days: 30, filters: { q: '', project: '', agent: '', skill: '', days: 0 }, facets: null, lessons: [], matched: 0, total: 0, offset: 0, open: {}, cluster: null, node: null };
  var tabsEl = h('div', 'chips scroll mind-tabs'), body = h('div', 'mind-body');
  tabsEl.setAttribute('role', 'tablist'); tabsEl.setAttribute('aria-label', 'Sections de Mind');
  M.content.replaceChildren(tabsEl, body);

  // ---------- etats d'un bloc : chargement / erreur / vide / resultat ----------
  function stateBox(kind, text, retry) {
    var d = h('div', 'state ' + kind);
    d.appendChild(h('div', 'state-t', text));
    if (retry) { var b = h('button', 'btn inline', 'Réessayer'); b.type = 'button'; b.addEventListener('click', retry); d.appendChild(b); }
    return d;
  }
  // Charge `url` dans `box`. Le delai est borne : au-dela, un message d'erreur avec « Réessayer » remplace « Chargement… ».
  function load(box, url, render, opt) {
    opt = opt || {};
    var token = (box._tok = (box._tok || 0) + 1), done = false;
    box.replaceChildren(stateBox('loading', opt.loading || 'Chargement…'));
    function fail(msg) { if (done || stopped || box._tok !== token) return; done = true; box.replaceChildren(stateBox('err', msg, function () { load(box, url, render, opt); })); }
    var t = setTimeout(function () { fail('Le PC met trop de temps à répondre.'); }, opt.timeout || 25000); timers.push(t);
    M.api(opt.method || 'GET', url, opt.body).then(function (r) {
      clearTimeout(t);
      if (done || stopped || box._tok !== token) return;
      if (!r || r.status !== 200 || !r.json || r.json.error) { fail(r && r.json && r.json.error ? 'Le PC a répondu : ' + String(r.json.error).slice(0, 120) : 'Le PC n’a pas pu répondre (code ' + (r ? r.status : '?') + ').'); return; }
      done = true;
      var out;
      try { out = render(r.json); } catch (e) { box.replaceChildren(stateBox('err', 'Affichage impossible.', function () { load(box, url, render, opt); })); return; }
      if (out) box.replaceChildren(out); else box.replaceChildren(stateBox('empty', opt.empty || 'Rien à afficher.'));
    }).catch(function (e) { clearTimeout(t); if (e && e.message === 'session') return; fail('Pas de connexion avec le PC.'); });
  }
  function svg(tag, attrs) { var e = doc.createElementNS(NS, tag); Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, attrs[k]); }); return e; }
  function chipRow(items, current, onPick, label) {
    var row = h('div', 'chips scroll'); row.setAttribute('role', 'tablist'); row.setAttribute('aria-label', label);
    items.forEach(function (it) {
      var b = h('button', 'chip' + (it[0] === current ? ' on' : ''), it[1]); b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', it[0] === current ? 'true' : 'false');
      b.addEventListener('click', function () { onPick(it[0]); }); row.appendChild(b);
    });
    return row;
  }
  function note(kind, text) { var a = h('div', 'alert ' + kind); a.appendChild(h('div', 'alert-b', text)); return a; }
  function pillRow(items) { var r = h('div', 'pillrow'); items.forEach(function (p) { if (p) r.appendChild(UI.pill(p[0], p[1])); }); return r; }

  // ---------- Memoire : graphe agrege ----------
  function tabMemoire(root) {
    var ov = h('div'), sub = h('div');
    root.appendChild(note('info', 'La taille de la mémoire ne mesure pas l’autonomie de Qwen : voir l’onglet Qwen.'));
    root.appendChild(ov); root.appendChild(sub);
    load(ov, '/api/mind/overview', function (o) {
      if (!o.available) return stateBox('empty', o.reason || 'Aucun graphe construit.');
      var box = h('div');
      box.appendChild(UI.stats([['Nœuds', MM.nf(o.nodes), 'learn'], ['Liens', MM.nf(o.edges), 'info'], ['Communautés', MM.nf(o.communities), 'ok']]));
      var when = o.generatedAt ? Date.parse(o.generatedAt) : NaN;
      box.appendChild(M.row('Dernière synchronisation', isFinite(when) ? MM.dateTimeFr(when) + ' (' + MM.ago(when, Date.now()) + ')' : 'Indisponible'));
      var map = h('section', 'card'); map.appendChild(h('h2', null, 'Carte de la mémoire'));
      map.appendChild(h('p', 'small', 'Vue agrégée : les ' + o.shownCommunities + ' plus grosses communautés sur ' + MM.nf(o.communities) + ' (' + MM.nf(o.hiddenCommunities) + ' non affichées). Le graphe complet n’est jamais chargé sur le téléphone. Touchez une bulle pour voir son contenu.'));
      var W = 320, H = 300, pos = MM.clusterLayout(o.clusters, W, H), byId = {}; pos.forEach(function (p) { byId[p.id] = p; });
      var s = svg('svg', { viewBox: '0 0 ' + W + ' ' + H, class: 'graph', role: 'group', 'aria-label': 'Carte des communautés de la mémoire' });
      var maxW = (o.links[0] && o.links[0].weight) || 1;
      o.links.forEach(function (l) { var a = byId[l.a], b = byId[l.b]; if (!a || !b) return; s.appendChild(svg('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: 'g-link', 'stroke-width': (0.6 + 2.6 * (l.weight / maxW)).toFixed(2) })); });
      pos.forEach(function (p) {
        var g = svg('g', { class: 'g-node k-' + (p.kind || 'x') + (S.cluster === p.id ? ' sel' : ''), tabindex: '0', role: 'button', 'aria-label': p.label + ', ' + MM.nf(p.size) + ' nœuds' });
        g.appendChild(svg('circle', { cx: p.x, cy: p.y, r: p.r }));
        var t = svg('text', { x: p.x, y: p.y + 3, 'text-anchor': 'middle' }); t.textContent = p.size >= 1000 ? String(Math.round(p.size / 100) / 10).replace('.', ',') + ' k' : String(p.size); g.appendChild(t);
        var pick = function () { S.cluster = p.id; S.node = null; showSub(sub, 'community=' + encodeURIComponent(p.id), p.label); sub.scrollIntoView && sub.scrollIntoView({ block: 'start', behavior: 'smooth' }); };
        g.addEventListener('click', pick); g.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
        s.appendChild(g);
      });
      map.appendChild(s);
      var list = h('div', 'rows');
      o.clusters.forEach(function (c) {
        var b = h('button', 'rowbtn'); b.type = 'button';
        b.appendChild(h('span', 'rb-t', c.label)); b.appendChild(h('span', 'rb-s', MM.kindFr(c.kind) + ' · ' + MM.nf(c.size)));
        b.addEventListener('click', function () { S.cluster = c.id; showSub(sub, 'community=' + encodeURIComponent(c.id), c.label); sub.scrollIntoView && sub.scrollIntoView({ block: 'start', behavior: 'smooth' }); });
        list.appendChild(b);
      });
      map.appendChild(list); box.appendChild(map);
      var mix = h('section', 'card'); mix.appendChild(h('h2', null, 'Types de connaissances'));
      mix.appendChild(pillRow(o.kinds.map(function (k) { return ['info', MM.kindFr(k.kind) + ' ' + MM.nf(k.count)]; }))); box.appendChild(mix);
      if (o.hubs.length) {
        var hubs = h('section', 'card'); hubs.appendChild(h('h2', null, 'Nœuds les plus connectés'));
        o.hubs.forEach(function (n) {
          var b = h('button', 'rowbtn'); b.type = 'button'; b.appendChild(h('span', 'rb-t', n.label)); b.appendChild(h('span', 'rb-s', MM.kindFr(n.kind) + ' · ' + MM.nf(n.degree) + ' liens'));
          b.addEventListener('click', function () { showSub(sub, 'node=' + encodeURIComponent(n.id), n.label); sub.scrollIntoView && sub.scrollIntoView({ block: 'start', behavior: 'smooth' }); }); hubs.appendChild(b);
        }); box.appendChild(hubs);
      }
      return box;
    }, { loading: 'Lecture de la mémoire…', timeout: 40000 });
  }
  function showSub(box, query, title) {
    load(box, '/api/mind/subgraph?' + query + '&limit=30', function (g) {
      if (!g.available) return stateBox('empty', g.reason || 'Rien à afficher.');
      var card = h('section', 'card'); card.appendChild(h('h2', null, g.title || title || 'Sous-graphe'));
      card.appendChild(h('p', 'small', g.shown + ' nœuds les plus connectés sur ' + MM.nf(g.total) + '. Touchez un nœud pour voir ses voisins.'));
      var W = 320, H = 300, pos = MM.nodeLayout(g.nodes, W, H), by = {}; pos.forEach(function (p) { by[p.id] = p; });
      var s = svg('svg', { viewBox: '0 0 ' + W + ' ' + H, class: 'graph', role: 'group', 'aria-label': 'Nœuds de la communauté' });
      g.edges.forEach(function (e) { var a = by[e.a], b = by[e.b]; if (a && b) s.appendChild(svg('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: 'g-link' + (e.certain ? '' : ' dashed'), 'stroke-width': '1' })); });
      pos.forEach(function (p, i) {
        var gg = svg('g', { class: 'g-node k-' + (p.kind || 'x'), tabindex: '0', role: 'button', 'aria-label': p.label });
        gg.appendChild(svg('circle', { cx: p.x, cy: p.y, r: p.r }));
        if (i < 6) { var t = svg('text', { x: p.x, y: p.y + p.r + 10, 'text-anchor': 'middle' }); t.textContent = p.label.length > 16 ? p.label.slice(0, 15) + '…' : p.label; gg.appendChild(t); }
        var pick = function () { showSub(box, 'node=' + encodeURIComponent(p.id), p.label); };
        gg.addEventListener('click', pick); gg.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } }); s.appendChild(gg);
      });
      card.appendChild(s);
      var rows = h('div', 'rows');
      g.nodes.slice(0, 12).forEach(function (n) { rows.appendChild(M.row(n.label, MM.kindFr(n.kind) + ' · ' + n.degree + ' liens')); });
      card.appendChild(rows);
      var close = h('button', 'btn inline', 'Fermer'); close.type = 'button'; close.addEventListener('click', function () { box.replaceChildren(); S.cluster = null; }); card.appendChild(close);
      return card;
    }, { loading: 'Lecture du sous-graphe…', empty: 'Aucun nœud à afficher.' });
  }

  // ---------- Qwen : progression mesuree ----------
  function kpiCard(k) {
    var c = h('div', 'kpi ' + k.kind);
    c.appendChild(h('div', 'k-l', k.label));
    if (k.unavailable || k.value === null) { c.appendChild(h('div', 'k-v dim', 'Indisponible')); c.appendChild(h('div', 'k-s', k.sub)); }
    else { c.appendChild(h('div', 'k-v', k.value)); c.appendChild(h('div', 'k-s', k.sub)); }
    return c;
  }
  function tabQwen(root) {
    var box = h('div'); root.appendChild(box);
    load(box, '/api/mind/qwen-progress', function (p) {
      var out = h('div'), v = MM.verdictView(p.verdict);
      var hero = h('section', 'card'); hero.appendChild(h('h2', null, 'Qwen devient-il plus autonome ?'));
      hero.appendChild(pillRow([[v.kind, v.label]])); hero.appendChild(h('p', 'verdict-t', v.text));
      hero.appendChild(note('info', p.weights)); out.appendChild(hero);
      var grid = h('div', 'kpi-grid'), per = h('div');
      var paint = function () {
        grid.replaceChildren(); MM.kpis(p, S.period).forEach(function (k) { grid.appendChild(kpiCard(k)); });
        per.replaceChildren(chipRow(MM.PERIODS, S.period, function (k) { S.period = k; paint(); }, 'Période'));
      };
      paint(); out.appendChild(per); out.appendChild(grid);
      var rows = MM.weeklyRows(p), wk = h('section', 'card'); wk.appendChild(h('h2', null, 'Semaine par semaine'));
      if (!rows.length) wk.appendChild(h('p', 'small', 'Aucune mission de Qwen enregistrée.'));
      rows.forEach(function (w) {
        var line = h('div', 'wk'); line.appendChild(h('div', 'wk-h', w.label));
        line.appendChild(h('div', 'wk-s', w.missions + ' missions · ' + w.solo + ' terminées par Qwen seul · ' + w.takeovers + ' reprises par Claude' + (w.codexReviewed ? ' · Codex : ' + MM.pctText(w.codexRate) + ' validées du 1er coup (' + w.codexReviewed + ' relues)' : '')));
        wk.appendChild(line);
      });
      var t1 = MM.trend(rows, 'soloRate'), t2 = MM.trend(rows, 'codexRate');
      wk.appendChild(h('p', 'small', 'Réussite sans Claude : ' + t1.text)); wk.appendChild(h('p', 'small', 'Validation par Codex : ' + t2.text));
      if (p.firstMissionAt) wk.appendChild(h('p', 'small', 'Mesures depuis le ' + MM.dateTimeFr(p.firstMissionAt) + ' : avant, Qwen n’avait aucune mission enregistrée.'));
      out.appendChild(wk);
      if (p.reasons && p.reasons.length) {
        var rs = h('section', 'card'); rs.appendChild(h('h2', null, 'Pourquoi Claude reprend la main'));
        p.reasons.forEach(function (r) { rs.appendChild(M.row(r.label, String(r.count))); }); out.appendChild(rs);
      }
      var vs = h('section', 'card'); vs.appendChild(h('h2', null, 'Solutions vérifiées transmises à Qwen'));
      vs.appendChild(h('p', 'small', p.verified.total + ' solution(s) vérifiée(s), utilisée(s) ' + p.verified.used + ' fois ; confirmée(s) par un résultat : ' + p.verified.confirmed + ', échouée(s) : ' + p.verified.failed + '. Une réutilisation n’est comptée comme réussie que si un résultat la confirme.'));
      out.appendChild(vs);
      return out;
    }, { loading: 'Calcul de la progression…', empty: 'Aucune mission de Qwen enregistrée.' });
  }

  // ---------- Evolution ----------
  function tabEvolution(root) {
    var box = h('div'); root.appendChild(box);
    load(box, '/api/mind/evolution?days=90', function (ev) {
      var out = h('div'), cards = h('div'), per = h('div');
      var paint = function () {
        per.replaceChildren(chipRow([[7, '7 jours'], [30, '30 jours'], [90, '90 jours']], S.days, function (d) { S.days = d; paint(); }, 'Période'));
        cards.replaceChildren();
        MM.evolutionCards(ev, S.days).forEach(function (c) {
          var card = h('section', 'card'); card.appendChild(h('h2', null, c.label));
          if (c.unavailable) { card.appendChild(h('p', 'small', 'Indisponible. ' + c.unavailable)); cards.appendChild(card); return; }
          card.appendChild(pillRow([[c.kind, MM.nf(c.total) + ' sur ' + S.days + ' jours']]));
          if (c.empty) card.appendChild(h('p', 'small', 'Aucun événement sur cette période.'));
          else { card.appendChild(UI.barChart(c.values, c.kind, c.label)); card.appendChild(h('div', 'axis', MM.dayFr(c.from) + ' → ' + MM.dayFr(c.to))); }
          if (c.note) card.appendChild(h('p', 'small', c.note));
          card.appendChild(h('p', 'small dim', 'Source : ' + c.source));
          cards.appendChild(card);
        });
      };
      paint(); out.appendChild(per); out.appendChild(cards);
      out.appendChild(note('info', 'Chaque courbe vient d’événements réellement enregistrés. Rien n’est reconstitué avant la date de première observation.'));
      return out;
    }, { loading: 'Lecture de l’historique…', timeout: 40000, empty: 'Aucun historique.' });
  }

  // ---------- Lecons : recherche, fiches, parcours ----------
  function lessonCard(l) {
    var c = h('article', 'lesson'), v = MM.validationView(l.validation);
    c.appendChild(h('div', 'l-t', l.title));
    c.appendChild(pillRow([['learn', l.skill], [v.kind, v.label]]));
    c.appendChild(h('div', 'l-m', [l.firstAt ? MM.dateTimeFr(l.firstAt) : null, l.project, 'origine : ' + l.agent, l.seen > 1 ? 'vue ' + l.seen + ' fois' : null].filter(Boolean).join(' · ')));
    c.appendChild(h('div', 'l-k', 'Problème')); c.appendChild(h('div', 'l-p clamp3', l.problem));
    c.appendChild(h('div', 'l-k', 'Solution')); c.appendChild(h('div', 'l-p ' + (l.solution ? 'clamp3' : 'dim'), l.solution || 'Aucune solution enregistrée.'));
    c.appendChild(h('div', 'l-k', 'Réutilisations'));
    c.appendChild(h('div', 'l-p', l.reuses.missions ? 'Montrée à Qwen dans ' + l.reuses.missions + ' mission(s) · ' + l.reuses.completed + ' terminée(s)' + (l.reuses.last ? ' · dernière fois : ' + MM.dateTimeFr(l.reuses.last) : '') : 'Pas encore montrée à Qwen.'));
    var tog = h('button', 'btn inline', S.open[l.id] ? 'Masquer le parcours' : 'Voir le parcours'); tog.type = 'button';
    var path = h('ol', 'journey'); path.hidden = !S.open[l.id];
    MM.stepKinds(l.steps).forEach(function (st) {
      var li = h('li', 'j-' + st.kind); li.appendChild(h('span', 'j-dot')); var tx = h('span', 'j-t'); tx.appendChild(h('span', 'j-l', st.label)); if (st.when) tx.appendChild(h('span', 'j-w', st.when)); li.appendChild(tx); path.appendChild(li);
    });
    tog.addEventListener('click', function () { S.open[l.id] = !S.open[l.id]; path.hidden = !S.open[l.id]; tog.textContent = S.open[l.id] ? 'Masquer le parcours' : 'Voir le parcours'; });
    c.appendChild(tog); c.appendChild(path);
    return c;
  }
  function select(label, key, options, onChange) {
    var w = h('label', 'msel'); w.appendChild(h('span', null, label));
    var s = h('select'); s.setAttribute('aria-label', label);
    [['', 'Tous']].concat(options).forEach(function (o) { var op = h('option', null, o[1]); op.value = String(o[0]); if (String(S.filters[key]) === String(o[0])) op.selected = true; s.appendChild(op); });
    s.addEventListener('change', function () { S.filters[key] = key === 'days' ? Number(s.value) || 0 : s.value; if (onChange) onChange(); });
    w.appendChild(s); return w;
  }
  function tabLecons(root) {
    var form = h('form', 'card cmd'), line = h('div', 'cmdrow'), q = h('input'), go = h('button', 'btn primary icon'), res = h('div');
    q.type = 'search'; q.placeholder = 'Mot-clé, problème…'; q.value = S.filters.q; q.setAttribute('aria-label', 'Rechercher une leçon'); q.setAttribute('enterkeyhint', 'search');
    go.type = 'submit'; go.setAttribute('aria-label', 'Chercher'); go.appendChild(UI.icon('search', 22)); line.appendChild(q); line.appendChild(go); form.appendChild(line);
    var filters = h('div', 'msel-grid'); form.appendChild(filters);
    root.appendChild(form); root.appendChild(res);
    var drawFilters = function () {
      var f = S.facets || { projects: [], agents: [], skills: [] }, opt = function (a) { return a.map(function (x) { return [x.value, x.value + ' (' + x.count + ')']; }); };
      var again = function () { run(false); };
      filters.replaceChildren(select('Projet', 'project', opt(f.projects), again), select('Agent', 'agent', opt(f.agents), again), select('Compétence', 'skill', opt(f.skills), again), select('Période', 'days', [[7, '7 jours'], [30, '30 jours'], [90, '90 jours']], again));
    };
    drawFilters();
    var run = function (append) {
      S.filters.q = q.value.trim(); if (!append) { S.offset = 0; S.lessons = []; }
      var url = MM.lessonsUrl(Object.assign({}, S.filters, { now: Date.now(), offset: S.offset, limit: 20 }));
      load(res, url, function (r) {
        if (!S.facets) { S.facets = r.facets; drawFilters(); }
        S.matched = r.matched; S.total = r.total; S.lessons = S.lessons.concat(r.items); S.offset = S.lessons.length;
        var out = h('div');
        out.appendChild(h('p', 'small', S.matched + (S.matched > 1 ? ' leçons' : ' leçon') + (MM.hasFilter(S.filters) ? ' sur ' + S.total : '') + (S.matched ? ' · les plus récentes d’abord' : '')));
        if (!S.matched) return stateBox('empty', MM.hasFilter(S.filters) ? 'Aucune leçon ne correspond à cette recherche.' : 'Aucune leçon enregistrée.');
        S.lessons.forEach(function (l) { out.appendChild(lessonCard(l)); });
        if (S.lessons.length < S.matched) { var b = h('button', 'btn', 'Voir plus'); b.type = 'button'; b.addEventListener('click', function () { run(true); }); out.appendChild(b); }
        return out;
      }, { loading: 'Recherche…', empty: 'Aucune leçon.' });
    };
    form.addEventListener('submit', function (e) { e.preventDefault(); run(false); });
    run(false);
  }

  // ---------- Souvenirs : memoire du graphe, fiches enseignees, resume de reveil ----------
  function hitCard(x) {
    var d = h('div', 'hit'), head = h('div', 'pilot-head'); head.appendChild(h('div', 'hit-t', M.clip(x.label || x.id, 120)));
    if (x.kindOfMemory) head.appendChild(UI.pill('learn', x.kindOfMemory)); d.appendChild(head);
    if (x.snippet && x.snippet !== x.label) d.appendChild(h('div', 'muted', M.clip(x.snippet, 280)));
    return d;
  }
  function tabSouvenirs(root) {
    var form = h('form', 'card cmd'), line = h('div', 'cmdrow'), q = h('input'), go = h('button', 'btn primary icon'), res = h('div');
    form.appendChild(h('h2', null, 'Chercher dans la mémoire du graphe'));
    q.type = 'search'; q.placeholder = 'Une question ou un mot-clé…'; q.setAttribute('aria-label', 'Chercher dans la mémoire'); q.setAttribute('enterkeyhint', 'search');
    go.type = 'submit'; go.setAttribute('aria-label', 'Chercher'); go.appendChild(UI.icon('search', 22)); line.appendChild(q); line.appendChild(go); form.appendChild(line); form.appendChild(res);
    form.addEventListener('submit', function (e) {
      e.preventDefault(); if (!q.value.trim()) return;
      load(res, '/api/mind/recall', function (r) {
        var hits = M.arr(r, ['hits']); if (!hits.length) return null;
        var out = h('div'); out.appendChild(h('div', 'small', hits.length + (hits.length > 1 ? ' résultats' : ' résultat'))); hits.forEach(function (x) { out.appendChild(hitCard(x)); }); return out;
      }, { method: 'POST', body: { question: q.value.trim(), limit: 8 }, loading: 'Recherche…', empty: 'Aucun résultat.' });
    });
    root.appendChild(form);
    var taught = h('div'), tc = M.card('Fiches enseignées récemment', taught); root.appendChild(tc);
    load(taught, '/api/learnings', function (r) {
      var items = M.arr(r, ['learnings', 'items']).slice(-12).reverse(); if (!items.length) return null;
      return UI.timeline(items.map(function (x) { var at = Date.parse(x.addedAt || x.createdAt || x.at || ''); return { time: isFinite(at) ? MM.dateTimeFr(at) : null, title: M.clip(x.summary, 160), text: [x.category, x.cli ? 'agent : ' + x.cli : null].filter(Boolean).join(' · ') || null, kind: 'learn' }; }), 'Aucune fiche.');
    }, { empty: 'Aucune fiche enseignée.' });
    var wake = h('div'), wc = M.card('Résumé de réveil de Mind', wake); root.appendChild(wc);
    wake.appendChild(h('p', 'small', 'Le résumé que reçoivent les agents au démarrage. Sa préparation peut prendre quelques secondes.'));
    var b = h('button', 'btn', 'Charger le résumé'); b.type = 'button';
    b.addEventListener('click', function () {
      var slot = h('div'); wake.replaceChildren(slot);
      load(slot, '/api/mind/wakeup', function (w) {
        if (!w || !w.text) return null;
        var body = h('pre', 'clamp', M.clip(w.text, 2500)), more = h('button', 'btn inline', 'Afficher tout'); more.type = 'button';
        more.addEventListener('click', function () { var open = body.className === 'clamp'; body.className = open ? '' : 'clamp'; more.textContent = open ? 'Réduire' : 'Afficher tout'; });
        var d = h('div'); d.appendChild(body); d.appendChild(more); return d;
      }, { loading: 'Préparation du résumé…', timeout: 45000, empty: 'Aucun résumé disponible.' });
    });
    wake.appendChild(b);
  }

  // ---------- onglets ----------
  var RENDER = { memoire: tabMemoire, qwen: tabQwen, evolution: tabEvolution, lecons: tabLecons, souvenirs: tabSouvenirs };
  function draw() {
    tabsEl.replaceChildren();
    TABS.forEach(function (t) {
      var b = h('button', 'chip' + (t[0] === S.tab ? ' on' : ''), t[1]); b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', t[0] === S.tab ? 'true' : 'false');
      b.addEventListener('click', function () { if (S.tab === t[0]) return; S.tab = t[0]; draw(); }); tabsEl.appendChild(b);
    });
    body.replaceChildren(); RENDER[S.tab](body);
  }
  draw();
  return function () { stopped = true; timers.forEach(clearTimeout); timers = []; };
};
