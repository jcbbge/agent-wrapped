import copy
import hashlib
from http.client import HTTPConnection
import json
import os
from pathlib import Path
import re
import socket
import subprocess
import tempfile
import threading
import unittest
from unittest.mock import patch

from agent_wrapped.core import Collector, MAX_BYTES
from agent_wrapped.__main__ import make_server
from agent_wrapped.render import render


FIXTURES = Path(__file__).resolve().parents[1] / "agent_wrapped" / "fixtures"


def message(key, text="One more thing", **kw):
    return {"messageID": key, "role": "user", "authorUserID": "person-a", "content": [{"type": "text", "text": text}], **kw}


class PilotTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name) / "approved space é"
        self.root.mkdir()

    def write(self, name, messages, **kw):
        path = self.root / name
        path.write_text(json.dumps({"id": name, "messages": messages, **kw}))
        return path

    def run_collection(self, **options):
        collector = Collector([self.root])
        found = collector.discover(True)
        result = collector.analyze([c["id"] for c in found["candidates"]], found["generation"], True, **options)
        return result, collector

    def test_complete_invented_fixture_to_zine_read_only_no_outbound(self):
        original = {p: hashlib.sha256(p.read_bytes()).digest() for p in FIXTURES.glob("*.json")}
        collector = Collector([FIXTURES])
        with patch.object(socket.socket, "connect", side_effect=AssertionError("No outbound network")), patch.object(subprocess, "Popen", side_effect=AssertionError("No subprocess")):
            found = collector.discover(True)
            report = collector.analyze([c["id"] for c in found["candidates"]], found["generation"], True)
            html = render(report)
        self.assertEqual((report["human_messages"], report["eligible_messages"], report["words"], report["threads"]), (12, 12, 88, 2))
        self.assertEqual([f["count"] for f in report["findings"]], [4, 3, 3, 3])
        self.assertEqual(report["buckets"], [2, 0, 2, 1, 1, 5])
        self.assertEqual(report["missing_times"], 1)
        self.assertEqual(report["excluded"], 4)
        self.assertTrue(report["synthetic"])
        self.assertIn("Invented fixture edition", html)
        self.assertIn("Unavailable ≠ zero", html)
        self.assertNotIn("One more thing: can the button say Save?", html)
        self.assertNotIn(str(FIXTURES), html)
        self.assertEqual(original, {p: hashlib.sha256(p.read_bytes()).digest() for p in original})
        self.assertNotIn("<script src=", html)

    def test_two_approvals_metadata_only_and_revocation(self):
        self.write("one.json", [message("m1")])
        collector = Collector([self.root])
        with self.assertRaises(ValueError):
            collector.discover()
        opened = []
        real_open = os.open

        def observe(path, flags, *args, **kwargs):
            opened.append(flags)
            return real_open(path, flags, *args, **kwargs)

        with patch("os.open", side_effect=observe):
            # supports_dir_fd is function-identity based; retain capability when instrumenting.
            with patch.object(os, "supports_dir_fd", {os.open}):
                found = collector.discover(True)
        self.assertTrue(opened)
        self.assertTrue(all(flags & os.O_DIRECTORY for flags in opened))
        keys = [c["id"] for c in found["candidates"]]
        with self.assertRaises(ValueError):
            collector.analyze(keys, found["generation"])
        with self.assertRaises(ValueError):
            collector.analyze(["../../outside.json"], found["generation"], True)
        collector.revoke()
        with self.assertRaises(ValueError):
            collector.analyze(keys, found["generation"], True)
        with self.assertRaises(ValueError):
            collector.analyze([], None, True)

    def test_symlinks_replaced_source_and_protected_names(self):
        source = self.write("good.json", [message("safe")])
        outside = self.root.parent / "outside.json"
        outside.write_text(json.dumps({"id": "outside", "messages": [message("unsafe")]}))
        (self.root / "link.json").symlink_to(outside)
        (self.root / "linked-folder").symlink_to(self.root.parent, target_is_directory=True)
        self.write("auth.json", [message("credential")])
        self.write(".hidden.json", [message("hidden")])
        collector = Collector([self.root])
        found = collector.discover(True)
        self.assertEqual([c["name"] for c in found["candidates"]], ["good.json"])
        source.unlink()
        source.symlink_to(outside)
        report = collector.analyze([found["candidates"][0]["id"]], found["generation"], True)
        self.assertEqual(report["parsed_files"], 0)
        self.assertEqual(len(report["skips"]), 1)
        linked_root = self.root.parent / "root-link"
        linked_root.symlink_to(self.root, target_is_directory=True)
        self.assertEqual(Collector([linked_root]).discover(True)["candidates"], [])

    def test_source_modified_after_discovery_and_unselected_never_read(self):
        selected = self.write("good.json", [message("safe")])
        other = self.write("unselected.json", [message("private", "PRIVATE SENTINEL")])
        other.chmod(0)
        collector = Collector([self.root])
        found = collector.discover(True)
        key = next(c["id"] for c in found["candidates"] if c["name"] == selected.name)
        report = collector.analyze([key], found["generation"], True)
        self.assertEqual(report["human_messages"], 1)
        self.assertNotIn("PRIVATE SENTINEL", json.dumps(report))
        selected.write_text("{}")
        changed = collector.analyze([key], found["generation"], True)
        self.assertEqual(changed["parsed_files"], 0)

    def test_overlapping_roots_hardlinks_duplicates_and_latest_edits(self):
        a = message("shared", messageVersion=1)
        p = self.write("a.json", [a, message("separate-a")])
        os.link(p, self.root / "hardlink.json")
        self.write("b.json", [message("shared", "Changed to a different request", messageVersion=2), message("separate-b"), message("separate-c")])
        collector = Collector([self.root, self.root])
        found = collector.discover(True)
        self.assertEqual(len(found["candidates"]), 2)
        report = collector.analyze([c["id"] for c in found["candidates"]], found["generation"], True)
        self.assertEqual(report["human_messages"], 4)
        self.assertEqual(report["duplicates"], 1)
        self.assertEqual(report["findings"][0]["count"], 3)

    def test_same_version_conflicts_are_order_independent(self):
        self.write("a.json", [message("m", "one more thing", messageVersion=2)])
        self.write("b.json", [message("m", "different", messageVersion=2)])
        report, _ = self.run_collection()
        self.assertEqual((report["human_messages"], report["conflicts"]), (0, 1))

    def test_native_cli_export_identity_attribution_and_hidden_context(self):
        # Invented prose/IDs, matching fields observed in our own CLI export (v412).
        # Local messageId is deliberately identical: it is NOT global identity.
        def native(key, text="One more thing", **kw):
            return {"protocolMessageID": key, "protocolMessageVersion": 0,
                    "messageId": 1, "role": "user", "meta": {"fromUserID": "person-a"},
                    "createdAt": "2026-12-07T20:37:30.250Z",
                    "content": [{"type": "text", "text": text}], **kw}

        self.write("a.json", [
            native("h1"), native("h2"),
            native("relay", meta={"fromUserID": "person-a", "fromExecutorThreadID": "other-thread"}),
            native("tool", content=[{"type": "text", "text": "One more thing TOOL SENTINEL"}, {"type": "tool_result", "run": {}}]),
            native("hidden", content=[{"type": "text", "hidden": True, "text": "HIDDEN SENTINEL"}]),
            native("attachment", content=[{"type": "image", "mediaType": "image/png"}]),
            native("unattributed", meta=None),
            native("summary", role="info", content=[{"type": "summary", "summary": "One more thing"}]),
            native("assistant", role="assistant"),
        ], v=412, creatorUserID="person-a")
        self.write("b.json", [native("h1", "Changed request", protocolMessageVersion=2), native("h3"), native("h4")], v=412)
        report, _ = self.run_collection(quotes=True)
        self.assertEqual((report["parsed_files"], report["human_messages"], report["eligible_messages"], report["duplicates"], report["excluded"]), (2, 5, 4, 1, 6))
        self.assertEqual((report["findings"][0]["count"], report["findings"][0]["threads"]), (3, 2))
        self.assertEqual(report["span"], ["2026-12-07", "2026-12-07"])
        self.assertFalse(report["synthetic"])
        html = render(report)
        self.assertNotIn("HIDDEN SENTINEL", html)
        self.assertNotIn("TOOL SENTINEL", html)
        invalid = native("bad")
        del invalid["protocolMessageID"]
        self.write("bad-native.json", [invalid], v=412)
        report, _ = self.run_collection()
        self.assertEqual((report["parsed_files"], len(report["skips"]), report["human_messages"]), (2, 1, 5))

    def test_attribution_and_prose_do_not_count_tools_relays_quotes_code(self):
        excluded = [
            message("assistant", role="assistant"), message("tool", role="tool"),
            message("relay", sourceThreadID="elsewhere"), message("auto", automated=True),
            message("no-author", authorUserID=None), message("other", authorUserID="other"),
            message("summary", isSummary=True), message("origin", origin="schedule"),
        ]
        marked = ['```txt\nOne more thing\n```', '`One more thing`', '> One more thing', '“One more thing”', '"One more thing"', "'One more thing'", '‘One more thing’', '<script>One more thing</script>', '<instructions>One more thing</instructions>', 'Thread message metadata: One more thing']
        self.write("a.json", excluded + [message(f"marked{i}", text) for i, text in enumerate(marked)] + [message("true1"), message("false-boundary", "Someone more things")])
        self.write("b.json", [message("true2"), message("true3", "ONE MORE THING. one more thing")])
        report, _ = self.run_collection(author="person-a")
        self.assertEqual(report["findings"][0]["count"], 3)
        self.assertEqual(report["findings"][0]["threads"], 2)
        self.assertEqual(report["excluded"], 8)
        ambiguous, _ = self.run_collection()
        self.assertEqual(ambiguous["human_messages"], 0)

    def test_unknown_blocks_malformed_unsupported_and_sparse_selection(self):
        self.write("one.json", [message("m", "Hello", content=[{"type": "tool_result", "text": "One more thing"}, {"type": "image", "url": "https://never-fetch.example"}])])
        (self.root / "truncated.json").write_text('{"id":')
        (self.root / "unknown.json").write_text('{"messages": []}')
        self.write("no-id.json", [{"role": "user", "content": []}])
        report, _ = self.run_collection()
        self.assertEqual((report["parsed_files"], len(report["skips"]), report["unknown_blocks"]), (1, 3, 2))
        self.assertEqual(report["findings"], [])
        self.assertEqual(report["eligible_messages"], 0)
        self.assertIn("No invented persona", render(report))

    def test_dst_local_day_filter_and_missing_timestamps(self):
        self.write("time.json", [
            message("summer", createdAt="2026-07-01T04:30:00Z"),  # June 30, 23:30 CDT
            message("winter", createdAt="2026-12-01T05:30:00Z"),  # Nov 30, 23:30 CST
            message("fall1", createdAt="2026-11-01T06:30:00Z"),  # repeated 01:30
            message("fall2", createdAt="2026-11-01T07:30:00Z"),
            message("missing"), message("naive", createdAt="2026-11-01T20:00:00"),
        ])
        report, _ = self.run_collection()
        self.assertEqual(report["buckets"], [2, 0, 0, 0, 0, 2])
        self.assertEqual(report["missing_times"], 2)
        scoped, _ = self.run_collection(start="2026-06-30", end="2026-06-30")
        self.assertEqual((scoped["human_messages"], scoped["outside_period"]), (1, 5))
        self.assertEqual(scoped["span"], ["2026-06-30", "2026-06-30"])

    def test_redaction_escaping_and_quotes_off_are_actual_output_properties(self):
        text = 'One more thing: </script><script>alert(1)</script> & email person@example.com token=very-secret sk-abc123456789 /home/person/private'
        self.write("a.json", [message("1", text), message("2", text)])
        self.write("b.json", [message("3", text)])
        report, _ = self.run_collection(quotes=True)
        html = render(report)
        for sentinel in ["person@example.com", "very-secret", "sk-abc123456789", "/home/person/private", "<script>alert(1)</script>"]:
            self.assertNotIn(sentinel, html)
        self.assertIn("[email removed]", html)
        self.assertIn("&amp;", html)
        off, _ = self.run_collection()
        self.assertNotIn("alert(1)", render(off))
        hostile = copy.deepcopy(report)
        hostile["findings"][0]["evidence"][0]["excerpt"] = '<img src=x onerror="alert(1)">'
        self.assertIn("&lt;img", render(hostile))
        self.assertNotIn('<img src=x', render(hostile))

    def test_limits_and_missing_root_do_not_expand_scope(self):
        large = self.root / "too-big.json"
        with large.open("wb") as out:
            out.truncate(MAX_BYTES + 1)
        nested = self.root / "one" / "two" / "three"
        nested.mkdir(parents=True)
        (nested / "deep.json").write_text("{}")
        collector = Collector([self.root, self.root / "missing"])
        found = collector.discover(True)
        self.assertEqual(found["candidates"], [])
        self.assertTrue(any(a["operation"] == "limit" for a in found["audit"]))
        self.assertTrue(any(a["operation"] == "skip-root" for a in found["audit"]))

    def test_http_approval_csrf_host_session_isolation_and_full_path(self):
        server = make_server([FIXTURES], port=0)
        worker = threading.Thread(target=server.serve_forever, daemon=True)
        worker.start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        client = HTTPConnection("127.0.0.1", server.server_port)
        self.addCleanup(client.close)
        client.request("GET", "/")
        response = client.getresponse()
        cookie = response.getheader("Set-Cookie").split(";")[0]
        page = response.read().decode()
        token = re.search(r'name="wrapped-token" content="([^"]+)"', page)[1]

        def post(route, body, **headers):
            client.request("POST", route, json.dumps(body), {"Content-Type": "application/json", "Cookie": cookie, "X-Wrapped-Token": token, **headers})
            response = client.getresponse()
            return response.status, json.loads(response.read())

        self.assertEqual(post("/api/discover", {"approved": True}, Origin="https://evil.example")[0], 403)
        self.assertEqual(post("/api/discover", {"approved": True}, Host="evil.example")[0], 403)
        self.assertEqual(post("/api/discover", {"approved": False})[0], 400)
        status, found = post("/api/discover", {"approved": True})
        self.assertEqual(status, 200)
        data = {"approved": True, "generation": found["generation"], "selected": [c["id"] for c in found["candidates"]]}
        status, analyzed = post("/api/analyze", data)
        self.assertEqual(status, 200)
        self.assertEqual(analyzed["report"]["human_messages"], 12)
        client.request("GET", "/edition", headers={"Cookie": cookie})
        response = client.getresponse()
        self.assertEqual(response.status, 200)
        self.assertIn(b"Invented fixture edition", response.read())
        client.request("GET", "/edition")  # New browser cannot see the first one's result.
        response = client.getresponse()
        self.assertEqual(response.status, 404)
        response.read()
        self.assertEqual(post("/api/revoke", {})[0], 200)
        self.assertEqual(post("/api/analyze", data)[0], 400)
        client.request("GET", "/edition", headers={"Cookie": cookie})
        response = client.getresponse()
        self.assertEqual(response.status, 404)
        response.read()


if __name__ == "__main__":
    unittest.main()
