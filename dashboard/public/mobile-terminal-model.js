// Symphonee Mobile : modele de la page Terminal. Fonctions pures (aucun DOM, aucun reseau) : des donnees reelles du PC entrent, un modele d'affichage sort.
// REGLES : jamais de faux agent, de fausse connexion, de faux message. Un agent n'est lie qu'a ce que le PC declare (terminal ou l'IA est detectee,
// taches reelles de l'autopilote). La sortie brute d'un terminal n'est JAMAIS decoupee en « messages d'agent » : elle reste dans le mode Console.
// Le meme fichier s'execute dans le navigateur (window.SymTerm) et dans Node (tests).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(); else root.SymTerm = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var AGENTS = [
    { id: 'claude', name: 'Claude', role: 'Assistance, reprise et enseignement' },
    { id: 'qwen', name: 'Qwen', role: 'Exécution locale' },
    { id: 'codex', name: 'Codex', role: 'Revue et validation technique' }
  ];
  var TASK_STATE = { queued: ['wait', 'En attente'], pending: ['wait', 'En attente'], running: ['info', 'En cours'], completed: ['ok', 'Terminée'], failed: ['err', 'Échec'], error: ['err', 'Échec'], cancelled: ['idle', 'Annulée'], canceled: ['idle', 'Annulée'] };
  var OUTCOME = { auto: ['ok', 'Envoyée'], approved: ['ok', 'Envoyée après accord'], denied: ['err', 'Refusée sur le PC'], timeout: ['wait', 'Accord non donné (délai dépassé)'], failed: ['err', 'Échec de l’envoi'] };

  function arr(x) { return Array.isArray(x) ? x : []; }
  function has(v) { return v !== undefined && v !== null && v !== ''; }
  function clip(s, n) { s = String(s == null ? '' : s); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
  function pad(n) { return String(n).padStart(2, '0'); }
  function hm(ts) { var d = new Date(ts); return isNaN(d) ? '' : d.getHours() + ' h ' + pad(d.getMinutes()); }
  function dayHm(ts, now) {
    var d = new Date(ts); if (isNaN(d)) return '';
    var a = new Date(now), same = d.getFullYear() === a.getFullYear() && d.getMonth() === a.getMonth() && d.getDate() === a.getDate();
    if (same) return hm(ts);
    var months = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
    return d.getDate() + ' ' + months[d.getMonth()] + ' ' + hm(ts);
  }
  function dur(ms) { if (!(ms >= 0)) return null; if (ms < 60000) return Math.max(1, Math.round(ms / 1000)) + ' s'; var m = Math.round(ms / 60000); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + pad(m % 60); }
  function size(n) { return n < 1024 ? n + ' o' : n < 1048576 ? Math.round(n / 1024) + ' Ko' : (n / 1048576).toFixed(1) + ' Mo'; }
  // Un chemin absolu de l'ordinateur revele le nom d'utilisateur et n'apporte rien : masque dans tout texte d'echange affiche.
  function scrub(s) { return String(s == null ? '' : s).replace(/[A-Za-z]:[\\/](?:[^\\/\s)"'<>|]+(?: [^\\/\s)"'<>|]+)?[\\/])*[^\\/\s)"'<>|]*/g, '[chemin local]'); }
  // Un secret colle dans une instruction (cle d'API, mot de passe) ne doit jamais etre RE-affiche : masque aussi cote telephone (le serveur le fait deja).
  var MASK = '[secret masqué]';
  var SECRET_PATTERNS = [
    /\b(?:AIza|AQ\.|sk-|sk_live_|pk_live_|ghp_|gho_|ghs_|github_pat_|xox[abprs]-|glpat-|ya29\.|AKIA|ASIA)[A-Za-z0-9_\-.]{10,}/g,
    /\b(?:Bearer|Basic)\s+[A-Za-z0-9\-._~+/]{12,}=*/gi,
    /\b(?:api[_-]?key|apikey|token|secret|passwd|password|mot de passe|cl[eé])\s*[:=]\s*(?!\[secret masqué\])\S{6,}/gi,
    /\b(?![0-9a-f]{32,}\b)(?=[A-Za-z0-9_-]*[A-Za-z])(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{32,}\b/g
  ];
  function redact(s) { var t = String(s == null ? '' : s); SECRET_PATTERNS.forEach(function (re) { t = t.replace(re, MASK); }); return t; }
  // La sortie d'un terminal contient des sequences ANSI : version lisible pour la copie.
  function plain(s) { return String(s == null ? '' : s).replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '').replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, '').replace(/\r\n/g, '\n').replace(/\r/g, ''); }

  // ---------- agents <-> sessions reelles ----------
  function agentOfCli(cli) {
    var n = String(cli || '').toLowerCase();
    if (/claude/.test(n)) return 'claude';
    if (/codex|gpt/.test(n)) return 'codex';
    if (/qwen|ollama|lmstudio|local/.test(n)) return 'qwen';
    return null;
  }
  function agentName(id) { var a = AGENTS.filter(function (x) { return x.id === id; })[0]; return a ? a.name : null; }
  // Etiquette d'un terminal : l'IA que le PC y a DETECTEE, sinon « Shell ». Une IA hors des trois agents garde son nom reel.
  function badgeOf(session) {
    var ai = session && session.ai && session.ai.launched ? session.ai : null;
    if (!ai) return { agent: null, label: 'Shell' };
    var id = agentOfCli(ai.cli);
    return id ? { agent: id, label: agentName(id) } : { agent: null, label: String(ai.cli) };
  }
  function associate(sessions, tasks) {
    var out = { claude: { terminals: [], tasks: 0 }, qwen: { terminals: [], tasks: 0 }, codex: { terminals: [], tasks: 0 }, unassigned: [] };
    arr(sessions).forEach(function (s) { var b = badgeOf(s); if (b.agent) out[b.agent].terminals.push(s.id); else out.unassigned.push(s.id); });
    arr(tasks).forEach(function (t) { var a = agentOfCli(t.cli); if (a) out[a].tasks++; });
    return out;
  }
  // Terminal a ouvrir quand on choisit un onglet : le courant s'il appartient deja a l'agent, sinon le premier terminal de l'agent ; null s'il n'y en a pas.
  function pickTerminal(agent, assoc, current) {
    var list = assoc && assoc[agent] ? assoc[agent].terminals : [];
    if (current && list.indexOf(current) >= 0) return current;
    return list[0] || null;
  }

  // ---------- contexte de travail ----------
  function lastTaskOf(tasks, agent) { return arr(tasks).filter(function (t) { return agentOfCli(t.cli) === agent; }).sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); })[0] || null; }
  function context(inp) {
    var now = inp.now, agent = inp.agent, s = inp.session, rows = [];
    var proj = s && s.project ? s.project : (inp.mission && inp.mission.project) || null;
    rows.push({ id: 'project', label: 'Projet actif', value: proj || 'Indisponible' });
    var model = null, note = null;
    if (agent === 'qwen') { var q = inp.facts && inp.facts.ai && inp.facts.ai.qwen; model = q && q.reachable && q.loaded && q.loaded[0] ? q.loaded[0].id : null; if (!model) note = q && !q.reachable ? 'LM Studio injoignable' : q ? 'aucun modèle chargé' : null; }
    else { var lt = lastTaskOf(inp.tasks, agent); model = lt && lt.model ? lt.model + ' (dernière tâche de l’autopilote)' : null; if (!model && s && badgeOf(s).agent === agent) note = 'non exposé par la session interactive'; }
    rows.push({ id: 'model', label: 'Modèle', value: model || ('Indisponible' + (note ? ' : ' + note : '')) });
    var ws = inp.ws, sessionUp = !!s;
    var conn = !sessionUp ? { kind: 'err', text: 'Terminal arrêté ou introuvable' } : ws === 'live' ? { kind: 'ok', text: 'En direct' } : ws === 'reconnecting' ? { kind: 'wait', text: 'Reconnexion…' } : ws === 'connecting' ? { kind: 'idle', text: 'Connexion…' } : { kind: 'err', text: 'Déconnecté' };
    rows.push({ id: 'connection', label: 'Connexion', value: conn.text, kind: conn.kind });
    var m = inp.mission;
    rows.push({ id: 'mission', label: 'Mission', value: m ? m.project + ' : ' + clip(m.title || m.objective || '', 90) + ' (' + m.stageLabel + ')' : (s && badgeOf(s).agent === agent ? 'Session interactive (aucune mission de l’autopilote)' : 'Aucune mission en cours') });
    var started = m && m.since ? { t: m.since, what: 'Mission commencée' } : s && s.startedAt ? { t: s.startedAt, what: 'Terminal démarré' } : null;
    rows.push({ id: 'started', label: 'Début', value: started ? started.what + ' à ' + dayHm(started.t, now) : 'Indisponible' });
    rows.push({ id: 'last', label: 'Dernière activité', value: s && s.lastOutputAt ? dayHm(s.lastOutputAt, now) + ' (dernière sortie)' : 'Aucune sortie enregistrée depuis le démarrage de Symphonee' });
    return rows;
  }

  // ---------- conversation : uniquement des echanges REELS ----------
  function instructionItem(h) {
    var o = OUTCOME[h.outcome] || ['idle', h.outcome || 'Envoyée'];
    var text = redact(h.text);
    return { type: 'instruction', id: 'i-' + h.at + '-' + clip(text, 12), at: Date.parse(h.at), role: 'user', text: text, outcome: { kind: o[0], label: o[1] } };
  }
  function verdictOf(text) {
    var m = /VERDICT(?:_PLAN)?:\s*([A-Z][A-Z -]{1,24})/.exec(String(text || ''));
    return m ? m[1].trim() : null;
  }
  function taskItems(t, now) {
    var st = TASK_STATE[String(t.state || '').toLowerCase()] || ['idle', t.state ? String(t.state) : 'État inconnu'];
    var agent = agentOfCli(t.cli), who = agentName(agent) || String(t.cli || 'IA');
    var out = [], at = t.startedAt || t.createdAt || 0, prompt = scrub(t.prompt || ''), result = scrub(t.result || '');
    if (prompt) out.push({ type: 'task-instruction', id: 'p-' + t.id, at: at, role: 'system', agent: agent, title: 'Instruction de l’autopilote à ' + who, summary: prompt.length + ' caractères (' + size(prompt.length) + ')', body: clip(prompt, 6000), model: t.model || null });
    var end = t.completedAt || null, d = t.startedAt && end ? dur(end - t.startedAt) : null;
    var verdict = verdictOf(result), summary = result ? clip(result.replace(/\s+\n/g, '\n').trim(), 420) : null;
    var details = [['Tâche', t.id], ['Modèle', t.model || 'indisponible'], ['Origine', t.from || 'inconnue'], ['Durée', d || (st[1] === 'En cours' ? 'en cours' : 'indisponible')]];
    if (t.error) details.push(['Erreur', clip(scrub(t.error), 400)]);
    if (t.errorClassification) details.push(['Classe d’erreur', String(t.errorClassification)]);
    out.push({ type: 'task-result', id: 'r-' + t.id, at: end || at + 1, role: 'agent', agent: agent, who: who, state: { kind: st[0], label: st[1] }, summary: summary, verdict: verdict, error: t.error ? clip(scrub(t.error), 400) : null,
      body: result ? clip(result, 8000) : null, details: details, running: st[1] === 'En cours', empty: !result });
    return out;
  }
  // inp : { agent, termId, history (journal des instructions du telephone), tasks, work (lignes d'activite reelles deja filtrees), now }
  function conversation(inp) {
    var items = [];
    // includeInstructions:false = le terminal choisi appartient a un AUTRE agent : ses instructions ne sont pas montrees sous cet agent.
    if (inp.includeInstructions !== false) arr(inp.history).forEach(function (h) { if (!inp.termId || h.termId === inp.termId) items.push(instructionItem(h)); });
    arr(inp.tasks).forEach(function (t) { if (agentOfCli(t.cli) === inp.agent) taskItems(t, inp.now).forEach(function (i) { items.push(i); }); });
    arr(inp.work).forEach(function (w) { items.push({ type: 'work', id: 'w-' + w.at + '-' + clip(w.action, 14), at: w.at, role: 'system', action: w.action, agent: w.agent, project: w.project, result: w.result }); });
    items = items.filter(function (i) { return !isNaN(i.at) && i.at > 0; });
    items.sort(function (a, b) { return a.at - b.at; });
    var seen = {}; return items.filter(function (i) { if (seen[i.id]) return false; seen[i.id] = 1; return true; });
  }

  // ---------- alertes et interruptions ----------
  function alerts(inp) {
    var list = [], ws = inp.ws, s = inp.session, agent = inp.agent;
    function add(level, title, cause, consequence, solution, id) { list.push({ id: id || title, level: level, title: title, cause: cause, consequence: consequence, solution: solution }); }
    if (inp.sessionLost) add('err', 'Session expirée', 'Le PC ne reconnaît plus ce téléphone.', 'Plus aucune donnée ne peut être lue ni envoyée.', 'Se reconnecter avec le code d’appairage.', 'session');
    if (inp.listFailed) add('err', 'Liste des terminaux indisponible', 'Le PC n’a pas répondu à la demande.', 'Les terminaux et leurs agents ne peuvent pas être affichés.', 'Vérifier que Symphonee est lancé sur le PC ; la liste revient seule.', 'list');
    else if (inp.selected && !s) add('err', 'Terminal introuvable', 'Le terminal « ' + inp.selected + ' » n’existe plus sur le PC.', 'Rien ne peut y être envoyé.', 'Choisir un autre terminal.', 'gone');
    if (s && (ws === 'reconnecting' || ws === 'closed')) add('wait', 'Connexion en direct interrompue', 'La liaison avec le PC a été coupée (réseau, veille du téléphone ou redémarrage de Symphonee).', 'La sortie en direct est figée.', ws === 'reconnecting' ? 'Reconnexion automatique en cours ; l’historique est rechargé à la reconnexion.' : 'Appuyer sur « Reconnecter ».', 'ws');
    arr(inp.pending).filter(function (p) { return p && p.action && p.action.type === 'remote-terminal'; }).forEach(function (p) { add('wait', 'Instruction en attente d’accord sur le PC', clip(p.action.value, 120), 'Rien n’est envoyé au terminal tant que le PC n’a pas validé (90 s au maximum).', 'Valider ou refuser sur le PC.', 'approval-' + (p.id || '')); });
    arr(inp.homeAlerts).forEach(function (a) {
      var mine = a.id === 'usage-' + agent || (agent === 'qwen' && (a.id === 'qwen-down' || /^qwen-/.test(a.id))) || (/^credit-/.test(a.id) && new RegExp(agentName(agent) || '^$', 'i').test(a.cause || ''));
      if (mine) add(a.level, a.title, a.cause, a.consequence, a.solution, a.id);
    });
    if (s && agent) { var b = badgeOf(s); if (b.agent !== agent) add('info', 'Ce terminal n’exécute pas ' + agentName(agent), b.agent ? 'Il exécute ' + b.label + '.' : 'Aucune IA n’y est détectée (' + b.label + ').', 'Vos instructions arrivent dans ce terminal, quelle que soit l’IA affichée.', 'Choisir le terminal d’un autre agent, ou continuer.', 'mismatch'); }
    if (s && ws === 'live' && inp.bufferEmpty) add('info', 'Aucune sortie pour l’instant', 'Ce terminal n’a rien affiché depuis le démarrage de Symphonee.', 'La console reste vide jusqu’à la prochaine sortie.', 'Envoyer une instruction ou ouvrir la session sur le PC.', 'empty');
    var order = { err: 0, wait: 1, info: 2 }; list.forEach(function (a, i) { a.order = i; });
    list.sort(function (x, y) { return order[x.level] - order[y.level] || x.order - y.order; });
    return list;
  }

  // ---------- flux sans doublon ni trou : historique du serveur puis sortie en direct ----------
  // Le serveur donne a l'historique un repere (endTotal) et a chaque morceau en direct sa fin (end). Un morceau dont la fin est <= au repere est deja
  // dans l'historique : on l'ecarte. Pendant le chargement de l'historique, les morceaux en direct attendent.
  function createFeed() {
    var endTotal = null, queue = [];
    return {
      reset: function () { endTotal = null; queue = []; },
      loaded: function () { return endTotal !== null; },
      // Un morceau en direct : renvoie le texte a afficher maintenant, ou null (en attente / deja connu).
      chunk: function (data, end) {
        if (endTotal === null) { queue.push({ data: data, end: end }); return null; }
        if (typeof end === 'number' && end <= endTotal) return null;
        if (typeof end === 'number') endTotal = end;
        return data;
      },
      // L'historique arrive : renvoie tout ce qu'il faut ecrire (historique + morceaux en attente non inclus).
      buffer: function (data, total) {
        endTotal = typeof total === 'number' ? total : 0;
        var text = String(data || '');
        queue.forEach(function (q) { if (typeof q.end !== 'number') text += q.data; else if (q.end > endTotal) { text += q.data; endTotal = q.end; } });
        queue = [];
        return text;
      }
    };
  }

  return { AGENTS: AGENTS, agentOfCli: agentOfCli, agentName: agentName, badgeOf: badgeOf, associate: associate, pickTerminal: pickTerminal, context: context, conversation: conversation,
    instructionItem: instructionItem, taskItems: taskItems, verdictOf: verdictOf, alerts: alerts, createFeed: createFeed, scrub: scrub, redact: redact, plain: plain, hm: hm, dayHm: dayHm, dur: dur, size: size, clip: clip, OUTCOME: OUTCOME };
});
