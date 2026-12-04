// (Variante con Nominatim/OpenStreetMap de ubicar-photon.mjs.) Ubica con Photon las fichas de una sucursal (--sucursal=Metepec|Valle|…). Segundo intento para las fichas de Metepec que siguen 'sin_ubicar' con dirección escrita: Photon (buscador gratuito sobre OpenStreetMap que tolera
// errores de ortografía), con preferencia por el valle de Toluca. Validaciones: la calle encontrada se parece a la escrita, es un punto de calle/número
// y queda a ≤ 50 km de Metepec. Solo acepta CALLE (nunca el centro del municipio). Caché en .cache/photon-metepec.json (se puede interrumpir y reanudar).
// Uso: node scripts/ubicar-metepec-photon.mjs [--excluir=<n texto>]            → simula y escribe scripts/data/metepec_photon.json (NO toca la base)
//      node scripts/ubicar-metepec-photon.mjs --aplicar [--excluir=...]        → actualiza SOLO filas que siguen 'sin_ubicar' (geo_fuente 'metepec_photon')
// Deshacer: update clientas set lat=null,lng=null,geo_precision='sin_ubicar',geo_fuente=null where geo_fuente='<sucursal>_nominatim';
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
for (const f of [".env.local", ".env"]) {
  const p = path.join(root, f); if (!fs.existsSync(p)) continue;
  for (const l of fs.readFileSync(p, "utf8").split("\n")) { const m = l.match(/^\s*([\w.-]+)\s*=\s*(.*)\s*$/); if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, ""); }
}
const aplicar = process.argv.includes("--aplicar");
const SUC = (process.argv.find((x) => x.startsWith("--sucursal=")) || "--sucursal=Metepec").slice(11), SLUG = SUC.toLowerCase();
const CENTROS = { Metepec: [19.268, -99.5746], Valle: [19.3863, -99.1694], Coapa: [19.3054, -99.1271], Polanco: [19.4316, -99.1788], Oriente: [19.3987, -99.0976] };
const LIMITE_KM = SUC === "Metepec" ? 30 : 45; // CDMX/Edomex son más extensos que el valle de Toluca
const excluir = ((process.argv.find((x) => x.startsWith("--excluir=")) || "").slice(10).split("|")).filter(Boolean).map((x) => x.toLowerCase());
const H = { apikey: process.env.VITE_SUPABASE_KEY, Authorization: "Bearer " + process.env.VITE_SUPABASE_KEY, "Content-Type": "application/json" };
const REST = process.env.VITE_SUPABASE_URL + "/rest/v1/";
const dataDir = path.join(root, "scripts", "data"), cacheFile = path.join(root, ".cache", `nominatim-${SLUG}.json`);
fs.mkdirSync(dataDir, { recursive: true }); fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
const cache = fs.existsSync(cacheFile) ? JSON.parse(fs.readFileSync(cacheFile, "utf8")) : {};
const METEPEC = CENTROS[SUC];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const km = ([a, b], [c, d]) => { const r = Math.PI / 180, x = (d - b) * r * Math.cos(((a + c) / 2) * r), y = (c - a) * r; return Math.sqrt(x * x + y * y) * 6371; };
const sinAcento = (s) => String(s || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const lev = (a, b) => { const p = Array.from({ length: b.length + 1 }, (_, j) => j); for (let i = 1; i <= a.length; i++) { let prev = p[0]; p[0] = i; for (let j = 1; j <= b.length; j++) { const t = p[j]; p[j] = Math.min(p[j] + 1, p[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; } } return p[b.length]; };
const VACIAS = new Set(["calle", "avenida", "privada", "cerrada", "colonia", "ciudad", "mexico", "estado", "edo", "del", "los", "las", "norte", "sur", "oriente", "poniente", "andador", "calzada", "boulevard", "bulevard", "fraccionamiento", "fracc", "unidad", "conjunto", "primera", "segunda", "tercera", "cdmx", "cda", "priv", "paseo", "carretera", "camino", "metepec", "toluca", "santa", "san", "sta"]);
const claves = (t) => sinAcento(t).replace(/[^a-z\s]/g, " ").split(/\s+/).filter((w) => w.length >= 4 && !VACIAS.has(w));
const parecido = (a, b) => { const q = claves(a), f = claves(b); if (!q.length || !f.length) return 0; return q.filter((w) => f.some((x) => lev(w, x) <= (w.length >= 10 ? 3 : w.length >= 8 ? 2 : w.length >= 5 ? 1 : 0))).length / q.length; };
const compacto = (t) => sinAcento(t).replace(/\b(calle|avenida|av|c|cda|cerrada|privada|priv|andador|calzada|calz|boulevard|blvd|callejon|circuito|cto|prolongacion|prol|paseo|carretera|camino|norte|nte|sur|oriente|ote|poniente|pte)\b\.?/g, " ").replace(/[^a-z]/g, "");
const contiene = (a, b) => { const x = compacto(a), y = compacto(b); return x.length >= 4 && (y.includes(x) || (y.length >= 4 && x.includes(y))); };

// limpia y expande abreviaturas del texto de recepción
function limpiar(t) {
  return t.replace(/\bav\.?\s*(?=[a-záéíóúñ])/gi, "Avenida ").replace(/\bcda\.?\s*/gi, "Cerrada ").replace(/\bpriv\.?\s*/gi, "Privada ").replace(/\bblvrd?\.?-?\s*|\bblvd\.?\s*/gi, "Boulevard ")
    .replace(/\bcalz\.?\s*/gi, "Calzada ").replace(/\bcto\.?\s*/gi, "Circuito ").replace(/\bprol\.?\s*/gi, "Prolongación ").replace(/\bfracc?\.?\s*/gi, "Fraccionamiento ")
    .replace(/\bcol\.?\s*/gi, "Colonia ").replace(/\bs\/n\b|\bsn\b/gi, " ").replace(/#|\bno\.?\s*(?=\d)|\bn[uú]m\.?\s*(?=\d)/gi, " ").replace(/\s+/g, " ").replace(/\s*,\s*/g, ", ").trim();
}
const calleDe = (t) => limpiar(t).split(/,|\bcolonia\b|\bfraccionamiento\b|\bcol\b/i)[0].replace(/\b\d+[a-z]?\b/gi, " ").trim();

let ultimaNom = 0;
async function photon(q) { // (nombre heredado) consulta a Nominatim, máx. 1 por segundo
  if (q in cache) return cache[q];
  const vb = SUC === "Metepec" ? "-99.95,19.60,-99.25,19.00" : "-99.45,19.65,-98.85,19.10";
  const url = "https://nominatim.openstreetmap.org/search?" + new URLSearchParams({ q, format: "jsonv2", addressdetails: "1", limit: "6", countrycodes: "mx", viewbox: vb, bounded: "1", "accept-language": "es" });
  for (let i = 0; i < 3; i++) {
    try {
      const espera = 1100 - (Date.now() - ultimaNom); if (espera > 0) await sleep(espera); ultimaNom = Date.now();
      const r = await fetch(url, { headers: { "User-Agent": "cire-sistema-geocoder/1.0" }, signal: AbortSignal.timeout(20000) });
      if (r.status === 429) { await sleep(5000); continue; }
      if (!r.ok) throw new Error("Nominatim " + r.status);
      const j = await r.json();
      // se adapta al formato de Photon que usa el resto del script: { properties, geometry }
      cache[q] = j.map((x) => ({ geometry: { coordinates: [+x.lon, +x.lat] }, properties: { street: x.address?.road || x.address?.pedestrian || (x.class === "highway" ? x.name : ""), osm_key: x.class, name: x.name,
        housenumber: x.address?.house_number, district: x.address?.suburb || x.address?.neighbourhood || x.address?.quarter, locality: x.address?.city_district, city: x.address?.city || x.address?.town || x.address?.municipality,
        county: x.address?.county, state: x.address?.state, postcode: x.address?.postcode, countrycode: "MX" } }));
      return cache[q];
    } catch (e) { if (i === 2) throw e; await sleep(2000); }
  }
}

// La calle encontrada debe ser la que escribió la clienta, no solo compartir una palabra:
//  - la PRIMERA palabra significativa de lo escrito debe estar en la calle encontrada (tolerando erratas)
//  - al menos 60% de las palabras escritas están en la calle encontrada, y la calle encontrada no es mucho más larga (evita "Santa Cruz" en una carretera larga)
//  - si el texto empieza con un número de calle ("1ero de mayo", "5 de febrero"), ese mismo número debe aparecer en la calle encontrada
function calleValida(texto, calle, calleF) {
  const q = claves(calle), f = claves(calleF); if (!q.length || !f.length) return false;
  const tol = (w) => (w.length >= 10 ? 3 : w.length >= 8 ? 2 : w.length >= 5 ? 1 : 0);
  if (!f.some((x) => lev(q[0], x) <= tol(q[0]))) return false;
  if (parecido(calle, calleF) < 0.6) return false;
  if (f.length > q.length && q.length / f.length < 0.5) return false;
  const lead = limpiar(texto).match(/^(\d+)\s*(?:o|ro|ero|ra|da|a|er|do|°|º)?\s+(?:de|del)\b/i);
  if (lead && !new RegExp("\\b" + lead[1] + "\\b").test(calleF)) return false;
  return true;
}

async function ubicar(texto) {
  const calle = calleDe(texto), limpio = limpiar(texto);
  if (claves(calle).length === 0 && compacto(calle).length < 4) return { ok: false, motivo: "sin nombre de calle utilizable" };
  const zonas = SUC === "Metepec"
    ? (/toluca|lerma|atenco|zinacantepec|calimaya|mexicaltzingo|tenango|ocoyoacac|almoloya|xonacatl|temoaya|tianguistenco|metepec/i.test(texto) ? [""] : [", Metepec, Estado de México", ", Toluca, Estado de México", ""])
    : (/edo\.?\s*mex|estado de m|ecatepec|naucalpan|tlalnepantla|neza|nezahualc|chalco|ixtapaluca|texcoco/i.test(texto) ? [", Estado de México", ""] : [", Ciudad de México", ", Estado de México", ""]);
  for (const z of zonas) {
    const q = limpio + z;
    let lista; try { lista = await photon(q); } catch (e) { return { ok: false, error: true, motivo: e.message }; }
    for (const f of lista) {
      const p = f.properties || {}, [lng, lat] = f.geometry.coordinates;
      if (p.countrycode && p.countrycode !== "MX") continue;
      const calleF = p.street || (p.osm_key === "highway" ? p.name : "");
      if (!calleF) continue;
      if (SUC === "Metepec" && /mexico city|ciudad de m/i.test(p.state || "")) continue; // el valle de Toluca no incluye la CDMX
      if (!calleValida(texto, calle, calleF)) continue;
      if (km(METEPEC, [lat, lng]) > LIMITE_KM) continue;
      return { ok: true, lat: +lat.toFixed(6), lng: +lng.toFixed(6), geo_precision: "calle", colonia: p.district || p.locality || null, alcaldia: p.city || p.county || null, cp: p.postcode || null,
        encontrado: [calleF, p.housenumber, p.district || p.locality, p.city || p.county, p.postcode].filter(Boolean).join(", ").slice(0, 100), consulta: q };
    }
  }
  return { ok: false, motivo: "Photon no encontró esa calle en el valle" };
}

const filas = [];
for (let f = 0; ; f += 1000) {
  let j; for (let i = 0; ; i++) { try { j = await (await fetch(REST + `clientas?select=id,direccion&sucursal_nombre=eq.${SUC}&geo_precision=eq.sin_ubicar&direccion=not.is.null&order=id&limit=1000&offset=${f}`, { headers: H, signal: AbortSignal.timeout(30000) })).json(); break; } catch (e) { if (i >= 4) throw e; await sleep(3000); } }
  filas.push(...j.filter((x) => (x.direccion || "").trim())); if (j.length < 1000) break;
}
const porTexto = new Map();
for (const f of filas) { const k = f.direccion.replace(/\s+/g, " ").trim(); porTexto.set(k, [...(porTexto.get(k) || []), f.id]); }
console.log(`${filas.length} fichas con dirección sin ubicar · ${porTexto.size} textos distintos`);
const out = []; let i = 0, errores = 0;
for (const [texto, ids] of porTexto) {
  const r = await ubicar(texto);
  if (r.error && ++errores >= 8) { console.error("Demasiados errores seguidos al consultar Photon:", r.motivo); process.exit(1); }
  if (!r.error) errores = 0;
  out.push({ texto, ids, ...r });
  if (++i % 25 === 0) { fs.writeFileSync(cacheFile, JSON.stringify(cache)); console.log(`  ${i}/${porTexto.size} · ubicadas hasta ahora: ${out.filter((x) => x.ok).length}`); }
}
fs.writeFileSync(cacheFile, JSON.stringify(cache));
fs.writeFileSync(path.join(dataDir, `${SLUG}_nominatim.json`), JSON.stringify(out, null, 1));
const maxKm = +((process.argv.find((x) => x.startsWith("--max-km=")) || "").slice(9)) || Infinity; // solo puntos a ≤ N km del centro de la sucursal
const conNumero = process.argv.includes("--con-numero"); // solo textos que traen un número (calle y número): son los más confiables
const ok = out.filter((x) => x.ok && !excluir.some((e) => x.texto.toLowerCase().includes(e)) && km(METEPEC, [x.lat, x.lng]) <= maxKm && (!conNumero || /\d/.test(x.texto)));
console.log(`Ubicables con Nominatim: ${ok.length} de ${out.length} textos (${ok.reduce((n, x) => n + x.ids.length, 0)} fichas)`);
for (const x of ok.slice(0, 40)) console.log(`  ✓ ${x.texto.slice(0, 40).padEnd(40)} → ${x.encontrado}`);

if (aplicar) {
  let n = 0;
  for (const x of ok) {
    const campos = { lat: x.lat, lng: x.lng, geo_precision: "calle", geo_fuente: `${SLUG}_nominatim`, geo_actualizado: new Date().toISOString() };
    for (const id of x.ids) {
      let r; for (let k = 0; k < 4; k++) { try { r = await fetch(REST + `clientas?id=eq.${id}&geo_precision=eq.sin_ubicar`, { method: "PATCH", headers: H, body: JSON.stringify(campos), signal: AbortSignal.timeout(30000) }); break; } catch { await sleep(3000); } }
      if (r?.ok) n++; else console.log("error", id, r ? await r.text() : "sin conexión");
    }
  }
  console.log(`Actualizadas en la base: ${n}`);
}
