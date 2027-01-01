// MCbutxaca v1.6 - client MeshCore senzill per Web Bluetooth (Chrome)
// Nomes us diari: canals, missatges directes, trace a repetidors, bateria i adverts.
// La configuracio del node es fa amb l'app oficial.
import WebBleConnection from "@liamcottle/meshcore.js/src/connection/web_ble_connection.js";
import C from "@liamcottle/meshcore.js/src/constants.js";
import Packet from "@liamcottle/meshcore.js/src/packet.js";
import { ecb } from "@noble/ciphers/aes";
import { sha256 } from "@noble/hashes/sha256";

const VERSION = "2.24.2";
const $ = (id) => document.getElementById(id);
const hex = (b, n) => Array.from(b.slice(0, n ?? b.length)).map((x) => x.toString(16).padStart(2, "0")).join("");
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const now = () => Math.floor(Date.now() / 1000);

// ---------------------------------------------------------------- estat
const S = {
  conn: null, device: null, connected: false,
  self: null, contacts: [], channels: [], battMv: null,
  view: "canals", open: null,          // open = {kind:'ch'|'dm', id}
  msgs: load("mcb_msgs", {}),          // { "ch:0":[...], "dm:<hex6>":[...] }
  unread: load("mcb_unread", {}),
  pins: load("mcb_pins", []),          // canals (chn:nom) i directes (dm:hex) fixats a dalt
  favs: load("mcb_favs", []),          // hash 2 bytes dels repetidors preferits
  traces: {},                          // hash -> resultat
  routeSnr: {},
  geo: null,                           // darrera posicio GPS del dispositiu
  pendingAcks: {},                     // ackCrc -> objecte missatge
  draining: false, manualDisc: false,
  echoes: [],                          // missatges de canal enviats esperant repeticions
  rxlog: false,                        // el node ens envia el registre de paquets rebuts?
  split: load("mcb_split", null),      // conversa de la meitat dreta (PC)
  prevOpen: null, scrollPos: {},       // per al boto ⇄ (ultima conversa)
  battH: load("mcb_batt", {}),         // { node(hex6): [[t, mV], ...] }
  battR: load("mcb_batt_reset", {}),   // { node: t del darrer reinici }
  battN: load("mcb_batt_names", {}),   // { node: nom }
};

function load(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } }
const LWW = { mcb_pins: 1, mcb_favs: 1, mcb_cons_hist: 1, mcb_advauto: 1 };   // per sincronitzar: guanya el canvi mes recent
function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); if (LWW[k]) localStorage.setItem(k + "_t", String(Date.now())); } catch (e) {} }
function persist() { save("mcb_msgs", S.msgs); save("mcb_unread", S.unread); }

// ---------------------------------------------------------------- utilitats
const LIPO = [[4.2,100],[4.15,95],[4.11,90],[4.08,85],[4.02,80],[3.98,75],[3.95,70],[3.91,65],[3.87,60],
  [3.85,55],[3.84,50],[3.82,45],[3.8,40],[3.79,35],[3.77,30],[3.75,25],[3.73,20],[3.71,15],[3.69,10],[3.61,5],[3.27,0]];
function battPct(v) {
  if (v == null) return null;
  if (v >= 4.2) return 100; if (v <= 3.27) return 0;
  for (let i = 0; i < LIPO.length - 1; i++) {
    const [v1, p1] = LIPO[i], [v2, p2] = LIPO[i + 1];
    if (v <= v1 && v >= v2) return Math.round(p2 + (p1 - p2) * (v - v2) / (v1 - v2));
  }
  return null;
}
function snrCls(v) { return v >= 5 ? "g" : v >= 0 ? "y" : v >= -5 ? "o" : "r"; }
function pill(v) { return `<span class="pill ${snrCls(v)}">${v > 0 ? "+" : ""}${v.toFixed(2)} dB</span>`; }
// hora que es mostra: la de recepció (rt); si l'emissor té el rellotge desajustat, avís ⏱
// en directe: ⏱ si l'hora de l'emissor s'allunya més de 5 min; missatge retingut pel node (recollit en connectar): anterior i < 48 h → bona, sense ⏱
const clkBad = (x) => !x.me && !!x.rt && !!x.t && (x.t - x.rt > 300 || x.rt - x.t > (x.q === 0 ? 300 : 172800));
const tShow = (x) => (x.rt && (!x.t || clkBad(x)) ? x.rt : x.t || x.rt || 0);
function clkWarn(x) {
  if (!clkBad(x)) return "";
  const d = x.t - x.rt;
  const a = Math.abs(d), h = Math.floor(a / 3600), mi = Math.round((a % 3600) / 60);
  const dt = new Date(x.t * 1000).toLocaleString("ca-ES", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  const tx = (a >= 86400 * 2 ? Math.round(a / 86400) + " dies" : (h ? h + " h " : "") + mi + " min") + (d > 0 ? " avançat" : " endarrerit");
  return ` <span class="clk" title="Rellotge de l'emissor desajustat: diu ${esc(dt)} (${tx}). Es mostra l'hora en què l'has rebut.">⏱</span>`;
}
const dayKey = (t) => { const d = new Date(t * 1000); return d.getFullYear() * 10000 + d.getMonth() * 100 + d.getDate(); };
function dayLabel(t) {
  const k = dayKey(t), td = new Date(); const kt = dayKey(td / 1000), ky = dayKey(td / 1000 - 86400);
  if (k === kt) return "Avui"; if (k === ky) return "Ahir";
  const d = new Date(t * 1000), o = { weekday: "long", day: "numeric", month: "long" };
  if (d.getFullYear() !== td.getFullYear()) o.year = "numeric";
  return d.toLocaleDateString("ca-ES", o);
}
const daySep = (prev, x) => (!prev || dayKey(tShow(prev)) !== dayKey(tShow(x)) ? `<div class="daysep">${esc(dayLabel(tShow(x)))}</div>` : "");
function hhmm(ts) { const d = new Date(ts * 1000); return d.toLocaleTimeString("ca-ES", { hour: "2-digit", minute: "2-digit" }); }
function ago(ts) {
  if (!ts) return "—"; const s = now() - ts;
  if (s < 90) return "ara"; if (s < 3600) return Math.round(s / 60) + " min";
  if (s < 86400) return Math.round(s / 3600) + " h"; return Math.round(s / 86400) + " d";
}
function hopsTxt(pathLen) {
  if (pathLen === 0xff || pathLen == null) return "directe";
  const n = Packet.extractPathHashCount(pathLen);
  return n === 0 ? "0 salts" : n + (n === 1 ? " salt" : " salts");
}
function toast(t, bad, ms) {
  const el = $("toast"); el.textContent = t; el.className = "show" + (bad ? " bad" : "");
  clearTimeout(toast._t); toast._t = setTimeout(() => (el.className = ""), ms || 3500);
}
function contactByPrefix(prefix) {
  return S.contacts.find((c) => hex(c.publicKey, prefix.length) === hex(prefix));
}

function nameForHash(h) {
  const m = S.contacts.filter((c) => c.type !== C.AdvType.Chat && hex(c.publicKey, h.length / 2) === h);
  return m.length === 1 ? m[0].advName : m.length > 1 ? m.map((x) => x.advName).join(" / ") + " (?)" : "?";
}
function contactPath(c) {
  const pl = c.outPathLen & 0xff;
  if (pl === 0xff) return null; // sense ruta: inundacio
  const hs = Packet.extractPathHashSize(pl), n = Packet.extractPathHashCount(pl);
  const out = [];
  for (let i = 0; i < n; i++) out.push(hex(c.outPath.slice(i * hs, i * hs + hs)));
  return { hs, hops: out };
}
function distKm(lat1, lon1, lat2, lon2) {
  if (!lat1 || !lat2) return null;
  const R = 6371, r = Math.PI / 180, a = lat1 / 1e6 * r, b = lat2 / 1e6 * r;
  const d = Math.sin((b - a) / 2) ** 2 + Math.cos(a) * Math.cos(b) * Math.sin((lon2 - lon1) / 1e6 * r / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(d));
}

// ---------------------------------------------------------------- menu contextual i finestra
function closeMenu() { $("ctx").hidden = true; }
let ctxOpenedAt = 0;
function showMenu(x, y, items) {
  const el = $("ctx"); ctxOpenedAt = Date.now();
  el.innerHTML = items.map((it, i) => it === "-" ? "<hr>" : `<button data-i="${i}" ${it.dis ? "disabled" : ""} class="${it.warn ? "warn" : ""}">${it.t}</button>`).join("");
  el.hidden = false;
  const w = el.offsetWidth, h = el.offsetHeight;
  el.style.left = Math.max(4, Math.min(x, innerWidth - w - 4)) + "px";
  el.style.top = Math.max(4, Math.min(y, innerHeight - h - 4)) + "px";
  el.querySelectorAll("button").forEach((b) => (b.onclick = () => { closeMenu(); items[+b.dataset.i].f(); }));
}
function modal(title, html) {
  $("modal").hidden = false;
  $("modal").innerHTML = `<div class="box"><div class="mh"><b>${esc(title)}</b><button id="mclose">✕</button></div><div class="mb">${html}</div></div>`;
  $("mclose").onclick = () => ($("modal").hidden = true);
  return $("modal").querySelector(".mb");
}
function hopsHtml(hops) {
  return hops.map((h) => `<div class="hop"><code>${h}</code> ${esc(nameForHash(h))}</div>`).join("");
}
function contactInfo(c) {
  const p = contactPath(c), d = distKm(S.self?.advLat, S.self?.advLon, c.advLat, c.advLon);
  const typ = { 1: "Usuari", 2: "Repetidor", 3: "Sala" }[c.type] || c.type;
  modal(c.advName, `
    <div class="kv"><span>Tipus</span><b>${typ}</b></div>
    <div class="kv"><span>Hash</span><b><code>${hex(c.publicKey, 2)}</code></b></div>
    <div class="kv"><span>Últim advert</span><b>fa ${ago(c.lastAdvert)}</b></div>
    <div class="kv"><span>Distància</span><b>${d != null ? d.toFixed(1) + " km" : "sense posició"}</b></div>
    <div class="kv"><span>Ruta</span><b>${p ? (p.hops.length ? p.hops.length + (p.hops.length === 1 ? " salt" : " salts") : "directe (0 salts)") : "desconeguda (inundació)"}</b></div>
    ${p && p.hops.length ? hopsHtml(p.hops) : ""}
    <p class="dim small">Clau pública:<br><code class="wrap">${hex(c.publicKey)}</code></p>`);
}
async function traceRoute(c) {
  const p = contactPath(c);
  if (!p || !p.hops.length) { toast(p ? "És directe: no hi ha repetidors a la ruta" : "No hi ha ruta coneguda (va per inundació)", true); return; }
  const path = [...p.hops, ...p.hops.slice(0, -1).reverse()];
  const box = modal("Trace · " + c.advName, `<p class="dim small">Ruta d'anada i tornada pels repetidors coneguts:</p>${hopsHtml(path)}<p id="trres">Esperant resposta…</p>`);
  const r = await traceRaw(path, p.hs);
  const el = box.querySelector("#trres"); if (!el) return;
  if (!r.ok) { el.innerHTML = `<span class="bad">Sense resposta</span>`; return; }
  el.innerHTML = r.snrs.map((v, i) => `<div class="hop">${esc(nameForHash(path[i]))} m'ha sentit ${pill(v)}</div>`).join("") +
    `<div class="hop">Jo he sentit la tornada ${pill(r.back)}</div><button id="trmap">🗺 Veure al mapa</button>`;
  S.routeSnr[hex(c.publicKey, 6)] = { snrs: r.snrs.slice(0, p.hops.length), back: r.back, t: now() };
  box.querySelector("#trmap").onclick = () => routeMap(c);
}

// ---------------------------------------------------------------- mapa de la ruta
let leafletP = null;
function loadLeaflet() {
  if (window.L) return Promise.resolve();
  return (leafletP ||= new Promise((ok, ko) => {
    const css = document.createElement("link"); css.rel = "stylesheet";
    css.href = "./leaflet/leaflet.css"; document.head.appendChild(css);
    const js = document.createElement("script"); js.src = "./leaflet/leaflet.js";
    js.onload = ok; js.onerror = () => { leafletP = null; ko(); }; document.head.appendChild(js);
  }));
}
function contactByHash(h) {
  const m = S.contacts.filter((c) => c.type !== C.AdvType.Chat && hex(c.publicKey, h.length / 2) === h);
  return m.length === 1 ? m[0] : null;
}
async function routeMap(c) {
  const p = contactPath(c); if (!p) { toast("No hi ha ruta coneguda (va per inundació)", true); return; }
  const tr = S.routeSnr[hex(c.publicKey, 6)];
  // punts en ordre: jo -> repetidors -> desti
  const pts = [{ name: (S.self?.name || "Jo") + " (jo)", loc: locOf(S.self), kind: "me" }];
  p.hops.forEach((h, i) => { const r = contactByHash(h); pts.push({ name: r ? r.advName : nameForHash(h) + " · " + h, loc: locOf(r), kind: "rep", snr: tr?.snrs?.[i] }); });
  pts.push({ name: c.advName, loc: locOf(c), kind: "dst" });
  const missing = pts.filter((x) => !x.loc).map((x) => esc(x.name));
  const legend = pts.map((x, i) => `<div class="hop">${i === 0 ? "🏠" : x.kind === "dst" ? "🎯" : "📡"} ${esc(x.name)}${x.snr != null ? " " + pill(x.snr) : ""}${x.loc ? "" : " <small class=\"dim\">(sense posició)</small>"}</div>`).join("");
  const box = modal("Ruta · " + c.advName, `<div id="rmap" style="height:55vh;border-radius:8px;background:#0b0f14"></div>
    <p class="dim small">${tr ? "SNR del darrer trace (com t'ha sentit cada repetidor)." : "Fes un 🛰 Trace per la ruta per veure l'SNR de cada salt."}${missing.length ? " Sense posició: " + missing.join(", ") + "." : ""}</p>${legend}`);
  const located = pts.filter((x) => x.loc);
  const el = box.querySelector("#rmap");
  if (!located.length) { el.outerHTML = `<p class="bad">Cap dels nodes de la ruta comparteix ubicació.</p>`; return; }
  try { await loadLeaflet(); } catch (e) { el.outerHTML = `<p class="bad">No s'ha pogut carregar el mapa.</p>`; return; }
  if (!box.isConnected) return;
  const map = L.map(el, { attributionControl: true });
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: "© OpenStreetMap" }).addTo(map);
  if (matchMedia("(prefers-color-scheme: dark)").matches) el.querySelector(".leaflet-tile-pane").style.filter = "invert(1) hue-rotate(180deg) brightness(.85)";
  const col = (v) => v == null ? "#8ab4f8" : v >= 5 ? "#4caf50" : v >= -5 ? "#ffb300" : "#ef5350";
  for (let i = 1; i < located.length; i++) {
    const a = located[i - 1], b = located[i];
    L.polyline([[a.loc.la, a.loc.lo], [b.loc.la, b.loc.lo]], { color: col(b.snr), weight: 4, opacity: .9, dashArray: b.snr == null ? "6 6" : null })
      .addTo(map).bindTooltip(`${kmBetween(a.loc, b.loc).toFixed(1)} km${b.snr != null ? " · SNR " + b.snr.toFixed(1) : ""}`);
  }
  located.forEach((x) => L.circleMarker([x.loc.la, x.loc.lo], { radius: x.kind === "rep" ? 7 : 9, color: "#fff", weight: 2,
    fillColor: x.kind === "me" ? "#42a5f5" : x.kind === "dst" ? "#ab47bc" : col(x.snr), fillOpacity: 1 })
    .addTo(map).bindTooltip(esc(x.name), { permanent: located.length <= 6, direction: "top", offset: [0, -8] }));
  map.fitBounds(located.map((x) => [x.loc.la, x.loc.lo]), { padding: [30, 30], maxZoom: 13 });
  setTimeout(() => map.invalidateSize(), 150);
}
async function traceOne(h) {
  const box = modal("Trace · " + nameForHash(h), `<p id="trres">Esperant resposta…</p>`);
  const r = await traceRaw([h], 2);
  S.traces[h] = { ...r, up: r.snrs?.[0], t: now() };
  const el = box.querySelector("#trres"); if (el) el.innerHTML = r.ok ? `${pill(r.snrs[0])} <span class="dim">→</span> ${pill(r.back)}<br><small class="dim">com et sent ell → com el sents tu</small>` : `<span class="bad">Sense resposta</span>`;
  render();
}
function copy(t) { navigator.clipboard?.writeText(t).then(() => toast("Copiat"), () => toast("No s'ha pogut copiar", true)); }

function locOf(o) {
  if (!o) return null;
  const la = (o.advLat | 0) / 1e6, lo = (o.advLon | 0) / 1e6;
  return la || lo ? { la, lo } : null;
}
function kmBetween(a, b) {
  const R = 6371, r = Math.PI / 180, dLa = (b.la - a.la) * r, dLo = (b.lo - a.lo) * r;
  const x = Math.sin(dLa / 2) ** 2 + Math.cos(a.la * r) * Math.cos(b.la * r) * Math.sin(dLo / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
async function selfInfo() {
  const s = S.self;
  if (!s) { toast("Connecta primer el node", true); return; }
  const kv = (a, b) => `<div class="kv"><span>${a}</span><b>${b}</b></div>`;
  const loc = locOf(s), v = findVirtual();
  const box = modal("📻 " + s.name, `
    ${kv("Hash", `<code>${hex(s.publicKey, 2)}</code>`)}
    ${kv("Ràdio", `${(s.radioFreq / 1000).toFixed(3)} MHz · BW ${(s.radioBw / 1000).toFixed(1)} kHz · SF${s.radioSf} · CR${s.radioCr}`)}
    ${kv("Potència", `${s.txPower} dBm <small class="dim">(màx. ${s.maxTxPower})</small>`)}
    ${kv("Bateria", S.battMv != null ? `${(S.battMv / 1000).toFixed(2)} V · ${pctTxt(S.battMv / 1000)}` : "—")}
    ${kv("Posició", loc ? `<code>${loc.la.toFixed(5)}, ${loc.lo.toFixed(5)}</code>` : "sense posició")}
    ${kv("Contactes", S.contacts.length)}
    <div id="fwrow">${kv("Firmware", "…")}</div>
    <p class="dim small">Clau pública:<br><code style="word-break:break-all">${hex(s.publicKey)}</code></p>
    <div class="btns">${v ? '<button id="sicons">🖥 Consola del meu node</button>' : ""}<button id="sicopy">📋 Copia la clau pública</button></div>
    ${v ? "" : '<p class="dim small">No trobo el teu node virtual (el contacte "v" + el teu nom). Si el tens, obre el seu menú a Directes → "Aquest és el meu node virtual".</p>'}`);
  box.querySelector("#sicopy").onclick = () => { navigator.clipboard?.writeText(hex(s.publicKey)); toast("Clau copiada"); };
  box.querySelector("#sicons")?.addEventListener("click", () => openConsole(v));
  try {
    const d = await S.conn.deviceQuery(C.SupportedCompanionProtocolVersion);
    const fr = box.querySelector("#fwrow"); if (fr) fr.innerHTML = kv("Firmware", `${esc(d.firmware_build_date || "")} · ${esc((d.manufacturerModel || "").trim())} <small class="dim">(v${d.firmwareVer})</small>`);
  } catch (e) { const fr = box.querySelector("#fwrow"); if (fr) fr.innerHTML = ""; }
}
function bearing(a, b) {
  const r = Math.PI / 180, y = Math.sin((b.lo - a.lo) * r) * Math.cos(b.la * r);
  const x = Math.cos(a.la * r) * Math.sin(b.la * r) - Math.sin(a.la * r) * Math.cos(b.la * r) * Math.cos((b.lo - a.lo) * r);
  return (Math.atan2(y, x) / r + 360) % 360;
}
const RUMBS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSO", "SO", "OSO", "O", "ONO", "NO", "NNO"];
const rumb = (deg) => RUMBS[Math.round(deg / 22.5) % 16];
const kmTxt = (d) => d < 1 ? `${Math.round(d * 1000)} m` : `${d.toFixed(d < 10 ? 1 : 0)} km`;
function myOrigin() {   // posicio del node; si no en te, la del GPS del dispositiu (si ja l'hem obtinguda fa < 10 min)
  const n = locOf(S.self); if (n) return { ...n, src: "node" };
  if (S.geo && Date.now() - S.geo.t < 600000) return { ...S.geo, src: "GPS" };
  return null;
}
function getGeo() {
  return new Promise((ok) => {
    if (!navigator.geolocation) return ok(null);
    navigator.geolocation.getCurrentPosition((g) => { S.geo = { la: g.coords.latitude, lo: g.coords.longitude, acc: g.coords.accuracy, t: Date.now() }; ok(S.geo); },
      () => ok(null), { enableHighAccuracy: true, timeout: 15000, maximumAge: 300000 });
  });
}
function locItem(c) {
  const p = locOf(c);
  if (!p) return { t: "📍 No comparteix ubicació", dis: true };
  const o = myOrigin();
  const extra = o ? ` · ${kmTxt(kmBetween(o, p))} · ${Math.round(bearing(o, p))}° ${rumb(bearing(o, p))}` : "";
  return { t: `📍 Ubicació${extra}`, f: () => locModal(c) };
}
async function locModal(c) {
  const p = locOf(c); if (!p) return;
  const box = modal("📍 " + c.advName, `<div id="locbody"><p class="dim">Calculant…</p></div>`);
  let o = myOrigin();
  if (!o) { await getGeo(); o = myOrigin(); }
  if (!box.isConnected) return;
  const gm = `https://www.google.com/maps/search/?api=1&query=${p.la},${p.lo}`;
  const ge = `https://earth.google.com/web/@${p.la},${p.lo},400a,6000d,35y,0h,45t,0r`;
  let html = `<div class="kv"><span>Coordenades</span><b><code>${p.la.toFixed(5)}, ${p.lo.toFixed(5)}</code></b></div>`;
  if (o) {
    const d = kmBetween(o, p), b = bearing(o, p);
    html = `<div style="display:flex;align-items:center;gap:16px;margin:6px 0 12px">
        <svg width="84" height="84" viewBox="-50 -50 100 100" aria-label="Direcció ${Math.round(b)} graus">
          <circle r="46" fill="none" stroke="currentColor" stroke-opacity=".35" stroke-width="2"/>
          <text y="-32" text-anchor="middle" font-size="14" fill="currentColor" opacity=".7">N</text>
          <g transform="rotate(${b.toFixed(1)})"><path d="M0,-38 L9,8 L0,2 L-9,8 Z" fill="#8ab4f8"/><circle r="4" fill="#8ab4f8"/></g>
        </svg>
        <div><div style="font-size:1.6em;font-weight:600">${kmTxt(d)}</div>
          <div style="font-size:1.25em">${Math.round(b)}° <b>${rumb(b)}</b></div>
          <small class="dim">${o.src === "node" ? "des de la posició del teu node" : "des del GPS d'aquest dispositiu" + (o.acc ? ` (±${Math.round(o.acc)} m)` : "")}</small></div></div>` + html;
  } else {
    html = `<p class="dim">No sé on ets: el teu node no té posició i el dispositiu no ha donat la ubicació. Posa coordenades al node (app oficial) o dona permís d'ubicació al navegador.</p>` + html;
  }
  html += `<div class="btns"><button id="lgm">🗺 Google Maps</button><button id="lge">🌍 Google Earth</button>${contactPath(c) ? '<button id="lrt">🛰 Ruta al mapa</button>' : ""}</div>
    <p class="dim small">Per veure si hi ha muntanyes pel mig: al Google Earth, eina de regla → línia entre els dos punts → "Perfil d'elevació".</p>`;
  box.querySelector("#locbody").innerHTML = html;
  box.querySelector("#lgm").onclick = () => window.open(gm, "_blank");
  box.querySelector("#lge").onclick = () => window.open(ge, "_blank");
  box.querySelector("#lrt")?.addEventListener("click", () => routeMap(c));
}
function menuContact(e, c) { showMenu(e.clientX, e.clientY, contactItems(c)); }
function contactItems(c, inConv) {
  const k = "dm:" + hex(c.publicKey, 6), isRep = c.type === C.AdvType.Repeater, h = hex(c.publicKey, 2);
  const items = [];
  if (!isRep && !inConv) items.push({ t: "💬 Envia missatge", f: () => go("conv", { kind: "dm", id: hex(c.publicKey, 6) }) });
  if (isRep) items.push({ t: "📡 Trace", f: () => traceOne(h), dis: !S.connected });
  if (isRep || c.type === 3) items.push({ t: "🖥 Consola (admin)", f: () => openConsole(c), dis: !S.connected });
  items.push({ t: "📈 Telemetria", f: () => showTelemetry(c), dis: !S.connected });
  items.push({ t: "🛰 Trace per la ruta", f: () => traceRoute(c), dis: !S.connected || !contactPath(c)?.hops.length });
  items.push({ t: "ℹ️ Info, salts i ruta", f: () => contactInfo(c) });
  items.push(locItem(c));
  if (c.type === C.AdvType.Chat) items.push(isVirtual(c) ? { t: "🖥 Consola del meu node", f: () => openConsole(c) }
    : { t: "🧩 Aquest és el meu node virtual", f: () => { save("mcb_selfcon", hex(c.publicKey)); toast("Desat: " + c.advName + " és el teu node virtual"); } });
  items.push({ t: "🗺 Ruta al mapa", f: () => routeMap(c), dis: !contactPath(c) });
  if (!isRep) items.push(offFav(c) && !S.pins.includes(k) ? { t: "⭐ Preferit (marcat a l'app oficial)", dis: true }
    : { t: isPin(k) ? "☆ Treu de preferits" : "⭐ Preferit", f: () => togglePin(k) });
  if (isRep) items.push({ t: S.favs.includes(h) ? "☆ Treu de preferits" : "⭐ Preferit", f: () => { S.favs = S.favs.includes(h) ? S.favs.filter((x) => x !== h) : [...S.favs, h]; save("mcb_favs", S.favs); render(); } });
  items.push("-");
  items.push({ t: "🔁 Reinicia la ruta", f: async () => { try { await S.conn.resetPath(c.publicKey); await refreshContacts(); render(); toast("Ruta reiniciada: el proper missatge anirà per inundació"); } catch (x) { toast("Error", true); } }, dis: !S.connected });
  items.push({ t: "📋 Copia la clau pública", f: () => copy(hex(c.publicKey)) });
  if (S.msgs[k]?.length) items.push({ t: "🧹 Esborra aquesta conversa", warn: true, f: () => { if (confirm("Esborrar la conversa amb " + c.advName + " d'aquest dispositiu?")) { delete S.msgs[k]; delete S.unread[k]; persist(); render(); } } });
  return items;
}
// repetidors esmentats en un text (noms complets, noms retallats "NUVOLARI RPT..", o hashes tipus f299)
function repeatersIn(text) {
  const up = String(text || "").toUpperCase(), found = new Map();
  for (const c of S.contacts) {
    if (c.type !== C.AdvType.Repeater) continue;
    const n = c.advName.toUpperCase().trim(); if (n.length < 4) continue;
    const cut = n.slice(0, Math.min(n.length, 12));
    if (up.includes(n) || (cut.length >= 8 && up.includes(cut))) found.set(hex(c.publicKey, 2), c);
  }
  for (const m of up.matchAll(/\b([0-9A-F]{4})\b/g)) {
    const hh = m[1].toLowerCase(), cs = S.contacts.filter((c) => c.type === C.AdvType.Repeater && hex(c.publicKey, 2) === hh);
    if (cs.length === 1) found.set(hh, cs[0]);
  }
  // nom truncat amb ".." : primera paraula llarga
  for (const m of up.matchAll(/([A-Z0-9_\-]{5,}(?: [A-Z0-9_\-]+)?)\.\./g)) {
    const pre = m[1].trim(), cs = S.contacts.filter((c) => c.type === C.AdvType.Repeater && c.advName.toUpperCase().startsWith(pre));
    cs.forEach((c) => found.set(hex(c.publicKey, 2), c));
  }
  return [...found.values()].slice(0, 6);
}
function generalItems() {
  return [
    { t: "📣 Advert (zero hop)", dis: !S.connected, f: async () => { try { await sendAdvert(false); } catch (x) { toast("Error", true); } } },
    { t: "📣 Advert inundat", dis: !S.connected, f: async () => { try { await sendAdvert(true); } catch (x) { toast("Error", true); } } },
    "-",
    { t: "🔋 Actualitza bateria", dis: !S.connected, f: async () => { await refreshBattery(); render(); toast("Bateria actualitzada"); } },
    { t: "🔄 Recarrega contactes i canals", dis: !S.connected, f: async () => { await refreshAll(); render(); toast("Actualitzat"); } },
    { t: "📥 Comprova missatges pendents", dis: !S.connected, f: () => drainMessages() },
    "-",
    { t: "⚙️ Node", f: () => go("node") },
    S.connected ? { t: "🔌 Desconnecta", f: () => disconnect() } : { t: "🔌 Connecta", f: () => connect() },
  ];
}
function menuChannel(e, idx) {
  const k = "ch:" + idx, name = S.channels.find((c) => c.channelIdx === idx)?.name || idx;
  showMenu(e.clientX, e.clientY, [
    { t: "💬 Obre i escriu", f: () => go("conv", { kind: "ch", id: idx }) },
    { t: isPin("chn:" + name) ? "☆ Treu de preferits" : "⭐ Preferit", f: () => togglePin("chn:" + name) },
    { t: "✔️ Marca com a llegit", f: () => { S.unread[k] = 0; persist(); render(); }, dis: !S.unread[k] },
    { t: "ℹ️ Info del canal", f: () => { const a = S.msgs[k] || []; const who = [...new Set(a.filter((x) => !x.me).map((x) => x.from))];
        modal(String(name), `<div class="kv"><span>Índex</span><b>${idx}</b></div><div class="kv"><span>Missatges desats</span><b>${a.length}</b></div>
          <div class="kv"><span>Últim</span><b>${a.length ? hhmm(a[a.length - 1].t) : "—"}</b></div>
          <p class="dim small">Hi han parlat (${who.length}):</p><p class="small">${who.map(esc).join(", ") || "—"}</p>`); } },
    "-",
    { t: "🚪 Surt del canal (l'esborra del node)", warn: true, dis: !S.connected || idx === 0, f: async () => { if (!confirm("Sortir de " + name + "? S'esborrarà del node (el pots tornar a afegir quan vulguis).")) return; try { await S.conn.deleteChannel(idx); await refreshAll(); render(); toast("Has sortit de " + name); } catch (x) { toast("Error en sortir del canal", true); } } },
    { t: "🧹 Esborra l'historial del canal", warn: true, f: () => { if (confirm("Esborrar l'historial de " + name + " d'aquest dispositiu?")) { delete S.msgs[k]; delete S.unread[k]; persist(); render(); } } },
  ]);
}
function menuMsg(e, key, i) {
  const x = S.msgs[key]?.[i]; if (!x) return;
  let items = [{ t: "📋 Copia el text", f: () => copy(x.text) }];
  if (key.startsWith("dm:")) {
    const c = S.contacts.find((cc) => hex(cc.publicKey, 6) === key.slice(3));
    if (c) items = items.concat(["-"], contactItems(c, true));
  } else if (!x.me) {
    const c = S.contacts.find((cc) => cc.advName === x.from);
    items.push({ t: "↩️ Respon (@" + esc(x.from) + ")", f: () => { const two = splitOn() && keyOf(S.split) === key && !(S.view === "conv" && S.open && keyOf(S.open) === key);
      const inp = $(two ? "msgin2" : "msgin"); inp.value = "@[" + x.from + "] "; inp.focus(); (two ? updCount2 : updCount)(); } });
    if (c) {
      items.push({ t: "💬 Missatge privat a " + esc(x.from), f: () => go("conv", { kind: "dm", id: hex(c.publicKey, 6) }) });
      items.push({ t: "🛰 Trace per la ruta de " + esc(x.from), dis: !S.connected || !contactPath(c)?.hops.length, f: () => traceRoute(c) });
      items.push({ t: "ℹ️ Info de " + esc(x.from), f: () => contactInfo(c) });
    }
  }
  const reps = repeatersIn(x.text);
  if (reps.length) {
    items.push("-");
    reps.forEach((r) => items.push({ t: "📡 Trace a " + esc(r.advName) + " <small class=\"dim\">" + hex(r.publicKey, 2) + "</small>", dis: !S.connected, f: () => traceOne(hex(r.publicKey, 2)) }));
  }
  showMenu(e.clientX, e.clientY, items);
}

// ---------------------------------------------------------------- connexio
// Connecta: mira els nodes que el navegador ja coneix. Un de lliure a l'abast → directe; diversos → pregunta;
// cap → s'atura (no busca més fins que tornis a prémer). "Cercar node nou" obre el selector del Chrome.
// ---------------------------------------------------------------- consells: flag del Chrome i README
const FLAG_URL = "chrome://flags/#enable-web-bluetooth-new-permissions-backend";
const helpUrl = () => (IS_LOCAL ? "README.md#problemes" : "https://github.com/jdachs/MCbutxaca#problemes");
const noGD = () => !!navigator.bluetooth && typeof navigator.bluetooth.getDevices !== "function";
function tipsHtml() {
  return (noGD() ? `<div class="card tip"><b>💡 Connexió automàtica desactivada al Chrome</b><br><small class="dim">Sense aquest ajust el node no es recorda entre sessions: cada Connecta obre el selector i, si la connexió cau, no sempre reconnecta sol. Enganxa l'adreça a la barra del Chrome, posa l'opció a <b>Enabled</b> i prem <b>Relaunch</b>.</small>
    <div class="flagrow"><code>${FLAG_URL}</code><button class="qb" data-copyflag>📋 Copia</button></div></div>` : "") +
    `<p class="center"><a class="lnk" href="${helpUrl()}" target="_blank" rel="noopener">📖 Consells i solucions</a></p>`;
}
function wireTips(root) {
  root.querySelectorAll("[data-copyflag]").forEach((b) => (b.onclick = async () => {
    try { await navigator.clipboard.writeText(FLAG_URL); toast("Copiada: enganxa-la a la barra d'adreces del Chrome"); } catch (e) { toast("No s'ha pogut copiar: escriu-la a mà", true); }
  }));
}
async function connect(retry) {
  S.manualDisc = false;
  if (!navigator.bluetooth) { toast("Aquest navegador no té Web Bluetooth. Fes servir Chrome.", true); return; }
  if (noGD() && !S._gdTip) { S._gdTip = true; setTimeout(() => toast("💡 Perquè connecti sol la propera vegada, activa l'ajust del Chrome que trobaràs a la pestanya Node.", false, 7000), 4000); }
  let known = [];
  try { if (navigator.bluetooth.getDevices) known = (await navigator.bluetooth.getDevices()).filter((d) => d.name); } catch (e) {}
  // sense getDevices (flag del Chrome desactivat): com a mínim, el node d'aquesta sessió no torna a passar pel selector
  if (!known.length && S.device) known = [S.device];
  if (!known.length) return newNode();
  const last = localStorage.getItem("mcb_devname");
  known.sort((a, b) => (b.name === last) - (a.name === last));
  setStatus("Buscant nodes coneguts…");
  const avail = await scanKnown(known, 4000);           // null: el navegador no sap escoltar adverts
  if (S.connected) return;
  const held = await whoHas(known.map((d) => d.name));       // el té un altre aparell meu?
  if (S.connected) return;
  const heldN = new Set(held.map((a) => a.node));
  let list = (avail || known).filter((d) => !heldN.has(d.name));
  if (!list.length && !held.length && avail) { setStatus("Desconnectat"); return chooseNode([], known, false, []); }
  if (list.length === 1 && !held.length) return connectTo(list[0]);
  if (retry && list.length === 1) return connectTo(list[0]);
  setStatus("Desconnectat"); chooseNode(list, known, !avail, held);
}
async function scanKnown(known, ms) {
  if (typeof known[0].watchAdvertisements !== "function") return null;
  const seen = new Set(), ac = new AbortController(), hs = [];
  let ok = 0;
  await Promise.all(known.map(async (d) => {
    const h = () => seen.add(d); d.addEventListener("advertisementreceived", h); hs.push([d, h]);
    try { await d.watchAdvertisements({ signal: ac.signal }); ok++; } catch (e) {}
  }));
  if (!ok) { hs.forEach(([d, h]) => d.removeEventListener("advertisementreceived", h)); return null; }
  for (let t = 0; t < ms && seen.size < known.length; t += 250) await new Promise((r) => setTimeout(r, 250));
  ac.abort(); hs.forEach(([d, h]) => d.removeEventListener("advertisementreceived", h));
  return known.filter((d) => seen.has(d));
}
function connectTo(d) {
  $("modal").hidden = true;
  if (S.device && S.device !== d) abandonConn();
  S.device = d; S.manualDisc = false; setStatus("Connectant a " + d.name + "…");
  abandonConn();
  try { wire(new WebBleConnection(d)); } catch (e) {}
  clearTimeout(S._ct);
  S._ct = setTimeout(() => {
    if (S.connected || S.device !== d) return;
    S.manualDisc = true; clearTimeout(recT); abandonConn();
    setStatus("Desconnectat"); toast(d.name + " no respon: és fora d'abast o connectat a un altre aparell.", true, 6000);
  }, 15000);
}
async function newNode() {
  $("modal").hidden = true;
  try {
    setStatus("Buscant…");
    const conn = await WebBleConnection.open();
    if (!conn) { setStatus("Desconnectat"); return; }
    S.device = conn.bleDevice; S.manualDisc = false;
    wire(conn);
  } catch (e) {
    setStatus("Desconnectat");
    if (e && e.name !== "NotFoundError") toast("No s'ha pogut connectar: " + (e.message || e), true);
  }
}
function chooseNode(list, known, unsure, held = []) {
  const last = localStorage.getItem("mcb_devname");
  const box = modal("📻 Connecta a un node", `
    ${list.length ? `<p class="dim small">${unsure ? "Nodes que ja coneixes (no puc saber quins són a l'abast):" : "Nodes coneguts a l'abast i lliures:"}</p>
      <div class="btns col">${list.map((d, i) => `<button data-n="${i}">📻 ${esc(d.name)}${d.name === last ? ` <span class="dim">· l'últim</span>` : ""}</button>`).join("")}</div>`
    : held.length ? "" : `<p>No trobo cap dels teus ${known.length} node${known.length > 1 ? "s" : ""} coneguts a l'abast i lliures.</p>
      <p class="dim small">Pot ser que estigui apagat, massa lluny o connectat a un altre mòbil o PC.</p>`}
    ${held.length ? `<p class="small">Ara els té un altre aparell teu:</p><div class="btns col">${held.map((a, i) => `<button data-h="${i}">📲 «${esc(a.node)}» el té ${esc(a.nom)} · Demana-li</button><button data-hf="${i}" class="dim">🔌 Prova de connectar-hi igualment</button>`).join("")}</div>` : ""}
    <div class="btns">${list.length ? "" : `<button id="cn-retry">↻ Torna a buscar</button>`}<button id="cn-new">🔍 Cercar node nou</button></div>`);
  box.querySelectorAll("[data-h]").forEach((b) => (b.onclick = () => askNode(held[+b.dataset.h])));
  box.querySelectorAll("[data-hf]").forEach((b) => (b.onclick = () => { const d = known.find((x) => x.name === held[+b.dataset.hf].node); if (d) connectTo(d); }));
  box.querySelectorAll("[data-n]").forEach((b) => (b.onclick = () => connectTo(list[+b.dataset.n])));
  if ($("cn-retry")) $("cn-retry").onclick = () => { $("modal").hidden = true; connect(); };
  $("cn-new").onclick = () => newNode();
}

// abandona l'intent de connexió en curs: gatt.disconnect() també cancel·la un connect() pendent.
// Sense això, cada reintent deixava un connect() penjat que, si acabava tard, tenia el node agafat
// (el node deixa d'anunciar-se i ni el PC, ni el mòbil, ni l'app oficial el troben fins que es tanca el Chrome)
// un connect() cancel·lat rebutja la promesa dins la llibreria: no és cap error
addEventListener("unhandledrejection", (e) => { if (/cancel|abort|GATT|disconnect|NetworkError/i.test(String(e.reason?.message || e.reason))) e.preventDefault(); });
function abandonConn() { S.conn = null; try { S.device?.gatt?.disconnect(); } catch (e) {} }
function cancelConnect() {
  S.manualDisc = true; clearTimeout(recT); recT = null; clearTimeout(S._ct);
  abandonConn(); S.connected = false; setStatus("Desconnectat"); render(); toast("Connexió aturada");
}
function wire(conn) {
  S.conn = conn;

  // cua d'escriptures: el BLE no admet dues operacions GATT alhora
  const rawWrite = conn.write.bind(conn);
  let q = Promise.resolve();
  conn.write = (bytes) => (q = q.then(() => rawWrite(bytes)).catch(() => {}));

  // el trace el llegim nosaltres (la llibreria nomes entén hashes d'1 byte)
  conn.onTraceDataPush = () => {};
  conn.on("rx", (f) => {
    if (f[0] === C.PushCodes.TraceData) onTraceFrame(f);
    else if (f[0] === 0x8F && f.length >= 33) onContactDeleted(f.slice(1, 33));   // el node ha reciclat un contacte (llista plena)
    else if (f[0] === 0x90) onContactsFull();
  });

  conn.on("connected", async () => {
    S.connAt = Date.now();
    if (S.conn !== conn) return;
    clearTimeout(S._ct);   // el temps d'espera de connectTo ja no toca: si ara cau, ho porta autoReconnect
    S.connected = true; setStatus("Connectat");
    try {
      S.self = await conn.getSelfInfo(5000);
      try { await conn.syncDeviceTime(); } catch (e) {}
      await refreshAll();
      await drainMessages();
      try { localStorage.setItem("mcb_devname", S.device?.name || ""); } catch (e) {}
      presence(true); setTimeout(waitLoop, 500);
      recordBatt(true);
      setTimeout(() => autoSync("connect"), 2500);
      setTimeout(advCheck, 25000);   // després de sincronitzar, per saber si un altre aparell ja l'ha fet
      if (!S._restored) {   // en tornar d'un reinici (el Xiaomi tanca el Chrome), torna on eres
        S._restored = true;
        try {
          const u = JSON.parse(localStorage.getItem("mcb_ui") || "null");
          if (u?.view === "conv" && u.open) {
            const ok = u.open.kind === "ch" ? S.allCh?.some((x) => x.channelIdx === u.open.id) : S.contacts.some((x) => hex(x.publicKey, 6) === u.open.id);
            if (ok) { go("conv", u.open); return; }
          } else if (u?.view && u.view !== "conv") { go(u.view); return; }
        } catch (e) {}
      }
    } catch (e) { toast("Error en llegir el node", true); }
    render();
  });
  conn.on("disconnected", () => {
    if (S.conn !== conn) return;
    const was = S.connected;
    S.connected = false;
    if (!was) return;            // un intent que no ha arribat a connectar: el bucle ja té el seu temporitzador
    setStatus("Desconnectat"); render();
    if (S.manualDisc) return;
    toast("S'ha perdut la connexió. Reconnectant…", true);
    autoReconnect();
  });
  conn.on(C.PushCodes.MsgWaiting, () => drainMessages());
  conn.on(C.PushCodes.LogRxData, (r) => { if (S.conn === conn) onRxLog(r); });
  conn.on(C.PushCodes.SendConfirmed, (r) => onAck(r));
  let advT = null;
  const onAdvert = () => { clearTimeout(advT); advT = setTimeout(async () => { await refreshContacts(); render(); }, 2000); };
  conn.on(C.PushCodes.Advert, onAdvert);
  conn.on(C.PushCodes.NewAdvert, onAdvert);
}

// ---------------------------------------------------------------- llista de contactes plena (ZephtaCore/MeshCore 1.19)
function onContactDeleted(pk) {
  const h = hex(pk, 6), i = S.contacts.findIndex((c) => hex(c.publicKey, 6) === h);
  if (i >= 0) S.contacts.splice(i, 1);
  S.recycled = (S.recycled || 0) + 1;
  clearTimeout(S._recT); S._recT = setTimeout(render, 1500);
}
function onContactsFull() { if (S._fullWarned) return; S._fullWarned = true; toast("La llista de contactes del node és plena: els contactes nous substitueixen els més antics (els preferits es conserven).", false, 7000); }
{ const cl = console.log; console.log = (...a) => { if (typeof a[0] === "string" && /^unhandled frame: code=(143|144)$/.test(a[0])) return; cl(...a); }; }

let recT = null;
// intent automàtic com el del botó Connecta: primer escolta si el node s'anuncia (és lliure i a l'abast) i només llavors connecta.
// Connectar a cegues a un node que encara no s'anuncia (p. ex. just després de tancar la pestanya que el tenia) es queda penjat.
async function autoAttempt(d) {
  const seen = await scanKnown([d], 6000);            // null: el navegador no sap escoltar adverts
  if (S.connected || S.manualDisc) return false;
  if (seen && !seen.length) return false;             // no s'anuncia: ocupat o fora d'abast, no hi connectem
  abandonConn();
  try { wire(new WebBleConnection(d)); } catch (e) {}
  return true;
}
// només si la connexió ha caigut sola: reintents durant una finestra de temps (Node → 🧩 Altres), cada cop més espaiats
const REC_GAP = [1500, 4000, 10000, 20000, 30000, 45000, 60000];
function autoReconnect(n = 0) {
  clearTimeout(recT); recT = null;
  if (S.connected || S.manualDisc || !S.device) return;
  if (n === 0) S.dropAt = Date.now();
  const win = load("mcb_recwin", 10) * 60000;
  if (Date.now() - (S.dropAt || Date.now()) > win) { abandonConn(); setStatus("Desconnectat"); toast("No s'ha pogut reconnectar en " + load("mcb_recwin", 10) + " min. Toca Connecta quan vulguis.", true, 7000); return; }
  setStatus("Reconnectant… (" + (n + 1) + ")");
  recT = setTimeout(async () => {
    if (S.connected || S.manualDisc) return;
    const tried = await autoAttempt(S.device);         // mai dos intents alhora (autoAttempt abandona l'anterior)
    if (S.connected || S.manualDisc) return;
    recT = setTimeout(() => { if (!S.connected) autoReconnect(n + 1); }, tried ? 20000 : 500);
  }, REC_GAP[Math.min(n, REC_GAP.length - 1)]);
}
// en despertar el PC (hivernació/suspensió): comprova si la connexió encara respon i, si no, en fa una de nova
let lastTick = Date.now();
async function wakeCheck() {
  const gap = Date.now() - lastTick; lastTick = Date.now();
  if (gap < 60000 || S.manualDisc || !S.device) return;
  if (S.connected) {
    const alive = await Promise.race([S.conn.getBatteryVoltage().then(() => true).catch(() => false), new Promise((r) => setTimeout(() => r(false), 6000))]);
    if (alive) return;
    S.connected = false; abandonConn();
    toast("Connexió perduda en adormir-se el PC: reconnectant…", false, 5000);
  }
  if (!recT) autoReconnect(0); else S.dropAt = Date.now();
}

async function disconnect() {
  S.manualDisc = true; clearTimeout(recT); recT = null; autoSync("disc");
  try { await S.conn?.close(); } catch (e) {}
  try { S.device?.gatt?.disconnect(); } catch (e) {}
  S.connected = false; setStatus("Desconnectat"); render(); presence(false);
}

async function refreshContacts() {
  try { S.contacts = await S.conn.getContacts(); } catch (e) {}
}
async function refreshAll() {
  await refreshContacts();
  try { S.allCh = await S.conn.getChannels(); S.channels = S.allCh.filter((c) => c.name && c.name.trim()); } catch (e) {}
  await refreshBattery();
}
async function refreshBattery(force) {
  try { S.battMv = (await S.conn.getBatteryVoltage()).batteryMilliVolts; recordBatt(force); } catch (e) {}
}
// ---------------------------------------------------------------- historial de bateria (nomes mentre hi ha connexio)
const battIv = () => +(localStorage.getItem("mcb_batt_iv") || 120);   // minuts entre mesures
const selfKey = () => (S.self ? hex(S.self.publicKey, 6) : null);
// ---------------------------------------------------------------- advert automàtic (el companion no en fa sol)
const ADV_OPTS = { off: "No", f12: "Inundat cada 12 h", f24: "Inundat cada 24 h", z12: "Zero hop cada 12 h", z24: "Zero hop cada 24 h" };
const advMode = () => { const m = load("mcb_advauto", "f12"); return ADV_OPTS[m] ? m : "f12"; };
let advLast = load("mcb_advlast", {});   // {clau del node: ms de l'últim advert propi}, compartit entre aparells
async function sendAdvert(flood, auto) {
  await (flood ? S.conn.sendFloodAdvert() : S.conn.sendZeroHopAdvert());
  const k = selfKey(); if (k) { advLast[k] = Date.now(); save("mcb_advlast", advLast); syncSoon(); }
  toast((auto ? "📣 Advert automàtic enviat" : "Advert enviat") + (flood ? " (inundat)" : " (zero hop)"));
}
let advBusy = false;
async function advCheck() {
  const m = advMode(); if (m === "off" || !S.connected || !S.self || advBusy) return;
  if (S.connAt && Date.now() - S.connAt < 20000) return;   // deixa acabar la càrrega inicial
  const last = advLast[selfKey()] || 0, iv = (m.endsWith("24") ? 24 : 12) * 3600000;
  if (Date.now() - last < iv) return;
  advBusy = true;
  try { await sendAdvert(m[0] === "f", true); } catch (e) {} finally { advBusy = false; }
}
function recordBatt(force) {
  const k = selfKey(); if (!k || !S.battMv) return;
  const arr = (S.battH[k] ||= []), last = arr[arr.length - 1], t = now();
  if (last && t - last[0] < (force ? 600 : battIv() * 60 - 30)) return;
  arr.push([t, S.battMv]); if (arr.length > 5000) arr.splice(0, arr.length - 5000);
  S.battN[k] = S.self.name; save("mcb_batt", S.battH); save("mcb_batt_names", S.battN);
}
function mergeBatt(rH, rR, rN) {
  for (const [k, t] of Object.entries(rR || {})) if (t > (S.battR[k] || 0)) S.battR[k] = t;
  for (const [k, arr] of Object.entries(rH || {})) {
    const cur = (S.battH[k] ||= []), seen = new Set(cur.map((x) => x[0]));
    for (const x of arr || []) if (Array.isArray(x) && !seen.has(x[0])) { seen.add(x[0]); cur.push(x); }
  }
  for (const k of Object.keys(S.battH)) {
    const r = S.battR[k] || 0;
    S.battH[k] = S.battH[k].filter((x) => x[0] > r).sort((a, b) => a[0] - b[0]).slice(-5000);
  }
  Object.assign(S.battN, rN || {});
  save("mcb_batt", S.battH); save("mcb_batt_reset", S.battR); save("mcb_batt_names", S.battN);
}
function battChart(arr, days) {
  const W = 640, H = 220, L = 40, R = 10, T = 10, B = 30, t1 = now();
  let t0 = days ? t1 - days * 86400 : (arr[0]?.[0] || t1 - 86400);
  if (t1 - t0 < 3600) t0 = t1 - 3600;
  const pts = arr.filter((x) => x[0] >= t0);
  if (!pts.length) return `<p class="dim small">Cap mesura en aquest període.</p>`;
  const vmin = 3.0, vmax = 4.3;
  const X = (t) => L + ((t - t0) / (t1 - t0)) * (W - L - R), Y = (v) => T + (1 - (Math.min(vmax, Math.max(vmin, v)) - vmin) / (vmax - vmin)) * (H - T - B);
  let g = "";
  for (const v of [3.2, 3.4, 3.6, 3.8, 4.0, 4.2]) g += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" class="${v === 3.4 ? "low" : "grid"}"/><text x="${L - 4}" y="${Y(v) + 4}" text-anchor="end">${v.toFixed(1)}</text>`;
  const d0 = new Date(t0 * 1000); d0.setHours(24, 0, 0, 0);
  const span = (t1 - t0) / 86400, step = span > 20 ? 7 : span > 8 ? 2 : 1;
  for (let d = new Date(d0), i = 0; d.getTime() / 1000 < t1; d.setDate(d.getDate() + 1), i++) {
    const x = X(d.getTime() / 1000); g += `<line x1="${x}" x2="${x}" y1="${T}" y2="${H - B}" class="day"/>`;
    if (i % step === 0) g += `<text x="${x + 3}" y="${H - B + 16}">${d.getDate()}/${d.getMonth() + 1}</text>`;
  }
  const gap = Math.max(battIv() * 60 * 1.6, 3600);
  let path = "", prev = null, dots = "";
  for (const [t, mv] of pts) {
    const x = X(t).toFixed(1), y = Y(mv / 1000).toFixed(1);
    path += (prev == null || t - prev > gap ? "M" : "L") + x + " " + y; prev = t;
    const dt = new Date(t * 1000);
    dots += `<circle cx="${x}" cy="${y}" r="2.6"><title>${dt.getDate()}/${dt.getMonth() + 1} ${hhmm(t)} · ${(mv / 1000).toFixed(2)} V · ${pctTxt(mv / 1000)}</title></circle>`;
  }
  return `<svg class="bchart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${g}<path d="${path}"/>${dots}</svg>`;
}

function setStatus(t) { $("status").textContent = t; $("status").className = S.connected ? "on" : ""; updConnBtn(); }
// botó de dalt: mentre busca o connecta diu "Connectant…" en vermell i no es pot prémer (no talla la connexió a mig fer)
function updConnBtn() {
  const b = $("connbtn"); if (!b) return;
  const busy = !S.connected && /^(Buscant|Connectant|Reconnectant|Esperant)/.test($("status").textContent);
  b.classList.toggle("busy", busy); b.disabled = false; b.title = busy ? "Toca per aturar" : "";
  b.textContent = busy ? "Connectant… ✕" : S.connected ? "Desconnecta" : (S.device ? "Reconnecta" : "Connecta");
}

// ---------------------------------------------------------------- missatges
function pushMsg(key, m) {
  const arr = (S.msgs[key] ||= []);
  if (!m.me) {
    const dup = arr.slice(-30).find((x) => !x.me && x.t === m.t && x.text === m.text && x.from === m.from);
    if (dup) { dup.n = (dup.n || 1) + 1; if (m.snr != null && (dup.snr == null || m.snr > dup.snr)) dup.snr = m.snr; persist(); return arr.indexOf(dup); }
  }
  m.rt = now();
  if (!m.me) m.q = S.connAt && Date.now() - S.connAt < 30000 ? 1 : 0;   // 1: recollit en connectar (el node el tenia guardat) · 0: en directe
  arr.push(m);
  if (S.open && keyOf(S.open) === key) S.stick = true;
  if (S.msgs[key].length > 1000) S.msgs[key].splice(0, S.msgs[key].length - 1000);
  const isOpen = (S.open && keyOf(S.open) === key && S.view === "conv") || (splitOn() && keyOf(S.split) === key);
  if (!m.me && !isOpen) S.unread[key] = (S.unread[key] || 0) + 1;
  persist(); syncSoon();
  return S.msgs[key].length - 1;
}
const offFav = (c) => !!(c && (c.flags & 1));   // estrella marcada a l'app oficial (bit 0 de flags)
const contactByKey6 = (h6) => S.contacts.find((x) => hex(x.publicKey, 6) === h6);
const isPin = (pk) => S.pins.includes(pk) || (pk.startsWith("dm:") && offFav(contactByKey6(pk.slice(3))));
const togglePin = (pk) => { S.pins = isPin(pk) ? S.pins.filter((x) => x !== pk) : [...S.pins, pk]; save("mcb_pins", S.pins); render(); };
const lastAct = (k) => { const a = S.msgs[k]; if (!a || !a.length) return 0; const x = a[a.length - 1]; return x.rt || x.t || 0; };
const keyOf = (o) => (o.kind === "ch" ? "ch:" + o.id : o.kind === "cons" ? "cons:" + o.id : "dm:" + o.id);

// ---------------------------------------------------------------- consola d'administració remota (CLI per ràdio)
const CONS = { k: null, c: null, log: {}, hist: load("mcb_cons_hist", []), hi: -1, logged: {}, wait: null, miss: {} };
function consLine(k, cls, txt) {
  (CONS.log[k] = CONS.log[k] || []).push({ cls, txt, t: now() });
  if (CONS.log[k].length > 400) CONS.log[k].splice(0, 100);
  if (CONS.k === k) consPaint();
}
function consPaint() {
  const o = $("consout"); if (!o) return;
  o.innerHTML = (CONS.log[CONS.k] || []).map((l) => l.cls === "relog"
    ? `<div class="cl"><button class="qb" data-relog>🔑 Torna a entrar</button> <span class="dimc">no respon: potser s'ha reiniciat i ha oblidat la sessió d'admin</span></div>`
    : `<div class="cl ${l.cls}"><span class="ct">${hhmm(l.t)}</span>${esc(l.txt)}</div>`).join("") +
    (CONS.wait ? `<div class="cl dimc">… esperant resposta</div>` : "");
  o.scrollTop = o.scrollHeight;
  o.querySelectorAll("[data-relog]").forEach((b) => (b.onclick = () => {
    const k = CONS.k; CONS.logged[k] = false; CONS.miss[k] = 0; CONS.log[k] = (CONS.log[k] || []).filter((x) => x.cls !== "relog");
    if (CONS.c) openConsole(CONS.c);
  }));
}
// PC (pantalla ampla): la consola s'obre a la meitat dreta i es pot llegir l'esquerra mentre s'hi treballa
const consInPane = () => splitOn() && S.split?.kind === "cons";
const consVisible = () => consInPane() || (!$("modal").hidden && !!$("modal").querySelector(".consbox"));
function consBox(c, k, virt) {
  if (!WIDE.matches) {
    const box = modal("🖥 " + (virt ? "El meu node · " : "") + c.advName, "");
    $("modal").querySelector(".box").classList.add("consbox");
    return box;
  }
  $("modal").hidden = true;
  if (S.pickRight) endPick(true);
  const o = { kind: "cons", id: k };
  if (S.split && keyOf(S.split) !== keyOf(o)) S.prevSplit = S.split;
  S.split = o; save("mcb_split", null);
  const l = $("p2list"); l.classList.add("cons"); l.dataset.cons = k; l.innerHTML = "";
  renderPane2(true);
  return l;
}
function closeConsPane() { const p = S.prevSplit; S.split = p && p.kind !== "cons" ? p : null; S.prevSplit = null; save("mcb_split", S.split); render(); }
function consRunOff() { CONS.runEl?.classList.remove("run"); CONS.runEl = null; }
function consoleRecv(k, text, snr) {
  clearTimeout(CONS.wait); CONS.wait = null; CONS.miss[k] = 0; consRunOff();
  consLine(k, "rx", addPct(String(text || "")) + (snr != null ? `   [SNR ${snr} dB]` : ""));
  if (CONS.k !== k) toast("Resposta de consola de " + (contactByPrefix(hexToBytes(k))?.advName || k));
}
function hexToBytes(h) { const a = new Uint8Array(h.length / 2); for (let i = 0; i < a.length; i++) a[i] = parseInt(h.substr(i * 2, 2), 16); return a; }
function findVirtual() {
  const st = load("mcb_selfcon", null), nm = S.self?.name || "";
  const chats = S.contacts.filter((c) => c.type === C.AdvType.Chat);
  return (st && chats.find((c) => hex(c.publicKey) === st)) ||
    chats.find((c) => nm && c.advName === "v" + nm) ||
    chats.find((c) => nm && c.advName.startsWith("v") && c.advName.slice(1).trim() === nm.trim()) || null;
}
const isVirtual = (c) => !!c && !!findVirtual() && hex(findVirtual().publicKey) === hex(c.publicKey);
// ---------------------------------------------------------------- 🧰 Avançat: dreceres d'ordres ZephtaCore (manual: docs/CLI_commands.md)
const ZTC_MAN = "https://github.com/xejarque/ZephtaCore/blob/master/docs/CLI_commands.md";
// [text, ordre]: "|" separa ordres seguides; una ordre acabada en espai s'escriu a la línia per completar-la, no s'envia
function advGroups(virt) {
  return virt ? [
    ["ℹ️ Sistema", [["zc.info", "zc.info"], ["zc.stats", "zc.stats"], ["power", "power"], ["ver", "ver"], ["clock", "clock"], ["🔄 reboot", "reboot"]]],
    ["📻 Ràdio", [["CAD", "get cad.stats"], ["LBT", "get lbt.stats"], ["TX stalls", "zc.tx.stalls"], ["txdelay", "get txdelay"]]],
    ["👥 Veïns", [["MeshCore", "mc.neighbors"], ["MeshCore recents", "mc.neighbors recent"], ["Meshtastic", "mt.neighbors"]]],
    ["🟢 Meshtastic", [["mt.stats", "mt.stats"], ["canals", "mt.channel"], ["trace…", "mt.trace "]]],
    ["⚙️ Ajustos", [["hora pantalla +1", "set tz.offset 1"], ["calibra bateria…", "set adc.multiplier target "], ["avís bateria…", "set v.batteryalert "], ["autoapagat…", "zc.autoshutdown "], ["estalvi energia", "powersaving"], ["🔙 surt d'off-grid", "set repeat off"]]],
    ["📣 Adverts", [["inundat", "advert"], ["zero hop", "advert.zerohop"]]],
  ] : [
    ["ℹ️ Sistema", [["zc.info", "zc.info"], ["zc.stats", "zc.stats"], ["power", "power"], ["ver", "ver"], ["clock", "clock"], ["bateria baixa", "get lowbatt"], ["🔄 reboot", "reboot"]]],
    ["📻 Ràdio", [["CAD", "get cad.stats"], ["LBT", "get lbt.stats"], ["TX stalls", "zc.tx.stalls"], ["txdelay", "get txdelay"], ["dc.restarts", "get dc.restarts"]]],
    ["👥 Veïns", [["MeshCore", "mc.neighbors"], ["recents", "mc.neighbors recent"], ["Meshtastic", "mt.neighbors"], ["salts", "mc.hopstats"], ["relays", "mc.relays"]]],
    ["🧹 Filtres", [["filter", "filter"], ["morts", "filter dead"], ["top", "filter top"], ["fw.stats", "mc.fw.stats"]]],
    ["🟢 Meshtastic", [["mt.stats", "mt.stats"], ["relay", "mt.relay"], ["zerohop", "mt.zerohop"]]],
    ["📣 Adverts", [["inundat", "advert"], ["zero hop", "advert.zerohop"], ["intervals", "get flood.advert.interval|get advert.interval"]]],
  ];
}
// [text, ordre, què fa, es pot desfer?, només node propi]
const DANGER = [
  ["⏻ Apaga el node", "poweroff", "Apaga el node del tot. No es pot tornar a encendre a distància: cal prémer el botó o treure i tornar a posar l'alimentació.", "No a distància", 0],
  ["🏕 Mode off-grid", "set repeat on", "Passa el node a la freqüència off-grid (869,495 MHz) i el fa repetir com un repetidor petit. Deixes de sentir la xarxa normal.", "Sí: «set repeat off» (també a ⚙️ Ajustos)", 1],
  ["📻 Canvia la ràdio…", "set radio ", "Canvia freqüència, ample de banda, SF i CR (format: 869.618,62.5,7,6). Cal reiniciar. Amb valors equivocats el node queda fora de la xarxa.", "Només si encara el pots manar (USB o app)", 0],
  ["💾 Mode flash (DFU)", "start dfu", "Reinicia el node en mode de descàrrega per gravar firmware. Queda mut fins que el gravis o el reiniciïs amb el botó.", "Cal accés físic", 0],
  ["🔑 Mostra la clau privada", "get prv.key", "Mostra la clau privada del node (128 xifres hex). Amb aquesta clau qualsevol pot fer-se passar pel teu node: no la comparteixis mai ni la enviïs per cap canal. Desa-la en un lloc segur.", "—", 1],
  ["🔑 Canvia la clau privada…", "set prv.key ", "Substitueix la identitat del node per una altra clau (128 xifres hex). Els teus contactes el veuran com un node diferent si no és la mateixa clau d'abans.", "Només si tens la clau antiga desada", 1],
  ["🧨 Esborra-ho tot (fàbrica)", "erase", "Esborra identitat, contactes, canals i ajustos, i reinicia. El node torna com nou, amb una identitat nova.", "No", 1],
];
function openConsole(c) {
  const k = hex(c.publicKey, 6); CONS.k = k; CONS.c = c;
  const virt = isVirtual(c);
  if (virt) CONS.logged[k] = true;   // el node propi no demana login
  const box = consBox(c, k, virt);
  if (!CONS.logged[k]) {
    box.innerHTML = `<p class="dim small">Login d'administrador per ràdio. La contrasenya no es desa.</p>
      <input id="conspw" type="password" class="search" placeholder="Contrasenya d'admin" autocomplete="off" autocapitalize="none" autocorrect="off">
      <div style="display:flex;gap:8px"><button id="conslog">Entra</button><button id="consguest">Sense contrasenya</button></div>
      <p id="consst" class="dim small"></p>`;
    const go_ = async (pw) => {
      $("consst").textContent = "Enviant login…";
      try {
        await S.conn.login(c.publicKey, pw, 4000);
        CONS.logged[k] = true; consLine(k, "sys", "Login correcte a " + c.advName);
        openConsole(c);
      } catch (e) { $("consst").textContent = "Sense resposta: contrasenya incorrecta o enllaç dolent. Torna-ho a provar."; }
    };
    $("conslog").onclick = () => go_($("conspw").value);
    $("consguest").onclick = () => go_("");
    $("conspw").onkeydown = (e) => { if (e.key === "Enter") go_($("conspw").value); };
    if (!IS_TOUCH) $("conspw").focus();
    return;
  }
  const isRep = c.type === C.AdvType.Repeater, expert = load("mcb_expert", false);
  const QB = virt ? [["ℹ️ Info", "zc.info"], ["📊 Stats", "zc.stats"], ["📡 MT stats", "mt.stats"], ["📻 MT canals", "mt.channel"], ["🕐 Rellotge", "clock"], ["❓ help", "help"], ["help mc", "help mc"], ["help mt", "help mt"], ["help zc", "help zc"]]
           : isRep ? [["📏 Límits", "get flood.max|get loop.detect|help mc.ping"], ["📋 Paràmetres", "get name|get radio|get tx|get af|get txdelay|get direct.txdelay|get rxdelay|get flood.max|get loop.detect|get repeat|get advert.interval|get flood.advert.interval|get lat|get lon"], ["ℹ️ Info", "zc.info"], ["📊 Stats", "zc.stats"], ["📡 MT stats", "mt.stats"], ["👥 Veïns", "mc.neighbors"], ["🕐 Rellotge", "clock"], ["📣 Advert", "advert"], ["❓ help", "help"], ["help mc", "help mc"], ["help mt", "help mt"], ["help zc", "help zc"]]
                   : [["🕐 Rellotge", "clock"], ["❓ help", "help"]];
  const ph = "/ping" + hex(c.publicKey, 2);
  const XB = isRep ? [["flood.max 14", "set flood.max 14"],
    ["loop.detect minimal", "set loop.detect minimal"], ["loop.detect moderate", "set loop.detect moderate"], ["loop.detect off", "set loop.detect off"],
    ["ping → " + ph, "mc.ping.trigger " + ph], ["ping → /ping", "mc.ping.trigger /ping"],
    ["🕐 Sincronitza rellotge", "clock sync"], ["👥 Sala ON", "mc.room.enable on"], ["🚫 Sala OFF", "mc.room.enable off"], ["🔄 Reinicia el node", "reboot"]] : [["🕐 Sincronitza rellotge", "clock sync"], ["🔄 Reinicia el node", "reboot"]];
  box.innerHTML = `<div class="qbtns">${QB.map(([t, cmd]) => `<button class="qb" data-cmd="${esc(cmd)}" title="${esc(cmd)}">${esc(t)}</button>`).join("")}
      <button class="qb ${load("mcb_advcons", false) ? "on" : ""}" id="advtog" title="Dreceres d'ordres del ZephtaCore">🧰 Avançat</button>
      ${virt ? "" : `<label class="xp"><input type="checkbox" id="xpchk" ${expert ? "checked" : ""}> Mode expert</label>`}</div>
    ${load("mcb_advcons", false) ? `<div class="advp">${advGroups(virt).map(([g, l]) => `<div class="advg"><span class="advt">${g}</span>${l.map(([t, cmd]) => `<button class="qb" ${cmd.endsWith(" ") ? `data-fill="${esc(cmd)}"` : `data-cmd="${esc(cmd)}"`} title="${esc(cmd.trim())}">${esc(t)}</button>`).join("")}</div>`).join("")}
      <div class="advg"><button class="qb warn" id="dangtog">⚠️ Perill</button><a class="lnk small" href="${ZTC_MAN}" target="_blank" rel="noopener">📖 Manual d'ordres</a></div>
      ${CONS.danger === k ? `<div class="advg dang"><span class="advt">⚠️</span>${DANGER.filter((d) => virt || !d[4]).map((d, i) => `<button class="qb warn" data-dang="${DANGER.indexOf(d)}" title="${esc(d[1].trim())}">${esc(d[0])}</button>`).join("")}</div>` : ""}</div>` : ""}
    ${expert && !virt ? `<div class="qbtns xpb">${XB.map(([t, cmd]) => `<button class="qb warn" data-xcmd="${esc(cmd)}" title="${esc(cmd)}">${esc(t)}</button>`).join("")}</div>` : ""}
    <div id="consout" class="consout"></div>
    <div class="consin"><span>&gt;</span><input id="conscmd" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="comanda (p. ex. zc.info, help mc.room)"></div>
    <p class="dim small">↑/↓ historial · Esc tanca · ${virt ? "el teu node respon a l'instant, sense passar per l'aire" : "cada comanda va per ràdio i triga uns segons"}</p>`;
  consPaint();
  const inp = $("conscmd"); if (!IS_TOUCH) inp.focus();
  const send = async (cmd) => {
    if (CONS.hist[CONS.hist.length - 1] !== cmd) { CONS.hist.push(cmd); if (CONS.hist.length > 100) CONS.hist.shift(); save("mcb_cons_hist", CONS.hist); }
    if (cmd === "clear" || cmd === "cls") { CONS.log[k] = []; consPaint(); return; }
    consLine(k, "tx", "> " + cmd);
    try {
      await S.conn.sendTextMessage(c.publicKey, cmd, virt ? 0 : 1);
      clearTimeout(CONS.wait);
      CONS.wait = setTimeout(() => {
        CONS.wait = null; consRunOff(); consLine(k, "err", "(sense resposta en 20 s; potser no ha arribat, torna-ho a provar)");
        CONS.miss[k] = (CONS.miss[k] || 0) + 1;
        if (!virt && CONS.miss[k] >= 2 && !(CONS.log[k] || []).some((x) => x.cls === "relog")) consLine(k, "relog", "");
      }, 20000);
      consPaint();
    } catch (x) { consLine(k, "err", "Error enviant la comanda"); }
  };
  const sendSeq = (seq) => { const l = seq.split("|"); l.forEach((cmd, i) => setTimeout(() => send(cmd), i * (l.length > 4 ? 2500 : 3000))); };
  box.querySelectorAll("[data-cmd]").forEach((b) => (b.onclick = () => { consRunOff(); b.classList.add("run"); CONS.runEl = b; sendSeq(b.dataset.cmd); inp.focus(); }));
  box.querySelectorAll("[data-xcmd]").forEach((b) => (b.onclick = () => {
    if (!confirm("Mode expert: enviar «" + b.dataset.xcmd + "» a " + c.advName + "?")) return;
    sendSeq(b.dataset.xcmd); inp.focus();
  }));
  if ($("xpchk")) $("xpchk").onchange = (e) => { save("mcb_expert", e.target.checked); openConsole(c); };
  $("advtog").onclick = () => { save("mcb_advcons", !load("mcb_advcons", false)); CONS.danger = null; openConsole(c); };
  box.querySelectorAll("[data-fill]").forEach((b) => (b.onclick = () => { inp.value = b.dataset.fill; inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }));
  if ($("dangtog")) $("dangtog").onclick = () => {
    if (CONS.danger === k) { CONS.danger = null; openConsole(c); return; }
    if (!confirm("⚠️ Estàs accedint a ordres que podrien inutilitzar el teu node.\n⚠️ Estás accediendo a órdenes que podrían inutilizar tu nodo.\n\nCada ordre et demanarà una altra confirmació. Continuar?")) return;
    CONS.danger = k; openConsole(c);
  };
  box.querySelectorAll("[data-dang]").forEach((b) => (b.onclick = () => {
    const [t, cmd, what, undo] = DANGER[+b.dataset.dang];
    if (!confirm(`${t}\n\n${what}\n\nEs pot desfer: ${undo}\n\n${cmd.endsWith(" ") ? "S'escriurà «" + cmd.trim() + "» a la línia perquè el completis." : "S'enviarà «" + cmd + "» a " + c.advName + "."} Segur?`)) return;
    if (cmd.endsWith(" ")) { inp.value = cmd; inp.focus(); } else { send(cmd); }
  }));
  inp.onkeydown = async (e) => {
    if (e.key === "ArrowUp") { e.preventDefault(); if (CONS.hist.length) { CONS.hi = Math.min(CONS.hi + 1, CONS.hist.length - 1); inp.value = CONS.hist[CONS.hist.length - 1 - CONS.hi]; } }
    else if (e.key === "ArrowDown") { e.preventDefault(); CONS.hi = Math.max(CONS.hi - 1, -1); inp.value = CONS.hi < 0 ? "" : CONS.hist[CONS.hist.length - 1 - CONS.hi]; }
    else if (e.key === "Escape") { if (consInPane()) closeConsPane(); else $("modal").hidden = true; }
    else if (e.key === "Enter") {
      const cmd = inp.value.trim(); if (!cmd) return;
      inp.value = ""; CONS.hi = -1;
      send(cmd);
    }
  };
}

// ---------------------------------------------------------------- telemetria (Cayenne LPP) i % de bateria
function pctTxt(v) { return v >= 4.25 ? "100 %, USB/carregant" : battPct(v) + " %"; }
function addPct(t) { return t.replace(/(\d{4})\s*mV/gi, (m0, mv) => { const v = +mv / 1000; return v > 2.5 && v < 5 ? `${m0} (≈${pctTxt(v)})` : m0; }); }
function decodeLPP(b) {
  const out = []; let i = 0;
  const u = (n) => { let v = 0; for (let j = 0; j < n; j++) v = v * 256 + b[i + j]; return v; };
  const sg = (n) => { let v = u(n); const lim = 2 ** (8 * n - 1); return v >= lim ? v - 2 * lim : v; };
  const T = { 0: ["Entrada digital", 1, (x) => u(1)], 1: ["Sortida digital", 1, () => u(1)], 2: ["Entrada analògica", 2, () => sg(2) / 100], 3: ["Sortida analògica", 2, () => sg(2) / 100],
    101: ["Il·luminació", 2, () => u(2) + " lx"], 102: ["Presència", 1, () => u(1)], 103: ["Temperatura", 2, () => (sg(2) / 10).toFixed(1) + " °C"], 104: ["Humitat", 1, () => (u(1) / 2) + " %"],
    115: ["Pressió", 2, () => (u(2) / 10).toFixed(1) + " hPa"], 116: ["Tensió", 2, () => { const v = u(2) / 100; return v.toFixed(2) + " V" + (v > 2.5 && v < 5 ? ` (≈${pctTxt(v)})` : ""); }],
    117: ["Corrent", 2, () => (u(2) / 1000).toFixed(3) + " A"], 120: ["Percentatge", 1, () => u(1) + " %"], 121: ["Altitud", 2, () => sg(2) + " m"], 128: ["Potència", 2, () => u(2) + " W"],
    136: ["GPS", 9, () => { const la = sg(3) / 10000; i += 3; const lo = sg(3) / 10000; i += 3; const al = sg(3) / 100; i -= 6; return `${la}, ${lo} · ${al} m`; }], 142: ["Interruptor", 1, () => (u(1) ? "ON" : "OFF")] };
  while (i + 2 <= b.length) {
    const ch = b[i], ty = b[i + 1]; i += 2;
    const d = T[ty]; if (!d || i + d[1] > b.length) { out.push(["(dada desconeguda, tipus " + ty + ")", ""]); break; }
    out.push([d[0] + (ch > 1 ? ` (canal ${ch})` : ""), d[2]()]); i += d[1];
  }
  return out;
}
async function showTelemetry(c) {
  const box = modal("📈 Telemetria · " + c.advName, `<p class="dim">Demanant telemetria per ràdio…</p>`);
  try {
    const r = await S.conn.getTelemetry(c.publicKey, 4000);
    const rows = decodeLPP(Array.from(r.lppSensorData || []));
    box.innerHTML = rows.length ? `<div class="card">${rows.map(([k, v]) => `<div class="kv"><span>${esc(k)}</span><b>${esc(String(v))}</b></div>`).join("")}</div>` +
      `<p class="dim small">Rebut a les ${hhmm(now())}. El % de bateria és aproximat (cel·la Li-ion de 3,7 V).</p>` : `<p class="dim">Ha respost, però sense dades de sensors.</p>`;
  } catch (e) {
    box.innerHTML = `<p class="bad">Sense resposta.</p><p class="dim small">Pot ser l'enllaç, o que aquest node no et doni permís de telemetria. En un repetidor, prova primer d'entrar a la consola (login) i torna-ho a demanar.</p>`;
  }
}

// ---------------------------------------------------------------- exportar / importar configuració
function exportCfg() {
  const data = { app: "MCbutxaca", version: VERSION, date: new Date().toISOString(), keys: {} };
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith("mcb_") && k !== "mcb_imgbb") data.keys[k] = localStorage.getItem(k); }
  const blob = new Blob([JSON.stringify(data)], { type: "application/json" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
  a.download = "mcbutxaca-config-" + new Date().toISOString().slice(0, 10) + ".json"; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast("Configuració exportada");
}
function msgKey(m) { return (m.me ? "1" : "0") + "|" + m.t + "|" + (m.from || "") + "|" + (m.text || ""); }
function mergeMsgs(dst, src) {
  let added = 0;
  for (const [k, arr] of Object.entries(src || {})) {
    if (!Array.isArray(arr)) continue;
    const cur = dst[k] || (dst[k] = []);
    const seen = new Set(cur.map(msgKey));
    for (const m of arr) { const mk = msgKey(m); if (!seen.has(mk)) { seen.add(mk); cur.push(m); added++; } }
    cur.sort((a, b) => tShow(a) - tShow(b));
    if (cur.length > 1000) cur.splice(0, cur.length - 1000);
  }
  return added;
}
function importCfg() {
  const inp = document.createElement("input"); inp.type = "file"; inp.accept = ".json,application/json";
  inp.onchange = async () => {
    let data;
    try { data = JSON.parse(await inp.files[0].text()); if (data.app !== "MCbutxaca" || !(data.keys || data.msgs)) throw 0; }
    catch (e) { toast("Aquest fitxer no és una configuració del MCbutxaca", true); return; }
    if (!data.keys) {   // copia del mcsync (dades.json)
      if (!confirm("Afegir aquesta còpia del mcsync?\nEls missatges s'AFEGEIXEN als d'aquest dispositiu (sense duplicats). No s'esborra res.")) return;
      const added = syncMerge(data); render(); toast(`Importat: ${added} missatges nous afegits`); return;
    }
    if (!confirm(`Afegir la còpia del ${String(data.date).slice(0, 10)} (v${data.version})?\nEls missatges s'AFEGEIXEN als d'aquest dispositiu (sense duplicats). No s'esborra res.`)) return;
    const K = data.keys, J = (k, d) => { try { return JSON.parse(K[k]) ?? d; } catch (e) { return d; } };
    const added = mergeMsgs(S.msgs, J("mcb_msgs", {}));
    S.pins = [...new Set([...S.pins, ...J("mcb_pins", [])])];
    S.favs = [...new Set([...S.favs, ...J("mcb_favs", [])])];
    const hist = [...new Set([...load("mcb_cons_hist", []), ...J("mcb_cons_hist", [])])].slice(-50);
    save("mcb_pins", S.pins); save("mcb_favs", S.favs); save("mcb_cons_hist", hist);
    if (K.mcb_expert != null && load("mcb_expert", null) == null) localStorage.setItem("mcb_expert", K.mcb_expert);
    persist(); render();
    toast(`Importat: ${added} missatges nous afegits`);
  };
  inp.click();
}

// ---------------------------------------------------------------- sincronitzacio amb el PC (mcsync.py, xarxa local)
// El PC guarda una copia; cada aparell baixa, fusiona sense duplicats i torna a pujar. Sense internet: WiFi o punt d'acces.
const SYNC = { busy: false, status: "", etag: null, lastBody: null };
const syncCfg = () => load("mcb_sync", null);
const lwwT = (k) => +localStorage.getItem(k + "_t") || 0;
const tas = (u) => (/^https?:\/\/(127\.|localhost|\[::1\])/i.test(u) ? "loopback" : "local");
async function sfetch(u, opt = {}, ms = 4000) {
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), ms);
  try { return await fetch(u, { ...opt, signal: ac.signal, cache: "no-store", targetAddressSpace: tas(u) }); } finally { clearTimeout(t); }
}
function takeSyncHash() {
  const m = location.hash.match(/[#&]sync=([A-Za-z0-9_\-]+)/); if (!m) return;
  try {
    const j = JSON.parse(decodeURIComponent(escape(atob(m[1].replace(/-/g, "+").replace(/_/g, "/")))));
    if (!j.t || !Array.isArray(j.u) || !j.u.length) throw 0;
    const old = syncCfg();
    const urls = [...new Set([...j.u, ...(old && old.token === j.t ? old.urls : [])])].slice(0, 12);
    save("mcb_sync", { urls, token: j.t, host: j.h || "PC", last: null });
    if (!old || old.token !== j.t) localStorage.removeItem("mcb_sync_ok");
    setTimeout(() => toast("🔗 Emparellat amb " + (j.h || "el PC") + ". Ves a Node → ☁️ Sincronitza ara"), 600);
  } catch (e) { setTimeout(() => toast("Codi d'emparellament no vàlid", true), 600); }
  history.replaceState(null, "", location.pathname + location.search);
}
function findServer(cfg) {
  const order = [...new Set([cfg.last, ...cfg.urls].filter(Boolean))];
  return new Promise((res) => {
    let left = order.length, done = false; if (!left) return res(null);
    order.forEach((u) => sfetch(u + "/ping", {}, 3000).then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (!done && j && j.app === "mcsync") { done = true; res(u); } }).catch(() => {})
      .finally(() => { if (--left === 0 && !done) res(null); }));
  });
}
function syncBlob() {
  return { app: "MCbutxaca", v: 1, msgs: S.msgs, pins: S.pins, pinsT: lwwT("mcb_pins"), favs: S.favs, favsT: lwwT("mcb_favs"),
    hist: CONS.hist, histT: lwwT("mcb_cons_hist"), batt: S.battH, battR: S.battR, battN: S.battN,
    advA: advMode(), advAT: lwwT("mcb_advauto"), advL: advLast };
}
function syncMerge(r) {
  const added = mergeMsgs(S.msgs, r.msgs || {});
  const take = (k, arr, t, set) => { if ((t || 0) > lwwT(k) && Array.isArray(arr)) { set(arr); localStorage.setItem(k, JSON.stringify(arr)); localStorage.setItem(k + "_t", String(t)); } };
  take("mcb_pins", r.pins, r.pinsT, (a) => (S.pins = a));
  take("mcb_favs", r.favs, r.favsT, (a) => (S.favs = a));
  take("mcb_cons_hist", r.hist, r.histT, (a) => { CONS.hist.length = 0; CONS.hist.push(...a); });
  mergeBatt(r.batt, r.battR, r.battN);
  if (r.advA && ADV_OPTS[r.advA] && (r.advAT || 0) > lwwT("mcb_advauto")) { localStorage.setItem("mcb_advauto", JSON.stringify(r.advA)); localStorage.setItem("mcb_advauto_t", String(r.advAT)); }
  if (r.advL && typeof r.advL === "object") { let ch = 0; for (const [k, t] of Object.entries(r.advL)) if (+t > (advLast[k] || 0)) { advLast[k] = +t; ch = 1; } if (ch) save("mcb_advlast", advLast); }
  persist();
  return added;
}
function setSyncSt(t) { SYNC.status = t; const el = $("syncst"); if (el) el.textContent = syncStTxt(); }
function syncStTxt() {
  if (SYNC.status) return SYNC.status;
  const l = load("mcb_sync_last", null);
  return l ? `✅ ${hhmm(Math.floor(l.t / 1000))} · ${l.u.replace(/^https?:\/\//, "")}` : "Encara no s'ha sincronitzat";
}
async function doSync(why) {
  const cfg = syncCfg(); if (!cfg || SYNC.busy) return;
  SYNC.busy = true; const manual = why === "manual";
  if (manual) setSyncSt("⏳ Buscant el PC…");
  try {
    const u = await findServer(cfg);
    if (!u) { setSyncSt("📴 No es troba el PC"); if (manual) toast("No trobo el PC: el mcsync està engegat i esteu a la mateixa xarxa?", true); return; }
    if (cfg.last !== u) { cfg.last = u; save("mcb_sync", cfg); }
    const H = { "X-Token": cfg.token };
    for (let i = 0; i < 4; i++) {
      const mine = JSON.stringify(syncBlob());
      const g = await sfetch(u + "/dades", { headers: mine === SYNC.lastBody && SYNC.etag ? { ...H, "If-None-Match": SYNC.etag } : H }, 10000);
      if (g.status === 401) throw new Error("clau");
      if (g.status === 304) { syncDone(u, 0, manual); return; }
      if (!g.ok) throw new Error("HTTP " + g.status);
      const etag = g.headers.get("ETag") || "0", txt = await g.text();
      let remote = {}; try { remote = JSON.parse(txt) || {}; } catch (e) {}
      const added = syncMerge(remote);
      const body = JSON.stringify(syncBlob());
      if (body === txt) { SYNC.etag = etag; SYNC.lastBody = body; syncDone(u, added, manual); return; }
      const p = await sfetch(u + "/dades", { method: "PUT", headers: { ...H, "If-Match": etag, "Content-Type": "application/json" }, body }, 20000);
      if (p.status === 412) continue;            // un altre aparell ha pujat alhora: tornem a fusionar
      if (p.status === 401) throw new Error("clau");
      if (!p.ok) throw new Error("HTTP " + p.status);
      SYNC.etag = p.headers.get("ETag"); SYNC.lastBody = body;
      syncDone(u, added, manual); return;
    }
    throw new Error("massa conflictes");
  } catch (e) {
    const m = e.message === "clau" ? "🔑 Clau incorrecta: torna a escanejar el QR" : "⚠️ Error: " + (e.name === "AbortError" ? "temps esgotat" : e.message);
    setSyncSt(m); if (manual) toast(m, true);
  } finally { SYNC.busy = false; }
}
function syncDone(u, added, manual) {
  localStorage.setItem("mcb_sync_ok", "1");
  save("mcb_sync_last", { t: Date.now(), u, added }); SYNC.status = ""; setSyncSt("");
  if (added) render();
  if (manual) toast(added ? `☁️ Sincronitzat: ${added} missatges nous` : "☁️ Sincronitzat");
  setTimeout(waitLoop, 100);
}
// ---- 📲 qui té el node (mcsync 1.3): presència i petició "dona'm el node"
const DEVID = (() => { let d = localStorage.getItem("mcb_devid"); if (!d) { d = Math.random().toString(36).slice(2, 12); try { localStorage.setItem("mcb_devid", d); } catch (e) {} } return d; })();
const devNom = () => (matchMedia("(pointer: coarse)").matches ? "el mòbil" : "el PC") + (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) ? " (local)" : "");
async function presence(on) {
  const cfg = syncCfg(); if (!cfg?.last || !localStorage.getItem("mcb_sync_ok")) return;
  try { await sfetch(cfg.last + "/presencia", { method: "POST", headers: { "X-Token": cfg.token, "Content-Type": "application/json" },
    body: JSON.stringify({ id: DEVID, nom: devNom(), node: S.device?.name || "", on: !!on }) }, 3000); } catch (e) {}
}
async function whoHas(names) {
  const cfg = syncCfg(); if (!cfg || !localStorage.getItem("mcb_sync_ok")) return [];
  const urls = cfg.last ? [cfg.last] : cfg.urls;
  for (const u of urls) {
    try {
      const r = await sfetch(u + "/presencia", { headers: { "X-Token": cfg.token } }, 2500);
      if (!r.ok) continue;
      const j = await r.json();
      return (j.aparells || []).filter((a) => a.on && a.id !== DEVID && names.includes(a.node));
    } catch (e) {}
  }
  return [];
}
async function askNode(a) {
  const cfg = syncCfg(); $("modal").hidden = true;
  try {
    const r = await sfetch(cfg.last + "/demana", { method: "POST", headers: { "X-Token": cfg.token, "Content-Type": "application/json" },
      body: JSON.stringify({ a: a.id, de: DEVID, nom: devNom() }) }, 3000);
    if (!r.ok) throw 0;
  } catch (e) { toast("No s'ha pogut demanar el node a " + a.nom, true); return; }
  setStatus("Esperant que " + a.nom + " alliberi el node…");
  toast("📲 Demanat a " + a.nom + ". Connectaré quan l'alliberi.", false, 5000);
  for (let i = 0; i < 20 && !S.connected; i++) {
    await sleep(1500);
    const still = await whoHas([a.node]);
    if (!still.some((x) => x.id === a.id)) { await sleep(1500); return connect(true); }
  }
  if (!S.connected) { setStatus("Desconnectat"); toast(a.nom + " no ha alliberat el node (potser té l'app adormida).", true, 6000); }
}
async function gotNodeRequest(d) {
  if (!S.connected) return;
  toast("📲 " + (d.nom || "Un altre aparell") + " et demana el node: l'allibero…", false, 5000);
  await sleep(800);
  await disconnect();
}
// sincronització gairebé instantània: puja cada missatge al moment i queda escoltant el PC (/espera, mcsync 1.2)
function syncSoon() { if (!syncCfg() || !localStorage.getItem("mcb_sync_ok")) return; clearTimeout(SYNC.soonT); SYNC.soonT = setTimeout(() => doSync("push"), 1500); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitLoop() {
  if (SYNC.waiting || SYNC.noWait) return;
  SYNC.waiting = true;
  try {
    for (;;) {
      const cfg = syncCfg();
      // amb el node connectat escolta també en segon pla, per poder-lo cedir si un altre aparell el demana
      if (!cfg || !cfg.last || !localStorage.getItem("mcb_sync_ok") || (document.visibilityState !== "visible" && !S.connected)) break;
      try {
        const r = await sfetch(cfg.last + "/espera?id=" + DEVID + "&e=" + encodeURIComponent(SYNC.etag || ""), { headers: { "X-Token": cfg.token } }, 35000);
        if (r.status === 404) { SYNC.noWait = true; break; }   // mcsync antic (1.1): queda la sincronització cada 3 minuts
        if (!r.ok) throw 0;
        const j = await r.json();
        if (j.demana) gotNodeRequest(j.demana);
        if (j.etag && j.etag !== SYNC.etag) {
          while (SYNC.busy) await sleep(500);
          if (j.etag !== SYNC.etag) await doSync("push");
          if (j.etag !== SYNC.etag && SYNC.status) await sleep(10000);   // error: no insistim de seguida
        }
      } catch (e) { await sleep(15000); }
    }
  } finally { SYNC.waiting = false; }
}
// automatica nomes despres d'una primera sincronitzacio manual (que es quan el Chrome demana el permis de xarxa local)
function autoSync(why) { if (syncCfg() && localStorage.getItem("mcb_sync_ok")) doSync(why); }
function addSyncUrl() {
  const cfg = syncCfg(); if (!cfg) return;
  let u = prompt("Adreça del PC (la que mostra el mcsync), p. ex. 192.168.43.25:8770", "");
  if (!u) return; u = u.trim().replace(/\/+$/, ""); if (!/^https?:\/\//.test(u)) u = "http://" + u; if (!/:\d+$/.test(u)) u += ":8770";
  cfg.urls = [u, ...cfg.urls.filter((x) => x !== u)].slice(0, 12); cfg.last = u; save("mcb_sync", cfg); render(); doSync("manual");
}

// ---------------------------------------------------------------- avís de versió nova
const IS_LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
const VER_REMOTE = "https://jdachs.github.io/MCbutxaca/version.json";
const ZIP_URL = "https://github.com/jdachs/MCbutxaca/archive/refs/heads/main.zip";
const vcmp = (a, b) => { const x = String(a).split(".").map(Number), y = String(b).split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; } return 0; };
async function checkVersion(manual) {
  try {
    const r = await fetch((IS_LOCAL ? VER_REMOTE : "version.json") + "?t=" + Date.now(), { cache: "no-store" });
    const j = await r.json();
    if (j.version && vcmp(j.version, VERSION) > 0) { if (manual || sessionStorage.getItem("mcb_vskip") !== j.version) showNewVer(j); }
    else if (manual) toast("✅ Ja tens l'última versió (v" + VERSION + ")");
  } catch (e) { if (manual) toast("No s'ha pogut comprovar: sense internet?", true); }
}
function showNewVer(j) {
  const b = $("newver"); b.hidden = false;
  b.innerHTML = `<span>🆕 <b>MCbutxaca v${esc(j.version)}</b> disponible${j.notes ? `<br><small class="dim">${esc(j.notes)}</small>` : ""}</span>
    ${IS_LOCAL ? `<button id="nv-zip">⬇️ Descarrega el zip</button>` : `<button id="nv-up">⬇️ Actualitza</button>`}<button id="nv-later">Més tard</button>`;
  $("nv-later").onclick = () => { sessionStorage.setItem("mcb_vskip", j.version); b.hidden = true; };
  if ($("nv-zip")) $("nv-zip").onclick = () => { window.open(j.zip || ZIP_URL, "_blank", "noopener"); toast("Descomprimeix el zip i copia els fitxers a la carpeta del MCbutxaca (substitueix-los)", false, 7000); };
  if ($("nv-up")) $("nv-up").onclick = async () => {
    b.innerHTML = "<span>⏳ Actualitzant… l'app es recarregarà i es tornarà a connectar sola</span>";
    autoSync("update");
    try { const reg = await navigator.serviceWorker?.getRegistration(); await reg?.update(); } catch (e) {}
    setTimeout(() => location.reload(), 1500);
  };
}

// ---------------------------------------------------------------- avís: una altra pestanya oberta
const TAB = { id: Math.random().toString(36).slice(2), warned: false, bc: null };
function tabWatch() {
  if (!("BroadcastChannel" in window)) return;
  TAB.bc = new BroadcastChannel("mcbutxaca");
  TAB.bc.onmessage = (e) => {
    const m = e.data; if (!m || m.id === TAB.id) return;
    if (m.t === "hola") TAB.bc.postMessage({ t: "aqui", id: TAB.id });
    if (m.t === "hola" || m.t === "aqui") tabSeen();
  };
  TAB.bc.postMessage({ t: "hola", id: TAB.id });
}
function tabSeen() {
  if (TAB.warned || !load("mcb_tabwarn", true)) return;
  TAB.warned = true;
  toast("⚠️ Hi ha una altra pestanya del MCbutxaca oberta. Totes reben els missatges; per no duplicar, envia només des d'una.", true, 8000);
}

// ---------------------------------------------------------------- menú 📎: enganxa i imatges (imgbb)
function insertAt(inp, txt, upd) {
  const a = inp.selectionStart ?? inp.value.length, b = inp.selectionEnd ?? a;
  const pre = inp.value.slice(0, a), post = inp.value.slice(b), sp = pre && !/\s$/.test(pre) ? " " : "";
  inp.value = pre + sp + txt + post; const pos = (pre + sp + txt).length;
  inp.focus(); try { inp.setSelectionRange(pos, pos); } catch (e) {}
  upd && upd();
}
function attMenu(e, inp, upd) {
  const r = e.currentTarget.getBoundingClientRect();
  showMenu(r.left, r.top - 220, [
    { t: "📋 Enganxa", f: async () => {
      try { const t = (await navigator.clipboard.readText() || "").trim(); if (t) insertAt(inp, t, upd); else toast("El porta-retalls és buit"); }
      catch (x) { toast("El navegador no deixa llegir el porta-retalls: mantén premut el quadre i tria «Enganxa»", true, 6000); } } },
    { t: "🖼️ Imatge: puja-la i posa l'enllaç", f: () => pickImage(inp, upd) },
    { t: "🌐 Obre una web per pujar imatges", f: () => window.open("https://postimages.org/", "_blank", "noopener") },
    "-",
    { t: "🔑 Clau d'imgbb" + (load("mcb_imgbb", "") ? " ✓" : "…"), f: () => imgbbKeyDlg() },
  ]);
}
function imgbbKeyDlg(then) {
  const box = modal("🔑 Clau d'imgbb", `
    <p class="small">Per pujar fotos des del MCbutxaca i enganxar-ne l'enllaç cal una clau gratuïta d'<b>imgbb</b>:</p>
    <ol class="small"><li>Obre <a class="lnk" href="https://api.imgbb.com/" target="_blank" rel="noopener">api.imgbb.com</a> i crea un compte (gratuït).</li>
    <li>Prem <b>Get API key</b> i copia la clau.</li><li>Enganxa-la aquí i desa.</li></ol>
    <input id="ik" class="search" placeholder="Clau d'API d'imgbb" autocomplete="off" autocapitalize="none" spellcheck="false" value="${esc(load("mcb_imgbb", ""))}">
    <div class="btns"><button id="ik-save">💾 Desa</button><button id="ik-del" class="warn">Esborra la clau</button></div>
    <p class="dim small">La clau es queda només en aquest aparell (no va a l'exportació ni a la sincronització). Les fotos pujades són públiques per a qui tingui l'enllaç.</p>`);
  $("ik-save").onclick = () => { const v = $("ik").value.trim(); if (!v) return; save("mcb_imgbb", v); $("modal").hidden = true; toast("Clau desada"); then && then(); };
  $("ik-del").onclick = () => { localStorage.removeItem("mcb_imgbb"); $("modal").hidden = true; toast("Clau esborrada"); };
  return box;
}
async function shrinkImage(file) {
  if (/gif/i.test(file.type) || file.size < 400000) return file;
  try {
    const bm = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(bm.width, bm.height));
    const cv = document.createElement("canvas"); cv.width = Math.round(bm.width * k); cv.height = Math.round(bm.height * k);
    cv.getContext("2d").drawImage(bm, 0, 0, cv.width, cv.height);
    return await new Promise((res) => cv.toBlob((b) => res(b || file), "image/jpeg", 0.85));
  } catch (e) { return file; }
}
function pickImage(inp, upd) {
  const key = load("mcb_imgbb", "");
  if (!key) return imgbbKeyDlg(() => pickImage(inp, upd));
  const fi = document.createElement("input"); fi.type = "file"; fi.accept = "image/*";
  fi.onchange = async () => {
    const f = fi.files[0]; if (!f) return;
    toast("⏳ Pujant la imatge…", false, 60000);
    const ac = new AbortController(), to = setTimeout(() => ac.abort(), 60000);
    try {
      const fd = new FormData(); fd.append("image", await shrinkImage(f), "foto.jpg");
      const r = await fetch("https://api.imgbb.com/1/upload?key=" + encodeURIComponent(key), { method: "POST", body: fd, signal: ac.signal });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.success) throw new Error(j?.error?.message || "HTTP " + r.status);
      insertAt(inp, j.data.url_viewer || j.data.url, upd);
      toast("🖼️ Enllaç de la imatge afegit al missatge");
    } catch (e) {
      toast("No s'ha pogut pujar (" + (e.name === "AbortError" ? "temps esgotat" : e.message) + "). Prova «Obre una web per pujar imatges».", true, 8000);
    } finally { clearTimeout(to); }
  };
  fi.click();
}

// ---------------------------------------------------------------- cerca tolerant als missatges
const norm = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/(.)\1+/g, "$1");
function hl(text, q, links) {
  const nq = norm(q);
  return String(text ?? "").split(/(\s+)/).map((w) => {
    if (!/\S/.test(w)) return esc(w);
    const vis = nq && norm(w).includes(nq) ? `<mark>${esc(w)}</mark>` : esc(w);
    const u = links && w.match(/^([(\[«"']*)((?:https?:\/\/|www\.)[^\s<>"]+?)([.,;:!?)\]»"']*)$/i);
    if (!u) return vis;
    const href = /^www\./i.test(u[2]) ? "https://" + u[2] : u[2];
    return `${esc(u[1])}<a class="lnk" href="${esc(href)}" target="_blank" rel="noopener noreferrer">${nq && norm(w).includes(nq) ? `<mark>${esc(u[2])}</mark>` : esc(u[2])}</a>${esc(u[3])}`;
  }).join("");
}
function msgHits(prefix, q) {
  const nq = norm(q); if (nq.length < 2) return [];
  const out = [];
  for (const k of Object.keys(S.msgs)) {
    if (!k.startsWith(prefix)) continue;
    (S.msgs[k] || []).forEach((x, i) => { if (norm(x.text).includes(nq) || norm(x.from).includes(nq)) out.push({ k, i, x }); });
  }
  return out.sort((a, b) => b.x.t - a.x.t).slice(0, 100);
}
function convName(k) {
  if (k.startsWith("ch:")) return S.channels.find((c) => c.channelIdx === +k.slice(3))?.name || k;
  return S.contacts.find((c) => hex(c.publicKey, 6) === k.slice(3))?.advName || k;
}
function hitsHtml(hits, q) {
  if (norm(q).length < 2) return "";
  return `<h3 class="hits">Missatges amb «${esc(q)}» (${hits.length}${hits.length === 100 ? "+" : ""})</h3>` + (hits.length ? hits.map((h) =>
    `<button class="row hit" data-goto="${h.k}|${h.i}"><span class="grow"><b>${esc(convName(h.k))}</b><small>${h.x.me ? "tu" : esc(h.x.from)}: ${hl(h.x.text, q)}</small></span>
     <span class="meta">${new Date(h.x.t).toLocaleDateString("ca", { day: "numeric", month: "numeric" })} ${hhmm(h.x.t)}</span></button>`).join("") : `<p class="dim">Cap missatge coincideix.</p>`);
}
function wireHits(m, q) {
  m.querySelectorAll("[data-goto]").forEach((b) => (b.onclick = () => {
    const [k, i] = b.dataset.goto.split("|");
    S.jump = +i; S.convQ = q;
    go("conv", k.startsWith("ch:") ? { kind: "ch", id: +k.slice(3) } : { kind: "dm", id: k.slice(3) });
  }));
}

// ---------------------------------------------------------------- unir-se a un canal de hashtag
async function joinHashtag() {
  const box = modal("+ Uneix-te a un canal #", `<p class="dim small">Escriu el nom del canal. La clau és el SHA-256 del nom (amb #), igual que l'app oficial. Es guarda en minúscules.</p>
    <input id="jname" class="search" placeholder="#nomdelcanal" autocomplete="off" spellcheck="false">
    <p class="small">Clau: <code id="jkey">—</code></p>
    <button id="jok">Uneix-t'hi</button> <span id="jst" class="dim small"></span>`);
  const norm = () => { let n = $("jname").value.trim().toLowerCase().replace(/\s+/g, ""); if (n && !n.startsWith("#")) n = "#" + n; return n; };
  const keyOf_ = (n) => sha256(new TextEncoder().encode(n)).slice(0, 16);
  $("jname").oninput = () => { const n = norm(); $("jkey").textContent = n.length > 1 ? hex(keyOf_(n)) : "—"; };
  const doJoin = async () => {
    const n = norm(); if (n.length < 2) return;
    const secret = keyOf_(n);
    if (S.channels.some((c) => hex(c.secret || new Uint8Array()) === hex(secret))) { $("jst").textContent = "Ja hi ets!"; return; }
    const free = (S.allCh || []).find((c) => !c.name || !c.name.trim());
    if (!free) { $("jst").textContent = "El node no té posicions lliures: surt d'algun canal primer."; return; }
    $("jst").textContent = "Guardant al node…";
    try { await S.conn.setChannel(free.channelIdx, n, secret); await refreshAll(); $("modal").hidden = true; render(); toast("T'has unit a " + n); }
    catch (e) { $("jst").textContent = "Error guardant el canal."; }
  };
  $("jok").onclick = doJoin;
  $("jname").onkeydown = (e) => { if (e.key === "Enter") doJoin(); };
  $("jname").focus();
}

async function drainMessages() {
  if (!S.connected || S.draining) return;
  S.draining = true;
  try {
    for (let i = 0; i < 100; i++) {
      const r = await S.conn.syncNextMessage();
      if (!r) break;
      if (r.channelMessage) {
        const m = r.channelMessage, txt = m.text || "", p = txt.indexOf(": ");
        pushMsg("ch:" + m.channelIdx, {
          t: m.senderTimestamp || now(), from: p > 0 ? txt.slice(0, p) : "?",
          text: p > 0 ? txt.slice(p + 2) : txt, hops: hopsTxt(m.pathLen), snr: m.snr,
        });
      } else if (r.contactMessage) {
        const m = r.contactMessage, c = contactByPrefix(m.pubKeyPrefix);
        if (m.txtType === 1) { consoleRecv(hex(m.pubKeyPrefix, 6), m.text, m.snr); continue; }
        if (consVisible() && CONS.k === hex(m.pubKeyPrefix, 6) && isVirtual(c)) { consoleRecv(CONS.k, m.text, null); continue; }
        pushMsg("dm:" + hex(m.pubKeyPrefix, 6), {
          t: m.senderTimestamp || now(), from: c ? c.advName : hex(m.pubKeyPrefix, 6),
          text: m.text, hops: hopsTxt(m.pathLen), snr: m.snr,
        });
      }
    }
  } catch (e) {}
  S.draining = false;
  render();
}

// ---------------------------------------------------------------- repeticions dels missatges de canal
const chHash = (secret) => sha256(secret)[0];
function decryptGrp(secret, payload) {
  // payload: [hash canal 1][MAC 2][xifrat AES-128-ECB]
  let ct = payload.slice(3); ct = ct.slice(0, ct.length - (ct.length % 16));
  if (!ct.length) return null;
  const pt = ecb(secret.slice(0, 16), { disablePadding: true }).decrypt(ct);
  const ts = pt[0] | (pt[1] << 8) | (pt[2] << 16) | (pt[3] << 24) >>> 0;
  let end = 5; while (end < pt.length && pt[end] !== 0) end++;
  return { ts: ts >>> 0, text: new TextDecoder().decode(pt.slice(5, end)) };
}
function onRxLog(r) {
  S.rxlog = true;
  if (!S.echoes.length) return;
  let pk; try { pk = Packet.fromBytes(r.raw); } catch (e) { return; }
  if (pk.payload_type !== Packet.PAYLOAD_TYPE_GRP_TXT || pk.payload.length < 4) return;
  const h = pk.payload[0];
  for (const ech of S.echoes) {
    const ch = S.channels.find((c) => c.channelIdx === ech.chIdx);
    if (!ch || chHash(ch.secret) !== h) continue;
    let d; try { d = decryptGrp(ch.secret, pk.payload); } catch (e) { continue; }
    if (!d || d.text !== ech.text || Math.abs(d.ts - ech.t0) > 120) continue;
    ech.hits++;
    if (ech.best == null || r.lastSnr > ech.best) ech.best = r.lastSnr;
    const hs = Packet.extractPathHashSize(pk.pathLen), n = Packet.extractPathHashCount(pk.pathLen);
    if (n > 0) { const last = hex(pk.path.slice((n - 1) * hs, n * hs)); ech.reps.add(last); }
    updEcho(ech);
    break;
  }
}
function updEcho(ech) {
  const m = ech.m; if (!m) return;
  if (ech.hits) {
    const names = [...ech.reps].map((x) => { const nm = nameForHash(x); return nm === "?" ? x : nm; });
    m.st = `📡 repetit ×${ech.hits}` + (names.length ? " · " + names.join(", ") : "") + (ech.best != null ? ` · millor SNR ${ech.best.toFixed(1)}` : "");
  } else if (ech.done) {
    m.st = S.rxlog ? "⚠️ cap repetidor l'ha repetit" : "enviat (el node no informa de repeticions)";
  }
  persist(); render();
}
function watchEcho(m, chIdx, text) {
  const ech = { m, chIdx, text: (S.self?.name || "") + ": " + text, t0: now(), hits: 0, reps: new Set(), best: null, done: false };
  S.echoes.push(ech);
  setTimeout(() => { ech.done = true; updEcho(ech); }, 15000);
  setTimeout(() => { S.echoes = S.echoes.filter((x) => x !== ech); }, 90000);
}

async function sendMsg(open = S.open, inp = $("msgin"), upd = updCount) {
  const text = inp.value.trim();
  if (!text || !S.connected || !open) return;
  if (utf8len(text) > maxBytes(open)) { toast(`Massa llarg: ${utf8len(text)} de ${maxBytes(open)} bytes. Escurça'l o parteix-lo en dos.`, true); return; }
  inp.value = ""; upd();
  const key = keyOf(open), myName = S.self?.name || "Jo";
  let m = null;   // referencia a l'objecte: els index canvien quan entren missatges o es retalla l'historial
  try {
    if (open.kind === "ch") {
      { const i = pushMsg(key, { t: now(), from: myName, text, me: true, st: "enviant…" }); m = S.msgs[key][i]; }
      render();
      watchEcho(m, open.id, text);
      await S.conn.sendChannelTextMessage(open.id, text);
      if (m.st === "enviant…") m.st = "enviat, escoltant repetidors…";
    } else {
      const c = S.contacts.find((x) => hex(x.publicKey, 6) === open.id);
      if (!c) throw new Error("contacte no trobat");
      { const i = pushMsg(key, { t: now(), from: myName, text, me: true, st: "enviant…" }); m = S.msgs[key][i]; }
      render();
      const r = await S.conn.sendTextMessage(c.publicKey, text);
      m.st = "enviat, esperant confirmació…";
      S.pendingAcks[r.expectedAckCrc] = m;
      setTimeout(() => {
        if (S.pendingAcks[r.expectedAckCrc] && !m.st.startsWith("✓")) {
          m.st = "sense confirmació (encara pot arribar)"; persist(); render();
        }
      }, Math.max(8000, (r.estTimeout || 0) * 2));
    }
  } catch (e) {
    if (m) m.st = "error en enviar";
    toast("No s'ha pogut enviar", true);
  }
  persist(); render();
}

function onAck(r) {
  const m = S.pendingAcks[r.ackCode]; if (!m) return;
  delete S.pendingAcks[r.ackCode];
  if (m) m.st = "✓ entregat (" + (r.roundTrip / 1000).toFixed(1) + " s)";
  persist(); render();
}

// ---------------------------------------------------------------- trace
function traceRaw(hashes, hs) {
  // hashes: array of hex strings (hs bytes each). Returns {ok, snrs[], back}
  const tag = (Math.random() * 0xffffffff) >>> 0;
  const body = hashes.flatMap((h) => h.match(/../g).map((x) => parseInt(x, 16)));
  const bytes = new Uint8Array(10 + body.length);
  bytes[0] = 36; // SendTracePath
  const dv = new DataView(bytes.buffer);
  dv.setUint32(1, tag, true); dv.setUint32(5, 0, true);
  bytes[9] = hs === 1 ? 0 : hs === 2 ? 1 : 2;
  bytes.set(body, 10);
  return new Promise((resolve) => {
    const to = setTimeout(() => { delete S._traceWait[tag]; resolve({ ok: false }); }, 12000 + 4000 * hashes.length);
    (S._traceWait ||= {})[tag] = (r) => { clearTimeout(to); resolve(r); };
    S.conn.sendToRadioFrame(bytes);
  });
}

async function trace(hash2) {
  if (!S.connected) return;
  S.traces[hash2] = { busy: true }; render();
  const res = await traceRaw([hash2], 2);
  S.traces[hash2] = { ...res, up: res.snrs?.[0], t: now() }; render();
}

function onTraceFrame(f) {
  try {
    const dv = new DataView(f.buffer, f.byteOffset, f.byteLength);
    const pathLen = f[2], flags = f[3], tag = dv.getUint32(4, true);
    const hs = 1 << (flags & 3);
    let n = Math.floor(pathLen / hs);
    if (f.length === 12 + pathLen + pathLen + 1) n = pathLen; // per si de cas
    const snrs = []; for (let i = 0; i < n; i++) snrs.push(dv.getInt8(12 + pathLen + i) / 4);
    const back = dv.getInt8(12 + pathLen + n) / 4;
    const cb = S._traceWait?.[tag]; if (!cb) return;
    delete S._traceWait[tag];
    cb({ ok: true, snrs, back });
  } catch (e) {}
}

// ---------------------------------------------------------------- vistes
const IS_TOUCH = matchMedia("(pointer: coarse)").matches;
const LISTV = ["canals", "directes", "sales", "repetidors", "node"];   // vistes de llista: Esc i ✕ tornen a la conversa d'abans
function backToConv() { if (S.pickRight) { endPick(true); return true; } if (!S.listFrom) return false; const lf = S.listFrom; S.listFrom = null; go("conv", lf, true); return true; }
// focus: quina meitat mana quan la pantalla és partida (L esquerra, R dreta)
function setFocus(f) { if (S.focus === f) return; S.focus = f; document.body.classList.toggle("focR", f === "R"); document.body.classList.toggle("focL", f !== "R"); }
function navTo(v) {
  S.listFrom = S.view === "conv" && S.open ? S.open : (LISTV.includes(S.view) ? S.listFrom : null);
  if (splitOn() && S.focus === "R" && ["canals", "directes", "sales", "repetidors"].includes(v)) {
    S.pickRight = { ret: S.view === "conv" && S.open ? S.open : null, view: S.view };
    $("pickbar").hidden = false;
  } else endPick();
  go(v);
}
function endPick(restore) {
  const pr = S.pickRight; S.pickRight = null; $("pickbar").hidden = true;
  if (restore && pr) { if (pr.ret) go("conv", pr.ret, true); else go(pr.view || "canals"); }
}
function go(view, open, keepPos) {
  if (S.pickRight && view === "conv" && open) {          // triat des de la barra amb el focus a la dreta → va a la dreta
    const pr = S.pickRight; S.pickRight = null; $("pickbar").hidden = true;
    setSplit(open);
    if (pr.ret) go("conv", pr.ret, true); else go(pr.view === "conv" ? "canals" : pr.view || "canals");
    setFocus("R"); setTimeout(() => $("msgin2")?.focus(), 60);
    return;
  }
  if (S.pickRight && view !== S.view && !["canals", "directes", "sales", "repetidors"].includes(view)) endPick();
  if (S.view === "conv" && S.open) S.scrollPos[keyOf(S.open)] = $("main").scrollTop;
  if (view === "conv" && open && S.open && S.view === "conv" && keyOf(open) !== keyOf(S.open)) S.prevOpen = S.open;
  else if (view === "conv" && open && S.open && S.view !== "conv" && S._lastConv && keyOf(open) !== keyOf(S._lastConv)) S.prevOpen = S._lastConv;
  if (view === "conv" && open) S._lastConv = open;
  S.view = view; if (open) S.open = open;
  try { localStorage.setItem("mcb_ui", JSON.stringify({ view, open: S.open })); } catch (e) {}
  if (view === "conv" && S.open) { S.unread[keyOf(S.open)] = 0; persist(); }
  if (view === "conv") setTimeout(updCount, 0);
  render();
  if (view === "conv") {
    const mm = $("main"), sp = keepPos ? S.scrollPos[keyOf(S.open)] : null;
    const pos = () => (mm.scrollTop = sp != null ? sp : mm.scrollHeight);
    pos(); setTimeout(() => { pos(); if (!IS_TOUCH) $("msgin")?.focus(); }, 30);
  }
  else { S._jumpTop = true; render(); $("main").scrollTop = 0; }
}

function render() {
  renderPane2();
  // capcalera
  const v = S.battMv != null ? S.battMv / 1000 : null;
  $("node").textContent = S.self?.name || "MCbutxaca";
  $("batt").innerHTML = v != null ? `🔋 ${battPct(v)}% <small>${v.toFixed(2)} V</small>` : "";
  updConnBtn();
  document.querySelectorAll("nav button").forEach((b) => b.classList.toggle("on", b.dataset.v === S.view || (S.view === "conv" && b.dataset.v === (S.open?.kind === "ch" ? "canals" : "directes"))));
  const totCh = Object.entries(S.unread).filter(([k, n]) => k.startsWith("ch:") && n).reduce((a, [, n]) => a + n, 0);
  const totDm = Object.entries(S.unread).filter(([k, n]) => k.startsWith("dm:") && n).reduce((a, [, n]) => a + n, 0);
  $("badge-canals").textContent = totCh || ""; $("badge-directes").textContent = totDm || "";

  const m = $("main");
  const nearBottom = m.scrollHeight - m.scrollTop - m.clientHeight < 80;
  const prevTop = m.scrollTop;
  if (!S.connected && !S.self && S.view !== "node") {
    m.innerHTML = `<div class="empty"><div class="big">📡</div><p>Prem <b>Connecta</b> i tria el teu node MeshCore.</p>
      <p class="dim">Si l'app oficial està connectada al node, desconnecta-la abans.</p>
      <p class="dim small">Per exportar o importar l'historial no cal connectar: pestanya ⚙️ Node.</p>${tipsHtml()}<p class="dim small">MCbutxaca v${VERSION}</p></div>`;
    wireTips(m); $("composer").hidden = true; return;
  }
  $("composer").hidden = S.view !== "conv";

  if (S.view === "canals") {
    const fc = ($("qc")?.value || "").toLowerCase();
    const chs = [...S.channels].filter((c) => c.name.toLowerCase().includes(fc)).sort((a, b) => (isPin("chn:" + b.name) - isPin("chn:" + a.name)) || (lastAct("ch:" + b.channelIdx) - lastAct("ch:" + a.channelIdx)) || (a.channelIdx - b.channelIdx));
    m.innerHTML = `<div class="stick"><div class="hrow"><h2>Canals</h2><button id="joinch" ${S.connected ? "" : "disabled"}>+ Uneix-te a #…</button></div>
      <input id="qc" class="search" placeholder="Cerca canal o text als missatges… (F3)" value="${esc(fc)}"></div>` + (chs.length ? chs.map((c) => {
      const k = "ch:" + c.channelIdx, arr = S.msgs[k] || [], last = arr[arr.length - 1], u = S.unread[k] || 0;
      return `<button class="row" data-ch="${c.channelIdx}"><span class="ic">${isPin("chn:" + c.name) ? "⭐" : "#"}</span><span class="grow"><b>${esc(c.name)}</b>
        <small>${last ? esc(last.from + ": " + last.text) : "Sense missatges"}</small></span>
        <span class="meta">${last ? hhmm(tShow(last)) : ""}${u ? `<i class="u">${u}</i>` : ""}</span></button>`;
    }).join("") : `<p class="dim">${fc ? "Cap canal té aquest nom." : "No hi ha canals."}</p>`) + hitsHtml(msgHits("ch:", fc), fc);
    wireHits(m, fc);
    const qc = $("qc"); qc.oninput = () => { const pos = qc.selectionStart; render(); const n = $("qc"); n.focus(); n.setSelectionRange(pos, pos); };
    $("joinch").onclick = joinHashtag;
    m.querySelectorAll("[data-ch]").forEach((b) => {
      b.onclick = () => go("conv", { kind: "ch", id: +b.dataset.ch });
      b.oncontextmenu = (e) => { e.preventDefault(); menuChannel(e, +b.dataset.ch); };
    });
  }

  else if (S.view === "directes") {
    const f = ($("q")?.value || "").toLowerCase();
    const list = S.contacts.filter((c) => c.type === C.AdvType.Chat && c.advName.toLowerCase().includes(f))
      .map((c) => ({ c, k: "dm:" + hex(c.publicKey, 6) }))
      .sort((a, b) => (isPin(b.k) - isPin(a.k)) || (lastAct(b.k) - lastAct(a.k)) || (b.c.lastAdvert - a.c.lastAdvert));
    m.innerHTML = `<div class="stick"><h2>Missatges directes</h2><input id="q" class="search" placeholder="Cerca contacte o text als missatges… (F3)" value="${esc(f)}"></div>` +
      list.slice(0, 150).map(({ c, k }) => {
        const arr = S.msgs[k] || [], last = arr[arr.length - 1], u = S.unread[k] || 0;
        return `<button class="row" data-dm="${hex(c.publicKey, 6)}"><span class="ic">${isPin(k) ? "⭐" : "👤"}</span><span class="grow"><b>${esc(c.advName)}</b>
          <small>${last ? esc(last.text) : "vist fa " + ago(c.lastAdvert)}</small></span>
          <span class="meta">${last ? hhmm(tShow(last)) : ""}${u ? `<i class="u">${u}</i>` : ""}</span></button>`;
      }).join("") + hitsHtml(msgHits("dm:", f), f);
    wireHits(m, f);
    const q = $("q"); q.oninput = () => { const pos = q.selectionStart; render(); const n = $("q"); n.focus(); n.setSelectionRange(pos, pos); };
    m.querySelectorAll("[data-dm]").forEach((b) => {
      b.onclick = () => go("conv", { kind: "dm", id: b.dataset.dm });
      b.oncontextmenu = (e) => { e.preventDefault(); const c = S.contacts.find((x) => hex(x.publicKey, 6) === b.dataset.dm); if (c) menuContact(e, c); };
    });
  }

  else if (S.view === "conv" && S.open) {
    const k = keyOf(S.open), arr = S.msgs[k] || [];
    if (S.convK !== k) { S.convK = k; if (S.jump == null) S.convQ = ""; }
    const cq = S.convQ || "", ncq = norm(cq), filt = ncq.length >= 2;
    const shown = arr.map((x, i) => ({ x, i })).filter(({ x }) => !filt || norm(x.text).includes(ncq) || norm(x.from).includes(ncq));
    let title = "";
    if (S.open.kind === "ch") title = String(S.channels.find((c) => c.channelIdx === S.open.id)?.name ?? S.open.id);
    else title = S.contacts.find((c) => hex(c.publicKey, 6) === S.open.id)?.advName || S.open.id;
    const po0 = S.prevOpen && keyOf(S.prevOpen) !== k ? S.prevOpen : null, un0 = po0 ? S.unread[keyOf(po0)] || 0 : 0;
    m.innerHTML = `<div class="convhead"><button class="back" id="back">←</button><div class="ttlbox"><b class="ttl">${esc(title)}</b>${po0 ? `<small class="sub" id="subswap" title="Canvia a ${esc(convTitle(po0))}">${esc(convTitle(po0))}${un0 ? ` <span class="ub">${un0}</span>` : ""}</small>` : ""}</div></div>
      <div class="convsearch"><input id="qm" class="search" placeholder="Cerca en aquesta conversa… (F3)" value="${esc(cq)}">${filt ? `<span class="dim small">${shown.length} de ${arr.length}</span>` : ""}</div>
      <div id="convlist">${shown.length ? shown.map(({ x, i }, j) => `${daySep(shown[j - 1]?.x, x)}<div class="msg ${x.me ? "me" : ""}" data-mi="${i}">
        ${x.me ? "" : `<b class="who" data-who="${esc(x.from)}" title="Clic o botó dret: menú de ${esc(x.from)}">${hl(x.from, filt ? cq : "")}</b>`}<div>${hl(x.text, filt ? cq : "", true)}</div>
        <small>${hhmm(tShow(x))}${clkWarn(x)}${x.hops ? " · " + x.hops : ""}${x.snr != null ? " · SNR " + x.snr.toFixed(1) : ""}${x.n > 1 ? " · rebut ×" + x.n : ""}${x.st ? " · " + esc(x.st) : ""}</small></div>`).join("")
        : `<p class="dim center">${filt ? "Cap missatge coincideix." : "Encara no hi ha missatges."}</p>`}</div>`;
    m.querySelectorAll("[data-who]").forEach((w) => (w.onclick = w.oncontextmenu = (e) => {
      e.preventDefault(); e.stopPropagation();
      const name = w.dataset.who;
      const c = S.open.kind === "dm" ? S.contacts.find((x) => hex(x.publicKey, 6) === S.open.id)
        : S.contacts.find((x) => x.advName === name) || S.contacts.find((x) => x.advName.trim().toLowerCase() === name.trim().toLowerCase());
      if (c) menuContact(e, c);
      else showMenu(e.clientX, e.clientY, [{ t: "👤 " + name + " no és als teus contactes", dis: true }, { t: "Demana-li que enviï un advert per poder-li escriure i fer-li trace", dis: true }]);
    }));
    const qm = $("qm"); qm.oninput = () => { const pos = qm.selectionStart; S.convQ = qm.value; S.jump = null; render(); const n = $("qm"); n.focus(); n.setSelectionRange(pos, pos); };
    $("back").onclick = () => go(S.open.kind === "ch" ? "canals" : "directes");
    m.querySelectorAll("[data-mi]").forEach((d) => (d.oncontextmenu = (e) => { e.preventDefault(); menuMsg(e, k, +d.dataset.mi); }));
    m.querySelector(".convhead b.ttl").oncontextmenu = (e) => { e.preventDefault();
      if (S.open.kind === "ch") menuChannel(e, S.open.id);
      else { const c = S.contacts.find((x) => hex(x.publicKey, 6) === S.open.id); if (c) menuContact(e, c); } };
    const po = S.prevOpen && keyOf(S.prevOpen) !== k ? S.prevOpen : null;
    m.querySelector(".convhead").insertAdjacentHTML("beforeend", (po ? `<button class="hb" id="swap" title="Torna a: ${esc(convTitle(po))}">⇄</button>` : `<button class="hb ph" id="swap" disabled tabindex="-1">⇄</button>`) +
      (WIDE.matches ? `<button class="hb ${splitOn() ? "on" : ""}" id="splitb" title="${splitOn() ? "Tanca la meitat dreta" : "Divideix: una altra conversa a la dreta"}">◫</button>` : "") +
      `<button class="more" id="more">⋮</button>` + (splitOn() ? `<button class="hb" id="closel" title="Tanca aquesta conversa">✕</button>` : WIDE.matches ? `<button class="hb ph" id="closel" disabled tabindex="-1">✕</button>` : ""));
    if ($("closel") && splitOn()) $("closel").onclick = () => go(S.open.kind === "ch" ? "canals" : "directes");
    if (po) $("swap").onclick = $("subswap").onclick = () => go("conv", po, true);
    if ($("splitb")) $("splitb").onclick = (e) => { if (splitOn()) { S.split = null; save("mcb_split", null); render(); } else pickSplit(e); };
    $("more").onclick = (e) => { const r = e.target.getBoundingClientRect(); const ev = { clientX: r.right - 220, clientY: r.bottom + 4 };
      if (S.open.kind === "ch") menuChannel(ev, S.open.id);
      else { const c = S.contacts.find((x) => hex(x.publicKey, 6) === S.open.id); if (c) menuContact(ev, c); } };
    if (S.jump != null) {
      const el = m.querySelector(`[data-mi="${S.jump}"]`); S.jump = null;
      if (el) { el.scrollIntoView({ block: "center" }); el.classList.add("flash"); setTimeout(() => el.classList.remove("flash"), 2000); }
    } else if (filt) { /* mantenim posició */ }
    else if (S.stick || nearBottom) m.scrollTop = m.scrollHeight; else m.scrollTop = prevTop;
    S.stick = false;
    return;
  }

  else if (S.view === "repetidors") {
    const f = ($("qr")?.value || "").toLowerCase();
    const reps = S.contacts.filter((c) => c.type === C.AdvType.Repeater && c.advName.toLowerCase().includes(f))
      .map((c) => ({ c, h: hex(c.publicKey, 2) }))
      .map((o) => ({ ...o, fav: S.favs.includes(o.h) || offFav(o.c) }))
      .sort((a, b) => (b.fav - a.fav) || (b.c.lastAdvert - a.c.lastAdvert));
    m.innerHTML = `<div class="stick"><h2>Repetidors</h2><input id="qr" class="search" placeholder="Cerca repetidor… (F3)" value="${esc(f)}"></div>
      <p class="dim small">Toca un repetidor per obrir el seu menú (consola, info, ubicació, ruta). ⭐ = preferit (surt a dalt). Trace: com et sent ell → com el sents tu. Límit SF7 ≈ −7,5 dB.</p>` +
      reps.slice(0, 150).map(({ c, h, fav }) => {
        const t = S.traces[h];
        const res = !t ? "" : t.busy ? `<span class="dim">esperant…</span>` :
          t.ok ? `${pill(t.up)} <span class="dim">→</span> ${pill(t.back)}` : `<span class="bad">sense resposta</span>`;
        return `<div class="rep"><button class="star ${fav ? "on" : ""}" data-fav="${h}" title="${offFav(c) && !S.favs.includes(h) ? "Preferit a l'app oficial" : "Preferit"}">★</button>
          <span class="grow"><b>${esc(c.advName)}</b><small><code>${h}</code> · vist fa ${ago(c.lastAdvert)}</small><span class="res">${res}</span></span>
          <button class="tr" data-tr="${h}" ${t?.busy ? "disabled" : ""}>Trace</button></div>`;
      }).join("");
    const q = $("qr"); q.oninput = () => { const pos = q.selectionStart; render(); const n = $("qr"); n.focus(); n.setSelectionRange(pos, pos); };
    m.querySelectorAll("[data-tr]").forEach((b) => (b.onclick = () => trace(b.dataset.tr)));
    m.querySelectorAll(".rep").forEach((r) => (r.onclick = r.oncontextmenu = (e) => {
      if (e.type === "click" && e.target.closest("button")) return;   // estrella i Trace tenen la seva funcio
      e.preventDefault(); const h = r.querySelector("[data-tr]").dataset.tr;
      const c = S.contacts.find((x) => x.type === C.AdvType.Repeater && hex(x.publicKey, 2) === h); if (c) menuContact(e, c);
    }));
    m.querySelectorAll("[data-fav]").forEach((b) => (b.onclick = () => {
      const h = b.dataset.fav; S.favs = S.favs.includes(h) ? S.favs.filter((x) => x !== h) : [...S.favs, h];
      save("mcb_favs", S.favs); render();
    }));
  }

  else if (S.view === "sales") {
    const fs = ($("qs")?.value || "").toLowerCase();
    const rooms = S.contacts.filter((c) => c.type === 3 && c.advName.toLowerCase().includes(fs))
      .sort((a, b) => (isPin("dm:" + hex(b.publicKey, 6)) - isPin("dm:" + hex(a.publicKey, 6))) || (b.lastAdvert - a.lastAdvert));
    m.innerHTML = `<div class="stick"><h2>Sales</h2><input id="qs" class="search" placeholder="Cerca sala… (F3)" value="${esc(fs)}"></div>
      <p class="dim small">Sales (room servers) que coneix el teu node. Clic o botó dret: consola d'admin, info, ruta.</p>` +
      (rooms.length ? rooms.slice(0, 150).map((c) => `<button class="row" data-room="${hex(c.publicKey, 6)}"><span class="ic">${isPin("dm:" + hex(c.publicKey, 6)) ? "⭐" : "👥"}</span><span class="grow"><b>${esc(c.advName)}</b>
        <small><code>${hex(c.publicKey, 2)}</code> · vist fa ${ago(c.lastAdvert)}</small></span></button>`).join("") : `<p class="dim">${fs ? "Cap sala coincideix amb la cerca." : "El node no coneix cap sala."}</p>`);
    const qs = $("qs"); qs.oninput = () => { const pos = qs.selectionStart; render(); const n = $("qs"); n.focus(); n.setSelectionRange(pos, pos); };
    m.querySelectorAll("[data-room]").forEach((b) => {
      const c = S.contacts.find((x) => hex(x.publicKey, 6) === b.dataset.room);
      b.onclick = b.oncontextmenu = (e) => { e.preventDefault(); if (c) menuContact(e, c); };
    });
  }

  else if (S.view === "node") {
    const s = S.self, sc = syncCfg();
    m.innerHTML = `<h2>Node</h2>
      <div class="card"><b>${esc(s?.name || "—")}</b><br><small class="dim">Clau pública: <code>${s ? hex(s.publicKey, 4) + "…" + hex(s.publicKey).slice(-8) : "—"}</code></small>
      <div class="kv"><span>Bateria</span><b>${v != null ? pctTxt(v) + " · " + v.toFixed(2) + " V" : "—"}</b></div>
      <div class="kv"><span>Ràdio</span><b>${s ? (s.radioFreq / 1000).toFixed(3) + " MHz · BW " + (s.radioBw / 1000) + " kHz · SF" + s.radioSf + " · CR 4/" + s.radioCr : "—"}</b></div>
      <div class="kv"><span>Potència</span><b>${s ? s.txPower + " dBm" : "—"}</b></div>
      <div class="kv"><span>Contactes</span><b>${S.contacts.length}${S.recycled ? ` <small class="dim">· ${S.recycled} reciclats (llista plena)</small>` : ""}</b></div>
      <div class="kv"><span>Últim advert propi</span><b>${s && advLast[selfKey()] ? ((x) => (x === "ara" ? "ara mateix" : "fa " + x))(ago(Math.floor(advLast[selfKey()] / 1000))) : "—"}${advMode() === "off" ? "" : " · auto " + ADV_OPTS[advMode()].toLowerCase()}</b></div></div>
      <div class="btns">
        <button id="b-batt" ${S.connected ? "" : "disabled"}>🔋 Actualitza bateria</button>
        <button id="b-adv0" ${S.connected ? "" : "disabled"}>📣 Advert (zero hop)</button>
        <button id="b-adv1" ${S.connected ? "" : "disabled"}>📣 Advert inundat</button>
        <button id="b-ref" ${S.connected ? "" : "disabled"}>🔄 Recarrega contactes i canals</button>
        <button id="b-exp">💾 Exporta la configuració</button>
        <button id="b-imp">📂 Importa la configuració</button>
        <button id="b-clear" class="warn">🧹 Esborra l'historial d'aquest mòbil</button>
      </div>
      <div class="card"><b>☁️ Sincronització amb el PC</b><br>
      <small class="dim">${sc ? `Emparellat amb <b>${esc(sc.host)}</b> · ${sc.urls.length > 1 ? sc.urls.length + " adreces recordades" : "1 adreça recordada"}`
        : "Sense emparellar. Al PC, engega <code>mcsync.py</code> i escaneja amb el mòbil el QR que mostra."}</small>
      ${sc ? `<div class="kv"><span>Estat</span><b id="syncst">${esc(syncStTxt())}</b></div>` : ""}</div>
      ${sc ? `<div class="btns"><button id="b-sync">☁️ Sincronitza ara</button><button id="b-surl">➕ Afegeix adreça a mà</button><button id="b-sforget" class="warn">🔗 Oblida l'emparellament</button></div>
      <p class="dim small">Es sincronitza sol en connectar, a cada missatge (amb mcsync 1.2, l'altre aparell el rep al moment), cada 3 minuts i en sortir de l'app, quan el PC és a la mateixa xarxa. Esborrar l'historial d'un aparell no l'esborra dels altres.</p>` : ""}
      ${battCard()}
      <div class="card"><b>📱 Mòbil</b>
        <label class="chk"><input type="checkbox" id="o-wake" ${load("mcb_wake", false) ? "checked" : ""}> Pantalla sempre encesa mentre l'app és oberta</label>
        <label class="chk"><input type="checkbox" id="o-alive" ${load("mcb_alive", false) ? "checked" : ""}> Mantén l'app viva en segon pla <span class="dim">(experimental)</span></label>
        <small class="dim">L'experimental fa sonar un so silenciós perquè Android no tanqui l'app; surt com a reproducció a les notificacions i pot aturar la música d'altres apps.</small></div>
      <div class="card"><b>🧩 Altres</b>
        <label class="chk"><input type="checkbox" id="o-tabw" ${load("mcb_tabwarn", true) ? "checked" : ""}> Avisa si hi ha una altra pestanya del MCbutxaca oberta</label>
        <label class="chk">Si la connexió cau sola, reintenta durant <select id="o-recw">${[2, 5, 10, 30, 60].map((v) => `<option value="${v}" ${load("mcb_recwin", 10) === v ? "selected" : ""}>${v} min</option>`).join("")}</select></label>
        <label class="chk">📣 Advert automàtic del node <select id="o-adv">${Object.entries(ADV_OPTS).map(([k, t]) => `<option value="${k}" ${advMode() === k ? "selected" : ""}>${t}</option>`).join("")}</select></label>
        <small class="dim">Només mentre l'app està connectada al node: s'envia en connectar si ja ha passat l'interval. L'hora de l'últim es comparteix entre els aparells sincronitzats, i els adverts fets a mà també compten.</small>
        <div class="btns"><button id="b-ver">🆕 Comprova si hi ha versió nova</button><button id="b-ik">🔑 Clau d'imgbb (fotos)${load("mcb_imgbb", "") ? " ✓" : ""}</button></div></div>
      ${tipsHtml()}
      <p class="dim small">La configuració del node (ràdio, nom, claus, WiFi…) es fa amb l'app oficial de MeshCore.</p>
      <p class="dim small center">MCbutxaca v${VERSION}</p>`;
    const run = (id, fn) => ($(id).onclick = async () => { const b = $(id); b.classList.add("run"); b.disabled = true; try { await fn(); } catch (e) { toast("Error", true); } render(); });
    run("b-batt", async () => { await refreshBattery(); toast("Bateria actualitzada"); });
    run("b-adv0", () => sendAdvert(false));
    run("b-adv1", () => sendAdvert(true));
    run("b-ref", async () => { await refreshAll(); toast("Actualitzat"); });
    $("b-exp").onclick = exportCfg; $("b-imp").onclick = importCfg;
    if (sc) {
      $("b-sync").onclick = () => doSync("manual"); $("b-surl").onclick = addSyncUrl;
      $("b-sforget").onclick = () => { if (confirm("Oblidar l'emparellament amb el PC? Els missatges d'aquest aparell no s'esborren.")) { ["mcb_sync", "mcb_sync_ok", "mcb_sync_last"].forEach((k) => localStorage.removeItem(k)); render(); } };
    }
    wireBattCard(); wireTips(m);
    $("o-wake").onchange = (e) => { save("mcb_wake", e.target.checked); applyWake(); };
    $("o-alive").onchange = (e) => { save("mcb_alive", e.target.checked); applyAlive(); };
    $("o-tabw").onchange = (e) => save("mcb_tabwarn", e.target.checked);
    $("o-recw").onchange = (e) => save("mcb_recwin", +e.target.value);
    $("o-adv").onchange = (e) => { save("mcb_advauto", e.target.value); syncSoon(); render(); setTimeout(advCheck, 500); };
    $("b-ver").onclick = () => checkVersion(true);
    $("b-ik").onclick = () => imgbbKeyDlg(() => render());
    $("b-clear").onclick = () => { if (confirm("Esborrar tots els missatges desats en aquest dispositiu?")) { S.msgs = {}; S.unread = {}; persist(); render(); } };
    ["b-batt", "b-adv0", "b-adv1", "b-ref"].forEach((id) => ($(id).disabled = !S.connected));
  }
  if (WIDE.matches && LISTV.includes(S.view) && (S.listFrom || S.pickRight?.ret)) {
    const to = S.pickRight ? S.pickRight.ret : S.listFrom;
    m.insertAdjacentHTML("afterbegin", `<div class="lclose"><small class="dim">Torna a ${esc(convTitle(to))} · Esc</small><button class="hb" id="lclose" title="Tanca i torna a la conversa">✕</button></div>`);
    $("lclose").onclick = () => backToConv();
  }
  if (!S._jumpTop) m.scrollTop = prevTop; S._jumpTop = false;
}

// ---------------------------------------------------------------- targeta d'historial de bateria
function battCard() {
  const nodes = Object.keys(S.battH).filter((k) => S.battH[k].length);
  const cur = S.battSel && S.battH[S.battSel] ? S.battSel : (selfKey() && S.battH[selfKey()] ? selfKey() : nodes[0]);
  S.battSel = cur;
  const days = +(localStorage.getItem("mcb_batt_days") ?? 7), arr = cur ? S.battH[cur] : [];
  return `<div class="card"><div class="hrow"><b>🔋 Historial de bateria</b>
    ${nodes.length > 1 ? `<select id="b-node">${nodes.map((k) => `<option value="${k}" ${k === cur ? "selected" : ""}>${esc(S.battN[k] || k)}</option>`).join("")}</select>` : `<span class="dim small">${esc(S.battN[cur] || "")}</span>`}</div>
    <div class="qbtns">${[[1, "1 dia"], [7, "7 dies"], [30, "30 dies"], [0, "Tot"]].map(([d, t]) => `<button class="qb ${d === days ? "on" : ""}" data-bd="${d}">${t}</button>`).join("")}</div>
    ${arr?.length ? battChart(arr, days) : `<p class="dim small">Encara no hi ha mesures. Es desen mentre el MCbutxaca està connectat al node.</p>`}
    <div class="kv"><span>Mesura cada</span><b><select id="b-iv">${[[30, "30 min"], [60, "1 h"], [120, "2 h"], [240, "4 h"]].map(([v, t]) => `<option value="${v}" ${v === battIv() ? "selected" : ""}>${t}</option>`).join("")}</select></b></div>
    <div class="kv"><span>Mesures</span><b>${arr?.length || 0}</b></div>
    ${arr?.length ? `<button id="b-breset" class="qb warn">🧹 Reinicia l'historial d'aquest node</button>` : ""}
    <small class="dim">Només es mesura mentre l'app està connectada: els forats de la gràfica són estones sense connexió. La línia vermella és 3,4 V (bateria baixa). Es sincronitza amb el PC.</small></div>`;
}
function wireBattCard() {
  $("main").querySelectorAll("[data-bd]").forEach((b) => (b.onclick = () => { localStorage.setItem("mcb_batt_days", b.dataset.bd); render(); }));
  const iv = $("b-iv"); if (iv) iv.onchange = () => { localStorage.setItem("mcb_batt_iv", iv.value); render(); };
  const sel = $("b-node"); if (sel) sel.onchange = () => { S.battSel = sel.value; render(); };
  const br = $("b-breset"); if (br) br.onclick = () => {
    const k = S.battSel; if (!k || !confirm(`Esborrar l'historial de bateria de ${S.battN[k] || k}? (també del PC en sincronitzar)`)) return;
    S.battR[k] = now(); S.battH[k] = []; save("mcb_batt", S.battH); save("mcb_batt_reset", S.battR); render();
  };
}

// ---------------------------------------------------------------- mobil: pantalla encesa i "mantenir viva"
let wakeLock = null, aliveAudio = null;
async function applyWake() {
  try {
    if (load("mcb_wake", false) && document.visibilityState === "visible" && "wakeLock" in navigator) { if (!wakeLock) { wakeLock = await navigator.wakeLock.request("screen"); wakeLock.onrelease = () => (wakeLock = null); } }
    else if (wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch (e) {}
}
function silentWav() {
  const n = 8000, b = new ArrayBuffer(44 + n * 2), v = new DataView(b), w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); w(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true); v.setUint32(28, 16000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, "data"); v.setUint32(40, n * 2, true);
  return URL.createObjectURL(new Blob([b], { type: "audio/wav" }));
}
function applyAlive() {
  if (load("mcb_alive", false)) {
    if (!aliveAudio) { aliveAudio = new Audio(silentWav()); aliveAudio.loop = true; }
    aliveAudio.play().then(() => {
      try { navigator.mediaSession.metadata = new MediaMetadata({ title: "MCbutxaca", artist: S.connected ? "Connectat al node" : "Esperant connexió" }); } catch (e) {}
    }).catch(() => {});   // sense gest de l'usuari no pot sonar: ho tornem a provar al primer toc
  } else if (aliveAudio) { aliveAudio.pause(); }
}

// ---------------------------------------------------------------- dues converses: meitat dreta al PC
const WIDE = matchMedia("(min-width: 900px)");
const splitOn = () => !!(S.split && WIDE.matches);
function convTitle(o) {
  if (o.kind === "cons") { const c = S.contacts.find((x) => hex(x.publicKey, 6) === o.id); return "🖥 " + (c && isVirtual(c) ? "El meu node · " : "") + (c?.advName || o.id); }
  return o.kind === "ch" ? String(S.channels.find((c) => c.channelIdx === o.id)?.name ?? ("canal " + o.id)) : S.contacts.find((c) => hex(c.publicKey, 6) === o.id)?.advName || o.id;
}
function pickSplit(e) {
  const r = (e.currentTarget || e.target).getBoundingClientRect(), cur = S.open ? keyOf(S.open) : "";
  const items = [{ t: "Canals", dis: true }];
  S.channels.forEach((c) => { const o = { kind: "ch", id: c.channelIdx }; if (keyOf(o) !== cur) items.push({ t: "# " + c.name, f: () => setSplit(o) }); });
  const dms = Object.keys(S.msgs).filter((k) => k.startsWith("dm:") && k !== cur).sort((a, b) => lastAct(b) - lastAct(a)).slice(0, 12);
  const rooms = S.contacts.filter((c) => c.type === 3).map((c) => "dm:" + hex(c.publicKey, 6)).filter((k) => k !== cur && !dms.includes(k)).slice(0, 8);
  if (dms.length) { items.push({ t: "Directes", dis: true }); dms.forEach((k) => { const o = { kind: "dm", id: k.slice(3) }; items.push({ t: "👤 " + convTitle(o), f: () => setSplit(o) }); }); }
  if (rooms.length) { items.push({ t: "Sales", dis: true }); rooms.forEach((k) => { const o = { kind: "dm", id: k.slice(3) }; items.push({ t: "👥 " + convTitle(o), f: () => setSplit(o) }); }); }
  showMenu(r.right - 240, r.bottom + 4, items);
}
function setSplit(o) { if (S.split && keyOf(S.split) !== keyOf(o)) S.prevSplit = S.split; S.split = o; save("mcb_split", o); S.unread[keyOf(o)] = 0; persist(); render(); setTimeout(() => { const l = $("p2list"); if (l) l.scrollTop = l.scrollHeight; if (!IS_TOUCH) $("msgin2")?.focus(); }, 30); }
function msgHtml(x, i) {
  return `<div class="msg ${x.me ? "me" : ""}" data-mi="${i}">${x.me ? "" : `<b class="who">${esc(x.from)}</b>`}<div>${hl(x.text, "", true)}</div>
    <small>${hhmm(tShow(x))}${clkWarn(x)}${x.hops ? " · " + x.hops : ""}${x.snr != null ? " · SNR " + x.snr.toFixed(1) : ""}${x.n > 1 ? " · rebut ×" + x.n : ""}${x.st ? " · " + esc(x.st) : ""}</small></div>`;
}
function renderPane2(fromCons) {
  const p = $("pane2"); if (!p) return;
  const on = splitOn(); p.hidden = !on; document.body.classList.toggle("split", on);
  if (!on) return;
  const l = $("p2list"), ps = S.prevSplit && keyOf(S.prevSplit) !== keyOf(S.split) ? S.prevSplit : null;
  $("p2swap").classList.toggle("ph", !ps); $("p2swap").disabled = !ps; if (ps) $("p2swap").title = "Torna a: " + convTitle(ps);
  const un2 = ps ? S.unread[keyOf(ps)] || 0 : 0;
  $("p2sub").innerHTML = ps ? esc(convTitle(ps)) + (un2 ? ` <span class="ub">${un2}</span>` : "") : ""; $("p2sub").hidden = !ps;
  $("p2title").textContent = convTitle(S.split);
  if (S.split.kind === "cons") {
    p.querySelector(".p2comp").hidden = true; ["p2pick", "p2more"].forEach((i) => { $(i).classList.add("ph"); $(i).disabled = true; });
    if (!fromCons && l.dataset.cons !== S.split.id) {
      const c = S.contacts.find((x) => hex(x.publicKey, 6) === S.split.id);
      if (c && S.connected) openConsole(c); else { S.split = null; renderPane2(); }
    }
    return;
  }
  if (l.dataset.cons) { delete l.dataset.cons; l.classList.remove("cons"); l.innerHTML = ""; }
  p.querySelector(".p2comp").hidden = false; ["p2pick", "p2more"].forEach((i) => { $(i).classList.remove("ph"); $(i).disabled = false; });
  const k = keyOf(S.split), arr = S.msgs[k] || [];
  const near = l.scrollHeight - l.scrollTop - l.clientHeight < 80, prev = l.scrollTop;
  l.innerHTML = `<div class="p2msgs">${arr.length ? arr.map((x, i) => daySep(arr[i - 1], x) + msgHtml(x, i)).join("") : `<p class="dim center">Encara no hi ha missatges.</p>`}</div>`;
  l.querySelectorAll("[data-mi]").forEach((d) => (d.oncontextmenu = (e) => { e.preventDefault(); menuMsg(e, k, +d.dataset.mi); }));
  l.scrollTop = near || S.stick2 ? l.scrollHeight : prev; S.stick2 = false;
  S.unread[k] = 0;
  updCount2();
}
function updCount2() {
  const el = $("msgin2"); if (!el || !S.split) return;
  const n = utf8len(el.value), mx = maxBytes(S.split);
  $("count2").textContent = n + "/" + mx; $("count2").className = n > mx ? "bad" : "";
}

function keepScroll() {}
// Limit real: el text xifrat d'un missatge cap en 160 bytes (10 blocs AES), incloent 5 bytes de capçalera.
// Als canals, a més, hi va "NomDelNode: " davant del text. Comptem BYTES (accents = 2, emojis = 4).
const utf8len = (t) => new TextEncoder().encode(t || "").length;
function maxBytes(open = S.open) {
  if (open?.kind === "ch") return Math.max(20, 160 - 5 - utf8len(S.self?.name || "") - 2);
  return 155;
}
function updCount() {
  const n = utf8len($("msgin").value), mx = maxBytes();
  $("count").textContent = n + "/" + mx; $("count").className = n > mx ? "bad" : "";
  $("count").title = S.open?.kind === "ch" ? `Màxim ${mx} bytes: 160 menys el teu nom (${utf8len(S.self?.name || "")} bytes). Accents = 2, emojis = 4.` : "Màxim 155 bytes. Accents = 2, emojis = 4.";
}

// ---------------------------------------------------------------- inici
window.addEventListener("DOMContentLoaded", () => {
  takeSyncHash();
  addEventListener("hashchange", () => { takeSyncHash(); if (S.view === "node") render(); });   // QR escanejat amb l'app ja oberta
  setTimeout(() => autoSync("load"), 2000);
  setInterval(() => { if (document.visibilityState === "visible") autoSync("timer"); }, 180000);
  setInterval(() => { if (S.connected) presence(true); }, 60000);
  setInterval(wakeCheck, 15000);
  setInterval(advCheck, 60000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") wakeCheck(); });
  window.addEventListener("pagehide", () => { if (S.connected) { const c = syncCfg(); if (c?.last) try { fetch(c.last + "/presencia", { method: "POST", keepalive: true, headers: { "X-Token": c.token, "Content-Type": "application/json" }, body: JSON.stringify({ id: DEVID, nom: devNom(), node: S.device?.name || "", on: false }), targetAddressSpace: tas(c.last) }); } catch (e) {} } });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { autoSync("visible"); setTimeout(waitLoop, 3000); } });
  setTimeout(() => checkVersion(false), 6000);
  setInterval(() => checkVersion(false), 6 * 3600 * 1000);
  tabWatch();
  // enllaços dels missatges: sempre en una pestanya nova (a la mateixa es perdria la connexió Bluetooth)
  document.addEventListener("click", (e) => {
    const a = e.target.closest && e.target.closest("a.lnk"); if (!a) return;
    e.preventDefault(); window.open(a.href, "_blank", "noopener,noreferrer");
  });
  $("att").onclick = (e) => attMenu(e, $("msgin"), updCount);
  $("att2").onclick = (e) => attMenu(e, $("msgin2"), updCount2);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") autoSync("hidden"); });
  $("connbtn").onclick = () => ($("connbtn").classList.contains("busy") ? cancelConnect() : S.connected ? disconnect() : connect());
  $("node").style.cursor = "pointer"; $("node").title = "Informació del meu node";
  $("node").onclick = $("node").oncontextmenu = (e) => { e.preventDefault(); selfInfo(); };
  document.querySelectorAll("nav button").forEach((b) => (b.onclick = () => navTo(b.dataset.v)));
  $("pickbar-x").onclick = () => endPick(true);
  // qui té el focus: clic o focus dins de cada meitat
  document.addEventListener("pointerdown", (e) => { if (!splitOn()) return; if (e.target.closest("#pane2")) setFocus("R"); else if (e.target.closest("#col1")) setFocus("L"); }, true);
  document.addEventListener("focusin", (e) => { if (!splitOn()) return; if (e.target.closest("#pane2")) setFocus("R"); else if (e.target.closest("#col1")) setFocus("L"); });
  setFocus("L");
  $("send").onclick = () => sendMsg();
  $("send2").onclick = () => { S.stick2 = true; sendMsg(S.split, $("msgin2"), updCount2); };
  $("msgin2").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); S.stick2 = true; sendMsg(S.split, $("msgin2"), updCount2); } });
  $("msgin2").addEventListener("input", updCount2);
  $("p2close").onclick = () => { S.prevSplit = null; S.split = null; save("mcb_split", null); render(); };
  $("p2more").onclick = (e) => {
    const o = S.split; if (!o) return; const r = e.currentTarget.getBoundingClientRect(), ev = { clientX: r.right - 220, clientY: r.bottom + 4 };
    if (o.kind === "ch") menuChannel(ev, o.id);
    else if (o.kind === "dm") { const c = S.contacts.find((x) => hex(x.publicKey, 6) === o.id); if (c) menuContact(ev, c); }
  };
  $("p2sub").onclick = () => $("p2swap").click();
  $("p2swap").onclick = () => {
    const ps = S.prevSplit; if (!ps) return;
    if (ps.kind === "cons") { const c = S.contacts.find((x) => hex(x.publicKey, 6) === ps.id); if (c && S.connected) openConsole(c); return; }
    setSplit(ps);
  };
  $("p2pick").onclick = (e) => pickSplit(e);
  WIDE.addEventListener("change", render);
  applyWake();
  document.addEventListener("visibilitychange", applyWake);
  document.addEventListener("click", function once() { if (load("mcb_alive", false) && (!aliveAudio || aliveAudio.paused)) applyAlive(); }, true);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      const busy = !$("modal").hidden || !$("ctx").hidden;
      closeMenu(); $("modal").hidden = true;
      if (!busy && LISTV.includes(S.view)) {
        const a = document.activeElement;
        if (a && a.classList?.contains("search") && a.value) { a.value = ""; a.dispatchEvent(new Event("input", { bubbles: true })); return; }   // primer Esc: esborra la cerca
        if (a && a.tagName === "SELECT") return;
        backToConv();
      }
    }
    const q = $("q") || $("qr") || $("qc") || $("qs") || $("qm");
    if (q && (e.key === "F3" || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f"))) { e.preventDefault(); q.focus(); q.select(); }
  });
  document.addEventListener("click", (e) => { if (Date.now() - ctxOpenedAt > 350 && !$("ctx").contains(e.target)) closeMenu(); });
  document.addEventListener("contextmenu", (e) => {
    if (e.defaultPrevented) return;
    if (e.target.closest("input,textarea,#ctx,#modal")) return; // deixa el menu normal per copiar/enganxar
    e.preventDefault(); showMenu(e.clientX, e.clientY, generalItems());
  });
  $("main").addEventListener("scroll", closeMenu);
  $("modal").addEventListener("click", (e) => { if (e.target.id === "modal") $("modal").hidden = true; });

  // si el navegador recorda el node (permís ja donat), connecta sol en obrir
  (async () => {
    try {
      const want = localStorage.getItem("mcb_devname");
      if (!want || !navigator.bluetooth?.getDevices) return;
      const d = (await navigator.bluetooth.getDevices()).find((x) => x.name === want);
      if (!d || S.connected) return;
      S.device = d; S.manualDisc = false; setStatus("Connectant a " + d.name + "…");
      const tried = await autoAttempt(d);
      if (S.connected || S.manualDisc) return;
      if (!tried) { setStatus("Desconnectat"); render(); toast(d.name + " no s'anuncia: és fora d'abast o el té un altre aparell. Toca Connecta quan vulguis.", false, 6000); return; }
      setTimeout(() => { if (!S.connected && !S.manualDisc && !recT) { abandonConn(); setStatus("Desconnectat"); render(); } }, 20000);
    } catch (e) {}
  })();

  // botó enrere d'Android: navega dins l'app en lloc de sortir (sortir talla el Bluetooth)
  let lastBack = 0;
  // Chrome salta les entrades d'historial creades sense un toc de l'usuari (i llavors enrere tanca l'app):
  // per aixo la trampa s'arma (i es rearma) dins de cada toc o tecla, que si compten com a gest
  history.replaceState({ mcb: 0 }, "");
  const armBack = () => { if (history.state?.mcb !== 1) history.pushState({ mcb: 1 }, ""); };
  document.addEventListener("click", armBack, true);
  document.addEventListener("keydown", armBack, true);
  addEventListener("popstate", () => {
    if (!$("ctx").hidden) closeMenu();
    else if (!$("modal").hidden) $("modal").hidden = true;
    else if (S.view === "conv") go(S.open?.kind === "dm" ? "directes" : "canals");
    else if (S.view !== "canals") go("canals");
    else if (Date.now() - lastBack < 2500) { history.back(); return; }
    else { lastBack = Date.now(); toast(S.connected ? "Torna a prémer enrere per sortir (es tallarà el Bluetooth)" : "Torna a prémer enrere per sortir"); }
    history.pushState({ mcb: 1 }, "");
  });

  // en tornar a l'app, si s'ha tallat la connexio, reconnecta de seguida
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && !S.connected && S.device && !S.manualDisc) autoReconnect(0);
  });
  $("msgin").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); sendMsg(); } });
  $("msgin").addEventListener("input", updCount);
  setInterval(() => { if (S.connected) { refreshBattery().then(render); drainMessages(); } }, 120000);
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  const hv = document.documentElement.dataset.version;
  $("ver").textContent = "v" + VERSION;
  if (hv !== VERSION) { $("ver").textContent += " ⚠"; toast("Versions barrejades: index.html " + (hv || "antic") + " i app.js " + VERSION + ". Copia tots els fitxers.", true); }
  render();
});
