'use strict';
// Modele de la page Terminal du telephone : aucun faux agent, aucune fausse connexion, aucun faux message ;
// flux de sortie sans doublon ni trou apres reconnexion.
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../public/mobile-terminal-model.js');

const NOW = new Date(2026, 10, 29, 12, 0, 0).getTime();
const at = (h, m = 0) => new Date(2026, 10, 29, h, m, 0, 0).getTime();
const iso = (ts) => new Date(ts).toISOString();
const sess = (o = {}) => ({ id: 'main', label: null, project: 'Symphonee', cols: 145, rows: 37, ai: { cli: 'claude', launched: true, since: at(9, 0) }, startedAt: at(8, 0), lastOutputAt: at(11, 55), buffered: 100, total: 900, ...o });
const task = (o = {}) => ({ id: 't1', cli: 'claude', model: 'sonnet', state: 'completed', from: 'mind-autopilot', createdAt: at(10, 0), startedAt: at(10, 0), completedAt: at(10, 4), prompt: 'TARGET REPOSITORY: C:\\Users\\jean dupont\\source\\.worktree-abc ... travaille', result: 'VERDICT: FAIL\nIl manque un test.', ...o });

test('agents : seuls les trois agents sont reconnus ; une IA detectee ailleurs garde son nom reel ; un shell reste un shell', () => {
  assert.deepEqual(T.AGENTS.map((a) => a.name), ['Claude', 'Qwen', 'Codex']);
  assert.equal(T.agentOfCli('claude'), 'claude'); assert.equal(T.agentOfCli('codex'), 'codex'); assert.equal(T.agentOfCli('qwen3-4b-local'), 'qwen'); assert.equal(T.agentOfCli('gemini'), null); assert.equal(T.agentOfCli(''), null);
  assert.deepEqual(T.badgeOf(sess()), { agent: 'claude', label: 'Claude' });
  assert.deepEqual(T.badgeOf(sess({ ai: { cli: 'gemini', launched: true } })), { agent: null, label: 'gemini' });
  assert.deepEqual(T.badgeOf(sess({ ai: null })), { agent: null, label: 'Shell' });
  assert.deepEqual(T.badgeOf(sess({ ai: { cli: 'claude', launched: false } })), { agent: null, label: 'Shell' }, 'IA non lancee = pas d agent');
  assert.deepEqual(T.badgeOf(null), { agent: null, label: 'Shell' });
});
test('association : chaque terminal va a l agent que le PC y detecte ; aucun agent n est invente pour un terminal sans IA', () => {
  const sessions = [sess(), sess({ id: 'term-1', ai: null }), sess({ id: 'term-2', ai: { cli: 'codex', launched: true } }), sess({ id: 'term-3', ai: { cli: 'gemini', launched: true } })];
  const a = T.associate(sessions, [task(), task({ id: 't2', cli: 'codex' }), task({ id: 't3', cli: 'qwen3-4b-local' }), task({ id: 't4', cli: 'autre' })]);
  assert.deepEqual(a.claude.terminals, ['main']); assert.deepEqual(a.codex.terminals, ['term-2']); assert.deepEqual(a.qwen.terminals, [], 'Qwen n a pas de terminal : on ne lui en attribue pas');
  assert.deepEqual(a.unassigned, ['term-1', 'term-3']); assert.deepEqual([a.claude.tasks, a.codex.tasks, a.qwen.tasks], [1, 1, 1]);
  assert.equal(T.pickTerminal('claude', a, 'term-1'), 'main', 'le terminal courant n est pas a Claude : on bascule sur celui de Claude');
  assert.equal(T.pickTerminal('codex', a, 'term-2'), 'term-2'); assert.equal(T.pickTerminal('qwen', a, 'main'), null, 'aucun terminal pour Qwen : null, jamais un faux');
  assert.deepEqual(T.associate(null, null).claude, { terminals: [], tasks: 0 });
});

test('contexte : projet, modele, connexion, mission, debut, derniere activite ; « Indisponible » quand le PC ne le dit pas', () => {
  const base = { now: NOW, agent: 'claude', session: sess(), ws: 'live', tasks: [task()], facts: null, mission: null };
  const rows = Object.fromEntries(T.context(base).map((r) => [r.id, r]));
  assert.equal(rows.project.value, 'Symphonee'); assert.equal(rows.model.value, 'sonnet (dernière tâche de l’autopilote)');
  assert.deepEqual([rows.connection.value, rows.connection.kind], ['En direct', 'ok']); assert.equal(rows.mission.value, 'Session interactive (aucune mission de l’autopilote)');
  assert.equal(rows.started.value, 'Terminal démarré à 8 h 00'); assert.equal(rows.last.value, '11 h 55 (dernière sortie)');
  const m = { project: 'Gas Saver', title: 'Cache des stations', stageLabel: 'Implémentation', since: at(11, 17) };
  const r2 = Object.fromEntries(T.context({ ...base, mission: m }).map((r) => [r.id, r]));
  assert.equal(r2.mission.value, 'Gas Saver : Cache des stations (Implémentation)'); assert.equal(r2.started.value, 'Mission commencée à 11 h 17');
  const bare = Object.fromEntries(T.context({ ...base, session: null, tasks: [], ws: 'closed' }).map((r) => [r.id, r]));
  assert.equal(bare.project.value, 'Indisponible'); assert.match(bare.model.value, /^Indisponible/); assert.equal(bare.connection.kind, 'err'); assert.equal(bare.connection.value, 'Terminal arrêté ou introuvable');
  assert.equal(bare.started.value, 'Indisponible'); assert.match(bare.last.value, /Aucune sortie enregistrée/); assert.equal(bare.mission.value, 'Aucune mission en cours');
  const noOut = Object.fromEntries(T.context({ ...base, session: sess({ lastOutputAt: null, startedAt: null }), tasks: [] }).map((r) => [r.id, r]));
  assert.match(noOut.last.value, /Aucune sortie enregistrée/); assert.equal(noOut.started.value, 'Indisponible'); assert.match(noOut.model.value, /non exposé par la session interactive/);
  const wsK = (ws) => T.context({ ...base, ws }).find((r) => r.id === 'connection');
  assert.deepEqual([wsK('reconnecting').kind, wsK('connecting').kind, wsK('closed').kind], ['wait', 'idle', 'err']);
  const q = (facts) => Object.fromEntries(T.context({ now: NOW, agent: 'qwen', session: null, ws: 'live', tasks: [], mission: null, facts }).map((r) => [r.id, r]));
  assert.equal(q({ ai: { qwen: { reachable: true, loaded: [{ id: 'qwen/qwen3.5-9b' }] } } }).model.value, 'qwen/qwen3.5-9b');
  assert.equal(q({ ai: { qwen: { reachable: false } } }).model.value, 'Indisponible : LM Studio injoignable'); assert.equal(q({ ai: { qwen: { reachable: true, loaded: [] } } }).model.value, 'Indisponible : aucun modèle chargé');
});

test('conversation : instructions du telephone, echanges de l autopilote avec l agent, travail reel ; ordre chronologique ; jamais de message invente', () => {
  const history = [{ at: iso(at(9, 30)), termId: 'main', text: 'lance les tests', outcome: 'auto' }, { at: iso(at(9, 40)), termId: 'main', text: 'supprime tout', outcome: 'denied' }, { at: iso(at(9, 50)), termId: 'term-1', text: 'autre terminal', outcome: 'auto' }];
  const work = [{ at: at(10, 2), action: 'Vérification locale réussie : jest', agent: 'Contrôles locaux', project: 'Gas Saver', result: { kind: 'ok', label: 'Réussie' } }];
  const items = T.conversation({ agent: 'claude', termId: 'main', history, tasks: [task(), task({ id: 't9', cli: 'codex' })], work, now: NOW });
  assert.deepEqual(items.map((i) => i.type), ['instruction', 'instruction', 'task-instruction', 'work', 'task-result']);
  assert.deepEqual(items.map((i) => i.at), [at(9, 30), at(9, 40), at(10, 0), at(10, 2), at(10, 4)], 'chronologique');
  assert.equal(items[0].text, 'lance les tests'); assert.deepEqual(items[0].outcome, { kind: 'ok', label: 'Envoyée' }); assert.deepEqual(items[1].outcome, { kind: 'err', label: 'Refusée sur le PC' });
  assert.ok(!items.some((i) => i.text === 'autre terminal'), 'les instructions d un autre terminal ne sont pas melangees');
  assert.ok(!items.some((i) => i.id === 'p-t9' || i.id === 'r-t9'), 'les echanges d un autre agent non plus');
  const res = items.find((i) => i.type === 'task-result');
  assert.equal(res.verdict, 'FAIL'); assert.equal(res.state.label, 'Terminée'); assert.match(res.summary, /Il manque un test/); assert.equal(res.who, 'Claude');
  assert.deepEqual(res.details.find((d) => d[0] === 'Durée'), ['Durée', '4 min']); assert.deepEqual(res.details.find((d) => d[0] === 'Modèle'), ['Modèle', 'sonnet']);
  const ins = items.find((i) => i.type === 'task-instruction'); assert.ok(!/jean|worktree-abc/.test(ins.body), 'chemins locaux masques'); assert.match(ins.body, /\[chemin local\]/); assert.match(ins.title, /Instruction de l’autopilote à Claude/);
  assert.deepEqual(T.conversation({ agent: 'qwen', termId: 'main', history: [], tasks: [], work: [], now: NOW }), [], 'aucun echange reel = conversation vide, rien d invente');
  const foreign = T.conversation({ agent: 'qwen', termId: 'main', history, includeInstructions: false, tasks: [task({ id: 'q1', cli: 'qwen3-4b-local' })], work: [], now: NOW });
  assert.ok(!foreign.some((i) => i.type === 'instruction'), 'terminal d un autre agent : ses instructions ne sont pas sous Qwen'); assert.ok(foreign.some((i) => i.id === 'r-q1'), 'mais les echanges de Qwen restent');
  assert.equal(T.conversation({ agent: 'claude', termId: null, history, tasks: [], work: [], now: NOW }).filter((i) => i.type === 'instruction').length, 3, 'sans terminal choisi : toutes les instructions');
});
test('conversation : taches en cours, en erreur, sans reponse ; donnees partielles', () => {
  const run = T.taskItems(task({ state: 'running', completedAt: null, result: '' }), NOW);
  assert.equal(run[1].running, true); assert.equal(run[1].empty, true); assert.equal(run[1].summary, null); assert.deepEqual(run[1].details.find((d) => d[0] === 'Durée'), ['Durée', 'en cours']);
  const bad = T.taskItems(task({ state: 'failed', error: 'Claude api_error: limit C:\\Users\\jean\\x', errorClassification: 'AUTH_ERROR', result: '' }), NOW)[1];
  assert.equal(bad.state.kind, 'err'); assert.match(bad.error, /limit \[chemin local\]/); assert.ok(bad.details.some((d) => d[0] === 'Classe d’erreur' && d[1] === 'AUTH_ERROR'));
  const odd = T.taskItems({ id: 'x', cli: 'qwen3-4b-local', state: 'bizarre', createdAt: at(8, 0) }, NOW);
  assert.equal(odd.length, 1, 'sans instruction : seulement la reponse'); assert.deepEqual(odd[0].state, { kind: 'idle', label: 'bizarre' }); assert.equal(odd[0].who, 'Qwen'); assert.deepEqual(odd[0].details.find((d) => d[0] === 'Modèle'), ['Modèle', 'indisponible']);
  assert.equal(T.verdictOf('VERDICT_PLAN: PLAN NO-GO\nx'), 'PLAN NO-GO'); assert.equal(T.verdictOf('rien'), null);
  assert.equal(T.instructionItem({ at: iso(at(9, 0)), text: 'x', outcome: 'inconnu' }).outcome.label, 'inconnu');
});

test('alertes : deconnexion, terminal introuvable, accord en attente, limites de l agent, terminal sans IA, console vide ; triees par gravite', () => {
  const base = { agent: 'claude', selected: 'main', session: sess(), ws: 'live', pending: [], homeAlerts: [], bufferEmpty: false, listFailed: false, sessionLost: false };
  assert.deepEqual(T.alerts(base), [], 'tout va bien : aucune alerte');
  const down = T.alerts({ ...base, ws: 'reconnecting' }); assert.equal(down[0].id, 'ws'); assert.match(down[0].solution, /Reconnexion automatique/);
  assert.match(T.alerts({ ...base, ws: 'closed' })[0].solution, /Reconnecter/);
  assert.equal(T.alerts({ ...base, session: null })[0].id, 'gone'); assert.equal(T.alerts({ ...base, session: null, listFailed: true })[0].id, 'list');
  assert.equal(T.alerts({ ...base, sessionLost: true })[0].id, 'session');
  const ap = T.alerts({ ...base, pending: [{ id: 'a1', action: { type: 'remote-terminal', value: '[main] ls' } }, { id: 'a2', action: { type: 'git', value: 'x' } }] }); assert.equal(ap.length, 1); assert.match(ap[0].cause, /\[main\] ls/);
  const home = [{ id: 'usage-claude', level: 'wait', title: 'Claude : 95 %', cause: 'c', consequence: 'q', solution: 's' }, { id: 'usage-codex', level: 'wait', title: 'Codex', cause: 'c', consequence: 'q', solution: 's' }, { id: 'qwen-down', level: 'err', title: 'Qwen indisponible', cause: 'c', consequence: 'q', solution: 's' }, { id: 'credit-gas', level: 'wait', title: 'Gas Saver limite', cause: 'Claude api_error: weekly limit', consequence: 'q', solution: 's' }, { id: 'credit-x', level: 'wait', title: 'X limite', cause: 'Codex usage limit', consequence: 'q', solution: 's' }];
  assert.deepEqual(T.alerts({ ...base, homeAlerts: home }).map((a) => a.id), ['usage-claude', 'credit-gas'], 'seulement ce qui concerne Claude');
  assert.deepEqual(T.alerts({ ...base, agent: 'qwen', session: sess({ id: 'main', ai: { cli: 'claude', launched: true } }), homeAlerts: home }).map((a) => a.id), ['qwen-down', 'mismatch']);
  const mm = T.alerts({ ...base, session: sess({ ai: null }) }); assert.equal(mm[0].id, 'mismatch'); assert.equal(mm[0].level, 'info'); assert.match(mm[0].cause, /Aucune IA n’y est détectée \(Shell\)/);
  const empty = T.alerts({ ...base, bufferEmpty: true }); assert.equal(empty[0].id, 'empty'); assert.equal(T.alerts({ ...base, bufferEmpty: true, ws: 'reconnecting' }).some((a) => a.id === 'empty'), false, 'pas de « console vide » pendant une coupure');
  const order = T.alerts({ ...base, bufferEmpty: true, ws: 'reconnecting', session: sess({ ai: null }), pending: [{ id: 'a', action: { type: 'remote-terminal', value: 'x' } }] }).map((a) => a.level); assert.deepEqual(order, [...order].sort((x, y) => ({ err: 0, wait: 1, info: 2 })[x] - ({ err: 0, wait: 1, info: 2 })[y]));
});

test('flux : l historique puis le direct sans doublon ni trou ; les morceaux recus pendant le chargement attendent ; une reconnexion repart de zero', () => {
  const f = T.createFeed();
  assert.equal(f.loaded(), false);
  assert.equal(f.chunk('B', 10), null, 'avant l historique : en attente');
  assert.equal(f.chunk('C', 11), null);
  assert.equal(f.buffer('HIST', 10), 'HISTC', 'le morceau deja inclus (end 10) est ecarte, le suivant ajoute');
  assert.equal(f.loaded(), true);
  assert.equal(f.chunk('B', 10), null, 'doublon');
  assert.equal(f.chunk('D', 12), 'D'); assert.equal(f.chunk('D', 12), null, 'meme morceau recu deux fois');
  assert.equal(f.chunk('E', 13), 'E');
  f.reset(); assert.equal(f.loaded(), false);
  assert.equal(f.chunk('X', 14), null); assert.equal(f.buffer('NOUVEAU', 14), 'NOUVEAU', 'apres reconnexion : tout repart du nouvel historique');
  const g = T.createFeed(); assert.equal(g.buffer('', 0), '', 'terminal calme : historique vide mais charge'); assert.equal(g.chunk('a', 1), 'a');
  const old = T.createFeed(); old.buffer('H', 5); assert.equal(old.chunk('serveur sans repere'), 'serveur sans repere', 'ancien serveur sans « end » : on affiche, sans pouvoir dedoublonner');
  const q = T.createFeed(); q.chunk('sans repere', undefined); assert.equal(q.buffer('H', 0), 'Hsans repere');
});
test('secrets : une cle collee dans une instruction n est jamais re-affichee (bulle, liste), le reste du texte est intact', () => {
  const k = 'Gemini AQ.FAKEfakeFAKEfakeFAKEfakeFAKEfakeFAKEfake et la suite';
  assert.equal(T.redact(k), 'Gemini [secret masqué] et la suite'); assert.equal(T.instructionItem({ at: iso(at(9, 0)), text: k, outcome: 'auto' }).text, 'Gemini [secret masqué] et la suite');
  for (const keep of ['lance les tests', 'git show 4f3fd49d0c4e2ba7d4cbd0a1f2f3e4d5c6b7a8f9', 'password dans le coffre']) assert.equal(T.redact(keep), keep);
  assert.equal(T.redact('export TOKEN=ghp_abcdefghijklmnopqrstuvwxyz0123456789'), 'export TOKEN=[secret masqué]'); assert.equal(T.redact(null), '');
});

test('formats et masquage : chemins, ANSI, tailles, durees', () => {
  assert.equal(T.scrub('Fix C:\\Users\\jean dupont\\source\\a.js now'), 'Fix [chemin local] now'); assert.equal(T.scrub('dashboard/agents/b.js'), 'dashboard/agents/b.js'); assert.equal(T.scrub(null), '');
  assert.equal(T.plain('\x1b[31mrouge\x1b[0m\r\nok\x1b]0;titre\x07'), 'rouge\nok');
  assert.equal(T.size(500), '500 o'); assert.equal(T.size(21319), '21 Ko'); assert.equal(T.size(3 * 1048576), '3.0 Mo'); assert.equal(T.dur(223861), '4 min'); assert.equal(T.dur(30000), '30 s'); assert.equal(T.dur(-1), null);
  assert.equal(T.dayHm(at(9, 5), NOW), '9 h 05');
});
