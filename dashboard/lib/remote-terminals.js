'use strict';
// remote-terminals -- what the PHONE may READ about the PC terminals (read-only, no write path here):
//   listSessions   : each terminal with the AI CLI detected in it, its project, size, start time, last output time
//   bufferTail     : the recent raw output the server already keeps per terminal (so a phone that connects late is not blank)
//   commandHistory : the instructions previously sent FROM A PHONE (the audit log of lib/remote-command.js), with their outcome
// Never exposed: absolute folder paths (only the project name or the last folder name), session ids, anything about other devices.
// Writing to a terminal stays exclusively in lib/remote-command.js (one line, approved on the PC unless the owner chose 'auto').
const fs = require('fs');
const path = require('path');

const MAX_BUFFER = 100000;
const MIN_BUFFER = 1000;
const norm = (p) => String(p || '').replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();

// Project of a terminal: the configured repository whose folder contains its working directory (longest match), else the folder's own name.
function projectOf(cwd, repos) {
  const c = norm(cwd);
  if (!c) return null;
  let best = null;
  for (const [name, p] of Object.entries(repos && typeof repos === 'object' ? repos : {})) {
    const r = norm(p);
    if (!r) continue;
    if ((c === r || c.startsWith(r + '\\')) && (!best || r.length > best.len)) best = { name, len: r.length };
  }
  if (best) return best.name;
  const last = path.win32.basename(String(cwd).replace(/[\\/]+$/, ''));
  return last || null;
}

function listSessions({ terminals, termAiMeta, repos, now = Date.now() }) {
  const out = [];
  for (const [id, t] of terminals instanceof Map ? terminals : new Map()) {
    const meta = termAiMeta instanceof Map ? termAiMeta.get(id) : null;
    out.push({
      id: String(id), label: t.label || null, project: projectOf(t.cwd, repos), cols: t.cols || null, rows: t.rows || null,
      ai: meta && meta.cli ? { cli: String(meta.cli), launched: !!meta.launched, since: meta.updatedAt || null } : null,
      startedAt: t.startedAt || null, lastOutputAt: t.lastOutputAt || null,
      buffered: String(t.outputBuffer || '').length, total: t.outputTotal || 0, now,
    });
  }
  return out;
}

function bufferTail(t, max) {
  if (!t) return { ok: false, code: 'UNKNOWN_TERMINAL' };
  const n = Math.min(Math.max(parseInt(max, 10) || 60000, MIN_BUFFER), MAX_BUFFER);
  const buf = String(t.outputBuffer || '');
  const total = t.outputTotal || 0;
  let data = buf.slice(-n);
  const truncated = buf.length > n || total > buf.length;
  // A tail cut in the middle of an escape sequence would print garbage ("[31m..."): start on a line boundary.
  if (truncated) { const i = data.indexOf('\n'); if (i >= 0 && i < 4000) data = data.slice(i + 1); }
  return { ok: true, data, endTotal: total, truncated, chars: data.length };
}

// An instruction sent from a phone may contain a secret (an API key pasted into a prompt, a password). The audit log keeps it as typed, but it must
// never be shown again on a screen: known key formats, "Bearer ..." headers, "password=..." pairs and long opaque letter+digit strings are masked.
const MASK = '[secret masqué]';
const SECRET_PATTERNS = [
  /\b(?:AIza|AQ\.|sk-|sk_live_|pk_live_|ghp_|gho_|ghs_|github_pat_|xox[abprs]-|glpat-|ya29\.|AKIA|ASIA)[A-Za-z0-9_\-.]{10,}/g,
  /\b(?:Bearer|Basic)\s+[A-Za-z0-9\-._~+/]{12,}=*/gi,
  /\b(?:api[_-]?key|apikey|token|secret|passwd|password|mot de passe|cl[eé])\s*[:=]\s*(?!\[secret masqué\])\S{6,}/gi,
  /\b(?![0-9a-f]{32,}\b)(?=[A-Za-z0-9_-]*[A-Za-z])(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{32,}\b/g,
];
function redact(text) { let t = String(text == null ? '' : text); for (const re of SECRET_PATTERNS) t = t.replace(re, MASK); return t; }

// The audit log is append-only JSON lines. Read only its tail; skip anything unreadable.
function commandHistory(file, { termId = null, limit = 40 } = {}) {
  const max = Math.min(Math.max(parseInt(limit, 10) || 40, 1), 200);
  let text = '';
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const size = fs.fstatSync(fd).size, len = Math.min(size, 262144), buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, size - len);
      text = buf.toString('utf8');
    } finally { fs.closeSync(fd); }
  } catch (_) { return { ok: true, items: [], available: false }; }
  const items = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let e; try { e = JSON.parse(line); } catch (_) { continue; }
    if (!e || typeof e.text !== 'string' || !e.at) continue;
    if (termId && e.termId !== termId) continue;
    items.push({ at: e.at, termId: String(e.termId || ''), text: redact(e.text.slice(0, 500)), outcome: String(e.outcome || '') });
  }
  return { ok: true, items: items.slice(-max), available: true };
}

module.exports = { projectOf, listSessions, bufferTail, commandHistory, redact, MAX_BUFFER };
