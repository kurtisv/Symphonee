'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const P = require('./day-planner');

const at = (h, m = 0, d = 29) => new Date(2026, 10, d, h, m, 0, 0).getTime(); // 29 novembre 2026, heure locale
const cfg = (o = {}) => P.settings({ enabled: true, priority: ['gas-saver', 'default'], share: false, ...o });

test('heures : plages reservees par defaut 13-14 et 19-22, tout le reste est ouvert', () => {
  const c = cfg();
  for (const [h, m, open] of [[0, 0, true], [4, 30, true], [8, 0, true], [12, 59, true], [13, 0, false], [13, 59, false], [14, 0, true], [18, 59, true], [19, 0, false], [21, 59, false], [22, 0, true], [23, 59, true]]) assert.equal(P.hoursOpen(c, at(h, m)), open, h + ':' + m);
});
test('heures : prochaine ouverture = fin de la plage ; plages enchainees et plage a cheval sur minuit', () => {
  const c = cfg();
  assert.equal(P.nextHoursOpen(c, at(13, 20)), at(14, 0));
  assert.equal(P.nextHoursOpen(c, at(10, 0)), at(10, 0), 'deja ouvert');
  const chain = cfg({ quiet: [{ start: '13:00', end: '14:00' }, { start: '14:00', end: '15:00' }] });
  assert.equal(P.nextHoursOpen(chain, at(13, 30)), at(15, 0));
  const night = cfg({ quiet: [{ start: '23:00', end: '02:00' }] });
  assert.equal(P.hoursOpen(night, at(1, 0)), false); assert.equal(P.nextHoursOpen(night, at(23, 30)), at(2, 0, 30));
  assert.equal(P.nextHoursOpen(night, at(1, 0)), at(2, 0));
});
test('reglages : valeurs invalides ramenees a des valeurs sures ; sans plage = tout ouvert', () => {
  const s = P.settings({ enabled: 'oui', quiet: [{ start: '25:00', end: '26:00' }, { start: '10:00', end: '10:00' }, { start: '08:00', end: '09:00' }], reservePct: 500, priority: [1, '', 'a'] });
  assert.equal(s.enabled, false, 'seul true active');
  assert.deepEqual(s.quiet, [{ start: '08:00', end: '09:00' }]);
  assert.equal(s.reservePct, 90); assert.deepEqual(s.priority, ['1', 'a']);
  assert.deepEqual(P.settings({}).quiet, P.DEFAULT_QUIET); assert.equal(P.settings({ quiet: [] }).quiet.length, 0);
  assert.equal(P.hoursOpen(P.settings({ quiet: [] }), at(13, 30)), true);
});

test('limite : etalee sur les jours restants avec la marge de l utilisateur', () => {
  const now = at(10, 0);
  const resetsDec = new Date(2026, 11, 6, 1, 0).getTime();
  const p = P.pace({ sevenDay: { usedPct: 10, resetsAt: resetsDec }, usedAtDayStart: 8, now, reservePct: 30 });
  assert.equal(p.known, true); assert.equal(p.ceiling, 70); assert.equal(p.daysLeft, 8);
  assert.ok(Math.abs(p.allowedToday - (70 - 8) / 8) < 1e-9, 'allocation du jour');
  assert.equal(p.usedToday, 2); assert.equal(p.ok, true);
  assert.equal(P.pace({ sevenDay: { usedPct: 16, resetsAt: resetsDec }, usedAtDayStart: 8, now, reservePct: 30 }).ok, false, 'allocation du jour consommee');
  const hard = P.pace({ sevenDay: { usedPct: 70, resetsAt: resetsDec }, usedAtDayStart: 70, now, reservePct: 30 });
  assert.equal(hard.hardStop, true); assert.equal(hard.ok, false, 'plafond atteint');
});
test('limite : sans mesure valide rien n est bloque au titre de la limite, et c est dit', () => {
  for (const sd of [null, undefined, {}, { usedPct: NaN, resetsAt: 1 }, { usedPct: 10, resetsAt: at(9, 0) }]) {
    const p = P.pace({ sevenDay: sd, usedAtDayStart: 5, now: at(10, 0), reservePct: 30 });
    assert.equal(p.known, false); assert.equal(p.ok, true);
  }
});

const pilots = (o = {}) => [
  { id: 'gas-saver', enabled: true, running: false, hasWork: true, blocked: false, ...(o['gas-saver'] || {}) },
  { id: 'default', enabled: true, running: false, hasWork: true, blocked: false, ...(o.default || {}) },
];
test('relais : le pilote prioritaire passe en premier ; l autre prend le creneau seulement s il n a rien a faire', () => {
  const c = cfg(), now = at(10, 0);
  assert.equal(P.mayRun(c, 'gas-saver', { pilots: pilots() }, now), true);
  assert.equal(P.mayRun(c, 'default', { pilots: pilots() }, now), false, 'Principale attend Gas Saver');
  assert.equal(P.mayRun(c, 'default', { pilots: pilots({ 'gas-saver': { hasWork: false } }) }, now), true, 'rien a faire -> relais');
  assert.equal(P.mayRun(c, 'default', { pilots: pilots({ 'gas-saver': { blocked: true } }) }, now), true, 'Gas Saver attend (limite) -> relais');
  assert.equal(P.mayRun(c, 'default', { pilots: pilots({ 'gas-saver': { enabled: false } }) }, now), true, 'pilote arrete');
  assert.equal(P.mayRun(c, 'gas-saver', { pilots: pilots({ 'gas-saver': { hasWork: false }, default: { hasWork: false } }) }, now), false, 'personne n a de travail');
});
test('relais : une tache en cours n est jamais interrompue, meme si le pilote prioritaire a du travail', () => {
  const c = cfg(), now = at(10, 0), ps = pilots({ default: { running: true } });
  assert.equal(P.mayRun(c, 'default', { pilots: ps }, now), true);
  assert.equal(P.mayRun(c, 'gas-saver', { pilots: ps }, now), false);
  assert.equal(P.chooseOwner(ps, c.priority), 'default');
});
test('relais : l ordre de priorite est celui de la configuration ; un pilote inconnu passe en dernier', () => {
  assert.equal(P.chooseOwner(pilots(), ['default', 'gas-saver']), 'default');
  assert.equal(P.chooseOwner([{ id: 'x', hasWork: true }, { id: 'default', hasWork: true }], ['default']), 'default');
});
test('plage reservee et limite : rien ne demarre, mais une tache en cours continue son etape', () => {
  const c = cfg();
  assert.equal(P.mayRun(c, 'gas-saver', { pilots: pilots() }, at(13, 30)), false, 'plage reservee');
  assert.equal(P.mayRun(c, 'gas-saver', { pilots: pilots({ 'gas-saver': { running: true } }) }, at(13, 30)), false, 'la plage reservee prime : l etape suivante attend');
  const blockedPace = { known: true, ok: false, hardStop: false };
  assert.equal(P.mayRun(c, 'gas-saver', { pilots: pilots(), pace: blockedPace }, at(10, 0)), false, 'allocation du jour consommee');
  assert.equal(P.mayRun(c, 'gas-saver', { pilots: pilots({ 'gas-saver': { running: true } }), pace: blockedPace }, at(10, 0)), true, 'tache en cours');
  assert.equal(P.mayRun(c, 'gas-saver', { pilots: pilots(), pace: { known: false, ok: true } }, at(10, 0)), true, 'limite inconnue : ne bloque pas');
});
test('prochaine ouverture : fin de plage, minuit (allocation du jour), remise a zero (plafond), sinon verification reguliere', () => {
  const c = cfg();
  assert.equal(P.nextOpen(c, 'default', { pilots: pilots() }, at(19, 30)), at(22, 0));
  assert.equal(P.nextOpen(c, 'default', { pilots: pilots(), pace: { known: true, ok: false, hardStop: false } }, at(10, 0)), at(0, 0, 30));
  const resets = new Date(2026, 11, 6, 1, 0).getTime();
  assert.equal(P.nextOpen(c, 'default', { pilots: pilots(), pace: { known: true, ok: false, hardStop: true, resetsAt: resets } }, at(10, 0)), resets + 120000);
  assert.equal(P.nextOpen(c, 'default', { pilots: pilots() }, at(10, 0)), at(10, 0) + 10 * 60000);
});

test('vue : 24 heures ouvertes ou reservees, proprietaire du creneau, limite ; rien d invente', () => {
  const v = P.view(cfg({ share: false }), { pilots: pilots(), pace: { known: false, ok: true } }, at(13, 20));
  assert.equal(v.hours.length, 24); assert.equal(v.hours[13].open, false); assert.equal(v.hours[20].open, false); assert.equal(v.hours[10].open, true); assert.equal(v.hours[22].open, true);
  assert.equal(v.hoursOpenNow, false); assert.equal(v.nextHoursOpen, at(14, 0)); assert.equal(v.owner, 'gas-saver'); assert.equal(v.pace.known, false);
});

test('etat persistant : usage au debut de la journee fixe une fois, change avec le jour ou la semaine, survit au redemarrage', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dayplan-')); const file = path.join(dir, 'day-plan.json');
  try {
    const resets = new Date(2026, 11, 6, 1, 0).getTime();
    let used = 10; const read = () => ({ usedPct: used, resetsAt: resets });
    let pl = P.create({ file, readUsage: read });
    pl.setConfig({ enabled: true, priority: ['gas-saver', 'default'] });
    assert.equal(pl.enabled(), true);
    let v = pl.view(pilots(), at(9, 0));
    assert.equal(v.pace.startUsed, 10);
    used = 13; v = pl.view(pilots(), at(15, 0));
    assert.equal(v.pace.startUsed, 10, 'le debut de journee ne bouge pas dans la journee'); assert.equal(v.pace.usedToday, 3);
    pl = P.create({ file, readUsage: read });
    assert.equal(pl.view(pilots(), at(16, 0)).pace.startUsed, 10, 'survit au redemarrage');
    used = 20; assert.equal(pl.view(pilots(), at(9, 0, 30)).pace.startUsed, 20, 'nouveau jour');
    const resets2 = new Date(2026, 11, 13, 1, 0).getTime();
    pl = P.create({ file, readUsage: () => ({ usedPct: 2, resetsAt: resets2 }) });
    assert.equal(pl.view(pilots(), at(10, 0, 30)).pace.startUsed, 2, 'nouvelle semaine de limite');
    assert.ok(JSON.parse(fs.readFileSync(file, 'utf8')).config.enabled);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('etat persistant : fichier absent ou corrompu = valeurs par defaut, jamais de plantage ; desactive par defaut', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dayplan-')); const file = path.join(dir, 'x.json');
  try {
    assert.equal(P.create({ file }).enabled(), false);
    fs.writeFileSync(file, '{pas du json');
    const pl = P.create({ file });
    assert.equal(pl.enabled(), false); assert.deepEqual(pl.config().quiet, P.DEFAULT_QUIET);
    assert.equal(pl.view(pilots(), at(10, 0)).pace.known, false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

const now = at(10, 0), resetsDec = new Date(2026, 11, 6, 1, 0).getTime();
test('spread=false : plus de plafond PAR JOUR, seul l arret dur de la semaine (100 - marge) retient les pilotes ; spread=true inchange', () => {
  const sd = (u) => ({ usedPct: u, resetsAt: resetsDec });
  // 35 % utilises dont 9 aujourd hui, allocation du jour 6,3 : bloque en mode reparti, libre sans plafond par jour
  const base = { usedAtDayStart: 26, now, reservePct: 30 };
  assert.equal(P.pace({ sevenDay: sd(35), ...base }).ok, false, 'reparti (defaut) : allocation du jour depassee');
  assert.equal(P.pace({ sevenDay: sd(35), ...base, spread: true }).ok, false);
  const libre = P.pace({ sevenDay: sd(35), ...base, spread: false });
  assert.equal(libre.ok, true, 'sans plafond par jour : on travaille tant que la semaine est sous 70 %'); assert.equal(libre.spread, false); assert.equal(libre.hardStop, false);
  // l arret dur reste : 70 % atteints = arret meme sans plafond par jour
  const dur = P.pace({ sevenDay: sd(70), usedAtDayStart: 60, now, reservePct: 30, spread: false });
  assert.deepEqual([dur.hardStop, dur.ok], [true, false], 'a 70 % la semaine : arret, quel que soit le reglage');
  assert.equal(P.pace({ sevenDay: sd(69.9), usedAtDayStart: 30, now, reservePct: 30, spread: false }).ok, true, 'juste sous le plafond : on continue');
  // la marge reste respectee : avec 50 % de marge le plafond est 50
  assert.equal(P.pace({ sevenDay: sd(50), usedAtDayStart: 40, now, reservePct: 50, spread: false }).ok, false);
  // mesure inconnue : jamais bloque (inchange)
  assert.equal(P.pace({ sevenDay: null, usedAtDayStart: 0, now, reservePct: 30, spread: false }).ok, true);
});

test('spread : reglage persistant, defaut = reparti, visible dans la vue ; mayRun libre sans plafond par jour', () => {
  assert.equal(P.settings({}).spread, true); assert.equal(P.settings({ spread: false }).spread, false); assert.equal(P.settings({ spread: 'non' }).spread, true, 'seul false desactive');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dayplan-')); const file = path.join(dir, 'x.json');
  try {
    const pl = P.create({ file, readUsage: () => ({ usedPct: 35, resetsAt: resetsDec }), now: () => at(10, 0) });
    pl.setConfig({ enabled: true });
    assert.equal(pl.view(pilots(), at(10, 0)).spread, true);
    pl.paceNow && pl.paceNow(at(10, 0));
    pl.setConfig({ spread: false });
    const v = pl.view(pilots(), at(10, 0)); assert.equal(v.spread, false); assert.equal(v.pace.ok, true);
    assert.equal(P.create({ file, readUsage: () => ({ usedPct: 35, resetsAt: resetsDec }) }).config().spread, false, 'persiste');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('partage egal des heures OUVERTES (20 h hors 13-14 et 19-22) : 6 h 40 / 10 h / 20 h ; arret recalcule ; relais ; jamais de preemption', () => {
  const mk = (ids, extra = {}) => ids.map((id) => ({ id, enabled: true, hasWork: true, blocked: false, running: false, ...(extra[id] || {}) }));
  const pr = ['a', 'b', 'c'], own = (ids, h, extra, m = 0) => P.chooseOwner(mk(ids, extra), pr, at(h, m), true, P.DEFAULT_QUIET);
  const q = P.DEFAULT_QUIET;
  assert.equal(P.slotAt(3, at(0), q).openMinutes, 1200); assert.equal(P.slotAt(3, at(0), q).sliceMinutes, 400); assert.equal(P.slotAt(2, at(0), q).sliceMinutes, 600); assert.equal(P.slotAt(1, at(0), q).sliceMinutes, 1200);
  assert.deepEqual([0, 6, 7, 12, 14, 15, 23].map((h) => own(['a', 'b', 'c'], h)), ['a', 'a', 'b', 'b', 'b', 'c', 'c'], '3 pilotes : a 0h-6h40, b 6h40-14h20 (en sautant 13-14), c ensuite');
  assert.deepEqual([0, 9, 10, 12, 14, 23].map((h) => own(['a', 'b'], h)), ['a', 'a', 'b', 'b', 'b', 'b'], '2 pilotes : 10 h ouvertes chacun, coupure a 10 h');
  assert.equal(own(['a'], 15), 'a', '1 pilote : tout');
  assert.equal(own(['a', 'c'], 9), 'a', 'b arrete : a et c se partagent 10 h chacun'); assert.equal(own(['a', 'c'], 11), 'c');
  assert.equal(own(['a', 'b'], 3, { a: { hasWork: false } }), 'b', 'tranche sans travail : relais');
  assert.equal(own(['a', 'b'], 3, { b: { running: true } }), 'b', 'tache en cours jamais interrompue');
  const sl = P.slotAt(3, at(9), q); assert.equal(sl.index, 1); assert.equal(sl.startsAt, at(6, 40)); assert.equal(sl.endsAt, at(14, 20));
  assert.equal(P.mayRun(cfg({ share: true }), 'a', { pilots: mk(['a', 'b']), pace: { known: false, ok: true } }, at(13, 30)), false, 'plage reservee : personne');
  assert.equal(P.settings({}).share, true); assert.equal(P.settings({ share: false }).share, false);
  assert.equal(P.chooseOwner(mk(['a', 'b']), pr, at(20), false), 'a', 'share=false : ancien relais par priorite');
});
