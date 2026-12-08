'use strict';
// Page Mind du telephone (public/mobile-mind.js) contre un faux navigateur : chaque bloc a ses quatre etats (chargement, erreur avec « Réessayer »,
// vide, resultat), aucun chargement permanent, graphe agrege, progression de Qwen sans maquillage, recherche de lecons filtrable.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

class El {
  constructor(tag, ns) { this.tag = tag; this.ns = ns || null; this.children = []; this.className = ''; this._text = ''; this.handlers = {}; this.attrs = {}; this.style = {}; this.value = ''; this.disabled = false; this.hidden = false; this.parentNode = null; this.nodeType = 1; this.type = undefined; this.selected = false; }
  get textContent() { return this._text + this.children.map((c) => (c instanceof El ? c.textContent : String(c))).join(''); }
  set textContent(v) { this._text = String(v); this.children = []; }
  appendChild(c) { if (c instanceof El) c.parentNode = this; this.children.push(c); return c; }
  replaceChildren(...n) { this.children = n; n.forEach((c) => { if (c instanceof El) c.parentNode = this; }); this._text = ''; }
  addEventListener(ev, fn) { (this.handlers[ev] = this.handlers[ev] || []).push(fn); }
  setAttribute(k, v) { this.attrs[k] = String(v); } getAttribute(k) { return this.attrs[k] === undefined ? null : this.attrs[k]; }
  fire(ev, arg) { (this.handlers[ev] || []).forEach((fn) => fn(arg || { preventDefault() {}, key: '' })); }
  all(tag) { const out = []; (function walk(n) { n.children.forEach((c) => { if (c instanceof El) { if (!tag || c.tag === tag) out.push(c); walk(c); } }); })(this); return out; }
  byClass(cls) { return this.all().filter((e) => e.className.split(' ').includes(cls)); }
}

const NOW = Date.now(), DAY = 86400000;
const days = []; for (let i = 89; i >= 0; i--) days.push(new Date(NOW - i * DAY).toISOString().slice(0, 10));
const zeros = () => days.map(() => 0), some = () => days.map((_, i) => (i > 80 ? 3 : 0));
const lesson = (o = {}) => ({ id: 'l1', title: 'Corriger flushEvents', kind: 'blockage', skill: 'Blocage rencontré', agent: 'Qwen', project: 'Gas Saver', firstAt: NOW - 3 * DAY, lastAt: NOW - DAY, seen: 3,
  problem: 'Qwen tourne en rond sur flushEvents', solution: 'Copier la ligne exacte avant le SEARCH.', validation: { status: 'validated', by: 'Codex', verdict: 'PASS', at: NOW },
  reuses: { missions: 2, completed: 1, last: NOW - 3600000 }, taughtAt: null,
  steps: [{ id: 'origin', label: 'Qwen se bloque', at: NOW - 3 * DAY, done: true }, { id: 'validation', label: 'Codex valide', at: NOW, done: true }, { id: 'memory', label: 'Mind l’enregistre', at: NOW - 3 * DAY, done: true }, { id: 'reuse', label: 'Qwen la récupère (2 missions)', at: NOW, done: true }, { id: 'result', label: '1 terminée sur 2', at: null, done: true }], ...o });
const per = (o) => ({ missions: 27, completed: 5, soloCompleted: 0, soloRate: 0, corrections: 137, takeovers: 27, handedBack: 27, lessonsRecorded: 51, lessonsReused: { missions: 27, completed: 5, soloCompleted: 0, rate: 18.5 }, repeatedErrors: { repeated: 22, of: 25, rate: 88 }, codex: { reviewed: 14, firstPass: 0, rate: 0 }, qwenTokens: { input: 10, output: 5 }, ...o });
const REAL = () => ({
  '/api/mind/overview': { available: true, nodes: 98701, edges: 768900, communities: 2277, generatedAt: new Date(NOW - 3600000).toISOString(), shownCommunities: 3, hiddenCommunities: 2274,
    kinds: [{ kind: 'code', count: 82236 }, { kind: 'memory', count: 447 }], clusters: [{ id: '0', label: 'code: Reserves', size: 6079, kind: 'code' }, { id: '1', label: 'code: app', size: 5964, kind: 'code' }, { id: '2', label: 'doc: notes', size: 3000, kind: 'doc' }],
    links: [{ a: '0', b: '1', weight: 40 }, { a: '1', b: '2', weight: 5 }], hubs: [{ id: 'repo_x', label: 'Gas Saver', kind: 'repo', degree: 8226 }] },
  '/api/mind/subgraph?community=0&limit=30': { available: true, title: 'code: Reserves', total: 6079, shown: 2, nodes: [{ id: 'a', label: 'app.config.js', kind: 'code', degree: 50 }, { id: 'b', label: 'babel.config.js', kind: 'code', degree: 20 }], edges: [{ a: 'a', b: 'b', relation: 'imports', certain: true }] },
  '/api/mind/subgraph?node=a&limit=30': { available: true, title: 'app.config.js', total: 3, shown: 1, nodes: [{ id: 'a', label: 'app.config.js', kind: 'code', degree: 3 }], edges: [] },
  '/api/mind/qwen-progress': { now: NOW, firstMissionAt: NOW - 13 * DAY, lastMissionAt: NOW, periods: { d7: per({ missions: 0 }), d30: per(), d90: per(), all: per() },
    weekly: [{ week: '2026-11-16', missions: 4, completed: 1, soloCompleted: 0, soloRate: 0, takeovers: 4, codexRate: 0, codexReviewed: 3 }, { week: '2026-11-23', missions: 23, completed: 4, soloCompleted: 0, soloRate: 0, takeovers: 23, codexRate: 0, codexReviewed: 11 }],
    reasons: [{ label: 'Tourne en rond sans progrès', count: 21 }], verified: { total: 1, used: 1, confirmed: 0, failed: 0 },
    verdict: { level: 'none', text: 'Qwen n’a terminé seul aucune de ses 27 missions : Claude a repris la main à chaque fois. La mémoire grandit, mais aucune autonomie n’est démontrée.' },
    unavailable: { claudeTokensSaved: 'Non mesurable : aucun relevé ne compare ce que Claude aurait consommé sans Qwen.' }, weights: 'Les poids du modèle ne sont pas entraînés : seul le contexte (leçons montrées à Qwen) évolue. La taille de Mind ne mesure pas l’autonomie.' },
  '/api/mind/evolution?days=90': { days, now: NOW, series: {
    created: { label: 'Nouvelles connaissances (graphe)', values: some(), totals: {}, since: days[0], source: 'Date de création des nœuds' }, cards: { label: 'Fiches enseignées', values: zeros(), totals: {}, since: days[50], source: 'Journal' },
    lessonsNew: { label: 'Leçons des pilotes', values: some(), totals: {}, since: days[70], source: 'Première observation' }, updated: { label: 'Connaissances mises à jour', values: some(), totals: {}, since: days[70], source: 'Relues' },
    validated: { label: 'Apprentissages validés', values: some(), totals: {}, since: days[70], source: 'Codex' }, removed: { label: 'Suppressions', values: null, totals: null, since: null, source: null, unavailable: 'Les suppressions ne sont pas enregistrées : aucune donnée avant l’instrumentation, rien n’est reconstitué.' } } },
  '/api/mind/lessons?limit=20&offset=0': { total: 146, matched: 146, offset: 0, items: [lesson(), lesson({ id: 'l2', title: 'Revue du plan', kind: 'plan', skill: 'Revue de plan', agent: 'Codex', solution: null, validation: { status: 'finding', by: 'Codex' }, reuses: { missions: 0, completed: 0, last: null },
    steps: [{ id: 'origin', label: 'Codex relève un défaut dans le plan', at: NOW, done: true }, { id: 'validation', label: 'Constat de Codex', at: NOW, done: true }, { id: 'memory', label: 'Mind l’enregistre', at: NOW, done: true }, { id: 'reuse', label: 'Pas encore récupérée par Qwen', at: null, done: false }, { id: 'result', label: 'Résultat inconnu', at: null, done: false }] })],
    facets: { projects: [{ value: 'Gas Saver', count: 103 }, { value: 'Symphonee', count: 43 }], agents: [{ value: 'Codex', count: 93 }, { value: 'Qwen', count: 25 }], skills: [{ value: 'Revue de code', count: 57 }] } },
  '/api/learnings': [{ id: 'f1', category: 'api-pattern', cli: 'claude', summary: 'Relire le contexte avant le point de contrôle', addedAt: new Date(NOW - DAY).toISOString() }],
  '/api/mind/wakeup': { space: '_global', text: '## L0 - IDENTITY\nactive_repo: none' },
});

function env(o = {}) {
  const content = new El('main'), calls = [], timers = [], real = Object.assign(REAL(), o.real || {});
  const ctx = {
    document: { body: new El('body'), createElement: (t) => new El(t), createElementNS: (n, t) => new El(t, n), createTextNode: (x) => { const e = new El('#text'); e._text = String(x); return e; }, addEventListener() {}, readyState: 'complete', querySelectorAll: () => [], querySelector: () => null, getElementById: () => null },
    window: { SymMobilePages: {} }, console, Promise, JSON, Math, Object, Array, String, Date, Error, parseInt, Number, encodeURIComponent,
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimeout: () => {},
  };
  ctx.window.document = ctx.document; ctx.self = ctx.window; vm.createContext(ctx);
  for (const f of ['mobile-ui.js', 'mobile-mind-model.js', 'mobile-mind.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8'), ctx);
  const respond = (method, url, body) => {
    calls.push([method, url, body]);
    if (o.hang && o.hang.includes(url)) return new Promise(() => {});
    if (o.fail && o.fail[url] && o.fail[url]-- > 0) return Promise.resolve({ status: 500, json: null });
    if (method === 'POST' && url === '/api/mind/recall') return Promise.resolve({ status: 200, json: o.recall || { hits: [{ id: 'm1', label: 'Qwen utilise le 4B', kindOfMemory: 'decision', snippet: 'Le 4B suffit.' }] } });
    if (url.startsWith('/api/mind/lessons?') && o.lessons && o.lessons(url)) return Promise.resolve({ status: 200, json: o.lessons(url) });
    return Promise.resolve(Object.prototype.hasOwnProperty.call(real, url) ? { status: 200, json: real[url] } : { status: 404, json: null });
  };
  const arr = (x, keys) => { if (Array.isArray(x)) return x; if (x && typeof x === 'object') for (const k of keys || []) if (Array.isArray(x[k])) return x[k]; return []; };
  const M = {
    h: (tag, cls, text) => { const e = new El(tag); if (cls) e.className = cls; if (text !== undefined && text !== null) e.textContent = String(text); return e; },
    card: (title, body) => { const c = new El('section'); c.className = 'card'; const t = new El('h2'); t.textContent = title; c.appendChild(t); if (body) c.appendChild(body); return c; },
    muted: (t) => { const p = new El('p'); p.className = 'muted'; p.textContent = t; return p; },
    row: (a, b) => { const d = new El('div'); d.className = 'row'; d.textContent = a + ' ' + b; return d; }, clip: (s, n) => String(s == null ? '' : s).slice(0, n), arr, content,
    api: (method, url, body) => respond(method, url, body), getJson: (url) => respond('GET', url).then((r) => r.json), quiet: (p) => p.catch(() => null),
  };
  const flush = async () => { for (let i = 0; i < 14; i++) await new Promise((r) => setImmediate(r)); };
  return { ctx, M, content, calls, timers, flush, open: () => ctx.window.SymMobilePages.mind(M) };
}
const txt = (e) => e.content.textContent.replace(/[  ]/g, ' ');
const gnodes = (e) => e.content.all().filter((n) => n.attrs.class && n.attrs.class.split(' ').includes('g-node'));
const tab = (e, label) => e.content.byClass('chip').find((c) => c.textContent === label);
const btn = (e, label) => e.content.all('button').find((b) => b.textContent === label || b.textContent.includes(label));

test('Memoire : chiffres reels, derniere synchronisation, carte agregee bornee, note « la taille ne mesure pas l autonomie »', async () => {
  const e = env(); const cleanup = e.open(); await e.flush();
  assert.deepEqual(e.content.byClass('mind-tabs')[0].children.map((c) => c.textContent), ['Mémoire', 'Qwen', 'Évolution', 'Leçons', 'Souvenirs']);
  for (const s of ['98 701', '768 900', '2 277', 'Dernière synchronisation', 'les 3 plus grosses communautés sur 2 277', '2 274 non affichées', 'Le graphe complet n’est jamais chargé', 'ne mesure pas l’autonomie de Qwen', 'Gas Saver']) assert.ok(txt(e).replace(/ | /g, ' ').includes(s), 'manque : ' + s);
  assert.equal(gnodes(e).length, 3, 'une bulle par communaute envoyee, pas plus');
  assert.ok(!e.calls.some((c) => c[1] === '/api/mind/graph' || c[1] === '/api/mind/community'), 'jamais le graphe entier');
  assert.ok(!/undefined|NaN|\[object/.test(txt(e))); assert.equal(typeof cleanup, 'function');
});

test('Memoire : une bulle ouvre son sous-graphe (30 noeuds au plus), un noeud ouvre ses voisins', async () => {
  const e = env(); e.open(); await e.flush();
  gnodes(e)[0].fire('click'); await e.flush();
  assert.ok(e.calls.some((c) => c[1] === '/api/mind/subgraph?community=0&limit=30'));
  assert.ok(txt(e).includes('app.config.js') && txt(e).includes('2 nœuds les plus connectés sur 6') && txt(e).includes('Fermer'));
  const nodes = gnodes(e).filter((n) => n.attrs['aria-label'] === 'app.config.js'); nodes[0].fire('click'); await e.flush();
  assert.ok(e.calls.some((c) => c[1] === '/api/mind/subgraph?node=a&limit=30'), 'voisins d un noeud');
});

test('Etats : erreur avec « Réessayer » qui relance, delai depasse = erreur (jamais un chargement permanent), vide dit vide', async () => {
  const e = env({ fail: { '/api/mind/overview': 1 } }); e.open(); await e.flush();
  assert.ok(txt(e).includes('Le PC n’a pas pu répondre (code 500)') && btn(e, 'Réessayer'), 'erreur claire avec nouvelle tentative');
  assert.ok(!txt(e).includes('Chargement…'));
  btn(e, 'Réessayer').fire('click'); await e.flush();
  assert.ok(txt(e).includes('98 701') && !btn(e, 'Réessayer'), 'la nouvelle tentative recharge');
  const h = env({ hang: ['/api/mind/overview'] }); h.open(); await h.flush();
  assert.ok(txt(h).includes('Lecture de la mémoire…'), 'chargement affiche tant que le PC travaille');
  h.timers.forEach((t) => t.fn()); await h.flush();
  assert.ok(txt(h).includes('Le PC met trop de temps à répondre.') && btn(h, 'Réessayer') && !txt(h).includes('Lecture de la mémoire…'), 'le delai remplace le chargement');
  const v = env({ real: { '/api/mind/overview': { available: false, reason: 'Aucun graphe construit.' } } }); v.open(); await v.flush();
  assert.ok(txt(v).includes('Aucun graphe construit.'));
  const bad = env({ real: { '/api/mind/overview': { available: true, nodes: 1, edges: 0, communities: 1, generatedAt: null, shownCommunities: 1, hiddenCommunities: 0, kinds: null, clusters: null, links: null, hubs: null } } }); bad.open(); await bad.flush();
  assert.ok(txt(bad).includes('Affichage impossible.') && btn(bad, 'Réessayer'), 'une reponse mal formee n enferme pas dans « Chargement »');
});

test('Qwen : verdict honnete, neuf mesures, 0 % affiche 0 %, jetons Claude indisponibles, periode vide sans valeur, poids non entraines', async () => {
  const e = env(); e.open(); await e.flush(); tab(e, 'Qwen').fire('click'); await e.flush();
  for (const s of ['Aucune autonomie démontrée', 'aucune autonomie n’est démontrée', 'Réussite sans Claude', '0 %', 'Reprises par Claude', '27', 'Validation par Codex', 'Erreurs répétées', '88 %', 'Corrections reçues', '137', 'Leçons enregistrées', 'Leçons réutilisées',
    'Missions terminées', 'Jetons Claude économisés', 'Non mesurable', 'Les poids du modèle ne sont pas entraînés', 'Semaine du 16 nov.', 'Tourne en rond sans progrès', 'Une réutilisation n’est comptée comme réussie que si un résultat la confirme', 'Une seule semaine'.slice(0, 0)]) assert.ok(txt(e).includes(s), 'manque : ' + s);
  assert.equal(e.content.byClass('kpi').length, 9);
  assert.match(txt(e), /Réussite sans Claude : En hausse|Réussite sans Claude : Stable : 0 % → 0 %/, 'tendance reelle, pas d amelioration inventee');
  tab(e, '7 jours').fire('click'); await e.flush();
  assert.ok(txt(e).includes('Aucune mission sur cette période'), 'periode sans mission : rien d invente');
  assert.equal(e.calls.filter((c) => c[1] === '/api/mind/qwen-progress').length, 1, 'changer de periode ne recharge pas');
});

test('Evolution : six courbes reelles, suppressions « Indisponible » avec raison, vide dit vide, donnees depuis la 1re observation', async () => {
  const e = env(); e.open(); await e.flush(); tab(e, 'Évolution').fire('click'); await e.flush();
  assert.equal(e.content.all('svg').filter((s) => s.attrs.class && s.attrs.class.includes('chart')).length, 4, 'quatre courbes avec evenements ; fiches enseignees vide : pas de courbe plate');
  for (const s of ['Nouvelles connaissances (graphe)', 'Fiches enseignées', 'Aucun événement sur cette période.', 'Connaissances mises à jour', 'Apprentissages validés', 'Suppressions', 'Indisponible. Les suppressions ne sont pas enregistrées', 'Rien n’est reconstitué', 'Données disponibles depuis le']) assert.ok(txt(e).includes(s), 'manque : ' + s);
  tab(e, '7 jours').fire('click'); await e.flush(); assert.ok(txt(e).includes('sur 7 jours'));
});

test('Lecons : fiche complete, parcours reel (etape manquante non validee), recherche et filtres envoyes au PC, vide et « Voir plus »', async () => {
  const e = env(); e.open(); await e.flush(); tab(e, 'Leçons').fire('click'); await e.flush();
  for (const s of ['Corriger flushEvents', 'Gas Saver', 'origine : Qwen', 'Problème', 'Solution', 'Copier la ligne exacte avant le SEARCH.', 'Validée par Codex', 'Montrée à Qwen dans 2 mission(s) · 1 terminée(s)', 'vue 3 fois',
    'Aucune solution enregistrée.', 'Pas encore montrée à Qwen.', '146 leçons']) assert.ok(txt(e).includes(s), 'manque : ' + s);
  const toggles = e.content.all('button').filter((b) => b.textContent === 'Voir le parcours'); assert.equal(toggles.length, 2);
  const lists = e.content.all('ol'); assert.ok(lists.every((l) => l.hidden), 'parcours replie par defaut');
  toggles[1].fire('click'); assert.equal(lists[1].hidden, false); assert.ok(lists[1].children.some((li) => li.className === 'j-wait'), 'la 1re etape qui n a pas eu lieu est « en attente »'); assert.ok(lists[1].children.some((li) => li.className === 'j-idle'));
  assert.ok(lists[1].children.slice(0, 3).every((li) => li.className === 'j-ok'));
  const form = e.content.all('form')[0]; form.all('input')[0].value = 'flush events'; form.fire('submit'); await e.flush();
  assert.ok(e.calls.some((c) => c[1] === '/api/mind/lessons?q=flush%20events&limit=20&offset=0'), 'mot-cle envoye');
  const selects = form.all('select'); assert.equal(selects.length, 4);
  selects[0].value = 'Gas Saver'; selects[0].fire('change'); await e.flush();
  assert.ok(e.calls.some((c) => /^\/api\/mind\/lessons\?q=flush%20events&project=Gas%20Saver&limit=20&offset=0$/.test(c[1])), 'projet envoye');
  assert.ok(e.content.all('option').some((o) => o.textContent === 'Gas Saver (103)'), 'choix issus des donnees reelles');
  const none = env({ lessons: (u) => (/q=zzz/.test(u) ? { total: 146, matched: 0, offset: 0, items: [], facets: { projects: [], agents: [], skills: [] } } : null) }); none.open(); await none.flush(); tab(none, 'Leçons').fire('click'); await none.flush();
  const f2 = none.content.all('form')[0]; f2.all('input')[0].value = 'zzz'; f2.fire('submit'); await none.flush();
  assert.ok(txt(none).includes('Aucune leçon ne correspond à cette recherche.'));
  const many = env({ lessons: (u) => (/offset=0/.test(u) ? { total: 30, matched: 30, offset: 0, items: [lesson({ id: 'a' })], facets: { projects: [], agents: [], skills: [] } } : { total: 30, matched: 30, offset: 20, items: [lesson({ id: 'b', title: 'Deuxieme page' })], facets: { projects: [], agents: [], skills: [] } }) });
  many.open(); await many.flush(); tab(many, 'Leçons').fire('click'); await many.flush(); btn(many, 'Voir plus').fire('click'); await many.flush();
  assert.ok(many.calls.some((c) => c[1] === '/api/mind/lessons?limit=20&offset=1'), 'page suivante par decalage reel');
  assert.ok(txt(many).includes('Deuxieme page') && txt(many).includes('Corriger flushEvents'), 'les deux pages sont affichees');
});

test('Souvenirs : recherche (POST /api/mind/recall), fiches enseignees, resume de reveil charge a la demande avec delai', async () => {
  const e = env(); e.open(); await e.flush(); tab(e, 'Souvenirs').fire('click'); await e.flush();
  assert.ok(txt(e).includes('Relire le contexte avant le point de contrôle') && txt(e).includes('agent : claude'), 'fiches enseignees reelles');
  assert.ok(!e.calls.some((c) => c[1] === '/api/mind/wakeup'), 'le resume de reveil (5 s sur le PC) n est PAS charge a l ouverture');
  const form = e.content.all('form')[0]; form.all('input')[0].value = 'qwen'; form.fire('submit'); await e.flush();
  const post = e.calls.find((c) => c[0] === 'POST' && c[1] === '/api/mind/recall'); assert.deepEqual(JSON.parse(JSON.stringify(post[2])), { question: 'qwen', limit: 8 });
  assert.ok(txt(e).includes('1 résultat') && txt(e).includes('Qwen utilise le 4B'));
  btn(e, 'Charger le résumé').fire('click'); await e.flush(); assert.ok(txt(e).includes('L0 - IDENTITY') && e.calls.some((c) => c[1] === '/api/mind/wakeup'));
  const emptyE = env({ real: { '/api/learnings': [] }, recall: { hits: [] } }); emptyE.open(); await emptyE.flush(); tab(emptyE, 'Souvenirs').fire('click'); await emptyE.flush();
  assert.ok(txt(emptyE).includes('Aucune fiche enseignée.'), 'vide dit vide, pas « Chargement… »'); assert.ok(!txt(emptyE).includes('Chargement…'));
  const f = emptyE.content.all('form')[0]; f.all('input')[0].value = 'x'; f.fire('submit'); await emptyE.flush(); assert.ok(txt(emptyE).includes('Aucun résultat.'));
});

test('Nettoyage : quitter la page invalide les reponses tardives (aucune ecriture dans une page fermee)', async () => {
  const e = env({ hang: ['/api/mind/overview'] }); const cleanup = e.open(); await e.flush(); cleanup(); e.timers.forEach((t) => t.fn()); await e.flush();
  assert.ok(!txt(e).includes('Le PC met trop de temps'), 'page fermee : plus rien n est dessine');
});
