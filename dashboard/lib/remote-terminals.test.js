'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const R = require('./remote-terminals');

test('projet d un terminal : depot configure le plus precis, sinon nom du dossier ; jamais de chemin absolu en sortie', () => {
  const repos = { Symphonee: 'C:/Users/me/Symphonee', 'Symphonee (source)': 'C:\\Users\\me\\source\\Symphonee', 'Gas Saver': 'C:\\Users\\me\\source\\gasmobile' };
  assert.equal(R.projectOf('C:\\Users\\me\\Symphonee', repos), 'Symphonee');
  assert.equal(R.projectOf('c:/users/me/source/gasmobile/api/core', repos), 'Gas Saver', 'sous-dossier, casse et separateurs ignores');
  assert.equal(R.projectOf('C:\\Users\\me\\source\\Symphonee\\dashboard', repos), 'Symphonee (source)');
  assert.equal(R.projectOf('C:\\Users\\me\\Autre\\projet\\', repos), 'projet');
  assert.equal(R.projectOf('', repos), null); assert.equal(R.projectOf(null, null), null);
  assert.equal(R.projectOf('C:\\Users\\me\\SymphoneeX', repos), 'SymphoneeX', 'un dossier voisin au nom proche n est pas confondu');
});

test('liste des terminaux : IA detectee, projet, tailles, heures, taille du tampon ; rien de sensible', () => {
  const terminals = new Map([
    ['main', { cols: 145, rows: 37, cwd: 'C:\\Users\\me\\Symphonee', label: 'Principal', startedAt: 1000, lastOutputAt: 5000, outputBuffer: 'abc', outputTotal: 900, pty: { secret: 1 } }],
    ['term-1', { cols: 120, rows: 30, cwd: 'C:\\Users\\me\\source\\gasmobile', outputBuffer: '', outputTotal: 0 }]]);
  const termAiMeta = new Map([['main', { cli: 'claude', launched: true, updatedAt: 3000 }]]);
  const l = R.listSessions({ terminals, termAiMeta, repos: { Symphonee: 'C:\\Users\\me\\Symphonee' }, now: 9000 });
  assert.equal(l.length, 2);
  assert.deepEqual({ id: l[0].id, project: l[0].project, ai: l[0].ai, label: l[0].label, buffered: l[0].buffered, total: l[0].total, startedAt: l[0].startedAt, lastOutputAt: l[0].lastOutputAt }, { id: 'main', project: 'Symphonee', ai: { cli: 'claude', launched: true, since: 3000 }, label: 'Principal', buffered: 3, total: 900, startedAt: 1000, lastOutputAt: 5000 });
  assert.equal(l[1].ai, null); assert.equal(l[1].project, 'gasmobile'); assert.equal(l[1].startedAt, null, 'inconnu = null, jamais invente');
  const json = JSON.stringify(l); assert.ok(!/C:\\\\Users|secret|pty/.test(json), 'ni chemin absolu ni objet interne');
  assert.deepEqual(R.listSessions({ terminals: null, termAiMeta: null }), []);
});

test('historique de sortie : fin du tampon, repere de reprise, coupe sur une ligne entiere, bornes', () => {
  const t = { outputBuffer: 'ligne1\n\x1b[31mrouge\x1b[0m\nligne3\n', outputTotal: 28 };
  const all = R.bufferTail(t, 100000);
  assert.deepEqual({ ok: all.ok, data: all.data, endTotal: all.endTotal, truncated: all.truncated }, { ok: true, data: t.outputBuffer, endTotal: 28, truncated: false });
  const big = { outputBuffer: 'x'.repeat(5000) + '\nfin utile\n', outputTotal: 90000 };
  const cut = R.bufferTail(big, 1000);
  assert.equal(cut.truncated, true); assert.equal(cut.endTotal, 90000);
  assert.ok(cut.data.endsWith('fin utile\n') && cut.data.length <= 1000, 'borne');
  const mid = { outputBuffer: 'AAAA\x1b[3' + '1mrouge\nsuite\n', outputTotal: 14 };
  const m = R.bufferTail(mid, 1000); assert.equal(m.data, mid.outputBuffer, 'pas tronque : tout est garde');
  const trunc = { outputBuffer: 'mrouge\x1b[0m\nsuite entiere\n', outputTotal: 99999 };
  assert.equal(R.bufferTail(trunc, 1000).data, 'suite entiere\n', 'tampon deja tronque en amont : on repart d une ligne entiere');
  assert.equal(R.bufferTail(null, 10).code, 'UNKNOWN_TERMINAL');
  assert.equal(R.bufferTail({ outputBuffer: '', outputTotal: 0 }, 10).data, '', 'terminal calme : vide mais connu');
  assert.ok(R.bufferTail({ outputBuffer: 'y'.repeat(300000), outputTotal: 300000 }, 9e9).chars <= R.MAX_BUFFER, 'jamais plus que le maximum');
});

test('secrets masques dans l historique des instructions : cles connues, Bearer, mot de passe, longues chaines ; le texte normal est intact', () => {
  const M = '[secret masqué]';
  const cases = [
    ['utilise Gemini AQ.FAKEfakeFAKEfakeFAKEfakeFAKEfakeFAKEfake pour tester', 'utilise Gemini ' + M + ' pour tester'],
    ['cle AIzaSyA1234567890abcdefghijklmnopqrstuv fin', 'cle ' + M + ' fin'],
    ['export TOKEN=ghp_abcdefghijklmnopqrstuvwxyz0123456789', 'export TOKEN=' + M],
    ['curl -H "Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.abc" x', 'curl -H "Authorization: ' + M + '" x'],
    ['mot de passe: hunter2hunter2', M], ['password=SuperSecret99', M], ['api_key = abcdef123456', M],
    ['sk-proj-abcdefghijklmnop1234', M], ['code Zx9Kq2Lm8Pw3Rt7Yv1Bn5Cd4Fg6Hj0Ks2Lz9 fin', 'code ' + M + ' fin'],
  ];
  for (const [input, expected] of cases) assert.equal(R.redact(input), expected, input);
  for (const keep of ['Analyse et corrige définitivement la gestion des autorisations', 'git show 4f3fd49d0c4e2ba7d4cbd0a1f2f3e4d5c6b7a8f9', 'lance les tests de api/core/lib/officialRegionalSupabase.ts', 'fusionne', '/rc', 'a1b2c3', 'le mot de passe est dans le gestionnaire']) assert.equal(R.redact(keep), keep, 'intact : ' + keep);
  assert.equal(R.redact(null), '');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rt-')); const file = path.join(dir, 'remote-commands.log');
  try {
    fs.writeFileSync(file, JSON.stringify({ at: '2026-11-17T20:00:00Z', session: 's', termId: 'main', text: 'Gemini AQ.FAKEfakeFAKEfakeFAKEfakeFAKEfakeFAKEfake et la suite', outcome: 'auto' }) + '\n');
    const h = R.commandHistory(file, {}); assert.equal(h.items[0].text, 'Gemini ' + M + ' et la suite'); assert.ok(!JSON.stringify(h).includes('FAKEfake'), 'la cle ne sort jamais de la route');
    assert.ok(fs.readFileSync(file, 'utf8').includes('FAKEfake'), 'le journal d audit reste intact : seul l affichage est masque');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('historique des instructions du telephone : filtre par terminal, ordre chronologique, lignes illisibles ignorees, pas d identifiant de session', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rt-')); const file = path.join(dir, 'remote-commands.log');
  try {
    const L = (o) => JSON.stringify(o);
    fs.writeFileSync(file, [L({ at: '2026-11-29T10:00:00Z', session: 'abcd1234', termId: 'main', text: 'premiere', outcome: 'auto' }), 'pas du json', L({ at: '2026-11-29T10:01:00Z', session: 'abcd1234', termId: 'term-1', text: 'autre terminal', outcome: 'approved' }),
      L({ at: '2026-11-29T10:02:00Z', session: 'efgh5678', termId: 'main', text: 'deuxieme', outcome: 'denied' }), L({ nope: 1 }), L({ at: 'x', termId: 'main', text: 42 })].join('\n') + '\n');
    const m = R.commandHistory(file, { termId: 'main' });
    assert.deepEqual(m.items.map((i) => [i.text, i.outcome]), [['premiere', 'auto'], ['deuxieme', 'denied']]); assert.equal(m.available, true);
    assert.ok(!JSON.stringify(m).includes('abcd1234'), 'pas d identifiant de session');
    assert.equal(R.commandHistory(file, {}).items.length, 3); assert.equal(R.commandHistory(file, { limit: 1 }).items[0].text, 'deuxieme', 'les plus recentes');
    const none = R.commandHistory(path.join(dir, 'absent.log'), {}); assert.deepEqual(none, { ok: true, items: [], available: false });
    fs.writeFileSync(file, L({ at: 'a', termId: 'main', text: 'z'.repeat(900), outcome: 'auto' }) + '\n'); assert.equal(R.commandHistory(file, {}).items[0].text.length, 500, 'texte borne');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
