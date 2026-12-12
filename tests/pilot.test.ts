import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import { syncBuiltinESMExports } from 'node:module';
import { runInNewContext } from 'node:vm';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import { request } from 'node:http';
import { Collector, MAX_BYTES, MAX_ENTRIES, MAX_DEPTH } from '../src/collector.js';
import { knownLocations } from '../src/locations.js';
import { makeServer } from '../src/server.js';
import { render, FIXTURES } from '../src/render.js';
import type { Options } from '../src/types.js';

const fixtures = fileURLToPath(FIXTURES);
let tmp: string, root: string;
beforeEach(() => {
  // Resolve OS aliases such as macOS /var -> /private/var BEFORE approving a root.
  tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'wrapped-'));
  root = path.join(tmp, 'approved space é'); fs.mkdirSync(root);
});
afterEach(() => { mock.restoreAll(); syncBuiltinESMExports(); fs.rmSync(tmp, {recursive: true, force: true}); });
const message = (id: string, text = 'One more thing', extra: Record<string, unknown> = {}) => ({
  messageID: id, role: 'user', authorUserID: 'person-a', content: [{type: 'text', text}], ...extra
});
function write(name: string, messages: unknown[], extra: Record<string, unknown> = {}) {
  const target = path.join(root, name);
  fs.writeFileSync(target, JSON.stringify({id: name, messages, ...extra})); return target;
}
function collect(roots = [root], options: Options = {}) {
  const collector = new Collector(roots), found = collector.discover(true);
  return {collector, found, report: collector.analyze(found.candidates.map(c => c.id), found.generation, true, options)};
}
test('complete invented fixture to offline zine, read-only and no outbound connection', () => {
  const hash = (file: string) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  const originals = fs.readdirSync(fixtures).map(n => path.join(fixtures, n)).map(p => [p, hash(p)]);
  const connection = mock.method(net.Socket.prototype, 'connect', () => { throw Error('No outbound network'); });
  const {report} = collect([fixtures]);
  const html = render(report); connection.mock.restore();
  assert.deepEqual([report.human_messages, report.eligible_messages, report.words, report.threads], [12, 12, 88, 2]);
  assert.deepEqual(report.findings.map(f => f.count), [4, 3, 3, 3]);
  assert.deepEqual(report.buckets, [2, 0, 2, 1, 1, 5]);
  assert.equal(report.missing_times, 1); assert.equal(report.excluded, 4); assert.equal(report.synthetic, true);
  assert.match(html, /Invented fixture edition/); assert.match(html, /Unavailable ≠ zero/);
  assert.doesNotMatch(html, /One more thing: can the button say Save\?|<script src=/);
  assert.ok(!html.includes(fixtures));
  assert.deepEqual(originals, originals.map(([p]) => [p, hash(p)]));
  assert.equal((html.match(/data:font\/ttf;base64,/g) ?? []).length, 3);
});
test('two separate approvals, metadata-only discovery, stale selections and revocation', () => {
  write('one.json', [message('m1')]); const c = new Collector([root]);
  assert.throws(() => c.discover());
  const opened = mock.method(fs, 'openSync', () => { throw Error('No file body open during discovery'); });
  syncBuiltinESMExports();
  const found = c.discover(true); opened.mock.restore(); syncBuiltinESMExports();
  assert.equal(found.candidates.length, 1);
  const keys = found.candidates.map(v => v.id);
  assert.throws(() => c.analyze(keys, found.generation));
  assert.throws(() => c.analyze(['../../outside.json'], found.generation, true));
  assert.throws(() => c.analyze([], found.generation, true));
  const fresh = c.discover(true);
  assert.throws(() => c.analyze(keys, found.generation, true));
  c.revoke(); assert.throws(() => c.analyze(fresh.candidates.map(v => v.id), fresh.generation, true));
});
test('symbolic links, Windows junctions, protected names and linked roots cannot widen scope', () => {
  const good = write('good.json', [message('safe')]);
  const outside = path.join(tmp, 'outside'); fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, 'private.json'), JSON.stringify({id: 'outside', messages: [message('unsafe')]}));
  fs.symlinkSync(outside, path.join(root, 'linked-folder'), process.platform === 'win32' ? 'junction' : 'dir');
  // File symlink creation requires extra privileges on some Windows installations;
  // junction containment above is mandatory on every platform, never skipped.
  if (process.platform !== 'win32') fs.symlinkSync(path.join(outside, 'private.json'), path.join(root, 'link.json'));
  write('auth.json', [message('credential')]); write('.hidden.json', [message('hidden')]);
  const c = new Collector([root]), found = c.discover(true);
  assert.deepEqual(found.candidates.map(v => v.name), ['good.json']);
  // An existing replacement has a distinct identity even on filesystems that
  // immediately recycle an unlinked inode within the same timestamp tick.
  fs.unlinkSync(good); fs.renameSync(path.join(outside, 'private.json'), good);
  assert.equal(c.analyze(found.candidates.map(v => v.id), found.generation, true).parsed_files, 0);
  const link = path.join(tmp, 'root-link'); fs.symlinkSync(root, link, process.platform === 'win32' ? 'junction' : 'dir');
  assert.equal(new Collector([link]).discover(true).candidates.length, 0);
  const creds = path.join(tmp, '.ssh'); fs.mkdirSync(creds); fs.copyFileSync(good, path.join(creds, 'export.json'));
  assert.equal(new Collector([creds]).discover(true).candidates.length, 0);
});
test('only selected bodies are opened; edits and replaced parent directories reject selection', () => {
  const selected = write('good.json', [message('safe')]); write('private.json', [message('private', 'PRIVATE SENTINEL')]);
  const c = new Collector([root]), found = c.discover(true), key = found.candidates.find(v => v.name === 'good.json')!.id;
  const realOpen = fs.openSync;
  mock.method(fs, 'openSync', (file: fs.PathLike, flags: fs.OpenMode, mode?: fs.Mode) => { assert.notEqual(String(file), path.join(root, 'private.json')); return realOpen(file, flags, mode); }); syncBuiltinESMExports();
  const report = c.analyze([key], found.generation, true);
  assert.equal(report.human_messages, 1); assert.ok(!JSON.stringify(report).includes('PRIVATE SENTINEL'));
  fs.writeFileSync(selected, '{}'); assert.equal(c.analyze([key], found.generation, true).parsed_files, 0);
  mock.restoreAll(); syncBuiltinESMExports();
  fs.renameSync(root, `${root}-original`); fs.symlinkSync(`${root}-original`, root, process.platform === 'win32' ? 'junction' : 'dir');
  assert.equal(c.analyze([key], found.generation, true).parsed_files, 0);
});
test('overlapping roots, hardlinks, stable identities and highest revisions deduplicate', () => {
  const a = write('a.json', [message('shared', undefined, {messageVersion: 1}), message('separate-a')]);
  fs.linkSync(a, path.join(root, 'hardlink.json'));
  write('b.json', [message('shared', 'Changed request', {messageVersion: 2}), message('separate-b'), message('separate-c')]);
  const {report, found} = collect([root, root]);
  assert.equal(found.candidates.length, 2); assert.equal(report.human_messages, 4);
  assert.equal(report.duplicates, 1); assert.equal(report.findings[0].count, 3);
});
test('same-version conflicts exclude personal evidence in either selection order', () => {
  write('a.json', [message('m', 'one more thing', {messageVersion: 2})]);
  write('b.json', [message('m', 'different', {messageVersion: 2})]);
  const c = new Collector([root]), found = c.discover(true), keys = found.candidates.map(v => v.id);
  for (const selection of [keys, [...keys].reverse()]) {
    const r = c.analyze(selection, found.generation, true);
    assert.deepEqual([r.human_messages, r.conflicts], [0, 1]);
  }
});
test('observed native export fields: global IDs, revisions, attribution, hidden/tool/relay context', () => {
  // Invented IDs/prose; field structure observed in this pilot's real native export.
  const native = (id: string, text = 'One more thing', extra: Record<string, unknown> = {}) => ({
    protocolMessageID: id, protocolMessageVersion: 0, messageId: 1, role: 'user', meta: {fromUserID: 'person-a'},
    createdAt: '2026-12-07T20:37:30.250Z', content: [{type: 'text', text}], ...extra
  });
  write('a.json', [native('h1'), native('h2'), native('relay', undefined, {meta: {fromUserID: 'person-a', fromExecutorThreadID: 'other'}}),
    native('tool', undefined, {content: [{type: 'text', text: 'One more thing TOOL SENTINEL'}, {type: 'tool_result'}]}),
    native('hidden', undefined, {content: [{type: 'text', hidden: true, text: 'HIDDEN SENTINEL'}]}),
    native('attachment', undefined, {content: [{type: 'image', mediaType: 'image/png'}]}), native('unattributed', undefined, {meta: null}),
    native('summary', undefined, {role: 'info', content: [{type: 'summary'}]}), native('assistant', undefined, {role: 'assistant'})
  ], {v: 412, creatorUserID: 'person-a'});
  write('b.json', [native('h1', 'Changed request', {protocolMessageVersion: 2}), native('h3'), native('h4')], {v: 413});
  const {report} = collect([root], {quotes: true});
  assert.deepEqual([report.parsed_files, report.human_messages, report.eligible_messages, report.duplicates, report.excluded], [2, 5, 4, 1, 6]);
  assert.deepEqual([report.findings[0].count, report.findings[0].threads], [3, 2]);
  assert.deepEqual(report.span, ['2026-12-07', '2026-12-07']); assert.equal(report.synthetic, false);
  assert.doesNotMatch(render(report), /HIDDEN SENTINEL|TOOL SENTINEL/);
  const invalid: Record<string, unknown> = native('bad'); delete invalid.protocolMessageID;
  write('bad.json', [invalid], {v: 414});
  const bad = collect().report; assert.deepEqual([bad.parsed_files, bad.skips.length, bad.human_messages], [2, 1, 5]);
});
test('prose excludes assistant, tool, relay, automation, marked code/quotes/context; exact word boundaries', () => {
  const excluded = [message('assistant', undefined, {role: 'assistant'}), message('tool', undefined, {role: 'tool'}),
    message('relay', undefined, {sourceThreadID: 'elsewhere'}), message('auto', undefined, {automated: true}),
    message('no-author', undefined, {authorUserID: null}), message('other', undefined, {authorUserID: 'other'}),
    message('summary', undefined, {isSummary: true}), message('origin', undefined, {origin: 'schedule'})];
  const marked = ['```txt\nOne more thing\n```', '`One more thing`', '> One more thing', '“One more thing”', '"One more thing"', "'One more thing'", '‘One more thing’', '<script>One more thing</script>', '<instructions>One more thing</instructions>', 'Thread message metadata: One more thing'];
  write('a.json', [...excluded, ...marked.map((s, i) => message(`marked${i}`, s)), message('true1'), message('false-boundary', 'Someone more things')]);
  write('b.json', [message('true2'), message('true3', 'ONE MORE THING. one more thing')]);
  const {report} = collect([root], {author: 'person-a'});
  assert.deepEqual([report.findings[0].count, report.findings[0].threads, report.excluded], [3, 2, 8]);
  assert.equal(collect().report.human_messages, 0);
});
test('malformed/unknown/invalid revision or role fail closed; sparse evidence invents no persona', () => {
  write('one.json', [message('m', undefined, {content: [{type: 'tool_result', text: 'One more thing'}, {type: 'image', url: 'https://never-fetch.example'}]})]);
  fs.writeFileSync(path.join(root, 'truncated.json'), '{"id":'); fs.writeFileSync(path.join(root, 'unknown.json'), '{"messages":[]}');
  write('no-id.json', [{role: 'user', content: []}]);
  write('bad-version.json', [message('bad', undefined, {messageVersion: -1})]);
  write('bad-role.json', [message('bad', undefined, {role: 'new-unknown-role'})]);
  const {report} = collect();
  assert.deepEqual([report.parsed_files, report.skips.length, report.unknown_blocks, report.eligible_messages], [1, 5, 2, 0]);
  assert.deepEqual(report.findings, []); assert.match(render(report), /No invented persona/);
});
test('local inclusive dates and DST need no OS/Python timezone package; invalid dates reject', () => {
  write('time.json', [message('summer', undefined, {createdAt: '2026-07-01T04:30:00Z'}), message('winter', undefined, {createdAt: '2026-12-01T05:30:00Z'}),
    message('fall1', undefined, {createdAt: '2026-11-01T06:30:00Z'}), message('fall2', undefined, {createdAt: '2026-11-01T07:30:00Z'}),
    message('missing'), message('naive', undefined, {createdAt: '2026-11-01T20:00:00'})]);
  const report = collect().report; assert.deepEqual(report.buckets, [2, 0, 0, 0, 0, 2]); assert.equal(report.missing_times, 2);
  const scoped = collect([root], {start: '2026-06-30', end: '2026-06-30'}).report;
  assert.deepEqual([scoped.human_messages, scoped.outside_period], [1, 5]); assert.deepEqual(scoped.span, ['2026-06-30', '2026-06-30']);
  for (const options of [{start: '2026-02-30'}, {start: '2026-12-01', end: '2026-01-01'}, {timezone: 'not/a-zone'}]) assert.throws(() => collect([root], options));
});
test('redaction and HTML escaping are output properties; excerpts stay off by default', () => {
  const text = 'One more thing: </script><script>alert(1)</script> & email person@example.com token=very-secret sk_ignored /home/person/private C:\\Users\\private https://private.example';
  write('a.json', [message('1', text), message('2', text)]); write('b.json', [message('3', text)]);
  const {report} = collect([root], {quotes: true}); const html = render(report);
  for (const sentinel of ['person@example.com', 'very-secret', '/home/person/private', 'C:\\Users\\private', 'https://private.example', '<script>alert(1)</script>']) assert.ok(!html.includes(sentinel));
  assert.match(html, /\[email removed\]/); assert.match(html, /&amp;/); assert.doesNotMatch(render(collect().report), /alert\(1\)/);
  report.findings[0].evidence[0].excerpt = '<img src=x onerror="alert(1)">';
  assert.match(render(report), /&lt;img/); assert.doesNotMatch(render(report), /<img src=x/);
});
test('size, depth and total entry limits never expand missing roots or open oversized files', () => {
  const large = fs.openSync(path.join(root, 'too-big.json'), 'w'); fs.ftruncateSync(large, MAX_BYTES + 1); fs.closeSync(large);
  const deep = path.join(root, ...Array.from({length: MAX_DEPTH}, (_, i) => `level-${i}`)); fs.mkdirSync(deep, {recursive: true}); fs.writeFileSync(path.join(deep, 'deep.json'), '{}');
  const found = new Collector([root, path.join(root, 'missing')]).discover(true);
  assert.equal(found.candidates.length, 0); assert.ok(found.audit.some(a => a.operation === 'limit')); assert.ok(found.audit.some(a => a.operation === 'skip-root'));
  for (let i = 0; i < MAX_ENTRIES + 5; i++) fs.writeFileSync(path.join(root, `file-${i}.json`), '{}');
  const bounded = new Collector([root]).discover(true);
  assert.ok(bounded.candidates.length <= MAX_ENTRIES); assert.ok(bounded.audit.some(a => a.reason?.includes('entry budget')));
});
test('HTTP consent, Host/Origin/CSRF, per-browser sessions, revocation and complete collector path', async () => {
  const server = makeServer([fixtures]); server.listen(0, '127.0.0.1'); await once(server, 'listening');
  try {
    const address = server.address(); assert.ok(address && typeof address !== 'string');
    const url = `http://127.0.0.1:${address.port}`;
    const initial = await fetch(url), cookie = initial.headers.get('set-cookie')!.split(';')[0];
    const token = (await initial.text()).match(/name="wrapped-token" content="([^"]+)"/)![1];
    const post = (route: string, data: unknown, extra = {}) => fetch(url + route, {method: 'POST', headers: {'Content-Type': 'application/json', Cookie: cookie, 'X-Wrapped-Token': token, ...extra}, body: JSON.stringify(data)});
    assert.equal((await post('/api/discover', {approved: true}, {Origin: 'https://evil.example'})).status, 403);
    // Some fetch versions silently discard a Host override; send real HTTP.
    const hostile = await new Promise<number | undefined>((resolve, reject) => {
      const req = request(url + '/api/discover', {method: 'POST', headers: {Host: 'evil.example'}}, res => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
      req.on('error', reject); req.end('{"approved":true}');
    });
    assert.equal(hostile, 403);
    assert.equal((await post('/api/discover', {approved: true}, {'X-Wrapped-Token': 'wrong'})).status, 403);
    assert.equal((await post('/api/discover', {approved: false})).status, 400);
    assert.equal((await post('/api/discover', {approved: true})).status, 400);
    assert.equal((await post('/api/discover', {approved: true, roots: ['../../unapproved']})).status, 400);
    const found = await (await post('/api/discover', {approved: true, roots: ['root-1']})).json() as ReturnType<Collector['discover']>;
    const data = {approved: true, generation: found.generation, selected: found.candidates.map(c => c.id)};
    const analyzed = await post('/api/analyze', data); assert.equal(analyzed.status, 200);
    assert.equal((await analyzed.json()).report.human_messages, 12);
    const edition = await fetch(url + '/edition', {headers: {Cookie: cookie}}); assert.equal(edition.status, 200); assert.match(await edition.text(), /Invented fixture edition/);
    assert.equal((await fetch(url + '/edition')).status, 404);
    assert.equal((await post('/api/revoke', {})).status, 200); assert.equal((await post('/api/analyze', data)).status, 400);
    assert.equal((await fetch(url + '/edition', {headers: {Cookie: cookie}})).status, 404);
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
});
test('packed offline install: default known locations, extra exports and three-source zine from a Unicode/space path', {timeout: 60000}, async () => {
  const project = fileURLToPath(new URL('../../', import.meta.url));
  const npm = process.env.npm_execpath; assert.ok(npm, 'Run tests through npm test');
  const pack = spawnSync(process.execPath, [npm, 'pack', '--ignore-scripts', '--json', '--pack-destination', tmp], {cwd: project, encoding: 'utf8'});
  assert.equal(pack.status, 0, pack.stderr); const packed = JSON.parse(pack.stdout)[0];
  const install = spawnSync(process.execPath, [npm, 'install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', path.join(tmp, packed.filename)], {cwd: root, encoding: 'utf8'});
  assert.equal(install.status, 0, install.stderr);
  const cli = path.join(root, 'node_modules', 'agent-wrapped', 'dist', 'src', 'cli.js');
  const badScope = spawnSync(process.execPath, [cli, '--demo', '--root', root], {cwd: root, encoding: 'utf8'}); assert.equal(badScope.status, 1); assert.match(badScope.stderr, /invented histories only/);
  const examples = fileURLToPath(new URL('../../assets/examples/', import.meta.url));
  // Node 22's Windows recursive cp mangles this Unicode destination. Seed files
  // directly; keep the actual Unicode install/discovery/read assertions intact.
  for (const relative of ['claude/projects/invented-studio/session.jsonl', 'codex/sessions/2026/12/08/rollout-studio.jsonl', 'codex/archived_sessions/rollout-archive.jsonl']) {
    const target = path.join(root, `.${relative}`);
    fs.mkdirSync(path.dirname(target), {recursive: true});
    fs.copyFileSync(path.join(examples, relative), target);
  }
  const exports = path.join(root, 'chosen exports'); fs.mkdirSync(exports);
  for (const name of fs.readdirSync(fixtures)) fs.copyFileSync(path.join(fixtures, name), path.join(exports, name));
  const child = spawn(process.execPath, [cli, '--root', exports, '--port', '0'], {cwd: root, stdio: ['ignore', 'pipe', 'pipe'],
    env: {...process.env, HOME: root, USERPROFILE: root, CLAUDE_CONFIG_DIR: '', CODEX_HOME: '', XDG_DATA_HOME: path.join(root, '.local', 'share'), PI_CODING_AGENT_SESSION_DIR: ''}});
  try {
    const url = await new Promise<string>((resolve, reject) => {
      let output = '';
      const timer = setTimeout(() => reject(Error('CLI startup timed out')), 10000);
      child.stdout.on('data', chunk => { output += chunk; const match = output.match(/http:\/\/127\.0\.0\.1:\d+/); if (match) { clearTimeout(timer); resolve(match[0]); } });
      child.once('exit', code => { clearTimeout(timer); reject(Error(`CLI exited ${code}: ${output}`)); });
    });
    const page = await fetch(url), cookie = page.headers.get('set-cookie')!.split(';')[0], html = await page.text();
    assert.match(html, /data:font\/ttf;base64,/);
    const token = html.match(/name="wrapped-token" content="([^"]+)"/)![1];
    const post = async (route: string, data: unknown) => {
      const res = await fetch(url + route, {method: 'POST', headers: {Cookie: cookie, 'X-Wrapped-Token': token}, body: JSON.stringify(data)}); assert.equal(res.status, 200); return res.json();
    };
    const plan = await (await fetch(url + '/api/plan', {headers: {Cookie: cookie}})).json();
    assert.equal(plan.locations.length, 8);
    const found = await post('/api/discover', {approved: true, roots: plan.locations.map((r: {id: string}) => r.id)});
    assert.equal(found.candidates.length, 5, JSON.stringify({locations: plan.locations, coverage: found.coverage, audit: found.audit}));
    const result = await post('/api/analyze', {approved: true, localOperator: true, generation: found.generation, selected: found.candidates.map((c: {id: string}) => c.id)});
    assert.deepEqual([result.report.words, result.report.human_messages, result.report.threads], [125, 19, 5]);
    assert.deepEqual(result.report.findings.map((f: {count: number}) => f.count), [7, 5, 5, 5]);
    assert.deepEqual(new Set(result.report.formats), new Set(['Amp JSON', 'Claude Code JSONL', 'Codex rollout JSONL']));
    const edition = await fetch(url + '/edition', {headers: {Cookie: cookie}}); assert.match(await edition.text(), /Invented fixture edition/);
  } finally { const exited = once(child, 'exit'); child.kill(); await exited; }
});

function jsonl(name: string, rows: unknown[]) {
  const file = path.join(root, name); fs.mkdirSync(path.dirname(file), {recursive: true});
  fs.writeFileSync(file, `${rows.map(r => JSON.stringify(r)).join('\r\n')}\r\n\r\n`); return file;
}
const claude = (uuid: string, content: unknown = 'One more thing', extra: Record<string, unknown> = {}) => ({
  type: 'user', uuid, sessionId: 'claude-a', userType: 'external', timestamp: '2026-11-01T06:30:00Z',
  message: {role: 'user', content}, ...extra
});
const codexMeta = (id: string, extra: Record<string, unknown> = {}) => ({type: 'session_meta', payload: {id, source: 'cli', ...extra}});
const codexInput = (message = 'One more thing', timestamp = '2026-11-01T07:30:00Z', extra: Record<string, unknown> = {}) => ({
  type: 'event_msg', timestamp, payload: {type: 'user_message', message, ...extra}
});
test('known locations are proposals only, with portable defaults, configured installs and Windows case deduplication', () => {
  const probe = mock.method(fs, 'lstatSync', () => { throw Error('No filesystem probing before approval'); }); syncBuiltinESMExports();
  const posix = knownLocations('/Users/Example Space é', {CLAUDE_CONFIG_DIR: '~/other claude', CODEX_HOME: '/opt/other codex'}, 'darwin');
  assert.deepEqual(posix.map(r => r.path), ['/Users/Example Space é/.claude/projects', '/Users/Example Space é/other claude/projects',
    '/Users/Example Space é/.codex/sessions', '/Users/Example Space é/.codex/archived_sessions', '/opt/other codex/sessions', '/opt/other codex/archived_sessions',
    '/Users/Example Space é/.factory/sessions', '/Users/Example Space é/.local/share/opencode', '/Users/Example Space é/.local/share/slate/trace', '/Users/Example Space é/.pi/agent/sessions']);
  const win = knownLocations('C:\\Users\\Example Space é', {CLAUDE_CONFIG_DIR: 'c:\\users\\EXAMPLE SPACE é\\.claude', CODEX_HOME: 'D:\\Other Codex'}, 'win32');
  assert.deepEqual(win.map(r => r.path), ['C:\\Users\\Example Space é\\.claude\\projects', 'C:\\Users\\Example Space é\\.codex\\sessions',
    'C:\\Users\\Example Space é\\.codex\\archived_sessions', 'D:\\Other Codex\\sessions', 'D:\\Other Codex\\archived_sessions',
    'C:\\Users\\Example Space é\\.factory\\sessions', 'C:\\Users\\Example Space é\\.local\\share\\opencode', 'C:\\Users\\Example Space é\\.local\\share\\slate\\trace', 'C:\\Users\\Example Space é\\.pi\\agent\\sessions']);
  const configured = knownLocations('/Users/Example Space é', {XDG_DATA_HOME: '~/custom data', PI_CODING_AGENT_SESSION_DIR: '/custom/pi-sessions'}, 'darwin');
  assert.equal(configured[4].path, '/Users/Example Space é/custom data/opencode'); assert.equal(configured[5].path, '/Users/Example Space é/custom data/slate/trace');
  assert.equal(configured[6].path, '/custom/pi-sessions');
  const c = new Collector(posix); assert.equal(c.plan().locations.length, 10); assert.equal(probe.mock.callCount(), 0);
});
test('only checked locations are inspected; known project/date layouts, overlaps and missing/limited coverage survive into the zine', () => {
  const home = path.join(root, 'home'), known = knownLocations(home, {});
  const a = path.join(known[0].path, 'project-a'), b = path.join(known[0].path, 'project-b');
  fs.mkdirSync(a, {recursive: true}); fs.mkdirSync(b);
  fs.writeFileSync(path.join(a, 'a.jsonl'), JSON.stringify(claude('a')));
  fs.writeFileSync(path.join(b, 'b.jsonl'), JSON.stringify(claude('b', 'Other project', {sessionId: 'claude-b'})));
  fs.mkdirSync(path.join(a, 'subagents'), {recursive: true}); fs.writeFileSync(path.join(a, 'subagents', 'not-offered.jsonl'), '{}');
  const date = path.join(known[1].path, '2026', '12', '08'); fs.mkdirSync(date, {recursive: true});
  fs.writeFileSync(path.join(date, 'rollout.jsonl'), [codexMeta('codex-a'), codexInput()].map(r => JSON.stringify(r)).join('\n'));
  fs.writeFileSync(path.join(date, 'rollout-old.jsonl.zst'), 'not opened');
  fs.writeFileSync(path.join(date, 'auth.jsonl'), 'not opened');
  const c = new Collector([...known, b]);
  const stat = fs.lstatSync;
  mock.method(fs, 'lstatSync', (...args: Parameters<typeof fs.lstatSync>) => {
    assert.ok(!String(args[0]).startsWith(known[1].path), 'Unchecked Codex location must not be probed'); return stat(...args);
  });
  const open = mock.method(fs, 'openSync', () => { throw Error('Discovery is metadata only'); }); syncBuiltinESMExports();
  assert.throws(() => c.discover(true, [])); assert.throws(() => c.discover(true, [date]));
  const selected = c.discover(true, ['root-1']); assert.equal(selected.candidates.length, 2);
  open.mock.restore(); mock.restoreAll(); syncBuiltinESMExports();
  const found = c.discover(true); assert.equal(found.candidates.length, 3);
  assert.deepEqual(found.coverage.map(r => r.status), ['limited', 'limited', 'missing', 'missing', 'missing', 'missing', 'missing', 'searched']);
  assert.ok(found.audit.some(r => r.reason === 'compressed transcript unsupported'));
  const r = c.analyze(found.candidates.map(f => f.id), found.generation, true, {localOperator: true});
  assert.deepEqual([r.human_messages, r.parsed_files, r.threads], [3, 3, 3]);
  const html = render(r); assert.match(html, /What discovery covered/); assert.match(html, /missing/); assert.ok(!html.includes(home));
});
test('Claude JSONL excludes tool, sidechain, meta and relayed material; shared UUIDs deduplicate without inferring authors', () => {
  const flags = [{isMeta: true}, {isSidechain: true}, {isCompactSummary: true}, {isVisibleInTranscriptOnly: true},
    {teamName: 'team'}, {agentId: 'subagent'}, {origin: {kind: 'peer'}}, {promptSource: 'automation'}, {isSynthetic: true},
    {wakeupSource: 'scheduled'}, {isQueuedCommand: true}, {toolUseResult: {}}, {userType: 'internal'},
    {message: {role: 'user', content: 'Command output: <local-command-stdout>NONHUMAN SENTINEL One more thing</local-command-stdout>'}}];
  const rows = [claude('shared'), claude('second'), claude('image', [{type: 'image', source: {type: 'base64', data: 'invented'}}]),
    claude('code', '```txt\nOne more thing\n```'), claude('quote', '> One more thing'),
    claude('assistant', 'NONHUMAN SENTINEL One more thing', {type: 'assistant', message: {role: 'assistant', content: 'One more thing'}}),
    claude('tool', [{type: 'text', text: 'NONHUMAN SENTINEL One more thing'}, {type: 'tool_result', content: 'One more thing'}]),
    ...flags.map((extra, i) => claude(`excluded-${i}`, 'NONHUMAN SENTINEL One more thing', extra)),
    {type: 'file-history-snapshot', snapshot: {unknown: 'METADATA SENTINEL'}}];
  const file = jsonl('a.jsonl', rows); fs.copyFileSync(file, path.join(root, 'a-copy.jsonl'));
  jsonl('b.jsonl', [claude('shared', undefined, {sessionId: 'claude-b'}), claude('third', undefined, {sessionId: 'claude-b'})]);
  assert.equal(collect().report.human_messages, 0);
  const r = collect([root], {localOperator: true, quotes: true}).report;
  assert.deepEqual([r.human_messages, r.eligible_messages, r.words, r.threads, r.duplicates], [6, 3, 9, 2, rows.length]);
  assert.deepEqual([r.findings[0].count, r.findings[0].threads], [3, 2]);
  assert.doesNotMatch(render(r), /NONHUMAN SENTINEL|METADATA SENTINEL/);
  assert.match(r.author_status, /explicit assumption/); assert.equal(r.unknown_blocks, 4);
});
test('Codex canonical events avoid mirrors; duplicate copies/append snapshots preserve real repeats and missing identities stay withheld', () => {
  const one = codexInput(undefined, undefined, {client_id: 'input-1'});
  const repeat = codexInput('One more thing', '2026-11-01T07:31:00Z');
  const rows = [codexMeta('codex-a', {creator_user_id: 'person-a', history_base: {thread_id: 'unselected-prefix', end_ordinal_exclusive: 12}}), one,
    {type: 'response_item', payload: {type: 'message', role: 'user', content: [{type: 'input_text', text: 'MIRROR SENTINEL One more thing'}]}},
    {type: 'response_item', payload: {type: 'function_call_output', output: 'TOOL SENTINEL'}},
    {type: 'event_msg', payload: {type: 'agent_message', message: 'ASSISTANT SENTINEL'}},
    repeat, repeat, codexInput('', '2026-11-01T07:32:00Z', {images: ['https://never-fetch.example/image.png']})];
  jsonl('a.jsonl', rows); jsonl('b.jsonl', [...rows, codexInput('One more thing', '2026-11-01T07:33:00Z')]);
  assert.equal(collect([root], {author: 'person-a'}).report.human_messages, 0);
  const r = collect([root], {localOperator: true, quotes: true}).report;
  assert.deepEqual([r.human_messages, r.eligible_messages, r.words, r.duplicates, r.threads], [5, 4, 12, 4, 1]);
  assert.deepEqual(r.findings, []); assert.ok(r.limitations.some(s => s.includes('inherited prefix history')));
  assert.doesNotMatch(render(r), /MIRROR SENTINEL|TOOL SENTINEL|ASSISTANT SENTINEL|never-fetch\.example/);
});
test('Codex automation sources and malformed/partial JSONL fail closed; mixed-source namespaces and attribution do not collide', () => {
  for (const [i, source] of ['exec', 'mcp', {subagent: {parent_thread_id: 'parent'}}, {custom: 'unknown'}, 'unknown'].entries()) {
    jsonl(`automated-${i}.jsonl`, [codexMeta(`auto-${i}`, {source}), codexInput('One more thing AUTOMATED SENTINEL')]);
  }
  jsonl('claude.jsonl', [claude('same')]); write('amp.json', [message('same')]);
  jsonl('codex.jsonl', [codexMeta('same'), codexInput(undefined, undefined, {client_id: 'same'})]);
  jsonl('bad-role.jsonl', [claude('bad', undefined, {message: {role: 'assistant', content: 'unknown'}})]);
  jsonl('bad-id.jsonl', [{...claude('bad'), uuid: null}]);
  jsonl('mixed-sessions.jsonl', [codexMeta('first'), codexInput(), codexMeta('second'), codexInput()]);
  jsonl('late-identity.jsonl', [codexInput(), codexMeta('late')]);
  fs.writeFileSync(path.join(root, 'partial.jsonl'), `${JSON.stringify(codexMeta('partial'))}\n${JSON.stringify(codexInput())}\n{"type":`);
  const r = collect([root], {localOperator: true, quotes: true}).report;
  assert.deepEqual([r.parsed_files, r.skips.length, r.human_messages, r.eligible_messages, r.duplicates], [8, 5, 3, 3, 0]);
  assert.equal(r.findings[0].count, 3); assert.doesNotMatch(render(r), /AUTOMATED SENTINEL/);
  assert.equal(collect().report.human_messages, 1);
});

test('Pi, Factory Droid and Slate local session adapters keep direct inputs opt-in', () => {
  jsonl('pi.jsonl', [
    {type: 'session', version: 3, id: 'pi-demo', timestamp: '2026-11-01T07:00:00Z', cwd: '/invented/project'},
    {type: 'message', id: 'pi-user', parentId: null, timestamp: '2026-11-01T07:30:00Z', message: {role: 'user', timestamp: '2026-11-01T07:30:00Z', content: [{type: 'text', text: 'One more thing'}]}},
    {type: 'message', id: 'pi-tool', parentId: 'pi-user', timestamp: '2026-11-01T07:31:00Z', message: {role: 'toolResult', content: [{type: 'text', text: 'TOOL SENTINEL'}]}},
    {type: 'message', id: 'pi-assistant', parentId: 'pi-tool', timestamp: '2026-11-01T07:32:00Z', message: {role: 'assistant', content: [{type: 'text', text: 'ASSISTANT SENTINEL'}]}}
  ]);
  jsonl('droid.jsonl', [
    {type: 'session_start', sessionId: 'droid-demo'},
    {type: 'message', sessionId: 'droid-demo', uuid: 'droid-user', message: {role: 'user', timestamp: '2026-11-01T07:30:00Z', content: [{type: 'text', text: 'One more thing'}]}},
    {type: 'message', sessionId: 'droid-demo', uuid: 'droid-assistant', message: {role: 'assistant', timestamp: '2026-11-01T07:31:00Z', content: 'ASSISTANT SENTINEL'}}
  ]);
  jsonl('slate.jsonl', [
    {type: 'message.updated', properties: {info: {id: 'slate-user', sessionID: 'slate-demo', role: 'user', time: {created: Date.parse('2026-11-01T07:30:00Z')}}}},
    {type: 'message.part.updated', properties: {part: {id: 'part-user', sessionID: 'slate-demo', messageID: 'slate-user', type: 'text', text: 'One more thing'}}},
    {type: 'message.part.updated', properties: {part: {id: 'part-user', sessionID: 'slate-demo', messageID: 'slate-user', type: 'text', text: 'One more thing'}}},
    {type: 'message.updated', properties: {info: {id: 'slate-assistant', sessionID: 'slate-demo', role: 'assistant', time: {created: Date.parse('2026-11-01T07:31:00Z')}}}},
    {type: 'message.part.updated', properties: {part: {id: 'part-assistant', sessionID: 'slate-demo', messageID: 'slate-assistant', type: 'text', text: 'ASSISTANT SENTINEL'}}}
  ]);
  const withheld = collect().report;
  assert.equal(withheld.human_messages, 0);
  const report = collect([root], {localOperator: true}).report;
  assert.deepEqual([report.parsed_files, report.human_messages, report.eligible_messages, report.threads], [3, 3, 3, 3]);
  assert.deepEqual(new Set(report.formats), new Set(['Pi session JSONL', 'Factory Droid JSONL', 'Slate trace JSONL']));
  assert.doesNotMatch(render(report), /TOOL SENTINEL|ASSISTANT SENTINEL|invented\/project/);
});

test('OpenCode metadata discovery lists opaque sessions, then reads only the selected SQLite conversation read-only', () => {
  const database = path.join(root, 'opencode.db'), db = new DatabaseSync(database);
  db.exec('CREATE TABLE session (id TEXT PRIMARY KEY, title TEXT, time_updated INTEGER); CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT, time_created INTEGER, data TEXT); CREATE TABLE part (id TEXT PRIMARY KEY, message_id TEXT, session_id TEXT, time_created INTEGER, data TEXT);');
  db.prepare('INSERT INTO session (id,title,time_updated) VALUES (?,?,?)').run('session-a', 'PRIVATE TITLE SENTINEL', Date.parse('2026-11-01T07:00:00Z'));
  db.prepare('INSERT INTO session (id,title,time_updated) VALUES (?,?,?)').run('session-b', 'OTHER PRIVATE TITLE', Date.parse('2026-10-01T07:00:00Z'));
  db.prepare('INSERT INTO message (id,session_id,time_created,data) VALUES (?,?,?,?)').run('user-a', 'session-a', Date.parse('2026-11-01T07:30:00Z'), JSON.stringify({id: 'user-a', sessionID: 'session-a', role: 'user', time: {created: Date.parse('2026-11-01T07:30:00Z')}}));
  db.prepare('INSERT INTO part (id,message_id,session_id,time_created,data) VALUES (?,?,?,?,?)').run('part-a', 'user-a', 'session-a', Date.parse('2026-11-01T07:30:00Z'), JSON.stringify({type: 'text', text: 'One more thing'}));
  db.prepare('INSERT INTO message (id,session_id,time_created,data) VALUES (?,?,?,?)').run('private-b', 'session-b', Date.parse('2026-10-01T07:30:00Z'), 'UNSELECTED MALFORMED PRIVATE BODY');
  db.close();
  const beforeDbHash = createHash('sha256').update(fs.readFileSync(database)).digest('hex'), beforeDbFiles = fs.readdirSync(root).sort();
  const c = new Collector([{path: root, label: 'OpenCode fixture', format: 'opencode', depth: 1}]);
  const found = c.discover(true);
  assert.equal(found.candidates.length, 2);
  assert.ok(found.candidates.every(candidate => !/session-a|session-b|PRIVATE TITLE/.test(candidate.name)));
  assert.ok(found.candidates.every(candidate => candidate.bytes === null));
  assert.match(JSON.stringify(found.audit), /approved-root/);
  assert.doesNotMatch(JSON.stringify(found.audit), /PRIVATE TITLE|MALFORMED PRIVATE BODY/);
  const report = c.analyze([found.candidates[0].id], found.generation, true, {localOperator: true});
  assert.deepEqual([report.parsed_files, report.skips.length, report.human_messages, report.eligible_messages, report.threads], [1, 0, 1, 1, 1]);
  assert.deepEqual(report.formats, ['OpenCode SQLite']);
  assert.doesNotMatch(JSON.stringify(report), /PRIVATE TITLE|MALFORMED PRIVATE BODY|session-a|session-b/);
  assert.ok(c.audit.find(row => row.operation === 'read-selected')?.sha256);
  assert.equal(createHash('sha256').update(fs.readFileSync(database)).digest('hex'), beforeDbHash);
  assert.deepEqual(fs.readdirSync(root).sort(), beforeDbFiles);
});

test('conversation discovery checks every offered item by default without approving transcript reading', async () => {
  class Element {
    id = ''; type = ''; value = ''; checked = false; disabled = false; hidden = false; textContent = ''; className = ''; tabIndex = 0;
    dataset: Record<string, string> = {}; children: Element[] = []; handlers = new Map<string, (event?: unknown) => unknown>();
    addEventListener(type: string, callback: (event?: unknown) => unknown) { this.handlers.set(type, callback); }
    append(...children: Element[]) { this.children.push(...children); }
    replaceChildren(...children: Element[]) { this.children = children; }
    querySelector() { return new Element(); }
    scrollIntoView() {}
    focus() {}
  }
  const elements = new Map<string, Element>(), created: Element[] = [];
  const get = (id: string) => { if (!elements.has(id)) { const el = new Element(); el.id = id; elements.set(id, el); } return elements.get(id)!; };
  const document = {
    getElementById: get,
    querySelector: () => ({content: 'test-token'}),
    querySelectorAll: (selector: string) => [...elements.values(), ...created].filter(el => selector === '[data-root]:checked' ? Object.hasOwn(el.dataset, 'root') && el.checked
      : selector === '[data-source]:checked' ? Object.hasOwn(el.dataset, 'source') && el.checked : false),
    createElement: () => { const el = new Element(); created.push(el); return el; }, addEventListener: (type: string, callback: (event?: unknown) => unknown) => { get('document').addEventListener(type, callback); }
  };
  const plan = {locations: [{id: 'root-1', path: '/private/agent', label: 'Droid', depth: 2}], operations: [], context: 'this-machine', never: '', support: '', boundary: ''};
  const discovery = {generation: 'g1', candidates: [{id: 'a', name: 'conversation a', root: 1, bytes: 1}, {id: 'b', name: 'conversation b', root: 1, bytes: 1}], coverage: [], audit: []};
  const fetch = async (url: string) => ({ok: true, json: async () => url === '/api/plan' ? plan : discovery});
  const app = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../../assets/static/app.js'), 'utf8');
  runInNewContext(app, {document, fetch});
  await new Promise(resolve => setImmediate(resolve));
  get('approve-discovery').checked = true;
  const rootCheckbox = created.find(el => el.dataset.root === ''); assert.ok(rootCheckbox); rootCheckbox.checked = true;
  await get('discover').handlers.get('click')!();
  const selected = created.filter(el => Object.hasOwn(el.dataset, 'source'));
  assert.equal(selected.length, 2); assert.ok(selected.every(el => el.checked));
  assert.equal(get('approve-analysis').checked, false); assert.equal(get('analyze').disabled, true);
});
