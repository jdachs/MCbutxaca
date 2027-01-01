# Registre de canvis · Registro de cambios

Totes les versions, fins a la 2.23.1, són de desembre del 2026.

## v2.24.2 (gener del 2027)
- 🔌 **Connexió automàtica refeta com la del botó Connecta:** en obrir l'app i en reconnectar, primer escolta si el node s'anuncia (és lliure i a l'abast) i només llavors hi connecta. Abans connectava a cegues i, si el node encara estava agafat (per exemple, just després de tancar la pestanya que el tenia), es quedava en bucle.
- Si en obrir l'app el node no s'anuncia, no insisteix: queda a «Desconnectat» i avisa.
- 👆 **Els botons responen:** mà en passar-hi per sobre, s'il·luminen, es nota el clic, i els que fan una acció (advert, bateria, dreceres de la consola…) queden marcats amb una vora que parpelleja fins que acaben o arriba la resposta.

## v2.24.1 (gener del 2027)
- 🔌 **Corregit: el node quedava "agafat" i ningú s'hi podia connectar.** Quan la connexió no es podia refer, cada reintent deixava un intent de connexió penjat al Chrome. Si un d'aquests acabava tard, tenia el node ocupat: el node deixava d'anunciar-se i ni el PC, ni el mòbil, ni l'app oficial el trobaven fins que es tancava el Chrome. Ara cada reintent cancel·la l'anterior i mai n'hi ha dos alhora.
- El botó **«Connectant… ✕»** ara es pot prémer per **aturar** els reintents.
- Corregit: si la connexió queia durant els primers 15 segons, deixava de reintentar.

## v2.24 (gener del 2027)
- 📣 **Advert automàtic del node** (Node → 🧩 Altres): inundat cada 12 h per defecte, o cada 24 h, zero hop o mai. S'envia mentre l'app hi està connectada, i en connectar si ja toca. L'hora de l'últim (també dels fets a mà) es comparteix entre aparells sincronitzats, perquè no se'n facin dos. La targeta del node mostra quan va ser l'últim.
- 🧰 **Avançat a la consola:** dreceres d'ordres del ZephtaCore per grups (sistema, ràdio/CAD/LBT, veïns, filtres, Meshtastic, ajustos, adverts) i enllaç al manual d'ordres. Les que necessiten un valor s'escriuen a la línia perquè les completis.
- ⚠️ **Perill:** apagar, canviar la ràdio, mode flash, mode off-grid, clau privada i esborrat de fàbrica, amb doble confirmació: un avís per entrar a la secció i un altre per a cada ordre, que explica què fa i si es pot desfer.
- Capçaleres amb els botons en **llocs fixos** ([⇄][◫][⋮][✕] a l'esquerra, [⇄][⇅][⋮][✕] a la dreta): si un no toca, el lloc queda buit i els altres no es mouen.
- Al PC, la pestanya **Node** i les llistes tenen una **✕** a dalt (i **Esc**) per tornar a la conversa on eres.
- 💡 Si el Chrome no té activat l'ajust que recorda el node, surt un consell amb un botó per **copiar l'adreça de l'ajust**. Enllaç **📖 Consells i solucions** a la pantalla d'inici i a Node.
- 👥 El node avisa quan **recicla contactes** perquè la llista és plena (els preferits no es toquen): la targeta del node ho compta, i s'ha acabat el soroll «unhandled frame: code=143» a la consola del navegador.
- README: ajust recomanat del Chrome i secció **Problemes freqüents i solucions** (ca/es).

## v2.23.1
- Si el Chrome no dona la llista de nodes autoritzats (getDevices desactivat), el node ja connectat en aquesta sessió es torna a connectar sense passar pel selector.

## v2.23
- 🔌 **Reconnexió intel·ligent:** si la connexió cau sola (o el PC es desperta de l'hivernació), comprova si el node encara respon i reconnecta de zero; reintenta durant un temps configurable (Node → 🧩 Altres, per defecte 10 min) amb esperes creixents. Si desconnectes amb el botó, no reconnecta mai sola.
- 🔑 Consola: si el repetidor no respon a dues ordres seguides, surt **«Torna a entrar»** (la sessió d'admin es perd si el repetidor es reinicia).
- Capçaleres: sota el nom de la conversa, en petit, la conversa del ⇄ amb els **missatges per llegir**; toca-la per canviar-hi. A les dues meitats.
- ⎋ **Esc** tanca la llista (Canals, Directes, Repetidors, Sales) i torna a la conversa que tenies; si hi ha text al cercador, primer l'esborra.
- ⏱ Corregit: els missatges que el node tenia guardats mentre l'app era tancada (es recullen en connectar) mostren l'hora de l'emissor i ja no surten amb ⏱ si són de les últimes 48 h. Els que arriben en directe continuen avisant si el rellotge de l'emissor s'allunya més de 5 minuts.

## v2.22
- 📲 **Demana el node a l'altre aparell:** si en prémer Connecta el node el té l'altre aparell (PC o mòbil), surt «el té el PC · Demana-li»; l'altre el deixa anar sol en un segon i aquest connecta. Cal **mcsync 1.3** i que tots dos estiguin emparellats.
- ◫ Pantalla partida: ⇄ i ◫ passen a la dreta de la capçalera, al costat del ⋮; ✕ per tancar la conversa de l'esquerra; ⋮ també a la meitat dreta.
- ◫ La **barra de baix va a la meitat que té el focus**: amb el quadre de la dreta actiu, la conversa que triïs s'obre a la dreta (l'esquerra es queda com estava). La meitat activa es veu una mica més clara.
- mcsync 1.3: presència (qui té el node) i peticions entre aparells.

## v2.21
- El botó de dalt diu **«Connectant…»** en vermell mentre busca o connecta el node, i no es pot prémer fins que acaba. Quan ja és connectat, canvia a «Desconnecta» al moment.

## v2.20
- 📻 **Connecta intel·ligent:** si un node conegut és lliure a l'abast, connecta directament; si n'hi ha diversos, pregunta; si no en troba cap, s'atura. Botó **🔍 Cercar node nou**.
- ☁️ **Sincronització gairebé instantània** amb el PC: cada missatge es puja al moment i l'altre aparell el rep en un parell de segons (cal **mcsync 1.2**).
- 📅 **Separadors de dia** a les converses ("Avui", "Ahir", "dijous, 31 de desembre").
- ⏱ Els missatges mostren l'**hora en què els reps**; si el rellotge de qui envia va desajustat, surt ⏱ amb l'hora que deia.
- 📎 **Menú del quadre d'escriure:** enganxa, i puja una foto a imgbb i n'enganxa l'enllaç (o obre una web per pujar-la).
- 🔗 Els enllaços s'obren sempre en una **pestanya nova** (també els que comencen per www.).
- 🆕 **Avís de versió nova** amb actualització d'un toc (a la versió local, enllaç al zip).
- ⚠️ Avís opcional si hi ha **una altra pestanya** del MCbutxaca oberta.
- ◫ PC: botó **⇄ també a la meitat dreta**, i la **consola** dels repetidors s'obre a la dreta.
- Corregit: els menús llargs (selector de la meitat dreta) ara fan scroll.
- mcsync 1.2: avís instantani de canvis (/espera) i escriptura protegida quan dos aparells pugen alhora.

## v2.19
- 🔋 Historial de bateria per node, amb gràfica (1 dia, 7 dies, 30 dies, tot), mesura cada 30 min a 4 h mentre hi ha connexió, reinici i sincronització amb el PC.
- ◫ Al PC (pantalla ampla): dues converses alhora, una a cada meitat, cadascuna amb el seu quadre d'escriure.
- ⇄ Botó per saltar a l'última conversa i tornar, sense perdre el lloc.
- 📂 Importa accepta també les còpies del mcsync (dades.json).
- 📱 Opcions per al mòbil: pantalla sempre encesa i "mantén viva en segon pla" (experimental).
- mcsync 1.1: serveix també el MCbutxaca local (http://localhost:8770/, el MCbutxaca.bat ara l'engega) i té botons i QR per emparellar les versions locals.

## v2.18
- ☁️ Sincronització amb el PC per xarxa local, sense internet: el programa `mcsync.py` (al PC) guarda una còpia i cada aparell hi fusiona els seus missatges sense duplicats.
- Emparellament amb un codi QR; l'app recorda les adreces del PC (casa, punt d'accés del mòbil…) i prova totes.
- Sincronització automàtica en connectar, cada 3 minuts i en sortir de l'app. Fixats, preferits i historial de consola: guanya el canvi més recent.

## v2.17
- Botó enrere d'Android: ja no tanca l'app de cop. Chrome ignorava la protecció perquè es creava sense cap toc; ara s'arma amb cada toc.

## v2.16
- **Mòbil:** les converses s'obren sense teclat, per poder llegir primer. El teclat surt quan toques la caixa d'escriure. Al PC el cursor continua a punt.
- **Consola:** sense majúscula ni correcció automàtiques del teclat.
- **Info del meu node:** tocant el nom del node de dalt, es veu el hash, la ràdio (freqüència, BW, SF, CR), la potència, la bateria, la posició, el firmware i la clau pública.
- **🖥 Consola del meu node** (ZephtaCore): obre la consola del node virtual ("v" + nom), sense login i amb botons ràpids. Si no el troba sol, al menú del contacte hi ha "Aquest és el meu node virtual".
- **Si el mòbil tanca l'app** en canviar a una altra (Xiaomi), en tornar-hi recorda la conversa o pestanya on eres i, si el navegador ho permet, reconnecta el node sol.

## v2.15
- Corregit: en **tocar** (clic) una sala, un repetidor o el nom de qui escriu, el menú s'obria i es tancava a l'instant. Ara s'obre bé, també al mòbil.
- Els repetidors també obren el menú amb un toc, no només amb el botó dret.

## v2.14
- El comptador de caràcters mostra el **límit real en bytes**: als canals és 160 menys el nom del teu node (per exemple, 129 amb un nom de 24 bytes). Els accents compten 2 i els emojis 4. Si el missatge és massa llarg, no s'envia i t'avisa, en lloc de sortir i no repetir-se.

## v2.13
- **📍 Ubicació**: distància en línia recta i **direcció** (graus i rumb: 47° NE) des d'on ets, amb brúixola. Fa servir la posició del teu node o, si no en té, el **GPS del dispositiu**. Botons per obrir Google Maps i Google Earth (amb consell per veure el perfil del terreny).

## v2.12
- Consola del repetidor: botó **📋 Paràmetres**, que demana d'una tirada nom, ràdio, potència, retards, `flood.max`, `loop.detect`, repetició, intervals d'advert i posició.

## v2.11
- Mode expert: un sol botó `flood.max 14`, el valor acordat a la xarxa. Per posar-ne un altre, la consola mostra la comanda per escriure-la a mà.

## v2.10
- El botó **enrere** d'Android navega dins l'app (tanca menús, torna a la llista) en lloc de sortir-ne i tallar el Bluetooth. Per sortir, cal prémer-lo dues vegades.
- En tornar a l'app, si el Bluetooth s'ha tallat, **reconnecta de seguida**.

## v2.9
- La pestanya ⚙️ **Node** s'obre sense connectar: **Exporta** i **Importa** funcionen sempre.

## v2.8
- Els **enllaços** dels missatges es poden clicar i s'obren en una pestanya nova.
- Consola del repetidor: botó **📏 Límits** (`flood.max`, `loop.detect`, trigger del ping) i botons per canviar-los en mode expert, inclòs `/ping` + hash propi.
- README en català i castellà, llicència **MIT** i avisos de llibreries de tercers.

## v2.7
- **🗺 Ruta al mapa**: camí tu → repetidors → destinació, amb l'SNR de cada salt després d'un trace i la distància de cada tram. Mapa en mode fosc.
- **📍 Ubicació** obre Google Maps.

## v2.6
- **📍 Ubicació** i distància dels nodes que la comparteixen, al menú de contactes, repetidors i noms dels missatges.

## v2.5
- Corregit: l'estat "📡 repetit" i "✓ entregat" es perdia quan el canal arribava al màxim de missatges.
- Historial: de 300 a **1.000 missatges per conversa**.

## v2.4
- **Importar afegeix** missatges als que ja hi ha, sense duplicats, i no esborra res. Ja no recarrega la pàgina ni talla el Bluetooth.
- **Reconnexió automàtica** del Bluetooth si es perd la connexió.

## v2.3
- Els **preferits** de l'app oficial surten com a ⭐ i a dalt de la llista.
- **📈 Telemetria** dels nodes (bateria, temperatura, GPS…).
- Bateria en **%** (cel·les LiPo).
- **💾 Exportar / 📂 Importar** la configuració i l'historial.

## v2.2
- Clic o botó dret sobre el **nom de qui escriu** per obrir el seu menú.
- Botons ràpids a la consola (`zc.info`, `mc.neighbors`, `clock`, `advert`…) i **mode expert**.

## v2.1
- **Cerca** a tots els missatges, que tolera accents, majúscules i lletres doblades. També cerca dins de cada conversa.

## v2.0
- Pestanya **Sales** pròpia.
- Cercador de canals, **unir-se a canals #etiqueta** i sortir-ne.

## v1.9
- Sales (room servers) amb accés a la consola.

## v1.8
- **Consola d'administració remota** dels repetidors per ràdio, amb login i historial de comandes.

## v1.7
- Canals i contactes **fixats a dalt**.

## v1.0 – v1.6
- Primeres versions: canals, missatges directes, repetidors, trace, detecció de repeticions dels missatges enviats ("📡 repetit ×N"), instal·lable com a app.

---
B61 · WhatsApp @Josep1958 · MeshCore #radioferits
