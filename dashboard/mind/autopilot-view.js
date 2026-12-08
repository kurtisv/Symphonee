'use strict';
// Faits pour la page Autopilotes du telephone (lecture seule). Tout est derive de l'etat REEL des pilotes (mind/autopilot.js) : aucun etat n'est invente,
// chaque explication correspond a une branche precise du code (status(), parkReason, limites du budget, plan de la journee, issues de complete()).
// Regles : une mission n'est « reussie » que si la boucle l'a terminee AVEC un commit ET un dernier verdict PASS de Codex ; une donnee non enregistree vaut null.
// Aucun chemin local, jeton ou cle ne part vers le telephone (safe() de mind-progress).
const { safe } = require('./mind-progress');

const ms = (t) => { const v = typeof t === 'number' ? t : Date.parse(t); return Number.isFinite(v) ? v : null; };

// ---- Issues d'une mission (valeurs de complete()) ------------------------------------------------------------------
const OUTCOMES = {
  completed: ['Terminée', 'ok'], 'no-task': ['Aucune mission justifiée', 'idle'], duplicate: ['Doublon ignoré', 'idle'], 'not-admissible': ['Refusée à l’admission', 'idle'],
  interrupted: ['Interrompue', 'wait'], 'plan-rejected': ['Plan refusé par Codex', 'err'], 'verify-failed': ['Tests en échec', 'err'], 'review-rejected': ['Code refusé par Codex', 'err'],
  'checks-failed': ['Vérifications en échec', 'err'], 'owner-refused': ['Refusée par vous', 'wait'], 'abandoned-by-owner': ['Abandonnée par vous', 'wait'], 'owner-no-progress': ['Sans suite après votre réponse', 'wait'],
  'deferred-conflict': ['Reportée (conflit)', 'wait'], 'environment-unavailable': ['Environnement indisponible', 'wait'], stalled: ['Bloquée sans progrès', 'err'], 'fixture-approved': ['Essai approuvé', 'idle'],
};
const outcomeView = (o) => { const x = OUTCOMES[o] || [String(o || 'Inconnue'), 'idle']; return { outcome: o || null, label: x[0], kind: x[1] }; };
const verdictOf = (text) => { const m = /VERDICT:\s*(PASS|FAIL)/i.exec(String(text || '')); return m ? m[1].toUpperCase() : null; };
// Le verdict FINAL est celui du dernier texte de relecture enregistre (reviewerEvidence) ; la liste des verdicts ne sert qu'a defaut.
const lastVerdict = (e) => {
  const r = Array.isArray(e.reviews) && e.reviews.length ? e.reviews[e.reviews.length - 1] : null;
  return verdictOf(e.reviewerEvidence) || (r && r.verdict) || null;
};
// Reussite VERIFIEE : terminee, avec un commit, et le dernier verdict de Codex est PASS. Une boucle terminee ne suffit pas.
const isVerifiedSuccess = (e) => !!e && e.outcome === 'completed' && !!e.commit && lastVerdict(e) === 'PASS';
const isRealMission = (e) => !!e && e.title !== '(discovery)' && !['no-task', 'duplicate', 'not-admissible', 'fixture-approved'].includes(e.outcome);

const IMPLEMENTER = { qwen: 'Qwen seul', 'qwen+claude-repair': 'Qwen puis réparation par Claude', 'claude-after-qwen': 'Claude (a repris la main après Qwen)', claude: 'Claude' };
const implementerLabel = (i) => (i ? IMPLEMENTER[i] || String(i) : null);
const tookOver = (e) => e.implementer === 'claude-after-qwen' || !!(e.qwen && Array.isArray(e.qwen.handoffs) && e.qwen.handoffs.length);

// ---- Raisons (traduites en clair) ----------------------------------------------------------------------------------
function qwenReason(r) {
  const t = String(r || '');
  if (/repeats the same actions|RUN repeated|No progress|same failure|No change|Turn limit/i.test(t)) return 'Qwen tournait en rond sans progresser';
  if (/unreachable/i.test(t)) return 'Le modèle local de Qwen était injoignable';
  if (/outside the protocol|empty answers/i.test(t)) return 'Qwen répondait hors protocole ou à vide';
  if (/stuck/i.test(t)) return 'Qwen s’est déclaré bloqué : ' + safe(t.replace(/^The model declared itself stuck:\s*:?\s*/i, ''), 160);
  return safe(t, 160);
}
const firstLine = (t, n = 200) => safe(String(t || '').split('\n').map((l) => l.replace(/[*`]+/g, '').replace(/^[#\s-]+/, '').trim()).find((l) => l && !/^VERDICT:/i.test(l)) || '', n);

// ---- Cycle de travail : 7 etapes REELLES ---------------------------------------------------------------------------
// state : done | active | pending | skipped (pas necessaire) | failed. Le passage par Claude est CONDITIONNEL : il n'apparait « utilise » que si la trace le montre.
function cycle(m, { live = false, now = Date.now() } = {}) {
  const trace = Array.isArray(m.trace) ? m.trace : [];
  const has = (fn) => trace.some(fn);
  const n = (fn) => trace.filter(fn).length;
  const disp = (stage, exec) => (t) => t.kind === 'dispatch' && t.stage === stage && (!exec || t.executor === exec);
  const stage = live ? (m.waitingStage || m.stage) : null;
  const usedQwen = has(disp('implement', 'qwen')) || has((t) => t.kind === 'qwen-run') || !!(m.qwen && m.qwen.calls);
  const claudeHelped = has(disp('coach')) || m.implementer === 'claude-after-qwen' || (usedQwen && has(disp('repair', 'claude')));
  const reviews = Array.isArray(m.reviews) ? m.reviews : [];
  const verifyN = n((t) => t.kind === 'verify'), corrN = n((t) => t.kind === 'correction');
  const closed = !live;
  const outcome = m.outcome || null;
  const ok = outcome === 'completed';
  const cur = (names) => live && names.includes(stage);
  const step = (id, label, state, detail) => ({ id, label, state, detail: detail || null });
  const planned = has(disp('discover')) || !!m.plan || closed;
  const steps = [];
  steps.push(step('select', 'Sélection de la mission', cur(['discover']) ? 'active' : planned ? 'done' : 'pending',
    has(disp('plan-review')) ? 'Plan relu par Codex' + (m.planRevisions ? ' (' + m.planRevisions + ' révision' + (m.planRevisions > 1 ? 's' : '') + ')' : '') : null));
  steps.push(step('implement', usedQwen ? 'Analyse et exécution par Qwen' : 'Exécution', cur(['implement']) ? 'active' : has(disp('implement')) ? 'done' : (closed ? 'skipped' : 'pending'),
    usedQwen ? (n((t) => t.kind === 'qwen-run') + ' passage(s) de Qwen') : (m.implementer === 'claude' ? 'Écrite par Claude (Qwen non utilisé)' : null)));
  steps.push(step('verify', 'Tests et corrections', cur(['verify', 'repair']) ? 'active' : verifyN ? (outcome === 'verify-failed' ? 'failed' : 'done') : (closed ? 'skipped' : 'pending'),
    verifyN ? (verifyN + ' passage(s) de tests · ' + corrN + ' correction(s) demandée(s)') : null));
  steps.push(step('claude', 'Assistance ou reprise par Claude', claudeHelped ? (cur(['coach']) ? 'active' : 'done') : (closed ? 'skipped' : 'pending'),
    claudeHelped ? (m.implementer === 'claude-after-qwen' ? 'Claude a repris la mission après Qwen' : 'Claude a conseillé ou corrigé') : 'Seulement si Qwen est bloqué : pas nécessaire pour l’instant'));
  steps.push(step('review', 'Revue par Codex', cur(['code-review', 'plan-review']) ? 'active' : reviews.length ? (lastVerdict(m) === 'PASS' ? 'done' : (live ? 'refused' : 'failed')) : (closed ? 'skipped' : 'pending'),
    reviews.length ? reviews.length + ' verdict(s) · dernier : ' + (lastVerdict(m) === 'PASS' ? 'validé' : lastVerdict(m) === 'FAIL' ? 'refusé' : 'inconnu') : null));
  const learned = typeof m.learned === 'number' ? m.learned : null;
  steps.push(step('learn', 'Apprentissages enregistrés dans Mind', learned ? 'done' : (closed ? 'skipped' : 'pending'), learned === null ? (closed ? 'Nombre non relevé' : null) : (learned + ' leçon(s) pendant la mission')));
  const verified = isVerifiedSuccess(m);
  steps.push(step('close', 'Clôture vérifiée', verified ? 'done' : closed ? (ok ? 'failed' : 'skipped') : 'pending',
    verified ? 'Terminée, commit présent, Codex a validé' : ok ? 'Terminée mais sans validation de Codex ou sans commit : non comptée comme réussie' : null));
  return steps;
}

// ---- Tentatives et escalade -----------------------------------------------------------------------------------------
function attempts(m, limits) {
  const trace = Array.isArray(m.trace) ? m.trace : [];
  const reviews = Array.isArray(m.reviews) ? m.reviews : [];
  const q = m.qwen || {};
  const handoffs = (Array.isArray(q.handoffs) ? q.handoffs : []).map((h) => ({ at: ms(h.at), stage: h.stage || null, reason: qwenReason(h.reason) }));
  const refused = reviews.filter((r) => r.verdict === 'FAIL');
  const reasons = [];
  handoffs.forEach((h) => reasons.push({ at: h.at, who: 'Qwen', text: h.reason }));
  refused.slice(-4).forEach((r) => reasons.push({ at: ms(r.at), who: 'Codex', text: firstLine(r.text) }));
  const lim = limits || {};
  const repairs = m.repairs || 0, revs = m.planRevisions || 0;
  return {
    qwenRuns: trace.filter((t) => t.kind === 'qwen-run').length, qwenStops: trace.filter((t) => t.kind === 'qwen-stopped').length,
    codexRefusals: refused.length, codexReviews: reviews.length,
    correctionsAsked: trace.filter((t) => t.kind === 'correction').length, correctionsDone: trace.filter((t) => t.kind === 'dispatch' && t.stage === 'repair').length,
    claudeTakeovers: handoffs.length || (m.implementer === 'claude-after-qwen' ? 1 : 0), coaching: trace.filter((t) => t.kind === 'dispatch' && t.stage === 'coach').length,
    repairs, repairsLimit: lim.repairs ?? null, planRevisions: revs, planRevisionsLimit: lim.planRevisions ?? null,
    reasons: reasons.sort((a, b) => (a.at || 0) - (b.at || 0)).slice(-8),
  };
}
// Strategie d'escalade PREVUE par le code (mind/autopilot.js) avec les compteurs reels de la mission.
function escalation(a, qwenOn) {
  const out = [];
  if (a.repairsLimit != null) out.push('Réparations : ' + a.repairs + ' sur ' + a.repairsLimit + '. Au-delà, la mission est clôturée « refusée » (tests en échec ou code refusé par Codex), sans relance automatique.');
  if (a.planRevisionsLimit != null) out.push('Révisions du plan : ' + a.planRevisions + ' sur ' + a.planRevisionsLimit + '. Au-delà, le plan est refusé et la mission s’arrête.');
  if (qwenOn) out.push('Si Qwen se bloque ou tourne en rond, Claude reprend la main (« repris par Claude ») : c’est le seul passage obligatoire par Claude.');
  out.push('Si Codex refuse deux fois pour la même raison, Claude est chargé d’enseigner la correction avant la tentative suivante.');
  out.push('Si une décision de votre part est nécessaire, la mission est mise de côté jusqu’à votre réponse, puis reprise.');
  return out;
}

// ---- Etat en clair : une branche du code = une explication ------------------------------------------------------------
const fr1 = (n) => String(Math.round((Number(n) || 0) * 10) / 10).replace('.', ',');

function explain({ snap, state, dayPlan, decisionsOpen, now }) {
  const a = state.active, status = snap.status, nextAt = ms(state.nextAt), inFuture = nextAt && nextAt > now ? nextAt : null;
  const budget = snap.budget || {}, lim = snap.limits || {};
  const base = { code: status, kind: 'idle', label: 'Indisponible', reason: '', consequence: '', autoResume: null, resumeAt: null, needsHuman: false, cause: null };
  const E = (o) => Object.assign({}, base, o);
  if (!state.enabled) {
    if (a && !a.waitingStage) return E({ code: 'interrupted', kind: 'wait', label: 'Interrompu', cause: 'stopped', reason: 'Le pilote a été arrêté pendant une mission : son travail est gardé tel quel.', consequence: 'Rien ne tourne tant qu’il n’est pas repris.', autoResume: false, needsHuman: true });
    if (state.error) return E({ code: 'error', kind: 'err', label: 'Problème technique', cause: 'technical', reason: 'Le pilote s’est arrêté sur une erreur : ' + safe(typeof state.error === 'string' ? state.error : state.error.message || '', 200), consequence: 'Aucune mission ne démarre.', autoResume: false, needsHuman: true });
    return E({ code: 'disabled', kind: 'idle', label: 'Désactivé', cause: 'disabled', reason: 'Le pilote est désactivé.', consequence: 'Il ne cherche et ne démarre aucune mission.', autoResume: false });
  }
  if (a && !a.waitingStage) return E({ code: 'running', kind: 'ok', label: 'Au travail', cause: 'running', reason: 'Une mission est en cours.', consequence: 'Rien à faire de votre part.', autoResume: null });
  if (a) {
    const wait = ms(state.nextAt);
    switch (a.parkReason) {
      case 'credit': return E({ code: 'quota', kind: 'wait', label: 'Quota ou crédit d’un agent épuisé', cause: 'credit', reason: 'Un agent (Claude ou Codex) a signalé que son quota ou son crédit est atteint pendant cette mission.', consequence: 'La mission est mise en pause, rien n’est perdu.', autoResume: true, resumeAt: inFuture });
      case 'quota': return E({ code: 'quota', kind: 'wait', label: 'Plafond d’appels ou de jetons du jour', cause: 'budget', reason: 'Le pilote a atteint sa limite du jour (' + (budget.calls != null ? budget.calls + ' appels sur ' + lim.dailyCalls : 'appels') + ', jetons : ' + (budget.chargedTokens != null ? budget.chargedTokens.toLocaleString('fr-CA') : '?') + ').', consequence: 'La mission attend le prochain jour de budget.', autoResume: true, resumeAt: inFuture });
      case 'window': {
        if (dayPlan && dayPlan.enabled && snap.dayPlan) {
          const p = dayPlan.pace || {};
          if (p.known && p.ok === false && p.hardStop) return E({ code: 'waiting', kind: 'wait', label: 'Limite de la semaine atteinte', cause: 'week', reason: 'La limite Claude sur 7 jours a atteint son plafond (' + fr1(p.usedPct) + ' % utilisés, plafond ' + fr1(p.ceiling) + ' %, ' + dayPlan.reservePct + ' % gardés pour vous).', consequence: 'Les pilotes attendent la remise à zéro de la semaine.', autoResume: true, resumeAt: inFuture });
          if (p.known && p.ok === false) return E({ code: 'waiting', kind: 'wait', label: 'Plan de la journée : allocation atteinte', cause: 'schedule', reason: 'Votre propre usage de Claude a déjà consommé l’allocation du jour (' + fr1(p.usedToday) + ' % utilisés pour ' + fr1(p.allowedToday) + ' % autorisés), en gardant ' + dayPlan.reservePct + ' % de la limite 7 jours pour vous.', consequence: 'Le pilote attend sans consommer.', autoResume: true, resumeAt: inFuture });
          if (dayPlan.hoursOpenNow === false) return E({ code: 'waiting', kind: 'wait', label: 'Horaire non autorisé', cause: 'hours', reason: 'Plage réservée à votre usage (' + (dayPlan.quiet || []).map((q) => q.start + '–' + q.end).join(', ') + ').', consequence: 'Le pilote ne travaille pas pendant ces heures.', autoResume: true, resumeAt: ms(dayPlan.nextHoursOpen) || inFuture });
        }
        return E({ code: 'waiting', kind: 'wait', label: 'Horaire non autorisé', cause: 'hours', reason: 'Hors de sa fenêtre de travail' + (snap.schedule ? ' (' + snap.schedule.start + '–' + snap.schedule.end + ')' : '') + '.', consequence: 'La mission reprend à l’ouverture de la fenêtre.', autoResume: true, resumeAt: inFuture });
      }
      case 'owner': return E({ code: 'waiting', kind: 'wait', label: 'Autorisation humaine nécessaire', cause: 'owner', reason: 'Une mission attend votre réponse' + (decisionsOpen ? ' (' + decisionsOpen + ' demande(s) ouverte(s))' : '') + '.', consequence: 'Elle ne reprendra pas sans votre réponse ; une fois répondu, elle reprend seule.', autoResume: false, needsHuman: true });
      case 'restart': return E({ code: 'waiting', kind: 'wait', label: 'Reprise après redémarrage', cause: 'restart', reason: 'Symphonee a redémarré pendant la mission : elle repart de son état gardé.', consequence: 'Reprise automatique dès que le budget et l’horaire le permettent.', autoResume: true, resumeAt: inFuture });
      case 'qwen-paused': return E({ code: 'waiting', kind: 'wait', label: 'Qwen en pause', cause: 'qwen', reason: 'Le modèle local de Qwen est en pause ou injoignable.', consequence: 'La mission attend, sans appeler un agent payant à sa place.', autoResume: true, resumeAt: inFuture });
      case 'environment': return E({ code: 'waiting', kind: 'err', label: 'Problème technique (environnement)', cause: 'technical', reason: 'L’environnement de test est indisponible.', consequence: 'La mission attend que l’environnement revienne.', autoResume: true, resumeAt: inFuture });
      default: return E({ code: status, kind: 'wait', label: 'En attente', cause: 'unknown', reason: 'Mission en attente (' + safe(a.parkReason || 'motif non précisé', 40) + ').', consequence: '', autoResume: null, resumeAt: wait && wait > now ? wait : null });
    }
  }
  // Aucune mission active.
  const history = Array.isArray(state.history) ? state.history : [];
  const lastEvt = (state.events || []).slice(-8).reverse().find((e) => e.kind === 'schedule');
  const pace = dayPlan && dayPlan.pace;
  if (snap.status === 'quota') {
    if (snap.today && lim.dailyDiscoveries && snap.today.discoveries >= lim.dailyDiscoveries) return E({ code: 'quota', kind: 'wait', label: 'Plafond de recherches du jour', cause: 'budget', reason: snap.today.discoveries + ' recherches aujourd’hui sur ' + lim.dailyDiscoveries + ' : plafond de sécurité du pilote.', consequence: 'Pas de nouvelle mission avant demain.', autoResume: true, resumeAt: inFuture });
    if (snap.today && lim.dailyCompletions && snap.today.completed >= lim.dailyCompletions) return E({ code: 'quota', kind: 'wait', label: 'Plafond de sécurité atteint', cause: 'budget', reason: snap.today.completed + ' missions terminées aujourd’hui (plafond de sécurité : ' + lim.dailyCompletions + '). Ce n’est pas un objectif à atteindre.', consequence: 'Pas de nouvelle mission avant demain.', autoResume: true, resumeAt: inFuture });
    return E({ code: 'quota', kind: 'wait', label: 'Plafond d’appels ou de jetons du jour', cause: 'budget', reason: 'Budget du jour atteint (' + (budget.calls != null ? budget.calls + ' appels sur ' + lim.dailyCalls : '?') + ').', consequence: 'Pas de nouvelle mission avant le prochain jour de budget.', autoResume: true, resumeAt: inFuture });
  }
  if (inFuture) {
    if (dayPlan && dayPlan.enabled && snap.dayPlan && pace && pace.known && pace.ok === false && pace.hardStop) return E({ code: 'waiting', kind: 'wait', label: 'Limite de la semaine atteinte', cause: 'week', reason: 'La limite Claude sur 7 jours a atteint son plafond (' + fr1(pace.usedPct) + ' % utilisés, plafond ' + fr1(pace.ceiling) + ' %).', consequence: 'Les pilotes attendent la remise à zéro de la semaine.', autoResume: true, resumeAt: inFuture });
    if (dayPlan && dayPlan.enabled && snap.dayPlan && pace && pace.known && pace.ok === false && lastEvt && /no slot/i.test(lastEvt.msg || ''))
      return E({ code: 'waiting', kind: 'wait', label: 'Plan de la journée : allocation atteinte', cause: 'schedule', reason: 'Le plan de la journée n’accorde pas de créneau : ' + fr1(pace.usedToday) + ' % de Claude utilisés aujourd’hui pour ' + fr1(pace.allowedToday) + ' % autorisés.', consequence: 'Le pilote attend sans consommer.', autoResume: true, resumeAt: inFuture });
    if (snap.schedule && snap.inWindow === false) return E({ code: 'waiting', kind: 'wait', label: 'Horaire non autorisé', cause: 'hours', reason: 'Hors de sa fenêtre de travail (' + snap.schedule.start + '–' + snap.schedule.end + ').', consequence: 'Il cherchera une mission à l’ouverture de la fenêtre.', autoResume: true, resumeAt: inFuture });
    const lastReal = [...history].reverse().find((h) => h.title === '(discovery)');
    if (lastReal && lastReal.outcome === 'no-task' && !(state.queue || []).length) return E({ code: 'waiting', kind: 'idle', label: 'Aucune mission disponible', cause: 'no-task', reason: 'La dernière recherche n’a trouvé aucune mission justifiée et la file est vide.', consequence: 'Il cherchera de nouveau plus tard.', autoResume: true, resumeAt: inFuture });
    return E({ code: 'waiting', kind: 'idle', label: 'Entre deux missions', cause: 'cooldown', reason: 'Délai prévu avant la prochaine recherche.', consequence: 'Reprise automatique.', autoResume: true, resumeAt: inFuture });
  }
  if (snap.schedule && snap.inWindow === false) return E({ code: 'waiting', kind: 'wait', label: 'Horaire non autorisé', cause: 'hours', reason: 'Hors de sa fenêtre de travail (' + snap.schedule.start + '–' + snap.schedule.end + ').', consequence: 'Il cherchera à l’ouverture.', autoResume: true });
  return E({ code: 'active', kind: 'ok', label: 'Prêt', cause: 'ready', reason: 'Prêt à chercher ou à reprendre une mission au prochain passage.', consequence: '', autoResume: true });
}

// ---- Mission active -----------------------------------------------------------------------------------------------
function activeMission({ state, snap, now, lessons, qwenOn }) {
  const a = state.active; if (!a) return null;
  const trace = Array.isArray(a.trace) ? a.trace : [];
  const start = ms(a.startedAt) || ms(trace[0] && trace[0].at);
  const plan = a.plan || {};
  const stageNow = a.waitingStage ? a.waitingStage : a.stage;
  const lastTrace = trace.slice(-1)[0];
  const learned = learnedCount(lessons, state.id || snap.pilot, start, now);
  const m = { ...a, learned, title: plan.title };
  const att = attempts({ ...a, outcome: null }, snap.limits);
  const reviews = Array.isArray(a.reviews) ? a.reviews : [];
  const results = [];
  if (a.verify && Array.isArray(a.verify.results) && a.verify.results.length) results.push('Tests : ' + a.verify.results.map((r) => r.name + (r.ok ? ' ✓' : ' ✗')).join(', '));
  if (reviews.length) results.push('Codex : ' + reviews.map((r) => (r.verdict === 'PASS' ? 'validé' : 'refusé')).join(' → '));
  if (a.repairs) results.push(a.repairs + ' réparation(s) effectuée(s)');
  let next = null;
  if (a.waitingStage) next = 'Reprendre l’étape « ' + stageLabel(a.waitingStage) + ' » quand l’attente se termine.';
  else if (stageNow) next = 'Étape en cours : ' + stageLabel(stageNow) + (a.currentProvider ? ' (par ' + a.currentProvider + ')' : '') + '.';
  return {
    title: safe(plan.title, 200), objective: safe(plan.objective || plan.title, 500), category: plan.category || null, project: snap.repoName || null,
    agent: a.currentProvider || (a.implementer === 'qwen' ? 'qwen' : null), implementer: implementerLabel(a.implementer),
    startedAt: start, durationMs: start ? Math.max(0, now - start) : null, stage: stageNow || null, stageLabel: stageLabel(stageNow), parked: !!a.waitingStage,
    lastEventAt: lastTrace ? ms(lastTrace.at) : null, attempts: att, results, next, cycle: cycle({ ...m, reviews, outcome: null }, { live: true, now }),
    escalation: escalation(att, qwenOn),
  };
}
const STAGE_LABELS = { discover: 'sélection de la mission', 'plan-review': 'revue du plan par Codex', implement: 'exécution', verify: 'tests', 'code-review': 'revue du code par Codex', repair: 'correction', coach: 'aide de Claude', 'budget-wait': 'attente', done: 'terminée' };
const stageLabel = (s) => STAGE_LABELS[s] || (s ? String(s) : null);

function learnedCount(lessons, pilot, start, end) {
  if (!Array.isArray(lessons) || !start) return null;
  return lessons.filter((l) => String(l.scope || '').startsWith(pilot + '@') && ms(l.firstAt) >= start && ms(l.firstAt) <= (end || Date.now())).length;
}

// ---- Historique -----------------------------------------------------------------------------------------------------
function missionRow(e, pilot, { lessons, limits, qwenOn }) {
  const trace = Array.isArray(e.trace) ? e.trace : [];
  const start = ms(trace[0] && trace[0].at), end = ms(e.at);
  const o = outcomeView(e.outcome), v = lastVerdict(e), verified = isVerifiedSuccess(e);
  const learned = learnedCount(lessons, pilot, start, end);
  const proof = e.proofRun || null;
  const evPaths = (Array.isArray(e.evidence) ? e.evidence : []).map((x) => (/^([\w./@\\-]+\.[A-Za-z]{1,5})(?::\d+)?/.exec(String(x)) || [])[1]).filter(Boolean);
  const att = attempts(e, limits);
  let final = o.label, kind = o.kind;
  if (e.outcome === 'completed') { final = verified ? 'Réussie et vérifiée' : 'Terminée, non vérifiée'; kind = verified ? 'ok' : 'wait'; }
  const why = e.outcome === 'completed' ? (verified ? null : (!e.commit ? 'Aucun commit enregistré.' : v === 'FAIL' ? 'Le dernier verdict de Codex est un refus.' : 'Aucun verdict de Codex enregistré.'))
    : (att.reasons.length ? att.reasons[att.reasons.length - 1].text : (e.error ? safe(typeof e.error === 'string' ? e.error : e.error.message, 200) : firstLine(e.reviewerEvidence)));
  return {
    pilot, key: e.key || null, at: end, startedAt: start, durationMs: start && end ? Math.max(0, end - start) : null,
    title: safe(e.title, 200), objective: safe(e.objective, 500), category: e.category || null, severity: e.severity || null,
    outcome: o.outcome, outcomeLabel: o.label, final, kind, verified, takenOver: tookOver(e), implementer: implementerLabel(e.implementer),
    attempts: att, codex: { verdicts: (e.reviews || []).map((r) => r.verdict || null), last: v }, why: why || null,
    tests: { names: Array.isArray(e.verified) ? e.verified : [], proofFiles: proof && Array.isArray(proof.files) ? proof.files.map((f) => safe(f, 120)) : [], failsBefore: proof ? !!proof.failsBefore : null, passesAfter: proof ? !!proof.passesAfter : null, proofOk: proof ? !!proof.ok : null },
    filesCited: [...new Set(evPaths)].slice(0, 8).map((f) => safe(f, 120)), commit: e.commit ? String(e.commit).slice(0, 7) : null,
    learned, cycle: cycle({ ...e, learned }, { live: false }), escalation: null,
  };
}
function missions({ pilots, lessons, filter = {} }) {
  const rows = [];
  for (const p of pilots) {
    const hist = Array.isArray(p.state.history) ? p.state.history : [];
    for (const e of hist) { if (!e || e.title === '(discovery)') continue; rows.push(missionRow(e, p.id, { lessons, limits: p.snap.limits, qwenOn: p.qwenOn })); }
  }
  rows.sort((a, b) => (b.at || 0) - (a.at || 0));
  const f = filter || {};
  const keep = rows.filter((r) => (!f.pilot || r.pilot === f.pilot) && (!f.kind || (f.kind === 'verified' ? r.verified : f.kind === 'taken' ? r.takenOver : f.kind === 'failed' ? ['err'].includes(r.kind) : f.kind === 'suspended' ? ['wait'].includes(r.kind) && r.outcome !== 'completed' : true)));
  const limit = Math.max(1, Math.min(parseInt(f.limit, 10) || 15, 40)), offset = Math.max(0, parseInt(f.offset, 10) || 0);
  const count = (fn) => rows.filter(fn).length;
  return { total: rows.length, matched: keep.length, offset, items: keep.slice(offset, offset + limit),
    counts: { verified: count((r) => r.verified), failed: count((r) => r.kind === 'err'), suspended: count((r) => r.kind === 'wait' && r.outcome !== 'completed'), taken: count((r) => r.takenOver), notVerified: count((r) => r.outcome === 'completed' && !r.verified) } };
}

// ---- Statistiques -----------------------------------------------------------------------------------------------------
function stats({ pilots, decisions, now }) {
  const all = [];
  for (const p of pilots) for (const e of (Array.isArray(p.state.history) ? p.state.history : [])) if (e.title !== '(discovery)') all.push({ ...e, _p: p.id, _t: ms(e.at) });
  const real = all.filter(isRealMission);
  const period = (days) => { const since = days ? now - days * 86400000 : 0; return real.filter((e) => (e._t || 0) >= since); };
  const mk = (list) => {
    const closed = list.filter((e) => e.outcome !== 'interrupted');
    const verified = list.filter(isVerifiedSuccess);
    const loopDone = list.filter((e) => e.outcome === 'completed');
    const qwenMissions = list.filter((e) => e.qwen);
    const items = (decisions && Array.isArray(decisions.items)) ? decisions.items : [];
    return {
      missions: list.length, closed: closed.length, loopCompleted: loopDone.length, verified: verified.length, notVerified: loopDone.length - verified.length,
      successRate: closed.length ? Math.round((verified.length / closed.length) * 1000) / 10 : null,
      failed: list.filter((e) => OUTCOMES[e.outcome] && OUTCOMES[e.outcome][1] === 'err').length, interrupted: list.filter((e) => e.outcome === 'interrupted').length,
      claudeTakeovers: list.filter(tookOver).length, claudeWrote: list.filter((e) => e.implementer === 'claude' || e.implementer === 'claude-after-qwen').length,
      qwenMissions: qwenMissions.length, qwenAutonomous: qwenMissions.filter((e) => (e.implementer === 'qwen') && isVerifiedSuccess(e)).length,
      ownerRequests: list.reduce((s, e) => s + (Array.isArray(e.trace) ? e.trace.filter((t) => t.kind === 'owner').length : 0), 0),
      humanAnswers: items.filter((d) => d.answer && d.answer.by && d.answer.by !== 'executor' && d.answer.by !== 'auto').length,
    };
  };
  const day = (e) => new Date(e._t).toISOString().slice(0, 10);
  const byDay = {}; real.filter(isVerifiedSuccess).forEach((e) => { if (e._t) byDay[day(e)] = (byDay[day(e)] || 0) + 1; });
  return {
    now, periods: { d7: mk(period(7)), d30: mk(period(30)), all: mk(period(0)) },
    verifiedByDay: Object.entries(byDay).sort((a, b) => (a[0] < b[0] ? -1 : 1)).slice(-30).map(([d, n]) => ({ day: d, n })),
    note: 'Une mission compte comme réussie seulement si la boucle l’a terminée avec un commit ET un dernier verdict PASS de Codex. Les plafonds du jour (par exemple 50 missions) sont des limites de sécurité, jamais un objectif.',
  };
}

// ---- Vue d'ensemble : un pilote ---------------------------------------------------------------------------------------
function pilotView({ pilot, decisions, dayPlan, lessons, now }) {
  const { state, snap } = pilot;
  const open = (decisions && Array.isArray(decisions.items) ? decisions.items : []).filter((d) => d.pilot === pilot.id && (d.status === 'waiting' || d.status === 'conflict')).length;
  const st = explain({ snap, state: { ...state, id: pilot.id }, dayPlan, decisionsOpen: open, now });
  const act = activeMission({ state: { ...state, id: pilot.id }, snap, now, lessons, qwenOn: pilot.qwenOn });
  const queue = Array.isArray(state.queue) ? state.queue : [];
  const group = st.kind === 'err' || st.cause === 'technical' || st.cause === 'error' ? 'blocked' : !state.enabled ? (st.code === 'interrupted' ? 'suspended' : 'disabled') : st.code === 'running' ? 'active' : st.needsHuman ? 'suspended' : 'waiting';
  return {
    id: pilot.id, label: snap.label || pilot.id, project: snap.repoName || null, profile: snap.profileLabel || null, enabled: !!state.enabled, group, state: st,
    window: snap.schedule && !snap.dayPlan ? { start: snap.schedule.start, end: snap.schedule.end, open: !!snap.inWindow } : null, // le planificateur de journee REMPLACE la fenetre fixe : ne pas l'afficher
    plan: snap.dayPlan ? { slotOpen: !!snap.inWindow } : null, qwen: !!pilot.qwenOn,
    today: snap.today || null, limits: snap.limits || null, nextAt: ms(state.nextAt),
    queue: queue.slice(0, 5).map((q) => ({ title: safe(q.plan && q.plan.title || q.title, 160), category: (q.plan && q.plan.category) || q.category || null })), queueSize: queue.length,
    active: act, openDecisions: open,
    controls: { supported: ['Démarrer maintenant (run-now)', 'Arrêter (stop)', 'Reprendre (resume)', 'Modifier la configuration'], phone: false,
      why: 'Le serveur sait démarrer, arrêter et reprendre un pilote, mais ces commandes sont réservées au PC : le téléphone ne peut qu’observer et répondre aux décisions, afin qu’aucune mission ne puisse être lancée ou coupée à distance sans votre présence.' },
  };
}

function overview({ pilots, decisions, dayPlan, lessons, now = Date.now() }) {
  const views = pilots.map((p) => { try { return pilotView({ pilot: p, decisions, dayPlan, lessons, now }); } catch (e) { return { id: p.id, label: p.id, error: safe(e && e.message, 160), group: 'blocked', state: { label: 'Indisponible', kind: 'err', reason: safe(e && e.message, 160), consequence: '', autoResume: null, resumeAt: null } }; } });
  const count = (g) => views.filter((v) => v.group === g).length;
  return { now, pilots: views, counts: { active: count('active'), waiting: count('waiting'), suspended: count('suspended'), blocked: count('blocked'), disabled: count('disabled') },
    dayPlan: dayPlan ? { enabled: !!dayPlan.enabled, reservePct: dayPlan.reservePct, quiet: dayPlan.quiet, pace: dayPlan.pace || null, hoursOpenNow: dayPlan.hoursOpenNow, owner: dayPlan.owner || null,
      share: dayPlan.share !== false, slot: dayPlan.slot || null, slotOwner: dayPlan.slotOwner || null } : null };
}

// ---- Decisions : risque, politique du systeme, consequences ------------------------------------------------------------
const RISK = {
  'delete-data': ['high', 'Élevé'], secrets: ['high', 'Élevé'], 'bypass-checks': ['high', 'Élevé'], deploy: ['high', 'Élevé'], 'external-service': ['high', 'Élevé'], pleinsens: ['high', 'Élevé'],
  'protected-zone': ['medium', 'Moyen'], product: ['medium', 'Moyen'], other: ['medium', 'Moyen'], dependency: ['low', 'Faible'], config: ['low', 'Faible'], 'test-infra': ['low', 'Faible'], 'scope-change': ['low', 'Faible'],
};
const AUTO = new Set(['dependency', 'config', 'test-infra', 'scope-change']);
function decisionInfo(d, policies) {
  const r = RISK[d.category] || ['medium', 'Moyen'];
  const pol = policies && policies[d.category];
  return {
    risk: r[0], riskLabel: r[1],
    policy: AUTO.has(d.category) ? (pol === 'auto' ? 'Cette catégorie est réglée automatiquement par le pilote quand la demande est sans risque ; elle vous est posée parce qu’un mot sensible a été détecté.' : 'Cette catégorie peut être automatique, mais elle est réglée sur « demander ».') : 'Cette catégorie est toujours posée au propriétaire : le système ne la règle jamais seul.',
    recommendation: r[0] === 'high' ? 'Prudence : refusez si vous avez un doute. Refuser laisse la mission bloquée, sans rien modifier ni perdre.' : r[0] === 'medium' ? 'Décision de fond : lisez la question. En cas de doute, refuser laisse la mission bloquée sans conséquence irréversible.' : 'Risque contenu : l’effet reste dans la copie de travail de la mission, où chaque vérification s’applique encore.',
    ifAccepted: safe(d.consequences, 400) || null, ifRefused: 'La mission reste bloquée ou est abandonnée (« refusée par vous ») : rien n’est modifié dans le dépôt.',
    confirm: r[0] === 'high',
  };
}

module.exports = { overview, pilotView, missions, stats, explain, cycle, attempts, escalation, decisionInfo, missionRow, outcomeView, isVerifiedSuccess, lastVerdict, qwenReason, stageLabel, OUTCOMES };
