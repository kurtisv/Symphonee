'use strict';
// Modele de l'Accueil du telephone (public/mobile-home-model.js) : chaque chiffre, chaque raison et chaque alerte vient d'une donnee reelle ;
// une source muette donne null / « indisponible », jamais une valeur supposee.
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('../public/mobile-home-model.js');

const NOW = new Date(2026, 10, 29, 12, 0, 0).getTime();
const at = (h, m = 0, d = 29) => new Date(2026, 10, d, h, m, 0, 0).getTime();
const iso = (ts) => new Date(ts).toISOString();

function pilot(o = {}) {
  return { id: 'gas-saver', label: 'Gas Saver (nuit)', repoName: 'Gas Saver', enabled: true, status: 'waiting', error: null, nextAt: null, inWindow: true, dayPlan: true,
    pipeline: ['discover', 'plan-review', 'implement', 'verify', 'code-review', 'repair', 'done'], limits: { dailyCompletions: 50, repairs: 5, planRevisions: 1 },
    today: { completed: 0, discoveries: 0 }, qwen: null, active: null, queue: [], suspended: [], history: [], events: [], budget: null, lastCalls: {}, ...o };
}
const activeOf = (o = {}) => ({ stage: 'implement', waitingStage: null, parkReason: null, startedAt: at(11, 0), creditHits: 0, repairs: 2, planRevisions: 1, implementer: 'qwen', currentProvider: null, verify: null, reviewVerdict: null, trace: [],
  plan: { title: 'Corriger le cache des stations', objective: 'Ne plus mémoriser un échec réseau comme « zone vide ».', category: 'correctness', severity: 'wrong-price' }, ...o });
const input = (o = {}) => ({ now: NOW, syncAt: NOW, facts: { now: NOW, pilots: [pilot()], ai: { qwen: { reachable: true, loaded: [{ id: 'qwen/qwen3.5-9b', context: 8192 }] }, claude: { ok: true, ageMin: 2, windows: [{ name: '5 h', usedPct: 23, resetsAt: at(15, 0) }, { name: '7 jours', usedPct: 11, resetsAt: at(1, 0, 6) }] }, codex: { ok: true, ageMin: 5, windows: [{ name: '7 jours', usedPct: 4, resetsAt: at(1, 0, 6) }] } } },
  agents: [{ termId: 'main', alive: true }, { termId: 'term-1', alive: true }], tasks: [], decisions: { items: [] }, dayPlan: { enabled: true, hoursOpenNow: true, pilots: [], pace: { known: true, ok: true, ceiling: 70 }, reservePct: 30 }, jobs: [], pending: [], ...o });

test('indicateurs : terminees par periode, en cours / en attente / bloquees, terminaux ; rien d invente', () => {
  const hist = [
    { at: iso(at(9, 0)), outcome: 'completed', title: 'A' }, { at: iso(at(8, 0)), outcome: 'verify-failed', title: 'B' },
    { at: iso(at(10, 0, 27)), outcome: 'completed', title: 'C' }, { at: iso(at(10, 0, 5)), outcome: 'completed', title: 'D' },
  ];
  const p1 = pilot({ history: hist, active: activeOf(), queue: [{ title: 'Q1' }, { title: 'Q2' }] });
  const p2 = pilot({ id: 'default', label: 'Principale', active: activeOf({ waitingStage: 'repair', parkReason: 'credit' }), queue: [] });
  const k = (period) => H.kpis(input({ facts: { pilots: [p1, p2], ai: {} } }), period);
  assert.equal(k('today').completed, 1); assert.equal(k('7d').completed, 2); assert.equal(k('30d').completed, 3);
  assert.equal(k('today').running, 1); assert.equal(k('today').waiting, 2, 'file : 2 taches'); assert.equal(k('today').blocked, 1, 'une tache parquee pour limite d usage');
  assert.equal(k('today').terminals, 2);
  assert.ok(k('30d').notes.some((n) => /Historique conservé depuis le/.test(n)), 'l historique ne couvre pas 30 jours : c est dit');
  assert.equal(k('today').notes.length, 0, 'aujourd hui est couvert');
});
test('indicateurs : sources muettes = null (jamais 0)', () => {
  const k = H.kpis(input({ facts: null, agents: null, tasks: null, decisions: null }), 'today');
  assert.equal(k.completed, null); assert.equal(k.running, null); assert.equal(k.waiting, null); assert.equal(k.blocked, null); assert.equal(k.terminals, null); assert.equal(k.work, null);
  const z = H.kpis(input({ facts: { pilots: [], ai: {} } }), 'today');
  assert.equal(z.completed, 0, 'un vrai zero reste un zero'); assert.equal(z.running, 0);
});
test('indicateurs : decisions ouvertes comptees bloquees, decisions repondues non ; lecture manquante signalee', () => {
  const dec = { items: [{ status: 'waiting', pilot: 'gas-saver' }, { status: 'answered-resume-pending' }, { status: 'conflict' }] };
  assert.equal(H.kpis(input({ decisions: dec }), 'today').blocked, 2);
  const n = H.kpis(input({ decisions: null }), 'today'); assert.ok(n.notes.some((x) => /Décisions en attente non lues/.test(x)));
});
test('temps de travail autonome : somme des durees mesurees, « au moins » quand la mesure ne couvre pas la periode, null sans mesure', () => {
  const tasks = [
    { from: 'mind-autopilot', startedAt: at(9, 0), createdAt: at(9, 0), completedAt: at(9, 40) },
    { from: 'mind-autopilot', startedAt: at(10, 0), createdAt: at(10, 0), completedAt: at(10, 5) },
    { from: 'orchestrator-manuel', startedAt: at(8, 0), createdAt: at(8, 0), completedAt: at(8, 30) },
    { from: 'mind-autopilot', startedAt: at(11, 0), createdAt: at(11, 0), completedAt: null },
  ];
  const w = H.kpis(input({ tasks }), 'today').work;
  assert.equal(w.ms, 45 * 60000); assert.equal(w.text, '45 min'); assert.equal(w.n, 2);
  assert.equal(w.atLeast, true, 'la plus ancienne tache conservee date de 9 h : avant, on ne sait pas');
  assert.equal(H.kpis(input({ tasks }), '7d').work.atLeast, true, 'sur 7 jours la mesure ne remonte qu au dernier demarrage');
  const old = tasks.concat([{ from: 'mind-autopilot', startedAt: at(1, 0, 20), createdAt: at(1, 0, 20), completedAt: at(1, 30, 20) }]);
  assert.equal(H.kpis(input({ tasks: old }), '7d').work.atLeast, false, 'la mesure remonte avant le debut de la periode : rien ne manque');
  assert.equal(H.kpis(input({ tasks: old }), '7d').work.ms, 45 * 60000, 'une tache terminee avant la periode n est pas comptee');
  assert.equal(H.kpis(input({ tasks: [] }), 'today').work, null); assert.equal(H.kpis(input({ tasks: null }), 'today').work, null);
});

test('mission : projet, objectif, agent, etape, tentatives, resultats et suite prevue', () => {
  const trace = [{ kind: 'dispatch', stage: 'implement', executor: 'qwen' }];
  const a = activeOf({ stage: 'verify', trace: [{ kind: 'dispatch', stage: 'verify', executor: 'claude' }], verify: { running: false, current: null, results: [{ name: 'types-app', ok: true }, { name: 'jest', ok: false }] }, reviewVerdict: 'VERDICT: FAIL' });
  const m = H.missions(input({ facts: { pilots: [pilot({ active: a })], ai: {} } })).active[0];
  assert.equal(m.project, 'Gas Saver'); assert.match(m.objective, /zone vide/); assert.equal(m.agent, 'claude'); assert.equal(m.stageLabel, 'Vérification locale');
  assert.deepEqual(m.attempts, { repairs: 2, repairsMax: 5, planRevisions: 1, planRevisionsMax: 1 });
  assert.deepEqual(m.results.checks, [{ name: 'types-app', ok: true }, { name: 'jest', ok: false }]); assert.equal(m.results.verdict, 'FAIL');
  assert.equal(m.next, 'Revue de code par Codex'); assert.equal(m.parked, false); assert.deepEqual(m.steps.slice(0, 3), ['Découverte', 'Revue du plan', 'Implémentation']); assert.equal(m.stepIndex, 3);
  void trace;
  const cases = [['discover', 'Revue du plan par Codex'], ['plan-review', 'Implémentation'], ['implement', 'Vérification locale'], ['code-review', 'Selon le verdict de Codex'], ['repair', 'Nouvelle vérification locale']];
  for (const [stage, next] of cases) assert.equal(H.missions(input({ facts: { pilots: [pilot({ active: activeOf({ stage }) })], ai: {} } })).active[0].next, next, stage);
  const pass = H.missions(input({ facts: { pilots: [pilot({ active: activeOf({ stage: 'code-review', reviewVerdict: 'VERDICT: PASS' }) })], ai: {} } })).active[0];
  assert.equal(pass.next, 'Validation du changement');
});
test('mission : tache parquee = pas d agent, reprise annoncee avec sa vraie heure et sa vraie raison', () => {
  const p = pilot({ nextAt: at(14, 0), active: activeOf({ stage: 'budget-wait', waitingStage: 'repair', parkReason: 'credit' }) });
  const m = H.missions(input({ facts: { pilots: [p], ai: {} } })).active[0];
  assert.equal(m.parked, true); assert.equal(m.agent, null); assert.match(m.next, /Reprise de « Réparation » vers 14 h 00 \(limite d’usage atteinte\)/);
});
test('aucune mission : la raison vient du plan, des decisions, du statut ; sinon « n est pas disponible »', () => {
  const idle = (p, extra = {}) => H.missions(input({ facts: { pilots: [p, ...(extra.others || [])], ai: {} }, ...extra.inp })).idle[0].reason;
  assert.match(idle(pilot({ enabled: false })), /arrêté/);
  assert.match(idle(pilot(), { inp: { decisions: { items: [{ status: 'waiting', pilot: 'gas-saver' }] } } }), /En attente de votre décision \(1\)/);
  assert.match(idle(pilot(), { inp: { dayPlan: { enabled: true, hoursOpenNow: false, nextHoursOpen: at(14, 0), pilots: [] } } }), /Plage réservée au PC jusqu’à 14 h 00/);
  assert.match(idle(pilot(), { inp: { dayPlan: { enabled: true, hoursOpenNow: true, pace: { known: true, ok: false, hardStop: false }, pilots: [] } } }), /Allocation du jour consommée/);
  assert.match(idle(pilot(), { inp: { dayPlan: { enabled: true, hoursOpenNow: true, pilots: [{ id: 'default', label: 'Principale', running: true }] } } }), /Cède le créneau à Principale/);
  assert.match(idle(pilot({ status: 'quota', nextAt: at(14, 0) })), /Limite d’usage atteinte : reprise vers 14 h 00/);
  assert.match(idle(pilot({ history: [{ outcome: 'no-task', at: iso(at(11, 30)) }] })), /Aucune tâche trouvée à la dernière recherche \(11 h 30\)/);
  assert.equal(idle(pilot({ history: [{ outcome: 'no-task', at: iso(at(2, 0)) }] }), { inp: { dayPlan: null } }), 'La raison n’est pas disponible.', 'aucune raison inventee');
  assert.equal(H.missions(input({ facts: { pilots: [pilot({ queue: [{ title: 'Suivante' }] })], ai: {} } })).idle[0].next, 'Ensuite : Suivante');
  assert.equal(H.missions(input({ facts: null })), null);
});

test('IA : trois cartes avec role, disponibilite reelle, mission, derniere activite et limites connues', () => {
  const p = pilot({ qwen: { maxFiles: 4, maxBytes: 48000, maxRepairs: 2, maxResumes: 12 }, active: activeOf({ trace: [{ kind: 'dispatch', stage: 'implement', executor: 'qwen' }] }),
    lastCalls: { claude: { at: at(11, 40), stage: 'repair', outcome: 'completed' }, codex: { at: at(11, 50), stage: 'code-review', outcome: 'completed' }, qwen: { at: at(11, 55), stage: 'implement', outcome: 'failed' } },
    budget: { byProvider: { claude: { calls: 3, tokens: 90000 }, codex: { calls: 2, tokens: 12000 } } } });
  const c = H.ais(input({ facts: { pilots: [p], ai: input().facts.ai } })), by = Object.fromEntries(c.map((x) => [x.id, x]));
  assert.deepEqual(c.map((x) => x.name), ['Qwen', 'Claude', 'Codex']);
  assert.equal(by.qwen.role, 'Exécution locale'); assert.equal(by.claude.role, 'Assistance, reprise et enseignement'); assert.equal(by.codex.role, 'Revue et validation technique');
  assert.equal(by.qwen.availability.kind, 'ok'); assert.match(by.qwen.availability.text, /qwen\/qwen3\.5-9b chargé · contexte 8192 jetons/);
  assert.match(by.claude.availability.text, /Utilisé : 5 h 23 % · 7 jours 11 %/); assert.match(by.codex.availability.text, /Utilisé : 7 jours 4 %/);
  assert.match(by.qwen.mission, /Gas Saver : Corriger le cache des stations \(Implémentation\)/); assert.equal(by.claude.mission, 'Aucune mission en cours.');
  assert.equal(by.claude.lastActivity.at, at(11, 40)); assert.match(by.claude.lastActivity.text, /Réparation/); assert.match(by.qwen.lastActivity.text, /\(failed\)/);
  assert.ok(by.qwen.limits.some((l) => /4 fichiers et 48 Ko/.test(l)) && by.qwen.limits.some((l) => /Ne valide jamais/.test(l)) && by.qwen.limits.some((l) => /Contexte limité à 8192/.test(l)));
  assert.ok(by.claude.limits.some((l) => /Limite 5 h : 23 %/.test(l)) && by.claude.limits.some((l) => /70 % de la limite 7 jours/.test(l)) && by.claude.limits.some((l) => /3 appels, 90 k jetons/.test(l)));
  assert.ok(by.codex.limits.some((l) => /Limite 7 jours : 4 %/.test(l)) && by.codex.limits.some((l) => /n’écrit jamais le code/.test(l)));
});
test('IA : la derniere activite de Qwen vient aussi des evenements (ses appels ne sont pas dans le registre)', () => {
  const p = pilot({ lastCalls: { claude: { at: at(11, 0), stage: 'repair', outcome: 'completed' } }, events: [{ at: iso(at(11, 45)), kind: 'qwen', msg: 'Qwen (local) develops in its isolated worktree: a.js', stage: 'implement' }, { at: iso(at(11, 50)), kind: 'decision', msg: 'Codex plan review: PASS', stage: 'plan-review' }] });
  const c = H.ais(input({ facts: { pilots: [p], ai: input().facts.ai } })), by = Object.fromEntries(c.map((x) => [x.id, x]));
  assert.equal(by.qwen.lastActivity.at, at(11, 45)); assert.match(by.qwen.lastActivity.text, /Implémentation · Gas Saver/);
  assert.equal(by.codex.lastActivity.at, at(11, 50)); assert.equal(by.claude.lastActivity.at, at(11, 0));
  const none = H.ais(input({ facts: { pilots: [pilot()], ai: input().facts.ai } })); assert.equal(none[0].lastActivity, null, 'aucune activite = dit, pas devine');
  const notUsed = pilot({ events: [{ at: iso(at(11, 59)), kind: 'qwen', msg: 'Qwen not used for implement: files total 73357 bytes (limit 48000)', stage: 'plan-review' }, { at: iso(at(10, 0)), kind: 'qwen', msg: 'Qwen (local) develops in its isolated worktree: a.js', stage: 'implement' }] });
  const q = H.ais(input({ facts: { pilots: [notUsed], ai: input().facts.ai } }))[0];
  assert.equal(q.lastActivity.at, at(10, 0), '« Qwen non utilise » n est pas une activite de Qwen');
  assert.equal(H.activity(input({ facts: { pilots: [notUsed], ai: {} } }))[0].agent, 'Autopilote', 'la decision de ne pas l utiliser vient de l autopilote');
});

test('IA : pannes et mesures absentes = etat honnete, jamais « disponible » par defaut', () => {
  const ai = (o) => H.ais(input({ facts: { pilots: [pilot()], ai: o } }));
  const down = ai({ qwen: { reachable: false, error: 'LM Studio injoignable' }, claude: { ok: false, error: 'mesure indisponible' }, codex: { ok: true, windows: [{ name: '7 jours', usedPct: 100, resetsAt: at(1, 0, 6) }] } });
  assert.equal(down[0].availability.kind, 'err'); assert.match(down[0].availability.text, /Indisponible : LM Studio injoignable/);
  assert.equal(down[1].availability.kind, 'idle'); assert.match(down[1].availability.text, /Disponibilité inconnue/); assert.equal(down[2].availability.kind, 'err');
  assert.equal(ai({ qwen: { reachable: true, loaded: [] } })[0].availability.kind, 'wait');
  const none = H.ais(input({ facts: null })); assert.equal(none.length, 3); assert.ok(none.every((x) => x.availability.kind === 'idle' && x.lastActivity === null));
  const stale = ai({ claude: { ok: true, ageMin: 90, windows: [{ name: '5 h', usedPct: 10 }] } })[1]; assert.match(stale.availability.text, /mesure datée de 90 min/);
  const parked = H.ais(input({ facts: { pilots: [pilot({ nextAt: at(14, 0), active: activeOf({ waitingStage: 'repair', parkReason: 'credit' }) })], ai: input().facts.ai } }))[1];
  assert.equal(parked.availability.kind, 'wait'); assert.match(parked.availability.text, /Limite atteinte : reprise vers 14 h 00/);
});

test('alertes : cause, consequence et solution pour chaque cas reel ; triees erreurs avant attentes', () => {
  const p = pilot({ qwen: { maxFiles: 4, maxBytes: 48000, maxRepairs: 2, maxResumes: 12 }, nextAt: at(14, 0), status: 'quota', active: activeOf({ waitingStage: 'repair', parkReason: 'credit' }), events: [{ kind: 'credit', msg: 'Provider usage/credit limit reached during repair (Claude: weekly limit)' }],
    budget: { remainingCalls: 0, remainingTokenBudget: 1000, dailyTokenBudget: 500000 } });
  const al = H.alerts(input({ facts: { pilots: [p], ai: { qwen: { reachable: false, error: 'LM Studio injoignable' }, claude: { ok: true, windows: [{ name: '5 h', usedPct: 95, resetsAt: at(15, 0) }] }, codex: { ok: false } } },
    decisions: { items: [{ status: 'waiting', pilot: 'gas-saver', pilotLabel: 'Gas Saver (nuit)', question: 'Limiter les favoris ?' }] }, pending: [{ action: { type: 'remote-terminal', value: 'rm x' } }],
    jobs: [{ id: 'j', name: 'Porte de fusion', enabled: true, lastRun: { status: 'error', tail: 'fatal: boum' } }, { id: 'k', name: 'Off', enabled: false, lastRun: { status: 'error' } }] }));
  const ids = al.map((a) => a.id); for (const id of ['credit-gas-saver', 'budget-gas-saver', 'qwen-down', 'usage-claude', 'decisions', 'pending', 'job-j']) assert.ok(ids.includes(id), id);
  assert.ok(!ids.includes('job-k'), 'boucle desactivee : pas d alerte');
  for (const a of al) { assert.ok(a.title && a.cause && a.consequence && a.solution, a.id + ' : cause, consequence, solution'); assert.ok(['err', 'wait', 'info'].includes(a.level)); }
  assert.equal(al[0].level, 'err'); assert.ok(al.findIndex((a) => a.level === 'wait') > al.findLastIndex((a) => a.level === 'err'), 'les erreurs passent avant');
  const credit = al.find((a) => a.id === 'credit-gas-saver'); assert.match(credit.cause, /weekly limit/); assert.match(credit.solution, /Reprise automatique vers 14 h 00/);
  assert.equal(al.find((a) => a.id === 'decisions').action.go, 'autopilotes'); assert.match(al.find((a) => a.id === 'job-j').cause, /boum/);
});
test('alertes : rien a signaler = liste vide ; PC muet = « ne repond pas » ; session expiree ; connexion partielle', () => {
  assert.deepEqual(H.alerts(input()), []);
  const off = H.alerts(input({ facts: null, agents: null, tasks: null, decisions: null, dayPlan: null, jobs: null, pending: null })); assert.equal(off.length, 1); assert.equal(off[0].id, 'offline'); assert.equal(off[0].level, 'err');
  assert.equal(H.alerts(input({ sessionLost: true }))[0].id, 'session');
  const part = H.alerts(input({ jobs: null, tasks: null })); assert.equal(part[0].id, 'partial'); assert.match(part[0].cause, /jobs/);
  const paced = H.alerts(input({ dayPlan: { enabled: true, pace: { known: true, ok: false, hardStop: true, ceiling: 70, resetsAt: at(1, 0, 6) }, pilots: [] } })); assert.match(paced[0].title, /Plafond hebdomadaire atteint/);
  assert.ok(!H.alerts(input({ dayPlan: { enabled: true, pace: { known: false, ok: true }, pilots: [] } })).some((a) => a.id === 'pace'), 'mesure inconnue : pas d alerte inventee');
});

test('activite recente : heure, agent, projet, action, resultat, du plus recent au plus ancien', () => {
  const events = [
    { at: iso(at(11, 0)), kind: 'dispatch', msg: 'repair -> claude (task x)', stage: 'repair', cli: 'claude' },
    { at: iso(at(11, 30)), kind: 'decision', msg: 'Codex code review: FAIL', stage: 'code-review' },
    { at: iso(at(11, 20)), kind: 'verify', msg: 'Local verification PASSED: jest', stage: 'verify' },
    { at: iso(at(10, 0)), kind: 'qwen', msg: 'Qwen (local) develops in its isolated worktree: a.js', stage: 'implement' },
    { at: iso(at(9, 0)), kind: 'complete', msg: 'completed: Corriger X', stage: 'complete' },
    { at: 'pas une date', kind: 'x', msg: 'ignore' },
  ];
  const a = H.activity(input({ facts: { pilots: [pilot({ events })], ai: {} } }));
  assert.equal(a.length, 5, 'l evenement sans date est ecarte'); assert.deepEqual(a.map((r) => r.at), [at(11, 30), at(11, 20), at(11, 0), at(10, 0), at(9, 0)]);
  assert.equal(a[0].agent, 'Codex'); assert.deepEqual(a[0].result, { kind: 'err', label: 'Refusé' }); assert.equal(a[0].project, 'Gas Saver');
  assert.equal(a[1].result.label, 'Réussie'); assert.equal(a[2].agent, 'Claude'); assert.match(a[2].action, /Étape « Réparation » confiée à Claude/); assert.equal(a[3].agent, 'Qwen'); assert.equal(a[4].result.label, 'Terminée');
  assert.equal(H.activity(input({ facts: null })), null);
  const many = []; for (let i = 0; i < 30; i++) many.push({ at: iso(at(8, i)), kind: 'info', msg: 'm' + i }); assert.equal(H.activity(input({ facts: { pilots: [pilot({ events: many })], ai: {} } })).length, 12);
});

test('synthese : en ce moment, termine, a l arret, ensuite ; tout vient des missions reelles', () => {
  const run = pilot({ active: activeOf({ stage: 'implement', trace: [{ kind: 'dispatch', stage: 'implement', executor: 'qwen' }] }), history: [{ at: iso(at(9, 0)), outcome: 'completed', title: 'A' }, { at: iso(at(8, 0)), outcome: 'completed', title: 'B' }] });
  const park = pilot({ id: 'default', label: 'Principale', repoName: 'Symphonee (source)', nextAt: at(14, 0), active: activeOf({ waitingStage: 'repair', parkReason: 'credit' }) });
  const idle = pilot({ id: 'x', label: 'X', repoName: 'Projet X', status: 'quota', nextAt: at(14, 0) });
  const S = (pilots, extra) => Object.fromEntries(H.summary(input({ facts: { pilots, ai: {} }, ...(extra || {}) })).map((r) => [r.id, r]));
  const s = S([run, park, idle]);
  assert.equal(s.doing.text, 'Gas Saver : Implémentation (Qwen)'); assert.equal(s.doing.kind, 'info');
  assert.equal(s.done.text, '2 tâches terminées.'); assert.equal(s.done.kind, 'ok');
  assert.match(s.stopped.text, /Symphonee \(source\) : Reprise de « Réparation » vers 14 h 00 \(limite d’usage atteinte\)/); assert.match(s.stopped.text, /Projet X : Limite d’usage atteinte : reprise vers 14 h 00/); assert.equal(s.stopped.kind, 'wait');
  assert.equal(s.next.text, 'Vérification locale');
  const calm = S([run]); assert.equal(calm.stopped.text, 'Rien n’est arrêté.'); assert.equal(calm.stopped.kind, 'ok');
  const none = S([pilot({ queue: [{ title: 'Suivante' }] })]); assert.equal(none.doing.text, 'Aucune mission en cours.'); assert.equal(none.done.text, 'Aucune tâche terminée pour le moment.'); assert.equal(none.next.text, 'Ensuite : Suivante');
  assert.equal(H.summary(input({ facts: null })), null, 'pilotes illisibles : pas de synthese inventee');
  assert.equal(S([pilot()], {}).next.text, 'Non déterminé.');
  const one = S([run]); assert.equal(one.done.text, '2 tâches terminées.');
});
test('activite : messages techniques anglais traduits, le reste montre tel quel ; agents « Contrôles locaux » et « Autopilote »', () => {
  const events = [
    { at: iso(at(11, 50)), kind: 'decision', msg: 'Codex plan review: PASS', stage: 'plan-review' }, { at: iso(at(11, 40)), kind: 'verify', msg: 'Local verification FAILED: jest', stage: 'verify' },
    { at: iso(at(11, 30)), kind: 'owner', msg: 'Decision dec_b29e2c85 accord : la tache reprend (Prix de référence)' }, { at: iso(at(11, 20)), kind: 'qwen', msg: 'Qwen not used for implement: files total 73357 bytes (limit 48000)', stage: 'implement' },
    { at: iso(at(11, 10)), kind: 'resumed', msg: 'Restart during repair: automatic resume 1/2 with repair at 2026-11-29 12 h 16' }, { at: iso(at(11, 0)), kind: 'schedule', msg: 'Day plan: no slot for this pilot now: discover postponed to 2026-11-29' },
    { at: iso(at(10, 50)), kind: 'info', msg: 'Message inconnu tel quel' }, { at: iso(at(10, 40)), kind: 'qwen', msg: 'Qwen (local) develops in its isolated worktree: a.js', stage: 'implement' } ];
  const a = H.activity(input({ facts: { pilots: [pilot({ events })], ai: {} } }), 20), acts = a.map((r) => r.action);
  assert.equal(acts[0], 'Revue du plan par Codex : validée'); assert.equal(acts[1], 'Vérification locale échouée : jest'); assert.equal(acts[2], 'Décision reçue : la tâche reprend (Prix de référence)');
  assert.equal(acts[3], 'Qwen non utilisé pour « Implémentation » : files total 73357 bytes (limit 48000)'); assert.match(acts[4], /^Redémarrage pendant « Réparation » : reprise automatique 1\/2/);
  assert.equal(acts[5], 'Plan de la journée : ce pilote cède le créneau'); assert.equal(acts[6], 'Message inconnu tel quel'); assert.equal(acts[7], 'Qwen développe dans un espace de travail isolé');
  assert.equal(a[1].agent, 'Contrôles locaux'); assert.equal(a[2].agent, 'Autopilote'); assert.equal(a[0].agent, 'Codex'); assert.equal(a[3].agent, 'Autopilote', 'Qwen non utilise : decision de l autopilote'); assert.equal(a[7].agent, 'Qwen', 'Qwen qui developpe');
});

test('missions terminees : periode, projet, commit, controles ; en-tete : connexion reelle, derniere synchro, notifications', () => {
  const hist = [{ at: iso(at(9, 0)), outcome: 'completed', title: 'Fix A', commit: 'abc1234', verified: ['jest'], repairs: 1 }, { at: iso(at(8, 0, 20)), outcome: 'completed', title: 'Fix B' }, { at: iso(at(7, 0)), outcome: 'review-rejected', title: 'Nope' }];
  const f = (period) => H.finished(input({ facts: { pilots: [pilot({ history: hist })], ai: {} } }), period);
  assert.equal(f('today').length, 1); assert.equal(f('today')[0].commit, 'abc1234'); assert.deepEqual(f('today')[0].checks, ['jest']); assert.equal(f('30d').length, 2);
  assert.equal(H.finished(input({ facts: null }), 'today'), null);
  const h1 = H.header(input({ decisions: { items: [{ status: 'waiting', pilot: 'x', question: 'q' }] } })); assert.deepEqual(h1.connection, { kind: 'ok', text: 'Connecté au PC' }); assert.equal(h1.syncAt, NOW); assert.equal(h1.notifications, 1);
  const h2 = H.header(input({ jobs: null })); assert.equal(h2.connection.kind, 'wait');
  const h3 = H.header(input({ facts: null, agents: null, tasks: null, decisions: null, dayPlan: null, jobs: null, pending: null })); assert.deepEqual(h3.connection, { kind: 'err', text: 'PC injoignable' }); assert.equal(h3.syncAt, null, 'pas de synchro sans reponse');
  assert.equal(H.header(input({ sessionLost: true })).connection.text, 'Session expirée');
});
test('formats : heures, durees et periodes', () => {
  assert.equal(H.hm(at(9, 5)), '9 h 05'); assert.equal(H.dur(45 * 60000), '45 min'); assert.equal(H.dur(90 * 60000), '1 h 30'); assert.equal(H.dur(30000), '30 s'); assert.equal(H.dur(-1), null);
  assert.equal(H.periodStart(NOW, 'today'), at(0)); assert.equal(H.periodStart(NOW, '7d'), NOW - 7 * 86400000); assert.equal(H.dayHm(at(9, 0, 20), NOW), '20 nov. 9 h 00'); assert.equal(H.dayHm(at(9, 0), NOW), '9 h 00');
  assert.equal(H.aiOf('qwen3-4b-local'), 'qwen'); assert.equal(H.aiOf('claude'), 'claude'); assert.equal(H.aiOf('codex'), 'codex'); assert.equal(H.aiOf('autre'), null);
});
