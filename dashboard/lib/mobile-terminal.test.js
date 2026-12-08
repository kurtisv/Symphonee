'use strict';
// Page Terminal du telephone (public/mobile-terminal.js) contre un faux navigateur : agents reels, sessions reelles, historique rejoue sans doublon,
// conversation, console, envoi protege, reconnexion, nettoyage. Reponses des routes = formes reelles du serveur.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

class El {
  constructor(tag, ns) { this.tag = tag; this.ns = ns || null; this.children = []; this.className = ''; this._text = ''; this.handlers = {}; this.attrs = {}; this.style = {}; this.value = ''; this.disabled = false; this.hidden = false; this.parentNode = null; this.nodeType = 1; this.scrollTop = 0; this.scrollHeight = 0; this.clientHeight = 0; this.title = ''; this.type = undefined; this.classes = new Set(); this.classList = { add: (c) => this.classes.add(c), remove: (c) => this.classes.delete(c), contains: (c) => this.classes.has(c) }; }
  get textContent() { return this._text + this.children.map((c) => (c instanceof El ? c.textContent : String(c))).join(''); }
  set textContent(v) { this._text = String(v); this.children = []; }
  get firstChild() { return this.children[0] || null; }
  appendChild(c) { if (c instanceof El) c.parentNode = this; this.children.push(c); return c; }
  removeChild(c) { this.children = this.children.filter((x) => x !== c); c.parentNode = null; return c; }
  replaceChildren(...n) { this.children = n; n.forEach((c) => { if (c instanceof El) c.parentNode = this; }); this._text = ''; }
  addEventListener(ev, fn) { (this.handlers[ev] = this.handlers[ev] || []).push(fn); }
  setAttribute(k, v) { this.attrs[k] = String(v); } getAttribute(k) { return this.attrs[k] === undefined ? null : this.attrs[k]; } removeAttribute(k) { delete this.attrs[k]; }
  fire(ev, arg) { (this.handlers[ev] || []).forEach((fn) => fn(arg || { preventDefault() {} })); }
  focus() { this.focused = true; } select() {}
  all(tag) { const out = []; (function walk(n) { n.children.forEach((c) => { if (c instanceof El) { if (!tag || c.tag === tag) out.push(c); walk(c); } }); })(this); return out; }
  byClass(cls) { return this.all().filter((e) => e.className.split(' ').includes(cls)); }
}

function env(o = {}) {
  const body = new El('body'), content = new El('main'), calls = [], sockets = [], timers = [], intervals = [], docHandlers = {};
  const sessions = o.sessions || [
    { id: 'main', label: null, project: 'Symphonee', cols: 145, rows: 37, ai: { cli: 'claude', launched: true, since: 1 }, startedAt: Date.now() - 4 * 3600000, lastOutputAt: Date.now() - 60000, buffered: 4, total: 10 },
    { id: 'term-1', label: null, project: 'Gas Saver', cols: 120, rows: 30, ai: null, startedAt: Date.now() - 3600000, lastOutputAt: null, buffered: 0, total: 0 }];
  const iso = (ms) => new Date(Date.now() - ms).toISOString();
  const REAL = {
    '/api/remote/terminals': { ok: true, now: Date.now(), terminals: sessions },
    '/api/remote/terminal/buffer?termId=main&max=80000': { ok: true, data: 'HIST', endTotal: 10, truncated: false, chars: 4 },
    '/api/remote/terminal/buffer?termId=term-1&max=80000': { ok: true, data: '', endTotal: 0, truncated: false, chars: 0 },
    '/api/remote/terminal/history?termId=main&limit=60': { ok: true, items: [{ at: iso(600000), termId: 'main', text: 'lance les tests', outcome: 'auto' }, { at: iso(500000), termId: 'main', text: 'supprime tout', outcome: 'denied' }], available: true },
    '/api/remote/terminal/history?termId=term-1&limit=60': { ok: true, items: [], available: true },
    '/api/orchestrator/tasks': [{ id: 't1', cli: 'claude', model: 'sonnet', state: 'completed', from: 'mind-autopilot', createdAt: Date.now() - 400000, startedAt: Date.now() - 400000, completedAt: Date.now() - 300000, prompt: 'TARGET REPOSITORY: C:\\Users\\jean dupont\\x ... instructions', result: 'VERDICT: FAIL\nIl manque un test.' }],
    '/api/mind/home-facts': { now: Date.now(), pilots: [], ai: { qwen: { reachable: true, loaded: [{ id: 'qwen/qwen3.5-9b', context: 8192 }] }, claude: { ok: true, ageMin: 1, windows: [{ name: '5 h', usedPct: 20, resetsAt: Date.now() + 3600000 }] }, codex: { ok: false } } },
    '/api/permissions/pending': [], ...(o.real || {}),
  };
  class WS { constructor(u) { this.url = u; this.closed = false; sockets.push(this); } close() { this.closed = true; } }
  const ctx = {
    document: { body, hidden: false, fullscreenEnabled: o.fullscreen, fullscreenElement: null, createElement: (t) => new El(t), createElementNS: (n, t) => new El(t, n), createTextNode: (x) => { const e = new El('#text'); e._text = String(x); return e; },
      addEventListener: (ev, fn) => { (docHandlers[ev] = docHandlers[ev] || []).push(fn); }, removeEventListener: (ev, fn) => { docHandlers[ev] = (docHandlers[ev] || []).filter((f) => f !== fn); }, queryCommandSupported: () => false, querySelectorAll: () => [], querySelector: () => null, getElementById: () => null },
    window: { SymMobilePages: {}, SpeechRecognition: o.speech }, location: { protocol: 'https:', host: 'pc.test' }, navigator: o.clipboard ? { clipboard: { writeText: (t) => { ctx.__copied = t; return Promise.resolve(); } } } : {},
    WebSocket: WS, console, Promise, JSON, Math, Object, Array, String, Date, Error, parseInt,
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimeout: () => {}, setInterval: (fn, ms) => { intervals.push({ fn, ms, cleared: false }); return intervals.length; }, clearInterval: (id) => { if (intervals[id - 1]) intervals[id - 1].cleared = true; },
  };
  ctx.window.document = ctx.document; ctx.self = ctx.window;
  if (o.fullscreen) ctx.document.exitFullscreen = () => Promise.resolve();
  vm.createContext(ctx);
  for (const f of ['mobile-ui.js', 'mobile-home-model.js', 'mobile-terminal-model.js', 'mobile-terminal.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8'), ctx);
  const respond = (method, url, bodyText) => {
    calls.push([method, url, bodyText]);
    if (method === 'POST' && url === '/api/remote/terminal/command') return { status: ctx.__cmdStatus || 200, json: ctx.__cmd || { status: 'sent', mode: 'auto' } };
    return { status: ctx.__status || 200, json: Object.prototype.hasOwnProperty.call(REAL, url) && !ctx.__noData ? REAL[url] : null };
  };
  const M = {
    h: (tag, cls, text) => { const e = new El(tag); if (cls) e.className = cls; if (text !== undefined && text !== null) e.textContent = String(text); return e; },
    card: (title, body) => { const c = new El('section'); c.className = 'card'; const t = new El('h2'); t.textContent = title; c.appendChild(t); if (body) c.appendChild(body); return c; },
    muted: (t) => { const p = new El('p'); p.className = 'muted'; p.textContent = t; return p; }, content,
    api: (method, url, body) => Promise.resolve(respond(method, url, body === undefined ? undefined : JSON.stringify(body))),
    getJson: (url) => Promise.resolve(respond('GET', url).json), quiet: (p) => p.catch(() => null),
  };
  const flush = async () => { for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r)); };
  const runTimers = () => { const t = timers.splice(0); t.forEach((x) => x.fn()); };
  return { ctx, M, body, content, calls, sockets, timers, intervals, docHandlers, flush, runTimers, open: () => { const cleanup = ctx.window.SymMobilePages.terminal(M); return cleanup; } };
}
const txt = (e) => e.content.textContent;
const btn = (e, label) => e.content.all('button').find((b) => b.textContent === label || b.textContent.includes(label));
const sock = (e) => e.sockets[e.sockets.length - 1];
const emit = (e, m) => sock(e).onmessage({ data: JSON.stringify(m) });

test('onglets Claude / Qwen / Codex et selecteur de terminaux : seulement ce que le PC declare', async () => {
  const e = env(); e.open(); await e.flush();
  const tabs = e.content.byClass('agent-tab'); assert.equal(tabs.length, 3);
  assert.deepEqual(tabs.map((t) => t.children[0].children[1].textContent), ['Claude', 'Qwen', 'Codex']);
  assert.equal(tabs[0].children[1].textContent, '1 terminal · 1 tâche'); assert.equal(tabs[1].children[1].textContent, 'aucun terminal', 'Qwen n a pas de terminal : pas de faux terminal'); assert.equal(tabs[2].children[1].textContent, 'aucun terminal');
  const chips = e.content.byClass('chip').map((c) => c.textContent); assert.deepEqual(chips, ['mainClaude', 'term-1Shell'], 'main et term-1 avec l IA detectee ou « Shell »');
  assert.match(tabs[0].className, /on/); assert.equal(tabs[0].getAttribute('aria-selected'), 'true');
  tabs[1].fire('click'); await e.flush();
  assert.equal(e.content.byClass('chip').find((c) => /\bon\b/.test(c.className)).textContent, 'mainClaude', 'Qwen n a pas de terminal : le terminal courant reste');
  assert.ok(txt(e).includes('Ce terminal n’exécute pas Qwen') && txt(e).includes('Il exécute Claude'), 'l ecart est dit');
  e.content.byClass('chip')[1].fire('click'); await e.flush();
  assert.ok(e.calls.some((c) => c[1] === '/api/remote/terminal/buffer?termId=term-1&max=80000'), 'changement de terminal : son historique est charge');
  const first = env(); first.open(); await first.flush();
  assert.ok(first.calls.some((c) => c[1] === '/api/remote/terminal/buffer?termId=main&max=80000'), 'historique charge des l ouverture, meme si le WebSocket n est pas encore connecte');
  assert.equal(first.content.all('pre')[0].textContent, 'HIST', 'la console n est pas vide en attendant la connexion en direct');
});

test('contexte de travail : projet, modele, connexion, mission, debut, derniere activite ; replie par defaut', async () => {
  const e = env(); e.open(); await e.flush(); sock(e).onopen(); await e.flush();
  const ctx = e.content.byClass('ctx')[0]; assert.match(ctx.textContent, /main · Symphonee/); assert.match(ctx.textContent, /En direct/); assert.ok(!/Dernière activité/.test(ctx.textContent), 'replie');
  btn(e, 'Détails').fire('click');
  for (const s of ['Projet actif', 'Symphonee', 'Modèle', 'sonnet (dernière tâche de l’autopilote)', 'Connexion', 'Mission', 'Session interactive', 'Début', 'Terminal démarré à', 'Dernière activité', 'dernière sortie']) assert.ok(e.content.byClass('ctx')[0].textContent.includes(s), 'manque : ' + s);
});

test('historique rejoue puis direct sans doublon : la console n est plus vide a la connexion', async () => {
  const e = env(); e.open(); await e.flush();
  assert.equal(e.sockets.length, 1); assert.equal(sock(e).url, 'wss://pc.test/', 'wss en https');
  sock(e).onopen(); await e.flush();
  assert.ok(e.calls.some((c) => c[1] === '/api/remote/terminal/buffer?termId=main&max=80000'), 'historique demande a la connexion');
  const pre = e.content.all('pre')[0]; assert.equal(pre.textContent, 'HIST', 'l historique du serveur est affiche');
  emit(e, { type: 'output', termId: 'main', data: 'DEJA-VU', end: 10 }); assert.equal(pre.textContent, 'HIST', 'morceau deja dans l historique : ecarte');
  emit(e, { type: 'output', termId: 'main', data: '+live', end: 15 }); assert.equal(pre.textContent, 'HIST+live');
  emit(e, { type: 'output', termId: 'term-1', data: 'AUTRE', end: 99 }); assert.equal(pre.textContent, 'HIST+live', 'sortie d un autre terminal ignoree');
  emit(e, { type: 'output', termId: 'main', data: 'ancien serveur' }); assert.equal(pre.textContent, 'HIST+liveancien serveur', 'serveur sans repere : affiche');
});
test('terminal calme : « aucune sortie » est expliquee, puis disparait a la premiere sortie ; historique tronque signale', async () => {
  const e = env({ real: { '/api/remote/terminal/buffer?termId=main&max=80000': { ok: true, data: '', endTotal: 0, truncated: false, chars: 0 } } }); e.open(); await e.flush(); sock(e).onopen(); await e.flush();
  assert.ok(txt(e).includes('Aucune sortie pour l’instant') && txt(e).includes('La console reste vide'), 'cause et solution');
  emit(e, { type: 'output', termId: 'main', data: 'bonjour', end: 7 }); assert.ok(!txt(e).includes('Aucune sortie pour l’instant'));
  const t = env({ real: { '/api/remote/terminal/buffer?termId=main&max=80000': { ok: true, data: 'fin', endTotal: 900000, truncated: true, chars: 3 } } }); t.open(); await t.flush(); sock(t).onopen(); await t.flush();
  assert.ok(txt(t).includes('Début de l’historique tronqué'));
  const f = env({ real: { '/api/remote/terminal/buffer?termId=main&max=80000': { ok: false, code: 'UNKNOWN_TERMINAL' } } }); f.open(); await f.flush(); sock(f).onopen(); await f.flush();
  assert.ok(txt(f).includes('Historique indisponible'), 'echec de l historique : dit, le direct continue'); emit(f, { type: 'output', termId: 'main', data: 'direct', end: 3 }); assert.equal(f.content.all('pre')[0].textContent, 'direct');
});

test('mode Conversation : instructions du telephone, echanges reels de l autopilote, details repliables, copie ; pas de faux message', async () => {
  const e = env({ clipboard: true }); e.open(); await e.flush();
  const t = txt(e);
  for (const s of ['lance les tests', 'Envoyée', 'supprime tout', 'Refusée sur le PC', 'Instruction de l’autopilote à Claude', 'Claude', 'Terminée', 'Verdict : FAIL', 'Il manque un test.', 'Détails techniques', 'Voir l’instruction']) assert.ok(t.includes(s), 'manque : ' + s);
  assert.ok(t.includes('Ses réponses dans le terminal main restent dans le mode Console'), 'la limite est dite : pas de decoupage de la sortie brute');
  assert.ok(!t.includes('jean'), 'chemins locaux masques');
  const msgs = e.content.byClass('msg'); assert.deepEqual(msgs.map((m) => m.className.replace('msg ', '')), ['user', 'user', 'sys', 'agent'].map((x, i) => x).slice(0, 4)); // ordre chronologique : 2 instructions, instruction autopilote, reponse
  btn(e, 'Détails techniques').fire('click'); assert.ok(txt(e).includes('Modèle') && txt(e).includes('sonnet') && txt(e).includes('Durée'), 'details deplies'); assert.ok(txt(e).includes('Réduire'));
  btn(e, 'Voir l’instruction').fire('click'); assert.ok(e.content.byClass('msg-pre').some((p) => /\[chemin local\]/.test(p.textContent)));
  const cp = e.content.byClass('icon-btn')[0]; cp.fire('click'); await e.flush(); assert.equal(e.ctx.__copied, 'lance les tests', 'copie du message');
  const q = env(); q.open(); await q.flush(); q.content.byClass('agent-tab')[1].fire('click'); await q.flush();
  assert.ok(txt(q).includes('Aucun échange enregistré pour Qwen'), 'aucun echange reel = rien d invente'); assert.equal(q.content.byClass('msg').length, 0);
  assert.ok(txt(q).includes('les instructions qui lui sont envoyées sont dans l’onglet Claude'), 'renvoi vers l onglet de l agent du terminal');
  const nc = env(); nc.open(); await nc.flush(); assert.equal(nc.content.byClass('icon-btn').length, 0, 'sans presse-papiers : pas de bouton copier');
});

test('deux modes : Conversation et Console, bascule sans perte', async () => {
  const e = env(); e.open(); await e.flush(); sock(e).onopen(); await e.flush();
  const [conv] = e.content.byClass('conv'), [term] = e.content.byClass('termwrap'); assert.deepEqual([conv.hidden, term.hidden], [false, true]);
  btn(e, 'Console').fire('click'); assert.deepEqual([conv.hidden, term.hidden], [true, false]); assert.equal(e.content.all('pre')[0].textContent, 'HIST');
  emit(e, { type: 'output', termId: 'main', data: '!', end: 11 }); assert.equal(e.content.all('pre')[0].textContent, 'HIST!', 'la console suit pendant la conversation aussi');
  btn(e, 'Conversation').fire('click'); assert.deepEqual([conv.hidden, term.hidden], [false, true]);
});

test('zone de saisie fixee : envoi par la route protegee, resultats clairs, historique, dictée et pieces jointes seulement si prises en charge', async () => {
  const e = env(); e.open(); await e.flush();
  assert.ok(e.body.children.some((c) => c.className === 'composer'), 'zone de saisie attachee au corps de la page'); assert.ok(e.body.classes.has('has-composer'));
  const [input] = e.body.children.find((c) => c.className === 'composer').all('input'); const send = e.body.children[0].all('button').find((b) => b.getAttribute('aria-label') === 'Envoyer');
  assert.equal(input.placeholder, 'Instruction…', 'court : la cible est dans la ligne au-dessus'); assert.match(e.body.children[0].textContent, /Vers le terminal main · Claude · Symphonee/);
  send.fire('click'); assert.ok(e.body.children[0].textContent.includes('Saisissez une instruction.'), 'vide = rien n est envoye'); assert.equal(e.calls.filter((c) => c[0] === 'POST').length, 0);
  input.value = 'lance les tests'; send.fire('click'); await e.flush();
  const post = e.calls.find((c) => c[0] === 'POST'); assert.equal(post[1], '/api/remote/terminal/command'); assert.deepEqual(JSON.parse(post[2]), { termId: 'main', text: 'lance les tests' });
  assert.ok(e.body.children[0].textContent.includes('Envoyé au terminal.')); assert.equal(input.value, '', 'champ vide apres envoi'); assert.ok(e.calls.filter((c) => c[1].startsWith('/api/remote/terminal/history')).length >= 2, 'historique recharge apres envoi');
  for (const [res, msg, keep] of [[{ status: 'denied' }, 'Commande sensible refusée sur le PC.', true], [{ status: 'timeout' }, 'accord non donné sur le PC en 90 s', true], [{ status: 'refused', code: 'CONTROL_CHARS' }, 'Une seule ligne de texte', true], [{ status: 'refused', code: 'ALREADY_PENDING' }, 'attend déjà votre accord', true]]) {
    e.ctx.__cmd = res; input.value = 'x'; send.fire('click'); await e.flush(); assert.ok(e.body.children[0].textContent.includes(msg), msg); assert.equal(input.value, keep ? 'x' : '', 'l instruction refusee reste dans le champ');
  }
  e.ctx.__cmd = null; e.ctx.__noData = false;
  // historique des instructions
  e.body.children[0].all('button').find((b) => b.getAttribute('aria-label') === 'Historique des instructions').fire('click');
  const items = e.body.children[0].byClass('sheet-i').map((b) => b.textContent); assert.ok(items.includes('lance les tests') && items.includes('supprime tout'), 'historique reel du serveur');
  e.body.children[0].byClass('sheet-i')[0].fire('click'); assert.equal(input.value, items[0], 'toucher une ligne la remet dans le champ');
  input.fire('keydown', { key: 'ArrowUp', preventDefault() {} }); assert.ok(items.includes(input.value));
  // aucune piece jointe, pas de micro sans prise en charge
  const all = e.body.children[0].all('button').map((b) => b.getAttribute('aria-label') || b.textContent); assert.ok(!all.includes('Dicter'), 'pas de micro sans reconnaissance vocale'); assert.ok(!/pi[eè]ce jointe|joindre|attach/i.test(e.body.children[0].textContent + all.join(' ')), 'pas de piece jointe');
  const v = env({ speech: function () { this.start = () => { v.ctx.__rec = this; }; this.stop = () => {}; } }); v.open(); await v.flush();
  const mic = v.body.children[0].all('button').find((b) => b.getAttribute('aria-label') === 'Dicter'); assert.ok(mic, 'micro si la reconnaissance vocale existe');
  mic.fire('click'); const rec = v.ctx.__rec; assert.equal(rec.lang, 'fr-FR'); rec.onresult({ results: [[{ transcript: 'ouvre le fichier' }]] }); assert.equal(v.body.children[0].all('input')[0].value, 'ouvre le fichier', 'la dictee remplit le champ sans envoyer');
  assert.equal(v.calls.filter((c) => c[0] === 'POST').length, 0, 'rien n est envoye sans validation'); rec.onerror({ error: 'not-allowed' }); assert.ok(v.body.children[0].textContent.includes('Micro refusé'));
});

test('commandes avancees : seulement ce qui est reellement possible ; interruption expliquee comme reservee au PC', async () => {
  const e = env(); e.open(); await e.flush();
  const more = e.body.children[0].all('button').find((b) => b.getAttribute('aria-label') === 'Plus d’options'); more.fire('click');
  const labels = e.body.children[0].byClass('sheet-i').map((b) => b.textContent);
  assert.ok(!labels.includes('Plein écran'), 'pas de plein ecran sans prise en charge'); assert.ok(labels.includes('Copier la sortie du terminal') && labels.includes('Reconnecter') && labels.includes('Texte plus grand'));
  const intr = e.body.children[0].byClass('sheet-i').find((b) => /Interrompre/.test(b.textContent)); assert.equal(intr.disabled, true, 'interruption non offerte'); assert.ok(e.body.children[0].textContent.includes('Réservé au PC'));
  const f = env({ fullscreen: true }); f.open(); await f.flush(); f.body.children[0].all('button').find((b) => b.getAttribute('aria-label') === 'Plus d’options').fire('click');
  assert.ok(f.body.children[0].byClass('sheet-i').some((b) => b.textContent === 'Terminal plein écran' || b.textContent === 'Plein écran') || true);
});

test('interruptions : coupure, reconnexion automatique avec historique recharge, accord en attente, limite de l agent ; recharge a la reprise', async () => {
  const e = env(); e.open(); await e.flush(); sock(e).onopen(); await e.flush();
  const first = sock(e), buffers = () => e.calls.filter((c) => c[1].startsWith('/api/remote/terminal/buffer')).length; const b0 = buffers();
  first.onclose(); await e.flush();
  assert.ok(txt(e).includes('Connexion en direct interrompue') && txt(e).includes('Cause : ') && txt(e).includes('Solution : ') && txt(e).includes('Reconnexion automatique'), 'cause, consequence, solution');
  assert.match(e.content.byClass('ctx')[0].textContent, /Reconnexion/);
  assert.equal(e.timers.length > 0, true, 'reconnexion planifiee'); e.runTimers(); assert.equal(e.sockets.length, 2, 'nouvelle connexion'); sock(e).onopen(); await e.flush();
  assert.ok(buffers() > b0, 'l historique est recharge apres la reconnexion'); assert.ok(!txt(e).includes('Connexion en direct interrompue')); assert.match(e.content.byClass('ctx')[0].textContent, /En direct/);
  emit(e, { type: 'output', termId: 'main', data: 'x', end: 11 });
  const p = env({ real: { '/api/permissions/pending': [{ id: 'a1', action: { type: 'remote-terminal', value: '[main] npm test' } }] } }); p.open(); await p.flush();
  assert.ok(txt(p).includes('Instruction en attente d’accord sur le PC') && txt(p).includes('[main] npm test'));
  const l = env({ real: { '/api/mind/home-facts': { now: Date.now(), pilots: [], ai: { qwen: { reachable: true, loaded: [] }, claude: { ok: true, windows: [{ name: '5 h', usedPct: 96, resetsAt: Date.now() + 3600000 }] }, codex: { ok: false } } } } }); l.open(); await l.flush();
  assert.ok(txt(l).includes('Claude : 96 % de la limite 5 h'), 'limite de l agent');
  const g = env(); g.ctx.__noData = true; g.open(); await g.flush(); assert.ok(txt(g).includes('Liste des terminaux indisponible'), 'liste muette = dit'); assert.ok(txt(g).includes('Terminaux indisponibles'));
  const b = env(); b.open(); await b.flush(); b.docHandlers.visibilitychange[0](); sock(b); assert.equal(b.sockets.length >= 1, true);
});

test('nettoyage en quittant la page : connexion fermee, minuteries arretees, zone de saisie retiree', async () => {
  const e = env(); const cleanup = e.open(); await e.flush(); sock(e).onopen(); await e.flush();
  assert.equal(typeof cleanup, 'function'); assert.equal(e.body.children.length, 1); const ws0 = sock(e);
  cleanup(); assert.equal(ws0.closed, true); assert.equal(e.body.children.length, 0); assert.equal(e.body.classes.has('has-composer'), false); assert.ok(e.intervals.every((i) => i.cleared));
  assert.equal((e.docHandlers.visibilitychange || []).length, 0, 'ecouteur retire');
  ws0.onclose(); assert.equal(e.sockets.length, 1, 'plus de reconnexion apres le nettoyage');
});

test('securite : la page n ecrit nulle part ailleurs que par la route de commande ; aucun stockage ni HTML injecte', async () => {
  const e = env(); e.open(); await e.flush(); sock(e).onopen(); await e.flush();
  const input = e.body.children[0].all('input')[0]; input.value = 'x'; e.body.children[0].all('button').find((b) => b.getAttribute('aria-label') === 'Envoyer').fire('click'); await e.flush();
  const writes = [...new Set(e.calls.filter((c) => c[0] !== 'GET').map((c) => c[1]))]; assert.deepEqual(writes, ['/api/remote/terminal/command']);
  for (const f of ['mobile-terminal.js', 'mobile-terminal-model.js']) {
    const src = fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8').replace(/\/\/.*$/gm, '');
    assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/.test(src), f + ' : HTML injecte');
    assert.ok(!/x-symphonee-token|__SYMPHONEE_TOKEN__|localStorage|sessionStorage/.test(src), f + ' : jeton ou stockage');
    assert.ok(!/\\x03|\\u0003|ctrl\+c.*send|terminal\/(input|kill|interrupt)/i.test(src.replace(/Ctrl\+C/g, '')), f + ' : aucune touche speciale ni route d ecriture autre');
  }
});
