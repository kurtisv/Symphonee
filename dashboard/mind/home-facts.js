'use strict';
// Faits pour la page Accueil du telephone (lecture seule) : tout ce que l'Accueil affiche vient d'ici ou des routes deja autorisees.
// Aucun chiffre n'est devine : une source muette donne null / une erreur nommee, jamais une valeur par defaut.
const capacity = require('./usage-capacity');

// Un chemin absolu de l'ordinateur (C:\Users\nom\...) n'apporte rien a l'affichage et revele le nom d'utilisateur : il est masque avant de partir vers le telephone.
const scrub = (s) => String(s == null ? '' : s).replace(/[A-Za-z]:[\\/](?:[^\\/\s)"'<>|]+(?: [^\\/\s)"'<>|]+)?[\\/])*[^\\/\s)"'<>|]*/g, '[chemin local]');
const clip = (s, n) => scrub(s).slice(0, n);
const firstLine = (s) => clip(String(s || '').split('\n').find((l) => l.trim()) || '', 160);

function lastCallsOf(ledger) {
  const out = {};
  for (const c of (Array.isArray(ledger) ? ledger : []).slice(-300)) {
    if (!c || !c.cli || !c.at) continue;
    if (!out[c.cli] || c.at >= out[c.cli].at) out[c.cli] = { at: c.at, stage: c.stage || null, outcome: c.outcome || null, settled: !!c.settled };
  }
  return out;
}

// Ce que le telephone a le droit de voir d'un pilote (pas de chemins de worktree, pas de prompts, pas de jetons).
function pilotFacts(p, now) {
  const s = p.state || {}, a = s.active;
  const lastTrace = a && Array.isArray(a.trace) ? a.trace.slice(-6).map((t) => ({ at: t.at, kind: t.kind, stage: t.stage, executor: t.executor || null, implementer: t.implementer || null })) : [];
  return {
    id: p.id, label: p.def.label || p.id, repoName: s.repoName || null, enabled: !!s.enabled, status: p.status(now), error: s.error ? clip(typeof s.error === 'string' ? s.error : s.error.message || JSON.stringify(s.error), 300) : null,
    nextAt: s.nextAt || null, inWindow: p.inWindow(now), dayPlan: !!p.planner(), pipeline: ['discover', 'plan-review', 'implement', ...(p.def.verify && p.def.verify.length ? ['verify'] : []), 'code-review', 'repair', 'done'],
    limits: { dailyCompletions: p.limits.dailyCompletions, repairs: p.limits.repairs, planRevisions: p.limits.planRevisions },
    today: { completed: p.todayCompleted(now), discoveries: p.todayDiscoveries(now) },
    qwen: p.def.qwen && p.def.qwen.enabled ? { maxFiles: p.def.qwen.maxFiles, maxBytes: p.def.qwen.maxBytes, maxRepairs: p.def.qwen.maxRepairs, maxResumes: p.def.qwen.maxResumes,
      microTasks: p.def.qwen.microTasks !== false, maxObjectiveChars: p.def.qwen.maxObjectiveChars, maxSourceFiles: p.def.qwen.maxSourceFiles, maxTestFiles: p.def.qwen.maxTestFiles } : null,
    active: a ? {
      stage: a.stage, waitingStage: a.waitingStage || null, parkReason: a.parkReason || null, startedAt: a.startedAt || null, creditHits: a.creditHits || 0,
      plan: a.plan ? { title: clip(a.plan.title, 200), objective: clip(a.plan.objective, 400), category: a.plan.category || null, severity: a.plan.severity || null } : null,
      repairs: a.repairs || 0, planRevisions: a.planRevisions || 0, implementer: a.implementer || null, currentProvider: a.currentProvider || null,
      verify: a.verify ? { running: !!a.verify.running, current: a.verify.current || null, results: (a.verify.results || []).map((r) => ({ name: r.name, ok: !!r.ok, ms: r.ms, timedOut: !!r.timedOut })) } : null,
      reviewVerdict: a.review ? firstLine(a.review) : null, trace: lastTrace,
    } : null,
    queue: (s.queue || []).slice(0, 10).map((x) => ({ title: clip(x.plan && x.plan.title, 160), category: x.plan && x.plan.category || null })),
    suspended: (s.suspended || []).map((e) => ({ decisionId: e.decisionId, category: e.request && e.request.category, task: clip(e.active && e.active.plan && e.active.plan.title, 160), answered: !!e.answer })),
    history: (s.history || []).slice(-400).map((h2) => ({ at: h2.at || null, outcome: h2.outcome, title: clip(h2.title, 160), category: h2.category || null, repairs: h2.repairs || 0, planRevisions: h2.planRevisions || 0,
      commit: h2.commit ? clip(h2.commit, 10) : null, verified: Array.isArray(h2.verified) ? h2.verified.map(String).slice(0, 8) : [] })),
    events: (s.events || []).slice(-80).map((e) => ({ at: e.at, kind: e.kind, msg: clip(e.msg, 240), stage: e.stage || null, cli: e.cli || null, taskId: e.taskId || null })),
    budget: p.budgetFacts ? p.budgetFacts(now) : null,
    // Derniere activite reelle de chaque IA : le registre d'appels (un appel = une etape confiee a Claude, Codex ou Qwen).
    lastCalls: lastCallsOf(s.budgetCalls),
  };
}

function readingView(r, now) {
  if (!r || r.error || !Array.isArray(r.windows)) return { ok: false, error: (r && r.error) || 'mesure indisponible' };
  return { ok: true, readAt: r.readAt || null, ageMin: r.readAt ? Math.round((now - r.readAt) / 60000) : null, source: clip(r.source, 120), reached: r.reached || null,
    windows: r.windows.map((w) => ({ name: w.name, usedPct: w.usedPct, resetsAt: w.resetsAt })) };
}

// Qwen tourne dans LM Studio (local). On interroge son API : modele charge ou non, contexte. Resultat garde 20 s.
let qwenCache = { at: 0, v: null };
async function probeQwen(now, baseUrl = 'http://127.0.0.1:1234', fetchFn = globalThis.fetch) {
  if (qwenCache.v && now - qwenCache.at < 20000) return qwenCache.v;
  let v;
  try {
    const res = await fetchFn(baseUrl + '/api/v0/models', { signal: AbortSignal.timeout(1500) });
    if (!res.ok) v = { reachable: false, error: 'LM Studio a repondu HTTP ' + res.status };
    else {
      const j = await res.json(), data = Array.isArray(j && j.data) ? j.data : [];
      const loaded = data.filter((m) => m.state === 'loaded').map((m) => ({ id: clip(m.id, 80), context: m.loaded_context_length || null }));
      v = { reachable: true, loaded, available: data.length };
    }
  } catch (e) { v = { reachable: false, error: /abort|timeout/i.test(String(e && e.name || e)) ? 'LM Studio ne repond pas (delai depasse)' : 'LM Studio injoignable' }; }
  v.probedAt = now;
  qwenCache = { at: now, v };
  return v;
}

async function buildHomeFacts({ pilots, repoRoot, now = Date.now(), readUsage = capacity.readAll, qwenProbe = probeQwen }) {
  const usage = (() => { try { return readUsage(repoRoot, {}, now); } catch (_) { return {}; } })();
  return {
    now,
    pilots: pilots.map((p) => { try { return pilotFacts(p, now); } catch (e) { return { id: p.id, label: p.def && p.def.label || p.id, factsError: clip(e && e.message, 160) }; } }),
    ai: { qwen: await qwenProbe(now), claude: readingView(usage.claude, now), codex: readingView(usage.codex, now) },
  };
}

module.exports = { buildHomeFacts, pilotFacts, probeQwen, readingView, _resetQwenCache: () => { qwenCache = { at: 0, v: null }; } };
