"""Local browser launcher. Run: python -m agent_wrapped --demo."""

import argparse
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
import os
from pathlib import Path
import secrets
from urllib.parse import urlsplit

from .core import Collector
from .render import STATIC, render, styles


def make_server(roots, host="127.0.0.1", port=8765, context="this-machine", allowed_hosts=()):
    sessions = {}

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass  # No HTTP paths, filenames, request bodies or transcripts in logs.

        def valid_host(self):
            hostname = self.headers.get("Host", "").split(":")[0]
            return hostname in {"127.0.0.1", "localhost", "[::1]", *allowed_hosts}

        def session(self):
            cookies = dict(item.strip().split("=", 1) for item in self.headers.get("Cookie", "").split(";") if "=" in item)
            sid = cookies.get("wrapped")
            if sid not in sessions:
                # Bounded in-memory sessions; no cross-browser source selection or results.
                if len(sessions) >= 20:
                    sessions.pop(next(iter(sessions)))
                sid = secrets.token_urlsafe(24)
                sessions[sid] = {"collector": Collector(roots, context), "token": secrets.token_urlsafe(24), "edition": None}
            return sid, sessions[sid]

        def send(self, status, body, kind="application/json", sid=None):
            if isinstance(body, (dict, list)):
                body = json.dumps(body)
            raw = body.encode() if isinstance(body, str) else body
            self.send_response(status)
            self.send_header("Content-Type", kind + ("; charset=utf-8" if kind.startswith("text/") else ""))
            self.send_header("Content-Length", str(len(raw)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Referrer-Policy", "no-referrer")
            if sid:
                self.send_header("Set-Cookie", f"wrapped={sid}; Path=/; HttpOnly; SameSite=Strict")
            self.end_headers()
            self.wfile.write(raw)

        def do_GET(self):
            if not self.valid_host():
                return self.send(403, {"error": "Host not approved"})
            sid, session = self.session()
            route = urlsplit(self.path).path
            if route == "/":
                page = (STATIC / "index.html").read_text().replace("__TOKEN__", session["token"]).replace("__STYLE__", styles())
                return self.send(200, page, "text/html", sid)
            if route == "/app.js":
                return self.send(200, (STATIC / "app.js").read_bytes(), "text/javascript", sid)
            if route == "/api/plan":
                return self.send(200, session["collector"].plan(), sid=sid)
            if route == "/edition" and session["edition"]:
                return self.send(200, session["edition"], "text/html", sid)
            return self.send(404, {"error": "Not found. Compose an edition first."}, sid=sid)

        def do_POST(self):
            if not self.valid_host():
                return self.send(403, {"error": "Host not approved"})
            sid, session = self.session()
            origin = self.headers.get("Origin")
            if (origin and urlsplit(origin).netloc != self.headers.get("Host")) or not secrets.compare_digest(self.headers.get("X-Wrapped-Token", ""), session["token"]):
                return self.send(403, {"error": "Open this local app and approve the operation there."})
            try:
                length = int(self.headers.get("Content-Length", "0"))
                if length <= 0 or length > 65536:
                    raise ValueError("Invalid request size")
                data = json.loads(self.rfile.read(length))
                if not isinstance(data, dict):
                    raise ValueError("Expected operation object")
                collector = session["collector"]
                if self.path == "/api/discover":
                    session["edition"] = None
                    result = collector.discover(data.get("approved"))
                elif self.path == "/api/revoke":
                    collector.revoke()
                    session["edition"] = None
                    result = {"audit": collector.audit}
                elif self.path == "/api/analyze":
                    options = {k: data[k] for k in ("author", "timezone", "start", "end", "quotes") if k in data}
                    if any(not isinstance(v, str) for k, v in options.items() if k != "quotes") or ("quotes" in options and not isinstance(options["quotes"], bool)):
                        raise ValueError("Invalid analysis options")
                    report = collector.analyze(data.get("selected"), data.get("generation"), data.get("approved"), **options)
                    session["edition"] = render(report)
                    result = {"report": report, "audit": collector.audit, "edition_url": "/edition"}
                else:
                    return self.send(404, {"error": "Unknown operation"}, sid=sid)
                return self.send(200, result, sid=sid)
            except (ValueError, TypeError, KeyError):
                return self.send(400, {"error": "Operation not approved, invalid scope/options, or no selected files. Review the scope and rediscover if it changed."}, sid=sid)

    return HTTPServer((host, port), Handler)


def main():
    parser = argparse.ArgumentParser(description="Agent Wrapped — local conversation zine pilot. No discovery occurs until browser approval.")
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--demo", action="store_true", help="Use bundled invented histories only")
    source.add_argument("--root", action="append", help="Explicit folder of selected exports; repeat for multiple locations")
    parser.add_argument("--context", default="this-machine", help="Coverage label, e.g. laptop, WSL, container or VPS; never connects to that context")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=int(os.environ.get("PORT", "8765")))
    parser.add_argument("--allow-host", action="append", default=[], help="Exact additional HTTP hostname, for a fixture-only development portal")
    args = parser.parse_args()
    roots = [Path(__file__).parent / "fixtures"] if args.demo else args.root
    server = make_server(roots, args.host, args.port, args.context, args.allow_host)
    print(f"Agent Wrapped: http://127.0.0.1:{server.server_port} — open in your local browser. Ctrl+C to stop.", flush=True)
    print("No folders listed yet. Discovery and source reading each need separate browser approval.", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
