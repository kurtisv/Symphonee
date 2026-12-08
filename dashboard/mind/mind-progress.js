'use strict';
// Faits pour la page Mind du telephone (lecture seule). Quatre questions : comment la memoire evolue, ce que les agents apprennent,
// si Qwen devient reellement plus autonome, et comment une lecon voyage (Claude -> Codex -> Mind -> Qwen).
// Regles d'honnetete :
//  - Un chiffre vient d'un evenement reel enregistre. Ce qui n'est pas enregistre est null avec sa raison, jamais 0 devine ni valeur reconstituee.
//  - La croissance de Mind (plus de noeuds, plus de lecons) n'est PAS une preuve d'autonomie de Qwen. Seules les missions terminees par Qwen seul,
//    les reprises par Claude et les verdicts de Codex en sont une. Les poids du modele ne sont pas entraines : seul le contexte (la memoire montree) change.
//  - Aucun chemin absolu de l'ordinateur ni secret ne part vers le telephone (scrub + redact).
const crypto = require('crypto');

const DAY = 86400000;
const scrub = (s) => String(s == null ? '' : s).replace(/[A-Za-z]:[\\/](?:[^\\/\s)"'<>|]+(?: [^\\/\s)"'<>|]+)?[\\/])*[^\\/\s)"'<>|]*/g, '[chemin local]').replace(/\/C:\/[^\s)"'<>|]*/g, '[chemin local]');
const MASK = '[secret masqué]';
const SECRET = [
  /\b(?:AIza|AQ\.|sk-|sk_live_|pk_live_|ghp_|gho_|ghs_|github_pat_|xox[abprs]-|glpat-|ya29\.|AKIA|ASIA)[A-Za-z0-9_\-.]{10,}/g,
  /\b(?:Bearer|Basic)\s+[A-Za-z0-9\-._~+/]{12,}=*/gi,
  /\b(?:api[_-]?key|apikey|token|secret|passwd|password|mot de passe|cl[eé])\s*[:=]\s*(?!\[secret masqué\])\S{6,}/gi,
];
// Longue chaine opaque (lettres + chiffres, peu de separateurs) : un nom de fichier a tirets ou un hash hexadecimal n'en est pas une.
const opaque = (t) => t.replace(/[A-Za-z0-9_-]{32,}/g, (m) => (/[A-Za-z]/.test(m) && /\d/.test(m) && !/^[0-9a-f]+$/i.test(m) && (m.match(/[_-]/g) || []).length <= 2 ? MASK : m));
const safe = (s, n) => { let t = scrub(s); for (const re of SECRET) t = t.replace(re, MASK); t = opaque(t); t = t.replace(/\s+/g, ' ').trim(); return n && t.length > n ? t.slice(0, n - 1) + '…' : t; };
const ms = (t) => { const v = typeof t === 'number' ? t : Date.parse(t); return Number.isFinite(v) ? v : null; };
const dayKey = (t) => new Date(t).toISOString().slice(0, 10);
const pct = (a, b) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);

// ---- Graphe : vue agregee (jamais le graphe entier) ----------------------------------------------------------------
// Les plus grosses communautes, les liens entre elles, les noeuds les plus connectes. Quelques Ko au lieu de dizaines de Mo.
function overview(g, { top = 12, now = Date.now() } = {}) {
  if (!g || !Array.isArray(g.nodes)) return { available: false, reason: 'Aucun graphe construit.' };
  const comm = g.communities && typeof g.communities === 'object' ? g.communities : {};
  const ids = Object.keys(comm);
  const sized = ids.map((id) => ({ id, size: (comm[id].nodeIds || []).length, label: safe(comm[id].label, 70) })).sort((a, b) => b.size - a.size);
  const keep = sized.slice(0, Math.max(3, Math.min(top, 20)));
  const idx = new Map(keep.map((c, i) => [c.id, i]));
  const of = new Map();
  for (const c of keep) for (const nid of comm[c.id].nodeIds || []) of.set(nid, c.id);
  const kindOf = new Map();
  for (const n of g.nodes) if (of.has(n.id)) kindOf.set(n.id, n.kind);
  const links = new Map();
  for (const e of g.edges || []) {
    const a = of.get(e.source), b = of.get(e.target);
    if (a == null || b == null || a === b) continue;
    const k = idx.get(a) < idx.get(b) ? a + '|' + b : b + '|' + a;
    links.set(k, (links.get(k) || 0) + 1);
  }
  const mix = {};
  for (const n of g.nodes) mix[n.kind] = (mix[n.kind] || 0) + 1;
  return {
    available: true,
    nodes: g.nodes.length, edges: (g.edges || []).length, communities: ids.length,
    generatedAt: g.generatedAt || null, now,
    kinds: Object.entries(mix).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([kind, count]) => ({ kind, count })),
    clusters: keep.map((c) => {
      const kinds = {};
      for (const nid of comm[c.id].nodeIds || []) { const k = kindOf.get(nid); if (k) kinds[k] = (kinds[k] || 0) + 1; }
      return { id: c.id, label: c.label, size: c.size, kind: Object.entries(kinds).sort((a, b) => b[1] - a[1])[0]?.[0] || null };
    }),
    links: [...links.entries()].map(([k, w]) => { const [a, b] = k.split('|'); return { a, b, weight: w }; }).sort((x, y) => y.weight - x.weight).slice(0, 40),
    shownCommunities: keep.length, hiddenCommunities: Math.max(0, ids.length - keep.length),
    hubs: (Array.isArray(g.gods) ? g.gods : []).slice(0, 8).map((x) => ({ id: x.id, label: safe(x.label, 60), kind: x.kind || null, degree: x.degree || 0 })),
  };
}

// Sous-graphe d'une communaute ou d'un noeud : au plus `limit` noeuds (les plus connectes) et leurs liens mutuels.
function subgraph(g, { community = null, node = null, limit = 30 } = {}) {
  if (!g || !Array.isArray(g.nodes)) return { available: false, reason: 'Aucun graphe construit.' };
  const max = Math.max(5, Math.min(parseInt(limit, 10) || 30, 60));
  const byId = new Map(g.nodes.map((n) => [n.id, n]));
  let pool = null, title = null;
  if (community != null) {
    const c = g.communities && g.communities[community];
    if (!c) return { available: false, reason: 'Communauté introuvable.' };
    pool = new Set(c.nodeIds || []); title = safe(c.label, 70);
  } else if (node != null) {
    if (!byId.has(node)) return { available: false, reason: 'Nœud introuvable.' };
    pool = new Set([node]);
    for (const e of g.edges || []) { if (e.source === node) pool.add(e.target); else if (e.target === node) pool.add(e.source); }
    title = safe(byId.get(node).label, 70);
  } else return { available: false, reason: 'Aucune communauté ni nœud demandé.' };
  const degree = new Map();
  const touching = [];
  for (const e of g.edges || []) {
    if (!pool.has(e.source) || !pool.has(e.target)) continue;
    degree.set(e.source, (degree.get(e.source) || 0) + 1); degree.set(e.target, (degree.get(e.target) || 0) + 1); touching.push(e);
  }
  const ranked = [...pool].filter((id) => byId.has(id)).sort((a, b) => (degree.get(b) || 0) - (degree.get(a) || 0)).slice(0, max);
  const set = new Set(ranked);
  const edges = touching.filter((e) => set.has(e.source) && set.has(e.target)).slice(0, 120);
  return {
    available: true, title, total: pool.size, shown: ranked.length,
    nodes: ranked.map((id) => { const n = byId.get(id); return { id, label: safe(n.label, 48), kind: n.kind || null, degree: degree.get(id) || 0 }; }),
    edges: edges.map((e) => ({ a: e.source, b: e.target, relation: e.relation || null, certain: e.confidence === 'EXTRACTED' })),
  };
}

// ---- Evolution de la memoire ---------------------------------------------------------------------------------------
// Series par jour (jusqu'a 90 jours). Chaque courbe cite sa source ; une mesure qui n'existe pas (suppressions) vaut null avec une raison.
const KNOWLEDGE_KINDS = new Set(['memory', 'insight', 'conversation', 'note', 'recipe']);
function evolution({ graph, lessons, verified, sequences, now = Date.now(), days = 90 }) {
  const n = Math.max(7, Math.min(parseInt(days, 10) || 90, 90));
  const keys = [];
  for (let i = n - 1; i >= 0; i--) keys.push(dayKey(now - i * DAY));
  const pos = new Map(keys.map((k, i) => [k, i]));
  const mk = () => keys.map(() => 0);
  const S = { created: mk(), cards: mk(), lessonsNew: mk(), updated: mk(), validated: mk(), conversations: mk() };
  const first = {};
  const bump = (series, t) => { const i = pos.get(dayKey(t)); if (i != null) series[i]++; };
  const note = (name, t) => { if (t != null && (first[name] == null || t < first[name])) first[name] = t; };
  // Noeuds du graphe : date de creation reelle (champ createdAt). Les noeuds de code sont ignores (ils renaissent a chaque reconstruction).
  if (graph && Array.isArray(graph.nodes)) {
    for (const nd of graph.nodes) {
      if (!KNOWLEDGE_KINDS.has(nd.kind)) continue;
      const t = ms(nd.createdAt); if (t == null) continue;
      note('created', t); bump(S.created, t);
      if (nd.kind === 'conversation') bump(S.conversations, t);
    }
  }
  // Fiches de memoire enseignees : journal d'evenements du serveur (sequences.jsonl).
  for (const e of Array.isArray(sequences) ? sequences : []) {
    if (!e || !e.ts) continue;
    if (e.kind === 'teach' || e.kind === 'memory-auto-extracted' || e.kind === 'learning-added') { note('cards', e.ts); bump(S.cards, e.ts); }
  }
  // Lecons des pilotes : creation (firstAt), mise a jour = relue plus tard (count > 1), validation = relevee par un relecteur independant (Codex / porte).
  for (const l of Array.isArray(lessons) ? lessons : []) {
    const f = ms(l.firstAt), la = ms(l.lastAt);
    if (f != null) { note('lessons', f); bump(S.lessonsNew, f); if (VALIDATED_BY_REVIEW.has(l.kind)) { bump(S.validated, f); note('validated', f); } }
    if (la != null && f != null && l.count > 1 && la > f) bump(S.updated, la);
  }
  for (const v of Array.isArray(verified) ? verified : []) { const t = ms(v.createdAt); if (t != null) { note('validated', t); bump(S.validated, t); } }
  const sum = (a, from = 0) => a.slice(from).reduce((x, y) => x + y, 0);
  const total = (a) => ({ d7: sum(a, a.length - 7), d30: sum(a, Math.max(0, a.length - 30)), d90: sum(a) });
  return {
    days: keys, now,
    series: {
      created: { label: 'Nouvelles connaissances (graphe)', values: S.created, totals: total(S.created), since: first.created ? dayKey(first.created) : null, source: 'Date de création des nœuds mémoire, insight, conversation, note' },
      cards: { label: 'Fiches enseignées', values: S.cards, totals: total(S.cards), since: first.cards ? dayKey(first.cards) : null, source: 'Journal d’événements de Mind (enseignement et extraction automatique)' },
      lessonsNew: { label: 'Leçons des pilotes', values: S.lessonsNew, totals: total(S.lessonsNew), since: first.lessons ? dayKey(first.lessons) : null, source: 'Première observation de chaque leçon' },
      updated: { label: 'Connaissances mises à jour', values: S.updated, totals: total(S.updated), since: first.lessons ? dayKey(first.lessons) : null, source: 'Leçons revues après leur première observation' },
      validated: { label: 'Apprentissages validés', values: S.validated, totals: total(S.validated), since: first.validated || first.lessons ? dayKey(first.validated || first.lessons) : null, source: 'Leçons issues d’une revue de Codex ou de la porte de fusion, et solutions vérifiées' },
      removed: { label: 'Suppressions', values: null, totals: null, since: null, source: null, unavailable: 'Les suppressions ne sont pas enregistrées : aucune donnée avant l’instrumentation, rien n’est reconstitué.' },
    },
  };
}
const VALIDATED_BY_REVIEW = new Set(['revue', 'plan', 'porte']);

// ---- Lecons : fiches lisibles -----------------------------------------------------------------------------------
const KIND = {
  'aide-claude': { agent: 'Claude', skill: 'Aide à Qwen', origin: 'Claude corrige une difficulté de Qwen' },
  blockage: { agent: 'Qwen', skill: 'Blocage rencontré', origin: 'Qwen se bloque' },
  revue: { agent: 'Codex', skill: 'Revue de code', origin: 'Codex relève un défaut dans le code' },
  plan: { agent: 'Codex', skill: 'Revue de plan', origin: 'Codex relève un défaut dans le plan' },
  verification: { agent: 'Vérification locale', skill: 'Vérification', origin: 'La vérification locale échoue' },
  porte: { agent: 'Porte de fusion', skill: 'Fusion', origin: 'La porte de fusion refuse la branche' },
  'solution-relayee': { agent: 'Claude', skill: 'Solution vérifiée', origin: 'Claude a vérifié une solution' },
};
const projectOf = (scope) => { const m = /@(.+)$/.exec(String(scope || '')); return m ? m[1].replace(/\s*\(source\)\s*$/i, '').trim() : null; };
const quotedTask = (text) => { const m = /"([^"]{6,})"/.exec(String(text || '')); return m ? m[1] : null; };
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const lid = (scope, key) => crypto.createHash('sha1').update(scope + '|' + key).digest('hex').slice(0, 10);

// Missions de Qwen : une mission a un objet qwen (au moins une etape confiee au modele local). La decouverte n'est pas une mission.
function qwenMissions(histories) {
  const out = [];
  for (const h of Array.isArray(histories) ? histories : []) {
    for (const e of Array.isArray(h.history) ? h.history : []) {
      if (!e || !e.qwen || e.title === '(discovery)') continue;
      const at = ms(e.at); if (at == null) continue;
      out.push({ pilot: h.id, e, at });
    }
  }
  return out.sort((a, b) => a.at - b.at);
}
const hintsOf = (e) => {
  const s = e.qwenMemory && e.qwenMemory.shown;
  return s && typeof s === 'object' ? [...(Array.isArray(s.hints) ? s.hints : []), ...(Array.isArray(s.methods) ? s.methods : []).map((m) => (m && (m.key || m.id)) || m)] : [];
};
const sameKey = (key, hint) => { const a = String(key), b = String(hint); if (a === b) return true; const n = Math.min(a.length, b.length); return n >= 24 && (a.startsWith(b.slice(0, n)) || b.startsWith(a.slice(0, n))); };

function learnings({ lessons, taughtLog, histories, verified, now = Date.now(), filter = {} }) {
  const missions = qwenMissions(histories);
  const all = (Array.isArray(lessons) ? lessons : []).filter((l) => l && l.key && l.text);
  const helps = all.filter((l) => l.kind === 'aide-claude');
  const taught = new Map();
  for (const t of Array.isArray(taughtLog) ? taughtLog : []) { const cur = taught.get(t.k); if (!cur || t.at > cur) taught.set(t.k, t.at); }
  const cards = all.map((l) => {
    const info = KIND[l.kind] || { agent: l.source ? safe(l.source, 40) : 'Inconnu', skill: l.kind || 'Autre', origin: 'Observation enregistrée' };
    const task = quotedTask(l.text);
    let problem = safe(l.text, 360), solution = null;
    if (l.kind === 'aide-claude') { const m = /^[^"]*"([^"]+)"\s*:\s*([\s\S]+)$/.exec(l.text); if (m) { problem = safe(m[1], 200); solution = safe(m[2], 360); } }
    else if (l.kind === 'blockage' && task) {
      const h = helps.find((x) => norm(quotedTask(x.text)) === norm(task) && x.scope === l.scope);
      if (h) { const m = /"[^"]+"\s*:\s*([\s\S]+)$/.exec(h.text); if (m) solution = safe(m[1], 360); }
    } else if (l.kind === 'solution-relayee') {
      const id = /transmis|"([^"]+)"/.exec(l.text); const v = (Array.isArray(verified) ? verified : []).find((x) => id && id[1] && x.id === id[1]);
      if (v && v.guidance) solution = safe(v.guidance, 360);
    }
    // Validation : la revue de Codex de la mission correspondante (dernier verdict reel), sinon l'origine est deja un constat de Codex.
    let validation = { status: 'none', by: null, verdict: null, at: null };
    if (l.kind === 'revue' || l.kind === 'plan') validation = { status: 'finding', by: 'Codex', verdict: null, at: ms(l.firstAt) };
    if (task) {
      const m = missions.filter((x) => norm(x.e.title).includes(norm(task).slice(0, 40)) || norm(task).includes(norm(x.e.title).slice(0, 40))).pop();
      const r = m && Array.isArray(m.e.reviews) && m.e.reviews.length ? m.e.reviews[m.e.reviews.length - 1] : null;
      if (r && r.verdict) validation = { status: r.verdict === 'PASS' ? 'validated' : 'rejected', by: 'Codex', verdict: r.verdict, at: ms(r.at) };
    }
    const reuses = missions.filter((x) => hintsOf(x.e).some((h) => sameKey(l.key, h)));
    const lastReuse = reuses.length ? reuses[reuses.length - 1] : null;
    const reuseOk = reuses.filter((x) => x.e.outcome === 'completed').length;
    const first = ms(l.firstAt), last = ms(l.lastAt);
    const tk = taught.get(l.scope + '|' + l.key) || null;
    const steps = [
      { id: 'origin', label: info.origin, at: first, done: true },
      { id: 'validation', label: validation.status === 'validated' ? 'Codex valide' : validation.status === 'rejected' ? 'Codex refuse' : validation.status === 'finding' ? 'Constat de Codex' : 'Pas de validation de Codex', at: validation.at, done: validation.status !== 'none' },
      { id: 'memory', label: 'Mind l’enregistre', at: first, done: true },
      { id: 'reuse', label: reuses.length ? 'Qwen la récupère (' + reuses.length + ' mission' + (reuses.length > 1 ? 's' : '') + ')' : 'Pas encore récupérée par Qwen', at: lastReuse ? lastReuse.at : null, done: reuses.length > 0 },
      { id: 'result', label: reuses.length ? (reuseOk + ' terminée' + (reuseOk > 1 ? 's' : '') + ' sur ' + reuses.length) : 'Résultat inconnu', at: null, done: reuses.length > 0 },
    ];
    return {
      id: lid(l.scope, l.key), title: safe(task || l.text, 110), kind: l.kind, skill: info.skill, agent: info.agent, project: projectOf(l.scope),
      firstAt: first, lastAt: last, seen: l.count || 1, problem, solution,
      validation, reuses: { missions: reuses.length, completed: reuseOk, last: lastReuse ? lastReuse.at : null }, taughtAt: tk, steps,
    };
  }).sort((a, b) => (b.lastAt || 0) - (a.lastAt || 0));

  const f = filter || {};
  const q = norm(f.q), since = ms(f.since), until = ms(f.until);
  const keep = cards.filter((c) => (!f.project || c.project === f.project) && (!f.agent || c.agent === f.agent) && (!f.skill || c.skill === f.skill)
    && (since == null || (c.lastAt || 0) >= since) && (until == null || (c.firstAt || 0) <= until)
    && (!q || norm([c.title, c.problem, c.solution, c.skill, c.agent, c.project].join(' ')).includes(q)));
  const facet = (k) => { const m = new Map(); for (const c of cards) if (c[k]) m.set(c[k], (m.get(c[k]) || 0) + 1); return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([value, count]) => ({ value, count })); };
  const limit = Math.max(1, Math.min(parseInt(f.limit, 10) || 20, 60)), offset = Math.max(0, parseInt(f.offset, 10) || 0);
  return { total: cards.length, matched: keep.length, offset, items: keep.slice(offset, offset + limit), facets: { projects: facet('project'), agents: facet('agent'), skills: facet('skill') }, now };
}

// ---- Progression de Qwen ------------------------------------------------------------------------------------------
// Une mission « de Qwen » = une mission dont au moins une etape lui a ete confiee. Terminee SEUL = mission terminee dont l'implementation n'a pas
// ete reprise par Claude. Tout est calcule sur les missions reelles de l'historique des pilotes ; aucun point n'est interpole.
const weekStart = (t) => { const d = new Date(t); const day = (d.getUTCDay() + 6) % 7; return dayKey(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - day * DAY); };
const tookOver = (e) => e.implementer === 'claude-after-qwen' || (e.qwen.handoffs || []).length > 0;
const solo = (e) => e.outcome === 'completed' && !tookOver(e);
const firstVerdict = (e) => { const r = Array.isArray(e.reviews) && e.reviews[0]; return r && r.verdict ? r.verdict : null; };

function metricsOf(list, lessons, verified, since, until) {
  const inRange = (t) => t != null && t >= since && t < until;
  const done = list.filter((m) => m.e.outcome === 'completed');
  const soloDone = list.filter((m) => solo(m.e));
  const corrections = list.reduce((s, m) => s + (Array.isArray(m.e.trace) ? m.e.trace.filter((t) => t && t.kind === 'correction').length : 0), 0);
  const takeovers = list.reduce((s, m) => s + (tookOver(m.e) ? Math.max(1, (m.e.qwen.handoffs || []).length) : 0), 0);
  const reviewed = list.filter((m) => firstVerdict(m.e));
  const passed = reviewed.filter((m) => firstVerdict(m.e) === 'PASS');
  const withMemory = list.filter((m) => hintsOf(m.e).length);
  const memOk = withMemory.filter((m) => m.e.outcome === 'completed');
  const own = (Array.isArray(lessons) ? lessons : []).filter((l) => (l.source === 'qwen-local' || l.kind === 'blockage' || l.kind === 'aide-claude') && inRange(ms(l.firstAt)));
  const blocks = (Array.isArray(lessons) ? lessons : []).filter((l) => l.kind === 'blockage' && inRange(ms(l.lastAt)));
  const repeated = blocks.filter((l) => l.count > 1);
  const tokens = list.reduce((a, m) => ({ input: a.input + (m.e.qwen.input || 0), output: a.output + (m.e.qwen.output || 0) }), { input: 0, output: 0 });
  return {
    missions: list.length, completed: done.length, soloCompleted: soloDone.length, soloRate: pct(soloDone.length, list.length),
    corrections, takeovers, handedBack: list.filter((m) => tookOver(m.e)).length,
    lessonsRecorded: own.length,
    lessonsReused: { missions: withMemory.length, completed: memOk.length, soloCompleted: withMemory.filter((m) => solo(m.e)).length, rate: pct(memOk.length, withMemory.length) },
    repeatedErrors: { repeated: repeated.length, of: blocks.length, rate: pct(repeated.length, blocks.length) },
    codex: { reviewed: reviewed.length, firstPass: passed.length, rate: pct(passed.length, reviewed.length) },
    qwenTokens: tokens,
  };
}

function qwenProgress({ histories, lessons, verified, now = Date.now() }) {
  const missions = qwenMissions(histories);
  const periods = {};
  for (const [name, d] of [['d7', 7], ['d30', 30], ['d90', 90], ['all', 100000]]) {
    const since = now - d * DAY;
    periods[name] = metricsOf(missions.filter((m) => m.at >= since), lessons, verified, since, now + DAY);
  }
  const weeks = new Map();
  for (const m of missions) { const w = weekStart(m.at); if (!weeks.has(w)) weeks.set(w, []); weeks.get(w).push(m); }
  const weekly = [...weeks.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([week, list]) => {
    const k = metricsOf(list, [], verified, 0, Infinity);
    return { week, missions: k.missions, completed: k.completed, soloCompleted: k.soloCompleted, soloRate: k.soloRate, takeovers: k.takeovers, codexRate: k.codex.rate, codexReviewed: k.codex.reviewed };
  });
  const vs = Array.isArray(verified) ? verified : [];
  const reasons = {};
  for (const m of missions) for (const h of m.e.qwen.handoffs || []) {
    const r = String(h.reason || '').replace(/^The model declared itself stuck:\s*:?\s*/, 'Bloqué : ').replace(/\s+/g, ' ');
    const label = /repeats the same actions|RUN repeated|No progress|same failure|No change|Turn limit/i.test(r) ? 'Tourne en rond sans progrès' : /unreachable/i.test(r) ? 'Modèle local injoignable' : /outside the protocol|empty answers/i.test(r) ? 'Réponses hors protocole ou vides' : /stuck|Bloqué/i.test(r) ? 'Se déclare bloqué' : 'Autre';
    reasons[label] = (reasons[label] || 0) + 1;
  }
  // Comparer la 1re et la 2e moitie des missions : la seule facon de dire « mieux » ou « pas mieux » sans inventer une tendance.
  const half = Math.floor(missions.length / 2);
  const early = missions.slice(0, half), late = missions.slice(half);
  const rate = (list) => pct(list.filter((m) => solo(m.e)).length, list.length);
  const all = periods.all;
  const verdict = (() => {
    if (missions.length < 8) return { level: 'insufficient', text: 'Trop peu de missions (' + missions.length + ') pour conclure sur l’autonomie de Qwen.' };
    if (all.soloCompleted === 0) return { level: 'none', text: 'Qwen n’a terminé seul aucune de ses ' + all.missions + ' missions : Claude a repris la main à chaque fois. La mémoire grandit, mais aucune autonomie n’est démontrée.' };
    const a = rate(early), b = rate(late);
    if (b > a + 5) return { level: 'improving', text: 'Le taux de missions terminées par Qwen seul passe de ' + a + ' % à ' + b + ' % entre la première et la seconde moitié.' };
    if (b < a - 5) return { level: 'declining', text: 'Le taux de missions terminées par Qwen seul baisse de ' + a + ' % à ' + b + ' %.' };
    return { level: 'flat', text: 'Le taux de missions terminées par Qwen seul est stable (' + a + ' % puis ' + b + ' %) : pas d’amélioration démontrée.' };
  })();
  return {
    now, firstMissionAt: missions.length ? missions[0].at : null, lastMissionAt: missions.length ? missions[missions.length - 1].at : null,
    periods, weekly, reasons: Object.entries(reasons).sort((a, b) => b[1] - a[1]).map(([label, count]) => ({ label, count })),
    verified: { total: vs.length, used: vs.reduce((s, v) => s + (v.uses || 0), 0), confirmed: vs.reduce((s, v) => s + (v.confirmed || 0), 0), failed: vs.reduce((s, v) => s + (v.failed || 0), 0) },
    verdict,
    unavailable: {
      claudeTokensSaved: 'Non mesurable : aucun relevé ne compare ce que Claude aurait consommé sans Qwen. Seuls les jetons de Qwen sont comptés (' + (periods.all.qwenTokens.input + periods.all.qwenTokens.output).toLocaleString('fr-CA') + ').',
    },
    weights: 'Les poids du modèle ne sont pas entraînés : seul le contexte (leçons montrées à Qwen) évolue. La taille de Mind ne mesure pas l’autonomie.',
  };
}

module.exports = { overview, subgraph, evolution, learnings, qwenProgress, qwenMissions, safe, scrub, projectOf, KIND, hintsOf, sameKey };
