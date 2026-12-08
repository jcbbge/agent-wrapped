# Agent Wrapped

A standalone, open-source conversation recap, edited like a small magazine. A factual usage ledger, an affectionate reading of observable habits, and optional margin notes you can reopen. Unrelated to Arc. The working publication masthead, *Margin notes*, follows the approved editorial direction; names are not cleared branding.

**Harness-, runtime-, provider- and model-agnostic.** Adapters translate recorded histories into a common analysis format. The first implemented adapter reads selected Amp JSON exports because development happens in an Amp environment. Agent Wrapped itself needs no Amp installation/account, model, provider or API key. Other history adapters are not implemented yet.

## Install from GitHub

Install [Node.js 24 LTS](https://nodejs.org/) (Node 22+ also works), [Git](https://git-scm.com/downloads), and use a modern browser. npm comes with Node. In Terminal, PowerShell or Command Prompt, run the **same commands on Windows, macOS and Linux**:

```sh
git clone https://github.com/jcbbge/agent-wrapped.git
cd agent-wrapped
npm ci
npm start -- --demo
```

Open the local browser address printed in that terminal. Nothing is scanned at launch. `--demo` offers only two bundled, entirely invented histories, not anyone's personal findings. No Python, separate timezone package, global CLI, Unix shell script or model download is required. npm downloads the TypeScript build tools at installation; report generation needs no external service or runtime dependency.

1. Inspect roots, limits and operations, then approve **metadata discovery**.
2. Check only the files you want. Nothing is preselected. Optionally choose the recorded human ID, timezone and inclusive local dates. Excerpts stay off unless you opt in.
3. Separately approve **reading and analyzing the checked files**, then compose the issue.
4. Browse Contents, evidence, commentary, factual correspondence, recorded hours and the colophon. Omit a feature before saving. **Save private reading copy** downloads self-contained HTML that opens without this server or a network connection.

Ctrl+C stops the server. Source selection and reports stay in memory; no transcript database is created. Use private histories on your **own loopback server**, never a shared preview/portal. A development portal contains invented fixtures only.

### Your deliberately selected histories

Put chosen export copies in a dedicated folder. Replace the quoted folder below with its real path, including Windows drive letters when applicable:

```sh
npm start -- --root "selected exports"
```

Repeat `--root` for more approved local folders/installations. No default home scan or whole-disk search occurs. `--context laptop` (or WSL/container/VPS) only labels coverage; it never connects to or enters another context. Run separately there. Cross-host report merging is not implemented. Root paths must exist and have no symbolic-link/junction components; on macOS use the physical path if your chosen folder lives behind an OS alias.

To update an existing clean checkout: `git pull`, then `npm ci`, then the same start command. If the default port is occupied, add `--port 8766`.

## What earns a page

The read-only collector previews its operations, lists bounded metadata, assigns opaque selection IDs, requires a second approval for content, supports revocation and keeps a content-free operation ledger with selected-source hashes. The server serves the approved typographic spreads, revisitable notes/evidence, browsable contents and colophon. Counts are deterministic; the editorial voice uses templates, not a hidden model call.

The report counts selected conversations, attributable retained human messages and eligible prose words, with timezone/DST-aware timestamp buckets. Missing inference tokens, cost, installed harnesses/skills, preferences and code shipped remain **unavailable, not zero**. Transcript words are not measured inference tokens. Dates show retained activity, never productivity, working hours or sleep.

Four disclosed literal phrase families can earn features at ≥3 distinct eligible messages across ≥2 conversations: “one more thing”; requests for diffs/receipts; scope boundaries; and empty states. A phrase counts at most once per message. These are candidate observations, not a universal ranking, swearing profile or personality diagnosis. Literal evidence, playful interpretation and general industry satire carry separate labels. Sparse selections produce an intentional omission, never an invented persona.

## Adapter and evidence contract

`src/types.ts` defines `SourceAdapter` and normalized documents/messages. Register mappings in `ADAPTERS` in `src/collector.ts`; keep harness/store fields in the adapter, out of analysis and presentation. IDs must be stable and namespaced by source family. Provider/model/runtime are not required fields. Only the first Amp adapter ships today.

The native Amp mapping was checked against this pilot's **own real session export**, analyzed in memory with the owner's authorization. No account-wide history query was made and no real transcript is included. [Export → JSON](https://ampcode.com/docs/threads) or `amp threads export <thread-ID>` supplies a full native payload; export acquisition may contact Amp, but this collector does not. Full export schema stability is not documented upstream. The observed structure is:

```json
{
  "v": 412,
  "id": "stable-conversation-id",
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

`v` is an observed snapshot revision, not a pinned format version. `protocolMessageID` supplies global identity; the local numeric `messageId` does not. Attribution uses only `meta.fromUserID`, never the thread creator. Tool results also have user role: tool-result/summary blocks, hidden-only context and metadata relay/tool-origin markers are excluded. Informational summaries map to excluded system records. An image-only attributed human turn can count as a message without contributing eligible prose.

The earlier **API-shaped invented fixtures** use the same envelope without `v`, `messageID`, optional nonnegative integer `messageVersion` (default 0), `authorUserID`, `createdAt`, and typed content blocks. The [public API](https://ampcode.com/api/external) documents those fields for API messages, which does not establish the native export schema. Unknown envelopes/roles/missing global identities/invalid revisions reject a file. Unknown and hidden blocks are omitted and counted. Source/message positions remain inspectable without exposing raw IDs or paths in the reading copy.

Stable IDs deduplicate selected exports and shared fork ancestry. Highest selected revision wins; same-version conflicts are excluded regardless of selection order. Identical prose with different IDs stays distinct. Forks assigned entirely new IDs cannot be reliably deduplicated.

Exactly one recorded non-automated human author is auto-selected; multiple authors require an exact recorded ID, otherwise personal counts are withheld. Role alone is insufficient. Known automated/relay/summary markers and machine-context tags are excluded. Marked code, quotes, command/diff lines and HTML elements do not count as human language. **Unmarked pasted/generated prose can evade filters.** Review attribution and optional excerpts before sharing. Excerpts are filtered, shortened and best-effort redacted, not full verbatim source messages or a guarantee against secrets.

Inclusive date filters use the chosen IANA timezone through Node's bundled ICU data. Undated/naive timestamps are excluded when filtering dates, with a disclosed count; otherwise human counts can include undated messages. Earliest/latest timestamps do not prove continuous or annual coverage.

### Fixture provenance

`assets/fixtures` is entirely invented, including IDs/prose, with some fictional approved editorial examples. Expected results: 2 conversations, 12 human/prose messages, 88 words, 4 excluded non-human/automated records. Phrase-family counts are 4 / 3 / 3 / 3. Eleven timestamps give Chicago buckets 2 / 0 / 2 / 1 / 1 / 5; one timestamp is missing. Two timestamps exercise the repeated fall-back hour. The native regression fixture also invents IDs/prose while matching fields observed in our real session, including colliding local numeric IDs.

## Collection and browser boundaries

Discovery streams at most **3 levels / 1,000 entries total**, metadata only. It offers non-hidden `.json` files ≤5 MiB. It rejects hidden/config/credential names, credential directories, symbolic links/junctions and special files. Overlapping roots/hardlinks deduplicate physical files when the filesystem supplies identities; stable message deduplication applies separately. Known-store autodiscovery is not implemented; undocumented live caches are not guessed.

The single cross-platform Node implementation checks each path component and rejects changed root/file identities before/after reading. Selected files must match device/inode/size/modification/change timestamps. POSIX additionally opens the final file with `O_NOFOLLOW`; Windows uses the same component and identity guards without that flag. **Portable Node APIs do not offer atomic directory-relative opens on all three systems. These guards are not a race-proof sandbox against a malicious process concurrently changing the filesystem.** Use stable, deliberately selected export copies. No OS sandbox or permission prompt is promised. Reads may update filesystem access times; the collector does not intentionally write source content or modification times.

The local server binds loopback, validates Host/Origin, requires per-browser CSRF tokens, uses HttpOnly SameSite cookies and isolates selections/results in bounded memory. No arbitrary-path API, file upload, subprocess, telemetry or outbound collector call exists. Reports escape source-derived HTML and embed scripts/fonts under a no-network CSP. Local intake shows approved paths to the local browser; reports omit titles, filenames, full paths and raw IDs. The audit contains hashes/ordinals, not conversation bodies.

Revocation invalidates selections/current results without rescanning. It cannot delete downloaded copies or erase already displayed browser text, or interrupt an already executing synchronous read. Reanalysis restores omitted features; veto removes the feature/evidence/contents entry from a saved copy, not aggregate usage counts.

## Development and portability

```sh
npm ci
npm run check
```

The required check typechecks, builds, runs the TypeScript/Node regression suite and checks browser script syntax. It covers both approvals, metadata-only discovery, selected-only reading, read-only hashes/no outbound connection, scope/link/junction boundaries, changed sources, limits, hardlinks/overlapping roots, revision conflicts, native attribution and exclusions, malformed inputs, sparse selections, dates/DST, escaping/redaction, HTTP consent/CSRF/Host and session isolation. It also packs, installs **offline** into a space/Unicode path and launches the installed Node CLI through discovery → analysis → bundled-font zine. No runtime dependencies or platform-specific shell scripts are needed.

GitHub Actions runs this same check on Windows/macOS/Linux with Node 22 and 24. A matrix definition is not a claim that an unrun job passed: inspect the actual run for your checkout. Browser validation exercises the full selection → zine → evidence/commentary → contents → veto → download/reopen flow. Native installers, more adapters, broad upstream-format guarantees, robust unmarked-paste authorship and measured inference usage are outside this slice. Nothing is published to a package registry.

Code: MIT. Bundled Bodoni Moda and Archivo Narrow: SIL Open Font License; full notices in `assets/static/FONT-LICENSES.txt` and every reading copy. Approved concepts revision 2 and editorial catalog revision 6 informed the retained publication design. No third-party art assets or runtime services.
