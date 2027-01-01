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

### ⭐ Recomanat: activa aquest ajust del Chrome
Sense aquest ajust, el Chrome no recorda el node entre sessions: cada **Connecta** obre el selector i, si la connexió cau, no sempre es pot reconnectar sol.
1. Escriu a la barra d'adreces: `chrome://flags/#enable-web-bluetooth-new-permissions-backend` (el MCbutxaca té un botó per copiar-la).
2. Posa **Use the new permissions backend for Web Bluetooth** a **Enabled**.
3. Prem **Relaunch** a baix.

Amb això, el MCbutxaca connecta sol al node que ja coneix en obrir-lo i reconnecta després de suspendre o hivernar el PC.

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
- **📣 Advert automàtic** (Node → 🧩 Altres): el node envia un advert inundat cada 12 h (o 24 h, o zero hop, o mai) mentre l'app hi està connectada. L'hora de l'últim es comparteix entre aparells sincronitzats.
- **🧰 Avançat** a la consola: dreceres d'ordres del ZephtaCore (ràdio, veïns, Meshtastic, ajustos…). Les ordres que poden deixar el node inservible són a **⚠️ Perill** i demanen doble confirmació. Manual complet: [CLI_commands.md](https://github.com/xejarque/ZephtaCore/blob/master/docs/CLI_commands.md).
- Al PC, **Esc** o la **✕** de dalt tanquen les llistes i la pestanya Node i tornen a la conversa on eres.

---

## 🇪🇸 Castellano

### Qué hace falta
- Un nodo MeshCore con firmware **companion BLE** (p. ej. Heltec V3).
- **Chrome** o **Edge** (Firefox y Safari no tienen Web Bluetooth).
- El Web Bluetooth solo funciona desde `https://` o desde **`localhost`**. Por eso MCbutxaca se abre con un pequeño servidor local.

### ⭐ Recomendado: activa este ajuste de Chrome
Sin este ajuste, Chrome no recuerda el nodo entre sesiones: cada **Connecta** abre el selector y, si la conexión cae, no siempre puede reconectar solo.
1. Escribe en la barra de direcciones: `chrome://flags/#enable-web-bluetooth-new-permissions-backend` (MCbutxaca tiene un botón para copiarla).
2. Pon **Use the new permissions backend for Web Bluetooth** en **Enabled**.
3. Pulsa **Relaunch** abajo.

Con esto, MCbutxaca conecta solo al nodo que ya conoce al abrirlo y reconecta después de suspender o hibernar el PC.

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
- **📣 Advert automático** (Node → 🧩 Altres): el nodo envía un advert inundado cada 12 h (o 24 h, o zero hop, o nunca) mientras la app está conectada. La hora del último se comparte entre aparatos sincronizados.
- **🧰 Avançat** en la consola: atajos de órdenes de ZephtaCore (radio, vecinos, Meshtastic, ajustes…). Las órdenes que pueden dejar el nodo inservible están en **⚠️ Perill** y piden doble confirmación. Manual completo: [CLI_commands.md](https://github.com/xejarque/ZephtaCore/blob/master/docs/CLI_commands.md).
- En el PC, **Esc** o la **✕** de arriba cierran las listas y la pestaña Node y vuelven a la conversación donde estabas.

### ☁️ Sincronizar el PC y el móvil (opcional)
1. Copia `mcsync.py` al PC (con Python 3) y ejecuta `python mcsync.py`. Se abre una página con un código QR.
2. En la misma página, toca **💻 Emparella el MCbutxaca d'aquest PC**.
3. Con la cámara del móvil, escanea el QR. Después, en el móvil: **Node → ☁️ Sincronitza ara** y acepta el permiso de "red local".
4. Para que arranque solo con Windows: `python mcsync.py --inici` (para quitarlo: `--treu`).
- Funciona cuando PC y móvil están en la misma red (WiFi de casa o punto de acceso del móvil). Sin internet.
- Con **mcsync 1.2** o posterior, cada mensaje pasa al otro aparato en un par de segundos (con la app abierta).

<a id="problemes"></a>
## 🩺 Problemes freqüents i solucions · Problemas frecuentes y soluciones

**Cada cop surt el selector del Chrome / no reconnecta sol** · *Siempre sale el selector / no reconecta solo*
Activa l'ajust recomanat de dalt (`chrome://flags/#enable-web-bluetooth-new-permissions-backend` → Enabled → Relaunch). · *Activa el ajuste recomendado de arriba.*

**Es queda a «Reconnectant… (1, 2, 3…)» i el node funciona** · *Se queda en «Reconnectant…» y el nodo funciona*
Fins a la v2.24 el Chrome podia quedar-se amb el node agafat: tanca el Chrome del tot i torna'l a obrir (al mòbil, treu-lo també de les apps recents). Des de la v2.24.1 no hauria de passar, i el botó «Connectant… ✕» atura els reintents. · *Hasta la v2.24 Chrome podía quedarse con el nodo cogido: cierra Chrome del todo y vuelve a abrirlo. Desde la v2.24.1 no debería pasar, y el botón «Connectant… ✕» detiene los reintentos.*

**El node no surt a la llista** · *El nodo no aparece en la lista*
El node només admet una connexió: desconnecta l'app oficial, l'altre mòbil o el PC. Comprova que sigui firmware *companion BLE* i que el Bluetooth estigui encès. · *El nodo solo admite una conexión: desconecta la app oficial, el otro móvil o el PC. Comprueba que sea firmware companion BLE y que el Bluetooth esté encendido.*

**Android: no troba res o es talla en segon pla** · *Android: no encuentra nada o se corta en segundo plano*
Dona al Chrome permís de **Dispositius propers** i **Ubicació**, i posa'l amb **bateria sense restriccions**. Node → 📱 Mòbil → *Mantén l'app viva* ajuda quan la pantalla s'apaga. · *Da a Chrome permiso de Dispositivos cercanos y Ubicación, y ponlo con batería sin restricciones. Node → 📱 Mòbil → Mantén l'app viva ayuda con la pantalla apagada.*

**La sincronització diu "No es troba el PC"** · *La sincronización dice "No es troba el PC"*
PC i mòbil a la mateixa xarxa, `mcsync.py` engegat, i accepta el permís de **xarxa local** del Chrome la primera vegada. En una xarxa nova, torna a escanejar el QR. Si has mogut el `mcsync.py` de carpeta, crea una clau nova: torna a emparellar. · *PC y móvil en la misma red, mcsync.py arrancado, y acepta el permiso de red local de Chrome la primera vez. En una red nueva, vuelve a escanear el QR. Si has movido mcsync.py de carpeta, crea una clave nueva: vuelve a emparejar.*

**"El port 8770 és ocupat"** · *"El puerto 8770 está ocupado"*
Ja hi ha un `mcsync.py` obert (mira les finestres negres o la safata) o un altre programa fa servir el port. Tanca'l abans d'obrir-ne un altre. · *Ya hay un mcsync.py abierto o otro programa usa el puerto. Ciérralo antes de abrir otro.*

**Avís d'una altra pestanya del MCbutxaca** · *Aviso de otra pestaña de MCbutxaca*
Dues pestanyes es barallen pel node. Tanca'n una (Node → 🧩 Altres permet treure l'avís). · *Dos pestañas se pelean por el nodo. Cierra una.*

**La consola d'un repetidor no respon** · *La consola de un repetidor no responde*
Si el repetidor s'ha reiniciat, ha oblidat la sessió d'admin: prem **🔑 Torna a entrar**. Si tampoc, pot ser l'enllaç de ràdio. · *Si el repetidor se ha reiniciado, ha olvidado la sesión de admin: pulsa 🔑 Torna a entrar. Si tampoco, puede ser el enlace de radio.*

**Versió antiga després d'actualitzar** · *Versión antigua tras actualizar*
L'app guarda una còpia per funcionar sense internet. Tanca totes les pestanyes i torna-la a obrir; si cal, Chrome → Configuració del lloc → **Esborra les dades** (exporta la configuració abans!). · *La app guarda una copia para funcionar sin internet. Cierra todas las pestañas y vuelve a abrirla; si hace falta, borra los datos del sitio (¡exporta la configuración antes!).*

**Gravar o llegir un ESP32 des del navegador (esptool-js) dona "Access denied"** · *Grabar o leer un ESP32 desde el navegador da "Access denied"*
Desmarca l'opció **WebUSB** perquè faci servir Web Serial (port COM). · *Desmarca la opción WebUSB para que use Web Serial (puerto COM).*

---

## 📬 Contacte · Contacto

**Autor:** B61
- WhatsApp: **@Josep1958**
- MeshCore: DM a **📻 B61M VdP (BCN) 📡** o al canal **#radioferits**

🐛 **Suggeriments i errors detectats seran molt ben rebuts!** Explica què feies, què esperaves i què ha passat (i la versió, que surt a dalt de l'app).

🐛 *¡Las sugerencias y los errores detectados serán muy bien recibidos! Explica qué hacías, qué esperabas y qué ha pasado (y la versión, que aparece arriba en la app).*

> "Given enough eyeballs, all bugs are shallow." — la llei de Linus 🐧

**Llicència / Licencia:** MIT (vegeu / ver `LICENSE`). Llibreries de tercers / librerías de terceros: `THIRD-PARTY-NOTICES.txt`.
