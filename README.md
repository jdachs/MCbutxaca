# MCbutxaca 📡

Client web lleuger per a nodes **MeshCore** (companion) per Bluetooth: canals, missatges directes, repetidors, sales, consola d'administració remota, trace i ruta al mapa.

*Cliente web ligero para nodos **MeshCore** (companion) por Bluetooth: canales, mensajes directos, repetidores, salas, consola de administración remota, trace y ruta en el mapa.*

> ### ▶️ Prova-la ara · Pruébala ahora
> ## [jdachs.github.io/MCbutxaca](https://jdachs.github.io/MCbutxaca/)
> Amb **Chrome** al PC o a Android, sense instal·lar res. Després de la primera visita, funciona també **sense internet** (el Bluetooth amb el node no en necessita).
> *Con **Chrome** en PC o Android, sin instalar nada. Tras la primera visita, funciona también **sin internet** (el Bluetooth con el nodo no lo necesita).*
>
> 🛡️ **Previsió de fallada d'internet:** també es pot **instal·lar en local** (PC o Android) i fer-la servir sense dependre de cap servidor extern. Instruccions a sota.
> 🛡️ ***Previsión de caída de internet:** también se puede **instalar en local** (PC o Android) y usarla sin depender de ningún servidor externo. Instrucciones abajo.*

---

## 🇦🇩 Català

### Què cal
- Un node MeshCore amb firmware **companion BLE** (p. ex. Heltec V3).
- **Chrome** o **Edge** (Firefox i Safari no tenen Web Bluetooth).
- El Web Bluetooth només funciona des de `https://` o des de **`localhost`**. Per això el MCbutxaca s'obre amb un petit servidor local.

### Instal·lació en local al PC (Windows)
1. Instal·la **Python 3** des de python.org (marca "Add Python to PATH").
2. Descomprimeix el zip. Queda una carpeta `MCbutxaca`.
3. Fes doble clic a **`MCbutxaca.bat`**. S'obre el navegador a `http://localhost:8770/` (el programa `mcsync.py` serveix l'app i, si vols, la sincronització amb el mòbil).
   - No tanquis la finestra negra mentre facis servir l'app: és el servidor.
4. Toca **Connecta**, tria el teu node a la llista i accepta.
5. (Opcional) Al Chrome: menú ⋮ → **Instal·la MCbutxaca**, per tenir-lo com una app amb icona.

Linux / Mac: dins la carpeta, executa `python3 mcsync.py --app` (s'obre `http://localhost:8770/`).

### Instal·lació en local a Android
1. Copia la carpeta `MCbutxaca` al mòbil, a **`Download/MCbutxaca`** (cable USB, FTP…). Ha d'incloure la subcarpeta `leaflet`.
2. Instal·la l'app **Simple HTTP Server** (`jp.ubi.common.http.server`) de la Play Store.
3. A la seva configuració:
   - Carpeta: `Download/MCbutxaca`, marcada com a **arrel** (★).
   - Xarxa: **Solo localhost**.
   - Publicació: **index.html activat**, descàrrega ZIP desactivada.
   - **Iniciar en obrir l'app** activat. Port: 8080.
4. Engega el servidor i obre al Chrome **`http://localhost:8080/`**.
5. Menú ⋮ → **Afegeix a la pantalla d'inici / Instal·la l'app**.
6. La icona només funciona si el servidor està engegat.

**Mòbils Xiaomi (HyperOS):**
- Seguretat → Permisos → Altres permisos → Chrome: activa **Accessos directes a la pantalla d'inici**.
- Al Simple HTTP Server: **Inici automàtic** activat i **bateria sense restriccions**.
- A les apps recents, mantén premuda la targeta del servidor i posa-li el **cadenat 🔒**.

### ☁️ Sincronitzar el PC i el mòbil (opcional)
1. Copia `mcsync.py` al PC (amb Python 3) i executa `python mcsync.py`. S'obre una pàgina amb un codi QR.
2. A la mateixa pàgina, toca **💻 Emparella el MCbutxaca d'aquest PC**.
3. Amb la càmera del mòbil, escaneja el QR. Després, al mòbil: **Node → ☁️ Sincronitza ara** i accepta el permís de "xarxa local".
4. Perquè s'engegui sol amb el Windows: `python mcsync.py --inici` (per treure'l: `--treu`).
- Funciona quan PC i mòbil són a la mateixa xarxa (WiFi de casa o punt d'accés del mòbil). Sense internet.
- Si en una xarxa nova el mòbil no troba el PC, torna a escanejar el QR.
- Amb **mcsync 1.2** o posterior, cada missatge passa a l'altre aparell en un parell de segons (amb l'app oberta). Amb la 1.1 es continua sincronitzant cada 3 minuts.

### Coses a saber
- El node només accepta **una connexió Bluetooth alhora**. Tanca l'app oficial o desconnecta el PC abans de connectar el mòbil.
- L'historial es desa **al navegador de cada dispositiu**. No esborris les dades del lloc sense fer abans **Node → 💾 Exporta la configuració**.
- **📂 Importa** *afegeix* els missatges als que ja tens, sense duplicats. No esborra res. Serveix per passar l'historial del PC al mòbil i a l'inrevés.
- Si es perd la connexió, el MCbutxaca intenta reconnectar sol.
- **Connecta** mira primer els nodes que ja coneixes: si n'hi ha un de lliure a l'abast, hi connecta directament; si n'hi ha diversos, et deixa triar; si no en troba cap, s'atura. **🔍 Cercar node nou** obre el selector del Chrome.
- **📎** al costat del quadre d'escriure: enganxa text i puja fotos. Per pujar fotos des de l'app cal una clau gratuïta d'[imgbb](https://api.imgbb.com/) (Node → 🧩 Altres). Sense clau, "Obre una web per pujar imatges" i després enganxa l'enllaç.
- Quan hi ha una versió nova, surt un avís a dalt: a la versió web s'actualitza amb un toc; a la local, porta al zip.
- Al PC, la **consola** dels repetidors s'obre a la meitat dreta: pots llegir les converses mentre hi treballes.
- Si el node el té l'altre aparell (PC o mòbil), **Connecta** t'ofereix **📲 Demana-li**: l'altre el deixa anar sol i aquest connecta (cal mcsync 1.3).
- Amb la pantalla partida, la barra de baix va a la meitat que té el focus (la que es veu més clara).

---

## 🇪🇸 Castellano

### Qué hace falta
- Un nodo MeshCore con firmware **companion BLE** (p. ej. Heltec V3).
- **Chrome** o **Edge** (Firefox y Safari no tienen Web Bluetooth).
- El Web Bluetooth solo funciona desde `https://` o desde **`localhost`**. Por eso MCbutxaca se abre con un pequeño servidor local.

### Instalación en local en PC (Windows)
1. Instala **Python 3** desde python.org (marca "Add Python to PATH").
2. Descomprime el zip. Queda una carpeta `MCbutxaca`.
3. Haz doble clic en **`MCbutxaca.bat`**. Se abre el navegador en `http://localhost:8770/` (el programa `mcsync.py` sirve la app y, si quieres, la sincronización con el móvil).
   - No cierres la ventana negra mientras uses la app: es el servidor.
4. Pulsa **Connecta**, elige tu nodo en la lista y acepta.
5. (Opcional) En Chrome: menú ⋮ → **Instalar MCbutxaca**, para tenerlo como una app con icono.

Linux / Mac: dentro de la carpeta, ejecuta `python3 mcsync.py --app` (se abre `http://localhost:8770/`).

### Instalación en local en Android
1. Copia la carpeta `MCbutxaca` al móvil, en **`Download/MCbutxaca`** (cable USB, FTP…). Debe incluir la subcarpeta `leaflet`.
2. Instala la app **Simple HTTP Server** (`jp.ubi.common.http.server`) de la Play Store.
3. En su configuración:
   - Carpeta: `Download/MCbutxaca`, marcada como **raíz** (★).
   - Red: **Solo localhost**.
   - Publicación: **index.html activado**, descarga ZIP desactivada.
   - **Iniciar al abrir la app** activado. Puerto: 8080.
4. Arranca el servidor y abre en Chrome **`http://localhost:8080/`**.
5. Menú ⋮ → **Añadir a pantalla de inicio / Instalar aplicación**.
6. El icono solo funciona si el servidor está arrancado.

**Móviles Xiaomi (HyperOS):**
- Seguridad → Permisos → Otros permisos → Chrome: activa **Accesos directos de la pantalla de inicio**.
- En Simple HTTP Server: **Inicio automático** activado y **batería sin restricciones**.
- En apps recientes, mantén pulsada la tarjeta del servidor y ponle el **candado 🔒**.

### Cosas a saber
- El nodo solo acepta **una conexión Bluetooth a la vez**. Cierra la app oficial o desconecta el PC antes de conectar el móvil.
- El historial se guarda **en el navegador de cada dispositivo**. No borres los datos del sitio sin hacer antes **Node → 💾 Exporta la configuració**.
- **📂 Importa** *añade* los mensajes a los que ya tienes, sin duplicados. No borra nada. Sirve para pasar el historial del PC al móvil y viceversa.
- Si se pierde la conexión, MCbutxaca intenta reconectar solo.
- **Connecta** mira primero los nodos que ya conoces: si hay uno libre a su alcance, conecta directamente; si hay varios, te deja elegir; si no encuentra ninguno, se detiene. **🔍 Cercar node nou** abre el selector de Chrome.
- **📎** junto al cuadro de escribir: pega texto y sube fotos. Para subir fotos desde la app hace falta una clave gratuita de [imgbb](https://api.imgbb.com/) (Node → 🧩 Altres). Sin clave, "Obre una web per pujar imatges" y después pega el enlace.
- Cuando hay una versión nueva, sale un aviso arriba: en la versión web se actualiza con un toque; en la local, lleva al zip.
- En el PC, la **consola** de los repetidores se abre en la mitad derecha: puedes leer las conversaciones mientras trabajas en ella.
- Si el nodo lo tiene el otro aparato (PC o móvil), **Connecta** te ofrece **📲 Demana-li**: el otro lo suelta solo y este conecta (hace falta mcsync 1.3).
- Con la pantalla partida, la barra de abajo va a la mitad que tiene el foco (la que se ve más clara).

### ☁️ Sincronizar el PC y el móvil (opcional)
1. Copia `mcsync.py` al PC (con Python 3) y ejecuta `python mcsync.py`. Se abre una página con un código QR.
2. En la misma página, toca **💻 Emparella el MCbutxaca d'aquest PC**.
3. Con la cámara del móvil, escanea el QR. Después, en el móvil: **Node → ☁️ Sincronitza ara** y acepta el permiso de "red local".
4. Para que arranque solo con Windows: `python mcsync.py --inici` (para quitarlo: `--treu`).
- Funciona cuando PC y móvil están en la misma red (WiFi de casa o punto de acceso del móvil). Sin internet.
- Con **mcsync 1.2** o posterior, cada mensaje pasa al otro aparato en un par de segundos (con la app abierta).

---

## 📬 Contacte · Contacto

**Autor:** B61
- WhatsApp: **@Josep1958**
- MeshCore: DM a **📻 B61M VdP (BCN) 📡** o al canal **#radioferits**

🐛 **Suggeriments i errors detectats seran molt ben rebuts!** Explica què feies, què esperaves i què ha passat (i la versió, que surt a dalt de l'app).

🐛 *¡Las sugerencias y los errores detectados serán muy bien recibidos! Explica qué hacías, qué esperabas y qué ha pasado (y la versión, que aparece arriba en la app).*

> "Given enough eyeballs, all bugs are shallow." — la llei de Linus 🐧

**Llicència / Licencia:** MIT (vegeu / ver `LICENSE`). Llibreries de tercers / librerías de terceros: `THIRD-PARTY-NOTICES.txt`.
