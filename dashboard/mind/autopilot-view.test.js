'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const AV = require('./autopilot-view');

const NOW = Date.UTC(2026, 10, 29, 18, 0, 0);
const iso = (t) => new Date(t).toISOString();
const LIM = { dailyCompletions: 50, dailyDiscoveries: 100, dailyCalls: 300, dailyTokenBudget: 500000000, repairs: 5, planRevisions: 1 };
const snap = (o = {}) => ({ pilot: 'p', label: 'Pilote', repoName: 'Projet', status: 'waiting', profileLabel: 'Standard', limits: LIM, budget: { calls: 10, chargedTokens: 1000 }, today: { completed: 0, discoveries: 0 }, schedule: null, inWindow: true, dayPlan: false, ...o });
const state = (o = {}) => ({ enabled: true, active: null, history: [], events: [], queue: [], nextAt: 0, error: null, ...o });
const view = (s, sn, extra = {}) => AV.explain({ snap: sn, state: s, dayPlan: extra.dayPlan || null, decisionsOpen: extra.open || 0, now: NOW });
const park = (reason, o = {}) => state({ active: { stage: 'budget-wait', waitingStage: 'implement', parkReason: reason, plan: { title: 'T' }, trace: [], ...o }, nextAt: NOW + 3600000 });

test('etats en clair : chaque motif a sa propre explication, sa consequence, sa reprise et son echeance', () => {
  const cases = [
    ['credit', 'Quota ou crédit d’un agent épuisé', true], ['quota', 'Plafond d’appels ou de jetons du jour', true], ['window', 'Horaire non autorisé', true],
    ['owner', 'Autorisation humaine nécessaire', false], ['restart', 'Reprise après redémarrage', true], ['qwen-paused', 'Qwen en pause', true], ['environment', 'Problème technique (environnement)', true],
  ];
  for (const [reason, label, auto] of cases) {
    const e = view(park(reason), snap({ status: 'waiting' }), { open: 1 });
    assert.equal(e.label, label, reason); assert.equal(e.autoResume, auto, 'reprise automatique : ' + reason); assert.ok(e.reason.length > 10 && e.consequence.length > 5, 'motif et consequence : ' + reason);
    if (auto && reason !== 'owner') assert.equal(e.resumeAt, NOW + 3600000, 'echeance connue : ' + reason);
  }
  const o = view(park('owner'), snap(), { open: 2 }); assert.equal(o.needsHuman, true); assert.match(o.reason, /2 demande/); assert.equal(o.resumeAt, null, 'aucune echeance inventee quand c est vous qu on attend');
});

test('etats en clair : au travail, desactive, interrompu, erreur, absence de mission, prets, entre deux missions', () => {
  assert.equal(view(state({ active: { stage: 'implement', waitingStage: null, plan: {}, trace: [] } }), snap({ status: 'running' })).label, 'Au travail');
  assert.equal(view(state({ enabled: false }), snap({ status: 'disabled' })).label, 'Désactivé');
  const i = view(state({ enabled: false, active: { stage: 'implement', waitingStage: null, trace: [] } }), snap()); assert.equal(i.label, 'Interrompu'); assert.equal(i.needsHuman, true); assert.equal(i.autoResume, false);
  const er = view(state({ enabled: false, error: 'boom C:\\Users\\jean dupont\\x' }), snap()); assert.equal(er.label, 'Problème technique'); assert.ok(!/jean|C:\\/.test(er.reason), 'aucun chemin local');
  const none = view(state({ nextAt: NOW + 3600000, history: [{ title: '(discovery)', outcome: 'no-task' }] }), snap());
  assert.equal(none.label, 'Aucune mission disponible'); assert.equal(none.autoResume, true);
  assert.equal(view(state({ nextAt: NOW - 1 }), snap({ status: 'active' })).label, 'Prêt');
  assert.equal(view(state({ nextAt: NOW + 3600000, queue: [{ key: 'a' }] }), snap()).label, 'Entre deux missions');
  assert.equal(view(state(), snap({ status: 'waiting', schedule: { start: '22:00', end: '04:00' }, inWindow: false })).label, 'Horaire non autorisé');
});

test('plafonds du jour : le plafond de 50 missions est une limite de securite, jamais un objectif ; recherches, appels et jetons nommes', () => {
  const cap = view(state({ nextAt: NOW + 3600000 }), snap({ status: 'quota', today: { completed: 50, discoveries: 3 } }));
  assert.equal(cap.label, 'Plafond de sécurité atteint'); assert.match(cap.reason, /pas un objectif/);
  assert.equal(view(state({ nextAt: NOW + 1 }), snap({ status: 'quota', today: { completed: 1, discoveries: 100 } })).label, 'Plafond de recherches du jour');
  assert.equal(view(state(), snap({ status: 'quota', today: { completed: 1, discoveries: 1 } })).label, 'Plafond d’appels ou de jetons du jour');
});

test('plan de la journee : allocation atteinte ou plage reservee, avec virgule francaise et echeance', () => {
  const dp = { enabled: true, reservePct: 30, quiet: [{ start: '13:00', end: '14:00' }], hoursOpenNow: false, nextHoursOpen: NOW + 1800000, pace: { known: true, ok: false, usedToday: 11, allowedToday: 7.375 } };
  const a = view(park('window'), snap({ dayPlan: true }), { dayPlan: dp }); assert.equal(a.label, 'Plan de la journée : allocation atteinte'); assert.match(a.reason, /11 % utilisés pour 7,4 % autorisés/); assert.match(a.reason, /30 %/);
  const b = view(park('window'), snap({ dayPlan: true }), { dayPlan: { ...dp, pace: { known: true, ok: true } } }); assert.equal(b.label, 'Horaire non autorisé'); assert.match(b.reason, /13:00–14:00/); assert.equal(b.resumeAt, NOW + 1800000);
  const idle = view(state({ nextAt: NOW + 3600000, events: [{ kind: 'schedule', msg: 'Day plan: no slot for this pilot now' }] }), snap({ dayPlan: true }), { dayPlan: dp });
  assert.equal(idle.label, 'Plan de la journée : allocation atteinte');
});

test('cycle de travail : sept etapes, passage par Claude CONDITIONNEL, jamais « utilise » sans trace', () => {
  const trace = (list) => list.map(([kind, stage, executor]) => ({ kind, stage, executor, at: iso(NOW) }));
  const noClaude = AV.cycle({ trace: trace([['dispatch', 'discover', 'claude'], ['dispatch', 'plan-review', 'codex'], ['dispatch', 'implement', 'qwen'], ['qwen-run'], ['verify']]), stage: 'verify', plan: {}, reviews: [] }, { live: true });
  assert.deepEqual(noClaude.map((s) => s.id), ['select', 'implement', 'verify', 'claude', 'review', 'learn', 'close']);
  assert.equal(noClaude[1].label, 'Analyse et exécution par Qwen'); assert.equal(noClaude[3].state, 'pending'); assert.match(noClaude[3].detail, /Seulement si Qwen est bloqué/); assert.equal(noClaude[2].state, 'active');
  const taken = AV.cycle({ implementer: 'claude-after-qwen', trace: trace([['dispatch', 'implement', 'qwen'], ['qwen-run'], ['dispatch', 'coach', 'claude'], ['verify']]), reviews: [], outcome: 'verify-failed' }, { live: false });
  assert.equal(taken.find((s) => s.id === 'claude').state, 'done'); assert.equal(taken.find((s) => s.id === 'verify').state, 'failed');
  const liveRefused = AV.cycle({ trace: trace([['dispatch', 'code-review', 'codex'], ['review']]), reviews: [{ verdict: 'FAIL' }], stage: 'repair', plan: {} }, { live: true });
  assert.equal(liveRefused.find((s) => s.id === 'review').state, 'refused', 'mission en cours : un refus de Codex n est pas un echec final, la correction suit');
  const claudeOnly = AV.cycle({ implementer: 'claude', trace: trace([['dispatch', 'implement', 'claude'], ['verify']]), reviews: [], outcome: 'completed' }, { live: false });
  assert.equal(claudeOnly[1].label, 'Exécution'); assert.equal(claudeOnly.find((s) => s.id === 'claude').state, 'skipped', 'Qwen non utilise : pas de reprise a signaler');
  assert.equal(claudeOnly.find((s) => s.id === 'close').state, 'failed', 'terminee mais sans Codex ni commit : pas une reussite');
});

test('reussite VERIFIEE : terminee + commit + dernier verdict PASS ; une boucle terminee ne suffit pas ; le verdict final prime sur la liste', () => {
  const ok = { outcome: 'completed', commit: 'abc1234', reviews: [{ verdict: 'FAIL' }, { verdict: 'FAIL' }], reviewerEvidence: 'VERDICT: PASS\n\nRAS' };
  assert.equal(AV.isVerifiedSuccess(ok), true, 'le verdict final (texte de relecture) l emporte sur les refus precedents');
  assert.equal(AV.isVerifiedSuccess({ ...ok, commit: null }), false); assert.equal(AV.isVerifiedSuccess({ ...ok, reviewerEvidence: 'VERDICT: FAIL', reviews: [{ verdict: 'PASS' }] }), false);
  assert.equal(AV.isVerifiedSuccess({ outcome: 'completed', commit: 'x', reviews: [] }), false, 'sans verdict de Codex');
  assert.equal(AV.isVerifiedSuccess({ outcome: 'review-rejected', commit: 'x', reviewerEvidence: 'VERDICT: PASS' }), false);
});

test('tentatives et escalade : refus de Codex, corrections, reprises de Claude, raisons en clair, limites reelles', () => {
  const m = { repairs: 3, planRevisions: 1, implementer: 'claude-after-qwen', qwen: { handoffs: [{ at: iso(NOW), stage: 'implement', reason: 'The model repeats the same actions with the same result' }] },
    reviews: [{ at: iso(NOW), verdict: 'FAIL', text: 'VERDICT: FAIL\n\n**NO-GO** la condition 3 manque' }, { at: iso(NOW + 1), verdict: 'PASS', text: 'VERDICT: PASS' }],
    trace: [{ kind: 'qwen-run' }, { kind: 'qwen-run' }, { kind: 'qwen-stopped' }, { kind: 'correction' }, { kind: 'correction' }, { kind: 'dispatch', stage: 'repair' }, { kind: 'dispatch', stage: 'coach' }] };
  const a = AV.attempts(m, LIM);
  assert.deepEqual({ r: a.qwenRuns, f: a.codexRefusals, c: a.correctionsAsked, d: a.correctionsDone, t: a.claudeTakeovers, k: a.coaching, rp: a.repairs, lim: a.repairsLimit }, { r: 2, f: 1, c: 2, d: 1, t: 1, k: 1, rp: 3, lim: 5 });
  assert.ok(a.reasons.some((x) => x.who === 'Qwen' && /tournait en rond/.test(x.text)) && a.reasons.some((x) => x.who === 'Codex' && /NO-GO/.test(x.text)));
  const esc = AV.escalation(a, true).join(' | '); assert.match(esc, /Réparations : 3 sur 5/); assert.match(esc, /Révisions du plan : 1 sur 1/); assert.match(esc, /Claude reprend la main/); assert.match(esc, /enseigner/);
  assert.ok(!/Claude reprend la main/.test(AV.escalation(a, false).join(' ')), 'pas de reprise a promettre si Qwen n est pas utilise');
});

test('vue d ensemble : groupes actif / attente / suspendu / bloque / desactive, controles a distance non offerts avec la raison', () => {
  const mk = (id, st, sn, extra) => ({ id, state: st, snap: sn, qwenOn: false, ...extra });
  const o = AV.overview({ pilots: [mk('a', state({ active: { stage: 'implement', waitingStage: null, plan: { title: 'X' }, trace: [] } }), snap({ status: 'running' })), mk('b', park('owner'), snap()), mk('c', state({ enabled: false }), snap({ status: 'disabled' })),
    mk('d', state({ enabled: false, error: 'x' }), snap())], decisions: { items: [] }, dayPlan: null, lessons: [], now: NOW });
  assert.deepEqual(o.counts, { active: 1, waiting: 0, suspended: 1, blocked: 1, disabled: 1 });
  assert.equal(o.pilots[0].active.title, 'X'); assert.equal(o.pilots[0].controls.phone, false); assert.match(o.pilots[0].controls.why, /réservées au PC/);
  assert.ok(o.pilots[0].controls.supported.length >= 3);
  const broken = AV.overview({ pilots: [{ id: 'z', state: null, snap: null }], decisions: null, dayPlan: null, lessons: [], now: NOW }); assert.equal(broken.pilots[0].group, 'blocked', 'un pilote illisible est signale, pas masque');
});

test('historique et statistiques : reussies verifiees, echecs, reprises ; plafond non presente comme objectif ; aucune donnee locale', () => {
  const E = (o) => ({ title: 'M' + Math.random(), outcome: 'completed', at: iso(NOW - 3600000), commit: 'abcdef1234', reviewerEvidence: 'VERDICT: PASS', trace: [{ kind: 'dispatch', at: iso(NOW - 7200000) }], repairs: 1, evidence: ['src/a.ts:10-20'], verified: ['jest'], proofRun: { ok: true, files: ['src/__tests__/a.test.ts'], failsBefore: true, passesAfter: true }, ...o });
  const hist = [E({}), E({ commit: null }), E({ outcome: 'review-rejected', commit: null, reviewerEvidence: 'VERDICT: FAIL' }), E({ implementer: 'claude-after-qwen', qwen: { handoffs: [{ reason: 'x' }], calls: 3 } }), E({ outcome: 'interrupted', commit: null }), { title: '(discovery)', outcome: 'no-task' }];
  const p = { id: 'p', state: state({ history: hist }), snap: snap(), qwenOn: true };
  const m = AV.missions({ pilots: [p], lessons: [], filter: {} });
  assert.equal(m.total, 5, 'la decouverte n est pas une mission'); assert.deepEqual(m.counts, { verified: 2, failed: 1, suspended: 1, taken: 1, notVerified: 1 });
  const row = m.items.find((x) => x.verified); assert.deepEqual(row.tests.proofFiles, ['src/__tests__/a.test.ts']); assert.deepEqual(row.filesCited, ['src/a.ts']); assert.equal(row.commit, 'abcdef1'); assert.equal(row.final, 'Réussie et vérifiée');
  assert.equal(m.items.find((x) => x.outcome === 'completed' && !x.verified && x.commit === null).final, 'Terminée, non vérifiée');
  assert.equal(AV.missions({ pilots: [p], lessons: [], filter: { kind: 'verified' } }).matched, 2); assert.equal(AV.missions({ pilots: [p], lessons: [], filter: { kind: 'taken' } }).matched, 1);
  const s = AV.stats({ pilots: [p], decisions: { items: [{ answer: { by: 'phone' } }, { answer: { by: 'executor' } }] }, now: NOW }).periods.all;
  assert.deepEqual({ n: s.missions, v: s.verified, nv: s.notVerified, rate: s.successRate, t: s.claudeTakeovers, q: s.qwenAutonomous, h: s.humanAnswers }, { n: 5, v: 2, nv: 1, rate: 50, t: 1, q: 0, h: 1 });
  assert.match(AV.stats({ pilots: [p], decisions: null, now: NOW }).note, /jamais un objectif/);
  assert.ok(!/jean|C:\\\\/i.test(JSON.stringify(m)));
});

test('decisions : risque par categorie, politique reelle, recommandation prudente, confirmation pour les categories a haut risque', () => {
  const d = (category) => AV.decisionInfo({ category, consequences: 'Si autorise, X.' }, { 'test-infra': 'auto' });
  assert.deepEqual([d('deploy').risk, d('secrets').risk, d('protected-zone').risk, d('product').risk, d('test-infra').risk], ['high', 'high', 'medium', 'medium', 'low']);
  assert.equal(d('deploy').confirm, true); assert.equal(d('product').confirm, false); assert.match(d('deploy').policy, /toujours posée au propriétaire/); assert.match(d('test-infra').policy, /mot sensible/);
  assert.equal(d('deploy').ifAccepted, 'Si autorise, X.'); assert.match(d('deploy').ifRefused, /rien n’est modifié/);
  assert.equal(AV.decisionInfo({ category: 'inconnue' }, {}).risk, 'medium');
});

test('plan de la journee : limite de la SEMAINE atteinte (arret dur) distinguee de l allocation du jour', () => {
  const dp = (pace) => ({ enabled: true, reservePct: 30, quiet: [], hoursOpenNow: true, pace });
  const week = view(park('window'), snap({ dayPlan: true }), { dayPlan: dp({ known: true, ok: false, hardStop: true, usedPct: 70, ceiling: 70 }) });
  assert.equal(week.label, 'Limite de la semaine atteinte'); assert.match(week.reason, /70 % utilisés, plafond 70 %, 30 % gardés pour vous/); assert.equal(week.autoResume, true);
  const day = view(park('window'), snap({ dayPlan: true }), { dayPlan: dp({ known: true, ok: false, hardStop: false, usedToday: 9, allowedToday: 6.3 }) });
  assert.equal(day.label, 'Plan de la journée : allocation atteinte');
  const idle = view(state({ nextAt: NOW + 3600000, events: [] }), snap({ dayPlan: true }), { dayPlan: dp({ known: true, ok: false, hardStop: true, usedPct: 71, ceiling: 70 }) });
  assert.equal(idle.label, 'Limite de la semaine atteinte');
});

test('overview : le partage egal (tranche, proprietaire, nombre de pilotes) est transmis au telephone, rien d invente', () => {
  const dp = { enabled: true, reservePct: 30, quiet: [], pace: null, hoursOpenNow: true, owner: 'b', share: true, slot: { index: 0, count: 2, startsAt: 1, endsAt: 2, openMinutes: 1200, sliceMinutes: 600 }, slotOwner: 'a' };
  const o = require('./autopilot-view').overview({ pilots: [], decisions: null, dayPlan: dp, lessons: [], now: 1000 });
  assert.equal(o.dayPlan.share, true); assert.equal(o.dayPlan.slotOwner, 'a'); assert.equal(o.dayPlan.owner, 'b'); assert.equal(o.dayPlan.slot.count, 2);
  const none = require('./autopilot-view').overview({ pilots: [], decisions: null, dayPlan: { enabled: true, quiet: [] }, lessons: [], now: 1000 });
  assert.equal(none.dayPlan.slot, null); assert.equal(none.dayPlan.slotOwner, null);
});

test('pilotView : avec le planificateur, la fenetre fixe n est pas affichee (elle est remplacee) ; sans lui, elle l est', () => {
  const mk = (o) => ({ pilot: { id: 'p', state: state(), snap: snap({ schedule: { start: '14:00', end: '19:00' }, inWindow: true, ...o }) }, decisions: null, dayPlan: null, lessons: [], now: NOW });
  const withPlan = AV.pilotView(mk({ dayPlan: true }));
  assert.equal(withPlan.window, null); assert.deepEqual(withPlan.plan, { slotOpen: true });
  const legacy = AV.pilotView(mk({}));
  assert.deepEqual(legacy.window, { start: '14:00', end: '19:00', open: true }); assert.equal(legacy.plan, null);
});
