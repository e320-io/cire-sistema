// Ubica A NIVEL DE ZONA (colonia o municipio) las direcciones que siguen 'sin_ubicar' después de Gemini (scripts/data/gemini_lote_*.json).
// El punto es el centro de la colonia / municipio en OpenStreetMap, NO la casa: se guarda con geo_precision 'colonia' (o 'alcaldia' si solo hay municipio)
// y geo_fuente 'gemini_zona'. El mapa ya pinta estos puntos más tenues; los de 'alcaldia' solo salen con el botón de ubicaciones aproximadas.
// Reglas: la zona solo se acepta si (a) Gemini verificó la dirección en Maps, o (b) la colonia/municipio aparece en el texto que escribió la clienta;
// además OSM debe devolver esa zona (nombre parecido o mismo C.P.) y caer a ≤ 50 km de la sucursal.
// Uso: node scripts/ubicar-por-zona.mjs [--excluir=104,22]            → simula (escribe scripts/data/zona_resultado.json)
//      node scripts/ubicar-por-zona.mjs --aplicar [--excluir=...]      → actualiza SOLO filas que siguen 'sin_ubicar'
// Deshacer: update clientas set lat=null, lng=null, geo_precision='sin_ubicar', geo_fuente=null where geo_fuente='gemini_zona';
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const dataDir = path.join(root, "scripts", "data");
for (const f of [".env.local", ".env"]) {
  const p = path.join(root, f); if (!fs.existsSync(p)) continue;
  for (const l of fs.readFileSync(p, "utf8").split("\n")) { const m = l.match(/^\s*([\w.-]+)\s*=\s*(.*)\s*$/); if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, ""); }
}
const aplicar = process.argv.includes("--aplicar");
const METEPEC = process.argv.includes("--metepec"); // lotes metepec_gemini_N.json + metepec_n_estable.json; sucursal Metepec; geo_fuente metepec_gemini_zona
const excluir = new Set((process.argv.find((x) => x.startsWith("--excluir=")) || "").slice(10).split(",").filter(Boolean).map(Number));
const H = { apikey: process.env.VITE_SUPABASE_KEY, Authorization: "Bearer " + process.env.VITE_SUPABASE_KEY, "Content-Type": "application/json" };
const REST = process.env.VITE_SUPABASE_URL + "/rest/v1/";
const POLANCO = METEPEC ? [19.268, -99.5746] : [19.4336, -99.1905]; // centro de la sucursal (≤ 50 km)
const SUCURSAL = METEPEC ? "Metepec" : "Polanco", FUENTE = METEPEC ? "metepec_gemini_zona" : "gemini_zona";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sinAcento = (s) => String(s || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const palabras = (t) => sinAcento(t).replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w.length >= 4 && !["ciudad", "mexico", "estado", "colonia", "seccion", "secc", "de", "baz"].includes(w));
const contieneZona = (zona, texto) => { const z = palabras(zona), t = sinAcento(texto); return z.length > 0 && z.every((w) => t.includes(w)); };
const km = ([a, b], [c, d]) => { const R = 6371, p = Math.PI / 180, x = Math.sin((c - a) * p / 2) ** 2 + Math.cos(a * p) * Math.cos(c * p) * Math.sin((d - b) * p / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
const cache = {};
async function nominatim(q) {
  if (cache[q]) return cache[q];
  const url = "https://nominatim.openstreetmap.org/search?" + new URLSearchParams({ q, format: "jsonv2", addressdetails: "1", limit: "3", countrycodes: "mx", viewbox: METEPEC ? "-99.95,19.60,-99.25,19.00" : "-99.75,19.80,-98.80,19.00", bounded: "1" });
  for (let i = 0; i < 3; i++) {
    try { const r = await fetch(url, { headers: { "User-Agent": "cire-sistema-geocoder/1.0", "Accept-Language": "es" }, signal: AbortSignal.timeout(20000) });
      if (r.status === 429) { await sleep(5000); continue; }
      cache[q] = await r.json(); await sleep(1100); return cache[q]; } catch { await sleep(2000); }
  }
  return (cache[q] = []);
}

// lotes: el más reciente gana por n
const porN = new Map();
for (const f of fs.readdirSync(dataDir).filter((f) => (METEPEC ? /^metepec_gemini_\d+\.json$/ : /^gemini_lote_\d+\.json$/).test(f)).sort((a, b) => parseInt(a.match(/\d+/)[0]) - parseInt(b.match(/\d+/)[0])))
  for (const g of JSON.parse(fs.readFileSync(path.join(dataDir, f), "utf8"))) porN.set(g.n, g);
const estable = new Map(JSON.parse(fs.readFileSync(path.join(dataDir, METEPEC ? "metepec_n_estable.json" : "direcciones_n_estable.json"), "utf8")).map((m) => METEPEC ? [m.n, { id: m.ids[0], ids: m.ids, direccion: m.texto }] : [m.n, m]));

const res = await fetch(REST + `clientas?select=id,direccion&sucursal_nombre=eq.${SUCURSAL}&geo_precision=eq.sin_ubicar&limit=1000`, { headers: H });
const pendientes = new Map((await res.json()).map((r) => [r.id, r.direccion]));
const out = [];
for (const [n, m] of estable) {
  if (!pendientes.has(m.id) || excluir.has(n) || !porN.has(n)) continue;
  const g = porN.get(n), original = pendientes.get(m.id);
  const zonaTxt = [g.colonia, g.alcaldia_municipio].filter(Boolean).join(" ");
  const enTexto = contieneZona(g.colonia, original) || contieneZona(g.alcaldia_municipio, original);
  const r = { n, id: m.id, ids: m.ids || [m.id], original, colonia: g.colonia, municipio: g.alcaldia_municipio, cp: g.cp, verificada: g.verificada_en_maps };
  if (!zonaTxt && !g.cp) { out.push({ ...r, resultado: "sin zona utilizable" }); continue; }
  if (!g.verificada_en_maps && !enTexto) { out.push({ ...r, resultado: "zona inventada por Gemini (no está en el texto de la clienta)" }); continue; }
  const soloMunicipio = !g.colonia && !g.cp;
  const consultas = [
    g.colonia && [g.colonia, g.alcaldia_municipio, g.estado, g.cp, "México"].filter(Boolean).join(", "),
    g.colonia && [g.colonia, g.alcaldia_municipio, g.estado, "México"].filter(Boolean).join(", "),
    !g.colonia && g.cp && [g.cp, g.alcaldia_municipio, g.estado, "México"].filter(Boolean).join(", "),
    soloMunicipio && [g.alcaldia_municipio, g.estado, "México"].filter(Boolean).join(", "),
  ].filter(Boolean);
  let hit = null;
  for (const q of consultas) {
    for (const x of await nominatim(q)) {
      const a = x.address || {};
      const okNombre = g.colonia ? contieneZona(g.colonia, x.display_name) : contieneZona(g.alcaldia_municipio, x.display_name);
      const okCP = g.cp && a.postcode === g.cp;
      if (!(okNombre || okCP)) continue;
      if (km(POLANCO, [+x.lat, +x.lon]) > 50) continue;
      hit = { lat: +(+x.lat).toFixed(6), lng: +(+x.lon).toFixed(6), geo_precision: g.colonia || ["suburb", "neighbourhood", "quarter", "village", "hamlet", "town"].includes(x.addresstype) ? "colonia" : "alcaldia", encontrado: x.display_name.slice(0, 90),
        colonia: g.colonia || null, alcaldia: g.alcaldia_municipio || null, estado_geo: g.estado || null, cp: g.cp || a.postcode || null };
      break;
    }
    if (hit) break;
  }
  out.push(hit ? { ...r, resultado: "lista", ...hit } : { ...r, resultado: "OSM no devolvió esa zona" });
}
fs.writeFileSync(path.join(dataDir, "zona_resultado.json"), JSON.stringify(out, null, 1));
const cuenta = {}; for (const r of out) cuenta[r.resultado] = (cuenta[r.resultado] || 0) + 1;
console.log("Resumen:", cuenta);
for (const r of out.filter((x) => x.resultado === "lista")) console.log(`  ✓ n${r.n} [${r.geo_precision}] ${String(r.original).slice(0, 34).padEnd(34)} → ${r.encontrado}`);
for (const r of out.filter((x) => x.resultado !== "lista")) console.log(`  ✗ n${r.n} ${String(r.original).slice(0, 34).padEnd(34)} ${r.resultado}`);

if (aplicar) {
  let n = 0;
  for (const r of out.filter((x) => x.resultado === "lista")) {
    const campos = { lat: r.lat, lng: r.lng, geo_precision: r.geo_precision, geo_fuente: FUENTE, colonia: r.colonia, alcaldia: r.alcaldia, estado: r.estado_geo, cp: r.cp, geo_actualizado: new Date().toISOString() };
    for (const id of r.ids || [r.id]) {
      const resp = await fetch(REST + `clientas?id=eq.${id}&geo_precision=eq.sin_ubicar`, { method: "PATCH", headers: H, body: JSON.stringify(campos) });
      if (resp.ok) n++; else console.log("error", id, await resp.text());
    }
  }
  console.log(`Actualizadas: ${n}`);
}
