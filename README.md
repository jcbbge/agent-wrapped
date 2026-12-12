# Agent Wrapped

A standalone, open-source conversation recap, edited like a small magazine. A factual usage ledger, an affectionate reading of observable habits, and optional margin notes you can reopen. Unrelated to Arc. The working publication masthead, *Margin notes*, follows the approved editorial direction; names are not cleared branding.

**Harness-, runtime-, provider- and model-agnostic.** Source adapters translate local Claude Code, Codex, Factory Droid, OpenCode, Slate and pi.dev histories, plus selected Amp exports, into the same neutral analysis and zine. Agent Wrapped needs no model, provider or API key.

## Install from GitHub

Install [Node.js 24 LTS](https://nodejs.org/) (Node 22.13+ also works), [Git](https://git-scm.com/downloads), and use a modern browser. npm comes with Node. In Terminal, PowerShell or Command Prompt, run the **same commands on Windows, macOS and Linux**:

```sh
git clone https://github.com/jcbbge/agent-wrapped.git
cd agent-wrapped
npm ci
npm start
```

Open the local browser address printed in that terminal. Nothing is scanned at launch. The browser proposes known local history folders; you choose which ones may be listed. To try five bundled, entirely invented histories instead, run `npm start -- --demo`. Demo mode never proposes your real app folders. No Python, separate timezone package, global CLI, Unix shell script or model download is required. npm downloads the TypeScript build tools at installation; report generation needs no external service or runtime dependency.

1. Check locations, inspect limits and operations, then approve **metadata discovery**. No locations start checked.
2. Every discovered conversation starts checked for convenience; uncheck any you want to leave out. Choose whether unattributed local-agent inputs can be treated as yours; that assumption is off by default and recorded in the colophon. Optionally choose a recorded account ID, timezone and inclusive local dates. Excerpts stay off unless you opt in.
3. Separately approve **reading and analyzing the checked conversations**, then compose the issue.
4. Browse Contents, evidence, commentary, factual correspondence, recorded hours and the colophon. Omit a feature before saving. **Save private reading copy** downloads self-contained HTML that opens without this server or a network connection.

Ctrl+C stops the server. Source selection and reports stay in memory; no transcript database is created. Use private histories on your **own loopback server**, never a shared preview/portal. A development portal contains invented fixtures only.

### Known locations and extra installations

The launcher proposes these paths from the OS home directory and app environment settings. It does **not** inspect them until you check locations and approve discovery:

| Source | Proposed folder | Discovery depth |
| --- | --- | --- |
| Claude Code | `~/.claude/projects` and `$CLAUDE_CONFIG_DIR/projects` when configured | 2 levels: projects → transcript files |
| Codex | `~/.codex/sessions` and `$CODEX_HOME/sessions` | 4 levels: year → month → day → rollouts |
| Codex archive | `~/.codex/archived_sessions` and `$CODEX_HOME/archived_sessions` | 1 level: rollout files |
| Factory Droid | `~/.factory/sessions` | 2 levels: project folders → session JSONL |
| OpenCode | `$XDG_DATA_HOME/opencode` or `~/.local/share/opencode` | 1 level; offers one checkbox per SQLite session |
| Slate | `$XDG_DATA_HOME/slate/trace` or `~/.local/share/slate/trace` | 1 level: trace JSONL |
| pi.dev | `~/.pi/agent/sessions` or `$PI_CODING_AGENT_SESSION_DIR` | 2 levels: project folders → session JSONL |

On Windows, `~` means your Windows home (for example `C:\Users\you`); environment settings use their native paths. Default and configured installs can coexist. Identical proposed paths deduplicate, case-insensitively on Windows. These proposals are not an inventory of installed software. Claude subagent trees are outside the known-project depth; custom roots can offer deeper files, whose recorded automation markers still exclude them from personal language.

For another installation, a different layout, or chosen export copies, add its folder. Replace the quoted folder with its real path, including Windows drive letters when applicable:

```sh
npm start -- --root "selected exports"
```

Repeat `--root` for more local folders/installations, alongside the known-location proposals. Extra folders have a displayed five-level bound. Amp support uses explicit export folders, not guessed account caches. No full-home or whole-disk search occurs. `--context laptop` (or WSL/container/VPS) only labels coverage; it never connects to or enters another context. Run separately there. Cross-host report merging is not implemented. Missing, unavailable, linked and limited locations are disclosed in discovery and the saved colophon. On macOS use physical paths if your chosen folder lives behind an OS alias.

To update an existing clean checkout: `git pull`, then `npm ci`, then the same start command. If the default port is occupied, add `--port 8766`.

## What earns a page

The read-only collector previews its operations, lists bounded metadata, assigns opaque selection IDs, requires a second approval for content, supports revocation and keeps a content-free operation ledger with selected-source hashes. OpenCode discovery reads only opaque session IDs and update timestamps from its index; selected message data is opened only after the second approval. The server serves the approved typographic spreads, revisitable notes/evidence, browsable contents and colophon. Counts are deterministic; the editorial voice uses templates, not a hidden model call.

The report counts selected conversations, attributable human messages plus explicitly approved local direct inputs, and eligible prose words, with timezone/DST-aware timestamp buckets. Missing inference tokens, cost, installed harnesses/skills, preferences and code shipped remain **unavailable, not zero**. Transcript words are not measured inference tokens. Dates show retained activity, never productivity, working hours or sleep.

Four disclosed literal phrase families can earn features at ≥3 distinct eligible messages across ≥2 conversations: “one more thing”; requests for diffs/receipts; scope boundaries; and empty states. A phrase counts at most once per message. These are candidate observations, not a universal ranking, swearing profile or personality diagnosis. Literal evidence, playful interpretation and general industry satire carry separate labels. Sparse selections produce an intentional omission, never an invented persona.

## Adapter and evidence contract

`src/types.ts` defines `SourceAdapter` and normalized documents/messages. Register mappings in `ADAPTERS` in `src/collector.ts`; keep harness/store fields in the adapter, out of analysis and presentation. Identity coordinates are stable within their disclosed scope and namespaced by source family. Provider/model/runtime are not required fields.

### Amp exports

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

### Claude Code and Codex JSONL

These adapters accept retained local transcript records, not provider API requests or short global `history.jsonl` prompt indexes. JSONL means one JSON object per line. Blank lines and LF/CRLF work; malformed/truncated lines, invalid UTF-8 and unsupported message identities reject the selected file rather than quietly counting a partial parse. Stop a live session or use a stable copy if it changes during collection. Retained branches are not reconstructed into the current active conversation.

Claude Code uses `sessionId`, global message `uuid`, `timestamp`, `type: user|assistant` and nested `message.role/content` (string or typed blocks). Known meta, sidechain, team, origin, summary, queued/synthetic, local-command and tool-result records never contribute personal language. Unknown metadata/attachment records are omitted and counted. Copies/shared ancestry deduplicate surviving UUIDs; conflicting same-UUID contents are withheld. Mixed session IDs in one transcript fail closed.

Codex takes the first `session_meta.payload.id` as its thread identity. Only `event_msg.payload.type: user_message` in recorded `cli`/`vscode` sessions can qualify. `response_item` user records mirror inputs and can contain injected instructions, so they never supply personal language. Assistant/tool/reasoning/context events are omitted and counted. Exec/MCP/custom/internal/subagent sources, subagent metadata and non-user thread classifications are excluded. Creator IDs are never message-author fallbacks. Sources with no canonical user events yield no personal language, not a guess from response items.

Codex uses session + `client_id` when recorded. Older events use session + timestamp + a digest of text/attachment coordinates + occurrence among identical events. This deduplicates copies and append snapshots without collapsing repeated same-time inputs, but is **not global message identity**: copied forks/reverts, rewritten timestamps or attachment-coordinate changes can duplicate. Referenced `history_base` prefix files are never followed automatically; their possible absence is disclosed. Compressed `.jsonl.zst`/`.jsonl.gz`, unsupported databases, unknown schemas and retention-deleted/cloud-only histories remain outside coverage.

These local formats do not prove who composed a prompt or whether an unmarked SDK/program generated it. Eligible direct inputs stay out of personal counts until you explicitly check **treat as mine**. The report preserves that assumption. Recorded-account author selection remains separate, so opting into local inputs does not attribute another recorded account's messages to you.

### Factory Droid, OpenCode, Slate and pi.dev

Factory Droid reads per-session JSONL from `~/.factory/sessions`. The experimental mapper accepts explicit `user`/`assistant` message records with stable message and session IDs; worker/tool records and unknown shapes are omitted. The fixture tests exercise the supported envelope, not every Factory release.

OpenCode reads its local `opencode.db` with Node's built-in SQLite API in read-only mode. During approved discovery it lists only opaque session IDs and update timestamps, never titles, paths or message rows. Each discovered session is an independent checkbox. After the separate analysis approval, only selected sessions are read; user text comes from non-synthetic, non-ignored text parts. Databases above 256 MiB and selected sessions with more than 5 MiB of text are not offered/countable. Requires Node 22.13 or newer.

Pi reads native session JSONL: the `session` header and `message` entries. Only `role: user` messages can qualify as direct input; tool results, custom messages, assistant turns and summaries are excluded. Slate reads OpenCode-compatible `message.updated` and text `message.part.updated` events from selected local trace JSONL, excluding synthetic/ignored parts. These new mappings have invented regression fixtures; **no personal Droid, Slate, Pi or OpenCode transcript was read to validate this change**, and incompatible/unknown records fail closed rather than being guessed.

Schema provenance: Anthropic's [session-location documentation](https://code.claude.com/docs/en/agent-sdk/sessions) and published `@anthropic-ai/claude-agent-sdk@0.3.337` transcript reader (not a runtime dependency); OpenAI's [rollout recorder](https://github.com/openai/codex/blob/a288a05db820a4e4fa414141f69f8c1a3902d6b4/codex-rs/rollout/src/recorder.rs), [protocol types](https://github.com/openai/codex/blob/a288a05db820a4e4fa414141f69f8c1a3902d6b4/codex-rs/protocol/src/protocol.rs) and [wire format](https://github.com/openai/codex/blob/a288a05db820a4e4fa414141f69f8c1a3902d6b4/codex-rs/history/src/rollout_payload.rs), pinned to that inspected commit. Claude/Codex fixtures are hand-authored against these sources, **not a claim of live personal-session verification** or every upstream version's compatibility.

Inclusive date filters use the chosen IANA timezone through Node's bundled ICU data. Undated/naive timestamps are excluded when filtering dates, with a disclosed count; otherwise input counts can include undated messages. Earliest/latest timestamps do not prove continuous or annual coverage.

### Fixture provenance

`assets/fixtures` is entirely invented, including IDs/prose, with some fictional approved editorial examples. Expected results: 2 conversations, 12 human/prose messages, 88 words, 4 excluded non-human/automated records. Phrase-family counts are 4 / 3 / 3 / 3. Eleven timestamps give Chicago buckets 2 / 0 / 2 / 1 / 1 / 5; one timestamp is missing. Two timestamps exercise the repeated fall-back hour. The native regression fixture also invents IDs/prose while matching fields observed in our real session, including colliding local numeric IDs.

`assets/examples` adds one invented Claude project and two invented Codex rollouts in their native directory shapes. The combined demo has 5 conversations, 19 eligible inputs and 125 prose words **with local-input opt-in**, with phrase-family counts 7 / 5 / 5 / 5. Without that opt-in, the 7 local direct inputs remain withheld and the original 12-input counts survive. No real user's transcript is included.

## Collection and browser boundaries

Discovery streams metadata for only checked locations, with the displayed **1–5 level limits / 1,000 entries total**. It offers non-hidden `.json`/`.jsonl` files ≤5 MiB (known Claude/Codex, Droid, Slate and Pi locations offer JSONL only), plus the exact `opencode.db` file up to 256 MiB. OpenCode's approved metadata listing reads session IDs and update timestamps only. It rejects hidden/config/credential/global-history names, credential directories, symbolic links/junctions and special files. Overlapping roots/hardlinks deduplicate physical files when the filesystem supplies identities; source-specific message deduplication applies separately. The entry budget applies across all approved roots, including overlaps; later roots can be uninspected and are labeled limited. The browser/API must select proposed location IDs; it cannot supply an arbitrary path.

The single cross-platform Node implementation checks each path component and rejects changed root/file identities before/after reading. Selected files must match device/inode/size/modification/change timestamps. POSIX additionally opens the final file with `O_NOFOLLOW`; Windows uses the same component and identity guards without that flag. **Portable Node APIs do not offer atomic directory-relative opens on all three systems. These guards are not a race-proof sandbox against a malicious process concurrently changing the filesystem.** Use stable, deliberately selected export copies. No OS sandbox or permission prompt is promised. Reads may update filesystem access times; the collector does not intentionally write source content or modification times.

The local server binds loopback, validates Host/Origin, requires per-browser CSRF tokens, uses HttpOnly SameSite cookies and isolates selections/results in bounded memory. No arbitrary-path API, file upload, subprocess, telemetry or outbound collector call exists. Reports escape source-derived HTML and embed scripts/fonts under a no-network CSP. Local intake shows approved paths to the local browser; reports omit titles, filenames, full paths and raw IDs. The audit contains hashes/ordinals, not conversation bodies.

Revocation invalidates selections/current results without rescanning. It cannot delete downloaded copies or erase already displayed browser text, or interrupt an already executing synchronous read. Reanalysis restores omitted features; veto removes the feature/evidence/contents entry from a saved copy, not aggregate usage counts.

## Development and portability

```sh
npm ci
npm run check
```

The required check typechecks, builds, runs the TypeScript/Node regression suite and checks browser script syntax. It covers both approvals, default-selected conversations, metadata-only discovery, selected-only reading, read-only hashes/no outbound connection, scope/link/junction boundaries, changed sources, limits, hardlinks/overlapping roots, revision conflicts, attribution and exclusions, malformed inputs, sparse selections, dates/DST, escaping/redaction, HTTP consent/CSRF/Host and session isolation. It also packs, installs **offline** into a space/Unicode path, seeds an invented home and launches the installed Node CLI through known-location discovery + an extra folder → all supported adapters → bundled-font zine. Windows/POSIX path proposals, multiple Claude projects, Codex date folders/archive, explicit local-input assumptions and mirror suppression have regressions. No runtime package dependencies or platform-specific shell scripts are needed.

GitHub Actions runs this same check on Windows/macOS/Linux with Node 22 and 24. A matrix definition is not a claim that an unrun job passed: inspect the actual run for your checkout. Browser validation exercises location choices, separate discovery/analysis approvals, zine, evidence/commentary, contents, veto and download/reopen. Native installers, broader upstream-format guarantees, robust unmarked-paste authorship and measured inference usage are outside this slice. Nothing is published to a package registry.

Code: MIT. Bundled Bodoni Moda and Archivo Narrow: SIL Open Font License; full notices in `assets/static/FONT-LICENSES.txt` and every reading copy. Approved concepts revision 2 and editorial catalog revision 6 informed the retained publication design. No third-party art assets or runtime services.
