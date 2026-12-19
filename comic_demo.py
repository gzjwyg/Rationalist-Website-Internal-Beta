"""Single-process, loopback demo adapter. Production runs two separate WSGI services."""
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from urllib.parse import urlsplit
from unittest.mock import patch
import io
import json
import os


def mount(server, state, origin):
    if urlsplit(origin).hostname not in ('localhost', '127.0.0.1', '::1'):
        return
    root = state.parent / "comic-demo"
    source = Path(__file__).parent / 'comic-review' / 'server.py'
    routes = {}
    for edition, prefix in [('zh', '/comic-zh/'), ('intl', '/comic-review/')]:
        data = root / edition
        spec = spec_from_file_location("demo_" + edition, source)
        module = module_from_spec(spec)
        # No credentials, cloud connections or reader data are needed for the demo.
        with patch.dict(os.environ, {
            'COMIC_STATE': str(data / 'state'), 'COMIC_ORIGIN': origin,
            'COMIC_ZH_ONLY': str(int(edition == 'zh')), 'COMIC_SAMPLE': '1',
            'COMIC_TARGET': '3', 'COMIC_CDN': '', 'COMIC_PROXY': '0'
        }):
            spec.loader.exec_module(module)
        (data / 'target').write_text(str(module.TARGET), encoding='ascii')
        (data / 'manifest.json').write_bytes(module.manifest)
        routes[prefix] = module.app

    class LocalHandler(server.Handler):
        def comic_request(self):
            parts = urlsplit(self.path)
            prefix = next((key for key in routes if parts.path.startswith(key)), None)
            if not prefix:
                return False
            self.visit = None
            if self.checked_route() is None:
                return True
            headers = self.headers
            lengths = headers.get_all('Content-Length', [])
            size = lengths[0] if lengths else '0'
            if ('Transfer-Encoding' in headers or len(lengths) > 1 or len(size) > 6 or
                    not size.isascii() or not size.isdecimal() or int(size) > 110000):
                self.close_connection = True
                self.reply(400)
                return True
            env = {
                'REQUEST_METHOD': self.command, 'REMOTE_ADDR': self.client_address[0],
                'PATH_INFO': '/' + parts.path[len(prefix):], 'QUERY_STRING': parts.query,
                'CONTENT_TYPE': headers.get('Content-Type', ''), 'CONTENT_LENGTH': size,
                'wsgi.input': io.BytesIO(self.rfile.read(int(size)))
            }
            for key in ('Origin', 'X-Reader', 'Sec-Fetch-Site'):
                if key in headers:
                    env['HTTP_' + key.upper().replace('-', '_')] = headers[key]
            def respond(status, response_headers):
                self.send_response(int(status.split()[0]))
                for key, value in response_headers:
                    self.send_header(key, value)
                self.end_headers()
            for chunk in routes[prefix](env, respond):
                self.wfile.write(chunk)
            return True

        def do_GET(self):
            if not self.comic_request():
                super().do_GET()

        def do_POST(self):
            if not self.comic_request():
                super().do_POST()

    server.Handler = LocalHandler
    os.environ['COMIC_DASH_ROOT'] = str(root)
