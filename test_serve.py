from email.message import Message
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
from threading import Event, Thread
from unittest import TestCase
from unittest.mock import MagicMock, patch

from serve import ADDRESS, Handler, OPENER


class StreamProxyTest(TestCase):
    def test_forwards_first_event_before_upstream_finishes(self):
        first = b'data: {"choices":[{"delta":{"content":"hi"}}]}\n\n'
        last = b'data: [DONE]\n\n'
        release_last_event = Event()

        def upstream_events():
            yield first
            if release_last_event.wait(3):
                yield last
            yield b""

        headers = Message()
        headers["Content-Type"] = "text/event-stream; charset=utf-8"
        response = MagicMock(headers=headers, status=200)
        response.__enter__.return_value = response
        response.read1.side_effect = upstream_events()

        with patch.object(OPENER, "open", return_value=response) as forward:
            with ThreadingHTTPServer((ADDRESS, 0), Handler) as server:
                thread = Thread(target=server.serve_forever)
                thread.start()
                try:
                    client = HTTPConnection(ADDRESS, server.server_port, timeout=2)
                    try:
                        client.request("POST", "/v1/chat/completions", body='{"stream":true}', headers={
                            "Content-Type": "application/json",
                            "Authorization": "Bearer test-only-key",
                        })
                        result = client.getresponse()
                        self.assertEqual(result.status, 200)
                        self.assertEqual(result.headers.get_content_type(), "text/event-stream")
                        self.assertEqual(result.read(len(first)), first)
                        release_last_event.set()
                        self.assertEqual(result.read(), last)
                        self.assertIn("text/event-stream", forward.call_args.args[0].get_header("Accept"))
                    finally:
                        release_last_event.set()
                        client.close()
                finally:
                    server.shutdown()
                    thread.join()
