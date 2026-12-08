'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../public/mobile-mind-model.js');

const progress = (o = {}) => ({
  periods: { d7: { missions: 0 }, all: { missions: 27, completed: 5, soloCompleted: 0, soloRate: 0, corrections: 137, takeovers: 27, handedBack: 27, lessonsRecorded: 51,
    lessonsReused: { missions: 27, completed: 5, soloCompleted: 0, rate: 18.5 }, repeatedErrors: { repeated: 22, of: 25, rate: 88 }, codex: { reviewed: 14, firstPass: 0, rate: 0 } }, ...o.periods },
  unavailable: { claudeTokensSaved: 'Non mesurable : aucun relevé.' }, weekly: o.weekly || [],
});

test('KPI de Qwen : neuf mesures, 0 % reste 0 %, periode vide = « Aucune mission » sans valeur, jetons Claude = indisponible avec raison', () => {
  const k = M.kpis(progress(), 'all'), by = Object.fromEntries(k.map((x) => [x.id, x]));
  assert.equal(k.length, 9); assert.equal(by.solo.value, '0 %'); assert.equal(by.solo.kind, 'err'); assert.match(by.solo.sub, /0 mission terminée par Qwen seul sur 27/);
  assert.equal(by.takeovers.value, '27'); assert.equal(by.codex.value, '0 %'); assert.equal(by.repeats.value, '88 %');
  assert.equal(by.tokens.unavailable, true); assert.equal(by.tokens.value, null); assert.match(by.tokens.sub, /Non mesurable/);
  const e = M.kpis(progress(), 'd7'); assert.ok(e.filter((x) => !x.unavailable).every((x) => x.value === null && /Aucune mission/.test(x.sub)), 'rien d inventé hors période');
  assert.deepEqual(M.kpis(progress(), 'zzz'), []); assert.deepEqual(M.kpis(null, 'all'), []);
});

test('verdict : couleurs honnetes, jamais vert sans amelioration mesuree', () => {
  assert.deepEqual([M.verdictView({ level: 'none', text: 'x' }).kind, M.verdictView({ level: 'flat' }).kind, M.verdictView({ level: 'insufficient' }).kind, M.verdictView({ level: 'improving' }).kind], ['err', 'wait', 'idle', 'ok']);
  assert.equal(M.verdictView(null).label, 'Indisponible');
});

test('tendance : pas de tendance avec une seule semaine ; hausse, baisse et stabilite avec seuil', () => {
  assert.match(M.trend([{ codexRate: 0 }], 'codexRate').text, /pas de tendance/);
  assert.equal(M.trend([{ codexRate: 0 }, { codexRate: 30 }], 'codexRate').kind, 'ok'); assert.equal(M.trend([{ codexRate: 40 }, { codexRate: 10 }], 'codexRate').kind, 'err');
  assert.equal(M.trend([{ codexRate: 10 }, { codexRate: 12 }], 'codexRate').kind, 'wait'); assert.equal(M.trend([{ codexRate: null }, { codexRate: 5 }], 'codexRate').kind, 'idle');
});

test('evolution : fenetre 7/30/90, total reel, note « donnees depuis », suppressions indisponibles', () => {
  const days = []; for (let i = 0; i < 90; i++) days.push('2026-' + (i < 31 ? '09' : i < 61 ? '10' : '11') + '-' + String((i % 30) + 1).padStart(2, '0'));
  const vals = days.map((_, i) => (i >= 83 ? 2 : 0));
  const ev = { days, series: { created: { label: 'N', values: vals, since: days[10] }, cards: { label: 'C', values: vals.map(() => 0), since: days[88] }, removed: { label: 'S', values: null, unavailable: 'Non enregistrées.' } } };
  const c7 = M.evolutionCards(ev, 7), c90 = M.evolutionCards(ev, 90);
  assert.equal(c7.find((x) => x.id === 'created').total, 14); assert.equal(c7[0].values.length, 7); assert.equal(c90.find((x) => x.id === 'created').values.length, 90);
  assert.equal(c7.find((x) => x.id === 'cards').empty, true, 'zero evenement = vide, pas une courbe plate presentee comme une progression');
  assert.match(c7.find((x) => x.id === 'cards').note, /Données disponibles depuis/); assert.equal(c7.find((x) => x.id === 'created').note, null);
  const rm = c7.find((x) => x.id === 'removed'); assert.equal(rm.unavailable, 'Non enregistrées.'); assert.equal(rm.values, undefined);
  assert.deepEqual(M.evolutionCards(null, 7), []);
});

test('graphe : positions deterministes, dans le cadre, rayon proportionnel a la taille ; sous-graphe : le plus connecte au centre', () => {
  const clusters = []; for (let i = 0; i < 12; i++) clusters.push({ id: String(i), size: 6000 - i * 400, label: 'g' + i, kind: 'code' });
  const a = M.clusterLayout(clusters, 320, 300), b = M.clusterLayout(clusters, 320, 300);
  assert.deepEqual(a, b); assert.equal(a.length, 12); assert.ok(a.every((p) => p.x - p.r >= 0 && p.x + p.r <= 320 && p.y - p.r >= 0 && p.y + p.r <= 300), 'tout dans le cadre');
  assert.ok(a[0].r > a[11].r);
  const nodes = []; for (let i = 0; i < 30; i++) nodes.push({ id: 'n' + i, label: 'l' + i, kind: 'code', degree: 100 - i });
  const l = M.nodeLayout(nodes, 320, 300); assert.equal(l[0].x, 160); assert.equal(l[0].y, 150); assert.equal(l.length, 30); assert.ok(l.every((p) => p.x > 0 && p.x < 320 && p.y > 0 && p.y < 300));
  assert.deepEqual(M.clusterLayout(null, 320, 300), []);
});

test('lecons : URL de recherche encodee, filtre actif detecte, parcours = premiere etape manquante « en attente », les suivantes « pas encore »', () => {
  const u = M.lessonsUrl({ q: 'flush events', project: 'Gas Saver', agent: 'Qwen', days: 7, now: Date.UTC(2026, 10, 29), limit: 20, offset: 40 });
  assert.match(u, /^\/api\/mind\/lessons\?q=flush%20events&project=Gas%20Saver&agent=Qwen&since=2026-11-22T00%3A00%3A00\.000Z&limit=20&offset=40$/);
  assert.equal(M.lessonsUrl({}), '/api/mind/lessons?limit=20&offset=0'); assert.equal(M.hasFilter({}), false); assert.equal(M.hasFilter({ skill: 'x' }), true);
  const k = M.stepKinds([{ id: 'origin', label: 'a', at: 1, done: true }, { id: 'validation', label: 'b', done: false }, { id: 'memory', label: 'c', at: 2, done: true }, { id: 'reuse', label: 'd', done: false }, { id: 'result', label: 'e', done: false }]);
  assert.deepEqual(k.map((s) => s.kind), ['ok', 'wait', 'ok', 'idle', 'idle']);
  assert.equal(M.validationView({ status: 'rejected' }).kind, 'err'); assert.equal(M.validationView(null).kind, 'idle');
});

test('formats : pourcentage francais, dates, ancienneté', () => {
  assert.equal(M.pctText(66.7), '66,7 %'); assert.equal(M.pctText(0), '0 %'); assert.equal(M.pctText(null), 'Indisponible'); assert.equal(M.nf(null), null);
  assert.equal(M.dayFr('2026-11-14'), '14 nov.'); assert.equal(M.dayFr('zz'), '');
  assert.equal(M.ago(1000, 1000 + 30000), 'à l’instant'); assert.equal(M.ago(0, 3 * 3600 * 1000), 'il y a 3 h'); assert.equal(M.ago(null, 1), null);
});
