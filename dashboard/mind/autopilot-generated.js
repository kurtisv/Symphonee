'use strict';
// Generated documents of the watched repository (owner decision of 2026-12-13). Two documents hold a block COMPUTED from the code and checked in CI,
// so almost any code change makes them stale, and their name puts them in a protected zone: every task asked the owner. The engine now rewrites the
// block itself, and such a document is no longer a protected change ONLY when all of this is true, checked again at every gate:
//  - the generator script is the one of the task's base commit (an agent that edits it gets no exemption);
//  - the document outside its two markers is the base one;
//  - the generator's own `--check` says the block is exactly what it computes.
// Anything else stays protected. The scripts run under Node's permission model: they read and write the worktree only, with no process, worker or addon.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const DOCS = Object.freeze([
  { script: 'scripts/domain-map.js', doc: 'docs/PLEINSENS_DOMAIN_MAP.md', begin: '<!-- CARTE-GENEREE:DEBUT', end: '<!-- CARTE-GENEREE:FIN -->' },
  { script: 'scripts/baseline-facts.js', doc: 'docs/PLEINSENS_MAINTAINABILITY_BASELINE.md', begin: '<!-- FAITS-GENERES:DEBUT', end: '<!-- FAITS-GENERES:FIN -->' },
]);

const git = (cwd, args) => spawnSync('git', ['-c', 'core.fsmonitor=false', ...args], { cwd, encoding: 'utf8', windowsHide: true, timeout: 30000, maxBuffer: 16 * 1024 * 1024 });
// A regular file really at that place: no link for the file or for any folder above it.
const isFile = (p) => { try { return fs.lstatSync(p).isFile() && fs.realpathSync.native(p).toLowerCase() === path.join(fs.realpathSync.native(path.dirname(path.dirname(p))), path.basename(path.dirname(p)), path.basename(p)).toLowerCase(); } catch (_) { return false; } };
// No secret reaches a script of the repository.
const SECRET_ENV = /token|secret|passw|credential|api[_-]?key|private|auth|cookie|session|^anthropic|^openai|^gemini|^google_|^gh_|^github_|^sentry|^symphonee|^aws_|^azure_|^supabase|^npm_token/i;

// The text around the block, or null when the markers are not exactly one well ordered pair.
function outside(text, d) {
  const s = String(text).replace(/\r\n/g, '\n');
  const i = s.indexOf(d.begin), j = s.indexOf(d.end);
  if (i < 0 || j < i || s.indexOf(d.begin, i + 1) >= 0 || s.indexOf(d.end, j + 1) >= 0) return null;
  return s.slice(0, i) + '\0' + s.slice(j + d.end.length);
}

function eligible(wt, base, d) {
  if (!isFile(path.join(wt, d.doc)) || !isFile(path.join(wt, d.script))) return false;
  if (git(wt, ['cat-file', '-e', base + ':' + d.script]).status !== 0) return false;
  if (git(wt, ['diff', '--quiet', base, '--', d.script]).status !== 0) return false;
  const before = git(wt, ['show', base + ':' + d.doc]);
  if (before.status !== 0) return false;
  const a = outside(before.stdout, d), b = outside(fs.readFileSync(path.join(wt, d.doc), 'utf8'), d);
  return a !== null && a === b;
}

// Runs one generator confined; true when it exits 0.
function generator(wt, d, mode) {
  const top = fs.realpathSync.native(wt);
  if (top.includes(',')) return false; // the permission lists are comma separated
  const flag = process.allowedNodeEnvironmentFlags.has('--permission') ? '--permission' : '--experimental-permission';
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !SECRET_ENV.test(k)));
  // process.execPath is Electron inside the app: ELECTRON_RUN_AS_NODE makes it behave as node.
  const r = spawnSync(process.execPath, [flag, '--allow-fs-read=' + top, '--allow-fs-write=' + top, path.join(top, d.script), mode],
    { cwd: top, windowsHide: true, timeout: 60000, env: { ...env, ELECTRON_RUN_AS_NODE: '1' } });
  return r.status === 0;
}

// Rewrites the stale blocks; returns the documents rewritten.
function regenerate(wt, base) {
  return DOCS.filter((d) => eligible(wt, base, d) && !generator(wt, d, '--check') && generator(wt, d, '--write')).map((d) => d.doc);
}

// The protected hits without the generated documents that hold nothing but their generator's output.
function exempt(wt, base, hits) {
  return hits.filter((p) => {
    const d = DOCS.find((x) => x.doc === p);
    return !(d && eligible(wt, base, d) && generator(wt, d, '--check'));
  });
}

// What agents are told, when the repository has such documents.
function note(repo) {
  if (!repo) return '';
  const docs = DOCS.filter((d) => isFile(path.join(repo, d.doc)) && isFile(path.join(repo, d.script))).map((d) => d.doc);
  return docs.length ? 'GENERATED DOCUMENTS (' + docs.join(', ') + '): Symphonee itself rewrites their computed block after your step. Do not edit them, do not run their --write scripts and do not ask the owner about them; '
    + 'their checks may be stale during your step. A change to these files made by Symphonee is expected in the diff and is not a protected-path violation. Text outside the computed block, and the generator scripts, stay protected.' : '';
}

module.exports = { DOCS, outside, eligible, regenerate, exempt, note };
