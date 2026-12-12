import { readFileSync } from 'node:fs';
import type { Finding, Report } from './types.js';

export const STATIC = new URL('../../assets/static/', import.meta.url);
export const FIXTURES = new URL('../../assets/fixtures/', import.meta.url);
export const asset = (name: string) => readFileSync(new URL(name, STATIC), 'utf8');
const e = (value: string) => value.replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]!));
export function styles(): string {
  let css = asset('zine.css');
  for (const name of ['bodoni', 'bodoni-italic', 'archivo']) css = css.replace(`url(${name}.ttf)`, `url(data:font/ttf;base64,${readFileSync(new URL(`${name}.ttf`, STATIC)).toString('base64')})`);
  return css;
}
function notes(f: Finding, r: Report): string {
  const evidence = f.evidence.map(v => `<li>Source ${v.source} · message ${v.message} · <code>${e(v.ref)}</code>${v.excerpt !== undefined ? `<blockquote>${e(v.excerpt)}</blockquote>` : ''}</li>`).join('');
  return `<details class="footnotes"><summary>Read the evidence · ${f.count} matching messages</summary>
    <div class="note-grid"><div><h3>The literal finding</h3><p>${f.count} of ${r.eligible_messages} eligible prose messages,
    across ${f.threads} threads. At most once per message, NFKC normalization, case-insensitive Unicode word boundaries.</p>
    <p>Disclosed literal variants: ${e(f.variants.join(', '))}.</p><p>Not a favorite, a diagnosis or an exhaustive language ranking.</p></div>
    <div><h3>A small concordance</h3><ul>${evidence}</ul><p>${r.quotes ? 'Excerpts are opt-in, filtered and redacted; not complete original messages.' : 'Quotations omitted. Locate these numbered messages in your selected sources; IDs are fingerprinted, paths are not embedded.'}</p></div></div></details>`;
}
export function render(r: Report): string {
  const label = r.synthetic ? 'Invented fixture edition' : 'Selected-source edition · experimental';
  const sections: string[] = [], toc: [string, string, string][] = [];
  for (const [i, f] of r.findings.entries()) {
    const number = i + 1, n = String(number).padStart(2, '0');
    const headline = f.kind === 'refrain' ? 'One<br><i>more</i><br>thing.' : e(f.title).replace(' ', '<br>');
    const poster = ({refrain: 'Another<span class="shift">small</span><span class="red">thing.</span>', receipts: 'Show<br>me the<br><span class="red">receipt.</span>', boundaries: 'Please<br><span class="shift">do not</span><span class="red">touch.</span>', edges: 'Nothing<br><span class="shift">to see</span><span class="red">here.</span>'} as Record<string, string>)[f.kind];
    sections.push(`<section class="chapter" id="${e(f.kind)}" aria-label="${e(f.title)}" ${i ? 'hidden' : ''}>
      <article class="spread"><section class="page"><div class="page-id"><span>${n} / Found language</span><span>A close reading</span></div>
      <h2 class="feature-title">${headline}<sup>[${number}]</sup></h2><p class="body-copy"><span class="lead-in">Playful interpretation.</span> ${e(f.caption)}</p>
      <div class="editorial-note"><span class="note-number">${number}</span><div><b>Literal finding</b><br>${f.count} of ${r.eligible_messages} eligible prose messages contain a disclosed phrase in this family, across ${f.threads} threads.</div></div>
      <details class="commentary"><summary>Open margin note ↗</summary><p><span class="caps">Editorial aside · not a personal fact</span><br>${e(f.aside)}</p></details></section>
      <figure class="page yellow-page"><div class="page-id"><span>Notes on the correspondence</span><span>Fig. ${n}</span></div>
      <div class="type-poster">${poster ?? e(f.title)}</div><div class="poster-bottom"><div class="poster-line"></div><p class="aside">A reading,<br>not a verdict.</p><figcaption class="caption">The headline is ours.<br>The evidence gets its own footnote.</figcaption></div></figure></article>${notes(f, r)}</section>`);
    toc.push([f.kind, f.title, f.caption]);
  }
  if (!sections.length) {
    sections.push('<section class="chapter empty" id="quiet"><div class="caps">An intentional omission</div><h2>No refrain.<br>No invented persona.</h2><p>This selection did not earn a recurring-language feature. Each family requires three eligible messages across two threads. The usage ledger and colophon are still yours to inspect.</p></section>');
    toc.push(['quiet', 'A little quiet', 'Not every selection needs a personality.']);
  }
  const first = toc[0][0];
  sections.push(`<section class="chapter" id="usage" hidden><article class="spread hours-spread"><section class="page blue-page"><div><div class="page-id"><span>The available record</span><span>Not a scorecard</span></div>
    <h2 class="hours-title">A little<br><i>back &amp;</i><br>forth.</h2></div><div class="clock-side"><div class="clock-type">${r.human_messages}<br><span class="small-unit">selected inputs</span></div><p class="caption">Retained messages, not completed tasks.</p></div></section>
    <section class="page"><div class="page-id"><span>Literal findings</span><span>Selection only</span></div><h3 class="article-title">The correspondence<br>department.</h3>
    <ul class="source-list"><li><span>Unique selected conversations</span><b>${r.threads}</b></li><li><span>Human / explicitly approved direct inputs</span><b>${r.human_messages}</b></li><li><span>Eligible prose messages</span><b>${r.eligible_messages}</b></li><li><span>Words in eligible prose</span><b>${r.words}</b></li><li><span>Duplicate/revision records removed</span><b>${r.duplicates}</b></li></ul>
    <h3 class="article-title">Unavailable ≠ zero.</h3><p class="body-copy">${e(r.unavailable.join(', '))}. No inferred substitutes. No transcript-to-token multiplier.</p>
    <details class="commentary"><summary>A note from the number department ↗</summary><p>General industry satire: We can now generate almost anything. A meaningful denominator remains a specialist service.</p></details></section></article></section>`);
  toc.push(['usage', 'The correspondence', 'A factual ledger, with the units still attached.']);
  const timeRows = r.buckets.map((count, i) => `<div class="time-row"><span>${String(i * 4).padStart(2, '0')}–${String((i + 1) * 4).padStart(2, '0')}</span><span class="marks"><span style="width:${(count / Math.max(1, ...r.buckets) * 100).toFixed(2)}%"></span></span><b>${count}</b></div>`).join('');
  const timeBody = r.span ? `<h3 class="article-title">Messages have timestamps.<br>Not a timesheet.</h3><div class="time-ledger" aria-label="Human messages by four-hour bucket">${timeRows}</div><p class="legend">One bar per four-hour bucket · ${e(r.timezone)}</p>` : '<h3 class="article-title">Some pages<br>should stay blank.</h3><p>No verified per-message timestamps. There is no basis for a time-of-day observation.</p>';
  sections.push(`<section class="chapter" id="hours" hidden><article class="spread hours-spread"><section class="page blue-page"><div class="page-id"><span>Message time</span><span>Not working time</span></div><h2 class="hours-title">The<br><i>recorded</i><br>hours.</h2><p class="caption">The quiet between messages is unknown.</p></section><section class="page">${timeBody}<p class="notice">${r.missing_times} attributed messages without usable timestamps. Recorded date span: ${e(r.span?.join(' to ') ?? 'unavailable')}. Retention may be partial.</p></section></article></section>`);
  toc.push(['hours', 'The recorded hours', 'Activity, never a productivity essay.']);
  const limitations = r.limitations.map(s => `<li>${e(s)}</li>`).join('');
  const coverage = r.coverage.map(s => `<li>${e(s)}</li>`).join('');
  const skips = r.skips.map(s => `<li>Selected source ${s.source}: ${e(s.reason)}</li>`).join('');
  const veto = r.findings.map(f => `<button class="text-button veto" data-remove="${e(f.kind)}">Omit “${e(f.title)}” from this copy</button><br>`).join('');
  sections.push(`<section class="chapter colophon" id="colophon" hidden><div><div class="caps">Colophon / what made the cut</div><h2>A private<br>reading object.</h2><p class="prose">Deterministic counts. Template-written editorial interpretation. No hidden model, account queries or transcript uploads.</p>
    <ul class="source-list"><li><span>Sources parsed / selected</span><b>${r.parsed_files} / ${r.selected_files}</b></li><li><span>Excluded non-target / automated / conflicting messages</span><b>${r.excluded}</b></li><li><span>Metadata / mirror / other records omitted</span><b>${r.omitted_records}</b></li><li><span>Same-version conflicts</span><b>${r.conflicts}</b></li><li><span>Unknown/non-text blocks omitted</span><b>${r.unknown_blocks}</b></li><li><span>Outside date scope or undated during filtering</span><b>${r.outside_period}</b></li></ul><p>Formats: ${e(r.formats.join(', ') || 'none recognized')}. Attribution: ${e(r.author_status)}. Requested local dates: ${e(r.requested_period.join(' → '))}.</p>
    <h3>Your editorial veto</h3><p>Omit a feature before saving. Reanalyze to restore it. Excerpts ${r.quotes ? 'included by explicit opt-in' : 'off'}.</p>${veto}<button class="solid" id="save">Save private reading copy ↓</button><p class="notice">Self-contained HTML. No paths or full transcript archive. Review even redacted excerpts before sharing.</p></div>
    <div><h3>What discovery covered</h3><ul class="limitations">${coverage}</ul><h3>How to read it</h3><ul class="limitations">${limitations}</ul><ul>${skips}</ul><h3>In the margins</h3><p>Reuses the approved Margin notes direction: Bodoni Moda, Archivo Narrow, editorial spreads and selective yellow. Masthead is a working title, not cleared branding.</p><details><summary>Font credits &amp; licenses</summary><pre class="license">${e(asset('FONT-LICENSES.txt'))}</pre></details></div></section>`);
  toc.push(['colophon', 'What made the cut', 'Scope, omissions, editorial veto & a copy to keep.']);
  const index = toc.map(([key, title, sub], i) => `<li><button data-page="${e(key)}"><span class="num">${String(i + 1).padStart(2, '0')}</span><span><strong>${e(title)}</strong><small>${e(sub)}</small></span><span class="arrow">↗</span></button></li>`).join('');
  sections.push(`<section class="chapter contents" id="contents" hidden><div><h2>In this<br><i>issue.</i></h2><p class="intro">A few things worth keeping from the things we say to machines.</p><p class="micro">Browse in any order.<br>Nothing advances on its own.</p></div><ol class="toc">${index}</ol></section>`);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:; script-src 'unsafe-inline'; img-src data:; connect-src 'none'"><title>Margin notes · Agent Wrapped</title><style>${styles()}</style></head>
    <body><main class="edition" data-first="${e(first)}"><header class="masthead"><span class="logotype">Margin<span class="logo-second"> notes<span class="red-text">.</span></span></span><div class="masthead-right"><span class="demo-mark">${e(label)}</span><button class="index-button" data-page="contents">☷ Contents</button></div></header><div class="running-head"><span>Conversations with machines</span><span>Agent Wrapped / local pilot</span></div>
    ${sections.join('')}<nav class="folio" aria-label="Edition navigation"><button id="previous">← Previous</button><span class="page-count" aria-live="polite">Opening essay</span><button id="next">Next →</button></nav><footer class="endline"><span>${e(label)} · ${r.parsed_files} sources parsed</span><span>A reading object, not a scorecard.</span></footer></main><script>${asset('report.js')}</script></body></html>`;
}
