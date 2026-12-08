'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const HF = require('./home-facts');

function fakePilot(o = {}) {
  return {
    id: 'gas-saver', def: { label: 'Gas Saver (nuit)', verify: [{ name: 'jest' }], qwen: { enabled: true, maxFiles: 4, maxBytes: 48000, maxRepairs: 2, maxResumes: 12, microTasks: true, maxObjectiveChars: 700, maxSourceFiles: 1, maxTestFiles: 1 } },
    limits: { dailyCompletions: 50, repairs: 5, planRevisions: 1 },
    state: { repoName: 'Gas Saver', enabled: true, nextAt: 123, error: null,
      active: { stage: 'repair', waitingStage: null, parkReason: null, startedAt: 1, creditHits: 0, repairs: 2, planRevisions: 1, implementer: 'qwen', currentProvider: 'claude',
        worktree: { path: 'C:\\secret\\worktree' }, prompt: 'PROMPT SECRET', lastRaw: 'RAW SECRET', plan: { title: 'T', objective: 'O', category: 'c', severity: 's', evidence: ['E'] },
        verify: { running: true, current: 'jest', results: [{ name: 'tsc', ok: true, ms: 10, tail: 'TAIL SECRET' }] }, review: 'VERDICT: FAIL\nlong text', trace: [{ at: 'a', kind: 'dispatch', stage: 'repair', executor: 'claude', taskId: 'x' }] },
      queue: [{ plan: { title: 'Q', category: 'c' }, key: 'k' }], suspended: [{ decisionId: 'd', request: { category: 'product' }, active: { plan: { title: 'S' } }, answer: null }],
      history: [{ at: 'h', outcome: 'completed', title: 'H', commit: 'abcdef0123456789', verified: ['jest'], repairs: 1, worktree: 'C:\\secret' }], events: [{ at: 'e', kind: 'dispatch', msg: 'm', stage: 'repair', cli: 'claude', taskId: 't' }],
      budgetCalls: [{ cli: 'claude', at: 5, stage: 'repair', outcome: 'completed', settled: true }, { cli: 'claude', at: 9, stage: 'verify', outcome: 'failed' }, { cli: 'codex', at: 7, stage: 'code-review', outcome: 'completed' }] },
    status: () => 'running', inWindow: () => true, planner: () => ({}), todayCompleted: () => 1, todayDiscoveries: () => 2,
    budgetFacts: () => ({ calls: 3, remainingCalls: 297, remainingTokenBudget: 1e8, dailyCalls: 300, dailyTokenBudget: 5e8, byProvider: { claude: { calls: 3, tokens: 100 } } }), ...o };
}

test('faits d un pilote : ce que le telephone voit, rien de sensible (pas de chemins, prompts, sorties brutes)', () => {
  const f = HF.pilotFacts(fakePilot(), 1000);
  const json = JSON.stringify(f);
  for (const secret of ['C:\\\\secret', 'PROMPT SECRET', 'RAW SECRET', 'TAIL SECRET', 'worktree', 'evidence']) assert.ok(!json.includes(secret), secret + ' ne doit pas sortir');
  assert.equal(f.id, 'gas-saver'); assert.equal(f.repoName, 'Gas Saver'); assert.equal(f.status, 'running'); assert.equal(f.active.stage, 'repair'); assert.equal(f.active.plan.title, 'T');
  assert.deepEqual(f.active.verify.results, [{ name: 'tsc', ok: true, ms: 10, timedOut: false }]); assert.equal(f.active.reviewVerdict, 'VERDICT: FAIL');
  assert.equal(f.history[0].commit, 'abcdef0123'); assert.equal(f.queue[0].title, 'Q'); assert.equal(f.suspended[0].answered, false);
  assert.deepEqual(f.qwen, { maxFiles: 4, maxBytes: 48000, maxRepairs: 2, maxResumes: 12, microTasks: true, maxObjectiveChars: 700, maxSourceFiles: 1, maxTestFiles: 1 }); assert.ok(f.pipeline.includes('verify'));
  assert.deepEqual(f.lastCalls.claude, { at: 9, stage: 'verify', outcome: 'failed', settled: false }, 'le plus recent appel de chaque IA'); assert.equal(f.lastCalls.codex.at, 7);
  assert.equal(f.today.completed, 1); assert.equal(f.budget.remainingCalls, 297);
});
test('chemins locaux masques dans tout ce qui part vers le telephone (messages, titres, objectifs)', () => {
  const p = fakePilot();
  const win = String.raw`C:\Users\jean dupont\source\.worktree-abc`;
  p.state.events = [{ at: 'e', kind: 'resumed', msg: 'Restart during repair (same worktree ' + win + ') at 12:16', stage: 'repair' }, { at: 'e', kind: 'qwen', msg: 'develops in D:/repo/dashboard/a.js now, file dashboard/agents/b.js' }];
  p.state.active.plan.objective = 'Fix ' + String.raw`C:\Users\jean\x.js` + ' please';
  const json = JSON.stringify(HF.pilotFacts(p, 1));
  assert.ok(!/[A-Za-z]:[\\/]/.test(json.replace(/\\\\/g, '\\')), 'aucun chemin absolu : ' + json.slice(0, 300));
  assert.ok(!/jean|verres|worktree-abc/.test(json), 'aucun fragment du nom d utilisateur ni du dossier');
  assert.ok(json.includes('same worktree [chemin local]) at 12:16'), 'le reste du message est conserve');
  assert.ok(json.includes('develops in [chemin local] now') && json.includes('Fix [chemin local] please'), 'le texte autour du chemin reste');
  assert.ok(json.includes('file dashboard/agents/b.js'), 'les chemins relatifs du depot restent');
});

test('faits d un pilote sans tache, sans Qwen, sans verification : valeurs nulles, pas de plantage', () => {
  const p = fakePilot(); p.state.active = null; p.state.queue = []; p.state.history = []; p.state.events = []; p.state.budgetCalls = undefined; p.def = { label: 'X' };
  const f = HF.pilotFacts(p, 1);
  assert.equal(f.active, null); assert.equal(f.qwen, null); assert.deepEqual(f.lastCalls, {}); assert.ok(!f.pipeline.includes('verify')); assert.deepEqual(f.history, []);
});

test('sondage de Qwen : modele charge, rien de charge, erreur HTTP, panne, delai ; resultat garde 20 s', async () => {
  HF._resetQwenCache();
  const ok = (data) => async () => ({ ok: true, json: async () => ({ data }) });
  let v = await HF.probeQwen(1000, 'http://x', ok([{ id: 'qwen/q9', state: 'loaded', loaded_context_length: 8192 }, { id: 'other', state: 'not-loaded' }]));
  assert.deepEqual({ r: v.reachable, l: v.loaded, a: v.available }, { r: true, l: [{ id: 'qwen/q9', context: 8192 }], a: 2 });
  let calls = 0; const counting = async () => { calls++; return { ok: true, json: async () => ({ data: [] }) }; };
  v = await HF.probeQwen(5000, 'http://x', counting); assert.equal(calls, 0, 'garde 20 s'); assert.equal(v.loaded.length, 1);
  v = await HF.probeQwen(22000, 'http://x', counting); assert.equal(calls, 1); assert.deepEqual(v.loaded, []); assert.equal(v.reachable, true);
  HF._resetQwenCache();
  v = await HF.probeQwen(1, 'http://x', async () => ({ ok: false, status: 503 })); assert.equal(v.reachable, false); assert.match(v.error, /HTTP 503/);
  HF._resetQwenCache();
  v = await HF.probeQwen(1, 'http://x', async () => { throw new Error('ECONNREFUSED'); }); assert.equal(v.reachable, false); assert.match(v.error, /injoignable/);
  HF._resetQwenCache();
  v = await HF.probeQwen(1, 'http://x', async () => { const e = new Error('t'); e.name = 'TimeoutError'; throw e; }); assert.match(v.error, /délai dépassé|delai depasse/i);
  HF._resetQwenCache();
});

test('faits de l Accueil : pilotes, mesures de Claude et Codex, etat de Qwen ; un pilote illisible n empeche pas les autres', async () => {
  HF._resetQwenCache();
  const bad = fakePilot({ id: 'broken' }); bad.status = () => { throw new Error('boum'); };
  const usage = { claude: { readAt: 900000, source: 'snapshot', windows: [{ name: '5 h', usedPct: 23, resetsAt: 2e6 }, { name: '7 jours', usedPct: 11, resetsAt: 9e6 }] }, codex: { error: 'journaux Codex illisibles' } };
  const f = await HF.buildHomeFacts({ pilots: [fakePilot(), bad], repoRoot: '.', now: 960000, readUsage: () => usage, qwenProbe: async () => ({ reachable: true, loaded: [] }) });
  assert.equal(f.pilots.length, 2); assert.equal(f.pilots[0].id, 'gas-saver'); assert.equal(f.pilots[1].id, 'broken'); assert.match(f.pilots[1].factsError, /boum/);
  assert.equal(f.ai.claude.ok, true); assert.equal(f.ai.claude.ageMin, 1); assert.deepEqual(f.ai.claude.windows[1], { name: '7 jours', usedPct: 11, resetsAt: 9e6 });
  assert.deepEqual(f.ai.codex, { ok: false, error: 'journaux Codex illisibles' }); assert.equal(f.ai.qwen.reachable, true);
  const f2 = await HF.buildHomeFacts({ pilots: [], repoRoot: '.', now: 1, readUsage: () => { throw new Error('x'); }, qwenProbe: async () => ({ reachable: false, error: 'LM Studio injoignable' }) });
  assert.equal(f2.ai.claude.ok, false); assert.equal(f2.ai.codex.ok, false); assert.equal(f2.ai.qwen.reachable, false);
});
