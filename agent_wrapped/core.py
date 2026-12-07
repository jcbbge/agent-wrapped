"""Read-only bounded discovery and deterministic analysis. No network or subprocesses."""

from dataclasses import dataclass
from datetime import datetime
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import stat
import unicodedata
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError


MAX_BYTES = 5 * 1024 * 1024
MAX_ENTRIES = 1000
MAX_DEPTH = 3
FORBIDDEN = {"auth.json", "secrets.json", "credentials.json", "settings.json", "config.json"}


def allowed_name(name):
    return not name.startswith(".") and name.casefold() not in FORBIDDEN


def fingerprint(st):
    return (st.st_dev, st.st_ino, st.st_size, st.st_mtime_ns)


@dataclass
class Candidate:
    root: Path
    relative: Path
    stamp: tuple


class Collector:
    """A fresh discovery revokes all earlier selections. No bodies read in discovery.

    POSIX uses directory descriptors plus O_NOFOLLOW at every component. The
    Windows fallback rejects links and reparse points but is not race-hardened.
    """

    def __init__(self, roots, context="this-machine"):
        self.roots = [Path(os.path.abspath(Path(p).expanduser())) for p in roots]
        self.context = context
        self.candidates = {}
        self.audit = []
        self.generation = None

    def plan(self):
        return {
            "roots": [str(p) for p in self.roots], "context": self.context,
            "operations": [
                f"List approved folders, at most {MAX_DEPTH} levels and {MAX_ENTRIES} entries total.",
                "Inspect names, file sizes and modification metadata only. Do not open conversation bodies.",
                "Offer non-hidden .json files; omit credential/config filenames and all symbolic links.",
                f"Only after a separate approval: read selected files, up to {MAX_BYTES // 1024 // 1024} MiB each.",
                "Compose an in-memory private report; write only when you explicitly save it.",
            ],
            "never": "No whole-disk scan, shell startup files, executables, SSH, remote hosts, cloud queries, uploads, telemetry or models.",
            "support": "Amp CLI JSON export mapping checked against this pilot's own real session, plus invented fixtures, on Linux. Other apps/stores are not yet adapters.",
            "boundary": "POSIX descriptor-based link protection. Windows/macOS machine validation pending; open source is not an OS sandbox.",
        }

    def discover(self, approved=False):
        if approved is not True:
            raise ValueError("Approve the discovery scope first.")
        self.candidates.clear()
        self.audit = []
        self.generation = secrets.token_urlsafe(18)
        seen = set()
        budget = MAX_ENTRIES
        for root_index, root in enumerate(self.roots):
            self.audit.append({"operation": "approved-root", "root": root_index + 1})
            try:
                self._check_components(root)
                # The approved root must exist and be a directory; no broad home fallback.
                stack = [(root, 0)]
                while stack and budget > 0:
                    folder, depth = stack.pop()
                    folder_fd = None
                    try:
                        if os.scandir in os.supports_fd:
                            folder_fd = self._open(folder, directory=True)
                        else:
                            self._check_components(folder)
                        with os.scandir(folder_fd if folder_fd is not None else folder) as entries:
                            for entry in entries:
                                budget -= 1
                                if budget < 0:
                                    break
                                if not allowed_name(entry.name):
                                    self.audit.append({"operation": "skip", "reason": "hidden or protected name"})
                                    continue
                                st = entry.stat(follow_symlinks=False)
                                if self._link(st):
                                    self.audit.append({"operation": "skip", "reason": "link/reparse point"})
                                elif stat.S_ISDIR(st.st_mode):
                                    if depth < MAX_DEPTH - 1:
                                        stack.append((folder / entry.name, depth + 1))
                                    else:
                                        self.audit.append({"operation": "limit", "reason": "depth limit; deeper files not inspected"})
                                elif stat.S_ISREG(st.st_mode) and entry.name.lower().endswith(".json"):
                                    identity = (st.st_dev, st.st_ino)
                                    if identity in seen:
                                        self.audit.append({"operation": "skip", "reason": "same physical file"})
                                        continue
                                    seen.add(identity)
                                    if st.st_size > MAX_BYTES:
                                        self.audit.append({"operation": "skip", "reason": "file exceeds limit"})
                                        continue
                                    key = secrets.token_urlsafe(18)
                                    self.candidates[key] = Candidate(root, (folder / entry.name).relative_to(root), fingerprint(st))
                    except (OSError, ValueError):
                        self.audit.append({"operation": "skip-folder", "reason": "unavailable, denied or linked"})
                    finally:
                        if folder_fd is not None:
                            os.close(folder_fd)
                if budget <= 0:
                    self.audit.append({"operation": "limit", "reason": "entry budget reached; discovery incomplete"})
            except (OSError, ValueError):
                self.audit.append({"operation": "skip-root", "root": root_index + 1, "reason": "unavailable, denied or linked"})
        return {
            "generation": self.generation,
            "candidates": [{"id": key, "name": str(c.relative), "root": self.roots.index(c.root) + 1,
                            "bytes": c.stamp[2], "adapter": "Conversation JSON candidate (not inspected)"}
                           for key, c in self.candidates.items()],
            "audit": self.audit,
        }

    def revoke(self):
        self.candidates.clear()
        self.generation = None
        self.audit.append({"operation": "revoked", "reason": "All previous source selections invalidated"})

    @staticmethod
    def _link(st):
        return stat.S_ISLNK(st.st_mode) or bool(getattr(st, "st_file_attributes", 0) & 0x400)

    @classmethod
    def _check_components(cls, path):
        for item in [*reversed(path.parents), path]:
            if item.name.casefold() in {".ssh", ".aws", ".gnupg", ".azure", ".kube"}:
                raise ValueError("Credential directories are never sources")
            if cls._link(item.lstat()):
                raise ValueError("Links are not approved roots or sources")

    @classmethod
    def _open(cls, path, directory=False):
        cls._check_components(path)
        flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0)
        if os.open in os.supports_dir_fd:
            # Start at the filesystem root, pin every directory, never resolve a link.
            fd = os.open(path.anchor, flags | os.O_DIRECTORY)
            try:
                for part in path.parts[1:-1]:
                    next_fd = os.open(part, flags | os.O_DIRECTORY, dir_fd=fd)
                    os.close(fd)
                    fd = next_fd
                return os.open(path.name, flags | (os.O_DIRECTORY if directory else 0), dir_fd=fd)
            finally:
                os.close(fd)
        else:
            return os.open(path, flags | getattr(os, "O_BINARY", 0))

    def _read(self, candidate):
        source_fd = self._open(candidate.root / candidate.relative)
        with os.fdopen(source_fd, "rb") as source:
            before = os.fstat(source.fileno())
            if not stat.S_ISREG(before.st_mode) or fingerprint(before) != candidate.stamp:
                raise ValueError("Source changed after discovery. Discover and approve again.")
            raw = source.read(MAX_BYTES + 1)
            if len(raw) > MAX_BYTES or fingerprint(os.fstat(source.fileno())) != candidate.stamp:
                raise ValueError("Source changed or exceeds limit")
        return raw

    def analyze(self, selected, generation, approved=False, **options):
        if approved is not True or generation != self.generation or not self.generation:
            raise ValueError("Approve selected-source reading after current discovery.")
        if not isinstance(selected, list) or not selected:
            raise ValueError("No source. No story. Select at least one file.")
        if any(not isinstance(key, str) or key not in self.candidates for key in selected):
            raise ValueError("Only discovered, currently approved sources can be read.")
        documents, skips = [], []
        for index, key in enumerate(dict.fromkeys(selected), 1):
            try:
                raw = self._read(self.candidates[key])
                payload = json.loads(raw)
                adapter = next((a for a in ADAPTERS if a.accepts(payload)), None)
                if adapter is None:
                    raise ValueError("No installed source adapter recognizes this conversation JSON")
                documents.append(adapter.parse(payload, index))
                self.audit.append({"operation": "read-selected", "source": index, "sha256": hashlib.sha256(raw).hexdigest()})
            except (OSError, ValueError, TypeError, RecursionError):
                skips.append({"source": index, "reason": "Unreadable, changed, invalid JSON, or unsupported message schema; not counted"})
                self.audit.append({"operation": "skip-selected", "source": index})
        return summarize(documents, skips=skips, selected_count=len(set(selected)), **options)


class AmpJSON:
    """Observed native CLI exports and the earlier API-shaped fixture contract.

    Native fields were checked against this pilot's own session export.
    Unknown shapes fail closed; this is not a claim of stable upstream schema.
    """

    name = "amp-json-experimental"

    @staticmethod
    def accepts(data):
        return isinstance(data, dict) and isinstance(data.get("id"), str) and isinstance(data.get("messages"), list)

    @staticmethod
    def parse(data, source):
        messages, excluded_blocks = [], 0
        native = type(data.get("v")) is int
        id_key = "protocolMessageID" if native else "messageID"
        version_key = "protocolMessageVersion" if native else "messageVersion"
        for position, msg in enumerate(data["messages"], 1):
            if not isinstance(msg, dict) or not isinstance(msg.get(id_key), str) or not msg[id_key]:
                raise ValueError("Stable message IDs required; no guessed deduplication")
            role = msg.get("role")
            if role not in ("user", "assistant", "tool", "system") and not (native and role == "info"):
                raise ValueError("Unknown role")
            meta = msg.get("meta") or {}
            if not isinstance(meta, dict):
                raise ValueError("Expected message metadata object")
            blocks = msg.get("content")
            if not isinstance(blocks, list):
                raise ValueError("Expected typed content blocks")
            text = []
            for block in blocks:
                if isinstance(block, dict) and block.get("type") == "text" and not block.get("hidden") and isinstance(block.get("text"), str):
                    text.append(block["text"])
                else:
                    excluded_blocks += 1
            version = msg.get(version_key, None if native else 0)
            if not isinstance(version, int) or isinstance(version, bool) or version < 0:
                raise ValueError("Invalid revision")
            author = meta.get("fromUserID") if native else msg.get("authorUserID")
            automated = any(msg.get(k) for k in ("automated", "origin", "sourceThreadID", "isSummary", "subagentID"))
            if native:
                # Tool output also has role=user. Never infer a human from that
                # role, creatorUserID, local messageId, or hidden context text.
                automated = (
                    automated
                    or (not text and any(isinstance(b, dict) and b.get("hidden") for b in blocks))
                    or any(meta.get(k) for k in ("fromExecutorThreadID", "fromToolUseID", "sourceThreadID", "subagentID", "origin", "automated"))
                    or any(isinstance(b, dict) and b.get("type") in ("tool_result", "summary") for b in blocks)
                )
            messages.append({"id": msg[id_key], "version": version,
                             "thread": data["id"], "source": source, "position": position,
                             "role": "system" if role == "info" else role, "author": author if isinstance(author, str) and author else None,
                             "time": msg.get("createdAt"), "text": "\n".join(text),
                             "automated": automated})
        return {"messages": messages, "unknown_blocks": excluded_blocks, "thread": data["id"],
                "synthetic": data.get("fixtureProvenance") == "agent-wrapped-invented-v1"}


ADAPTERS = [AmpJSON()]


def prose(text):
    # Marked copied/contextual material is excluded, never attributed by role alone.
    if re.search(r"<(?:amp_message_author|system-reminder|instructions|tool_result|thread_message|attached_file)\b|Thread message metadata:|message was sent by Amp thread|^\s*(?:Worker report|Summary of|Conversation summary)", text, re.I | re.M):
        return ""
    text = re.sub(r"(?ms)^\s*(```+|~~~+).*?(?:^\s*\1[^\n]*$|\Z)", " ", text)
    text = re.sub(r"`+[^`]*`+", " ", text)
    text = re.sub(r"(?m)^\s*(?:>|\$ |diff --git |@@|\+\+\+|---).*$", " ", text)
    text = re.sub(r'"[^"\n]*"|“[^”\n]*”', " ", text)
    text = re.sub(r"(?<!\w)'[^'\n]+'(?!\w)|‘[^’\n]*’", " ", text)
    text = re.sub(r"(?is)<([a-z][\w:-]*)\b[^>]*>.*?</\1\s*>", " ", text)
    text = re.sub(r"<[^>]*>", " ", text)
    return " ".join(unicodedata.normalize("NFKC", text).split())


def redact(text):
    text = re.sub(r"\b[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\b", "[email removed]", text)
    text = re.sub(r"\b(?:sk-|ghp_|github_pat_|AKIA)[A-Za-z0-9_-]{8,}\b", "[credential removed]", text)
    text = re.sub(r"(?i)\b(?:password|token|api[_ -]?key|secret)\s*[:=]\s*\S+", "[secret removed]", text)
    text = re.sub(r"(?:https?://)\S+", "[link removed]", text)
    text = re.sub(r"(?:[A-Za-z]:\\|/(?:home|Users|tmp|etc)/)\S+", "[path removed]", text)
    return text


FAMILIES = [
    ("refrain", "One more thing", ["one more thing"], "A phrase with a sequel.", "The ending has requested a small extension."),
    ("receipts", "The receipts editor", ["show me the diff", "show me what changed"], "The relationship has a receipts policy.", "We commissioned the future. We would still like an itemized receipt."),
    ("boundaries", "A modest perimeter", ["leave the other files alone", "keep the change local", "leave unrelated files"], "The acceptance criteria have a perimeter fence.", "An almost limitless machine. A very specific guest list."),
    ("edges", "The empty-state advocate", ["empty state", "no results"], "The empty state has retained counsel.", "A small round of applause for the screen with nothing on it."),
]


def summarize(documents, *, skips, selected_count, author="", timezone="America/Chicago", quotes=False, start="", end=""):
    try:
        zone = ZoneInfo(timezone)
    except (ZoneInfoNotFoundError, ValueError):
        raise ValueError("Timezone unavailable. Install OS timezone data (or Python tzdata on Windows).") from None
    bounds = []
    for value in (start, end):
        try:
            bounds.append(datetime.strptime(value, "%Y-%m-%d").date() if value else None)
        except ValueError:
            raise ValueError("Use YYYY-MM-DD dates") from None
    if all(bounds) and bounds[0] > bounds[1]:
        raise ValueError("Start date must precede end date")
    unique, conflicts, duplicate_count = {}, set(), 0
    for doc in documents:
        for message in doc["messages"]:
            key = message["id"]  # Stable Amp message identity also removes shared fork ancestry.
            if key in unique:
                duplicate_count += 1
                old = unique[key]
                if message["version"] > old["version"]:
                    unique[key] = message
                    conflicts.discard(key)
                elif message["version"] == old["version"]:
                    fields = ("role", "author", "time", "text", "automated")
                    if any(message[f] != old[f] for f in fields):
                        conflicts.add(key)
            else:
                unique[key] = message
    authors = sorted({m["author"] for m in unique.values() if m["role"] == "user" and m["author"] and not m["automated"]})
    if not author and len(authors) == 1:
        author = authors[0]
    human, eligible, dates, buckets = [], [], [], [0] * 6
    missing_times = excluded = outside = 0
    for key, message in unique.items():
        if key in conflicts or message["role"] != "user" or not author or message["author"] != author or message["automated"]:
            excluded += 1
            continue
        timestamp = None
        try:
            timestamp = datetime.fromisoformat(message["time"].replace("Z", "+00:00"))
            if timestamp.tzinfo is None:
                timestamp = None
            else:
                timestamp = timestamp.astimezone(zone)
        except (TypeError, ValueError, AttributeError, OverflowError):
            pass
        if any(bounds) and (timestamp is None or (bounds[0] and timestamp.date() < bounds[0]) or (bounds[1] and timestamp.date() > bounds[1])):
            outside += 1
            continue
        human.append(message)
        if timestamp:
            dates.append(timestamp)
            buckets[timestamp.hour // 4] += 1
        else:
            missing_times += 1
        clean = prose(message["text"])
        if clean:
            eligible.append((message, clean))
    findings = []
    for kind, title, variants, caption, aside in FAMILIES:
        matches = [(m, text) for m, text in eligible if any(re.search(r"(?<!\w)" + re.escape(v) + r"(?!\w)", text.casefold()) for v in variants)]
        threads = len({m["thread"] for m, _ in matches})
        if len(matches) < 3 or threads < 2:
            continue
        findings.append({"kind": kind, "title": title, "variants": variants, "caption": caption, "aside": aside,
                         "count": len(matches), "threads": threads,
                         "evidence": [{"source": m["source"], "message": m["position"],
                                       "ref": hashlib.sha256(m["id"].encode()).hexdigest()[:12],
                                       **({"excerpt": redact(text)[:280]} if quotes else {})} for m, text in matches]})
    return {
        "version": 1, "synthetic": bool(documents) and all(d["synthetic"] for d in documents),
        "selected_files": selected_count, "parsed_files": len(documents), "skips": skips,
        "threads": len({d["thread"] for d in documents}), "human_messages": len(human),
        "eligible_messages": len(eligible), "words": sum(len(re.findall(r"\b\w+\b", text)) for _, text in eligible),
        "duplicates": duplicate_count, "conflicts": len(conflicts), "excluded": excluded,
        "outside_period": outside, "unknown_blocks": sum(d["unknown_blocks"] for d in documents),
        "timezone": timezone, "buckets": buckets, "missing_times": missing_times,
        "span": [min(dates).date().isoformat(), max(dates).date().isoformat()] if dates else None,
        "requested_period": [start or "unbounded", end or "unbounded"], "quotes": bool(quotes),
        "author_status": "selected author" if author else "multiple or no verified authors; specify recorded human ID to enable personal counts",
        "findings": findings, "unavailable": ["Inference tokens", "Actual cost", "Favorite AI app", "Installed harnesses / skills", "Code shipped"],
        "limitations": [
            "Amp CLI export mapping checked against this pilot's own real session export; earlier API-shaped fixtures also supported. Not a guarantee of every upstream format. Unsupported shapes are excluded.",
            "meta.fromUserID (native exports) or authorUserID (API-shaped fixtures) identifies recorded authors, not who composed pasted prose. No creator-ID fallback. Unmarked pasted or automated text can evade filters; review before sharing.",
            "Code, marked quotations, known relays/context and non-text blocks excluded from phrase analysis. Four disclosed literal phrase families only; no semantic or swear ranking.",
            "Stable message IDs deduplicate exported copies and shared ancestry; highest selected version wins. Same-version conflicts excluded. Unmarked forks with new IDs remain unresolved.",
            "Timestamps describe retained messaging, not time worked, productivity or sleep. Earliest/latest do not prove continuous or annual coverage.",
            "Only selected supported sources in this execution context. Other apps, accounts, remote hosts, deleted and cloud-only histories unknown.",
            "No models, transcript uploads, telemetry or runtime network dependencies. Redaction is best effort, not a guarantee. Saved reports are private until you share them.",
        ],
    }
