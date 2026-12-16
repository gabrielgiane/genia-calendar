#!/usr/bin/env python3
"""Static regression checks for Giemia's single-page web application.

This deliberately uses only Python's standard library and Node.js so the
checks run in GitHub Actions without installing application dependencies.
"""
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit, unquote
import json
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]
INDEX = ROOT / "index.html"
SW = ROOT / "sw.js"
MANIFEST = ROOT / "manifest.webmanifest"

class ScriptExtractor(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=False)
        self.in_script = False
        self.external = False
        self.parts = []
        self.scripts = []
        self.local_scripts = []
        self.errors = []

    def handle_starttag(self, tag, attrs):
        if tag.lower() != "script":
            return
        if self.in_script:
            self.errors.append("Tag <script> annidato o non chiuso.")
        attrs = dict(attrs)
        self.in_script = True
        self.external = bool(attrs.get("src"))
        if self.external:
            src = attrs.get("src", "")
            parsed = urlsplit(src)
            if not parsed.scheme and not parsed.netloc and src and not src.startswith("/"):
                self.local_scripts.append(unquote(parsed.path))
        self.parts = []

    def handle_data(self, data):
        if self.in_script and not self.external:
            self.parts.append(data)

    def handle_endtag(self, tag):
        if tag.lower() != "script" or not self.in_script:
            return
        if not self.external:
            self.scripts.append("".join(self.parts))
        self.in_script = False
        self.external = False
        self.parts = []

def run(command):
    subprocess.run(command, check=True, cwd=ROOT)

for required in (INDEX, SW, MANIFEST, ROOT / "app.js"):
    if not required.is_file():
        raise SystemExit(f"File obbligatorio mancante: {required.relative_to(ROOT)}")

parser = ScriptExtractor()
parser.feed(INDEX.read_text(encoding="utf-8"))
parser.close()
if parser.in_script:
    parser.errors.append("Tag <script> lasciato aperto.")
if parser.errors:
    raise SystemExit("\n".join(parser.errors))
if not parser.scripts:
    raise SystemExit("Nessuno script JavaScript inline trovato in index.html.")

with tempfile.TemporaryDirectory(prefix="genia-check-") as tmp:
    for number, source in enumerate(parser.scripts, 1):
        if not source.strip():
            continue
        target = Path(tmp) / f"inline-{number}.js"
        target.write_text(source, encoding="utf-8")
        run(["node", "--check", str(target)])

for relative in parser.local_scripts:
    target = (ROOT / relative).resolve()
    if ROOT.resolve() not in target.parents or not target.is_file():
        raise SystemExit(f"Script locale mancante o fuori progetto: {relative}")
    run(["node", "--check", str(target)])

run(["node", "--check", str(SW)])
json.loads(MANIFEST.read_text(encoding="utf-8"))

html = INDEX.read_text(encoding="utf-8")
application = (ROOT / "app.js").read_text(encoding="utf-8")
combined = html + application
for marker in ("<html lang=\"it\"", "Giemia AI", "geniaHandleNativeAuthCallback"):
    if marker not in combined:
        raise SystemExit(f"Controllo regressione fallito: marker mancante: {marker}")

print(f"OK: {len(parser.scripts)} script inline, service worker e manifest validati.")
