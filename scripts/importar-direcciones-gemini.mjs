// Importa las direcciones que Gemini reescribió y verificó en Google Maps (scripts/data/gemini_lote_*.json).
// Gemini NO entrega coordenadas, así que el punto lo calcula este script con OpenStreetMap usando la dirección completa que mostró Maps
// (calle, número, colonia, CP, municipio). Nada de lo que diga el modelo se guarda sin pasar estas validaciones:
//   1) verificada_en_maps = true, confianza alta o media y maps_direccion no vacío
//   2) la calle de maps_direccion se parece al texto original de la clienta (descarta comercios y otras calles)
//   3) OpenStreetMap devuelve un punto de calle/colonia cuya calle se parece a la de Maps
//   4) el punto cae a ≤ 50 km de la sucursal de la clienta
// Uso:  node scripts/importar-direcciones-gemini.mjs            → simula y escribe scripts/data/gemini_resultado.json
//       node scripts/importar-direcciones-gemini.mjs --aplicar  → actualiza SOLO filas que siguen 'sin_ubicar'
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
const METEPEC = process.argv.includes("--metepec"); // lotes de Metepec: metepec_gemini_N.json + metepec_n_estable.json (varias fichas por texto) → metepec_gemini_resultado.json
const excluir = new Set(((process.argv.find((x) => x.startsWith("--excluir=")) || "").slice(10).split(",")).filter(Boolean).map(Number)); // --excluir=104,22 → esas direcciones (n) no se aplican
const H = { apikey: process.env.VITE_SUPABASE_KEY, Authorization: "Bearer " + process.env.VITE_SUPABASE_KEY, "Content-Type": "application/json" };
const REST = process.env.VITE_SUPABASE_URL + "/rest/v1/";

// ── utilidades de texto ──
const sinAcento = (s) => String(s || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const lev = (a, b) => { const m = a.length, n = b.length, d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 1; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[m][n]; };
const VACIAS = new Set(["calle", "avenida", "privada", "cerrada", "colonia", "ciudad", "mexico", "estado", "edo", "del", "los", "las", "norte", "sur", "oriente", "poniente", "andador", "calzada", "boulevard", "bulevard", "residencial", "fraccionamiento", "unidad", "conjunto", "primera", "segunda", "tercera", "cdmx", "cdad", "cda", "priv", "gral"]);
const claves = (t) => sinAcento(t).replace(/[^a-z\s]/g, " ").split(/\s+/).filter((w) => w.length >= 4 && !VACIAS.has(w));
const parecido = (a, b) => { const q = claves(a), f = claves(b); if (!q.length || !f.length) return 0;
  return q.filter((w) => f.some((x) => lev(w, x) <= (w.length >= 10 ? 3 : w.length >= 8 ? 2 : w.length >= 5 ? 1 : 0))).length / q.length; };
const PREFIJOS = /\b(calle|avenida|av|c|cda|cerrada|privada|priv|andador|calzada|boulevard|bulevard|blvd|callejon|circuito|prolongacion|prol|norte|nte|sur|oriente|ote|poniente|pte)\b\.?/g;
const compacto = (t) => sinAcento(t).replace(PREFIJOS, " ").replace(/[^a-z]/g, "");
// 1 si el nombre de calle (sin prefijo, números ni espacios) aparece dentro del otro texto (mín. 4 letras)
const contiene = (calle, otro) => { const a = compacto(calle), b = compacto(otro); return a.length >= 4 && (b.includes(a) || (b.length >= 4 && a.includes(b))) ? 1 : 0; };
const palabraLarga = (calle, otro) => { const f = claves(otro); return claves(calle).some((w) => w.length >= 6 && f.some((x) => lev(w, x) <= (w.length >= 10 ? 3 : w.length >= 8 ? 2 : 1))); };
const calleDe = (dir) => String(dir).split(",")[0]; // "Av Tecamachalco 263" (la calle y número van antes de la primera coma)

const SUC = { Coapa: [19.3054, -99.1271], Polanco: [19.4316, -99.1788], Valle: [19.3863, -99.1694], Metepec: [19.2680, -99.5746], Oriente: [19.3987, -99.0976] };
const km = ([a, b], [c, d]) => { const r = Math.PI / 180, x = (d - b) * r * Math.cos(((a + c) / 2) * r), y = (c - a) * r; return Math.sqrt(x * x + y * y) * 6371; };

// ── OpenStreetMap (Nominatim), 1 consulta por segundo, con caché ──
const cacheFile = path.join(root, ".cache", "geocache.json");
fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
const cache = fs.existsSync(cacheFile) ? JSON.parse(fs.readFileSync(cacheFile, "utf8")) : {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ultima = 0;
async function nominatim(q) {
  if (q in cache) return cache[q];
  const espera = 1100 - (Date.now() - ultima); if (espera > 0) await sleep(espera);
  ultima = Date.now();
  const url = "https://nominatim.openstreetmap.org/search?" + new URLSearchParams({ q, format: "jsonv2", addressdetails: "1", limit: "3", countrycodes: "mx", viewbox: "-99.95,19.80,-98.80,19.00", bounded: "1" });
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers: { "User-Agent": "cire-sistema-geocoder/1.0", "Accept-Language": "es" }, signal: AbortSignal.timeout(20000) });
      if (r.status === 429) { await sleep(5000); continue; }
      cache[q] = await r.json(); return cache[q];
    } catch { await sleep(2000); }
  }
  cache[q] = []; return [];
}
const precision = (r) => { const t = r.addresstype || "", c = r.category || r.class || "";
  if (["house", "building", "road", "residential", "pedestrian", "tertiary", "secondary", "primary", "service", "unclassified"].includes(t) || c === "highway" || c === "building") return "calle";
  return ["suburb", "neighbourhood", "quarter", "village", "hamlet"].includes(t) ? "colonia" : "alcaldia"; };

async function ubicar(maps, sucursal) {
  const calle = calleDe(maps);
  const base = maps.replace(/\bCDMX\b/gi, "Ciudad de México").replace(/\bMéx\.?/g, "Estado de México").replace(/\bCda\.?\b/gi, "Cerrada").replace(/\bAv\.?\b/g, "Avenida").replace(/\bC\.\s/g, "Calle ").replace(/\bCdad\.?\b/gi, "Ciudad");
  const cp = (maps.match(/\b\d{5}\b/) || [])[0];
  const partes = base.split(",").map((x) => x.trim());
  const intentos = [...new Set([base + ", México", partes.slice(0, 3).join(", ") + ", México", calle + (cp ? ", " + cp : "") + ", México"])];
  for (const q of intentos) {
    for (const r of await nominatim(q)) {
      const a = r.address || {}, pr = precision(r);
      const calleOSM = a.road || a.pedestrian || r.name || "";
      const sim = pr === "calle" ? Math.max(parecido(calle, calleOSM), contiene(calle, calleOSM)) : parecido(partes.slice(1, 3).join(" "), [a.suburb, a.neighbourhood, a.city_district].filter(Boolean).join(" "));
      if (sim < 0.6) continue;
      // el punto debe estar en la zona que dijo Maps: coincide el CP, o la colonia/municipio de Maps aparece en lo que devuelve OSM
      // (evita la misma calle en otro municipio; OSM a veces trae un CP vecino, por eso basta una de las dos señales)
      const zona = partes.slice(1).join(" ").replace(/\b\d{5}\b/g, "").replace(/Ciudad de México|Estado de México|CDMX|Méx\.?/gi, "");
      const okZona = parecido(zona, r.display_name) >= 0.4, okCP = !!cp && a.postcode === cp;
      if (!(okZona || okCP)) continue;
      const lat = +r.lat, lng = +r.lon;
      if (SUC[sucursal] && km(SUC[sucursal], [lat, lng]) > 50) continue;
      return { lat: +lat.toFixed(6), lng: +lng.toFixed(6), geo_precision: pr, colonia: a.suburb || a.neighbourhood || a.quarter || null,
        alcaldia: a.city_district || a.borough || a.municipality || a.county || a.city || null, estado: a.state || null, cp: a.postcode || cp || null,
        encontrado: r.display_name.slice(0, 90), consulta: q };
    }
  }
  return null;
}

// Consulta de la vía B: la calle de direccion_limpia + los campos que Gemini dio por separado (a veces la alcaldía solo viene en su campo, no en el texto)
const componer = (g) => [calleDe(g.direccion_limpia), g.colonia, g.alcaldia_municipio, g.estado, g.cp].filter(Boolean).join(", ");

// ── proceso ──
const mapa = METEPEC
  ? new Map(JSON.parse(fs.readFileSync(path.join(dataDir, "metepec_n_estable.json"), "utf8")).map((m) => [m.n, { n: m.n, id: m.ids[0], ids: m.ids, direccion: m.texto, sucursal: "Metepec" }]))
  : new Map(JSON.parse(fs.readFileSync(path.join(dataDir, "direcciones_n_estable.json"), "utf8")).map((m) => [m.n, m]));
const RE_LOTE = METEPEC ? /^metepec_gemini_\d+\.json$/ : /^gemini_lote_\d+\.json$/;
// Los lotes se leen en orden numérico; si una dirección (n) aparece en varios lotes (reintentos), vale la del lote más reciente.
const porN = new Map();
for (const f of fs.readdirSync(dataDir).filter((f) => RE_LOTE.test(f)).sort((a, b) => parseInt(a.match(/\d+/)[0]) - parseInt(b.match(/\d+/)[0])))
  for (const g of JSON.parse(fs.readFileSync(path.join(dataDir, f), "utf8"))) porN.set(g.n, g);
const gem = [...porN.values()];
console.log(`${gem.length} direcciones devueltas por Gemini (${fs.readdirSync(dataDir).filter((f) => RE_LOTE.test(f)).length} lote(s))`);

const out = [], resumen = {};
const cuenta = (k) => (resumen[k] = (resumen[k] || 0) + 1);
for (const g of gem) {
  const orig = mapa.get(g.n);
  if (!orig) { cuenta("n desconocido"); continue; }
  const base = { n: g.n, id: orig.id, ids: orig.ids || [orig.id], original: orig.direccion, maps: g.maps_direccion || "", confianza_gemini: g.confianza };
  let u = null, via = null, motivo = "";
  // Vía A: Gemini la verificó en Google Maps (alta/media) → se ubica con la dirección completa de Maps
  if (g.verificada_en_maps && g.maps_direccion && ["alta", "media"].includes(g.confianza)) {
    if (parecido(calleDe(g.maps_direccion), orig.direccion) < 0.5 && !contiene(calleDe(g.maps_direccion), orig.direccion) && !palabraLarga(calleDe(g.maps_direccion), orig.direccion)) motivo = "la calle de Maps no se parece a lo que escribió la clienta (¿comercio u otra calle?)";
    else { u = await ubicar(g.maps_direccion, orig.sucursal); via = "gemini_maps+osm"; if (!u) motivo = "OpenStreetMap no encontró un punto confiable con la dirección de Maps"; }
  }
  // Vía B: Gemini no la verificó, pero su texto corregido trae colonia o municipio y la calle corregida se parece a lo que escribió la clienta
  // → se busca el texto corregido en OpenStreetMap con las mismas validaciones (calle parecida + zona coincide + ≤50 km de la sucursal)
  if (!u && (g.colonia || g.alcaldia_municipio) && (parecido(calleDe(g.direccion_limpia), orig.direccion) >= 0.5 || contiene(calleDe(g.direccion_limpia), orig.direccion) || palabraLarga(calleDe(g.direccion_limpia), orig.direccion))) {
    u = await ubicar(componer(g), orig.sucursal); via = "gemini_texto+osm";
    if (!u) motivo = motivo || "OpenStreetMap no encontró la dirección corregida";
  }
  if (!u) { out.push({ ...base, estado_proceso: "descartada: " + (motivo || "Gemini no la verificó y su texto no trae colonia ni municipio")}); cuenta(motivo ? "sin punto confiable" : "sin zona/sin verificar"); continue; }
  out.push({ ...base, ...u, via, colonia: u.colonia || g.colonia || null, alcaldia: u.alcaldia || g.alcaldia_municipio || null, estado_proceso: "lista" }); cuenta("lista (" + via + ")");
}
fs.writeFileSync(cacheFile, JSON.stringify(cache));
fs.writeFileSync(path.join(dataDir, METEPEC ? "metepec_gemini_resultado.json" : "gemini_resultado.json"), JSON.stringify(out, null, 1));
console.log("Resumen:", resumen);
for (const r of out.filter((x) => x.estado_proceso === "lista")) console.log(`  ✓ n${r.n} ${r.via === "gemini_texto+osm" ? "~" : " "}[${r.geo_precision}] ${r.original.slice(0, 34).padEnd(34)} → ${r.encontrado}`);
for (const r of out.filter((x) => x.estado_proceso !== "lista" && !/no trae colonia/.test(x.estado_proceso))) console.log(`  ✗ n${r.n} ${r.original.slice(0, 34).padEnd(34)} ${r.estado_proceso}`);

if (aplicar) {
  let n = 0;
  for (const r of out.filter((x) => x.estado_proceso === "lista" && !excluir.has(x.n))) {
    const campos = { lat: r.lat, lng: r.lng, geo_precision: r.geo_precision, geo_fuente: r.via, colonia: r.colonia, alcaldia: r.alcaldia, estado: r.estado, cp: r.cp, geo_actualizado: new Date().toISOString() };
    // el filtro geo_precision=eq.sin_ubicar garantiza que NUNCA se pisa una ubicación que ya existe
    for (const id of r.ids || [r.id]) { // un texto puede ser de varias fichas de la misma clienta
      const res = await fetch(REST + `clientas?id=eq.${id}&geo_precision=eq.sin_ubicar`, { method: "PATCH", headers: H, body: JSON.stringify(campos) });
      if (res.ok) n++; else console.log("error", id, await res.text());
    }
  }
  console.log(`Actualizadas en la base: ${n}`);
}
