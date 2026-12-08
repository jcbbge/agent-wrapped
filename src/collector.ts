import * as fs from 'node:fs';
import path from 'node:path';
import { homedir } from 'node:os';
import { createHash, randomBytes } from 'node:crypto';
import { ampJSON } from './sources/amp.js';
import { summarize } from './analysis.js';
import type { Document, Options, SourceAdapter } from './types.js';

export const MAX_BYTES = 5 * 1024 * 1024, MAX_ENTRIES = 1000, MAX_DEPTH = 3;
// New harness/store mappings belong here; discovery and the reading object stay generic.
export const ADAPTERS: readonly SourceAdapter[] = [ampJSON];
const forbidden = new Set(['auth.json', 'secrets.json', 'credentials.json', 'settings.json', 'config.json']);
const credentials = new Set(['.ssh', '.aws', '.gnupg', '.azure', '.kube']);
const allowedName = (s: string) => !s.startsWith('.') && !forbidden.has(s.toLowerCase());
const fingerprint = (s: fs.BigIntStats) => [s.dev, s.ino, s.size, s.mtimeNs, s.ctimeNs].join(':');
type Audit = {operation: string; reason?: string; root?: number; source?: number; sha256?: string};
interface Candidate {root: string; relative: string; stamp: string; size: number; rootIdentity: string}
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
  readonly context: string;
  private candidates = new Map<string, Candidate>();
  private generation: string | null = null;
  audit: Audit[] = [];
  constructor(roots: string[], context = 'this-machine') {
    this.roots = roots.map(p => path.resolve(p === '~' ? homedir() : /^[~][\\/]/.test(p) ? path.join(homedir(), p.slice(2)) : p));
    this.context = context;
  }
  plan() {
    return {roots: this.roots, context: this.context, operations: [
      `List approved folders, at most ${MAX_DEPTH} levels and ${MAX_ENTRIES} entries total.`,
      'Inspect names, file sizes and modification metadata only. Do not open conversation bodies.',
      'Offer non-hidden .json files; omit credential/config filenames, symbolic links and junctions.',
      `Only after a separate approval: read selected files, up to ${MAX_BYTES / 1024 / 1024} MiB each.`,
      'Compose an in-memory private report; write only when you explicitly save it.'
    ], never: 'No whole-disk scan, shell startup files, executables, SSH, remote hosts, cloud queries, uploads, telemetry or models.',
    support: 'Harness-agnostic collector and report. First source adapter: observed Amp CLI JSON and invented fixtures. Other stores need adapters.',
    boundary: 'Portable link/junction and identity checks; changed files require rediscovery. Not an OS sandbox or an atomic defense against hostile concurrent filesystem changes.'};
  }
  discover(approved: unknown = false) {
    if (approved !== true) throw Error('Approve the discovery scope first.');
    this.candidates.clear(); this.audit = []; this.generation = randomBytes(18).toString('base64url');
    const seen = new Set<string>();
    let budget = MAX_ENTRIES;
    for (const [index, root] of this.roots.entries()) {
      this.audit.push({operation: 'approved-root', root: index + 1});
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
              if (!allowedName(entry.name)) { this.audit.push({operation: 'skip', reason: 'hidden or protected name'}); continue; }
              if (entry.isSymbolicLink()) { this.audit.push({operation: 'skip', reason: 'link or junction'}); continue; }
              const file = path.join(folder, entry.name);
              const st = checkComponents(file);
              if (st.isDirectory()) {
                if (depth < MAX_DEPTH - 1) stack.push([file, depth + 1]);
                else this.audit.push({operation: 'limit', reason: 'depth limit; deeper files not inspected'});
              } else if (st.isFile() && entry.name.toLowerCase().endsWith('.json')) {
                const identity = st.ino === 0n ? fs.realpathSync(file) : `${st.dev}:${st.ino}`;
                if (seen.has(identity)) { this.audit.push({operation: 'skip', reason: 'same physical file'}); continue; }
                seen.add(identity);
                if (st.size > BigInt(MAX_BYTES)) { this.audit.push({operation: 'skip', reason: 'file exceeds limit'}); continue; }
                this.candidates.set(randomBytes(18).toString('base64url'), {root, relative: path.relative(root, file), stamp: fingerprint(st), size: Number(st.size), rootIdentity});
              }
            }
          } catch { this.audit.push({operation: 'skip-folder', reason: 'unavailable, denied, changed or linked'}); }
          finally { dir?.closeSync(); }
        }
        if (budget === 0) this.audit.push({operation: 'limit', reason: 'entry budget reached; discovery incomplete'});
      } catch { this.audit.push({operation: 'skip-root', root: index + 1, reason: 'unavailable, denied or linked'}); }
    }
    return {generation: this.generation, candidates: [...this.candidates].map(([id, c]) => ({id, name: c.relative,
      root: this.roots.indexOf(c.root) + 1, bytes: c.size, adapter: 'Conversation JSON candidate (not inspected)'})), audit: this.audit};
  }
  revoke() {
    this.candidates.clear(); this.generation = null;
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
    if (!Array.isArray(selected) || !selected.length || selected.some(k => typeof k !== 'string' || !this.candidates.has(k))) throw Error('Select currently discovered files.');
    const documents: Document[] = [], skips: {source: number; reason: string}[] = [];
    const keys = [...new Set<string>(selected)];
    for (const [i, key] of keys.entries()) {
      try {
        const raw = this.read(this.candidates.get(key)!);
        const data: unknown = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(raw));
        const adapter = ADAPTERS.find(a => a.accepts(data));
        if (!adapter) throw Error('Unsupported source');
        documents.push(adapter.parse(data, i + 1));
        this.audit.push({operation: 'read-selected', source: i + 1, sha256: createHash('sha256').update(raw).digest('hex')});
      } catch {
        skips.push({source: i + 1, reason: 'Unreadable, changed, invalid JSON, or unsupported message schema; not counted'});
        this.audit.push({operation: 'skip-selected', source: i + 1});
      }
    }
    return summarize(documents, skips, keys.length, options);
  }
}
