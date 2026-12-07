import json
from http.client import HTTPException
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener


ADDRESS = "127.0.0.1"
PORT = 8000
NVIDIA_ORIGIN = "https://integrate.api.nvidia.com"
INDEX = Path(__file__).with_name("index.html")


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


OPENER = build_opener(NoRedirect())


class Handler(BaseHTTPRequestHandler):
    def send_body(self, status, body, content_type):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    def send_api_error(self, status, message):
        body = json.dumps({"error": {"message": message}}).encode()
        self.send_body(status, body, "application/json")

    def send_event_stream(self, response):
        self.close_connection = True
        try:
            self.send_response(response.status)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.end_headers()
            while chunk := response.read1(8192):
                self.wfile.write(chunk)
                self.wfile.flush()
        except (OSError, HTTPException):
            pass

    def check_origin(self):
        host = self.headers.get("Host")
        origin = self.headers.get("Origin")
        expected_host = f"{ADDRESS}:{self.server.server_port}"
        if host == expected_host and origin in (None, f"http://{expected_host}"):
            return True
        self.send_api_error(403, "This server only accepts requests from its local page.")
        return False

    def do_GET(self):
        if not self.check_origin():
            return
        if self.path in ("/", "/index.html"):
            self.send_body(200, INDEX.read_bytes(), "text/html; charset=utf-8")
        elif self.path == "/v1/models":
            self.forward_request()
        else:
            self.send_api_error(404, "Not found.")

    def do_POST(self):
        if not self.check_origin():
            return
        if self.path != "/v1/chat/completions":
            self.send_api_error(404, "Not found.")
            return
        if self.headers.get_content_type() != "application/json":
            self.send_api_error(415, "Expected application/json.")
            return
        try:
            length = int(self.headers.get("Content-Length", ""))
            if not 0 < length <= 1024 * 1024:
                raise ValueError
        except ValueError:
            self.send_api_error(400, "Invalid request length.")
            return
        self.forward_request(self.rfile.read(length))

    def forward_request(self, body=None):
        auth = self.headers.get("Authorization", "")
        if not auth.startswith("Bearer ") or not auth[7:].strip():
            self.send_api_error(401, "NVIDIA API Key required.")
            return
        headers = {"Authorization": auth, "Accept": "application/json"}
        if body is not None:
            headers["Content-Type"] = "application/json"
            headers["Accept"] = "text/event-stream, application/json"
        request = Request(NVIDIA_ORIGIN + self.path, data=body, headers=headers, method=self.command)
        try:
            try:
                response = OPENER.open(request, timeout=115 if body is not None else 15)
            except HTTPError as error:
                response = error
            with response:
                if 300 <= response.status < 400:
                    self.send_api_error(502, "Unexpected redirect from NVIDIA.")
                    return
                if body is not None and 200 <= response.status < 300 and response.headers.get_content_type() == "text/event-stream":
                    self.send_event_stream(response)
                    return
                payload = response.read()
                status = response.status
        except (TimeoutError, URLError, OSError):
            self.send_api_error(502, "Could not reach NVIDIA API.")
            return
        self.send_body(status, payload, "application/json")


if __name__ == "__main__":
    with ThreadingHTTPServer((ADDRESS, PORT), Handler) as server:
        print(f"Open http://{ADDRESS}:{PORT}/", flush=True)
        server.serve_forever()
