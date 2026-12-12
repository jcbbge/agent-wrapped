import * as fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { homedir } from 'node:os';
import { createHash, randomBytes } from 'node:crypto';
import { ampJSON } from './sources/amp.js';
import { claudeJSONL } from './sources/claude.js';
import { codexJSONL } from './sources/codex.js';
import { droidJSONL } from './sources/droid.js';
import { listOpenCodeSessions, openOpenCodeDatabase, readOpenCodeSession } from './sources/opencode.js';
import { piJSONL } from './sources/pi.js';
import { slateJSONL } from './sources/slate.js';
import { summarize } from './analysis.js';
import type { Document, Options, SourceAdapter } from './types.js';
import type { Location, LocationFormat } from './locations.js';

export const MAX_BYTES = 5 * 1024 * 1024, MAX_DATABASE_BYTES = 256 * 1024 * 1024, MAX_ENTRIES = 1000, MAX_DEPTH = 5;
// New harness/store mappings belong here; discovery and the reading object stay generic.
export const ADAPTERS: readonly SourceAdapter[] = [ampJSON, codexJSONL, claudeJSONL, droidJSONL, piJSONL, slateJSONL];
const forbidden = /^(?:auth|secrets|credentials|settings|config|history)\.jsonl?$/i;
const credentials = new Set(['.ssh', '.aws', '.gnupg', '.azure', '.kube']);
const allowedName = (s: string) => !s.startsWith('.') && !forbidden.test(s);
const fingerprint = (s: fs.BigIntStats) => [s.dev, s.ino, s.size, s.mtimeNs, s.ctimeNs].join(':');
type Audit = {operation: string; reason?: string; root?: number; source?: number; sha256?: string};
interface Candidate {root: string; relative: string; stamp: string; size: number; rootIdentity: string; format: LocationFormat; sessionId?: string; name?: string}
interface Coverage {root: number; label: string; status: 'searched' | 'missing' | 'unavailable' | 'limited'; candidates: number; omitted: number}
function checkComponents(target: string): fs.BigIntStats {
  const parsed = path.parse(target);
  let current = parsed.root, st = fs.lstatSync(current, {bigint: true});
  for (const part of target.slice(parsed.root.length).split(path.sep).filter(Boolean)) {
    if (credentials.has(part.toLowerCase())) throw Error('Credential directory');
    current = path.join(current, part);
    st = fs.lstatSync(current, {bigint: true});
    // Node reports Windows symbolic links AND junctions through lstat, not stat.
    if (st.isSymbolicLink()) throw Error('Linked path component');
  }
  return st;
}
export class Collector {
  readonly roots: string[];
  readonly locations: Location[];
  readonly context: string;
  private candidates = new Map<string, Candidate>();
  private generation: string | null = null;
  private coverage: Coverage[] = [];
  audit: Audit[] = [];
  constructor(roots: readonly (string | Location)[], context = 'this-machine') {
    this.locations = roots.map((r, i) => {
      const spec: Location = typeof r === 'string' ? {path: r, label: `Extra folder ${i + 1}`, depth: MAX_DEPTH, format: 'exports'} : r;
      const p = spec.path;
      return {...spec, path: path.resolve(p === '~' ? homedir() : /^[~][\\/]/.test(p) ? path.join(homedir(), p.slice(2)) : p)};
    });
    this.roots = this.locations.map(r => r.path);
    this.context = context;
  }
  plan() {
    return {roots: this.roots, locations: this.locations.map((r, i) => ({...r, id: `root-${i + 1}`})), context: this.context, operations: [
      `List only checked locations, with each displayed depth limit and ${MAX_ENTRIES} entries total.`,
      'Inspect names, file sizes and modification metadata only. OpenCode metadata discovery additionally reads only opaque session IDs and timestamps from its session index; it never reads message rows or bodies.',
      'Offer supported non-hidden JSON/JSONL or the exact OpenCode database file; omit credential/config/history files, symbolic links and junctions. Compressed logs are not supported.',
      `Only after a separate approval: read selected JSON/JSONL files up to ${MAX_BYTES / 1024 / 1024} MiB, or one selected OpenCode session from a database up to ${MAX_DATABASE_BYTES / 1024 / 1024} MiB.`,
      'Compose an in-memory private report; write only when you explicitly save it.'
    ], never: 'No whole-disk scan, shell startup files, executables, SSH, remote hosts, cloud queries, uploads, telemetry or models.',
    support: 'Claude Code, Codex, Factory Droid, OpenCode, Slate and pi.dev local histories, plus Amp JSON exports. Proposed locations are not proof that an app is installed. Missing, inaccessible, unsupported, oversized and bounded-out history stays unknown; no account-wide or annual coverage is implied.',
    boundary: 'Portable link/junction and identity checks; changed files require rediscovery. Not an OS sandbox or an atomic defense against hostile concurrent filesystem changes.'};
  }
  discover(approved: unknown = false, selectedRoots: unknown = this.locations.map((_, i) => `root-${i + 1}`)) {
    if (approved !== true) throw Error('Approve the discovery scope first.');
    const ids = this.locations.map((_, i) => `root-${i + 1}`);
    if (!Array.isArray(selectedRoots) || !selectedRoots.length || selectedRoots.some(k => typeof k !== 'string' || !ids.includes(k))) throw Error('Choose proposed locations first.');
    this.candidates.clear(); this.audit = []; this.generation = randomBytes(18).toString('base64url');
    this.coverage = [];
    const seen = new Set<string>();
    let budget = MAX_ENTRIES;
    for (const [index, root] of this.roots.entries()) {
      if (!selectedRoots.includes(ids[index])) continue;
      const spec = this.locations[index];
      const coverage: Coverage = {root: index + 1, label: spec.label, status: 'searched', candidates: 0, omitted: 0};
      this.coverage.push(coverage);
      this.audit.push({operation: 'approved-root', root: index + 1});
      if (!budget) { coverage.status = 'limited'; this.audit.push({operation: 'limit', root: index + 1, reason: 'entry budget reached; location not inspected'}); continue; }
      try {
        const rootStat = checkComponents(root);
        if (!rootStat.isDirectory()) throw Error('Not a directory');
        const rootIdentity = `${rootStat.dev}:${rootStat.ino}`;
        const stack: [string, number][] = [[root, 0]];
        while (stack.length && budget > 0) {
          const [folder, depth] = stack.pop()!;
          let dir: fs.Dir | undefined;
          try {
            if (!checkComponents(folder).isDirectory()) throw Error('Changed directory');
            // opendir streams entries: do not load a huge folder to impose a small limit.
            dir = fs.opendirSync(folder);
            while (budget > 0) {
              const entry = dir.readSync();
              if (!entry) break;
              budget--;
              if (!allowedName(entry.name)) { coverage.omitted++; this.audit.push({operation: 'skip', reason: 'hidden or protected name'}); continue; }
              if (entry.isSymbolicLink()) { coverage.omitted++; this.audit.push({operation: 'skip', reason: 'link or junction'}); continue; }
              const file = path.join(folder, entry.name);
              const st = checkComponents(file);
              if (st.isDirectory()) {
                if (depth < spec.depth - 1) stack.push([file, depth + 1]);
                else { coverage.status = 'limited'; coverage.omitted++; this.audit.push({operation: 'limit', reason: 'depth limit; deeper files not inspected'}); }
              } else if (st.isFile() && spec.format === 'opencode' && entry.name.toLowerCase() === 'opencode.db') {
                const identity = st.ino === 0n ? fs.realpathSync(file) : `${st.dev}:${st.ino}`;
                if (seen.has(identity)) { coverage.omitted++; this.audit.push({operation: 'skip', reason: 'same physical file'}); continue; }
                seen.add(identity);
                if (st.size > BigInt(MAX_DATABASE_BYTES)) { coverage.status = 'limited'; coverage.omitted++; this.audit.push({operation: 'skip', reason: 'database exceeds limit'}); continue; }
                const available = Math.max(0, MAX_ENTRIES - this.candidates.size);
                const found = listOpenCodeSessions(file, available);
                if (found.limited) { coverage.status = 'limited'; coverage.omitted++; this.audit.push({operation: 'limit', reason: 'OpenCode session listing limit reached'}); }
                for (const [sessionIndex, session] of found.sessions.entries()) {
                  const date = session.updated === null || !Number.isFinite(new Date(session.updated).getTime()) ? 'date unavailable' : new Date(session.updated).toISOString().slice(0, 10);
                  this.candidates.set(randomBytes(18).toString('base64url'), {root, relative: path.relative(root, file), stamp: fingerprint(st), size: Number(st.size), rootIdentity,
                    format: spec.format, sessionId: session.id, name: `OpenCode conversation ${sessionIndex + 1} · ${date}`});
                  coverage.candidates++;
                }
              } else if (st.isFile() && (spec.format === 'exports' ? /\.jsonl?$/i.test(entry.name) : spec.format !== 'opencode' && /\.jsonl$/i.test(entry.name))) {
                const identity = st.ino === 0n ? fs.realpathSync(file) : `${st.dev}:${st.ino}`;
                if (seen.has(identity)) { coverage.omitted++; this.audit.push({operation: 'skip', reason: 'same physical file'}); continue; }
                seen.add(identity);
                if (st.size > BigInt(MAX_BYTES)) { coverage.status = 'limited'; coverage.omitted++; this.audit.push({operation: 'skip', reason: 'file exceeds limit'}); continue; }
                if (this.candidates.size >= MAX_ENTRIES) { coverage.status = 'limited'; coverage.omitted++; this.audit.push({operation: 'limit', reason: 'candidate limit reached'}); continue; }
                this.candidates.set(randomBytes(18).toString('base64url'), {root, relative: path.relative(root, file), stamp: fingerprint(st), size: Number(st.size), rootIdentity, format: spec.format});
                coverage.candidates++;
              } else { coverage.omitted++; if (/\.jsonl\.(?:zst|gz)$/i.test(entry.name)) { coverage.status = 'limited'; this.audit.push({operation: 'skip', reason: 'compressed transcript unsupported'}); } }
            }
          } catch { coverage.status = 'limited'; this.audit.push({operation: 'skip-folder', reason: 'unavailable, denied, changed or linked'}); }
          finally { dir?.closeSync(); }
        }
        if (budget === 0) { coverage.status = 'limited'; this.audit.push({operation: 'limit', reason: 'entry budget reached; discovery incomplete'}); }
      } catch (error) {
        coverage.status = error instanceof Error && 'code' in error && error.code === 'ENOENT' ? 'missing' : 'unavailable';
        this.audit.push({operation: 'skip-root', root: index + 1, reason: 'missing, unavailable, denied or linked'});
      }
    }
    return {generation: this.generation, candidates: [...this.candidates].map(([id, c]) => ({id, name: c.name ?? c.relative,
      root: this.roots.indexOf(c.root) + 1, bytes: c.format === 'opencode' ? null : c.size, adapter: c.format === 'opencode' ? 'OpenCode SQLite session (metadata only)' : 'JSON/JSONL candidate (not inspected)'})), coverage: this.coverage, audit: this.audit};
  }
  revoke() {
    this.candidates.clear(); this.generation = null; this.coverage = [];
    this.audit.push({operation: 'revoked', reason: 'All previous source selections invalidated'});
  }
  private read(c: Candidate): Buffer {
    const file = path.join(c.root, c.relative);
    const verify = () => {
      const root = checkComponents(c.root);
      if (`${root.dev}:${root.ino}` !== c.rootIdentity || fingerprint(checkComponents(file)) !== c.stamp) throw Error('Changed source');
    };
    verify();
    const flags = fs.constants.O_RDONLY | (process.platform === 'win32' ? 0 : fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    const fd = fs.openSync(file, flags);
    try {
      const st = fs.fstatSync(fd, {bigint: true});
      if (!st.isFile() || fingerprint(st) !== c.stamp) throw Error('Changed source');
      verify();
      const bytes = Buffer.alloc(MAX_BYTES + 1);
      let size = 0, read = 0;
      do { read = fs.readSync(fd, bytes, size, bytes.length - size, null); size += read; } while (read && size < bytes.length);
      if (size > MAX_BYTES || fingerprint(fs.fstatSync(fd, {bigint: true})) !== c.stamp) throw Error('Changed source or size');
      verify();
      return bytes.subarray(0, size);
    } finally { fs.closeSync(fd); }
  }
  analyze(selected: unknown, generation: unknown, approved: unknown = false, options: Options = {}) {
    if (approved !== true || !this.generation || generation !== this.generation) throw Error('Approve reading after current discovery.');
    if (!Array.isArray(selected) || !selected.length || selected.some(k => typeof k !== 'string' || !this.candidates.has(k))) throw Error('Select currently discovered sources.');
    const documents: Document[] = [], skips: {source: number; reason: string}[] = [];
    const keys = [...new Set<string>(selected)], databases = new Map<string, DatabaseSync>();
    try {
      for (const [i, key] of keys.entries()) {
        try {
          const candidate = this.candidates.get(key)!;
          if (candidate.format === 'opencode') {
            const file = path.join(candidate.root, candidate.relative);
            const verify = () => {
              const root = checkComponents(candidate.root);
              if (`${root.dev}:${root.ino}` !== candidate.rootIdentity || fingerprint(checkComponents(file)) !== candidate.stamp) throw Error('Changed source');
            };
            verify();
            let db = databases.get(file);
            if (!db) { db = openOpenCodeDatabase(file); databases.set(file, db); }
            const parsed = readOpenCodeSession(db, candidate.sessionId!, i + 1, MAX_BYTES);
            verify();
            documents.push(parsed.document);
            this.audit.push({operation: 'read-selected', source: i + 1, sha256: parsed.sha256});
            continue;
          }
          const raw = this.read(candidate);
          const text = new TextDecoder('utf-8', {fatal: true}).decode(raw);
          const data: unknown = /\.jsonl$/i.test(candidate.relative) ? text.split(/\r?\n/).filter(s => s.trim()).map(s => JSON.parse(s)) : JSON.parse(text);
          const adapter = ADAPTERS.find(a => a.accepts(data));
          if (!adapter) throw Error('Unsupported source');
          documents.push(adapter.parse(data, i + 1));
          this.audit.push({operation: 'read-selected', source: i + 1, sha256: createHash('sha256').update(raw).digest('hex')});
        } catch {
          skips.push({source: i + 1, reason: 'Unreadable, changed, invalid/truncated JSON/JSONL, unsupported database schema or message format; not counted. Try a stable copy.'});
          this.audit.push({operation: 'skip-selected', source: i + 1});
        }
      }
    } finally { for (const db of databases.values()) db.close(); }
    const report = summarize(documents, skips, keys.length, options);
    report.coverage = [`Execution context: ${this.context}. This does not cover other machines, WSL or containers.`,
      ...this.coverage.map(c => `${c.label}: ${c.status}; ${c.candidates} candidates offered; ${c.omitted} entries omitted by policy or duplication (deeper contents unknown).`),
      `${keys.length} of ${this.candidates.size} offered sources selected; ${documents.length} parsed. Unselected contents and unsupported/compressed formats are unknown, not zero.`];
    return report;
  }
}
