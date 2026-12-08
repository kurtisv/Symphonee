'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('./mind-progress');

const NOW = Date.UTC(2026, 10, 29, 12, 0, 0);
const DAY = 86400000;
const iso = (t) => new Date(t).toISOString();
const mission = (o = {}) => ({
  title: 'Mission ' + (o.n || 1), outcome: 'verify-failed', at: iso(NOW - (o.ago || 1) * DAY), implementer: 'claude-after-qwen',
  qwen: { handoffs: [{ reason: 'The model repeats the same actions with the same result', at: iso(NOW) }], input: 1000, output: 200, calls: 5, turns: 5 },
  reviews: [], trace: [], qwenMemory: { shown: { hints: [], methods: [] } }, ...o.extra,
});
const hist = (list) => [{ id: 'default', history: list }];

test('graphe : vue agregee bornee (communautes, liens entre elles), jamais le graphe entier, aucun chemin ni secret', () => {
  const nodes = [], edges = [], communities = {};
  for (let c = 0; c < 30; c++) {
    const ids = [];
    for (let i = 0; i < 5 + c; i++) { const id = 'n' + c + '_' + i; ids.push(id); nodes.push({ id, label: 'x' + id, kind: c % 2 ? 'code' : 'doc' }); }
    communities[c] = { label: c === 0 ? 'code: C:\\Users\\jean dupont\\secret\\fichier.js' : 'groupe ' + c, nodeIds: ids };
  }
  edges.push({ source: 'n0_0', target: 'n1_0' }, { source: 'n0_1', target: 'n1_1' }, { source: 'n0_0', target: 'n0_1' }, { source: 'n29_0', target: 'n28_0' });
  const o = P.overview({ nodes, edges, communities, gods: [{ id: 'n0_0', label: 'Centre', kind: 'repo', degree: 9 }], generatedAt: '2026-11-29T00:00:00Z' }, { top: 12 });
  assert.equal(o.available, true); assert.equal(o.nodes, nodes.length); assert.equal(o.edges, 4); assert.equal(o.communities, 30);
  assert.equal(o.clusters.length, 12, 'au plus 12 communautes envoyees'); assert.equal(o.hiddenCommunities, 18);
  assert.equal(o.clusters[0].size, 34, 'triees par taille'); assert.equal(o.clusters[0].id, '29');
  assert.ok(o.links.length >= 1 && o.links.every((l) => l.a !== l.b), 'liens entre communautes differentes seulement');
  assert.ok(JSON.stringify(o).length < 6000, 'quelques Ko, pas le graphe');
  assert.ok(!/jean|C:\\\\/i.test(JSON.stringify(o)), 'aucun chemin local');
  assert.deepEqual(P.overview(null), { available: false, reason: 'Aucun graphe construit.' });
});

test('sous-graphe : les noeuds les plus connectes d une communaute, liens mutuels seulement, borne', () => {
  const nodes = [], edges = [];
  for (let i = 0; i < 100; i++) nodes.push({ id: 'a' + i, label: 'noeud ' + i, kind: 'code' });
  for (let i = 1; i < 100; i++) edges.push({ source: 'a0', target: 'a' + i, relation: 'calls', confidence: 'EXTRACTED' });
  edges.push({ source: 'a1', target: 'a2' });
  const g = { nodes, edges, communities: { 7: { label: 'zone', nodeIds: nodes.map((n) => n.id) } } };
  const s = P.subgraph(g, { community: '7', limit: 20 });
  assert.equal(s.shown, 20); assert.equal(s.total, 100); assert.equal(s.nodes[0].id, 'a0', 'le plus connecte d abord');
  assert.ok(s.edges.every((e) => s.nodes.some((n) => n.id === e.a) && s.nodes.some((n) => n.id === e.b)), 'aucun lien vers un noeud absent');
  assert.equal(P.subgraph(g, { limit: 9999, community: '7' }).shown, 60, 'borne dure');
  const nb = P.subgraph(g, { node: 'a5' }); assert.equal(nb.total, 2, 'le noeud et son voisin');
  assert.equal(P.subgraph(g, { community: 'zzz' }).available, false); assert.equal(P.subgraph(g, {}).available, false); assert.equal(P.subgraph(g, { node: 'nope' }).available, false);
});

test('progression de Qwen : aucune mission terminee seul = 0 %, verdict « aucune autonomie », croissance de la memoire sans effet', () => {
  const list = []; for (let i = 0; i < 10; i++) list.push(mission({ n: i, ago: 2 + i, extra: { outcome: i < 3 ? 'completed' : 'verify-failed' } }));
  // 500 lecons de plus ne changent rien a la mesure d autonomie
  const lessons = []; for (let i = 0; i < 500; i++) lessons.push({ scope: 'x@P', kind: 'revue', key: 'k' + i, text: 't', count: 1, firstAt: NOW - DAY, lastAt: NOW - DAY });
  const a = P.qwenProgress({ histories: hist(list), lessons: [], verified: [], now: NOW }), b = P.qwenProgress({ histories: hist(list), lessons, verified: [], now: NOW });
  assert.equal(a.periods.all.missions, 10); assert.equal(a.periods.all.completed, 3); assert.equal(a.periods.all.soloCompleted, 0); assert.equal(a.periods.all.soloRate, 0);
  assert.equal(a.periods.all.takeovers, 10); assert.equal(a.verdict.level, 'none'); assert.match(a.verdict.text, /aucune autonomie/);
  assert.equal(b.verdict.level, a.verdict.level); assert.equal(b.periods.all.soloRate, a.periods.all.soloRate, 'la taille de Mind ne mesure pas l autonomie');
  assert.match(a.weights, /poids du modèle ne sont pas entraînés/); assert.match(a.unavailable.claudeTokensSaved, /Non mesurable/);
});

test('progression de Qwen : mission terminee seul (sans reprise) comptee, tendance 1re/2e moitie, trop peu de missions = pas de conclusion', () => {
  const few = P.qwenProgress({ histories: hist([mission({ n: 1 })]), lessons: [], verified: [], now: NOW });
  assert.equal(few.verdict.level, 'insufficient');
  const list = [];
  for (let i = 0; i < 12; i++) list.push(mission({ n: i, ago: 50 - i * 3, extra: i >= 8 ? { outcome: 'completed', implementer: 'qwen', qwen: { handoffs: [], input: 1, output: 1 } } : {} }));
  const p = P.qwenProgress({ histories: hist(list), lessons: [], verified: [], now: NOW });
  assert.equal(p.periods.all.soloCompleted, 4); assert.equal(p.verdict.level, 'improving'); assert.match(p.verdict.text, /0 % à 66[.,]7 %|0 % à 67 %|passe de 0 %/);
  assert.equal(p.periods.d7.missions, 0, 'periode vide : zero mission, pas de valeur inventee'); assert.equal(p.periods.d7.soloRate, null);
  assert.ok(p.weekly.length >= 2 && p.weekly.every((w) => w.week.length === 10));
});

test('progression de Qwen : validation Codex du 1er coup, reprises, lecons montrees, erreurs repetees, reutilisation reelle seulement', () => {
  const list = [
    mission({ n: 1, extra: { reviews: [{ verdict: 'PASS', at: iso(NOW) }], outcome: 'completed', qwenMemory: { shown: { hints: ['verification:la verification locale echouait'], methods: [] } } } }),
    mission({ n: 2, extra: { reviews: [{ verdict: 'FAIL', at: iso(NOW) }], trace: [{ kind: 'correction' }, { kind: 'correction' }] } }),
    mission({ n: 3, extra: { qwenMemory: { shown: { hints: ['verification:la verification locale echouait'], methods: [] } } } }),
  ];
  const lessons = [{ scope: 'a@P', kind: 'blockage', source: 'qwen-local', key: 'b1', text: 'x', count: 3, firstAt: NOW - DAY, lastAt: NOW - DAY }, { scope: 'a@P', kind: 'blockage', source: 'qwen-local', key: 'b2', text: 'y', count: 1, firstAt: NOW - DAY, lastAt: NOW - DAY }];
  const a = P.qwenProgress({ histories: hist(list), lessons, verified: [{ id: 'v', uses: 2, confirmed: 1, failed: 0 }], now: NOW }).periods.all;
  assert.deepEqual(a.codex, { reviewed: 2, firstPass: 1, rate: 50 }); assert.equal(a.corrections, 2); assert.equal(a.takeovers, 3);
  assert.deepEqual({ m: a.lessonsReused.missions, c: a.lessonsReused.completed }, { m: 2, c: 1 });
  assert.deepEqual(a.repeatedErrors, { repeated: 1, of: 2, rate: 50 }); assert.equal(a.lessonsRecorded, 2);
  assert.equal(P.qwenProgress({ histories: hist(list), lessons: [], verified: [{ id: 'v', uses: 2, confirmed: 1, failed: 0 }], now: NOW }).verified.confirmed, 1);
  assert.equal(P.qwenProgress({ histories: [], lessons: [], verified: [], now: NOW }).periods.all.missions, 0, 'sans historique : zero, verdict insuffisant');
});

test('lecons : fiche lisible (probleme, solution, validation, reutilisations), parcours reel, aucun chemin ni secret, filtres et pagination', () => {
  const lessons = [
    { scope: 'gas-saver@Gas Saver', kind: 'blockage', key: 'blockage:a', text: 'Le developpeur local (Qwen) a ete bloque sur "Corriger flushEvents du tracker" : The model declared itself stuck : cle AQ.FAKERN6IIqZpHBwGnMMaJ_DG-qdvV61gmp_4_wZDB dans C:\\Users\\jean dupont\\x\\y.js', count: 4, firstAt: NOW - 5 * DAY, lastAt: NOW - DAY, source: 'qwen-local' },
    { scope: 'gas-saver@Gas Saver', kind: 'aide-claude', key: 'aide-claude:a', text: 'Aide de Claude a Qwen sur "Corriger flushEvents du tracker" : Copier la ligne exacte avant de faire un SEARCH.', count: 1, firstAt: NOW - 4 * DAY, lastAt: NOW - 4 * DAY, source: 'qwen-local' },
    { scope: 'default@Symphonee (source)', kind: 'revue', key: 'revue:b', text: 'Le test ne couvre pas le cas nul.', count: 1, firstAt: NOW - 3 * DAY, lastAt: NOW - 3 * DAY, source: 'revue du code par Codex' },
  ];
  const histories = hist([mission({ n: 1, extra: { title: 'Corriger flushEvents du tracker', reviews: [{ verdict: 'PASS', at: iso(NOW) }], outcome: 'completed', qwenMemory: { shown: { hints: ['blockage:a'], methods: [] } } } })]);
  const r = P.learnings({ lessons, taughtLog: [{ k: 'gas-saver@Gas Saver|blockage:a', at: NOW }], histories, verified: [], now: NOW, filter: {} });
  assert.equal(r.total, 3); assert.deepEqual(r.facets.projects.map((x) => x.value).sort(), ['Gas Saver', 'Symphonee']);
  const b = r.items.find((c) => c.kind === 'blockage');
  assert.equal(b.project, 'Gas Saver'); assert.equal(b.agent, 'Qwen'); assert.equal(b.solution, 'Copier la ligne exacte avant de faire un SEARCH.', 'solution reliee par la tache citee');
  assert.equal(b.validation.status, 'validated'); assert.equal(b.reuses.missions, 1); assert.equal(b.reuses.completed, 1); assert.equal(b.seen, 4);
  assert.ok(!/AQ\.Ab8|jean/.test(JSON.stringify(r)), 'ni cle ni chemin dans la reponse');
  assert.deepEqual(b.steps.map((s) => [s.id, s.done]), [['origin', true], ['validation', true], ['memory', true], ['reuse', true], ['result', true]]);
  const rv = r.items.find((c) => c.kind === 'revue'); assert.equal(rv.agent, 'Codex'); assert.equal(rv.validation.status, 'finding'); assert.equal(rv.steps.find((s) => s.id === 'reuse').done, false, 'jamais recuperee : etape non faite');
  assert.equal(P.learnings({ lessons, histories, filter: { q: 'flusheve' } }).matched, 2);
  assert.equal(P.learnings({ lessons, histories, filter: { project: 'Symphonee' } }).matched, 1); assert.equal(P.learnings({ lessons, histories, filter: { agent: 'Qwen' } }).matched, 1);
  assert.equal(P.learnings({ lessons, histories, filter: { skill: 'Revue de code' } }).matched, 1); assert.equal(P.learnings({ lessons, histories, filter: { since: iso(NOW - 2 * DAY) } }).matched, 1, 'seulement les recentes');
  const page = P.learnings({ lessons, histories, filter: { limit: 2, offset: 2 } }); assert.equal(page.items.length, 1); assert.equal(page.matched, 3);
  assert.equal(P.learnings({ lessons: null, histories: null, filter: {} }).total, 0);
});

test('evolution : series par jour reelles, suppressions non mesurees (null + raison), aucune donnee avant la premiere observation', () => {
  const g = { nodes: [{ kind: 'memory', createdAt: iso(NOW - 2 * DAY) }, { kind: 'memory', createdAt: iso(NOW - 2 * DAY) }, { kind: 'code', createdAt: iso(NOW - 2 * DAY) }, { kind: 'conversation', createdAt: iso(NOW) }] };
  const lessons = [{ kind: 'revue', firstAt: NOW - DAY, lastAt: NOW - DAY, count: 1 }, { kind: 'blockage', firstAt: NOW - 5 * DAY, lastAt: NOW - DAY, count: 3 }];
  const seq = [{ ts: NOW - DAY, kind: 'teach' }, { ts: NOW - DAY, kind: 'teach' }, { ts: NOW, kind: 'task-saved' }];
  const e = P.evolution({ graph: g, lessons, verified: [{ createdAt: iso(NOW - DAY) }], sequences: seq, now: NOW, days: 30 });
  assert.equal(e.days.length, 30); assert.equal(e.series.created.totals.d90, 3, 'les noeuds de code ne comptent pas');
  assert.equal(e.series.cards.totals.d7, 2); assert.equal(e.series.lessonsNew.totals.d7, 2); assert.equal(e.series.updated.totals.d7, 1); assert.equal(e.series.validated.totals.d7, 2);
  assert.equal(e.series.removed.values, null); assert.match(e.series.removed.unavailable, /pas enregistrées/);
  assert.ok(e.series.cards.values.length === 30 && e.series.cards.since === e.days[28], 'depuis la premiere observation');
});
