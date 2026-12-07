# Agent Wrapped — local pilot

A standalone, open-source conversation recap, edited like a small magazine. **Unrelated to Arc.** The working publication masthead, *Margin notes*, follows the approved visual direction; neither name is cleared for publication.

**Harness-, runtime-, provider- and model-agnostic.** Source adapters translate supported histories into a common analysis format; the report is not tied to the app that recorded them. Amp exports are only the first implemented and validated input adapter because development is happening in an Amp environment. Running the pilot does not require Amp, an Amp account, a model provider or an API key. Additional source adapters are not implemented yet.

This is a runnable vertical slice, not a mock importer: a Python process discovers candidate files in explicit local roots, obtains separate reading approval, analyzes selected histories, and serves a self-contained, saveable browser zine. No API key, inference, transcript upload, telemetry, CDN or runtime font download.

## Try it

Requires Python 3.11+ and a modern browser. No third-party Python runtime dependencies on Linux/macOS with OS timezone data. Windows may need `py -m pip install tzdata` for IANA timezones. This pilot is **tested on Linux only**, not a packaged native application or a claim of Windows/macOS support.

From this folder:

```sh
python3 -m agent_wrapped --demo
```

On Windows, the equivalent launcher is `py -m agent_wrapped --demo`. Open the local browser address printed by the launcher. Nothing is scanned at launch. In the app:

1. Inspect the proposed roots, limits and operations. Approve **metadata discovery**.
2. Check the files you want. Nothing is preselected. Optionally set an author ID, timezone and local date range. Excerpts are off by default.
3. Separately approve **reading and analyzing those files**. Compose and open the issue.
4. Browse Contents, factual correspondence, recorded hours and the colophon. Open/close/reopen evidence and margin notes. Omit unwanted features in the colophon, then save a private reading copy. A saved HTML copy opens without the server or a network connection.

Stop the server with Ctrl+C. Counts and source selection live in memory, not a transcript database. Saving is an explicit browser download. Private histories should only be used through a local loopback server, **not an orb portal or remote hosted copy**.

### Your selected exports

Do not point the pilot at your whole home directory. Put deliberately selected export copies in a dedicated folder, then run:

```sh
python3 -m agent_wrapped --root "/path/to/selected-exports"
```

Repeat `--root` for additional explicitly approved export folders/installations. `--context laptop` (or `WSL`, `container`, `VPS`) labels the current execution context; it never logs into or enters another machine. Run separately in each context. Cross-host result merging is not implemented.

Official Amp docs describe creator-owned full JSON exports via **Export → JSON** or `amp threads export T-…`. Acquisition may contact Amp; the collector never exports or queries an account. The native mapping was validated using this pilot's own real session export with the owner's authorization; unrelated histories were not accessed. Compatibility with every historical/future format is not claimed. Do not remove unknown-shape/attribution safeguards just to get a result.

## Exactly what is implemented

- Local browser intake backed by a read-only collector, not browser-only distribution.
- Explicit roots and operation preview, bounded metadata discovery, opaque candidate selection IDs, separate reading consent, revocation, and a content-free operation ledger with selected-source hashes.
- An Amp JSON adapter behind `ADAPTERS`, validated against the pilot's own real CLI session export as well as invented fixtures. Each adapter returns normalized messages, stable identities, revisions, attribution, timestamps and coverage metadata. Additional stores belong at this boundary, not in the renderer.
- Stable-message-ID deduplication across selected exports/fork ancestry; highest selected revision wins. Same-version conflicting records are excluded. Identical prose with distinct IDs stays distinct.
- Factual selected-thread/retained-human-message counts, eligible prose words, Chicago/DST-aware timestamp buckets and explicit missing fields. No fabricated tokens, cost, tool inventories or preference metrics.
- Four disclosed literal phrase families, each gated at ≥3 distinct eligible messages across ≥2 threads: “one more thing”; requests for changes/receipts; scope boundaries; empty-state concerns. These are candidate families, **not discovered universal favorites**. No swearing ranking or model-generated personality.
- Affectionate template-written interpretations, optional revisitable asides, inspectable full matching reference lists, browsable contents, editorial veto, offline HTML download and licenses bundled with fonts.

## Input contract and provenance

**The included fixtures are entirely invented.** They are not Joshua's history and not captured real CLI exports. Some wording reuses fictional approved visual/editorial examples. They contain 12 attributed invented messages across 2 threads, plus 4 assistant/tool/automated/relayed records. Expected phrase-family counts: 4 / 3 / 3 / 3. Eleven timestamps produce Chicago buckets 2 / 0 / 2 / 1 / 1 / 5; one timestamp is absent. Two timestamps exercise the fall-back repeated hour.

### Native Amp CLI exports

On December 7, 2026, the pilot's own session was exported with `amp threads export <thread-ID>` and analyzed in memory. No account-wide history query was made, and no real transcript is included in this repository. The observed native mapping accepts:

```json
{
  "v": 412,
  "id": "stable-thread-id",
  "messages": [{
    "messageId": 1,
    "protocolMessageID": "globally-stable-message-id",
    "protocolMessageVersion": 0,
    "role": "user",
    "meta": {"fromUserID": "recorded-human-id"},
    "createdAt": "2026-12-07T20:37:30.250Z",
    "content": [{"type": "text", "text": "Invented example, not captured prose"}]
  }]
}
```

`v` is an observed snapshot/revision field, **not a pinned export-format version**. Global identity comes from `protocolMessageID`, never local numeric `messageId`. Native attribution comes only from `meta.fromUserID`, never `creatorUserID`. Tool results also use `role: "user"`; tool-result/summary blocks, hidden text and relayed messages (`meta.fromExecutorThreadID` / `meta.fromToolUseID`) are excluded from human prose. Informational summary records use `role: "info"` and are excluded. Missing author metadata withholds personal counts rather than assigning messages to the owner.

The real-session validation retained one direct human message and excluded the assistant/tool/relayed/context records, correctly produced no recurring persona from a single thread, rendered an offline report without transcript excerpts/IDs, and kept the human count unchanged when the export was supplied twice. This validates this observed export path, not every historical or future Amp format. The regression test uses invented IDs/prose with observed field structure, including deliberately colliding local numeric IDs.

### Earlier API-shaped fixture contract

The original demo fixtures remain supported:

```json
{
  "id": "stable-thread-id",
  "messages": [{
    "messageID": "globally-stable-message-id",
    "messageVersion": 1,
    "role": "user",
    "authorUserID": "recorded-human-id",
    "createdAt": "2026-11-01T06:30:00Z",
    "content": [{"type": "text", "text": "Original human prose"}]
  }]
}
```

This second mapping is **an API-shaped fixture contract, not the native CLI export envelope**. The public API documents `messageID`, `messageVersion`, `authorUserID` and `createdAt`. Unknown roots/roles/missing IDs reject a file rather than heuristically counting it. Unknown or hidden content blocks are excluded and counted. Message order is preserved for source-number/message-position receipts.

With exactly one recorded non-automated human author, that author is selected automatically. With several, enter the exact recorded human ID (`meta.fromUserID` in native exports or `authorUserID` in API-shaped fixtures); otherwise personal counts are withheld. User role alone is never sufficient. Known origin/relay/summary/subagent markers and machine-context tags are excluded; fenced/inline code, marked quotes and command/diff lines are removed from language analysis. **Unmarked pasted or automated prose can evade these filters.** This is an attribution limitation requiring source review, not a solved authorship detector. Short optional excerpts are filtered/redacted, not guaranteed verbatim full messages.

Date filtering is inclusive of both local dates. Undated/naive timestamps are excluded when dates are requested, with a disclosed count. With no date filter, human counts can include undated messages. The recorded span is not continuous/annual coverage, time worked, sleep or productivity. Missing consumption/cost/inventory/preference fields remain unavailable even if similarly named unvalidated fields happen to exist.

### Source references checked

- [Amp Threads](https://ampcode.com/docs/threads), checked December 7, 2026: full JSON export exists; no stable full-export schema documented there.
- Installed `amp threads export --help`, December 7, 2026: “This outputs the full thread payload.” Subsequently exported only this pilot's own session with the owner's authorization and checked the actual fields and report output in memory; no unrelated histories accessed or raw export retained.
- [Amp External API](https://ampcode.com/api/external): attribution and stable message/revision metadata are documented for API messages, not thereby verified export fields.
- Approved *Agent Wrapped concepts*, revision 2, and editorial catalog, revision 6. The archived source file could not be transferred because its thread is archived; the self-contained artifact HTML/CSS was read directly. Publication grid/compositions were reused rather than replacing the direction.

## Filesystem and browser boundaries

Discovery lists non-hidden entries within the supplied roots to **3 levels / 1,000 entries total**, inspecting metadata, not bodies. Only non-hidden `.json` candidates ≤5 MiB are offered. Credential/config names and common credential directories are denied; links, special files and reparse points are skipped. A bounded generic export-folder scan is implemented; **automatic known app-store discovery for Claude/Codex/etc. is not**. Amp's undocumented live cache is intentionally not guessed.

On POSIX, directory descriptors with `O_NOFOLLOW` pin every path component during discovery and reading. Selected files must still match discovered device/inode/size/mtime; changed files require rediscovery. Windows uses a link/reparse check fallback that is **not race-hardened or machine-validated**. No process-level OS sandbox is installed. An ordinary process can have OS access without permission prompts; consent is enforced by this application's boundary, not by claiming Python is sandboxed. Filesystem access-time metadata may change when files are read; source content and modification timestamps are not intentionally written.

The server binds loopback by default, validates Host/Origin, requires per-browser CSRF tokens for operations, uses HttpOnly SameSite cookies and isolates selection/results per in-memory session. No arbitrary path API, file upload, subprocess or outbound-network feature exists. The report has a no-network CSP, embedded fonts and escaped content. Excerpts are opt-in; regex redaction catches common credential/email/path patterns, **not every secret**. The source list and launcher scope may show local paths to the local browser, but generated reports omit filenames, titles, full paths and raw IDs. The audit contains hashes/source ordinals, not conversation bodies.

Revocation clears discovered IDs and the current generated result without rescanning. It cannot erase an already downloaded file or text already displayed by a browser. Reading is synchronous; revocation stops future operations, not a read already executing. Reanalysis restores omitted features; an omission removes its feature/evidence/contents entry from the HTML copy, not aggregate usage counts.

## Development & verification

```sh
python3 -m unittest discover -s tests -v
node --check agent_wrapped/static/app.js
node --check agent_wrapped/static/report.js
python3 -m compileall -q agent_wrapped
```

No Node runtime is needed by the product; `node --check` is a developer syntax check. Tests cover both approvals, syscall-level metadata-only discovery, read-only hashes, no outbound connection/subprocess during collector-to-zine, path/symlink escape, changed/unselected sources, overlapping roots/hardlinks, revisions/conflicts, attribution exclusions, malformed/unsupported formats, sparse evidence, local dates/DST, missing times, limits, redaction/escaping, HTTP CSRF/Host checks and session isolation.

The development browser path also exercises discovery → selected-source analysis → zine → footnotes/commentary → contents → veto → HTML download/reopen, plus narrow/desktop rendering and empty/no-timestamp states. See the delivery thread for retained screenshots and executed results; do not treat this description as a future platform certification.

Install locally with `python3 -m pip install .` if desired; packaging tools may download build dependencies. `agent-wrapped --demo` then uses the included invented data. Nothing is published to a package registry. Native installers, additional source/store adapters, broader historical/export-format validation, robust unmarked-paste attribution, measured inference usage, and macOS/Windows machine testing are not done.

Code: MIT. Bundled Bodoni Moda and Archivo Narrow fonts: SIL Open Font License; full notices in `agent_wrapped/static/FONT-LICENSES.txt`, also embedded in each reading copy. No third-party art assets or runtime services.
