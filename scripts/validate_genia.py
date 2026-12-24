#!/usr/bin/env python3
"""Static regression checks for Giemia's single-page web application.

This deliberately uses only Python's standard library and Node.js so the
checks run in GitHub Actions without installing application dependencies.
"""
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit, unquote
import json
import re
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
for marker in ("<html lang=\"it\"", "Giemia Calendario", "geniaHandleNativeAuthCallback"):
    if marker not in combined:
        raise SystemExit(f"Controllo regressione fallito: marker mancante: {marker}")

# Regressioni 2.4.6: nome "Giemia Calendario" e compleanno -> WhatsApp.
manifest_data = json.loads(MANIFEST.read_text(encoding="utf-8"))
if manifest_data.get("name") != "Giemia Calendario":
    raise SystemExit("Controllo regressione fallito: nome manifest non è Giemia Calendario")
if "<title>Giemia Calendario</title>" not in html:
    raise SystemExit("Controllo regressione fallito: titolo pagina non è Giemia Calendario")
if re.search(r"Giemia Calendar(?!io)", combined):
    raise SystemExit("Controllo regressione fallito: resta il vecchio nome Giemia Calendar")
for marker in ("normalizeWhatsAppPhone", "birthdayWhatsAppUrl", "geniaOpenNativeSection",
               "phone:normalizeWhatsAppPhone(b.phone)", "message:birthdayWhatsAppMessage(b)"):
    if marker not in application:
        raise SystemExit(f"Controllo regressione fallito: marker compleanni mancante: {marker}")
receiver = (ROOT / "android-widget/app/src/main/java/it/genia/widget/NativeReminderReceiver.java").read_text(encoding="utf-8")
for marker in ("https://wa.me/", "birthday_phone", "birthday_message", "birthday_notification_id",
               "genia_open_section", "com.whatsapp"):
    if marker not in receiver:
        raise SystemExit(f"Controllo regressione fallito: marker notifica Android mancante: {marker}")
strings = (ROOT / "android-widget/app/src/main/res/values/strings.xml").read_text(encoding="utf-8")
if "Giemia Calendario" not in strings:
    raise SystemExit("Controllo regressione fallito: etichetta launcher non è Giemia Calendario")

# Regressioni 2.4.6: Messaggi programmati WhatsApp (come i compleanni, ma liberi).
for marker in ("Messaggi programmati", 'data-genia-section="messages"', 'id="messagesWorkspace"',
               'id="scheduledMessageForm"', 'data-message-template="buongiorno"',
               "Tocca <strong>Invia messaggio</strong>: si apre WhatsApp con il testo già pronto, poi premi invio tu",
               'id="backHomeMessages"'):
    if marker not in html:
        raise SystemExit(f"Controllo regressione fallito: marker messaggi programmati mancante in index.html: {marker}")
for marker in ("giemia_scheduled_messages_v1", "SCHEDULED_MESSAGE_TEMPLATES", "scheduledMessageResolvedText",
               "scheduledMessageNextOccurrence", "renderScheduledMessagesWorkspace",
               "messages:nativeMessages", "phone:normalizeWhatsAppPhone(m.phone)",
               "message:scheduledMessageResolvedText(m)", "data-message-action"):
    if marker not in application:
        raise SystemExit(f"Controllo regressione fallito: marker messaggi programmati mancante in app.js: {marker}")
scheduler = (ROOT / "android-widget/app/src/main/java/it/genia/widget/NativeReminderScheduler.java").read_text(encoding="utf-8")
for marker in ('"messages"', "nextMessageOccurrence", '"message"', "message_phone", "message_text",
               "message_notification_id", "giemia://message/"):
    if marker not in scheduler:
        raise SystemExit(f"Controllo regressione fallito: marker scheduler messaggi mancante: {marker}")
for marker in ('"message".equals(kind)', "Messaggio per ", "Invia messaggio",
               "si apre WhatsApp con il testo già pronto, poi premi invio tu",
               '"messages"', "addAction"):
    if marker not in receiver:
        raise SystemExit(f"Controllo regressione fallito: marker notifica messaggi mancante: {marker}")

# Regressioni 2.4.6: correzioni analisi "solite regole" (offline, Indietro,
# widget, backup, notifiche, scheda Oggi, nomi coerenti).
for marker in ("let calendarNotificationSettings=readLocal('genia_calendar_notification_settings'",
               "window.geniaHandleBack", "geniaCurrentView", "giemia_cycle_profiles_v1",
               "giemia-calendario-backup-", "friendlyErrorMessage",
               "getNotificationStatus", "openNotificationSettings",
               "geniaOpenNativeEvent", "renderTodaySummary()"):
    if marker not in application:
        raise SystemExit(f"Controllo regressione fallito: marker correzioni mancante in app.js: {marker}")
for marker in ("＋ Aggiungi turni", "data-open-deadline-form", "Apri impostazioni notifiche"):
    if marker not in html:
        raise SystemExit(f"Controllo regressione fallito: marker correzioni mancante in index.html: {marker}")
if "Chat rapido con Giemia AI" in combined:
    raise SystemExit("Controllo regressione fallito: restano testi vecchi incoerenti")
# Il testo Chrome resta solo per il browser: in app Android lo sostituisce
# updateNotificationIntroText() con il permesso notifiche Android.
if "updateNotificationIntroText" not in application or "permesso notifiche Android" not in application:
    raise SystemExit("Controllo regressione fallito: testo notifiche per contesto mancante")
android_manifest = (ROOT / "android-widget/app/src/main/AndroidManifest.xml").read_text(encoding="utf-8")
for marker in (".GeniaWidgetProvider", "android.appwidget.action.APPWIDGET_UPDATE",
               "android.appwidget.provider", "@xml/genia_widget_info"):
    if marker not in android_manifest:
        raise SystemExit(f"Controllo regressione fallito: receiver widget mancante nel manifest: {marker}")
main_activity = (ROOT / "android-widget/app/src/main/java/it/genia/widget/MainActivity.java").read_text(encoding="utf-8")
for marker in ("setDownloadListener", "geniaHandleBack", "getNotificationStatus",
               "openNotificationSettings", "saveBase64Download", "giemia-calendario-backup-"):
    if marker not in main_activity:
        raise SystemExit(f"Controllo regressione fallito: marker correzioni mancante in MainActivity: {marker}")
if "GIEMIA AI" in main_activity or "Chat rapido" in main_activity:
    raise SystemExit("Controllo regressione fallito: restano testi nativi vecchi")
for marker in ("Invia auguri", '"deadlines"', "genia_open_event_date"):
    if marker not in receiver:
        raise SystemExit(f"Controllo regressione fallito: marker notifiche corrette mancante: {marker}")
if "getActualMaximum(Calendar.DAY_OF_MONTH)" not in scheduler:
    raise SystemExit("Controllo regressione fallito: compleanno 29/2 non allineato al 28/2")
if "Parla o scrivi a Giemia" not in strings:
    raise SystemExit("Controllo regressione fallito: descrizione widget non aggiornata")

# Regressioni 2.4.7: rubrica del telefono in Messaggi programmati e
# Compleanni, più icona calendario professionale.
build_gradle = (ROOT / "android-widget/app/build.gradle").read_text(encoding="utf-8")
if "versionCode 15" not in build_gradle or "versionName '2.4.7'" not in build_gradle:
    raise SystemExit("Controllo regressione fallito: versione Android non è 2.4.7/15")
if "Giemia Calendario 2.4.7" not in html:
    raise SystemExit("Controllo regressione fallito: versione 2.4.7 non mostrata nell'app")
for marker in ('id="pickScheduledMessageContact"', 'id="pickBirthdayContact"',
               'id="birthdayContactStatus"', "📇 Scegli dalla rubrica"):
    if marker not in html:
        raise SystemExit(f"Controllo regressione fallito: pulsante rubrica mancante in index.html: {marker}")
if html.count("📇 Scegli dalla rubrica") != 2:
    raise SystemExit("Controllo regressione fallito: il pulsante rubrica deve esserci in Messaggi e Compleanni")
for marker in ("function openContactPicker(target)", "window.GeniaNative.openContactPicker(safeTarget)",
               "openContactPicker('messages')", "openContactPicker('birthday')",
               "window.geniaContactPicked", "window.geniaContactPickerCancelled",
               "window.geniaContactPickerError", "function applyPickedContact(name,phone,target)",
               "function formatPhoneForDisplay(value)",
               "Sul browser scrivi nome e numero a mano, oppure scegli dai compleanni",
               "Questo contatto non ha un numero di telefono"):
    if marker not in application:
        raise SystemExit(f"Controllo regressione fallito: marker rubrica mancante in app.js: {marker}")
for marker in ("openContactPicker(String target)", "Intent.ACTION_PICK",
               "ContactsContract.CommonDataKinds.Phone.CONTENT_URI",
               "ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME",
               "ContactsContract.CommonDataKinds.Phone.NUMBER",
               "geniaContactPicked", "geniaContactPickerCancelled",
               "geniaContactPickerError", "org.json.JSONObject.quote"):
    if marker not in main_activity:
        raise SystemExit(f"Controllo regressione fallito: marker rubrica mancante in MainActivity: {marker}")
if "READ_CONTACTS" in android_manifest:
    raise SystemExit("Controllo regressione fallito: il selettore rubrica non deve richiedere READ_CONTACTS")

icon_svg = (ROOT / "icon.svg").read_text(encoding="utf-8")
if 'viewBox="0 0 512 512"' not in icon_svg or "Giemia Calendario" not in icon_svg:
    raise SystemExit("Controllo regressione fallito: sorgente icona SVG 512 mancante")
manifest_icons = manifest_data.get("icons") or []
if not any(icon.get("src") == "./icon.svg" and icon.get("type") == "image/svg+xml"
           for icon in manifest_icons):
    raise SystemExit("Controllo regressione fallito: icona PWA non aggiornata")
if './icon.svg' not in html or 'genia-logo.jpg' in combined:
    raise SystemExit("Controllo regressione fallito: favicon/logo in-app non aggiornati")
for relative in (
        "android-widget/app/src/main/res/drawable/ic_launcher_background.xml",
        "android-widget/app/src/main/res/drawable/ic_launcher_foreground.xml",
        "android-widget/app/src/main/res/drawable/ic_launcher_monochrome.xml",
        "android-widget/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml",
        "android-widget/app/src/main/res/mipmap-anydpi-v26/ic_launcher_round.xml"):
    if not (ROOT / relative).is_file():
        raise SystemExit(f"Controllo regressione fallito: risorsa icona mancante: {relative}")
adaptive_icon = (ROOT / "android-widget/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml").read_text(encoding="utf-8")
for marker in ("@drawable/ic_launcher_background", "@drawable/ic_launcher_foreground",
               "@drawable/ic_launcher_monochrome"):
    if marker not in adaptive_icon:
        raise SystemExit(f"Controllo regressione fallito: livello icona adattiva mancante: {marker}")
foreground = (ROOT / "android-widget/app/src/main/res/drawable/ic_launcher_foreground.xml").read_text(encoding="utf-8")
if 'android:viewportWidth="108"' not in foreground or 'android:viewportHeight="108"' not in foreground:
    raise SystemExit("Controllo regressione fallito: primo piano icona non è 108dp")
for marker in ('android:icon="@mipmap/ic_launcher"', 'android:roundIcon="@mipmap/ic_launcher_round"'):
    if marker not in android_manifest:
        raise SystemExit(f"Controllo regressione fallito: icona manifest non aggiornata: {marker}")
if "genia_logo" in android_manifest or "genia_logo" in main_activity:
    raise SystemExit("Controllo regressione fallito: resta il vecchio logo JPEG 192x192")

print(f"OK: {len(parser.scripts)} script inline, service worker e manifest validati.")
