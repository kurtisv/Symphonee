'use strict';
// Planificateur de journee des autopilotes (decision de Kurtis, 2026-11-29).
//
// Un seul creneau de travail pour tout le PC (une tache a la fois). Au lieu d'une fenetre fixe par pilote, le planificateur decide, a chaque
// demarrage d'etape, quel pilote a le droit d'utiliser le creneau :
//   1. HEURES : jamais pendant les plages reservees (par defaut 13:00-14:00 et 19:00-22:00 : chaine lourde de la porte de fusion).
//   2. RELAIS : le pilote prioritaire passe en premier ; s'il n'a rien a faire ou attend (limite, decision), le suivant prend le creneau.
//      Une tache en cours n'est JAMAIS interrompue : elle garde le creneau jusqu'a la fin de son etape.
//   3. LIMITE : la limite hebdomadaire de Claude est etalee sur les jours restants, avec une marge gardee pour l'utilisateur ; on ne
//      lance plus de nouvelle etape quand l'allocation du jour est consommee ou que le plafond est atteint.
// Ce module est PUR (aucune lecture de fichier hors `create`). Les chiffres viennent des mesures reelles ; sans mesure valide, le
// planificateur ne bloque rien au titre de la limite (il le dit) et laisse la capacite adaptative existante decider.
const fs = require('fs');
const path = require('path');

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;
const minutesOf = (s) => { const [h, m] = String(s).split(':').map(Number); return h * 60 + m; };
const DEFAULT_QUIET = Object.freeze([{ start: '13:00', end: '14:00' }, { start: '19:00', end: '22:00' }]);

function settings(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(Math.max(n, lo), hi) : d; };
  const quiet = Array.isArray(r.quiet)
    ? r.quiet.filter((q) => q && HHMM.test(String(q.start)) && HHMM.test(String(q.end)) && q.start !== q.end).slice(0, 6).map((q) => ({ start: q.start, end: q.end }))
    : DEFAULT_QUIET.map((q) => ({ ...q }));
  return {
    enabled: r.enabled === true,
    quiet,
    priority: Array.isArray(r.priority) ? r.priority.map(String).filter(Boolean).slice(0, 10) : [],
    reservePct: num(r.reservePct, 0, 90, 30),            // part de la limite 7 jours gardee pour l'utilisateur
    // spread=true (defaut) : l'allocation est repartie sur les jours restants (plafond PAR JOUR). spread=false : pas de plafond par jour, les pilotes
    // travaillent tant que la limite 7 jours reste sous le plafond (100 - reservePct) ; seul l'arret dur de la semaine les retient.
    spread: r.spread !== false,
    // share=true (defaut) : les heures OUVERTES de la journee (hors plages reservees) sont partagees a parts egales entre les pilotes ACTIFS (ex. 20 h / N, dans l'ordre de priorite) ; arreter ou
    // demarrer un pilote recalcule les tranches. share=false : relais par priorite seulement (comportement d'avant).
    share: r.share !== false,
    noWorkBackoffMin: num(r.noWorkBackoffMin, 10, 1440, 180), // un pilote qui n'a rien trouve cede le creneau pendant ce temps
    blockedAfterMin: num(r.blockedAfterMin, 1, 240, 20),  // un pilote qui annonce ne rien faire avant plus de N minutes cede le creneau
    recheckMin: num(r.recheckMin, 1, 120, 10),
  };
}

// ── Heures ─────────────────────────────────────────────────────────────────
function inBlock(b, now) {
  const d = new Date(now), cur = d.getHours() * 60 + d.getMinutes(), a = minutesOf(b.start), z = minutesOf(b.end);
  return a < z ? (cur >= a && cur < z) : (cur >= a || cur < z);
}
const hoursOpen = (cfg, now) => !cfg.quiet.some((b) => inBlock(b, now));
// Prochain instant ou les heures sont ouvertes (maintenant si elles le sont deja).
function nextHoursOpen(cfg, now) {
  let t = now;
  for (let i = 0; i < 12; i++) {
    const inside = cfg.quiet.filter((b) => inBlock(b, t));
    if (!inside.length) return t;
    let end = t;
    for (const b of inside) {
      const [h, m] = b.end.split(':').map(Number), d = new Date(t);
      let c = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m, 0, 0).getTime();
      if (c <= t) c += 86400000;
      end = Math.max(end, c);
    }
    t = end;
  }
  return t;
}
// Debut de la prochaine plage reservee, ou null si on est deja dedans / s'il n'y en a pas : le travail d'un worker doit s'arreter la.
function nextQuietStart(cfg, now) {
  if (!cfg.quiet.length || !hoursOpen(cfg, now)) return null;
  let best = null;
  for (const b of cfg.quiet) {
    const [h, m] = b.start.split(':').map(Number), d = new Date(now);
    let t = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m, 0, 0).getTime();
    if (t <= now) t += 86400000;
    if (best === null || t < best) best = t;
  }
  return best;
}
const startOfDay = (now) => { const d = new Date(now); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
const dayKey = (now) => { const d = new Date(now); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

// ── Limite hebdomadaire etalee sur les jours restants ───────────────────────
// sevenDay : { usedPct, resetsAt (ms) } mesure reelle, ou null. usedAtDayStart : % deja consomme au debut de la journee.
function pace({ sevenDay, usedAtDayStart, now, reservePct, spread = true }) {
  const ceiling = 100 - reservePct;
  if (!sevenDay || !Number.isFinite(sevenDay.usedPct) || !Number.isFinite(sevenDay.resetsAt) || sevenDay.resetsAt <= now) return { known: false, ok: true, ceiling };
  const startUsed = Number.isFinite(usedAtDayStart) ? Math.min(usedAtDayStart, sevenDay.usedPct) : sevenDay.usedPct;
  const days = Math.max(1, Math.ceil((sevenDay.resetsAt - startOfDay(now)) / 86400000 - 1e-9));
  const allowedToday = Math.max(0, (ceiling - startUsed) / days);
  const usedToday = Math.max(0, sevenDay.usedPct - startUsed);
  const hardStop = sevenDay.usedPct >= ceiling;
  return { known: true, ceiling, usedPct: sevenDay.usedPct, startUsed, usedToday, allowedToday, daysLeft: days, resetsAt: sevenDay.resetsAt, hardStop, spread, ok: !hardStop && (spread === false || usedToday < allowedToday) };
}

// ── Relais entre pilotes ───────────────────────────────────────────────────
// pilots : [{ id, enabled, running, hasWork, blocked }]
// Pilotes actifs, dans l'ordre de priorite (les autres a la suite, par identifiant) : base du partage de la journee.
function activeOrder(pilots, priority) {
  const rank = (id) => { const i = priority.indexOf(id); return i < 0 ? 999 : i; };
  return pilots.filter((p) => p.enabled !== false).sort((a, b) => rank(a.id) - rank(b.id) || String(a.id).localeCompare(String(b.id)));
}
// Tranche du moment : seules les heures OUVERTES (hors plages reservees) sont partagees, a parts egales entre les N pilotes actifs
// (par defaut 20 h ouvertes : 6 h 40 chacun a 3 pilotes, 10 h a 2, 20 h a 1). Le temps ouvert est compte minute par minute ; une plage
// reservee ne consomme la tranche de personne. Renvoie l'indice de la tranche et ses bornes.
function slotAt(n, now, quiet = []) {
  if (n < 1) return null;
  const d = new Date(now), base = startOfDay(now), curMin = d.getHours() * 60 + d.getMinutes();
  const isOpen = (m) => !quiet.some((b) => { const a = minutesOf(b.start), z = minutesOf(b.end); return a < z ? (m >= a && m < z) : (m >= a || m < z); });
  const openMins = []; for (let m = 0; m < 1440; m++) if (isOpen(m)) openMins.push(m);
  const total = openMins.length;
  if (!total) return { index: 0, count: n, startsAt: base, endsAt: base + 86400000, openMinutes: 0, sliceMinutes: 0 };
  const len = total / n;
  let done = 0; for (const m of openMins) { if (m < curMin) done++; else break; } // minutes ouvertes ecoulees ; en plage reservee = celles d'avant
  const idx = Math.min(n - 1, Math.floor(Math.min(done, total - 1) / len));
  const at = (k) => (k * len >= total ? base + 86400000 : base + openMins[Math.min(total - 1, Math.round(k * len))] * 60000);
  return { index: idx, count: n, startsAt: at(idx), endsAt: at(idx + 1), openMinutes: total, sliceMinutes: Math.round(len) };
}
// share : le pilote de la tranche passe en premier ; s'il n'a rien a faire ou attend, le creneau est rendu au suivant dans l'ordre (rien n'est perdu).
function chooseOwner(pilots, priority, now = Date.now(), share = false, cfgQuiet = DEFAULT_QUIET) {
  const running = pilots.find((p) => p.running);
  if (running) return running.id; // jamais de preemption
  const order = activeOrder(pilots, priority);
  const ready = (p) => p.hasWork && !p.blocked;
  if (share && order.length) {
    const k = slotAt(order.length, now, cfgQuiet).index;
    for (let i = 0; i < order.length; i++) { const p = order[(k + i) % order.length]; if (ready(p)) return p.id; }
    return null;
  }
  const c = order.filter(ready);
  return c.length ? c[0].id : null;
}
function mayRun(cfg, id, ctx, now) {
  if (!hoursOpen(cfg, now)) return false;
  const me = (ctx.pilots || []).find((p) => p.id === id);
  if (me && me.running) return true;
  if (ctx.pace && ctx.pace.known && !ctx.pace.ok) return false;
  return chooseOwner(ctx.pilots || [], cfg.priority, now, cfg.share, cfg.quiet) === id;
}
// Quand reessayer : fin de la plage reservee ; sinon minuit (allocation du jour) ou remise a zero (plafond) ; sinon verification reguliere.
function nextOpen(cfg, id, ctx, now) {
  if (!hoursOpen(cfg, now)) return nextHoursOpen(cfg, now);
  const p = ctx.pace;
  if (p && p.known && !p.ok) {
    const t = p.hardStop ? p.resetsAt + 2 * 60000 : startOfDay(now) + 86400000;
    return Math.max(t, now + 60000);
  }
  return now + cfg.recheckMin * 60000;
}

// ── Vue lisible (telephone et PC) : tout vient de mesures, rien n'est devine ──
function view(cfg, ctx, now) {
  const hours = [];
  for (let h = 0; h < 24; h++) {
    const at = new Date(new Date(now).getFullYear(), new Date(now).getMonth(), new Date(now).getDate(), h, 30).getTime();
    hours.push({ hour: h, open: hoursOpen(cfg, at) });
  }
  return { enabled: cfg.enabled, now, quiet: cfg.quiet, priority: cfg.priority, reservePct: cfg.reservePct, spread: cfg.spread, hours, hoursOpenNow: hoursOpen(cfg, now),
    nextHoursOpen: nextHoursOpen(cfg, now), share: cfg.share, slot: ctx.pilots ? slotAt(activeOrder(ctx.pilots, cfg.priority).length, now, cfg.quiet) : null, slotOwner: ctx.pilots ? ((activeOrder(ctx.pilots, cfg.priority)[(slotAt(activeOrder(ctx.pilots, cfg.priority).length, now, cfg.quiet) || { index: 0 }).index]) || {}).id || null : null,
    owner: ctx.pilots ? chooseOwner(ctx.pilots, cfg.priority, now, cfg.share, cfg.quiet) : null, pace: ctx.pace || { known: false, ok: true }, pilots: ctx.pilots || [] };
}

// ── Etat persistant (usage au debut de la journee) ─────────────────────────
// file : { config, state: { day, usedAtDayStart, resetsAt } }. readUsage(now) -> { usedPct, resetsAt } | null (mesure reelle de la limite 7 jours).
function create({ file, readUsage = () => null, nowFn = Date.now } = {}) {
  let cache = null;
  const load = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return {}; } };
  const read = () => { if (!cache) cache = load(); return cache; };
  const write = (o) => { cache = o; try { fs.mkdirSync(path.dirname(file), { recursive: true }); const t = file + '.tmp-' + process.pid; fs.writeFileSync(t, JSON.stringify(o, null, 2)); fs.renameSync(t, file); } catch (_) { /* l'etat se reconstruit a la prochaine mesure */ } };
  const cfg = () => settings(read().config);
  function paceNow(now) {
    const c = cfg(), sd = readUsage(now) || null;
    const st = read().state || {};
    let used = st.usedAtDayStart;
    if (sd && Number.isFinite(sd.usedPct)) {
      const newDay = st.day !== dayKey(now), newWeek = !(Math.abs((st.resetsAt || 0) - sd.resetsAt) < 60000);
      if (newDay || newWeek) { used = sd.usedPct; write({ ...read(), state: { day: dayKey(now), usedAtDayStart: used, resetsAt: sd.resetsAt } }); }
    }
    return pace({ sevenDay: sd, usedAtDayStart: used, now, reservePct: c.reservePct, spread: c.spread });
  }
  return {
    config: cfg,
    enabled: () => cfg().enabled,
    setConfig(patch) { const cur = read(); write({ ...cur, config: { ...(cur.config || {}), ...patch } }); return cfg(); },
    hoursOpen: (t = nowFn()) => hoursOpen(cfg(), t),
    nextQuietStart: (t = nowFn()) => nextQuietStart(cfg(), t),
    nextHoursOpen: (t = nowFn()) => nextHoursOpen(cfg(), t),
    mayRun: (id, pilots, t = nowFn()) => mayRun(cfg(), id, { pilots, pace: paceNow(t) }, t),
    nextOpen: (id, pilots, t = nowFn()) => nextOpen(cfg(), id, { pilots, pace: paceNow(t) }, t),
    view: (pilots, t = nowFn()) => view(cfg(), { pilots, pace: paceNow(t) }, t),
  };
}

module.exports = { settings, DEFAULT_QUIET, inBlock, hoursOpen, nextHoursOpen, nextQuietStart, pace, activeOrder, slotAt, chooseOwner, mayRun, nextOpen, view, create, dayKey, startOfDay };
