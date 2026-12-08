import { createHash } from 'node:crypto';
import type { Document, Finding, Message, Options, Report } from './types.js';

export function prose(input: string): string {
  if (/<(?:amp_message_author|system-reminder|instructions|tool_result|thread_message|attached_file)\b|Thread message metadata:|message was sent by Amp thread|^\s*(?:Worker report|Summary of|Conversation summary)/im.test(input)) return '';
  return input
    .replace(/^[ \t]*(`{3,}|~{3,})[^\n]*(?:\n|$)[\s\S]*?(?:^[ \t]*\1[^\n]*$|(?![\s\S]))/gm, ' ')
    .replace(/`+[^`]*`+/g, ' ')
    .replace(/^[ \t]*(?:>|\$ |diff --git |@@|\+\+\+|---).*$/gm, ' ')
    .replace(/"[^"\n]*"|“[^”\n]*”/g, ' ')
    .replace(/(?<![\p{L}\p{N}_])'[^'\n]+'(?![\p{L}\p{N}_])|‘[^’\n]*’/gu, ' ')
    .replace(/<([a-z][\w:-]*)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<[^>]*>/g, ' ').normalize('NFKC').replace(/\s+/g, ' ').trim();
}
export function redact(text: string): string {
  return text.replace(/\b[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\b/g, '[email removed]')
    .replace(/\b(?:sk-|ghp_|github_pat_|AKIA)[A-Za-z0-9_-]{8,}\b/g, '[credential removed]')
    .replace(/\b(?:password|token|api[_ -]?key|secret)\s*[:=]\s*\S+/gi, '[secret removed]')
    .replace(/https?:\/\/\S+/g, '[link removed]')
    .replace(/(?:[A-Za-z]:\\|\/(?:home|Users|tmp|etc)\/)\S+/g, '[path removed]');
}
const families = [
  ['refrain', 'One more thing', ['one more thing'], 'A phrase with a sequel.', 'The ending has requested a small extension.'],
  ['receipts', 'The receipts editor', ['show me the diff', 'show me what changed'], 'The relationship has a receipts policy.', 'We commissioned the future. We would still like an itemized receipt.'],
  ['boundaries', 'A modest perimeter', ['leave the other files alone', 'keep the change local', 'leave unrelated files'], 'The acceptance criteria have a perimeter fence.', 'An almost limitless machine. A very specific guest list.'],
  ['edges', 'The empty-state advocate', ['empty state', 'no results'], 'The empty state has retained counsel.', 'A small round of applause for the screen with nothing on it.'],
] satisfies [string, string, string[], string, string][];
function validDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}T00:00:00Z`))
    && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}
export function summarize(documents: Document[], skips: Report['skips'], selected_count: number, options: Options = {}): Report {
  let {author = ''} = options;
  const {timezone = 'America/Chicago', quotes = false, start = '', end = '', localOperator = false} = options;
  const clock = new Intl.DateTimeFormat('en-CA', {timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23'});
  if ([start, end].some(v => v && !validDate(v)) || (start && end && start > end)) throw Error('Invalid local date range');
  const unique = new Map<string, Message>(), conflicts = new Set<string>();
  let duplicates = 0;
  for (const doc of documents) for (const m of doc.messages) {
    const old = unique.get(m.id);
    if (!old) unique.set(m.id, m);
    else {
      duplicates++;
      if (m.version > old.version) { unique.set(m.id, m); conflicts.delete(m.id); }
      else if (m.version === old.version && (['role', 'author', 'time', 'text', 'automated', 'attribution'] as const).some(k => m[k] !== old[k])) conflicts.add(m.id);
    }
  }
  const authors = new Set([...unique.values()].filter(m => m.role === 'user' && m.author && !m.automated).map(m => m.author!));
  if (!author && authors.size === 1) author = [...authors][0];
  const human: Message[] = [], eligible: [Message, string][] = [], dates: string[] = [], buckets = [0, 0, 0, 0, 0, 0];
  let missing_times = 0, excluded = 0, outside_period = 0;
  for (const m of unique.values()) {
    const attributed = m.attribution === 'local-input' ? localOperator : !!author && m.author === author;
    if (conflicts.has(m.id) || m.role !== 'user' || !attributed || m.automated) { excluded++; continue; }
    let local: {date: string; hour: number} | undefined;
    if (m.time && /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/i.test(m.time) && validDate(m.time.slice(0, 10)) && Number.isFinite(Date.parse(m.time))) {
      const parts = Object.fromEntries(clock.formatToParts(new Date(m.time)).map(p => [p.type, p.value]));
      local = {date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour)};
    }
    if ((start || end) && (!local || (start && local.date < start) || (end && local.date > end))) { outside_period++; continue; }
    human.push(m);
    if (local) { dates.push(local.date); buckets[Math.floor(local.hour / 4)]++; } else missing_times++;
    const clean = prose(m.text);
    if (clean) eligible.push([m, clean]);
  }
  const findings: Finding[] = [];
  for (const [kind, title, variants, caption, aside] of families) {
    const patterns = variants.map(v => new RegExp(`(?<![\\p{L}\\p{N}_])${v}(?![\\p{L}\\p{N}_])`, 'iu'));
    const matches = eligible.filter(([, text]) => patterns.some(p => p.test(text)));
    const threads = new Set(matches.map(([m]) => m.thread)).size;
    if (matches.length < 3 || threads < 2) continue;
    findings.push({kind, title, variants, caption, aside, count: matches.length, threads,
      evidence: matches.map(([m, text]) => ({source: m.source, message: m.position,
        ref: createHash('sha256').update(m.id).digest('hex').slice(0, 12), ...(quotes ? {excerpt: redact(text).slice(0, 280)} : {})}))});
  }
  dates.sort();
  return {version: 1, synthetic: documents.length > 0 && documents.every(d => d.synthetic), selected_files: selected_count,
    parsed_files: documents.length, skips, threads: new Set(documents.map(d => d.thread)).size,
    human_messages: human.length, eligible_messages: eligible.length,
    words: eligible.reduce((n, [, text]) => n + (text.match(/[\p{L}\p{N}_]+/gu)?.length ?? 0), 0),
    duplicates, conflicts: conflicts.size, excluded, outside_period,
    omitted_records: documents.reduce((n, d) => n + d.omitted_records, 0), formats: [...new Set(documents.map(d => d.format))], coverage: [],
    unknown_blocks: documents.reduce((n, d) => n + d.unknown_blocks, 0), timezone, buckets, missing_times,
    span: dates.length ? [dates[0], dates.at(-1)!] : null, requested_period: [start || 'unbounded', end || 'unbounded'], quotes,
    author_status: [author ? 'selected recorded account' : 'multiple or no verified account authors; account-attributed counts withheld',
      localOperator ? 'local direct inputs included by your explicit assumption, not verified human identity' : 'unattributed local direct inputs withheld'].join('; '),
    findings, unavailable: ['Inference tokens', 'Actual cost', 'Favorite AI app', 'Installed harnesses / skills', 'Code shipped'],
    limitations: [
      ...new Set(documents.flatMap(d => d.limitations)),
      'Recorded authors identify accounts, not who composed pasted prose. No creator-ID fallback. Unmarked pasted or automated text can evade filters; review before sharing.',
      'Code, marked quotations, known relays/context and non-text blocks excluded from phrase analysis. Four disclosed literal phrase families only; no semantic or swear ranking.',
      'Namespaced source coordinates deduplicate selected copies; available revisions use the highest selected version. Same-version conflicts are excluded. Shared ancestry only deduplicates when source identity survives; forks with new IDs remain unresolved.',
      'Timestamps describe retained messaging, not time worked, productivity or sleep. Earliest/latest do not prove continuous or annual coverage.',
      'Only selected supported sources in this execution context. Other apps, accounts, remote hosts, deleted and cloud-only histories unknown.',
      'No models, transcript uploads, telemetry or runtime network dependencies. Redaction is best effort, not a guarantee. Saved reports are private until you share them.',
    ]};
}
