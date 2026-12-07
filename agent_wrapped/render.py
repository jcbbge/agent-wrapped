"""Self-contained report rendering: all source-derived strings are HTML escaped."""

import base64
from html import escape
from pathlib import Path


STATIC = Path(__file__).parent / "static"


def styles():
    css = (STATIC / "zine.css").read_text()
    for name in ("bodoni", "bodoni-italic", "archivo"):
        font = STATIC / f"{name}.ttf"
        css = css.replace(f"url({name}.ttf)", f"url(data:font/ttf;base64,{base64.b64encode(font.read_bytes()).decode()})")
    return css


def notes(finding, report):
    evidence = "".join(
        f'<li>Source {e["source"]} · message {e["message"]} · <code>{escape(e["ref"])}</code>'
        + (f'<blockquote>{escape(e["excerpt"])}</blockquote>' if "excerpt" in e else "") + "</li>"
        for e in finding["evidence"]
    )
    return f'''<details class="footnotes"><summary>Read the evidence · {finding['count']} matching messages</summary>
      <div class="note-grid"><div><h3>The literal finding</h3><p>{finding['count']} of {report['eligible_messages']} eligible prose messages,
      across {finding['threads']} threads. At most once per message, NFKC normalization, case-insensitive word boundaries.</p>
      <p>Disclosed literal variants: {escape(', '.join(finding['variants']))}.</p><p>Not a favorite, a diagnosis or an exhaustive language ranking.</p></div>
      <div><h3>A small concordance</h3><ul>{evidence}</ul><p>{'Excerpts are opt-in, filtered and redacted; not complete original messages.' if report['quotes'] else 'Quotations omitted. Locate these numbered messages in your selected files; IDs are fingerprinted, paths are not embedded.'}</p></div></div></details>'''


def render(report):
    e = escape
    label = "Invented fixture edition" if report["synthetic"] else "Selected-source edition · experimental"
    sections, toc = [], []
    for number, finding in enumerate(report["findings"], 1):
        key = finding["kind"]
        title = finding["title"]
        if key == "refrain":
            headline = 'One<br><i>more</i><br>thing.'
            poster = 'Another<span class="shift">small</span><span class="red">thing.</span>'
        else:
            headline = e(title).replace(" ", "<br>", 1)
            poster = {"receipts": 'Show<br>me the<br><span class="red">receipt.</span>',
                      "boundaries": 'Please<br><span class="shift">do not</span><span class="red">touch.</span>',
                      "edges": 'Nothing<br><span class="shift">to see</span><span class="red">here.</span>'}[key]
        sections.append(f'''<section class="chapter" id="{key}" aria-label="{e(title)}" {'hidden' if sections else ''}>
          <article class="spread"><section class="page"><div class="page-id"><span>{number:02} / Found language</span><span>A close reading</span></div>
          <h2 class="feature-title">{headline}<sup>[{number}]</sup></h2><p class="body-copy"><span class="lead-in">Playful interpretation.</span> {e(finding['caption'])}</p>
          <div class="editorial-note"><span class="note-number">{number}</span><div><b>Literal finding</b><br>{finding['count']} of {report['eligible_messages']} eligible prose messages contain a disclosed phrase in this family, across {finding['threads']} threads.</div></div>
          <details class="commentary"><summary>Open margin note ↗</summary><p><span class="caps">Editorial aside · not a personal fact</span><br>{e(finding['aside'])}</p></details></section>
          <figure class="page yellow-page"><div class="page-id"><span>Notes on the correspondence</span><span>Fig. {number:02}</span></div>
          <div class="type-poster">{poster}</div><div class="poster-bottom"><div class="poster-line"></div><p class="aside">A reading,<br>not a verdict.</p><figcaption class="caption">The headline is ours.<br>The evidence gets its own footnote.</figcaption></div></figure></article>
          {notes(finding, report)}</section>''')
        toc.append((key, title, finding["caption"]))
    if not sections:
        sections.append('''<section class="chapter empty" id="quiet"><div class="caps">An intentional omission</div><h2>No refrain.<br>No invented persona.</h2><p>This selection did not earn a recurring-language feature. Each family requires three eligible messages across two threads. The usage ledger and colophon are still yours to inspect.</p></section>''')
        toc.append(("quiet", "A little quiet", "Not every selection needs a personality."))
    first = toc[0][0]
    sections.append(f'''<section class="chapter" id="usage" hidden><article class="spread hours-spread"><section class="page blue-page"><div><div class="page-id"><span>The available record</span><span>Not a scorecard</span></div>
      <h2 class="hours-title">A little<br><i>back &amp;</i><br>forth.</h2></div><div class="clock-side"><div class="clock-type">{report['human_messages']}<br><span class="small-unit">human messages</span></div><p class="caption">Retained messages, not completed tasks.</p></div></section>
      <section class="page"><div class="page-id"><span>Literal findings</span><span>Selection only</span></div><h3 class="article-title">The correspondence<br>department.</h3>
      <ul class="source-list"><li><span>Unique selected conversations</span><b>{report['threads']}</b></li><li><span>Attributed human messages</span><b>{report['human_messages']}</b></li><li><span>Eligible prose messages</span><b>{report['eligible_messages']}</b></li><li><span>Words in eligible prose</span><b>{report['words']}</b></li><li><span>Duplicate/revision records removed</span><b>{report['duplicates']}</b></li></ul>
      <h3 class="article-title">Unavailable ≠ zero.</h3><p class="body-copy">{e(', '.join(report['unavailable']))}. No inferred substitutes. No transcript-to-token multiplier.</p>
      <details class="commentary"><summary>A note from the number department ↗</summary><p>General industry satire: We can now generate almost anything. A meaningful denominator remains a specialist service.</p></details></section></article></section>''')
    toc.append(("usage", "The correspondence", "A factual ledger, with the units still attached."))
    time_rows = "".join(f'<div class="time-row"><span>{i*4:02}–{(i+1)*4:02}</span><span class="marks"><span style="width:{count / max(1, max(report["buckets"])) * 100:.2f}%"></span></span><b>{count}</b></div>' for i, count in enumerate(report["buckets"]))
    time_body = f'''<h3 class="article-title">Messages have timestamps.<br>Not a timesheet.</h3><div class="time-ledger" aria-label="Human messages by four-hour bucket">{time_rows}</div>
       <p class="legend">One bar per four-hour bucket · {e(report['timezone'])}</p>''' if report["span"] else '<h3 class="article-title">Some pages<br>should stay blank.</h3><p>No verified per-message timestamps. There is no basis for a time-of-day observation.</p>'
    sections.append(f'''<section class="chapter" id="hours" hidden><article class="spread hours-spread"><section class="page blue-page"><div class="page-id"><span>Message time</span><span>Not working time</span></div><h2 class="hours-title">The<br><i>recorded</i><br>hours.</h2><p class="caption">The quiet between messages is unknown.</p></section><section class="page">{time_body}<p class="notice">{report['missing_times']} attributed messages without usable timestamps. Recorded date span: {e(' to '.join(report['span']) if report['span'] else 'unavailable')}. Retention may be partial.</p></section></article></section>''')
    toc.append(("hours", "The recorded hours", "Activity, never a productivity essay."))
    limitations = "".join(f"<li>{e(s)}</li>" for s in report["limitations"])
    skips = "".join(f'<li>Selected source {s["source"]}: {e(s["reason"])}</li>' for s in report["skips"])
    veto = "".join(f'<button class="text-button veto" data-remove="{f["kind"]}">Omit “{e(f["title"])}” from this copy</button><br>' for f in report["findings"])
    license_text = (STATIC / "FONT-LICENSES.txt").read_text()
    sections.append(f'''<section class="chapter colophon" id="colophon" hidden><div><div class="caps">Colophon / what made the cut</div><h2>A private<br>reading object.</h2><p class="prose">Deterministic counts. Template-written editorial interpretation. No hidden model, account queries or transcript uploads.</p>
      <ul class="source-list"><li><span>Files parsed / selected</span><b>{report['parsed_files']} / {report['selected_files']}</b></li><li><span>Excluded non-target / automated / conflicting records</span><b>{report['excluded']}</b></li><li><span>Same-version conflicts</span><b>{report['conflicts']}</b></li><li><span>Unknown/non-text blocks omitted</span><b>{report['unknown_blocks']}</b></li><li><span>Outside date scope or undated during filtering</span><b>{report['outside_period']}</b></li></ul><p>Attribution: {e(report['author_status'])}. Requested local dates: {e(' → '.join(report['requested_period']))}.</p>
      <h3>Your editorial veto</h3><p>Omit a feature before saving. Reanalyze to restore it. Excerpts {'included by explicit opt-in' if report['quotes'] else 'off'}.</p>{veto}<button class="solid" id="save">Save private reading copy ↓</button><p class="notice">Self-contained HTML. No paths or full transcript archive. Review even redacted excerpts before sharing.</p></div>
      <div><h3>How to read it</h3><ul class="limitations">{limitations}</ul><ul>{skips}</ul><h3>In the margins</h3><p>Reuses the approved Margin notes direction: Bodoni Moda, Archivo Narrow, editorial spreads and selective yellow. Masthead is a working title, not cleared branding.</p><details><summary>Font credits &amp; licenses</summary><pre class="license">{e(license_text)}</pre></details></div></section>''')
    toc.append(("colophon", "What made the cut", "Scope, omissions, editorial veto & a copy to keep."))
    index = "".join(f'<li><button data-page="{key}"><span class="num">{i:02}</span><span><strong>{e(title)}</strong><small>{e(sub)}</small></span><span class="arrow">↗</span></button></li>' for i, (key, title, sub) in enumerate(toc, 1))
    sections.append(f'''<section class="chapter contents" id="contents" hidden><div><h2>In this<br><i>issue.</i></h2><p class="intro">A few things worth keeping from the things we say to machines.</p><p class="micro">Browse in any order.<br>Nothing advances on its own.</p></div><ol class="toc">{index}</ol></section>''')
    script = (STATIC / "report.js").read_text()
    return f'''<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:; script-src 'unsafe-inline'; img-src data:; connect-src 'none'"><title>Margin notes · Agent Wrapped</title><style>{styles()}</style></head>
      <body><main class="edition" data-first="{first}"><header class="masthead"><span class="logotype">Margin<span class="logo-second"> notes<span class="red-text">.</span></span></span><div class="masthead-right"><span class="demo-mark">{e(label)}</span><button class="index-button" data-page="contents">☷ Contents</button></div></header><div class="running-head"><span>Conversations with machines</span><span>Agent Wrapped / local pilot</span></div>
      {''.join(sections)}<nav class="folio" aria-label="Edition navigation"><button id="previous">← Previous</button><span class="page-count" aria-live="polite">Opening essay</span><button id="next">Next →</button></nav><footer class="endline"><span>{e(label)} · {report['parsed_files']} parsed files</span><span>A reading object, not a scorecard.</span></footer></main><script>{script}</script></body></html>'''
