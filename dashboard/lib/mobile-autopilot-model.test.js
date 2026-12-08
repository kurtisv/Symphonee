'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../public/mobile-autopilot-model.js');

test('reprise : automatique avec echeance, automatique sans echeance, impossible sans vous, jamais d echeance inventee', () => {
  const now = new Date(2026, 10, 29, 14, 0).getTime(), tomorrow = new Date(2026, 10, 30, 0, 0).getTime();
  assert.equal(A.resumeLine({ autoResume: true, resumeAt: tomorrow }, now), 'Reprise automatique prévue demain à 00 h 00');
  assert.equal(A.resumeLine({ autoResume: true, resumeAt: null }, now), 'Reprise automatique (échéance inconnue)');
  assert.match(A.resumeLine({ autoResume: false, needsHuman: true }, now), /votre action est nécessaire/); assert.match(A.resumeLine({ autoResume: false, needsHuman: false }, now), /depuis le PC/);
  assert.equal(A.resumeLine({ autoResume: null, code: 'running' }, now), 'Rien à reprendre : en cours'); assert.equal(A.resumeLine(null, now), 'Reprise : indisponible');
});

test('groupes et compteurs : cinq categories, valeurs absentes = null', () => {
  assert.deepEqual(A.counts({ counts: { active: 1, waiting: 2, suspended: 0, blocked: 0, disabled: 3 } }).map((c) => c.value), [1, 2, 0, 0, 3]);
  assert.deepEqual(A.counts(null).map((c) => c.value), [null, null, null, null, null]);
  assert.equal(A.groupView('blocked').kind, 'err'); assert.equal(A.groupView('active').label, 'Actif'); assert.equal(A.groupView('zzz').label, 'Indisponible');
});

test('taches planifiees : controles periodiques, boucles et autres taches ne sont pas melanges ; aucune invite ni chemin n est conserve', () => {
  const r = A.classifyJobs([{ id: 'j1', name: 'PleinSens boucle predictions - lancement 08:00', kind: 'script', schedule: 'daily 08:00', enabled: false, prompt: 'node C:/secret.js', script: 'C:/x.js' },
    { id: 'j2', name: 'Controle des autopilotes', schedule: 'every 30m', enabled: true }, { id: 'j3', name: 'Rapport hebdo', schedule: 'weekly' }, null, 'x']);
  assert.deepEqual([r.loops.length, r.checks.length, r.tasks.length], [1, 1, 1]); assert.equal(r.loops[0].enabled, false);
  assert.ok(!/secret|C:\//.test(JSON.stringify(r)), 'aucune invite ni chemin'); assert.deepEqual(A.classifyJobs(null), { loops: [], checks: [], tasks: [] });
});

test('statistiques : « terminee » = verifiee ; 0 reste 0 ; periode vide sans valeur ; reussites autonomes de Qwen', () => {
  const stats = { periods: { d7: { missions: 0 }, all: { missions: 80, closed: 69, verified: 18, notVerified: 7, successRate: 26.1, failed: 44, ownerRequests: 21, humanAnswers: 3, claudeTakeovers: 27, claudeWrote: 45, qwenMissions: 27, qwenAutonomous: 0 } } };
  const c = Object.fromEntries(A.statCards(stats, 'all').map((x) => [x.id, x]));
  assert.equal(A.statCards(stats, 'all').length, 7); assert.equal(c.verified.value, '18'); assert.match(c.verified.sub, /validé par Codex/); assert.equal(c.rate.value, '26,1 %'); assert.equal(c.qwen.value, '0'); assert.equal(c.qwen.kind, 'err');
  assert.equal(c.unverified.value, '7'); assert.match(c.unverified.sub, /sans commit ou sans validation/);
  const e = A.statCards(stats, 'd7'); assert.ok(e.every((x) => x.value === null && /Aucune mission/.test(x.sub))); assert.deepEqual(A.statCards(null, 'all'), []);
});

test('cycle, risque, statuts de decision, filtres d historique', () => {
  assert.deepEqual(A.cycleView([{ id: 'claude', label: 'x', state: 'skipped', detail: 'd' }, { id: 'review', label: 'y', state: 'failed' }, { id: 'review', label: 'z', state: 'refused' }]).map((s) => [s.kind, s.badge]), [['idle', 'Non nécessaire'], ['err', 'Échec'], ['wait', 'Refusé, correction demandée']]);
  assert.deepEqual([A.riskView({ risk: 'high', confirm: true }).kind, A.riskView({ risk: 'medium' }).label, A.riskView(null).label], ['err', 'Risque moyen', 'Risque inconnu']); assert.equal(A.riskView({ risk: 'high', confirm: true }).confirm, true);
  assert.equal(A.statusView('answered-resume-pending').label, 'Réponse donnée, reprise en attente'); assert.equal(A.isOpen({ status: 'waiting' }), true); assert.equal(A.isOpen({ status: 'answered-resume-pending' }), false);
  assert.equal(A.missionsUrl({}), '/api/mind/missions?limit=15&offset=0'); assert.equal(A.missionsUrl({ pilot: 'gas-saver', kind: 'taken', offset: 15 }), '/api/mind/missions?pilot=gas-saver&kind=taken&limit=15&offset=15');
  assert.equal(A.missionFilters().length, 5);
});

test('formats : duree, date', () => {
  assert.equal(A.durationFr(30000), 'moins d’une minute'); assert.equal(A.durationFr(45 * 60000), '45 min'); assert.equal(A.durationFr(125 * 60000), '2 h 05'); assert.equal(A.durationFr(5 * 86400000), '5 j'); assert.equal(A.durationFr(null), null);
  assert.equal(A.dateFr(new Date(2026, 10, 29, 9, 5).getTime()), '29 nov. 09 h 05'); assert.equal(A.dateFr(null), null);
});
