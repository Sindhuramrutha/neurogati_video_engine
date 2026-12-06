"""Draws a course's brain plates (brain.html) and keeps them in the course's prop room.

    python next/tools/props/brain.py <course folder>

The meshes (Brain for Blender, A. Winkler, CC BY-SA 3.0) are in <course>/props/brain3d/src; the plates go to
<course>/props/brain3d/. Drawn by the renderer's own Chrome, on the processor (never the NVIDIA card).
"""
import http.server
import os
import pathlib
import subprocess
import sys
import threading
import urllib.parse

here = pathlib.Path(__file__).resolve().parent
repo = here.parents[2]
room = pathlib.Path(sys.argv[1]).resolve() / "props" / "brain3d"
ended = threading.Event()


class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def reply(self, data=b"", kind="text/plain"):
        self.send_response(200)
        self.send_header("content-type", kind)
        self.send_header("content-length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        p = urllib.parse.urlparse(self.path).path
        if p == "/":
            return self.reply((here / "brain.html").read_bytes(), "text/html")
        f = (room / p.lstrip("/")).resolve()
        if room in f.parents and f.is_file():
            return self.reply(f.read_bytes())
        self.send_error(404)

    def do_POST(self):
        q = urllib.parse.urlparse(self.path)
        data = self.rfile.read(int(self.headers.get("content-length", 0)))
        if q.path == "/say":
            print(data.decode(), flush=True)
            if data == b"done":
                ended.set()
        if q.path == "/keep":
            f = room / (urllib.parse.parse_qs(q.query)["name"][0] + ".png")
            f.parent.mkdir(parents=True, exist_ok=True)
            f.write_bytes(data)
        self.reply()


server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
threading.Thread(target=server.serve_forever, daemon=True).start()
url = f"http://127.0.0.1:{server.server_port}/"
root = repo / ".rt" / "cache" / "hyperframes" / "chrome" / "chrome-headless-shell"
chrome = sorted(root.glob("*/chrome-headless-shell-win64/chrome-headless-shell.exe"))[-1]
env = {**os.environ, "VK_LOADER_DRIVERS_SELECT": "*swiftshader*", "VK_LOADER_LAYERS_DISABLE": "~implicit~", "DISABLE_LAYER_NV_OPTIMUS_1": "1"}
p = subprocess.Popen([str(chrome), "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--remote-debugging-port=0", "--window-size=1200,900", url], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
ok = ended.wait(45 * 60)
p.kill()
print("finished" if ok else "not finished in 45 minutes")
