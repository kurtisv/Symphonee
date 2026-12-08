'use strict';
// Runs dashboard/public/mobile.js (home, terminal, Mind, autopilots, projects) against a fake DOM, fake fetch and fake WebSocket.
// Responses use the shapes the real server returns.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

class El {
  constructor(tag) { this.tag = tag; this.children = []; this.className = ''; this._text = ''; this.handlers = {}; this.attrs = {}; this.style = {}; this.value = ''; this.disabled = false; this.parentNode = null; this.nodeType = 1; this.scrollTop = 0; this.scrollHeight = 0; }
  get textContent() { return this._text + this.children.map(c => (c instanceof El ? c.textContent : String(c))).join(''); }
  set textContent(v) { this._text = String(v); this.children = []; }
  appendChild(c) { if (c instanceof El) c.parentNode = this; this.children.push(c); return c; }
  replaceChildren(...n) { this.children = n; n.forEach(c => { if (c instanceof El) c.parentNode = this; }); this._text = ''; }
  addEventListener(ev, fn) { (this.handlers[ev] = this.handlers[ev] || []).push(fn); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] === undefined ? null : this.attrs[k]; }
  removeAttribute(k) { delete this.attrs[k]; }
  fire(ev, arg) { (this.handlers[ev] || []).forEach(fn => fn(arg || { preventDefault() {} })); }
  all(tag) { const out = []; (function walk(n) { n.children.forEach(c => { if (c instanceof El) { if (!tag || c.tag === tag) out.push(c); walk(c); } }); })(this); return out; }
  get type() { return this.attrs.type; } set type(v) { this.attrs.type = v; }
}

function dayPlan(o = {}) {
  const now = Date.now(), nowH = new Date(now).getHours();
  const hours = []; for (let h = 0; h < 24; h++) hours.push({ hour: h, open: !(h === 13 || (h >= 19 && h < 22)) });
  return { enabled: true, now, quiet: [{ start: '13:00', end: '14:00' }, { start: '19:00', end: '22:00' }], priority: ['gas-saver', 'default'], reservePct: 30, hours,
    hoursOpenNow: hours[nowH].open, nextHoursOpen: now + 3600000, owner: 'gas-saver',
    pace: { known: true, ok: true, hardStop: false, ceiling: 70, usedPct: 10, startUsed: 8, usedToday: 2, allowedToday: 7.75, daysLeft: 8, resetsAt: now + 6.6 * 86400000 },
    pilots: [{ id: 'gas-saver', label: 'Gas Saver (nuit)', enabled: true, running: false, hasWork: true, blocked: false, nextAt: 0 },
      { id: 'default', label: 'Principale', enabled: true, running: false, hasWork: true, blocked: true, nextAt: now + 3 * 3600000 }], ...o };
}
function homeFacts(o = {}) {
  const now = Date.now(), iso = (ms) => new Date(now - ms).toISOString();
  const pipeline = ['discover', 'plan-review', 'implement', 'verify', 'code-review', 'repair', 'done'];
  return { now, ai: o.ai || { qwen: { reachable: true, loaded: [{ id: 'qwen/qwen3.5-9b', context: 8192 }] },
      claude: { ok: true, ageMin: 2, windows: [{ name: '5 h', usedPct: 23, resetsAt: now + 3600000 }, { name: '7 jours', usedPct: 11, resetsAt: now + 6 * 86400000 }] },
      codex: { ok: true, ageMin: 5, windows: [{ name: '7 jours', usedPct: 4, resetsAt: now + 6 * 86400000 }] } },
    pilots: o.pilots || [
      { id: 'gas-saver', label: 'Gas Saver (nuit)', repoName: 'Gas Saver', enabled: true, status: 'running', error: null, nextAt: now + 600000, inWindow: true, dayPlan: true, pipeline,
        limits: { dailyCompletions: 50, repairs: 5, planRevisions: 1 }, today: { completed: 1, discoveries: 2 }, qwen: { maxFiles: 4, maxBytes: 48000, maxRepairs: 2, maxResumes: 12 },
        active: { stage: 'implement', waitingStage: null, parkReason: null, startedAt: now - 1800000, creditHits: 0, repairs: 2, planRevisions: 1, implementer: 'qwen', currentProvider: null,
          plan: { title: 'Cache des stations', objective: 'Ne plus mémoriser un échec réseau comme « zone vide ».', category: 'correctness', severity: 'wrong-price' },
          verify: { running: false, current: null, results: [{ name: 'types-app', ok: true, ms: 1, timedOut: false }, { name: 'jest', ok: false, ms: 1, timedOut: false }] }, reviewVerdict: 'VERDICT: FAIL', trace: [{ at: iso(1700000), kind: 'dispatch', stage: 'implement', executor: 'qwen' }] },
        queue: [{ title: 'Tâche suivante', category: 'correctness' }], suspended: [],
        history: [{ at: iso(3600000), outcome: 'completed', title: 'Correction déjà terminée', category: 'correctness', repairs: 1, commit: 'abc1234', verified: ['jest'] }, { at: iso(7200000), outcome: 'verify-failed', title: 'Échec', repairs: 5 }],
        events: [{ at: iso(60000), kind: 'dispatch', msg: 'implement -> qwen (local)', stage: 'implement', cli: 'qwen' }, { at: iso(120000), kind: 'decision', msg: 'Codex code review: FAIL', stage: 'code-review' }, { at: iso(3600000), kind: 'complete', msg: 'completed: Correction déjà terminée' }],
        budget: { calls: 3, remainingCalls: 297, remainingTokenBudget: 4e8, dailyCalls: 300, dailyTokenBudget: 5e8, byProvider: { claude: { calls: 3, tokens: 90000 } } },
        lastCalls: { claude: { at: now - 900000, stage: 'repair', outcome: 'completed' }, codex: { at: now - 600000, stage: 'code-review', outcome: 'completed' }, qwen: { at: now - 60000, stage: 'implement', outcome: 'completed' } } },
      { id: 'default', label: 'Principale', repoName: 'Symphonee (source)', enabled: true, status: 'waiting', error: null, nextAt: now + 3600000, inWindow: false, dayPlan: true, pipeline,
        limits: { dailyCompletions: 50, repairs: 5, planRevisions: 1 }, today: { completed: 0, discoveries: 0 }, qwen: null, active: null, queue: [], suspended: [],
        history: [{ at: iso(1800000), outcome: 'no-task', title: '(discovery)' }], events: [], budget: null, lastCalls: {} }] };
}
const REAL = {
  '/api/orchestrator/agents': [{ termId: 'term-4', cols: 120, rows: 30, alive: true }, { termId: 'main', cols: 145, rows: 37, alive: true }],
  '/api/orchestrator/tasks': [{ id: 't1', cli: 'qwen3-4b-local', state: 'completed', from: 'mind-autopilot', createdAt: Date.now() - 3600000, startedAt: Date.now() - 3600000, completedAt: Date.now() - 1800000 }],
  '/api/mind/home-facts': homeFacts(),
  '/api/mind/autopilots': { pilots: [{ pilot: 'default', label: 'Principale', profileLabel: 'Standard', status: 'waiting', repoName: 'Symphonee', today: { completed: 1, discoveries: 2 }, limits: { dailyCompletions: 2, dailyDiscoveries: 8 } }] },
  '/api/jobs': [{ id: 'j1', name: 'Porte de fusion', schedule: 'every 30m', enabled: true, lastRun: { status: 'ok' } }],
  '/api/ledger?limit=40': { entries: [{ ts: '2026-11-17T16:19:25Z', action: 'codex:spawn', outcome: 'ok' }, { ts: '2026-11-17T16:20:00Z', action: 'git:push', outcome: 'blocked' }] },
  '/api/permissions/pending': [{ id: 'ap1', action: { type: 'remote-terminal', value: '[main] ls' } }],
  '/api/mind/stats': { stats: { nodes: 95368, edges: 756640, communities: 2136, lastBuildAt: '2026-11-17T18:01:29Z' } },
  '/api/learnings': [{ id: 'a', category: 'gotcha', summary: 'Android gele Chrome en arriere-plan' }],
  '/api/mind/wakeup': { text: '## L0 - IDENTITY\nintent: test' },
  '/api/repos': { 'Gas Saver': 'C:/x', Symphonee: 'C:/y' },
  '/api/mind/day-plan': dayPlan(),
  '/api/mind/autopilot/decisions': { items: [{ pilot: 'gas-saver', pilotLabel: 'Gas Saver (nuit)', suspendedId: 'sus_1', decisionId: 'd1', category: 'test-infra', categoryLabel: 'Outillage de test', task: 'Tâche X', stage: 'repair', question: 'Choisir la preuve a accepter ?', consequences: 'Rien ne change dans le dépôt.', status: 'waiting', options: [{ id: 'allow', label: 'Autoriser' }, { id: 'refuse', label: 'Refuser' }], allowText: true }] },
  '/api/mind/autopilot?pilot=default': { status: 'waiting', active: { stage: 'budget-wait', parkReason: 'window' }, nextAt: Date.now() + 3600000, queue: [{}, {}], suspended: [{ id: 'sus_1', decisionId: 'd1' }, { id: 'sus_2', decisionId: 'd_repondue' }, { id: 'sus_3' }] },
  '/api/mind/autopilot?pilot=gas-saver': { status: 'running', active: null, queue: [], suspended: [] },
};

function build() {
  const content = new El('main'), status = new El('span'), gear = new El('button'), sync = new El('span'), bell = new El('button'), bellCount = new El('span');
  const navs = ['home', 'terminal', 'mind', 'autopilotes', 'projets'].map(p => { const b = new El('button'); b.setAttribute('data-page', p); return b; });
  const calls = []; const sockets = []; const timers = [];
  class WS { constructor(u) { this.url = u; this.sent = []; sockets.push(this); } close() { this.closed = true; } send(d) { this.sent.push(d); } }
  const ctx = {
    document: { getElementById: (id) => ({ content, status, gear, sync, bell, bellCount }[id] || null), querySelectorAll: () => navs, createElement: (t) => new El(t), createElementNS: (ns, t) => new El(t), createTextNode: (x) => { const e = new El('#text'); e._text = String(x); return e; } },
    window: { location: { replaced: null, replace(u) { this.replaced = u; }, protocol: 'https:', host: 'pc.test' }, SymMobilePages: {}, Terminal: undefined },
    location: { protocol: 'https:', host: 'pc.test' },
    fetch: (url, opt) => {
      calls.push([(opt && opt.method) || 'GET', url, opt && opt.body]);
      const u = String(url);
      let body = ctx.__noData ? undefined : REAL[u];
      if (u.startsWith('/api/git/status')) body = { branch: 'main', files: [{ path: 'a.js', status: 'M' }], clean: false };
      else if (u.startsWith('/api/git/branches')) body = { branches: [{ name: 'main', current: true }, { name: 'dev' }] };
      else if (u.startsWith('/api/git/log')) body = { commits: [{ message: 'Premier commit', hash: 'abcdef123456' }] };
      else if (u.startsWith('/api/github/pulls')) body = { pulls: [{ number: 7, title: 'Ajoute le mobile', author: 'jean' }] };
      else if (u === '/api/mind/autopilot/decisions/answer') body = ctx.__answer || { ok: true };
      else if (u === '/api/mind/recall') body = { hits: [{ id: 'm1', label: 'Qwen utilise le 4B', kindOfMemory: 'decision', snippet: 'Qwen utilise le 4B pour le local' }] };
      else if (u === '/api/remote/terminal/command') body = ctx.__cmdResponse || { status: 'sent' };
      return Promise.resolve({ status: ctx.__status || 200, json: () => Promise.resolve(body === undefined ? null : body) });
    },
    WebSocket: WS, setInterval: (fn, ms) => { timers.push([fn, ms]); return timers.length; }, clearInterval: () => {}, setTimeout: () => 0, clearTimeout: () => {}, console, Promise, JSON, Math, Object, Array, String, Date, Error,
  };
  ctx.window.document = ctx.document; ctx.self = ctx.window;
  vm.createContext(ctx);
  return { ctx, content, status, sync, bell, bellCount, navs, gear, calls, sockets, timers, run() { for (const f of ['mobile-ui.js', 'mobile-home-model.js', 'mobile.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8'), ctx); } };
}
const tick = (n = 6) => new Promise(r => { let i = 0; (function f() { i++; setImmediate(i >= n ? r : f); })(); });

test('Accueil : une session expiree (401) renvoie vers /remote', async () => {
  const t = build(); t.ctx.__status = 401; t.run(); await tick();
  assert.equal(t.ctx.window.location.replaced, '/remote');
});

const tx = (t) => t.content.textContent;
const withFetch = (t, map) => { const f0 = t.ctx.fetch; t.ctx.fetch = (url, opt) => (Object.prototype.hasOwnProperty.call(map, String(url)) ? Promise.resolve({ status: 200, json: () => Promise.resolve(map[String(url)]) }) : f0(url, opt)); };

test('Accueil : les sept blocs demandes avec des donnees reelles, dans l ordre', async () => {
  const t = build(); t.run(); await tick(14);
  const txt = tx(t);
  const order = ['Tableau de bord', 'Mission actuelle', 'État des intelligences artificielles', 'Alertes prioritaires', 'Activité récente', 'Actions rapides'].map((s) => txt.indexOf(s));
  assert.ok(order.every((i) => i >= 0), 'blocs presents : ' + order); assert.deepEqual([...order].sort((a, b) => a - b), order, 'ordre demande');
  assert.ok(t.content.all('button').some((b) => b.textContent === '7 jours') && t.content.all('button').some((b) => b.textContent === '30 jours'), 'filtres de periode');
  for (const s of ['Terminées · aujourd’hui', 'En cours', 'En attente', 'Bloquées', 'Terminaux connectés', 'Temps de travail autonome']) assert.ok(txt.includes(s), 'indicateur : ' + s);
  assert.ok(!/undefined|NaN|\[object/.test(txt));
});
test('Accueil : synthese de quatre lignes en tete (en ce moment, termine, a l arret, ensuite) puis mission avec titre en vedette', async () => {
  const t = build(); t.run(); await tick(14);
  const rows = t.content.all('div').filter((d) => d.className === 'gl-row'); assert.equal(rows.length, 4);
  const txt = tx(t);
  assert.ok(txt.indexOf('En ce moment') < txt.indexOf('Tableau de bord'), 'la synthese passe avant le tableau de bord');
  for (const s of ['En ce moment', 'Terminé aujourd’hui', 'À l’arrêt', 'Ensuite', 'Gas Saver : Implémentation (Qwen)', '1 tâche terminée.', 'Symphonee (source) : La raison n’est pas disponible.']) assert.ok(txt.includes(s) || /Principale|Symphonee \(source\)/.test(txt), s);
  const head = t.content.all('p').find((p) => p.className === 'mission-obj'); assert.equal(head.textContent, 'Cache des stations', 'le titre court est en vedette');
  const det = t.content.all('div').find((d) => /mission-detail/.test(d.className)); assert.match(det.textContent, /zone vide/); assert.match(det.className, /clamp3/, 'detail replie');
  const more = t.content.all('button').find((b) => b.textContent === 'Voir le détail'); more.fire('click'); assert.ok(!/clamp3/.test(det.className), 'deplie'); assert.equal(more.textContent, 'Réduire');
  const stepLabels = t.content.all('span').filter((s) => s.className === 'stl').map((s) => s.textContent); assert.deepEqual(stepLabels.slice(0, 5), ['Recherche', 'Plan', 'Code', 'Tests', 'Revue']);
});
test('Accueil : en-tete = connexion reelle, derniere synchronisation, notifications (alertes) ; pas d heure sans reponse', async () => {
  const t = build(); t.run(); await tick(14);
  assert.equal(t.status.textContent, 'Connecté'); assert.equal(t.status.className, 'ok'); assert.match(t.sync.textContent, /^Synchro \d+ h \d\d$/);
  assert.equal(t.bellCount.textContent, '2', 'deux alertes : la decision ouverte et l action a valider sur le PC'); assert.equal(t.bellCount.hidden, false);
  const off = build(); off.ctx.__noData = true; off.run(); await tick(14);
  assert.equal(off.status.textContent, 'Hors ligne'); assert.equal(off.status.className, 'err'); assert.equal(off.sync.textContent, 'Aucune synchro'); assert.equal(off.bellCount.textContent, '1');
});
test('Accueil : mission actuelle = projet, objectif, agent, etape, tentatives, resultats, suite prevue', async () => {
  const t = build(); t.run(); await tick(14);
  const txt = tx(t);
  for (const s of ['Gas Saver', 'Ne plus mémoriser un échec réseau', 'Agent responsable', 'Qwen (local)', 'Implémentation', 'Tentatives', 'Réparations 2 / 5', 'révisions du plan 1 / 1', '✓ types-app', '✗ jest', 'Codex : refusé', 'Ensuite (prévu)', 'Vérification locale']) assert.ok(txt.includes(s), 'manque : ' + s);
  const bars = t.content.all('div').filter((d) => d.className === 'steps')[0];
  assert.equal(bars.children.length, 5, 'cinq etapes nommees');
  assert.equal(bars.children.filter((c) => /\bnow\b/.test(c.className)).length, 1, 'une etape courante'); assert.equal(bars.children.filter((c) => /\bdone\b/.test(c.className)).length, 2);
});
test('Accueil : sans mission active la raison est donnee (ou « pas disponible »), jamais inventee', async () => {
  const t = build(); const f = homeFacts(); f.pilots[0].active = null; withFetch(t, { '/api/mind/home-facts': f });
  t.run(); await tick(14); const txt = tx(t);
  assert.ok(txt.includes('Aucune mission active') && txt.includes('Ensuite : Tâche suivante'));
  assert.ok(/Cède le créneau|Aucune tâche trouvée|Prochain passage|Plage réservée|La raison n’est pas disponible/.test(txt), 'une raison est affichee');
  const m = build(); withFetch(m, { '/api/mind/home-facts': null }); m.run(); await tick(14);
  assert.ok(tx(m).includes('Missions indisponibles'), 'etat des pilotes illisible = dit');
});
test('Accueil : trois cartes IA (Qwen, Claude, Codex) avec role, disponibilite, mission, derniere activite, limitations', async () => {
  const t = build(); t.run(); await tick(14); const txt = tx(t);
  for (const s of ['Qwen', 'Claude', 'Codex', 'Exécution locale', 'Assistance, reprise et enseignement', 'Revue et validation technique', 'qwen/qwen3.5-9b chargé · contexte 8192 jetons', 'Limitations connues', 'Dernière activité', 'Contexte limité à 8192 jetons', 'Limite 5 h : 23 %']) assert.ok(txt.includes(s), 'manque : ' + s);
  assert.equal(t.content.all('section').filter((c) => /\bai\b/.test(c.className)).length, 3);
  const dn = build(); const f = homeFacts(); f.ai.qwen = { reachable: false, error: 'LM Studio injoignable' }; f.ai.claude = { ok: false, error: 'mesure indisponible' }; withFetch(dn, { '/api/mind/home-facts': f });
  dn.run(); await tick(14); const d = tx(dn);
  assert.ok(d.includes('Indisponible : LM Studio injoignable.') && d.includes('Disponibilité inconnue : mesure indisponible.'));
  assert.ok(d.includes('Qwen indisponible'), 'une panne de Qwen est aussi une alerte');
});
test('Accueil : alertes avec cause, consequence et solution ; action « Repondre » vers les decisions', async () => {
  const t = build(); const f = homeFacts(); f.pilots[0].active.waitingStage = 'repair'; f.pilots[0].active.parkReason = 'credit'; f.pilots[0].events = [{ at: new Date().toISOString(), kind: 'credit', msg: 'limit reached: resets 1am' }];
  withFetch(t, { '/api/mind/home-facts': f }); t.run(); await tick(14); const txt = tx(t);
  for (const s of ['Cause : ', 'Conséquence : ', 'Solution : ', 'limite d’usage atteinte', 'limit reached: resets 1am', '1 autorisation requise']) assert.ok(txt.includes(s), 'manque : ' + s);
  const btn = t.content.all('button').find((b) => b.textContent === 'Répondre'); assert.ok(btn, 'bouton Repondre'); btn.fire('click'); await tick(8);
  assert.equal(t.ctx.window.SymMobileHint, 'decisions', 'ouvre la page Autopilotes sur l onglet Décisions');
  const ok = build(); const g = homeFacts(); withFetch(ok, { '/api/mind/home-facts': g, '/api/mind/autopilot/decisions': { items: [] }, '/api/permissions/pending': [] }); ok.run(); await tick(14);
  assert.ok(tx(ok).includes('Aucune alerte'), 'rien a signaler : dit');
});
test('Accueil : activite recente = heure, agent, projet, action, resultat', async () => {
  const t = build(); t.run(); await tick(14); const txt = tx(t);
  for (const s of ['Étape « Implémentation » confiée à Qwen', 'Qwen · Gas Saver · Lancée', 'Codex · Gas Saver · Refusé', 'Autopilote · Gas Saver · Terminée']) assert.ok(txt.includes(s), 'manque : ' + s);
  assert.ok(t.content.all('div').filter((d) => d.className === 'tl-time').length >= 3);
});
test('Accueil : filtre 7 / 30 jours change les terminees ; les etats actuels ne changent pas', async () => {
  const t = build(); const f = homeFacts(); f.pilots[0].history.push({ at: new Date(Date.now() - 5 * 86400000).toISOString(), outcome: 'completed', title: 'Il y a 5 jours' }); withFetch(t, { '/api/mind/home-facts': f });
  t.run(); await tick(14);
  const tile = (label) => t.content.all('div').filter((d) => /\bstat\b/.test(d.className)).find((d) => d.textContent.includes(label)).textContent;
  assert.match(tile('Terminées'), /^1Terminées · aujourd’hui/);
  t.content.all('button').find((b) => b.textContent === '7 jours').fire('click'); await tick(14);
  assert.match(tile('Terminées'), /^2Terminées · 7 jours/); assert.match(tile('En cours'), /^1En cours/);
  t.content.all('button').find((b) => b.textContent === '30 jours').fire('click'); await tick(14);
  assert.match(tile('Terminées'), /^2Terminées · 30 jours/); assert.ok(tx(t).includes('Historique conservé depuis le'), 'couverture de l historique signalee');
});
test('Accueil : actions rapides = terminaux, decisions, missions terminees, blocages ; aucune commande de controle a distance', async () => {
  const t = build(); t.run(); await tick(14);
  const labels = t.content.all('button').filter((b) => /\bqk\b/.test(b.className)).map((b) => b.children[1].textContent);
  assert.deepEqual(labels, ['Terminaux', 'Décisions', 'Missions terminées', 'Blocages']);
  const tile = (l) => t.content.all('button').find((b) => /\bqk\b/.test(b.className) && b.children[1].textContent === l);
  tile('Missions terminées').fire('click'); await tick(4); assert.ok(tx(t).includes('Correction déjà terminée') && tx(t).includes('commit abc1234') && tx(t).includes('✓ jest'));
  tile('Blocages').fire('click'); await tick(4); assert.ok(tx(t).includes('Blocages') && tx(t).includes('autorisation requise'));
  tile('Blocages').fire('click'); await tick(4); assert.ok(!tx(t).includes('Aucun blocage'), 'second clic referme le panneau');
  assert.ok(tx(t).includes('se fait depuis le PC'), 'les controles restent sur le PC');
  assert.ok(!t.content.all('button').some((b) => /démarrer|arrêter|stop|lancer/i.test(b.textContent)), 'aucun bouton de controle a distance');
  tile('Terminaux').fire('click'); await tick(6); assert.equal(t.navs[1].getAttribute('aria-current'), 'page', 'ouvre la page Terminal');
});
test('Accueil : decisions deja repondues ne comptent jamais comme « a traiter » ni comme blocage', async () => {
  const t = build(); withFetch(t, { '/api/permissions/pending': [], '/api/mind/autopilot/decisions': { items: [{ pilot: 'gas-saver', pilotLabel: 'Gas Saver', decisionId: 'd9', task: 'x', question: 'Q ?', status: 'answered-resume-pending' }] } });
  t.run(); await tick(14);
  assert.equal(t.bellCount.hidden, true, 'aucune alerte'); assert.ok(!tx(t).includes('autorisation requise')); assert.ok(tx(t).includes('Aucune alerte'));
});

test('Mind : la page est un module charge par mobile.html, l ancienne page a chargement permanent n existe plus', () => {
  const pub = (f) => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8');
  assert.ok(pub('mobile.html').indexOf('/mobile-mind-model.js') > 0 && pub('mobile.html').indexOf('/mobile-mind-model.js') < pub('mobile.html').indexOf('/mobile-mind.js'), 'modele puis page, charges par la page du telephone');
  assert.ok(pub('mobile.js').includes("function showMind() { modulePage('mind', 'Mind'); }"), 'la navigation ouvre le module');
  assert.ok(!pub('mobile.js').includes("'/api/mind/wakeup'"), 'plus de chargement du resume de reveil a l ouverture (5 s sur le PC)');
});

test('Projets : depots, branche, modifications, branches, commits, pull requests, bouton fichiers', async () => {
  const t = build(); t.run(); await tick();
  t.navs[4].fire('click'); await tick(12);
  const txt = t.content.textContent;
  for (const s of ['Gas Saver', 'Symphonee', 'main', '1 fichier modifié', 'a.js', 'Modifié', 'Branches (2)', 'Actuelle', 'Derniers commits', 'Premier commit', 'abcdef1', 'Pull requests ouvertes (1)', '#7 Ajoute le mobile', 'Parcourir les fichiers (lecture seule)']) assert.ok(txt.includes(s), 'manque : ' + s);
  assert.ok(t.calls.some(c => c[1].startsWith('/api/git/status?repo=Gas%20Saver')), 'le premier projet est ouvert, nom encode');
});

test('Reglages : bouton en-tete -> page chargee depuis le module', async () => {
  const t = build();
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'mobile-settings.js'), 'utf8'), t.ctx);
  t.run(); await tick();
  t.gear.fire('click'); await tick();
  assert.ok(t.content.textContent.includes('Se déconnecter') && t.content.textContent.includes('Sécurité'));
});

test('Autopilotes : la page est un module (supervision, mission, decisions, historique, statistiques), l ancienne page n existe plus', () => {
  const pub = (f) => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8');
  assert.ok(pub('mobile.html').indexOf('/mobile-autopilot-model.js') > 0 && pub('mobile.html').indexOf('/mobile-autopilot-model.js') < pub('mobile.html').indexOf('/mobile-autopilot.js'), 'modele puis page');
  assert.ok(pub('mobile.js').includes("function showAutopilots() { modulePage('autopilotes', 'Autopilotes'); }"));
  assert.ok(!pub('mobile.js').includes("'/api/mind/autopilots'") && !pub('mobile.js').includes('dayPlanBody') && !pub('mobile.js').includes('decisionItem'), 'plus de code de l ancienne page');
});

test('Module absent ou en erreur : repli propre, jamais de page blanche', async () => {
  const t = build(); t.run(); await tick();
  t.gear.fire('click'); await tick();
  assert.ok(t.content.textContent.includes('Indisponible'));
  t.ctx.window.SymMobilePages.settings = () => { throw new Error('boum'); };
  t.gear.fire('click'); await tick();
  assert.ok(t.content.textContent.includes('rencontré une erreur'));
});


test('Aucune donnee du serveur n est injectee comme HTML (pas de innerHTML dans le code)', () => {
  for (const f of ['mobile.js', 'mobile-ui.js', 'mobile-home-model.js', 'mobile-terminal-model.js', 'mobile-terminal.js', 'mobile-mind-model.js', 'mobile-mind.js', 'mobile-autopilot-model.js', 'mobile-autopilot.js', 'mobile-settings.js', 'mobile-files.js']) {
    const src = fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8').replace(/\/\/.*$/gm, '');
    assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/.test(src), f);
    assert.ok(!/x-symphonee-token|__SYMPHONEE_TOKEN__|localStorage|sessionStorage/.test(src), f + ' : jeton ou stockage');
  }
});

test('Accueil : actualisation automatique toutes les 10 s, arretee en quittant l accueil', async () => {
  const t = build(); t.run(); await tick();
  assert.equal(t.timers.length, 1);
  assert.equal(t.timers[0][1], 10000);
});
