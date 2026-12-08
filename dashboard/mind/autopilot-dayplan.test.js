'use strict';
// Le planificateur de journee branche dans le moteur des pilotes (day-planner.js) : relais, plages reservees, retour a la fenetre fixe
// quand il est desactive, attente sans boucle de journal.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { MindAutopilot } = require('./autopilot');
const P = require('./day-planner');

const at = (h, m = 0, d = 29) => new Date(2026, 10, d, h, m, 0, 0).getTime();

function world(o = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dayplan-eng-'));
  const planner = P.create({ file: path.join(dir, 'day-plan.json'), readUsage: o.readUsage || (() => null) });
  planner.setConfig({ enabled: o.enabled !== false, priority: ['gas-saver', 'default'], share: false, ...(o.config || {}) });
  const pilots = {};
  const peers = () => Object.values(pilots);
  const mk = (id, state = {}, def = {}) => {
    const p = Object.create(MindAutopilot.prototype);
    p.id = id; p.def = { label: id, ...def }; p.peers = peers; p.dayPlanner = planner; p.busy = false;
    p.state = { enabled: true, active: null, nextAt: 0, discoveryTimes: [], queue: [], history: [], suspended: [], ...state };
    p.limits = { dailyCompletions: 50, dailyDiscoveries: 100, dailyCalls: 300, dailyTokenBudget: 5e8, reservedTokensPerCall: 1e5 };
    p.windowCheckIn = () => {}; p.snapshot = () => ({ id }); p.save = () => {}; p.logs = [];
    p.log = (kind, msg) => { p.logs.push([kind, msg]); };
    pilots[id] = p; return p;
  };
  return { dir, planner, pilots, mk, done: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

test('planFacts : tache en cours, travail, attente longue et « rien trouve » recent', () => {
  const w = world();
  try {
    const now = at(10, 0);
    assert.deepEqual({ ...w.mk('a', { active: { stage: 'implement' } }).planFacts(now), label: undefined, nextAt: undefined }, { id: 'a', label: undefined, enabled: true, running: true, hasWork: true, blocked: false, nextAt: undefined });
    assert.equal(w.mk('b', { active: { stage: 'budget-wait', waitingStage: 'repair' } }).planFacts(now).running, false, 'une tache parquee ne tient pas le creneau');
    assert.equal(w.mk('c', { nextAt: now + 30 * 60000 }).planFacts(now).blocked, true, 'attend plus de 20 min');
    assert.equal(w.mk('d', { nextAt: now + 5 * 60000 }).planFacts(now).blocked, false, 'verification proche : garde son rang');
    assert.equal(w.mk('e', { history: [{ outcome: 'no-task', at: new Date(now - 60 * 60000).toISOString() }] }).planFacts(now).hasWork, false, 'rien trouve il y a 1 h');
    assert.equal(w.mk('f', { history: [{ outcome: 'no-task', at: new Date(now - 4 * 3600000).toISOString() }] }).planFacts(now).hasWork, true, 'plus de 3 h : il re-essaie');
    assert.equal(w.mk('g', { history: [{ outcome: 'no-task', at: new Date(now - 60000).toISOString() }], queue: [{}] }).planFacts(now).hasWork, true, 'file non vide');
    assert.equal(w.mk('h', { enabled: false }).planFacts(now).hasWork, false, 'pilote arrete');
  } finally { w.done(); }
});

test('moteur : le pilote prioritaire passe en premier, l autre prend le creneau seulement s il n a rien a faire', () => {
  const w = world();
  try {
    const now = at(10, 0), gas = w.mk('gas-saver'), main = w.mk('default');
    assert.equal(gas.inWindow(now), true); assert.equal(main.inWindow(now), false);
    gas.state.history = [{ outcome: 'no-task', at: new Date(now - 30 * 60000).toISOString() }];
    assert.equal(gas.inWindow(now), false, 'Gas Saver n a rien trouve : il cede'); assert.equal(main.inWindow(now), true, 'relais');
    gas.state.history = []; gas.state.nextAt = now + 3 * 3600000; // attend sa limite
    assert.equal(main.inWindow(now), true, 'Gas Saver attend sa limite : relais');
    gas.state.active = { stage: 'implement' }; gas.state.nextAt = 0; main.state.active = null;
    assert.equal(main.inWindow(now), false); assert.equal(gas.inWindow(now), true, 'tache en cours : il garde le creneau');
  } finally { w.done(); }
});

test('moteur : plages reservees 13-14 et 19-22 ; apres la plage le pilote est de nouveau eligible', () => {
  const w = world();
  try {
    const gas = w.mk('gas-saver');
    assert.equal(gas.inWindow(at(13, 30)), false); assert.equal(gas.inWindow(at(20, 0)), false);
    assert.equal(gas.inWindow(at(14, 0)), true); assert.equal(gas.inWindow(at(22, 0)), true); assert.equal(gas.inWindow(at(4, 30)), true, 'les heures de la nuit et du matin sont libres');
    assert.equal(gas.nextOpen(at(13, 30)), at(14, 0)); assert.equal(gas.nextOpen(at(20, 15)), at(22, 0));
  } finally { w.done(); }
});

test('moteur : sans planificateur (ou desactive) la fenetre fixe du pilote s applique exactement comme avant', () => {
  const w = world({ enabled: false });
  try {
    const p = w.mk('gas-saver', {}, { schedule: { start: '22:00', end: '04:00' } });
    assert.equal(p.planner(), null); assert.equal(p.windowed(), true);
    assert.equal(p.inWindow(at(23, 0)), true); assert.equal(p.inWindow(at(10, 0)), false);
    assert.equal(p.nextOpen(at(10, 0)), at(22, 0)); assert.equal(p.openAt(at(1, 0)), true); assert.equal(p.nextHoursOpenAt(at(10, 0)), at(22, 0));
    const none = w.mk('x', {}, {}); assert.equal(none.windowed(), false); assert.equal(none.inWindow(at(10, 0)), true, 'sans fenetre : toujours ouvert');
    const bare = Object.create(MindAutopilot.prototype); bare.def = { schedule: { start: '14:00', end: '19:00' } }; bare.dayPlanner = null;
    assert.equal(bare.planner(), null); assert.equal(bare.inWindow(at(15, 0)), true); assert.equal(bare.inWindow(at(20, 0)), false);
  } finally { w.done(); }
});

test('moteur : le planificateur remplace la fenetre fixe, meme pour un pilote sans fenetre', () => {
  const w = world();
  try {
    const p = w.mk('gas-saver', {}, { schedule: { start: '22:00', end: '04:00' } });
    assert.ok(p.planner()); assert.equal(p.inWindow(at(10, 0)), true, 'la fenetre 22-04 ne limite plus le pilote');
    const q = w.mk('default'); assert.equal(q.windowed(), true, 'sans def.schedule il est tout de meme soumis au plan');
    assert.equal(q.openAt(at(13, 30)), false); assert.equal(q.openAt(at(10, 0)), true);
  } finally { w.done(); }
});

test('moteur : tick pendant une plage reservee = rien ne demarre, prochain essai a la fin de la plage, une seule ligne de journal', async () => {
  const w = world();
  try {
    const gas = w.mk('gas-saver');
    gas.dispatch = () => { throw new Error('aucun lancement attendu'); };
    gas.discover = () => { throw new Error('aucune decouverte attendue'); };
    const now = at(13, 30);
    await gas.tick(now);
    assert.equal(gas.state.nextAt, at(14, 0));
    assert.equal(gas.logs.filter((l) => l[0] === 'schedule').length, 1); assert.match(gas.logs[0][1], /Day plan: no slot for this pilot now; next task at/);
    await gas.tick(now + 60000);
    assert.equal(gas.logs.filter((l) => l[0] === 'schedule').length, 1, 'pas de nouvelle ligne tant que l heure n est pas atteinte');
  } finally { w.done(); }
});

test('moteur : tick d un pilote out-ranke = il re-essaie plus tard, sans rien lancer', async () => {
  const w = world();
  try {
    const gas = w.mk('gas-saver'), main = w.mk('default');
    main.dispatch = () => { throw new Error('aucun lancement attendu'); };
    const now = at(10, 0);
    await main.tick(now);
    assert.equal(main.state.nextAt, now + 10 * 60000, 'verification dans 10 min');
    assert.equal(gas.state.nextAt, 0, 'l autre pilote n est pas touche');
  } finally { w.done(); }
});

test('activation : seule l attente heritee de l ancienne fenetre fixe est levee, pas une attente de limite ou de decision', () => {
  const w = world({ enabled: false });
  try {
    const now = at(10, 20);
    const old = w.mk('default', { nextAt: at(14, 0), active: { stage: 'budget-wait', waitingStage: 'discover', parkReason: 'credit' } }, { schedule: { start: '14:00', end: '19:00' } });
    assert.equal(old.releaseLegacyWait(now), true); assert.equal(old.state.nextAt, now);
    const provider = w.mk('gas-saver', { nextAt: now + 2 * 3600000, active: { waitingStage: 'repair', parkReason: 'credit' } }, { schedule: { start: '22:00', end: '04:00' } });
    assert.equal(provider.releaseLegacyWait(now), false, 'heure annoncee par le fournisseur : intacte'); assert.equal(provider.state.nextAt, now + 2 * 3600000);
    assert.equal(w.mk('x', { nextAt: at(14, 0) }, {}).releaseLegacyWait(now), false, 'pas de fenetre fixe');
    assert.equal(w.mk('y', { enabled: false, nextAt: at(14, 0) }, { schedule: { start: '14:00', end: '19:00' } }).releaseLegacyWait(now), false, 'pilote arrete');
    assert.equal(w.mk('z', { nextAt: now - 1 }, { schedule: { start: '14:00', end: '19:00' } }).releaseLegacyWait(now), false, 'deja echue');
  } finally { w.done(); }
});

test('moteur : limite hebdomadaire atteinte = aucune nouvelle etape, reprise a la remise a zero', () => {
  const resets = new Date(2026, 11, 6, 1, 0).getTime();
  const w = world({ readUsage: () => ({ usedPct: 72, resetsAt: resets }) });
  try {
    const gas = w.mk('gas-saver'), now = at(10, 0);
    assert.equal(gas.inWindow(now), false, 'plafond de 70 % atteint');
    assert.equal(gas.nextOpen(now), resets + 120000);
    gas.state.active = { stage: 'implement' };
    assert.equal(gas.inWindow(now), true, 'l etape en cours se termine');
  } finally { w.done(); }
});

test('reglage du plan modifie : seule l attente causee par le plan est levee ; limite du fournisseur, decision et pilote desactive intacts', () => {
  const w = world();
  try {
    const now = at(10, 0), later = at(23, 59) + 60000;
    const evt = (msg, kind = 'schedule') => ({ at: new Date(now).toISOString(), kind, msg });
    const plan = w.mk('p', { nextAt: later, events: [evt('Day plan: no slot for this pilot now; next task at 2026-12-01 00 h 00 min 00 s')] });
    assert.equal(plan.releasePlanWait(now), true); assert.equal(plan.state.nextAt, now); assert.ok(plan.logs.some((l) => /wait caused by the plan is lifted/.test(l[1])));
    const sinceMine = w.mk('q', { nextAt: later, events: [evt('Day plan: no slot for this pilot now'), evt('Planificateur de journée : spread modifié')] });
    assert.equal(sinceMine.releasePlanWait(now), true, 'la ligne de journal du reglage lui-meme est ignoree');
    const parked = w.mk('r', { nextAt: later, active: { stage: 'budget-wait', waitingStage: 'implement', parkReason: 'window' }, events: [evt('Day plan: no slot for this pilot now: implement postponed to 2026-12-01')] });
    assert.equal(parked.releasePlanWait(now), true, 'tache parquee « window » : reprise par le plan');
    const credit = w.mk('s', { nextAt: later, active: { stage: 'budget-wait', waitingStage: 'repair', parkReason: 'credit' }, events: [evt('Day plan: no slot for this pilot now')] });
    assert.equal(credit.releasePlanWait(now), false, 'limite du fournisseur : intacte'); assert.equal(credit.state.nextAt, later);
    const owner = w.mk('t', { nextAt: later, active: { stage: 'budget-wait', waitingStage: 'implement', parkReason: 'owner' }, events: [evt('Day plan: no slot')] });
    assert.equal(owner.releasePlanWait(now), false, 'attend votre decision : intact');
    const other = w.mk('u', { nextAt: later, events: [evt('Day plan: no slot for this pilot now'), evt('limit reached', 'credit')] });
    assert.equal(other.releasePlanWait(now), false, 'un evenement plus recent d une autre origine : intact');
    assert.equal(w.mk('v', { enabled: false, nextAt: later, events: [evt('Day plan: no slot')] }).releasePlanWait(now), false, 'desactive');
    assert.equal(w.mk('x', { nextAt: now - 1, events: [evt('Day plan: no slot')] }).releasePlanWait(now), false, 'pas d attente');
    assert.equal(w.mk('y', { nextAt: later, events: [] }).releasePlanWait(now), false);
  } finally { w.done(); }
});

test('reglage du plan modifie : reprises et reponses du proprietaire apres le report du plan ne cachent pas sa cause', () => {
  const w = world();
  try {
    const now = at(10, 0), later = at(23, 59) + 60000, evt = (kind, msg) => ({ at: new Date(now).toISOString(), kind, msg });
    const real = w.mk('z', { nextAt: later, events: [evt('schedule', 'Day plan: no slot for this pilot now; next task at 2026-12-01'), evt('owner', 'Ta reponse a dec_1 est enregistree'), evt('resumed', 'Restart: still waiting for quota before implement'), evt('schedule', 'Planificateur de journée : spread modifié')] });
    assert.equal(real.releasePlanWait(now), true, 'cas reel : report du plan, puis reponse, reprise et ligne de reglage');
    const credit = w.mk('c', { nextAt: later, events: [evt('schedule', 'Day plan: no slot for this pilot now'), evt('credit', 'limit reached: resets 1am'), evt('resumed', 'Restart: still waiting')] });
    assert.equal(credit.releasePlanWait(now), false, 'une limite du fournisseur plus recente que le report du plan : intacte');
  } finally { w.done(); }
});
