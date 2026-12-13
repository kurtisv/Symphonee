'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const gen = require('./autopilot-generated');

const DOC = 'docs/PLEINSENS_DOMAIN_MAP.md';
// Same shape as the repository's script: computes a block from src/a.js; --check fails when the document is stale.
const SCRIPT = `const fs=require('fs'),path=require('path');
const root=path.resolve(__dirname,'..'),doc=path.join(root,'${DOC}');
const B='<!-- CARTE-GENEREE:DEBUT -->',E='<!-- CARTE-GENEREE:FIN -->';
const s=fs.readFileSync(doc,'utf8');
const next=s.slice(0,s.indexOf(B))+B+'\\nlignes: '+fs.readFileSync(path.join(root,'src/a.js'),'utf8').split('\\n').length+'\\n'+s.slice(s.indexOf(E));
if(process.argv[2]==='--write')fs.writeFileSync(doc,next);else process.exit(next===s?0:1);
`;

function repo(t) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'sym-gen-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const put = (p, s) => { fs.mkdirSync(path.dirname(path.join(dir, p)), { recursive: true }); fs.writeFileSync(path.join(dir, p), s); };
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', ...a], { cwd: dir, encoding: 'utf8' }).trim();
  put('src/a.js', 'a\n'); put('scripts/domain-map.js', SCRIPT);
  put(DOC, 'Intro\n<!-- CARTE-GENEREE:DEBUT -->\nlignes: 2\n<!-- CARTE-GENEREE:FIN -->\nFin\n');
  git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'base');
  return { dir, put, base: git('rev-parse', 'HEAD'), read: () => fs.readFileSync(path.join(dir, DOC), 'utf8') };
}

test('a stale block is rewritten and the document is no longer a protected change', (t) => {
  const r = repo(t);
  r.put('src/a.js', 'a\nb\n');
  assert.deepEqual(gen.regenerate(r.dir, r.base), [DOC]);
  assert.match(r.read(), /lignes: 3/);
  assert.deepEqual(gen.exempt(r.dir, r.base, [DOC, 'src/PleinSens/x.ts']), ['src/PleinSens/x.ts']);
});
test('text outside the block stays protected, and is never rewritten', (t) => {
  const r = repo(t);
  r.put(DOC, r.read().replace('Intro', 'Autre'));
  assert.deepEqual(gen.regenerate(r.dir, r.base), []);
  assert.deepEqual(gen.exempt(r.dir, r.base, [DOC]), [DOC]);
});
test('a hand edited block stays protected until the generator rewrites it', (t) => {
  const r = repo(t);
  r.put(DOC, r.read().replace('lignes: 2', 'lignes: 999'));
  assert.deepEqual(gen.exempt(r.dir, r.base, [DOC]), [DOC]);
});
test('a modified generator gets no exemption and is not run', (t) => {
  const r = repo(t);
  r.put('scripts/domain-map.js', SCRIPT + '\n// changed\n'); r.put('src/a.js', 'a\nb\n');
  assert.deepEqual(gen.regenerate(r.dir, r.base), []);
  assert.deepEqual(gen.exempt(r.dir, r.base, [DOC]), [DOC]);
});
