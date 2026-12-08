'use strict';
// Routes de lecture de la page Mind du telephone. Aucune ecriture : tout est derive de fichiers deja produits par Mind et les pilotes.
//   GET /api/mind/overview          graphe agrege (communautes, liens entre elles, noeuds les plus connectes) : quelques Ko, jamais le graphe entier
//   GET /api/mind/subgraph          sous-graphe d'une communaute (?community=) ou d'un noeud (?node=), au plus 60 noeuds
//   GET /api/mind/evolution         series par jour (7/30/90 jours)
//   GET /api/mind/qwen-progress     progression mesuree de Qwen
//   GET /api/mind/lessons           lecons filtrables (?q= &project= &agent= &skill= &since= &until= &limit= &offset=)
const fs = require('fs');
const path = require('path');
const P = require('./mind-progress');
const AV = require('./autopilot-view');
const lessonsLib = require('./lessons');
const store = require('./store');

function readJson(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return null; } }
function readLines(file) {
  try { return fs.readFileSync(file, 'utf8').split('\n').map((l) => { try { return l.trim() ? JSON.parse(l) : null; } catch (_) { return null; } }).filter(Boolean); } catch (_) { return []; }
}

function register({ addRoute, json, repoRoot, peers, getSpace, getDecisions, getDayPlan }) {
  const sym = (f) => path.join(repoRoot, '.symphonee', f);
  const space = () => { try { return (getSpace && getSpace()) || '_global'; } catch (_) { return '_global'; } };
  const cache = new Map();
  const memo = (key, ttl, fn, stamp = '') => {
    const c = cache.get(key), now = Date.now();
    if (c && c.stamp === stamp && now - c.at < ttl) return c.v;
    const v = fn(); cache.set(key, { at: now, stamp, v }); return v;
  };
  const graphStamp = () => { try { const st = fs.statSync(store.graphPath(repoRoot, space())); return st.mtimeMs + ':' + st.size; } catch (_) { return 'none'; } };
  const graph = () => { try { return store.loadGraphShared(repoRoot, space()); } catch (_) { return null; } };
  // Les historiques viennent des pilotes en memoire (a jour) ; a defaut, de leurs fichiers d'etat.
  const histories = () => {
    let out = [];
    try { out = peers().map((p) => ({ id: p.id, history: p.state && p.state.history || [] })); } catch (_) { out = []; }
    if (out.some((h) => h.history.length)) return out;
    for (const f of ['mind-autopilot.json', 'mind-autopilot-gas-saver.json']) { const j = readJson(sym(f)); if (j && Array.isArray(j.history)) out.push({ id: f, history: j.history }); }
    return out;
  };
  const verified = () => { const j = readJson(sym('verified-solutions.json')); return j && Array.isArray(j.solutions) ? j.solutions : []; };
  const lessons = () => lessonsLib.load(repoRoot);
  const wrap = (fn) => (req, res) => {
    try { json(res, fn(new URL(req.url, 'http://x').searchParams)); }
    catch (e) { json(res, { error: P.safe(e && e.message || e, 160) }, 500); }
  };

  // ---- Page Autopilotes : etat en clair, missions, statistiques, boite de decisions (tout vient de l'etat reel des pilotes) ----
  const pilotsInput = (now) => { try { return peers().map((p) => ({ id: p.id, state: p.state, snap: p.snapshot(now), qwenOn: !!(p.def && p.def.qwen && p.def.qwen.enabled) })); } catch (_) { return []; } };
  const safeCall = (fn, dflt) => { try { return fn(); } catch (_) { return dflt; } };
  addRoute('GET', '/api/mind/autopilot-view', wrap(() => { const now = Date.now(); return AV.overview({ pilots: pilotsInput(now), decisions: safeCall(getDecisions, null), dayPlan: safeCall(getDayPlan, null), lessons: lessons().lessons, now }); }));
  addRoute('GET', '/api/mind/missions', wrap((q) => AV.missions({ pilots: pilotsInput(Date.now()), lessons: lessons().lessons, filter: { pilot: q.get('pilot'), kind: q.get('kind'), limit: q.get('limit'), offset: q.get('offset') } })));
  addRoute('GET', '/api/mind/autopilot-stats', wrap(() => { const now = Date.now(); return AV.stats({ pilots: pilotsInput(now), decisions: safeCall(getDecisions, null), now }); }));
  addRoute('GET', '/api/mind/autopilot-inbox', wrap(() => {
    const d = safeCall(getDecisions, null) || { items: [], policies: {} };
    return { items: d.items.map((x) => ({ pilot: x.pilot, pilotLabel: x.pilotLabel, suspendedId: x.suspendedId, decisionId: x.decisionId, kind: x.kind, task: P.safe(x.task, 200), stage: AV.stageLabel(x.stage), category: x.category, categoryLabel: x.categoryLabel,
      question: P.safe(x.question, 600), consequences: P.safe(x.consequences, 500), options: x.options, allowText: x.allowText, status: x.status, answer: x.answer ? { choice: x.answer.choice, by: x.answer.by } : null, at: x.at,
      info: AV.decisionInfo(x, (d.policies || {})[x.pilot]) })), history: (d.history || []).slice(0, 12).map((x) => ({ pilot: x.pilot, task: P.safe(x.task, 160), question: P.safe(x.question, 240), status: x.status, by: x.by || null, at: x.at })) };
  }));
  addRoute('GET', '/api/mind/overview', wrap(() => memo('overview', 10 * 60000, () => P.overview(graph()), graphStamp())));
  addRoute('GET', '/api/mind/subgraph', wrap((q) => P.subgraph(graph(), { community: q.get('community'), node: q.get('node'), limit: q.get('limit') })));
  addRoute('GET', '/api/mind/evolution', wrap((q) => memo('evolution:' + (q.get('days') || '90'), 60000, () => {
    const l = lessons();
    return P.evolution({ graph: graph(), lessons: l.lessons, verified: verified(), sequences: readLines(sym('sequences.jsonl')), days: q.get('days') });
  }, graphStamp())));
  addRoute('GET', '/api/mind/qwen-progress', wrap(() => memo('progress', 15000, () => P.qwenProgress({ histories: histories(), lessons: lessons().lessons, verified: verified() }))));
  addRoute('GET', '/api/mind/lessons', wrap((q) => {
    const l = lessons();
    const filter = {}; for (const k of ['q', 'project', 'agent', 'skill', 'since', 'until', 'limit', 'offset']) if (q.get(k)) filter[k] = q.get(k);
    return P.learnings({ lessons: l.lessons, taughtLog: l.taughtLog, histories: histories(), verified: verified(), filter });
  }));
}

module.exports = { register };
