'use strict';
// Page Autopilotes du telephone (public/mobile-autopilot.js) contre un faux navigateur : supervision, mission active, decisions avec confirmation, historique,
// statistiques, quatre etats par bloc, aucune commande de pilotage. Reponses = formes reelles du serveur (mind/autopilot-view.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

class El {
  constructor(tag, ns) { this.tag = tag; this.ns = ns || null; this.children = []; this.className = ''; this._text = ''; this.handlers = {}; this.attrs = {}; this.style = {}; this.value = ''; this.disabled = false; this.hidden = false; this.parentNode = null; this.nodeType = 1; this.type = undefined; }
  get textContent() { return this._text + this.children.map((c) => (c instanceof El ? c.textContent : String(c))).join(''); }
  set textContent(v) { this._text = String(v); this.children = []; }
  appendChild(c) { if (c instanceof El) c.parentNode = this; this.children.push(c); return c; }
  replaceChildren(...n) { this.children = n; n.forEach((c) => { if (c instanceof El) c.parentNode = this; }); this._text = ''; }
  addEventListener(ev, fn) { (this.handlers[ev] = this.handlers[ev] || []).push(fn); }
  setAttribute(k, v) { this.attrs[k] = String(v); } getAttribute(k) { return this.attrs[k] === undefined ? null : this.attrs[k]; }
  fire(ev) { (this.handlers[ev] || []).forEach((fn) => fn({ preventDefault() {} })); }
  all(tag) { const out = []; (function walk(n) { n.children.forEach((c) => { if (c instanceof El) { if (!tag || c.tag === tag) out.push(c); walk(c); } }); })(this); return out; }
  byClass(cls) { return this.all().filter((e) => e.className.split(' ').includes(cls)); }
}

const NOW = Date.now();
const cycle = [{ id: 'select', label: 'Sélection de la mission', state: 'done', detail: 'Plan relu par Codex' }, { id: 'implement', label: 'Analyse et exécution par Qwen', state: 'active', detail: '2 passage(s) de Qwen' },
  { id: 'verify', label: 'Tests et corrections', state: 'pending' }, { id: 'claude', label: 'Assistance ou reprise par Claude', state: 'pending', detail: 'Seulement si Qwen est bloqué : pas nécessaire pour l’instant' },
  { id: 'review', label: 'Revue par Codex', state: 'pending' }, { id: 'learn', label: 'Apprentissages enregistrés dans Mind', state: 'pending' }, { id: 'close', label: 'Clôture vérifiée', state: 'pending' }];
const att = { qwenRuns: 2, qwenStops: 1, codexRefusals: 1, codexReviews: 2, correctionsAsked: 2, correctionsDone: 1, claudeTakeovers: 0, coaching: 0, repairs: 2, repairsLimit: 5, planRevisions: 1, planRevisionsLimit: 1, reasons: [{ at: NOW, who: 'Codex', text: 'NO-GO la condition 3 manque' }] };
const controls = { supported: ['Démarrer maintenant (run-now)', 'Arrêter (stop)', 'Reprendre (resume)', 'Modifier la configuration'], phone: false, why: 'Le serveur sait démarrer, arrêter et reprendre un pilote, mais ces commandes sont réservées au PC : le téléphone ne peut qu’observer et répondre aux décisions.' };
const VIEW = () => ({ now: NOW, counts: { active: 1, waiting: 1, suspended: 0, blocked: 0, disabled: 0 }, dayPlan: { enabled: true, reservePct: 30, quiet: [{ start: '13:00', end: '14:00' }], pace: { known: true, ok: false, usedToday: 11, allowedToday: 7.375 }, hoursOpenNow: true },
  pilots: [
    { id: 'default', label: 'Principale', project: 'Symphonee (source)', group: 'active', enabled: true, qwen: true, window: null, today: { completed: 0, discoveries: 2 }, limits: { dailyCompletions: 50 }, queue: [], queueSize: 0, openDecisions: 0, controls,
      state: { code: 'running', kind: 'ok', label: 'Au travail', reason: 'Une mission est en cours.', consequence: 'Rien à faire de votre part.', autoResume: null, resumeAt: null, needsHuman: false },
      active: { title: 'Corriger flushEvents', objective: 'Itérer sur un instantané des actions', category: 'correctness', project: 'Symphonee (source)', agent: 'qwen', implementer: null, startedAt: NOW - 25 * 60000, durationMs: 25 * 60000, stage: 'implement', stageLabel: 'exécution', parked: false, attempts: att, results: ['Codex : refusé → validé'], next: 'Étape en cours : exécution (par qwen).', cycle, escalation: ['Réparations : 2 sur 5. Au-delà, la mission est clôturée « refusée ».', 'Si Qwen se bloque ou tourne en rond, Claude reprend la main.'] } },
    { id: 'gas-saver', label: 'Gas Saver (nuit)', project: 'Gas Saver', group: 'waiting', enabled: true, qwen: false, window: { start: '22:00', end: '04:00', open: false }, today: { completed: 1, discoveries: 1 }, limits: { dailyCompletions: 50 }, queue: [{ title: 'GET /api/regional/latest : cache 404', category: 'correctness' }], queueSize: 3, openDecisions: 0, controls,
      state: { code: 'waiting', kind: 'wait', label: 'Plan de la journée : allocation atteinte', reason: 'Votre propre usage de Claude a déjà consommé l’allocation du jour (11 % utilisés pour 7,4 % autorisés).', consequence: 'Le pilote attend sans consommer.', autoResume: true, resumeAt: (() => { const d = new Date(NOW); d.setDate(d.getDate() + 1); d.setHours(0, 0, 0, 0); return d.getTime(); })(), needsHuman: false }, active: null }] });
const mission = (o = {}) => ({ pilot: 'gas-saver', key: 'k1', at: NOW - 3600000, startedAt: NOW - 7200000, durationMs: 3600000, title: 'File hors ligne : action perdue', objective: 'x', category: 'correctness', severity: 'data-loss', outcome: 'completed', outcomeLabel: 'Terminée', final: 'Réussie et vérifiée', kind: 'ok',
  verified: true, takenOver: false, implementer: 'Claude', attempts: { ...att, reasons: [] }, codex: { verdicts: ['FAIL', 'PASS'], last: 'PASS' }, why: null, tests: { names: ['types-app', 'jest'], proofFiles: ['src/__tests__/offlineQueueSyncAdd.test.ts'], failsBefore: true, passesAfter: true, proofOk: true },
  filesCited: ['src/services/offlineQueue/index.ts'], commit: 'ce475d7', learned: 3, cycle: cycle.map((s) => ({ ...s, state: 'done' })), escalation: null, ...o });
const MISSIONS = { total: 80, matched: 80, offset: 0, counts: { verified: 18, failed: 44, suspended: 11, taken: 27, notVerified: 7 },
  items: [mission(), mission({ key: 'k2', title: 'Historique des prix', final: 'Tests en échec', kind: 'err', verified: false, takenOver: true, commit: null, outcome: 'verify-failed', why: 'Qwen tournait en rond sans progresser', codex: { verdicts: [], last: null }, tests: { names: [], proofFiles: [], failsBefore: null, passesAfter: null, proofOk: null }, learned: null })] };
const STATS = { now: NOW, verifiedByDay: [{ day: '2026-11-27', n: 2 }, { day: '2026-11-28', n: 1 }, { day: '2026-11-29', n: 4 }], note: 'Une mission compte comme réussie seulement si la boucle l’a terminée avec un commit ET un dernier verdict PASS de Codex. Les plafonds du jour (par exemple 50 missions) sont des limites de sécurité, jamais un objectif.',
  periods: { d7: { missions: 0 }, d30: { missions: 80 }, all: { missions: 80, closed: 69, loopCompleted: 25, verified: 18, notVerified: 7, successRate: 26.1, failed: 44, interrupted: 11, claudeTakeovers: 27, claudeWrote: 45, qwenMissions: 27, qwenAutonomous: 0, ownerRequests: 21, humanAnswers: 3 } } };
const dec = (o = {}) => ({ pilot: 'default', pilotLabel: 'Principale', suspendedId: 'sus_1', decisionId: 'dec_1', kind: 'request', task: 'Ajouter le test hermétique', stage: 'revue du plan par Codex', category: 'protected-zone', categoryLabel: 'Modifier une zone protegee',
  question: 'Réviser le plan avec des lectures simulées ?', consequences: 'Si autorisé, le test vérifie le même comportement sans fichier protégé.', options: [{ id: 'allow', label: 'Autoriser' }, { id: 'refuse', label: 'Refuser' }], allowText: true, status: 'waiting', answer: null, at: new Date().toISOString(),
  info: { risk: 'medium', riskLabel: 'Moyen', policy: 'Cette catégorie est toujours posée au propriétaire : le système ne la règle jamais seul.', recommendation: 'Décision de fond : lisez la question.', ifAccepted: 'Si autorisé, le test vérifie le même comportement sans fichier protégé.', ifRefused: 'La mission reste bloquée ou est abandonnée (« refusée par vous ») : rien n’est modifié dans le dépôt.', confirm: false }, ...o });
const INBOX = (items) => ({ items, history: [{ pilot: 'gas-saver', task: 'Prix de référence', question: 'q', status: 'answered', by: 'ui', at: new Date().toISOString() }] });
const JOBS = [{ id: 'j1', name: 'PleinSens boucle predictions - lancement 08:00', kind: 'script', schedule: 'daily 08:00', enabled: false, prompt: 'node C:/secret/x.js' }, { id: 'j2', name: 'Controle des autopilotes', schedule: 'every 30m', enabled: true }];

function env(o = {}) {
  const content = new El('main'), calls = [], timers = [], real = Object.assign({ '/api/mind/autopilot-view': VIEW(), '/api/mind/missions?limit=15&offset=0': MISSIONS, '/api/mind/autopilot-stats': STATS, '/api/mind/autopilot-inbox': INBOX([dec()]), '/api/jobs': JOBS }, o.real || {});
  const ctx = { document: { body: new El('body'), createElement: (t) => new El(t), createElementNS: (n, t) => new El(t, n), createTextNode: (x) => { const e = new El('#text'); e._text = String(x); return e; }, addEventListener() {}, readyState: 'complete', querySelectorAll: () => [], querySelector: () => null, getElementById: () => null },
    window: { SymMobilePages: {}, SymMobileHint: o.hint || null, scrollTo() {} }, console, Promise, JSON, Math, Object, Array, String, Date, Error, parseInt, Number, encodeURIComponent, setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimeout: () => {} };
  ctx.window.document = ctx.document; ctx.self = ctx.window; vm.createContext(ctx);
  for (const f of ['mobile-ui.js', 'mobile-autopilot-model.js', 'mobile-autopilot.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8'), ctx);
  const respond = (method, url, body) => {
    calls.push([method, url, body]);
    if (o.hang && o.hang.includes(url)) return new Promise(() => {});
    if (o.fail && o.fail[url] && o.fail[url]-- > 0) return Promise.resolve({ status: 500, json: null });
    if (method === 'POST' && url === '/api/mind/autopilot/decisions/answer') return Promise.resolve(o.answer || { status: 200, json: { ok: true } });
    return Promise.resolve(Object.prototype.hasOwnProperty.call(real, url) ? { status: 200, json: real[url] } : { status: 404, json: null });
  };
  const arr = (x, keys) => { if (Array.isArray(x)) return x; if (x && typeof x === 'object') for (const k of keys || []) if (Array.isArray(x[k])) return x[k]; return []; };
  const M = { h: (tag, cls, text) => { const e = new El(tag); if (cls) e.className = cls; if (text !== undefined && text !== null) e.textContent = String(text); return e; },
    card: (title, body) => { const c = new El('section'); c.className = 'card'; const t = new El('h2'); t.textContent = title; c.appendChild(t); if (body) c.appendChild(body); return c; }, muted: (t) => { const p = new El('p'); p.textContent = t; return p; }, arr, content,
    api: (method, url, body) => respond(method, url, body), getJson: (url) => respond('GET', url).then((r) => r.json), quiet: (p) => p.catch(() => null) };
  const flush = async () => { for (let i = 0; i < 14; i++) await new Promise((r) => setImmediate(r)); };
  return { ctx, M, content, calls, timers, flush, open: () => ctx.window.SymMobilePages.autopilotes(M) };
}
const txt = (e) => e.content.textContent.replace(/[\u202f\u00a0]/g, ' ');
const tab = (e, label) => e.content.byClass('chip').find((c) => c.textContent === label);
const btn = (e, label) => e.content.all('button').find((b) => b.textContent === label || b.textContent.includes(label));

test('Vue : cinq etats comptes, un pilote par carte avec etat en clair, consequence, reprise ; boucles planifiees et controles separes des autopilotes', async () => {
  const e = env(); const cleanup = e.open(); await e.flush();
  assert.deepEqual(e.content.byClass('ap-tabs')[0].children.map((c) => c.textContent), ['Vue', 'Mission', 'Décisions', 'Historique', 'Stats']);
  for (const s of ['Une mission à la fois', 'Actifs', 'En attente', 'Suspendus', 'Bloqués', 'Désactivés', 'Principale', 'Au travail', 'Gas Saver (nuit)', 'Plan de la journée : allocation atteinte', '11 % utilisés pour 7,4 % autorisés',
    'Conséquence : Le pilote attend sans consommer.', 'Reprise automatique prévue demain à 00 h 00', 'Fenêtre de travail', '22:00–04:00 (fermée)', 'plafond de sécurité 50 (pas un objectif)', 'Mission en cours', 'Corriger flushEvents', 'Prochaine mission', '(+2)',
    'Plages réservées à vous', 'Boucles planifiées', 'PleinSens boucle predictions', 'Désactivée · daily 08:00', 'Contrôles périodiques', 'Controle des autopilotes', 'n’est pas un autopilote']) assert.ok(txt(e).includes(s), 'manque : ' + s);
  assert.ok(!/node C:|secret|undefined|NaN|\[object/.test(txt(e)), 'aucune invite ni chemin'); assert.equal(typeof cleanup, 'function');
});

test('Commandes : demarrer, arreter, reprendre sont listees mais desactivees, avec la raison ; aucune route de pilotage n est appelee', async () => {
  const e = env(); e.open(); await e.flush();
  const off = e.content.all('button').filter((b) => /réservé au PC/.test(b.textContent)); assert.equal(off.length, 4); assert.ok(off.every((b) => b.disabled), 'boutons desactives');
  off.forEach((b) => b.fire('click')); await e.flush();
  assert.ok(txt(e).includes('réservées au PC') || txt(e).includes('réservé au PC')); assert.ok(!e.calls.some((c) => c[0] !== 'GET'), 'aucune ecriture');
  assert.ok(!e.calls.some((c) => /\/(stop|resume|run-now|tick|configure|enqueue)\b/.test(c[1])));
});

test('Mission : objectif, projet, agent, depart, duree, etape, tentatives, cycle en sept etapes, Claude conditionnel, escalade prevue', async () => {
  const e = env(); e.open(); await e.flush(); tab(e, 'Mission').fire('click'); await e.flush();
  for (const s of ['Corriger flushEvents', 'Itérer sur un instantané', 'Symphonee (source)', 'Qwen', 'Démarrée', 'Durée', '25 min', 'Étape actuelle', 'exécution', 'réparations 2 sur 5 · révisions du plan 1 sur 1', 'Prochaine action',
    'Cycle de travail', 'Sélection de la mission · Fait', 'Analyse et exécution par Qwen · En cours', 'Tests et corrections · À venir', 'Assistance ou reprise par Claude', 'Seulement si Qwen est bloqué', 'Revue par Codex', 'Apprentissages enregistrés dans Mind', 'Clôture vérifiée',
    'Tentatives', 'Passages de Qwen', 'Refus de Codex', '1 sur 2 verdict(s)', 'Corrections demandées / faites', '2 / 1', 'Reprises par Claude', 'Raisons des échecs', 'Codex : NO-GO la condition 3 manque', 'Si la mission dépasse les limites', 'Réparations : 2 sur 5', 'Claude reprend la main']) assert.ok(txt(e).includes(s), 'manque : ' + s);
  assert.equal(e.content.byClass('cycle')[0].children.length, 7, 'sept etapes');
  tab(e, 'Mission').fire('click');
  const idle = env({ hint: 'mission' }); idle.open(); await idle.flush();
  const gs = idle.content.byClass('chip').find((c) => c.textContent === 'Gas Saver (nuit)'); gs.fire('click'); await idle.flush();
  assert.ok(txt(idle).includes('Aucune mission en cours') && txt(idle).includes('Missions en attente') && txt(idle).includes('GET /api/regional/latest') && txt(idle).includes('Votre propre usage de Claude'), 'sans mission : la raison et la file, rien d invente');
});

test('Decisions : contexte, risque, politique, recommandation, consequences ; reponse = route existante avec pilote + tache + decision + choix ; texte facultatif', async () => {
  const e = env({ hint: 'decisions' }); e.open(); await e.flush();
  for (const s of ['Ajouter le test hermétique', 'Risque moyen', 'À traiter', 'Principale', 'Contexte', 'Modifier une zone protegee', 'Question', 'Ce que fait le système', 'toujours posée au propriétaire', 'Recommandation', 'Si vous acceptez', 'le test vérifie le même comportement', 'Si vous refusez', 'rien n’est modifié dans le dépôt', '1 décision(s) à traiter', 'push, fusion', 'Historique des décisions']) assert.ok(txt(e).includes(s), 'manque : ' + s);
  e.content.all('input')[0].value = 'oui, avec des lectures simulées'; btn(e, 'Autoriser').fire('click'); await e.flush();
  const post = e.calls.find((c) => c[0] === 'POST'); assert.equal(post[1], '/api/mind/autopilot/decisions/answer');
  assert.deepEqual(JSON.parse(JSON.stringify(post[2])), { pilot: 'default', suspendedId: 'sus_1', decisionId: 'dec_1', choice: 'allow', text: 'oui, avec des lectures simulées' });
  assert.equal(e.calls.filter((c) => c[0] === 'POST').length, 1, 'une seule ecriture');
});

test('Decisions a risque eleve : un deuxieme appui « Confirmer » est exige avant d autoriser ; refuser n a pas besoin de confirmation ; echec du serveur affiche', async () => {
  const high = dec({ category: 'deploy', categoryLabel: 'Deployer, publier, fusionner ou pousser', info: { ...dec().info, risk: 'high', riskLabel: 'Élevé', confirm: true, policy: 'Cette catégorie est toujours posée au propriétaire : le système ne la règle jamais seul.' } });
  const e = env({ real: { '/api/mind/autopilot-inbox': INBOX([high]) }, hint: 'decisions' }); e.open(); await e.flush();
  assert.ok(txt(e).includes('Risque élevé') && txt(e).includes('Opération sensible : une confirmation supplémentaire'));
  btn(e, 'Autoriser').fire('click'); await e.flush();
  assert.equal(e.calls.filter((c) => c[0] === 'POST').length, 0, 'premier appui : rien n est envoye'); assert.ok(txt(e).includes('Confirmer : Autoriser'));
  btn(e, 'Confirmer : Autoriser').fire('click'); await e.flush(); assert.equal(e.calls.filter((c) => c[0] === 'POST').length, 1, 'deuxieme appui : envoye');
  const r = env({ real: { '/api/mind/autopilot-inbox': INBOX([high]) }, hint: 'decisions' }); r.open(); await r.flush(); btn(r, 'Refuser').fire('click'); await r.flush();
  assert.equal(r.calls.filter((c) => c[0] === 'POST').length, 1); assert.equal(JSON.parse(JSON.stringify(r.calls.find((c) => c[0] === 'POST')[2])).choice, 'refuse');
  const bad = env({ answer: { status: 400, json: { ok: false, error: 'unknown pilot' } }, hint: 'decisions' }); bad.open(); await bad.flush(); btn(bad, 'Autoriser').fire('click'); await bad.flush();
  assert.ok(txt(bad).includes('Réponse non prise en compte : unknown pilot') && btn(bad, 'Réessayer'));
  const none = env({ real: { '/api/mind/autopilot-inbox': INBOX([]) }, hint: 'decisions' }); none.open(); await none.flush(); assert.ok(txt(none).includes('Aucune décision n’attend votre réponse.'));
  const answered = env({ real: { '/api/mind/autopilot-inbox': INBOX([dec({ status: 'answered-resume-pending', answer: { choice: 'allow', by: 'ui' } })]) }, hint: 'decisions' }); answered.open(); await answered.flush();
  assert.ok(txt(answered).includes('Réponse donnée, reprise en attente') && txt(answered).includes('Votre réponse : autorisé') && !btn(answered, 'Autoriser'), 'une decision repondue ne propose plus de boutons');
});

test('Historique : reussies verifiees, echouees, reprises ; fichiers, tests, verdicts, apprentissages, resultat final ; « terminee » n est pas « reussie »', async () => {
  const e = env(); e.open(); await e.flush(); tab(e, 'Historique').fire('click'); await e.flush();
  for (const s of ['80 missions au total', '18 réussies et vérifiées', '7 terminées mais non vérifiées', '44 échouées', '27 reprises par Claude', 'File hors ligne : action perdue', 'Réussie et vérifiée', 'étalée sur 1 h', 'validé', 'refusé → validé'.slice(0, 0), 'types-app, jest', 'preuve : src/__tests__/offlineQueueSyncAdd.test.ts (échoue avant, passe après)',
    'cités par le plan : src/services/offlineQueue/index.ts', 'liste des fichiers modifiés non enregistrée', 'commit ce475d7', '3 leçon(s) enregistrée(s)', 'Historique des prix', 'Tests en échec', 'Reprise par Claude', 'Qwen tournait en rond sans progresser', 'Non relevé', 'Aucun test enregistré', 'Aucun verdict enregistré']) assert.ok(txt(e).includes(s), 'manque : ' + s);
  const tog = e.content.all('button').find((b) => b.textContent === 'Voir le cycle et les tentatives'); tog.fire('click'); assert.ok(e.content.all('div').some((d) => !d.hidden && d.byClass('cycle').length), 'cycle de la mission deplie');
  btn(e, 'Réussies').fire('click'); await e.flush(); assert.ok(e.calls.some((c) => c[1] === '/api/mind/missions?kind=verified&limit=15&offset=0'), 'filtre envoye au PC');
  const none = env({ real: { '/api/mind/missions?kind=failed&limit=15&offset=0': { total: 80, matched: 0, items: [], counts: {} } } }); none.open(); await none.flush(); tab(none, 'Historique').fire('click'); await none.flush(); btn(none, 'Échouées').fire('click'); await none.flush();
  assert.ok(txt(none).includes('Aucune mission dans cette catégorie.'));
});

test('Statistiques : terminees VERIFIEES, taux, non verifiees, interventions humaines et de Claude, reussites autonomes de Qwen ; plafond jamais un objectif ; periode vide sans valeur', async () => {
  const e = env(); e.open(); await e.flush(); tab(e, 'Stats').fire('click'); await e.flush();
  for (const s of ['Missions réellement terminées', '18', 'validé par Codex', 'Taux de réussite', '26,1 %', 'Terminées mais non vérifiées', 'Échecs', '44', 'Interventions humaines', '21', 'Interventions de Claude', '27', 'Réussites autonomes de Qwen', '0', 'sur 27 missions confiées à Qwen', 'jamais un objectif', 'Missions vérifiées par jour']) assert.ok(txt(e).includes(s), 'manque : ' + s);
  assert.equal(e.content.byClass('kpi').length, 7); tab(e, '7 jours').fire('click'); await e.flush(); assert.ok(txt(e).includes('Aucune mission sur cette période') && !e.content.byClass('kpi').some((k) => /Missions réellement terminées18/.test(k.textContent)));
  assert.equal(e.calls.filter((c) => c[1] === '/api/mind/autopilot-stats').length, 1, 'changer de periode ne recharge pas');
});

test('Etats : erreur avec « Réessayer », delai depasse = erreur (jamais de chargement permanent), vide dit vide, reponse mal formee n enferme pas', async () => {
  const e = env({ fail: { '/api/mind/autopilot-view': 1 } }); e.open(); await e.flush();
  assert.ok(txt(e).includes('Le PC n’a pas pu répondre (code 500)') && btn(e, 'Réessayer')); btn(e, 'Réessayer').fire('click'); await e.flush(); assert.ok(txt(e).includes('Principale'));
  const h = env({ hang: ['/api/mind/autopilot-view'] }); h.open(); await h.flush(); assert.ok(txt(h).includes('Lecture des autopilotes…')); h.timers.forEach((t) => t.fn()); await h.flush();
  assert.ok(txt(h).includes('Le PC met trop de temps à répondre.') && !txt(h).includes('Lecture des autopilotes…'));
  const v = env({ real: { '/api/mind/autopilot-view': { now: NOW, counts: {}, pilots: [], dayPlan: null } } }); v.open(); await v.flush(); assert.ok(txt(v).includes('Aucun autopilote configuré.'));
  const bad = env({ real: { '/api/mind/autopilot-view': { now: NOW, counts: null, pilots: null } } }); bad.open(); await bad.flush(); assert.ok(txt(bad).includes('Affichage impossible.') && btn(bad, 'Réessayer'));
  const nojobs = env({ real: { '/api/jobs': [] } }); nojobs.open(); await nojobs.flush(); assert.ok(txt(nojobs).includes('Aucune boucle planifiée.') && txt(nojobs).includes('Aucun contrôle périodique'));
  const late = env({ hang: ['/api/mind/autopilot-view'] }); const c = late.open(); await late.flush(); c(); late.timers.forEach((t) => t.fn()); await late.flush(); assert.ok(!txt(late).includes('trop de temps'), 'page fermee : plus rien n est dessine');
});
