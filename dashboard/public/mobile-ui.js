// Symphonee Mobile : bibliotheque de composants reutilisables (icones, pastilles, alertes, progression, chronologie, graphiques).
// Securite : DOM uniquement (createElement / createElementNS / textContent). Jamais de innerHTML, aucune donnee du serveur interpretee comme du HTML.
// Regle de donnees : un composant n'invente rien. Une valeur absente (null, undefined, NaN) s'affiche « Indisponible », jamais 0 ni un pourcentage devine.
(function () {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg';
  var doc = typeof document !== 'undefined' ? document : null;

  function h(tag, cls, text) {
    var e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = String(text);
    return e;
  }
  function has(v) { return v !== undefined && v !== null && v !== '' && !(typeof v === 'number' && isNaN(v)); }

  // ---------- icones (trait, 24x24, coherentes) ----------
  // Chaque icone : liste de formes. 'd' = chemin, 'c' = cercle [cx, cy, r], 'r' = rectangle [x, y, l, h, rayon].
  var ICONS = {
    home:      [{ d: 'M3 11.5 12 4l9 7.5' }, { d: 'M5.5 10v9.5h13V10' }, { d: 'M10 19.5V14h4v5.5' }],
    terminal:  [{ r: [3, 4.5, 18, 15, 3] }, { d: 'M7.5 10l3 2.2-3 2.2' }, { d: 'M13 14.8h3.5' }],
    mind:      [{ c: [12, 6, 2.6] }, { c: [5.5, 17.5, 2.6] }, { c: [18.5, 17.5, 2.6] }, { d: 'M12 8.6V12' }, { d: 'M12 12l-4.6 3.6' }, { d: 'M12 12l4.6 3.6' }],
    pilot:     [{ d: 'M4 16.5a8 8 0 0 1 16 0' }, { d: 'M12 16.5l4-5' }, { c: [12, 16.5, 1.4] }, { d: 'M5 20h14' }],
    folder:    [{ d: 'M3 7.5A2.5 2.5 0 0 1 5.5 5H9l2 2.2h7.5A2.5 2.5 0 0 1 21 9.7v8.8a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 18.5z' }],
    sliders:   [{ d: 'M4 7h9' }, { d: 'M17 7h3' }, { c: [15, 7, 2] }, { d: 'M4 17h3' }, { d: 'M11 17h9' }, { c: [9, 17, 2] }],
    search:    [{ c: [11, 11, 6.5] }, { d: 'M16 16l4.5 4.5' }],
    mic:       [{ r: [9, 3, 6, 11, 3] }, { d: 'M5.500 11a6.500 6.500 0 0 0 13 0' }, { d: 'M12 17.500V21' }],
    bell:      [{ d: 'M6 9.5a6 6 0 0 1 12 0c0 6 2 7.5 2 7.5H4s2-1.500 2-7.500' }, { d: 'M10 20a2 2 0 0 0 4 0' }],
    check:     [{ d: 'M5 12.5l4.5 4.5L19 7.5' }],
    clock:     [{ c: [12, 12, 9] }, { d: 'M12 7v5.2l3.2 2' }],
    alert:     [{ d: 'M12 3.5l9.5 16.5h-19z' }, { d: 'M12 10v4.5' }, { d: 'M12 17.4v.2' }],
    info:      [{ c: [12, 12, 9] }, { d: 'M12 11v5.5' }, { d: 'M12 7.7v.2' }],
    x:         [{ d: 'M6.5 6.5l11 11' }, { d: 'M17.5 6.5l-11 11' }],
    send:      [{ d: 'M4 12l16-8-6.5 16-2.5-6.5z' }],
    refresh:   [{ d: 'M20 11a8 8 0 1 0-2.3 5.7' }, { d: 'M20 4.5V11h-6.5' }],
    bolt:      [{ d: 'M13 2.5L4.5 13.5H11l-1 8 8.5-11H12z' }],
    bulb:      [{ d: 'M9 18.5h6' }, { d: 'M10 21h4' }, { d: 'M12 3a6 6 0 0 0-3.8 10.6c.8.7 1.3 1.5 1.3 2.4h5c0-.9.5-1.7 1.3-2.4A6 6 0 0 0 12 3z' }],
    activity:  [{ d: 'M3 12h4l2.5-7 5 14 2.5-7h4' }],
    lock:      [{ r: [5, 10.5, 14, 10, 2.5] }, { d: 'M8 10.5V8a4 4 0 0 1 8 0v2.5' }],
    chevron:   [{ d: 'M9 6l6 6-6 6' }],
    file:      [{ d: 'M6 3.5h8l4 4V20.5H6z' }, { d: 'M14 3.5V8h4' }],
    branch:    [{ c: [7, 5.5, 2.2] }, { c: [7, 18.5, 2.2] }, { c: [17, 9, 2.2] }, { d: 'M7 7.7v8.6' }, { d: 'M17 11.2c0 3-4 3-10 5' }]
  };
  function icon(name, size, cls) {
    var s = doc.createElementNS(NS, 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', String(size || 20)); s.setAttribute('height', String(size || 20));
    s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '1.8');
    s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round');
    s.setAttribute('class', 'ico' + (cls ? ' ' + cls : '')); s.setAttribute('aria-hidden', 'true'); s.setAttribute('focusable', 'false');
    (ICONS[name] || ICONS.info).forEach(function (f) {
      var e;
      if (f.d) { e = doc.createElementNS(NS, 'path'); e.setAttribute('d', f.d); }
      else if (f.c) { e = doc.createElementNS(NS, 'circle'); e.setAttribute('cx', f.c[0]); e.setAttribute('cy', f.c[1]); e.setAttribute('r', f.c[2]); }
      else if (f.r) { e = doc.createElementNS(NS, 'rect'); e.setAttribute('x', f.r[0]); e.setAttribute('y', f.r[1]); e.setAttribute('width', f.r[2]); e.setAttribute('height', f.r[3]); e.setAttribute('rx', f.r[4]); }
      if (e) s.appendChild(e);
    });
    return s;
  }

  // ---------- etats : les libelles viennent des vraies valeurs, une valeur inconnue est affichee telle quelle ----------
  var STATUS = {
    running: ['info', 'En cours', true], active: ['info', 'En cours', true], waiting: ['wait', 'En attente'], paused: ['wait', 'En pause'],
    quota: ['wait', 'Limite atteinte'], queued: ['wait', 'En file'], pending: ['wait', 'À valider'],
    completed: ['ok', 'Terminé'], done: ['ok', 'Terminé'], ok: ['ok', 'Réussi'], success: ['ok', 'Réussi'], resumed: ['ok', 'Repris'],
    error: ['err', 'Erreur'], failed: ['err', 'Échec'], blocked: ['err', 'Bloqué'], interrupted: ['err', 'Interrompu'], refused: ['err', 'Refusé'],
    stopped: ['idle', 'Arrêté'], disabled: ['idle', 'Désactivé'], idle: ['idle', 'Au repos']
  };
  function statusKind(status) {
    var k = String(status == null ? '' : status).toLowerCase();
    if (!k) return { kind: 'idle', label: 'Indisponible', live: false };
    var s = STATUS[k];
    return s ? { kind: s[0], label: s[1], live: !!s[2] } : { kind: 'idle', label: String(status), live: false };
  }

  // ---------- composants ----------
  function pill(kind, text, live) { return h('span', 'pill ' + (kind || 'idle') + (live ? ' live' : ''), text); }
  function statusPill(status) { var s = statusKind(status); return pill(s.kind, s.label, s.live); }

  function alertBox(kind, title, text, extra) {
    var a = h('div', 'alert ' + (kind || 'info'));
    a.setAttribute('role', kind === 'err' ? 'alert' : 'status');
    a.appendChild(icon(kind === 'ok' ? 'check' : kind === 'err' || kind === 'wait' ? 'alert' : kind === 'learn' ? 'bulb' : 'info', 20));
    var b = h('div');
    b.appendChild(h('div', 'alert-t', title));
    if (has(text)) b.appendChild(h('div', 'alert-x', text));
    (extra || []).forEach(function (n) { if (n) b.appendChild(n); });
    a.appendChild(b);
    return a;
  }

  function unavailable(text) {
    var d = h('div', 'unavailable');
    d.appendChild(icon('info', 18));
    d.appendChild(h('span', null, text || 'Indisponible'));
    return d;
  }

  // value et max viennent des vraies donnees ; si l'un manque, la barre n'est pas dessinee.
  function progress(label, value, max, kind) {
    var d = h('div', 'progress ' + (kind || ''));
    var head = h('div', 'p-head');
    head.appendChild(h('span', null, label));
    var ok = has(value) && has(max) && Number(max) > 0 && isFinite(Number(value));
    head.appendChild(h('span', null, ok ? value + ' / ' + max : 'Indisponible'));
    d.appendChild(head);
    if (ok) {
      var t = h('div', 'p-track'), b = h('div', 'p-bar');
      b.style.width = Math.max(0, Math.min(100, (Number(value) / Number(max)) * 100)) + '%';
      t.appendChild(b); d.appendChild(t);
      t.setAttribute('role', 'progressbar'); t.setAttribute('aria-valuemin', '0'); t.setAttribute('aria-valuemax', String(max)); t.setAttribute('aria-valuenow', String(value));
    }
    return d;
  }

  function stat(label, value, kind) {
    var d = h('div', 'stat ' + (kind || ''));
    d.appendChild(h('div', 's-v', has(value) ? value : '—'));
    d.appendChild(h('div', 's-l', label + (has(value) ? '' : ' (indisponible)')));
    return d;
  }
  function stats(items) { var g = h('div', 'stats'); items.forEach(function (i) { g.appendChild(stat(i[0], i[1], i[2])); }); return g; }

  // items : [{ time, title, text, kind }] dans l'ordre a afficher ; la vue ne trie ni ne complete rien.
  function timeline(items, emptyText) {
    if (!items || !items.length) return unavailable(emptyText || 'Aucune activité.');
    var t = h('div', 'timeline');
    items.forEach(function (i) {
      var e = h('div', 'tl-item ' + (i.kind || ''));
      if (has(i.time)) e.appendChild(h('div', 'tl-time', i.time));
      e.appendChild(h('div', 'tl-title', i.title));
      if (has(i.text)) e.appendChild(h('div', 'tl-text', i.text));
      t.appendChild(e);
    });
    return t;
  }

  // Graphiques : uniquement a partir de vraies series. Moins de 2 points = pas de courbe.
  var chartN = 0;
  function nums(values) { return (values || []).filter(function (v) { return typeof v === 'number' && isFinite(v); }); }
  function lineChart(values, kind, label) {
    var v = nums(values);
    if (v.length < 2) return unavailable('Pas assez de données pour un graphique.');
    var W = 300, H = 90, P = 6, min = Math.min.apply(null, v), max = Math.max.apply(null, v), span = max - min || 1;
    var pts = v.map(function (y, i) { return [P + (i * (W - 2 * P)) / (v.length - 1), H - P - ((y - min) / span) * (H - 2 * P)]; });
    var s = doc.createElementNS(NS, 'svg');
    s.setAttribute('viewBox', '0 0 ' + W + ' ' + H); s.setAttribute('class', 'chart ' + (kind || '')); s.setAttribute('role', 'img');
    s.setAttribute('aria-label', label || 'Graphique');
    var id = 'cg' + (++chartN);
    var defs = doc.createElementNS(NS, 'defs'), g = doc.createElementNS(NS, 'linearGradient');
    g.setAttribute('id', id); g.setAttribute('x1', '0'); g.setAttribute('y1', '0'); g.setAttribute('x2', '0'); g.setAttribute('y2', '1');
    [['0', .45], ['1', 0]].forEach(function (st) { var x = doc.createElementNS(NS, 'stop'); x.setAttribute('offset', st[0]); x.setAttribute('stop-color', 'currentColor'); x.setAttribute('stop-opacity', String(st[1])); g.appendChild(x); });
    defs.appendChild(g); s.appendChild(defs);
    var line = pts.map(function (p, i) { return (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join('');
    var area = doc.createElementNS(NS, 'path');
    area.setAttribute('d', line + 'L' + pts[pts.length - 1][0].toFixed(1) + ' ' + H + 'L' + pts[0][0].toFixed(1) + ' ' + H + 'Z'); area.setAttribute('fill', 'url(#' + id + ')'); area.setAttribute('class', 'c-area-fill');
    var path = doc.createElementNS(NS, 'path'); path.setAttribute('d', line); path.setAttribute('class', 'c-line');
    s.appendChild(area); s.appendChild(path);
    return s;
  }
  function barChart(values, kind, label) {
    var v = nums(values);
    if (!v.length) return unavailable('Pas de données pour un graphique.');
    var W = 300, H = 90, gap = 4, bw = (W - gap * (v.length - 1)) / v.length, max = Math.max.apply(null, v) || 1;
    var s = doc.createElementNS(NS, 'svg');
    s.setAttribute('viewBox', '0 0 ' + W + ' ' + H); s.setAttribute('class', 'chart ' + (kind || '')); s.setAttribute('role', 'img'); s.setAttribute('aria-label', label || 'Graphique');
    v.forEach(function (y, i) {
      var bh = Math.max(2, (y / max) * (H - 6)), r = doc.createElementNS(NS, 'rect');
      r.setAttribute('x', (i * (bw + gap)).toFixed(1)); r.setAttribute('y', (H - bh).toFixed(1)); r.setAttribute('width', bw.toFixed(1)); r.setAttribute('height', bh.toFixed(1)); r.setAttribute('rx', '3'); r.setAttribute('class', 'c-bar');
      s.appendChild(r);
    });
    return s;
  }

  // ---------- coque : icones de la navigation et de l'en-tete, clavier ----------
  var NAV_ICONS = { home: 'home', terminal: 'terminal', mind: 'mind', autopilotes: 'pilot', projets: 'folder' };
  function decorateShell() {
    if (!doc) return;
    Array.prototype.forEach.call(doc.querySelectorAll('.nav-bar .col'), function (b) {
      if (b.getAttribute('data-decorated')) return;
      var label = b.textContent;
      b.setAttribute('data-decorated', '1');
      b.textContent = '';
      b.appendChild(icon(NAV_ICONS[b.getAttribute('data-page')] || 'info', 22));
      b.appendChild(h('span', null, label));
    });
    var bell = doc.getElementById('bell');
    if (bell && !bell.getAttribute('data-decorated')) { bell.setAttribute('data-decorated', '1'); var cnt = bell.firstChild; bell.insertBefore ? bell.insertBefore(icon('bell', 20), cnt) : bell.appendChild(icon('bell', 20)); }
    var gear = doc.getElementById('gear');
    if (gear && !gear.getAttribute('data-decorated')) { gear.setAttribute('data-decorated', '1'); gear.textContent = ''; gear.appendChild(icon('sliders', 20)); }
    var mark = doc.querySelector('.top .mark');
    if (mark && !mark.firstChild) mark.appendChild(icon('activity', 20));
    // Clavier : la barre du bas s'efface pendant la saisie pour ne pas masquer le champ.
    var timer = null;
    function typing(el) { return el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName); }
    doc.addEventListener('focusin', function (e) { clearTimeout(timer); if (typing(e.target)) doc.body.classList.add('kb'); });
    doc.addEventListener('focusout', function () { clearTimeout(timer); timer = setTimeout(function () { if (!typing(doc.activeElement)) doc.body.classList.remove('kb'); }, 120); });
  }

  window.SymUI = { h: h, icon: icon, pill: pill, statusPill: statusPill, statusKind: statusKind, alertBox: alertBox, unavailable: unavailable,
    progress: progress, stat: stat, stats: stats, timeline: timeline, lineChart: lineChart, barChart: barChart, decorateShell: decorateShell, has: has };
  if (doc && doc.addEventListener) { if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', decorateShell); else decorateShell(); }
})();
