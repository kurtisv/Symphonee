'use strict';
// Bibliotheque de composants du telephone (public/mobile-ui.js) contre un faux DOM : formes des composants, accents,
// et surtout la regle de donnees : une valeur absente s'affiche « Indisponible », jamais un chiffre invente.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

class El {
  constructor(tag, ns) { this.tag = tag; this.ns = ns || null; this.children = []; this.className = ''; this._text = ''; this.attrs = {}; this.style = {}; this.handlers = {}; this.firstChild = null; this.classList = { add: (c) => { this.cls = (this.cls || new Set()).add(c); }, remove: (c) => { if (this.cls) this.cls.delete(c); } }; }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
  set textContent(v) { this._text = String(v); this.children = []; this.firstChild = null; }
  appendChild(c) { this.children.push(c); this.firstChild = this.children[0]; return c; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] === undefined ? null : this.attrs[k]; }
  addEventListener() {}
  all(tag) { const out = []; (function walk(n) { n.children.forEach((c) => { if (!tag || c.tag === tag) out.push(c); walk(c); }); })(this); return out; }
}
function load() {
  const body = new El('body'); const nav = []; const gear = new El('button'); gear.attrs.id = 'gear';
  const doc = {
    readyState: 'complete', body, activeElement: null,
    createElement: (t) => new El(t), createElementNS: (ns, t) => new El(t, ns),
    getElementById: (id) => (id === 'gear' ? gear : null), querySelector: () => null,
    querySelectorAll: () => nav, addEventListener() {},
  };
  ['home', 'terminal', 'mind', 'autopilotes', 'projets'].forEach((p) => { const b = new El('button'); b.attrs['data-page'] = p; b._text = p; nav.push(b); });
  const win = {};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'mobile-ui.js'), 'utf8'), { window: win, document: doc, setTimeout, clearTimeout, Math, Number, String, isFinite, isNaN });
  return { UI: win.SymUI, nav, gear, doc };
}

test('statuts : libelles francais avec accents ; un statut inconnu est montre tel quel, jamais traduit au hasard', () => {
  const { UI } = load();
  const c = UI.statusKind('completed');
  assert.equal(c.kind, 'ok'); assert.equal(c.label, 'Terminé'); assert.equal(c.live, false);
  assert.equal(UI.statusKind('quota').label, 'Limite atteinte');
  assert.equal(UI.statusKind('waiting').kind, 'wait');
  assert.equal(UI.statusKind('interrupted').kind, 'err');
  assert.equal(UI.statusKind('running').live, true);
  assert.equal(UI.statusKind('zzz-inconnu').label, 'zzz-inconnu');
  assert.equal(UI.statusKind(undefined).label, 'Indisponible');
  assert.equal(UI.statusPill('error').className, 'pill err');
});

test('progression : valeurs reelles affichees ; valeur absente = « Indisponible » et aucune barre', () => {
  const { UI } = load();
  const ok = UI.progress('Réalisées aujourd’hui', 3, 50, 'ok');
  assert.ok(ok.textContent.includes('3 / 50'));
  assert.equal(ok.all('div').filter((d) => d.className === 'p-bar')[0].style.width, '6%');
  for (const [v, m] of [[undefined, 50], [3, undefined], [null, null], [NaN, 5], [2, 0]]) {
    const p = UI.progress('X', v, m);
    assert.ok(p.textContent.includes('Indisponible'), String([v, m]));
    assert.equal(p.all('div').filter((d) => d.className === 'p-bar').length, 0, 'aucune barre inventee');
  }
  assert.equal(UI.progress('X', 80, 50).all('div').filter((d) => d.className === 'p-bar')[0].style.width, '100%', 'plafonne a 100 %');
});

test('indicateurs : zero reel est affiche, absence est signalee', () => {
  const { UI } = load();
  const s = UI.stats([['Noeuds', 0, 'info'], ['Liens', undefined], ['Erreurs', null, 'err']]);
  const txt = s.textContent;
  assert.ok(txt.includes('0'), 'un vrai zero reste un zero');
  assert.ok(txt.includes('Liens (indisponible)'));
  assert.ok(txt.includes('Erreurs (indisponible)'));
});

test('graphiques : pas de courbe sans vraies donnees ; avec donnees, un SVG', () => {
  const { UI } = load();
  assert.ok(UI.lineChart([]).textContent.includes('Pas assez de données'));
  assert.ok(UI.lineChart([5]).textContent.includes('Pas assez de données'));
  assert.ok(UI.lineChart(['a', null, NaN]).textContent.includes('Pas assez de données'));
  const svg = UI.lineChart([1, 4, 2, 8], 'ok', 'Test');
  assert.equal(svg.tag, 'svg'); assert.equal(svg.getAttribute('role'), 'img'); assert.equal(svg.getAttribute('aria-label'), 'Test');
  assert.equal(svg.all('path').filter((p) => p.getAttribute('class') === 'c-line').length, 1);
  assert.ok(UI.barChart([]).textContent.includes('Pas de données'));
  assert.equal(UI.barChart([2, 5, 0]).all('rect').length, 3);
});

test('chronologie et alertes : textes affiches, vide signale', () => {
  const { UI } = load();
  assert.ok(UI.timeline([]).textContent.includes('Aucune activité'));
  const t = UI.timeline([{ time: '14:02', title: 'Tâche terminée', text: 'ok', kind: 'ok' }, { title: 'Sans heure' }]);
  assert.ok(t.textContent.includes('14:02') && t.textContent.includes('Sans heure'));
  assert.equal(t.all('div').filter((d) => d.className === 'tl-time').length, 1, 'pas d heure inventee');
  const a = UI.alertBox('err', 'Échec', 'Détail');
  assert.equal(a.getAttribute('role'), 'alert');
  assert.ok(a.textContent.includes('Échec') && a.textContent.includes('Détail'));
  assert.equal(UI.alertBox('info', 'Titre').all('div').filter((d) => d.className === 'alert-x').length, 0);
});

test('coque : icones dans la navigation et l en-tete, libelles conserves', () => {
  const { UI, nav, gear } = load();
  UI.decorateShell();
  nav.forEach((b) => {
    assert.equal(b.all('svg').length, 1, b.attrs['data-page'] + ' : une icone');
    assert.equal(b.textContent, b.attrs['data-page'], 'le libelle reste');
    assert.equal(b.getAttribute('data-decorated'), '1');
  });
  assert.equal(gear.all('svg').length, 1);
  UI.decorateShell();
  assert.equal(nav[0].all('svg').length, 1, 'idempotent');
});

test('icones : chaque nom connu donne un SVG masque aux lecteurs d ecran', () => {
  const { UI } = load();
  for (const n of ['home', 'terminal', 'mind', 'pilot', 'folder', 'sliders', 'search', 'bell', 'check', 'clock', 'alert', 'info', 'x', 'send', 'refresh', 'bolt', 'bulb', 'activity', 'lock', 'chevron', 'file', 'branch']) {
    const s = UI.icon(n, 22);
    assert.equal(s.tag, 'svg', n); assert.equal(s.getAttribute('aria-hidden'), 'true', n); assert.ok(s.children.length >= 1, n);
  }
  assert.ok(UI.icon('inconnue').children.length >= 1, 'repli sur info');
});
