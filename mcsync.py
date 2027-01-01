# -*- coding: utf-8 -*-
"""
mcsync.py - servidor de sincronitzacio del MCbutxaca al PC (xarxa local, sense internet).
B61 · WhatsApp @Josep1958 · Llicencia MIT

  python mcsync.py            engega el servidor i obre la pagina amb el QR per emparellar el mobil
  python mcsync.py --app      engega el servidor i obre el MCbutxaca local (http://localhost:8770/)
  python mcsync.py --inici    l'afegeix a l'inici de Windows (s'engega sol, sense finestra)
  python mcsync.py --treu     el treu de l'inici de Windows
  python mcsync.py --qr       obre la pagina del QR (si el servidor ja corre)

Guarda les dades a la carpeta "mcsync_dades", al costat d'aquest fitxer (amb copies de seguretat).
Inclou qrcode-generator (c) Kazuhiko Arase, llicencia MIT.
"""
import base64, hashlib, hmac, json, mimetypes, os, secrets, socket, sys, time, webbrowser
import threading, urllib.parse
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler

VERSIO = "1.3"
PORT = 8770
APP_URL = "https://jdachs.github.io/MCbutxaca/"
MAX_BYTES = 20 * 1024 * 1024
DIR = os.path.dirname(os.path.abspath(__file__))
DADES_DIR = os.path.join(DIR, "mcsync_dades")
CFG = os.path.join(DIR, "mcsync_config.json")
LOG = os.path.join(DADES_DIR, "mcsync.log")
DADES = os.path.join(DADES_DIR, "dades.json")
HOST = socket.gethostname()
os.makedirs(DADES_DIR, exist_ok=True)


def log(*a):
    line = time.strftime("%Y-%m-%d %H:%M:%S ") + " ".join(str(x) for x in a)
    try:
        if sys.stdout:
            print(line, flush=True)
    except Exception:
        pass
    try:
        if os.path.exists(LOG) and os.path.getsize(LOG) > 1_000_000:
            os.replace(LOG, LOG + ".1")
        with open(LOG, "a", encoding="utf-8") as f:
            f.write(line + "\n")
    except Exception:
        pass


def config():
    try:
        with open(CFG, encoding="utf-8") as f:
            c = json.load(f)
        if c.get("token"):
            return c
    except Exception:
        pass
    c = {"token": secrets.token_urlsafe(18)}
    with open(CFG, "w", encoding="utf-8") as f:
        json.dump(c, f)
    return c


TOKEN = config()["token"]


def ips():
    out = []
    try:  # IP principal (no envia res, nomes tria la sortida)
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("10.255.255.255", 1))
        out.append(s.getsockname()[0])
        s.close()
    except Exception:
        pass
    try:
        for i in socket.getaddrinfo(HOST, None, socket.AF_INET):
            out.append(i[4][0])
    except Exception:
        pass
    seen, res = set(), []
    for ip in out:
        if ip.startswith("127.") or ip in seen:
            continue
        seen.add(ip)
        res.append(ip)
    rank = lambda ip: 0 if ip == res[0] else 1 if ip.startswith(("192.168.", "10.")) else 2
    return sorted(res, key=rank)


# avis instantani: /espera queda obert fins que les dades canvien (o 25 s)
CANVI = threading.Condition()
ESTAT = {"etag": None}
BLOC = threading.Lock()
# presència (qui té el node connectat) i peticions "dona'm el node" entre aparells (només en memòria)
PRES = {}      # id -> {"id","nom","node","on","t"}
DEMANA = {}    # id destinatari -> {"de","nom","t"}


def etag_of(b):
    return '"' + hashlib.sha256(b).hexdigest()[:20] + '"'


def llegeix():
    try:
        with open(DADES, "rb") as f:
            return f.read()
    except FileNotFoundError:
        return b"{}"


def desa(b):
    # copia de seguretat com a molt cada hora, en guardem 10
    try:
        if os.path.exists(DADES):
            b1 = DADES + ".1"
            if not os.path.exists(b1) or time.time() - os.path.getmtime(b1) > 3600:
                for i in range(9, 0, -1):
                    if os.path.exists(DADES + ".%d" % i):
                        os.replace(DADES + ".%d" % i, DADES + ".%d" % (i + 1))
                with open(DADES, "rb") as f, open(b1, "wb") as g:
                    g.write(f.read())
    except Exception as e:
        log("avis copia:", e)
    tmp = DADES + ".tmp"
    with open(tmp, "wb") as f:
        f.write(b)
    os.replace(tmp, DADES)


def sync_link(urls, base=APP_URL):
    j = json.dumps({"u": urls, "t": TOKEN, "h": HOST}, separators=(",", ":")).encode()
    return base + "#sync=" + base64.urlsafe_b64encode(j).decode().rstrip("=")


# fitxers del MCbutxaca local (si mcsync.py es a la mateixa carpeta que index.html)
TIPUS = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
         ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".ico": "image/x-icon",
         ".md": "text/plain; charset=utf-8", ".txt": "text/plain; charset=utf-8"}
TE_APP = os.path.exists(os.path.join(DIR, "index.html"))


def fitxer_app(path):
    rel = path.lstrip("/") or "index.html"
    if rel.endswith("/"):
        rel += "index.html"
    full = os.path.realpath(os.path.join(DIR, rel))
    base = os.path.realpath(DIR)
    nom = os.path.basename(full).lower()
    if not full.startswith(base + os.sep) or nom.startswith("mcsync") or "mcsync_dades" in full:
        return None, None
    ext = os.path.splitext(full)[1].lower()
    if ext not in TIPUS or not os.path.isfile(full):
        return None, None
    return full, TIPUS[ext]


QRJS = base64.b64decode("""
dmFyIHFyY29kZT0oZnVuY3Rpb24oKXt2YXIgUD1mdW5jdGlvbih4LHcpe3ZhciBnPTIzNixsPTE3LG49eCxzPU9bd10sdD1udWxs
LHI9MCxoPW51bGwsaT1bXSx2PXt9LF89ZnVuY3Rpb24oYSxmKXtyPW4qNCsxNyx0PShmdW5jdGlvbihlKXtmb3IodmFyIHU9bmV3
IEFycmF5KGUpLG89MDtvPGU7bys9MSl7dVtvXT1uZXcgQXJyYXkoZSk7Zm9yKHZhciBkPTA7ZDxlO2QrPTEpdVtvXVtkXT1udWxs
fXJldHVybiB1fSkociksQigwLDApLEIoci03LDApLEIoMCxyLTcpLEUoKSxUKCksbShhLGYpLG4+PTcmJk4oYSksaD09bnVsbCYm
KGg9bnIobixzLGkpKSxVKGgsZil9LEI9ZnVuY3Rpb24oYSxmKXtmb3IodmFyIGU9LTE7ZTw9NztlKz0xKWlmKCEoYStlPD0tMXx8
cjw9YStlKSlmb3IodmFyIHU9LTE7dTw9Nzt1Kz0xKWYrdTw9LTF8fHI8PWYrdXx8KDA8PWUmJmU8PTYmJih1PT0wfHx1PT02KXx8
MDw9dSYmdTw9NiYmKGU9PTB8fGU9PTYpfHwyPD1lJiZlPD00JiYyPD11JiZ1PD00P3RbYStlXVtmK3VdPSEwOnRbYStlXVtmK3Vd
PSExKX0seT1mdW5jdGlvbigpe2Zvcih2YXIgYT0wLGY9MCxlPTA7ZTw4O2UrPTEpe18oITAsZSk7dmFyIHU9ay5nZXRMb3N0UG9p
bnQodik7KGU9PTB8fGE+dSkmJihhPXUsZj1lKX1yZXR1cm4gZn0sVD1mdW5jdGlvbigpe2Zvcih2YXIgYT04O2E8ci04O2ErPTEp
dFthXVs2XT09bnVsbCYmKHRbYV1bNl09YSUyPT0wKTtmb3IodmFyIGY9ODtmPHItODtmKz0xKXRbNl1bZl09PW51bGwmJih0WzZd
W2ZdPWYlMj09MCl9LEU9ZnVuY3Rpb24oKXtmb3IodmFyIGE9ay5nZXRQYXR0ZXJuUG9zaXRpb24obiksZj0wO2Y8YS5sZW5ndGg7
Zis9MSlmb3IodmFyIGU9MDtlPGEubGVuZ3RoO2UrPTEpe3ZhciB1PWFbZl0sbz1hW2VdO2lmKHRbdV1bb109PW51bGwpZm9yKHZh
ciBkPS0yO2Q8PTI7ZCs9MSlmb3IodmFyIGM9LTI7Yzw9MjtjKz0xKWQ9PS0yfHxkPT0yfHxjPT0tMnx8Yz09Mnx8ZD09MCYmYz09
MD90W3UrZF1bbytjXT0hMDp0W3UrZF1bbytjXT0hMX19LE49ZnVuY3Rpb24oYSl7Zm9yKHZhciBmPWsuZ2V0QkNIVHlwZU51bWJl
cihuKSxlPTA7ZTwxODtlKz0xKXt2YXIgdT0hYSYmKGY+PmUmMSk9PTE7dFtNYXRoLmZsb29yKGUvMyldW2UlMytyLTgtM109dX1m
b3IodmFyIGU9MDtlPDE4O2UrPTEpe3ZhciB1PSFhJiYoZj4+ZSYxKT09MTt0W2UlMytyLTgtM11bTWF0aC5mbG9vcihlLzMpXT11
fX0sbT1mdW5jdGlvbihhLGYpe2Zvcih2YXIgZT1zPDwzfGYsdT1rLmdldEJDSFR5cGVJbmZvKGUpLG89MDtvPDE1O28rPTEpe3Zh
ciBkPSFhJiYodT4+byYxKT09MTtvPDY/dFtvXVs4XT1kOm88OD90W28rMV1bOF09ZDp0W3ItMTUrb11bOF09ZH1mb3IodmFyIG89
MDtvPDE1O28rPTEpe3ZhciBkPSFhJiYodT4+byYxKT09MTtvPDg/dFs4XVtyLW8tMV09ZDpvPDk/dFs4XVsxNS1vLTErMV09ZDp0
WzhdWzE1LW8tMV09ZH10W3ItOF1bOF09IWF9LFU9ZnVuY3Rpb24oYSxmKXtmb3IodmFyIGU9LTEsdT1yLTEsbz03LGQ9MCxjPWsu
Z2V0TWFza0Z1bmN0aW9uKGYpLHA9ci0xO3A+MDtwLT0yKWZvcihwPT02JiYocC09MSk7Oyl7Zm9yKHZhciBiPTA7YjwyO2IrPTEp
aWYodFt1XVtwLWJdPT1udWxsKXt2YXIgQz0hMTtkPGEubGVuZ3RoJiYoQz0oYVtkXT4+Pm8mMSk9PTEpO3ZhciBBPWModSxwLWIp
O0EmJihDPSFDKSx0W3VdW3AtYl09QyxvLT0xLG89PS0xJiYoZCs9MSxvPTcpfWlmKHUrPWUsdTwwfHxyPD11KXt1LT1lLGU9LWU7
YnJlYWt9fX0sSD1mdW5jdGlvbihhLGYpe2Zvcih2YXIgZT0wLHU9MCxvPTAsZD1uZXcgQXJyYXkoZi5sZW5ndGgpLGM9bmV3IEFy
cmF5KGYubGVuZ3RoKSxwPTA7cDxmLmxlbmd0aDtwKz0xKXt2YXIgYj1mW3BdLmRhdGFDb3VudCxDPWZbcF0udG90YWxDb3VudC1i
O3U9TWF0aC5tYXgodSxiKSxvPU1hdGgubWF4KG8sQyksZFtwXT1uZXcgQXJyYXkoYik7Zm9yKHZhciBBPTA7QTxkW3BdLmxlbmd0
aDtBKz0xKWRbcF1bQV09MjU1JmEuZ2V0QnVmZmVyKClbQStlXTtlKz1iO3ZhciBSPWsuZ2V0RXJyb3JDb3JyZWN0UG9seW5vbWlh
bChDKSxJPUsoZFtwXSxSLmdldExlbmd0aCgpLTEpLFM9SS5tb2QoUik7Y1twXT1uZXcgQXJyYXkoUi5nZXRMZW5ndGgoKS0xKTtm
b3IodmFyIEE9MDtBPGNbcF0ubGVuZ3RoO0ErPTEpe3ZhciBYPUErUy5nZXRMZW5ndGgoKS1jW3BdLmxlbmd0aDtjW3BdW0FdPVg+
PTA/Uy5nZXRBdChYKTowfX1mb3IodmFyIFo9MCxBPTA7QTxmLmxlbmd0aDtBKz0xKVorPWZbQV0udG90YWxDb3VudDtmb3IodmFy
IEo9bmV3IEFycmF5KFopLFE9MCxBPTA7QTx1O0ErPTEpZm9yKHZhciBwPTA7cDxmLmxlbmd0aDtwKz0xKUE8ZFtwXS5sZW5ndGgm
JihKW1FdPWRbcF1bQV0sUSs9MSk7Zm9yKHZhciBBPTA7QTxvO0ErPTEpZm9yKHZhciBwPTA7cDxmLmxlbmd0aDtwKz0xKUE8Y1tw
XS5sZW5ndGgmJihKW1FdPWNbcF1bQV0sUSs9MSk7cmV0dXJuIEp9LG5yPWZ1bmN0aW9uKGEsZixlKXtmb3IodmFyIHU9WS5nZXRS
U0Jsb2NrcyhhLGYpLG89RygpLGQ9MDtkPGUubGVuZ3RoO2QrPTEpe3ZhciBjPWVbZF07by5wdXQoYy5nZXRNb2RlKCksNCksby5w
dXQoYy5nZXRMZW5ndGgoKSxrLmdldExlbmd0aEluQml0cyhjLmdldE1vZGUoKSxhKSksYy53cml0ZShvKX1mb3IodmFyIHA9MCxk
PTA7ZDx1Lmxlbmd0aDtkKz0xKXArPXVbZF0uZGF0YUNvdW50O2lmKG8uZ2V0TGVuZ3RoSW5CaXRzKCk+cCo4KXRocm93ImNvZGUg
bGVuZ3RoIG92ZXJmbG93LiAoIitvLmdldExlbmd0aEluQml0cygpKyI+IitwKjgrIikiO2ZvcihvLmdldExlbmd0aEluQml0cygp
KzQ8PXAqOCYmby5wdXQoMCw0KTtvLmdldExlbmd0aEluQml0cygpJTghPTA7KW8ucHV0Qml0KCExKTtmb3IoOyEoby5nZXRMZW5n
dGhJbkJpdHMoKT49cCo4fHwoby5wdXQoZyw4KSxvLmdldExlbmd0aEluQml0cygpPj1wKjgpKTspby5wdXQobCw4KTtyZXR1cm4g
SChvLHUpfTt2LmFkZERhdGE9ZnVuY3Rpb24oYSxmKXtmPWZ8fCJCeXRlIjt2YXIgZT1udWxsO3N3aXRjaChmKXtjYXNlIk51bWVy
aWMiOmU9JChhKTticmVhaztjYXNlIkFscGhhbnVtZXJpYyI6ZT1XKGEpO2JyZWFrO2Nhc2UiQnl0ZSI6ZT1WKGEpO2JyZWFrO2Nh
c2UiS2FuamkiOmU9cShhKTticmVhaztkZWZhdWx0OnRocm93Im1vZGU6IitmfWkucHVzaChlKSxoPW51bGx9LHYuaXNEYXJrPWZ1
bmN0aW9uKGEsZil7aWYoYTwwfHxyPD1hfHxmPDB8fHI8PWYpdGhyb3cgYSsiLCIrZjtyZXR1cm4gdFthXVtmXX0sdi5nZXRNb2R1
bGVDb3VudD1mdW5jdGlvbigpe3JldHVybiByfSx2Lm1ha2U9ZnVuY3Rpb24oKXtpZihuPDEpe2Zvcih2YXIgYT0xO2E8NDA7YSsr
KXtmb3IodmFyIGY9WS5nZXRSU0Jsb2NrcyhhLHMpLGU9RygpLHU9MDt1PGkubGVuZ3RoO3UrKyl7dmFyIG89aVt1XTtlLnB1dChv
LmdldE1vZGUoKSw0KSxlLnB1dChvLmdldExlbmd0aCgpLGsuZ2V0TGVuZ3RoSW5CaXRzKG8uZ2V0TW9kZSgpLGEpKSxvLndyaXRl
KGUpfWZvcih2YXIgZD0wLHU9MDt1PGYubGVuZ3RoO3UrKylkKz1mW3VdLmRhdGFDb3VudDtpZihlLmdldExlbmd0aEluQml0cygp
PD1kKjgpYnJlYWt9bj1hfV8oITEseSgpKX0sdi5jcmVhdGVUYWJsZVRhZz1mdW5jdGlvbihhLGYpe2E9YXx8MixmPXR5cGVvZiBm
PiJ1Ij9hKjQ6Zjt2YXIgZT0iIjtlKz0nPHRhYmxlIHN0eWxlPSInLGUrPSIgYm9yZGVyLXdpZHRoOiAwcHg7IGJvcmRlci1zdHls
ZTogbm9uZTsiLGUrPSIgYm9yZGVyLWNvbGxhcHNlOiBjb2xsYXBzZTsiLGUrPSIgcGFkZGluZzogMHB4OyBtYXJnaW46ICIrZisi
cHg7IixlKz0nIj4nLGUrPSI8dGJvZHk+Ijtmb3IodmFyIHU9MDt1PHYuZ2V0TW9kdWxlQ291bnQoKTt1Kz0xKXtlKz0iPHRyPiI7
Zm9yKHZhciBvPTA7bzx2LmdldE1vZHVsZUNvdW50KCk7bys9MSllKz0nPHRkIHN0eWxlPSInLGUrPSIgYm9yZGVyLXdpZHRoOiAw
cHg7IGJvcmRlci1zdHlsZTogbm9uZTsiLGUrPSIgYm9yZGVyLWNvbGxhcHNlOiBjb2xsYXBzZTsiLGUrPSIgcGFkZGluZzogMHB4
OyBtYXJnaW46IDBweDsiLGUrPSIgd2lkdGg6ICIrYSsicHg7IixlKz0iIGhlaWdodDogIithKyJweDsiLGUrPSIgYmFja2dyb3Vu
ZC1jb2xvcjogIixlKz12LmlzRGFyayh1LG8pPyIjMDAwMDAwIjoiI2ZmZmZmZiIsZSs9IjsiLGUrPSciLz4nO2UrPSI8L3RyPiJ9
cmV0dXJuIGUrPSI8L3Rib2R5PiIsZSs9IjwvdGFibGU+IixlfSx2LmNyZWF0ZVN2Z1RhZz1mdW5jdGlvbihhLGYsZSx1KXt2YXIg
bz17fTt0eXBlb2YgYXJndW1lbnRzWzBdPT0ib2JqZWN0IiYmKG89YXJndW1lbnRzWzBdLGE9by5jZWxsU2l6ZSxmPW8ubWFyZ2lu
LGU9by5hbHQsdT1vLnRpdGxlKSxhPWF8fDIsZj10eXBlb2YgZj4idSI/YSo0OmYsZT10eXBlb2YgZT09InN0cmluZyI/e3RleHQ6
ZX06ZXx8e30sZS50ZXh0PWUudGV4dHx8bnVsbCxlLmlkPWUudGV4dD9lLmlkfHwicXJjb2RlLWRlc2NyaXB0aW9uIjpudWxsLHU9
dHlwZW9mIHU9PSJzdHJpbmciP3t0ZXh0OnV9OnV8fHt9LHUudGV4dD11LnRleHR8fG51bGwsdS5pZD11LnRleHQ/dS5pZHx8InFy
Y29kZS10aXRsZSI6bnVsbDt2YXIgZD12LmdldE1vZHVsZUNvdW50KCkqYStmKjIsYyxwLGIsQyxBPSIiLFI7Zm9yKFI9ImwiK2Er
IiwwIDAsIithKyIgLSIrYSsiLDAgMCwtIithKyJ6ICIsQSs9JzxzdmcgdmVyc2lvbj0iMS4xIiB4bWxucz0iaHR0cDovL3d3dy53
My5vcmcvMjAwMC9zdmciJyxBKz1vLnNjYWxhYmxlPyIiOicgd2lkdGg9IicrZCsncHgiIGhlaWdodD0iJytkKydweCInLEErPScg
dmlld0JveD0iMCAwICcrZCsiICIrZCsnIiAnLEErPScgcHJlc2VydmVBc3BlY3RSYXRpbz0ieE1pbllNaW4gbWVldCInLEErPXUu
dGV4dHx8ZS50ZXh0Pycgcm9sZT0iaW1nIiBhcmlhLWxhYmVsbGVkYnk9IicrRihbdS5pZCxlLmlkXS5qb2luKCIgIikudHJpbSgp
KSsnIic6IiIsQSs9Ij4iLEErPXUudGV4dD8nPHRpdGxlIGlkPSInK0YodS5pZCkrJyI+JytGKHUudGV4dCkrIjwvdGl0bGU+Ijoi
IixBKz1lLnRleHQ/JzxkZXNjcmlwdGlvbiBpZD0iJytGKGUuaWQpKyciPicrRihlLnRleHQpKyI8L2Rlc2NyaXB0aW9uPiI6IiIs
QSs9JzxyZWN0IHdpZHRoPSIxMDAlIiBoZWlnaHQ9IjEwMCUiIGZpbGw9IndoaXRlIiBjeD0iMCIgY3k9IjAiLz4nLEErPSc8cGF0
aCBkPSInLGI9MDtiPHYuZ2V0TW9kdWxlQ291bnQoKTtiKz0xKWZvcihDPWIqYStmLGM9MDtjPHYuZ2V0TW9kdWxlQ291bnQoKTtj
Kz0xKXYuaXNEYXJrKGIsYykmJihwPWMqYStmLEErPSJNIitwKyIsIitDK1IpO3JldHVybiBBKz0nIiBzdHJva2U9InRyYW5zcGFy
ZW50IiBmaWxsPSJibGFjayIvPicsQSs9Ijwvc3ZnPiIsQX0sdi5jcmVhdGVEYXRhVVJMPWZ1bmN0aW9uKGEsZil7YT1hfHwyLGY9
dHlwZW9mIGY+InUiP2EqNDpmO3ZhciBlPXYuZ2V0TW9kdWxlQ291bnQoKSphK2YqMix1PWYsbz1lLWY7cmV0dXJuIGVyKGUsZSxm
dW5jdGlvbihkLGMpe2lmKHU8PWQmJmQ8byYmdTw9YyYmYzxvKXt2YXIgcD1NYXRoLmZsb29yKChkLXUpL2EpLGI9TWF0aC5mbG9v
cigoYy11KS9hKTtyZXR1cm4gdi5pc0RhcmsoYixwKT8wOjF9ZWxzZSByZXR1cm4gMX0pfSx2LmNyZWF0ZUltZ1RhZz1mdW5jdGlv
bihhLGYsZSl7YT1hfHwyLGY9dHlwZW9mIGY+InUiP2EqNDpmO3ZhciB1PXYuZ2V0TW9kdWxlQ291bnQoKSphK2YqMixvPSIiO3Jl
dHVybiBvKz0iPGltZyIsbys9JyBzcmM9Iicsbys9di5jcmVhdGVEYXRhVVJMKGEsZiksbys9JyInLG8rPScgd2lkdGg9Iicsbys9
dSxvKz0nIicsbys9JyBoZWlnaHQ9Iicsbys9dSxvKz0nIicsZSYmKG8rPScgYWx0PSInLG8rPUYoZSksbys9JyInKSxvKz0iLz4i
LG99O3ZhciBGPWZ1bmN0aW9uKGEpe2Zvcih2YXIgZj0iIixlPTA7ZTxhLmxlbmd0aDtlKz0xKXt2YXIgdT1hLmNoYXJBdChlKTtz
d2l0Y2godSl7Y2FzZSI8IjpmKz0iJmx0OyI7YnJlYWs7Y2FzZSI+IjpmKz0iJmd0OyI7YnJlYWs7Y2FzZSImIjpmKz0iJmFtcDsi
O2JyZWFrO2Nhc2UnIic6Zis9IiZxdW90OyI7YnJlYWs7ZGVmYXVsdDpmKz11O2JyZWFrfX1yZXR1cm4gZn0sYXI9ZnVuY3Rpb24o
YSl7dmFyIGY9MTthPXR5cGVvZiBhPiJ1Ij9mKjI6YTt2YXIgZT12LmdldE1vZHVsZUNvdW50KCkqZithKjIsdT1hLG89ZS1hLGQs
YyxwLGIsQyxBPXsiXHUyNTg4XHUyNTg4IjoiXHUyNTg4IiwiXHUyNTg4ICI6Ilx1MjU4MCIsIiBcdTI1ODgiOiJcdTI1ODQiLCIg
ICI6IiAifSxSPXsiXHUyNTg4XHUyNTg4IjoiXHUyNTgwIiwiXHUyNTg4ICI6Ilx1MjU4MCIsIiBcdTI1ODgiOiIgIiwiICAiOiIg
In0sST0iIjtmb3IoZD0wO2Q8ZTtkKz0yKXtmb3IocD1NYXRoLmZsb29yKChkLXUpL2YpLGI9TWF0aC5mbG9vcigoZCsxLXUpL2Yp
LGM9MDtjPGU7Yys9MSlDPSJcdTI1ODgiLHU8PWMmJmM8byYmdTw9ZCYmZDxvJiZ2LmlzRGFyayhwLE1hdGguZmxvb3IoKGMtdSkv
ZikpJiYoQz0iICIpLHU8PWMmJmM8byYmdTw9ZCsxJiZkKzE8byYmdi5pc0RhcmsoYixNYXRoLmZsb29yKChjLXUpL2YpKT9DKz0i
ICI6Qys9Ilx1MjU4OCIsSSs9YTwxJiZkKzE+PW8/UltDXTpBW0NdO0krPWAKYH1yZXR1cm4gZSUyJiZhPjA/SS5zdWJzdHJpbmco
MCxJLmxlbmd0aC1lLTEpK0FycmF5KGUrMSkuam9pbigiXHUyNTgwIik6SS5zdWJzdHJpbmcoMCxJLmxlbmd0aC0xKX07cmV0dXJu
IHYuY3JlYXRlQVNDSUk9ZnVuY3Rpb24oYSxmKXtpZihhPWF8fDEsYTwyKXJldHVybiBhcihmKTthLT0xLGY9dHlwZW9mIGY+InUi
P2EqMjpmO3ZhciBlPXYuZ2V0TW9kdWxlQ291bnQoKSphK2YqMix1PWYsbz1lLWYsZCxjLHAsYixDPUFycmF5KGErMSkuam9pbigi
XHUyNTg4XHUyNTg4IiksQT1BcnJheShhKzEpLmpvaW4oIiAgIiksUj0iIixJPSIiO2ZvcihkPTA7ZDxlO2QrPTEpe2ZvcihwPU1h
dGguZmxvb3IoKGQtdSkvYSksST0iIixjPTA7YzxlO2MrPTEpYj0xLHU8PWMmJmM8byYmdTw9ZCYmZDxvJiZ2LmlzRGFyayhwLE1h
dGguZmxvb3IoKGMtdSkvYSkpJiYoYj0wKSxJKz1iP0M6QTtmb3IocD0wO3A8YTtwKz0xKVIrPUkrYApgfXJldHVybiBSLnN1YnN0
cmluZygwLFIubGVuZ3RoLTEpfSx2LnJlbmRlclRvMmRDb250ZXh0PWZ1bmN0aW9uKGEsZil7Zj1mfHwyO2Zvcih2YXIgZT12Lmdl
dE1vZHVsZUNvdW50KCksdT0wO3U8ZTt1KyspZm9yKHZhciBvPTA7bzxlO28rKylhLmZpbGxTdHlsZT12LmlzRGFyayh1LG8pPyJi
bGFjayI6IndoaXRlIixhLmZpbGxSZWN0KHUqZixvKmYsZixmKX0sdn07UC5zdHJpbmdUb0J5dGVzRnVuY3M9e2RlZmF1bHQ6ZnVu
Y3Rpb24oeCl7Zm9yKHZhciB3PVtdLGc9MDtnPHgubGVuZ3RoO2crPTEpe3ZhciBsPXguY2hhckNvZGVBdChnKTt3LnB1c2gobCYy
NTUpfXJldHVybiB3fX0sUC5zdHJpbmdUb0J5dGVzPVAuc3RyaW5nVG9CeXRlc0Z1bmNzLmRlZmF1bHQsUC5jcmVhdGVTdHJpbmdU
b0J5dGVzPWZ1bmN0aW9uKHgsdyl7dmFyIGc9KGZ1bmN0aW9uKCl7Zm9yKHZhciBuPXJyKHgpLHM9ZnVuY3Rpb24oKXt2YXIgVD1u
LnJlYWQoKTtpZihUPT0tMSl0aHJvdyJlb2YiO3JldHVybiBUfSx0PTAscj17fTs7KXt2YXIgaD1uLnJlYWQoKTtpZihoPT0tMSli
cmVhazt2YXIgaT1zKCksdj1zKCksXz1zKCksQj1TdHJpbmcuZnJvbUNoYXJDb2RlKGg8PDh8aSkseT12PDw4fF87cltCXT15LHQr
PTF9aWYodCE9dyl0aHJvdyB0KyIgIT0gIit3O3JldHVybiByfSkoKSxsPTYzO3JldHVybiBmdW5jdGlvbihuKXtmb3IodmFyIHM9
W10sdD0wO3Q8bi5sZW5ndGg7dCs9MSl7dmFyIHI9bi5jaGFyQ29kZUF0KHQpO2lmKHI8MTI4KXMucHVzaChyKTtlbHNle3ZhciBo
PWdbbi5jaGFyQXQodCldO3R5cGVvZiBoPT0ibnVtYmVyIj8oaCYyNTUpPT1oP3MucHVzaChoKToocy5wdXNoKGg+Pj44KSxzLnB1
c2goaCYyNTUpKTpzLnB1c2gobCl9fXJldHVybiBzfX07dmFyIEQ9e01PREVfTlVNQkVSOjEsTU9ERV9BTFBIQV9OVU06MixNT0RF
XzhCSVRfQllURTo0LE1PREVfS0FOSkk6OH0sTz17TDoxLE06MCxROjMsSDoyfSxMPXtQQVRURVJOMDAwOjAsUEFUVEVSTjAwMTox
LFBBVFRFUk4wMTA6MixQQVRURVJOMDExOjMsUEFUVEVSTjEwMDo0LFBBVFRFUk4xMDE6NSxQQVRURVJOMTEwOjYsUEFUVEVSTjEx
MTo3fSxrPShmdW5jdGlvbigpe3ZhciB4PVtbXSxbNiwxOF0sWzYsMjJdLFs2LDI2XSxbNiwzMF0sWzYsMzRdLFs2LDIyLDM4XSxb
NiwyNCw0Ml0sWzYsMjYsNDZdLFs2LDI4LDUwXSxbNiwzMCw1NF0sWzYsMzIsNThdLFs2LDM0LDYyXSxbNiwyNiw0Niw2Nl0sWzYs
MjYsNDgsNzBdLFs2LDI2LDUwLDc0XSxbNiwzMCw1NCw3OF0sWzYsMzAsNTYsODJdLFs2LDMwLDU4LDg2XSxbNiwzNCw2Miw5MF0s
WzYsMjgsNTAsNzIsOTRdLFs2LDI2LDUwLDc0LDk4XSxbNiwzMCw1NCw3OCwxMDJdLFs2LDI4LDU0LDgwLDEwNl0sWzYsMzIsNTgs
ODQsMTEwXSxbNiwzMCw1OCw4NiwxMTRdLFs2LDM0LDYyLDkwLDExOF0sWzYsMjYsNTAsNzQsOTgsMTIyXSxbNiwzMCw1NCw3OCwx
MDIsMTI2XSxbNiwyNiw1Miw3OCwxMDQsMTMwXSxbNiwzMCw1Niw4MiwxMDgsMTM0XSxbNiwzNCw2MCw4NiwxMTIsMTM4XSxbNiwz
MCw1OCw4NiwxMTQsMTQyXSxbNiwzNCw2Miw5MCwxMTgsMTQ2XSxbNiwzMCw1NCw3OCwxMDIsMTI2LDE1MF0sWzYsMjQsNTAsNzYs
MTAyLDEyOCwxNTRdLFs2LDI4LDU0LDgwLDEwNiwxMzIsMTU4XSxbNiwzMiw1OCw4NCwxMTAsMTM2LDE2Ml0sWzYsMjYsNTQsODIs
MTEwLDEzOCwxNjZdLFs2LDMwLDU4LDg2LDExNCwxNDIsMTcwXV0sdz0xMzM1LGc9Nzk3MyxsPTIxNTIyLG49e30scz1mdW5jdGlv
bih0KXtmb3IodmFyIHI9MDt0IT0wOylyKz0xLHQ+Pj49MTtyZXR1cm4gcn07cmV0dXJuIG4uZ2V0QkNIVHlwZUluZm89ZnVuY3Rp
b24odCl7Zm9yKHZhciByPXQ8PDEwO3Mociktcyh3KT49MDspcl49dzw8cyhyKS1zKHcpO3JldHVybih0PDwxMHxyKV5sfSxuLmdl
dEJDSFR5cGVOdW1iZXI9ZnVuY3Rpb24odCl7Zm9yKHZhciByPXQ8PDEyO3MociktcyhnKT49MDspcl49Zzw8cyhyKS1zKGcpO3Jl
dHVybiB0PDwxMnxyfSxuLmdldFBhdHRlcm5Qb3NpdGlvbj1mdW5jdGlvbih0KXtyZXR1cm4geFt0LTFdfSxuLmdldE1hc2tGdW5j
dGlvbj1mdW5jdGlvbih0KXtzd2l0Y2godCl7Y2FzZSBMLlBBVFRFUk4wMDA6cmV0dXJuIGZ1bmN0aW9uKHIsaCl7cmV0dXJuKHIr
aCklMj09MH07Y2FzZSBMLlBBVFRFUk4wMDE6cmV0dXJuIGZ1bmN0aW9uKHIsaCl7cmV0dXJuIHIlMj09MH07Y2FzZSBMLlBBVFRF
Uk4wMTA6cmV0dXJuIGZ1bmN0aW9uKHIsaCl7cmV0dXJuIGglMz09MH07Y2FzZSBMLlBBVFRFUk4wMTE6cmV0dXJuIGZ1bmN0aW9u
KHIsaCl7cmV0dXJuKHIraCklMz09MH07Y2FzZSBMLlBBVFRFUk4xMDA6cmV0dXJuIGZ1bmN0aW9uKHIsaCl7cmV0dXJuKE1hdGgu
Zmxvb3Ioci8yKStNYXRoLmZsb29yKGgvMykpJTI9PTB9O2Nhc2UgTC5QQVRURVJOMTAxOnJldHVybiBmdW5jdGlvbihyLGgpe3Jl
dHVybiByKmglMityKmglMz09MH07Y2FzZSBMLlBBVFRFUk4xMTA6cmV0dXJuIGZ1bmN0aW9uKHIsaCl7cmV0dXJuKHIqaCUyK3Iq
aCUzKSUyPT0wfTtjYXNlIEwuUEFUVEVSTjExMTpyZXR1cm4gZnVuY3Rpb24ocixoKXtyZXR1cm4ocipoJTMrKHIraCklMiklMj09
MH07ZGVmYXVsdDp0aHJvdyJiYWQgbWFza1BhdHRlcm46Iit0fX0sbi5nZXRFcnJvckNvcnJlY3RQb2x5bm9taWFsPWZ1bmN0aW9u
KHQpe2Zvcih2YXIgcj1LKFsxXSwwKSxoPTA7aDx0O2grPTEpcj1yLm11bHRpcGx5KEsoWzEsTS5nZXhwKGgpXSwwKSk7cmV0dXJu
IHJ9LG4uZ2V0TGVuZ3RoSW5CaXRzPWZ1bmN0aW9uKHQscil7aWYoMTw9ciYmcjwxMClzd2l0Y2godCl7Y2FzZSBELk1PREVfTlVN
QkVSOnJldHVybiAxMDtjYXNlIEQuTU9ERV9BTFBIQV9OVU06cmV0dXJuIDk7Y2FzZSBELk1PREVfOEJJVF9CWVRFOnJldHVybiA4
O2Nhc2UgRC5NT0RFX0tBTkpJOnJldHVybiA4O2RlZmF1bHQ6dGhyb3cibW9kZToiK3R9ZWxzZSBpZihyPDI3KXN3aXRjaCh0KXtj
YXNlIEQuTU9ERV9OVU1CRVI6cmV0dXJuIDEyO2Nhc2UgRC5NT0RFX0FMUEhBX05VTTpyZXR1cm4gMTE7Y2FzZSBELk1PREVfOEJJ
VF9CWVRFOnJldHVybiAxNjtjYXNlIEQuTU9ERV9LQU5KSTpyZXR1cm4gMTA7ZGVmYXVsdDp0aHJvdyJtb2RlOiIrdH1lbHNlIGlm
KHI8NDEpc3dpdGNoKHQpe2Nhc2UgRC5NT0RFX05VTUJFUjpyZXR1cm4gMTQ7Y2FzZSBELk1PREVfQUxQSEFfTlVNOnJldHVybiAx
MztjYXNlIEQuTU9ERV84QklUX0JZVEU6cmV0dXJuIDE2O2Nhc2UgRC5NT0RFX0tBTkpJOnJldHVybiAxMjtkZWZhdWx0OnRocm93
Im1vZGU6Iit0fWVsc2UgdGhyb3cidHlwZToiK3J9LG4uZ2V0TG9zdFBvaW50PWZ1bmN0aW9uKHQpe2Zvcih2YXIgcj10LmdldE1v
ZHVsZUNvdW50KCksaD0wLGk9MDtpPHI7aSs9MSlmb3IodmFyIHY9MDt2PHI7dis9MSl7Zm9yKHZhciBfPTAsQj10LmlzRGFyayhp
LHYpLHk9LTE7eTw9MTt5Kz0xKWlmKCEoaSt5PDB8fHI8PWkreSkpZm9yKHZhciBUPS0xO1Q8PTE7VCs9MSl2K1Q8MHx8cjw9ditU
fHx5PT0wJiZUPT0wfHxCPT10LmlzRGFyayhpK3ksditUKSYmKF8rPTEpO18+NSYmKGgrPTMrXy01KX1mb3IodmFyIGk9MDtpPHIt
MTtpKz0xKWZvcih2YXIgdj0wO3Y8ci0xO3YrPTEpe3ZhciBFPTA7dC5pc0RhcmsoaSx2KSYmKEUrPTEpLHQuaXNEYXJrKGkrMSx2
KSYmKEUrPTEpLHQuaXNEYXJrKGksdisxKSYmKEUrPTEpLHQuaXNEYXJrKGkrMSx2KzEpJiYoRSs9MSksKEU9PTB8fEU9PTQpJiYo
aCs9Myl9Zm9yKHZhciBpPTA7aTxyO2krPTEpZm9yKHZhciB2PTA7djxyLTY7dis9MSl0LmlzRGFyayhpLHYpJiYhdC5pc0Rhcmso
aSx2KzEpJiZ0LmlzRGFyayhpLHYrMikmJnQuaXNEYXJrKGksdiszKSYmdC5pc0RhcmsoaSx2KzQpJiYhdC5pc0RhcmsoaSx2KzUp
JiZ0LmlzRGFyayhpLHYrNikmJihoKz00MCk7Zm9yKHZhciB2PTA7djxyO3YrPTEpZm9yKHZhciBpPTA7aTxyLTY7aSs9MSl0Lmlz
RGFyayhpLHYpJiYhdC5pc0RhcmsoaSsxLHYpJiZ0LmlzRGFyayhpKzIsdikmJnQuaXNEYXJrKGkrMyx2KSYmdC5pc0RhcmsoaSs0
LHYpJiYhdC5pc0RhcmsoaSs1LHYpJiZ0LmlzRGFyayhpKzYsdikmJihoKz00MCk7Zm9yKHZhciBOPTAsdj0wO3Y8cjt2Kz0xKWZv
cih2YXIgaT0wO2k8cjtpKz0xKXQuaXNEYXJrKGksdikmJihOKz0xKTt2YXIgbT1NYXRoLmFicygxMDAqTi9yL3ItNTApLzU7cmV0
dXJuIGgrPW0qMTAsaH0sbn0pKCksTT0oZnVuY3Rpb24oKXtmb3IodmFyIHg9bmV3IEFycmF5KDI1Niksdz1uZXcgQXJyYXkoMjU2
KSxnPTA7Zzw4O2crPTEpeFtnXT0xPDxnO2Zvcih2YXIgZz04O2c8MjU2O2crPTEpeFtnXT14W2ctNF1eeFtnLTVdXnhbZy02XV54
W2ctOF07Zm9yKHZhciBnPTA7ZzwyNTU7Zys9MSl3W3hbZ11dPWc7dmFyIGw9e307cmV0dXJuIGwuZ2xvZz1mdW5jdGlvbihuKXtp
ZihuPDEpdGhyb3ciZ2xvZygiK24rIikiO3JldHVybiB3W25dfSxsLmdleHA9ZnVuY3Rpb24obil7Zm9yKDtuPDA7KW4rPTI1NTtm
b3IoO24+PTI1Njspbi09MjU1O3JldHVybiB4W25dfSxsfSkoKTtmdW5jdGlvbiBLKHgsdyl7aWYodHlwZW9mIHgubGVuZ3RoPiJ1
Iil0aHJvdyB4Lmxlbmd0aCsiLyIrdzt2YXIgZz0oZnVuY3Rpb24oKXtmb3IodmFyIG49MDtuPHgubGVuZ3RoJiZ4W25dPT0wOylu
Kz0xO2Zvcih2YXIgcz1uZXcgQXJyYXkoeC5sZW5ndGgtbit3KSx0PTA7dDx4Lmxlbmd0aC1uO3QrPTEpc1t0XT14W3Qrbl07cmV0
dXJuIHN9KSgpLGw9e307cmV0dXJuIGwuZ2V0QXQ9ZnVuY3Rpb24obil7cmV0dXJuIGdbbl19LGwuZ2V0TGVuZ3RoPWZ1bmN0aW9u
KCl7cmV0dXJuIGcubGVuZ3RofSxsLm11bHRpcGx5PWZ1bmN0aW9uKG4pe2Zvcih2YXIgcz1uZXcgQXJyYXkobC5nZXRMZW5ndGgo
KStuLmdldExlbmd0aCgpLTEpLHQ9MDt0PGwuZ2V0TGVuZ3RoKCk7dCs9MSlmb3IodmFyIHI9MDtyPG4uZ2V0TGVuZ3RoKCk7cis9
MSlzW3Qrcl1ePU0uZ2V4cChNLmdsb2cobC5nZXRBdCh0KSkrTS5nbG9nKG4uZ2V0QXQocikpKTtyZXR1cm4gSyhzLDApfSxsLm1v
ZD1mdW5jdGlvbihuKXtpZihsLmdldExlbmd0aCgpLW4uZ2V0TGVuZ3RoKCk8MClyZXR1cm4gbDtmb3IodmFyIHM9TS5nbG9nKGwu
Z2V0QXQoMCkpLU0uZ2xvZyhuLmdldEF0KDApKSx0PW5ldyBBcnJheShsLmdldExlbmd0aCgpKSxyPTA7cjxsLmdldExlbmd0aCgp
O3IrPTEpdFtyXT1sLmdldEF0KHIpO2Zvcih2YXIgcj0wO3I8bi5nZXRMZW5ndGgoKTtyKz0xKXRbcl1ePU0uZ2V4cChNLmdsb2co
bi5nZXRBdChyKSkrcyk7cmV0dXJuIEsodCwwKS5tb2Qobil9LGx9dmFyIFk9KGZ1bmN0aW9uKCl7dmFyIHg9W1sxLDI2LDE5XSxb
MSwyNiwxNl0sWzEsMjYsMTNdLFsxLDI2LDldLFsxLDQ0LDM0XSxbMSw0NCwyOF0sWzEsNDQsMjJdLFsxLDQ0LDE2XSxbMSw3MCw1
NV0sWzEsNzAsNDRdLFsyLDM1LDE3XSxbMiwzNSwxM10sWzEsMTAwLDgwXSxbMiw1MCwzMl0sWzIsNTAsMjRdLFs0LDI1LDldLFsx
LDEzNCwxMDhdLFsyLDY3LDQzXSxbMiwzMywxNSwyLDM0LDE2XSxbMiwzMywxMSwyLDM0LDEyXSxbMiw4Niw2OF0sWzQsNDMsMjdd
LFs0LDQzLDE5XSxbNCw0MywxNV0sWzIsOTgsNzhdLFs0LDQ5LDMxXSxbMiwzMiwxNCw0LDMzLDE1XSxbNCwzOSwxMywxLDQwLDE0
XSxbMiwxMjEsOTddLFsyLDYwLDM4LDIsNjEsMzldLFs0LDQwLDE4LDIsNDEsMTldLFs0LDQwLDE0LDIsNDEsMTVdLFsyLDE0Niwx
MTZdLFszLDU4LDM2LDIsNTksMzddLFs0LDM2LDE2LDQsMzcsMTddLFs0LDM2LDEyLDQsMzcsMTNdLFsyLDg2LDY4LDIsODcsNjld
LFs0LDY5LDQzLDEsNzAsNDRdLFs2LDQzLDE5LDIsNDQsMjBdLFs2LDQzLDE1LDIsNDQsMTZdLFs0LDEwMSw4MV0sWzEsODAsNTAs
NCw4MSw1MV0sWzQsNTAsMjIsNCw1MSwyM10sWzMsMzYsMTIsOCwzNywxM10sWzIsMTE2LDkyLDIsMTE3LDkzXSxbNiw1OCwzNiwy
LDU5LDM3XSxbNCw0NiwyMCw2LDQ3LDIxXSxbNyw0MiwxNCw0LDQzLDE1XSxbNCwxMzMsMTA3XSxbOCw1OSwzNywxLDYwLDM4XSxb
OCw0NCwyMCw0LDQ1LDIxXSxbMTIsMzMsMTEsNCwzNCwxMl0sWzMsMTQ1LDExNSwxLDE0NiwxMTZdLFs0LDY0LDQwLDUsNjUsNDFd
LFsxMSwzNiwxNiw1LDM3LDE3XSxbMTEsMzYsMTIsNSwzNywxM10sWzUsMTA5LDg3LDEsMTEwLDg4XSxbNSw2NSw0MSw1LDY2LDQy
XSxbNSw1NCwyNCw3LDU1LDI1XSxbMTEsMzYsMTIsNywzNywxM10sWzUsMTIyLDk4LDEsMTIzLDk5XSxbNyw3Myw0NSwzLDc0LDQ2
XSxbMTUsNDMsMTksMiw0NCwyMF0sWzMsNDUsMTUsMTMsNDYsMTZdLFsxLDEzNSwxMDcsNSwxMzYsMTA4XSxbMTAsNzQsNDYsMSw3
NSw0N10sWzEsNTAsMjIsMTUsNTEsMjNdLFsyLDQyLDE0LDE3LDQzLDE1XSxbNSwxNTAsMTIwLDEsMTUxLDEyMV0sWzksNjksNDMs
NCw3MCw0NF0sWzE3LDUwLDIyLDEsNTEsMjNdLFsyLDQyLDE0LDE5LDQzLDE1XSxbMywxNDEsMTEzLDQsMTQyLDExNF0sWzMsNzAs
NDQsMTEsNzEsNDVdLFsxNyw0NywyMSw0LDQ4LDIyXSxbOSwzOSwxMywxNiw0MCwxNF0sWzMsMTM1LDEwNyw1LDEzNiwxMDhdLFsz
LDY3LDQxLDEzLDY4LDQyXSxbMTUsNTQsMjQsNSw1NSwyNV0sWzE1LDQzLDE1LDEwLDQ0LDE2XSxbNCwxNDQsMTE2LDQsMTQ1LDEx
N10sWzE3LDY4LDQyXSxbMTcsNTAsMjIsNiw1MSwyM10sWzE5LDQ2LDE2LDYsNDcsMTddLFsyLDEzOSwxMTEsNywxNDAsMTEyXSxb
MTcsNzQsNDZdLFs3LDU0LDI0LDE2LDU1LDI1XSxbMzQsMzcsMTNdLFs0LDE1MSwxMjEsNSwxNTIsMTIyXSxbNCw3NSw0NywxNCw3
Niw0OF0sWzExLDU0LDI0LDE0LDU1LDI1XSxbMTYsNDUsMTUsMTQsNDYsMTZdLFs2LDE0NywxMTcsNCwxNDgsMTE4XSxbNiw3Myw0
NSwxNCw3NCw0Nl0sWzExLDU0LDI0LDE2LDU1LDI1XSxbMzAsNDYsMTYsMiw0NywxN10sWzgsMTMyLDEwNiw0LDEzMywxMDddLFs4
LDc1LDQ3LDEzLDc2LDQ4XSxbNyw1NCwyNCwyMiw1NSwyNV0sWzIyLDQ1LDE1LDEzLDQ2LDE2XSxbMTAsMTQyLDExNCwyLDE0Mywx
MTVdLFsxOSw3NCw0Niw0LDc1LDQ3XSxbMjgsNTAsMjIsNiw1MSwyM10sWzMzLDQ2LDE2LDQsNDcsMTddLFs4LDE1MiwxMjIsNCwx
NTMsMTIzXSxbMjIsNzMsNDUsMyw3NCw0Nl0sWzgsNTMsMjMsMjYsNTQsMjRdLFsxMiw0NSwxNSwyOCw0NiwxNl0sWzMsMTQ3LDEx
NywxMCwxNDgsMTE4XSxbMyw3Myw0NSwyMyw3NCw0Nl0sWzQsNTQsMjQsMzEsNTUsMjVdLFsxMSw0NSwxNSwzMSw0NiwxNl0sWzcs
MTQ2LDExNiw3LDE0NywxMTddLFsyMSw3Myw0NSw3LDc0LDQ2XSxbMSw1MywyMywzNyw1NCwyNF0sWzE5LDQ1LDE1LDI2LDQ2LDE2
XSxbNSwxNDUsMTE1LDEwLDE0NiwxMTZdLFsxOSw3NSw0NywxMCw3Niw0OF0sWzE1LDU0LDI0LDI1LDU1LDI1XSxbMjMsNDUsMTUs
MjUsNDYsMTZdLFsxMywxNDUsMTE1LDMsMTQ2LDExNl0sWzIsNzQsNDYsMjksNzUsNDddLFs0Miw1NCwyNCwxLDU1LDI1XSxbMjMs
NDUsMTUsMjgsNDYsMTZdLFsxNywxNDUsMTE1XSxbMTAsNzQsNDYsMjMsNzUsNDddLFsxMCw1NCwyNCwzNSw1NSwyNV0sWzE5LDQ1
LDE1LDM1LDQ2LDE2XSxbMTcsMTQ1LDExNSwxLDE0NiwxMTZdLFsxNCw3NCw0NiwyMSw3NSw0N10sWzI5LDU0LDI0LDE5LDU1LDI1
XSxbMTEsNDUsMTUsNDYsNDYsMTZdLFsxMywxNDUsMTE1LDYsMTQ2LDExNl0sWzE0LDc0LDQ2LDIzLDc1LDQ3XSxbNDQsNTQsMjQs
Nyw1NSwyNV0sWzU5LDQ2LDE2LDEsNDcsMTddLFsxMiwxNTEsMTIxLDcsMTUyLDEyMl0sWzEyLDc1LDQ3LDI2LDc2LDQ4XSxbMzks
NTQsMjQsMTQsNTUsMjVdLFsyMiw0NSwxNSw0MSw0NiwxNl0sWzYsMTUxLDEyMSwxNCwxNTIsMTIyXSxbNiw3NSw0NywzNCw3Niw0
OF0sWzQ2LDU0LDI0LDEwLDU1LDI1XSxbMiw0NSwxNSw2NCw0NiwxNl0sWzE3LDE1MiwxMjIsNCwxNTMsMTIzXSxbMjksNzQsNDYs
MTQsNzUsNDddLFs0OSw1NCwyNCwxMCw1NSwyNV0sWzI0LDQ1LDE1LDQ2LDQ2LDE2XSxbNCwxNTIsMTIyLDE4LDE1MywxMjNdLFsx
Myw3NCw0NiwzMiw3NSw0N10sWzQ4LDU0LDI0LDE0LDU1LDI1XSxbNDIsNDUsMTUsMzIsNDYsMTZdLFsyMCwxNDcsMTE3LDQsMTQ4
LDExOF0sWzQwLDc1LDQ3LDcsNzYsNDhdLFs0Myw1NCwyNCwyMiw1NSwyNV0sWzEwLDQ1LDE1LDY3LDQ2LDE2XSxbMTksMTQ4LDEx
OCw2LDE0OSwxMTldLFsxOCw3NSw0NywzMSw3Niw0OF0sWzM0LDU0LDI0LDM0LDU1LDI1XSxbMjAsNDUsMTUsNjEsNDYsMTZdXSx3
PWZ1bmN0aW9uKG4scyl7dmFyIHQ9e307cmV0dXJuIHQudG90YWxDb3VudD1uLHQuZGF0YUNvdW50PXMsdH0sZz17fSxsPWZ1bmN0
aW9uKG4scyl7c3dpdGNoKHMpe2Nhc2UgTy5MOnJldHVybiB4WyhuLTEpKjQrMF07Y2FzZSBPLk06cmV0dXJuIHhbKG4tMSkqNCsx
XTtjYXNlIE8uUTpyZXR1cm4geFsobi0xKSo0KzJdO2Nhc2UgTy5IOnJldHVybiB4WyhuLTEpKjQrM107ZGVmYXVsdDpyZXR1cm59
fTtyZXR1cm4gZy5nZXRSU0Jsb2Nrcz1mdW5jdGlvbihuLHMpe3ZhciB0PWwobixzKTtpZih0eXBlb2YgdD4idSIpdGhyb3ciYmFk
IHJzIGJsb2NrIEAgdHlwZU51bWJlcjoiK24rIi9lcnJvckNvcnJlY3Rpb25MZXZlbDoiK3M7Zm9yKHZhciByPXQubGVuZ3RoLzMs
aD1bXSxpPTA7aTxyO2krPTEpZm9yKHZhciB2PXRbaSozKzBdLF89dFtpKjMrMV0sQj10W2kqMysyXSx5PTA7eTx2O3krPTEpaC5w
dXNoKHcoXyxCKSk7cmV0dXJuIGh9LGd9KSgpLEc9ZnVuY3Rpb24oKXt2YXIgeD1bXSx3PTAsZz17fTtyZXR1cm4gZy5nZXRCdWZm
ZXI9ZnVuY3Rpb24oKXtyZXR1cm4geH0sZy5nZXRBdD1mdW5jdGlvbihsKXt2YXIgbj1NYXRoLmZsb29yKGwvOCk7cmV0dXJuKHhb
bl0+Pj43LWwlOCYxKT09MX0sZy5wdXQ9ZnVuY3Rpb24obCxuKXtmb3IodmFyIHM9MDtzPG47cys9MSlnLnB1dEJpdCgobD4+Pm4t
cy0xJjEpPT0xKX0sZy5nZXRMZW5ndGhJbkJpdHM9ZnVuY3Rpb24oKXtyZXR1cm4gd30sZy5wdXRCaXQ9ZnVuY3Rpb24obCl7dmFy
IG49TWF0aC5mbG9vcih3LzgpO3gubGVuZ3RoPD1uJiZ4LnB1c2goMCksbCYmKHhbbl18PTEyOD4+PnclOCksdys9MX0sZ30sJD1m
dW5jdGlvbih4KXt2YXIgdz1ELk1PREVfTlVNQkVSLGc9eCxsPXt9O2wuZ2V0TW9kZT1mdW5jdGlvbigpe3JldHVybiB3fSxsLmdl
dExlbmd0aD1mdW5jdGlvbih0KXtyZXR1cm4gZy5sZW5ndGh9LGwud3JpdGU9ZnVuY3Rpb24odCl7Zm9yKHZhciByPWcsaD0wO2gr
MjxyLmxlbmd0aDspdC5wdXQobihyLnN1YnN0cmluZyhoLGgrMykpLDEwKSxoKz0zO2g8ci5sZW5ndGgmJihyLmxlbmd0aC1oPT0x
P3QucHV0KG4oci5zdWJzdHJpbmcoaCxoKzEpKSw0KTpyLmxlbmd0aC1oPT0yJiZ0LnB1dChuKHIuc3Vic3RyaW5nKGgsaCsyKSks
NykpfTt2YXIgbj1mdW5jdGlvbih0KXtmb3IodmFyIHI9MCxoPTA7aDx0Lmxlbmd0aDtoKz0xKXI9cioxMCtzKHQuY2hhckF0KGgp
KTtyZXR1cm4gcn0scz1mdW5jdGlvbih0KXtpZigiMCI8PXQmJnQ8PSI5IilyZXR1cm4gdC5jaGFyQ29kZUF0KDApLTQ4O3Rocm93
ImlsbGVnYWwgY2hhciA6Iit0fTtyZXR1cm4gbH0sVz1mdW5jdGlvbih4KXt2YXIgdz1ELk1PREVfQUxQSEFfTlVNLGc9eCxsPXt9
O2wuZ2V0TW9kZT1mdW5jdGlvbigpe3JldHVybiB3fSxsLmdldExlbmd0aD1mdW5jdGlvbihzKXtyZXR1cm4gZy5sZW5ndGh9LGwu
d3JpdGU9ZnVuY3Rpb24ocyl7Zm9yKHZhciB0PWcscj0wO3IrMTx0Lmxlbmd0aDspcy5wdXQobih0LmNoYXJBdChyKSkqNDUrbih0
LmNoYXJBdChyKzEpKSwxMSkscis9MjtyPHQubGVuZ3RoJiZzLnB1dChuKHQuY2hhckF0KHIpKSw2KX07dmFyIG49ZnVuY3Rpb24o
cyl7aWYoIjAiPD1zJiZzPD0iOSIpcmV0dXJuIHMuY2hhckNvZGVBdCgwKS00ODtpZigiQSI8PXMmJnM8PSJaIilyZXR1cm4gcy5j
aGFyQ29kZUF0KDApLTY1KzEwO3N3aXRjaChzKXtjYXNlIiAiOnJldHVybiAzNjtjYXNlIiQiOnJldHVybiAzNztjYXNlIiUiOnJl
dHVybiAzODtjYXNlIioiOnJldHVybiAzOTtjYXNlIisiOnJldHVybiA0MDtjYXNlIi0iOnJldHVybiA0MTtjYXNlIi4iOnJldHVy
biA0MjtjYXNlIi8iOnJldHVybiA0MztjYXNlIjoiOnJldHVybiA0NDtkZWZhdWx0OnRocm93ImlsbGVnYWwgY2hhciA6IitzfX07
cmV0dXJuIGx9LFY9ZnVuY3Rpb24oeCl7dmFyIHc9RC5NT0RFXzhCSVRfQllURSxnPXgsbD1QLnN0cmluZ1RvQnl0ZXMoeCksbj17
fTtyZXR1cm4gbi5nZXRNb2RlPWZ1bmN0aW9uKCl7cmV0dXJuIHd9LG4uZ2V0TGVuZ3RoPWZ1bmN0aW9uKHMpe3JldHVybiBsLmxl
bmd0aH0sbi53cml0ZT1mdW5jdGlvbihzKXtmb3IodmFyIHQ9MDt0PGwubGVuZ3RoO3QrPTEpcy5wdXQobFt0XSw4KX0sbn0scT1m
dW5jdGlvbih4KXt2YXIgdz1ELk1PREVfS0FOSkksZz14LGw9UC5zdHJpbmdUb0J5dGVzRnVuY3MuU0pJUztpZighbCl0aHJvdyJz
amlzIG5vdCBzdXBwb3J0ZWQuIjsoZnVuY3Rpb24odCxyKXt2YXIgaD1sKHQpO2lmKGgubGVuZ3RoIT0yfHwoaFswXTw8OHxoWzFd
KSE9cil0aHJvdyJzamlzIG5vdCBzdXBwb3J0ZWQuIn0pKCJcdTUzQ0IiLDM4NzI2KTt2YXIgbj1sKHgpLHM9e307cmV0dXJuIHMu
Z2V0TW9kZT1mdW5jdGlvbigpe3JldHVybiB3fSxzLmdldExlbmd0aD1mdW5jdGlvbih0KXtyZXR1cm5+fihuLmxlbmd0aC8yKX0s
cy53cml0ZT1mdW5jdGlvbih0KXtmb3IodmFyIHI9bixoPTA7aCsxPHIubGVuZ3RoOyl7dmFyIGk9KDI1NSZyW2hdKTw8OHwyNTUm
cltoKzFdO2lmKDMzMDg4PD1pJiZpPD00MDk1NilpLT0zMzA4ODtlbHNlIGlmKDU3NDA4PD1pJiZpPD02MDM1MSlpLT00OTQ3Mjtl
bHNlIHRocm93ImlsbGVnYWwgY2hhciBhdCAiKyhoKzEpKyIvIitpO2k9KGk+Pj44JjI1NSkqMTkyKyhpJjI1NSksdC5wdXQoaSwx
MyksaCs9Mn1pZihoPHIubGVuZ3RoKXRocm93ImlsbGVnYWwgY2hhciBhdCAiKyhoKzEpfSxzfSxqPWZ1bmN0aW9uKCl7dmFyIHg9
W10sdz17fTtyZXR1cm4gdy53cml0ZUJ5dGU9ZnVuY3Rpb24oZyl7eC5wdXNoKGcmMjU1KX0sdy53cml0ZVNob3J0PWZ1bmN0aW9u
KGcpe3cud3JpdGVCeXRlKGcpLHcud3JpdGVCeXRlKGc+Pj44KX0sdy53cml0ZUJ5dGVzPWZ1bmN0aW9uKGcsbCxuKXtsPWx8fDAs
bj1ufHxnLmxlbmd0aDtmb3IodmFyIHM9MDtzPG47cys9MSl3LndyaXRlQnl0ZShnW3MrbF0pfSx3LndyaXRlU3RyaW5nPWZ1bmN0
aW9uKGcpe2Zvcih2YXIgbD0wO2w8Zy5sZW5ndGg7bCs9MSl3LndyaXRlQnl0ZShnLmNoYXJDb2RlQXQobCkpfSx3LnRvQnl0ZUFy
cmF5PWZ1bmN0aW9uKCl7cmV0dXJuIHh9LHcudG9TdHJpbmc9ZnVuY3Rpb24oKXt2YXIgZz0iIjtnKz0iWyI7Zm9yKHZhciBsPTA7
bDx4Lmxlbmd0aDtsKz0xKWw+MCYmKGcrPSIsIiksZys9eFtsXTtyZXR1cm4gZys9Il0iLGd9LHd9LHo9ZnVuY3Rpb24oKXt2YXIg
eD0wLHc9MCxnPTAsbD0iIixuPXt9LHM9ZnVuY3Rpb24ocil7bCs9U3RyaW5nLmZyb21DaGFyQ29kZSh0KHImNjMpKX0sdD1mdW5j
dGlvbihyKXtpZighKHI8MCkpe2lmKHI8MjYpcmV0dXJuIDY1K3I7aWYocjw1MilyZXR1cm4gOTcrKHItMjYpO2lmKHI8NjIpcmV0
dXJuIDQ4KyhyLTUyKTtpZihyPT02MilyZXR1cm4gNDM7aWYocj09NjMpcmV0dXJuIDQ3fXRocm93Im46IityfTtyZXR1cm4gbi53
cml0ZUJ5dGU9ZnVuY3Rpb24ocil7Zm9yKHg9eDw8OHxyJjI1NSx3Kz04LGcrPTE7dz49Njspcyh4Pj4+dy02KSx3LT02fSxuLmZs
dXNoPWZ1bmN0aW9uKCl7aWYodz4wJiYocyh4PDw2LXcpLHg9MCx3PTApLGclMyE9MClmb3IodmFyIHI9My1nJTMsaD0wO2g8cjto
Kz0xKWwrPSI9In0sbi50b1N0cmluZz1mdW5jdGlvbigpe3JldHVybiBsfSxufSxycj1mdW5jdGlvbih4KXt2YXIgdz14LGc9MCxs
PTAsbj0wLHM9e307cy5yZWFkPWZ1bmN0aW9uKCl7Zm9yKDtuPDg7KXtpZihnPj13Lmxlbmd0aCl7aWYobj09MClyZXR1cm4tMTt0
aHJvdyJ1bmV4cGVjdGVkIGVuZCBvZiBmaWxlLi8iK259dmFyIHI9dy5jaGFyQXQoZyk7aWYoZys9MSxyPT0iPSIpcmV0dXJuIG49
MCwtMTtpZihyLm1hdGNoKC9eXHMkLykpY29udGludWU7bD1sPDw2fHQoci5jaGFyQ29kZUF0KDApKSxuKz02fXZhciBoPWw+Pj5u
LTgmMjU1O3JldHVybiBuLT04LGh9O3ZhciB0PWZ1bmN0aW9uKHIpe2lmKDY1PD1yJiZyPD05MClyZXR1cm4gci02NTtpZig5Nzw9
ciYmcjw9MTIyKXJldHVybiByLTk3KzI2O2lmKDQ4PD1yJiZyPD01NylyZXR1cm4gci00OCs1MjtpZihyPT00MylyZXR1cm4gNjI7
aWYocj09NDcpcmV0dXJuIDYzO3Rocm93ImM6IityfTtyZXR1cm4gc30sdHI9ZnVuY3Rpb24oeCx3KXt2YXIgZz14LGw9dyxuPW5l
dyBBcnJheSh4KncpLHM9e307cy5zZXRQaXhlbD1mdW5jdGlvbihpLHYsXyl7blt2KmcraV09X30scy53cml0ZT1mdW5jdGlvbihp
KXtpLndyaXRlU3RyaW5nKCJHSUY4N2EiKSxpLndyaXRlU2hvcnQoZyksaS53cml0ZVNob3J0KGwpLGkud3JpdGVCeXRlKDEyOCks
aS53cml0ZUJ5dGUoMCksaS53cml0ZUJ5dGUoMCksaS53cml0ZUJ5dGUoMCksaS53cml0ZUJ5dGUoMCksaS53cml0ZUJ5dGUoMCks
aS53cml0ZUJ5dGUoMjU1KSxpLndyaXRlQnl0ZSgyNTUpLGkud3JpdGVCeXRlKDI1NSksaS53cml0ZVN0cmluZygiLCIpLGkud3Jp
dGVTaG9ydCgwKSxpLndyaXRlU2hvcnQoMCksaS53cml0ZVNob3J0KGcpLGkud3JpdGVTaG9ydChsKSxpLndyaXRlQnl0ZSgwKTt2
YXIgdj0yLF89cih2KTtpLndyaXRlQnl0ZSh2KTtmb3IodmFyIEI9MDtfLmxlbmd0aC1CPjI1NTspaS53cml0ZUJ5dGUoMjU1KSxp
LndyaXRlQnl0ZXMoXyxCLDI1NSksQis9MjU1O2kud3JpdGVCeXRlKF8ubGVuZ3RoLUIpLGkud3JpdGVCeXRlcyhfLEIsXy5sZW5n
dGgtQiksaS53cml0ZUJ5dGUoMCksaS53cml0ZVN0cmluZygiOyIpfTt2YXIgdD1mdW5jdGlvbihpKXt2YXIgdj1pLF89MCxCPTAs
eT17fTtyZXR1cm4geS53cml0ZT1mdW5jdGlvbihULEUpe2lmKFQ+Pj5FKXRocm93Imxlbmd0aCBvdmVyIjtmb3IoO18rRT49ODsp
di53cml0ZUJ5dGUoMjU1JihUPDxffEIpKSxFLT04LV8sVD4+Pj04LV8sQj0wLF89MDtCPVQ8PF98QixfPV8rRX0seS5mbHVzaD1m
dW5jdGlvbigpe18+MCYmdi53cml0ZUJ5dGUoQil9LHl9LHI9ZnVuY3Rpb24oaSl7Zm9yKHZhciB2PTE8PGksXz0oMTw8aSkrMSxC
PWkrMSx5PWgoKSxUPTA7VDx2O1QrPTEpeS5hZGQoU3RyaW5nLmZyb21DaGFyQ29kZShUKSk7eS5hZGQoU3RyaW5nLmZyb21DaGFy
Q29kZSh2KSkseS5hZGQoU3RyaW5nLmZyb21DaGFyQ29kZShfKSk7dmFyIEU9aigpLE49dChFKTtOLndyaXRlKHYsQik7dmFyIG09
MCxVPVN0cmluZy5mcm9tQ2hhckNvZGUoblttXSk7Zm9yKG0rPTE7bTxuLmxlbmd0aDspe3ZhciBIPVN0cmluZy5mcm9tQ2hhckNv
ZGUoblttXSk7bSs9MSx5LmNvbnRhaW5zKFUrSCk/VT1VK0g6KE4ud3JpdGUoeS5pbmRleE9mKFUpLEIpLHkuc2l6ZSgpPDQwOTUm
Jih5LnNpemUoKT09MTw8QiYmKEIrPTEpLHkuYWRkKFUrSCkpLFU9SCl9cmV0dXJuIE4ud3JpdGUoeS5pbmRleE9mKFUpLEIpLE4u
d3JpdGUoXyxCKSxOLmZsdXNoKCksRS50b0J5dGVBcnJheSgpfSxoPWZ1bmN0aW9uKCl7dmFyIGk9e30sdj0wLF89e307cmV0dXJu
IF8uYWRkPWZ1bmN0aW9uKEIpe2lmKF8uY29udGFpbnMoQikpdGhyb3ciZHVwIGtleToiK0I7aVtCXT12LHYrPTF9LF8uc2l6ZT1m
dW5jdGlvbigpe3JldHVybiB2fSxfLmluZGV4T2Y9ZnVuY3Rpb24oQil7cmV0dXJuIGlbQl19LF8uY29udGFpbnM9ZnVuY3Rpb24o
Qil7cmV0dXJuIHR5cGVvZiBpW0JdPCJ1In0sX307cmV0dXJuIHN9LGVyPWZ1bmN0aW9uKHgsdyxnKXtmb3IodmFyIGw9dHIoeCx3
KSxuPTA7bjx3O24rPTEpZm9yKHZhciBzPTA7czx4O3MrPTEpbC5zZXRQaXhlbChzLG4sZyhzLG4pKTt2YXIgdD1qKCk7bC53cml0
ZSh0KTtmb3IodmFyIHI9eigpLGg9dC50b0J5dGVBcnJheSgpLGk9MDtpPGgubGVuZ3RoO2krPTEpci53cml0ZUJ5dGUoaFtpXSk7
cmV0dXJuIHIuZmx1c2goKSwiZGF0YTppbWFnZS9naWY7YmFzZTY0LCIrcn07cmV0dXJuIFB9KSgpOyhmdW5jdGlvbigpe3FyY29k
ZS5zdHJpbmdUb0J5dGVzRnVuY3NbIlVURi04Il09ZnVuY3Rpb24oUCl7ZnVuY3Rpb24gRChPKXtmb3IodmFyIEw9W10saz0wO2s8
Ty5sZW5ndGg7aysrKXt2YXIgTT1PLmNoYXJDb2RlQXQoayk7TTwxMjg/TC5wdXNoKE0pOk08MjA0OD9MLnB1c2goMTkyfE0+PjYs
MTI4fE0mNjMpOk08NTUyOTZ8fE0+PTU3MzQ0P0wucHVzaCgyMjR8TT4+MTIsMTI4fE0+PjYmNjMsMTI4fE0mNjMpOihrKyssTT02
NTUzNisoKE0mMTAyMyk8PDEwfE8uY2hhckNvZGVBdChrKSYxMDIzKSxMLnB1c2goMjQwfE0+PjE4LDEyOHxNPj4xMiY2MywxMjh8
TT4+NiY2MywxMjh8TSY2MykpfXJldHVybiBMfXJldHVybiBEKFApfX0pKCksKGZ1bmN0aW9uKFApe3R5cGVvZiBkZWZpbmU9PSJm
dW5jdGlvbiImJmRlZmluZS5hbWQ/ZGVmaW5lKFtdLFApOnR5cGVvZiBleHBvcnRzPT0ib2JqZWN0IiYmKG1vZHVsZS5leHBvcnRz
PVAoKSl9KShmdW5jdGlvbigpe3JldHVybiBxcmNvZGV9KTsK
""".replace("\n", "")).decode()

PAGINA = """<!doctype html><html lang="ca"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>mcsync · emparellar</title>
<style>#qr2{background:#fff;padding:10px;display:inline-block;border-radius:8px}summary{cursor:pointer;margin:12px 0 6px}:root{color-scheme:dark}body{font:16px system-ui;background:#111;color:#ddd;margin:0;padding:24px;max-width:720px}
h1{font-size:22px}#qr{background:#fff;padding:14px;display:inline-block;border-radius:10px}code{background:#222;padding:2px 6px;border-radius:5px}
a.b{display:inline-block;background:#2d6cdf;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none;margin:6px 0}.dim{color:#999;font-size:14px}</style></head><body>
<h1>📡 mcsync · %HOST%</h1>
<p><b>Mòbil:</b> obre la càmera i escaneja aquest codi. S'obrirà el MCbutxaca ja emparellat; després, a <b>Node → ☁️ Sincronitza ara</b>.</p>
<div id="qr"></div>
<p class="dim">Adreces d'aquest PC: %IPS%<br>Si el mòbil no troba el PC en una xarxa nova, torna a escanejar el codi (recarrega aquesta pàgina perquè agafi la IP nova).</p>
<p><b>Aquest PC:</b> per sincronitzar també el MCbutxaca del PC, obre'l des d'aquí (només cal la primera vegada per a cada versió):<br>
<a class="b" href="%PCLINK%">💻 Emparella el MCbutxaca web d'aquest PC (github.io)</a><br>
%PCLOCAL%</p>
<details><summary><b>Versió local del mòbil</b> (Simple HTTP Server, port 8080)</summary>
<p class="dim">Si al mòbil fas servir la versió local (http://localhost:8080), escaneja aquest altre codi:</p><div id="qr2"></div></details>
<p class="dim">Dades: <code>%DIR%</code> · mcsync v%VER% · no comparteixis aquest codi: porta la clau.</p>
<script>%QRJS%
function dq(id,t,c){var q=qrcode(0,"M");q.addData(t);q.make();document.getElementById(id).innerHTML=q.createSvgTag({cellSize:c,margin:2});}
dq("qr",%LINK%,6);dq("qr2",%LINK2%,4);</script>
</body></html>"""


class H(BaseHTTPRequestHandler):
    server_version = "mcsync/" + VERSIO

    def cors(self):
        self.send_header("Access-Control-Allow-Origin", self.headers.get("Origin") or "*")
        self.send_header("Access-Control-Allow-Methods", "GET, PUT, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Token, If-Match, If-None-Match")
        self.send_header("Access-Control-Expose-Headers", "ETag")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Access-Control-Max-Age", "600")
        self.send_header("Vary", "Origin")

    def envia(self, code, body=b"", ctype="application/json", extra=None):
        self.send_response(code)
        self.cors()
        self.send_header("Cache-Control", "no-store")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        if body or code not in (204, 304):
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if body:
            self.wfile.write(body)

    def local(self):
        return self.client_address[0].startswith("127.") or self.client_address[0] == "::1"

    def autoritzat(self):
        return hmac.compare_digest(self.headers.get("X-Token", ""), TOKEN)

    def do_OPTIONS(self):
        self.envia(204)

    def do_GET(self):
        p = self.path.split("?")[0]
        if p == "/ping":
            return self.envia(200, json.dumps({"ok": True, "app": "mcsync", "v": VERSIO, "host": HOST}).encode())
        if p == "/dades":
            if not self.autoritzat():
                return self.envia(401, b'{"error":"clau"}')
            b = llegeix()
            et = etag_of(b)
            if self.headers.get("If-None-Match") == et:
                return self.envia(304, extra={"ETag": et})
            return self.envia(200, b, extra={"ETag": et})
        if p == "/espera":
            if not self.autoritzat():
                return self.envia(401, b'{"error":"clau"}')
            q = urllib.parse.parse_qs(self.path.partition("?")[2])
            vist = (q.get("e") or [""])[0]
            jo = (q.get("id") or [""])[0][:40]
            with CANVI:
                if ESTAT["etag"] is None:
                    ESTAT["etag"] = etag_of(llegeix())
                fi = time.time() + 25
                while ESTAT["etag"] == vist and not (jo and jo in DEMANA) and time.time() < fi:
                    CANVI.wait(fi - time.time())
                et = ESTAT["etag"]
                dm = DEMANA.pop(jo, None) if jo else None
            r = {"etag": et, "canvi": et != vist}
            if dm and time.time() - dm["t"] < 60:
                r["demana"] = dm
            return self.envia(200, json.dumps(r).encode(), extra={"ETag": et})
        if p == "/presencia":
            if not self.autoritzat():
                return self.envia(401, b'{"error":"clau"}')
            ara = time.time()
            vius = [v for v in PRES.values() if ara - v["t"] < 150]
            return self.envia(200, json.dumps({"ara": ara, "aparells": vius}).encode())
        if p == "/emparella" or (p == "/" and not TE_APP):
            if not self.local():
                return self.envia(403, "Només des del mateix PC".encode(), "text/plain; charset=utf-8")
            ll = ["http://%s:%d" % (ip, PORT) for ip in ips()]
            html = (PAGINA.replace("%HOST%", HOST).replace("%IPS%", ", ".join("<code>%s</code>" % u for u in ll) or "(cap xarxa)")
                    .replace("%PCLINK%", sync_link(["http://127.0.0.1:%d" % PORT])).replace("%DIR%", DADES_DIR)
                    .replace("%VER%", VERSIO).replace("%LINK2%", json.dumps(sync_link(ll, "http://localhost:8080/")))
                    .replace("%PCLOCAL%", ('<a class="b" href="%s">🏠 Emparella el MCbutxaca local d\'aquest PC (localhost)</a>' % sync_link(["http://localhost:%d" % PORT], "http://localhost:%d/" % PORT)) if TE_APP
                             else '<span class="dim">(per a la versió local, posa mcsync.py dins la carpeta del MCbutxaca)</span>')
                    .replace("%LINK%", json.dumps(sync_link(ll))).replace("%QRJS%", QRJS))
            return self.envia(200, html.encode("utf-8"), "text/html; charset=utf-8")
        if TE_APP and self.local():
            full, ctype = fitxer_app(p)
            if full:
                with open(full, "rb") as f:
                    return self.envia(200, f.read(), ctype)
        self.envia(404, b'{"error":"no"}')

    def do_POST(self):
        p = self.path.split("?")[0]
        if p not in ("/presencia", "/demana"):
            return self.envia(404, b'{"error":"no"}')
        if not self.autoritzat():
            return self.envia(401, b'{"error":"clau"}')
        n = int(self.headers.get("Content-Length") or 0)
        if n <= 0 or n > 4096:
            return self.envia(413, b'{"error":"mida"}')
        try:
            d = json.loads(self.rfile.read(n))
            assert isinstance(d, dict)
        except Exception:
            return self.envia(400, b'{"error":"json"}')
        s = lambda k, m=60: str(d.get(k) or "")[:m]
        if p == "/presencia":
            if not s("id"):
                return self.envia(400, b'{"error":"id"}')
            PRES[s("id", 40)] = {"id": s("id", 40), "nom": s("nom"), "node": s("node"), "on": bool(d.get("on")), "t": time.time()}
            return self.envia(200, b'{"ok":true}')
        a = s("a", 40)
        if not a:
            return self.envia(400, b'{"error":"a"}')
        with CANVI:
            DEMANA[a] = {"de": s("de", 40), "nom": s("nom"), "t": time.time()}
            CANVI.notify_all()
        log("petició de node: %s demana a %s" % (s("nom"), a))
        return self.envia(200, b'{"ok":true}')

    def do_PUT(self):
        if self.path.split("?")[0] != "/dades":
            return self.envia(404, b'{"error":"no"}')
        if not self.autoritzat():
            return self.envia(401, b'{"error":"clau"}')
        n = int(self.headers.get("Content-Length") or 0)
        if n <= 0 or n > MAX_BYTES:
            return self.envia(413, b'{"error":"mida"}')
        b = self.rfile.read(n)
        try:
            json.loads(b)
        except Exception:
            return self.envia(400, b'{"error":"json"}')
        with BLOC:
            actual = etag_of(llegeix())
            im = self.headers.get("If-Match")
            if im and im != "*" and im != actual:
                return self.envia(412, b'{"error":"canviat"}', extra={"ETag": actual})
            desa(b)
            et = etag_of(b)
        with CANVI:
            ESTAT["etag"] = et
            CANVI.notify_all()
        log("desat %d kB des de %s" % (len(b) // 1024, self.client_address[0]))
        self.envia(200, b'{"ok":true}', extra={"ETag": et})

    def log_message(self, *a):
        pass


def startup_file():
    return os.path.join(os.environ.get("APPDATA", ""), r"Microsoft\Windows\Start Menu\Programs\Startup", "mcsync.vbs")


def inici(posa):
    f = startup_file()
    if posa:
        pyw = os.path.join(os.path.dirname(sys.executable), "pythonw.exe")
        if not os.path.exists(pyw):
            pyw = sys.executable
        with open(f, "w", encoding="utf-16") as g:
            g.write('CreateObject("WScript.Shell").Run """%s"" ""%s"" --silenci", 0, False\r\n' % (pyw, os.path.abspath(__file__)))
        print("Afegit a l'inici de Windows:", f)
        print("A partir del proper inici de sessió s'engegarà sol, sense finestra.")
    else:
        if os.path.exists(f):
            os.remove(f)
            print("Tret de l'inici de Windows.")
        else:
            print("No hi era.")


def main():
    a = sys.argv[1:]
    if "--inici" in a:
        return inici(True)
    if "--treu" in a:
        return inici(False)
    silenci = "--silenci" in a
    pag = ("http://localhost:%d/" % PORT) if ("--app" in a and TE_APP) else ("http://127.0.0.1:%d/emparella" % PORT)
    try:
        srv = ThreadingHTTPServer(("0.0.0.0", PORT), H)
    except OSError:
        log("El port %d ja és ocupat: segurament el mcsync ja corre." % PORT)
        if not silenci:
            webbrowser.open(pag)
        return
    log("mcsync v%s · %s · port %d · dades a %s" % (VERSIO, HOST, PORT, DADES_DIR))
    if TE_APP:
        log("  MCbutxaca local: http://localhost:%d/" % PORT)
    for ip in ips():
        log("  http://%s:%d" % (ip, PORT))
    if not silenci:
        print("\nPàgina per emparellar: http://127.0.0.1:%d/emparella" % PORT)
        print("No facis clic dins d'aquesta finestra (Windows la congela). Ctrl+C per aturar.\n")
        webbrowser.open(pag)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        log("aturat")


if __name__ == "__main__":
    main()
