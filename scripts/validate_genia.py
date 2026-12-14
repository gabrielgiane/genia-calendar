#!/usr/bin/env python3
"""Static regression checks for Genia's single-page web application.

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

for required in (INDEX, SW, MANIFEST, ROOT / "app.js", ROOT / "menstrual-cycle.js"):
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
for marker in ("<html lang=\"it\"", "Genia Calendar AI", "geniaHandleNativeAuthCallback"):
    if marker not in combined:
        raise SystemExit(f"Controllo regressione fallito: marker mancante: {marker}")

android_manifest = (ROOT / "android-widget/app/src/main/AndroidManifest.xml").read_text(encoding="utf-8")
main_activity = (ROOT / "android-widget/app/src/main/java/it/genia/widget/MainActivity.java").read_text(encoding="utf-8")
android_gradle = (ROOT / "android-widget/app/build.gradle").read_text(encoding="utf-8")
android_strings = (ROOT / "android-widget/app/src/main/res/values/strings.xml").read_text(encoding="utf-8")
workflow = (ROOT / ".github/workflows/build-genia-widget.yml").read_text(encoding="utf-8")
google_sync = (ROOT / "supabase/functions/google-calendar-sync/index.ts").read_text(encoding="utf-8")
genia_ai = (ROOT / "supabase/functions/genia-ai/index.ts").read_text(encoding="utf-8")
if "WakeWordService" in android_manifest or "WakeWordService" in main_activity or "startWakeWord" in application:
    raise SystemExit("Il servizio di attivazione continua «Ciao Genia» deve essere assente.")
if "startSpeechInput" not in main_activity or "startSpeechInput" not in application:
    raise SystemExit("La dettatura vocale dentro Genia deve restare disponibile.")
if "vosk-android" in android_gradle or "model-it" in workflow:
    raise SystemExit("Le dipendenze del servizio wake-word non devono essere incluse.")
if "versionCode 9" not in android_gradle or "versionName '2.5.0'" not in android_gradle:
    raise SystemExit("Versione Android non aggiornata.")
if '<string name="app_name">Genia Calendar AI</string>' not in android_strings:
    raise SystemExit("Nome Android non aggiornato a Genia Calendar AI.")
for section in ("calendarWorkspace", "birthdaysWorkspace", "workShiftsWorkspace", "deadlinesWorkspace", "cycleWorkspace"):
    if f'id="{section}"' not in html:
        raise SystemExit(f"Sezione Genia mancante: {section}")
if any(marker in html.lower() for marker in ("gestione finanze", "carta fedeltà", "economia personale")):
    raise SystemExit("Le sezioni Finanze e Carte fedeltà devono restare separate/rimosse.")
if "pendingSync=true" not in application or "pending_delete" not in application:
    raise SystemExit("Le modifiche offline e le eliminazioni Google devono essere protette.")
if "cleanupGoogleDuplicatesAutomatically" in application:
    raise SystemExit("La sincronizzazione ordinaria non deve cancellare automaticamente eventi Google.")
if "localDataIsNewer" not in google_sync or "Completa prima le eliminazioni richieste" not in google_sync:
    raise SystemExit("La sincronizzazione Google deve rispettare le modifiche locali e le eliminazioni confermate.")
if "proposedDescription" not in genia_ai or "[GENIA_SCADENZA]" not in genia_ai:
    raise SystemExit("L'assistente AI deve preservare i metadati interni delle scadenze.")
if "eventVisibleNotes" not in application or "renderDeadlinesWorkspace" not in application:
    raise SystemExit("La sezione Scadenze deve restare integrata nel calendario.")
if "genia_cycle_records_" not in application or "geniaCurrentUserId" not in application or 'data-genia-section="cycle"' not in html or "backHomeCycle" not in application:
    raise SystemExit("Il registro ciclo deve essere privato, separato per account e raggiungibile dal menu.")
cycle_module = (ROOT / "menstrual-cycle.js").read_text(encoding="utf-8")
if "cycleProfileSelect" not in html or "cycleProfileForm" not in html or "profileId" not in cycle_module or "genia_cycle_profiles_" not in application:
    raise SystemExit("Il registro ciclo deve supportare più profili separati e inclusi nel backup.")
if "Prossimo ciclo stimato" not in (ROOT / "menstrual-cycle.js").read_text(encoding="utf-8") or "Periodo fertile stimato" not in (ROOT / "menstrual-cycle.js").read_text(encoding="utf-8") or "Ovulazione stimata" not in (ROOT / "menstrual-cycle.js").read_text(encoding="utf-8") or "geniaCurrentUserId" not in (ROOT / "menstrual-cycle.js").read_text(encoding="utf-8"):
    raise SystemExit("La sezione ciclo deve mostrare una previsione chiaramente indicata come stima.")

print(f"OK: {len(parser.scripts)} script inline, service worker, manifest, sezioni, sincronizzazione e wake-word removal validati.")
