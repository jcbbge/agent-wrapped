import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import { syncBuiltinESMExports } from 'node:module';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import { request } from 'node:http';
import { Collector, MAX_BYTES, MAX_ENTRIES } from '../src/collector.js';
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
  const deep = path.join(root, 'one', 'two', 'three'); fs.mkdirSync(deep, {recursive: true}); fs.writeFileSync(path.join(deep, 'deep.json'), '{}');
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
    const found = await (await post('/api/discover', {approved: true})).json() as ReturnType<Collector['discover']>;
    const data = {approved: true, generation: found.generation, selected: found.candidates.map(c => c.id)};
    const analyzed = await post('/api/analyze', data); assert.equal(analyzed.status, 200);
    assert.equal((await analyzed.json()).report.human_messages, 12);
    const edition = await fetch(url + '/edition', {headers: {Cookie: cookie}}); assert.equal(edition.status, 200); assert.match(await edition.text(), /Invented fixture edition/);
    assert.equal((await fetch(url + '/edition')).status, 404);
    assert.equal((await post('/api/revoke', {})).status, 200); assert.equal((await post('/api/analyze', data)).status, 400);
    assert.equal((await fetch(url + '/edition', {headers: {Cookie: cookie}})).status, 404);
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
});
test('packed install launches from a Unicode/space path with Node only and serves bundled fonts/fixtures', {timeout: 60000}, async () => {
  const project = fileURLToPath(new URL('../../', import.meta.url));
  const npm = process.env.npm_execpath; assert.ok(npm, 'Run tests through npm test');
  const pack = spawnSync(process.execPath, [npm, 'pack', '--ignore-scripts', '--json', '--pack-destination', tmp], {cwd: project, encoding: 'utf8'});
  assert.equal(pack.status, 0, pack.stderr); const packed = JSON.parse(pack.stdout)[0];
  const install = spawnSync(process.execPath, [npm, 'install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', path.join(tmp, packed.filename)], {cwd: root, encoding: 'utf8'});
  assert.equal(install.status, 0, install.stderr);
  const cli = path.join(root, 'node_modules', 'agent-wrapped', 'dist', 'src', 'cli.js');
  const noScope = spawnSync(process.execPath, [cli], {cwd: root, encoding: 'utf8'}); assert.equal(noScope.status, 1); assert.match(noScope.stderr, /No default scan/);
  const child = spawn(process.execPath, [cli, '--demo', '--port', '0'], {cwd: root, stdio: ['ignore', 'pipe', 'pipe']});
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
    const found = await post('/api/discover', {approved: true});
    const result = await post('/api/analyze', {approved: true, generation: found.generation, selected: found.candidates.map((c: {id: string}) => c.id)});
    assert.equal(result.report.words, 88); assert.equal(result.report.human_messages, 12);
    const edition = await fetch(url + '/edition', {headers: {Cookie: cookie}}); assert.match(await edition.text(), /Invented fixture edition/);
  } finally { const exited = once(child, 'exit'); child.kill(); await exited; }
});
