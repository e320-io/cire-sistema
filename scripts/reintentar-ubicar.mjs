// Segundo intento para las clientas con geo_precision = 'sin_ubicar' que SÍ tienen texto de dirección.
// Usa Photon (geocodificador gratuito de Komoot sobre OpenStreetMap, tolera errores de ortografía) con sesgo hacia CDMX/Edomex,
// y corrige antes los nombres de alcaldías/municipios/colonias mal escritos ("Tlanepantla" → Tlalnepantla).
// Uso:  node scripts/reintentar-ubicar.mjs            → solo calcula y escribe scripts/data/reintento_geo.json (NO toca la base)
//       node scripts/reintentar-ubicar.mjs --aplicar  → además actualiza SOLO filas que siguen 'sin_ubicar'
// Caché en .cache/photon.json (ignorado por git).
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
for (const f of [".env.local", ".env"]) {
  const p = path.join(root, f); if (!fs.existsSync(p)) continue;
  for (const l of fs.readFileSync(p, "utf8").split("\n")) { const m = l.match(/^\s*([\w.-]+)\s*=\s*(.*)\s*$/); if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, ""); }
}
const aplicar = process.argv.includes("--aplicar");
const H = { apikey: process.env.VITE_SUPABASE_KEY, Authorization: "Bearer " + process.env.VITE_SUPABASE_KEY, "Content-Type": "application/json" };
const REST = process.env.VITE_SUPABASE_URL + "/rest/v1/";

// ── Diccionario de zonas (alcaldías CDMX, municipios del Edomex que aparecen y colonias/zonas muy comunes) ──
const ZONAS = ["Álvaro Obregón", "Azcapotzalco", "Benito Juárez", "Coyoacán", "Cuajimalpa", "Cuauhtémoc", "Gustavo A. Madero", "Iztacalco", "Iztapalapa",
  "Magdalena Contreras", "Miguel Hidalgo", "Milpa Alta", "Tláhuac", "Tlalpan", "Venustiano Carranza", "Xochimilco",
  "Naucalpan", "Tlalnepantla", "Ecatepec", "Atizapán", "Huixquilucan", "Nezahualcóyotl", "Chimalhuacán", "Chicoloapan", "Texcoco", "Tultitlán", "Cuautitlán",
  "Coacalco", "Tecámac", "Nicolás Romero", "Toluca", "Metepec", "Chalco", "Valle de Chalco", "Ixtapaluca", "La Paz", "Tepotzotlán", "Tultepec", "Zumpango",
  "Polanco", "Lomas de Sotelo", "Lomas de Chapultepec", "Anzures", "Granada", "Nápoles", "Del Valle", "Narvarte", "Roma", "Condesa", "Escandón", "Tacubaya",
  "Anáhuac", "Lindavista", "Satélite", "Perisur", "Pedregal", "Santa Fe", "Coapa", "Iztacalco", "Agrícola Oriental", "Hipódromo", "Doctores", "Obrera",
  "Tlatelolco", "Pensil", "Legaria", "Bellavista", "Mixcoac", "Portales", "Xola", "Copilco", "Churubusco", "Santa María la Ribera", "San Rafael", "Juárez",
  "Ricardo Flores Magón", "Ignacio Allende", "Plan de Ayala", "Cerro Prieto", "Cosmopolita", "Tierra Nueva", "Las Alboledas", "Valle Dorado"];
const sinAcento = (s) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const lev = (a, b) => { const m = a.length, n = b.length, d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 1; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[m][n]; };
const PALABRAS = [...new Set(ZONAS.flatMap((z) => z.split(/\s+/)).filter((w) => w.length >= 6))];
// Corrige palabras sueltas a la zona conocida más parecida (distancia ≤ 2, o ≤ 1 si es corta); no toca palabras que ya son correctas.
function corrige(texto) {
  return texto.split(/(\s+|,|\.)/).map((tok) => {
    const t = sinAcento(tok); if (t.length < 6 || !/^[a-z]+$/.test(t)) return tok;
    let mejor = null, dm = 99;
    for (const w of PALABRAS) { const dist = lev(t, sinAcento(w)); if (dist < dm) { dm = dist; mejor = w; } }
    return mejor && dm > 0 && dm <= (t.length >= 9 ? 2 : 1) ? mejor : tok;
  }).join("");
}
function limpia(d) {
  return d.replace(/\b(c|cll|calle)\.\s*/gi, "").replace(/#\s*/g, " ").replace(/\b(int|depto|dpto|despacho|piso)\.?\s*\w+/gi, "")
    .replace(/\b(lt|lote)\.?\s*\w+/gi, "").replace(/\b(mz|mza|manzana|maz)\.?\s*\w+/gi, "")
    .replace(/\bno\.?\s*(\d+)/gi, "$1").replace(/\bcol\.?\s*/gi, "").replace(/\bsta\b\.?/gi, "Santa").replace(/\bav\.?\s*/gi, "Avenida ")
    .replace(/\b(cda|cerrada)\.?\s*/gi, "Cerrada ").replace(/\bedo\.?\s*mex\w*/gi, "Estado de México").replace(/\bcd\.?\s*/gi, "Ciudad ")
    .replace(/\b(\d{5})\b/g, "").replace(/\s+/g, " ").trim();
}

// ── Photon ──
const cacheFile = path.join(root, ".cache", "photon.json");
fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
const cache = fs.existsSync(cacheFile) ? JSON.parse(fs.readFileSync(cacheFile, "utf8")) : {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function photon(q) {
  if (q in cache) return cache[q];
  const url = "https://photon.komoot.io/api/?" + new URLSearchParams({ q, limit: "4", lat: "19.40", lon: "-99.15", bbox: "-99.75,19.00,-98.80,19.80", location_bias_scale: "0.4" });
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers: { "User-Agent": "cire-sistema-geocoder/1.0" }, signal: AbortSignal.timeout(20000) });
      if (r.status === 429) { await sleep(5000); continue; }
      const j = await r.json(); cache[q] = j.features || []; await sleep(400); return cache[q];
    } catch { await sleep(1500); }
  }
  cache[q] = []; // no se pudo consultar: se da por vacío para no bloquear
  return [];
}
const prec = (p) => {
  if (p.osm_key === "highway" || p.osm_key === "building" || p.type === "house" || p.type === "street") return "calle";
  if (["suburb", "neighbourhood", "quarter", "village", "locality"].includes(p.type) || (p.osm_key === "place" && ["suburb", "neighbourhood", "quarter", "locality"].includes(p.osm_value))) return "colonia";
  return "alcaldia";
};
// ── Confianza: la calle/colonia encontrada debe PARECERSE a lo que escribió la clienta y no ser un comercio/lugar (POI) ──
const VACIAS = new Set(["calle", "avenida", "privada", "cerrada", "colonia", "ciudad", "mexico", "estado", "edo", "del", "los", "las", "norte", "sur", "oriente", "poniente", "andador", "calzada", "boulevard", "bulevard", "residencial", "fraccionamiento", "unidad", "conjunto", "primera", "segunda", "tercera"]);
const palabrasClave = (t) => sinAcento(t).replace(/[^a-z\s]/g, " ").split(/\s+/).filter((w) => w.length >= 4 && !VACIAS.has(w));
function parecido(consulta, encontrado) {
  const q = palabrasClave(consulta), f = palabrasClave(encontrado); if (!q.length || !f.length) return 0;
  const ok = q.filter((w) => f.some((x) => lev(w, x) <= (w.length >= 8 ? 2 : w.length >= 5 ? 1 : 0))).length;
  return ok / q.length;
}
const EDOS = ["Ciudad de México", "México", "Mexico City", "State of Mexico", "Estado de México"];
const SUC = { Coapa: [19.3054, -99.1271], Polanco: [19.4316, -99.1788], Valle: [19.3863, -99.1694], Metepec: [19.2680, -99.5746], Oriente: [19.3987, -99.0976] };
const km = ([a, b], [c, d]) => { const r = Math.PI / 180, x = (d - b) * r * Math.cos(((a + c) / 2) * r), y = (c - a) * r; return Math.sqrt(x * x + y * y) * 6371; };
async function reintenta(direccion, sucursal) {
  const fix = corrige(limpia(direccion));
  const sinNum = fix.replace(/\d+[a-z]?(-\d+)?/gi, " ").replace(/\s+/g, " ").trim();
  const partes = fix.split(/[,]/).map((x) => x.trim()).filter((x) => x.length > 3);
  const zona = ZONAS.find((z) => sinAcento(fix).includes(sinAcento(z)));
  const intentos = [...new Set([fix + ", Ciudad de México", fix, sinNum + ", Ciudad de México", ...(partes.length > 1 ? [partes[partes.length - 1] + ", Ciudad de México"] : []), ...(zona ? [zona + ", Ciudad de México"] : [])])];
  for (const q of intentos) {
    if (q.replace(/[, ]+/g, "").length < 6) continue;
    const fs_ = await photon(q);
    for (const f of fs_) {
      const p = f.properties || {}; if (!EDOS.some((e) => (p.state || "").includes(e.replace("Mexico City", "México"))) && p.state && !/M[ée]xico/i.test(p.state)) continue;
      const pr = prec(p);
      // si la clienta menciona su zona, el punto debe caer en ella (evita falsos positivos); si solo es zona, se acepta como colonia/alcaldía
      const texto = sinAcento([p.name, p.street, p.district, p.locality, p.city, p.county, p.suburb].filter(Boolean).join(" "));
      if (zona && !texto.includes(sinAcento(zona).split(" ")[0]) && q !== intentos.at(-1)) continue;
      const calleEnc = p.street || (p.osm_key === "highway" ? p.name : "") || "";
      // se compara SIEMPRE contra lo que escribió la clienta (no contra la consulta que funcionó), sin números
      const base = corrige(limpia(direccion)).replace(/\d+[a-z]?(-\d+)?/gi, " ");
      const sim = pr === "calle" ? parecido(base, calleEnc) : parecido(base, [p.name, p.suburb, p.district, p.city, p.county].filter(Boolean).join(" "));
      const esPOI = !["highway", "place", "boundary"].includes(p.osm_key);
      const lejos = SUC[sucursal] && km(SUC[sucursal], [f.geometry.coordinates[1], f.geometry.coordinates[0]]) > 30; // una clienta de CDMX no vive a >30 km de su sucursal
      return { similitud: +sim.toFixed(2), confiable: !esPOI && !lejos && sim >= 0.6, osm_key: p.osm_key, lat: +f.geometry.coordinates[1].toFixed(6), lng: +f.geometry.coordinates[0].toFixed(6), geo_precision: pr, geo_fuente: "photon",
        colonia: p.suburb || p.district || p.locality || null, alcaldia: p.county || p.city || null, estado: p.state || null, cp: p.postcode || null,
        consulta: q, encontrado: [p.name, p.street, p.district, p.city, p.county].filter(Boolean).join(", ") };
    }
  }
  return null;
}

const filas = await (await fetch(REST + "clientas?select=id,direccion,sucursal_nombre&geo_precision=eq.sin_ubicar&direccion=not.is.null&limit=1000", { headers: H })).json();
const conTexto = filas.filter((f) => f.direccion && f.direccion.trim().length > 2);
console.log(`${conTexto.length} direcciones con texto para reintentar`);
const out = []; let ok = 0, n = 0;
for (const f of conTexto) {
  const r = await reintenta(f.direccion, f.sucursal_nombre); n++;
  if (r) { ok++; out.push({ id: f.id, direccion: f.direccion, ...r }); }
  if (n % 20 === 0) { fs.writeFileSync(cacheFile, JSON.stringify(cache)); console.log(`  ${n}/${conTexto.length} (${ok} ubicadas)`); }
}
fs.writeFileSync(cacheFile, JSON.stringify(cache));
fs.mkdirSync(path.join(root, "scripts", "data"), { recursive: true });
fs.writeFileSync(path.join(root, "scripts", "data", "reintento_geo.json"), JSON.stringify(out, null, 1));
const por = out.reduce((a, r) => ((a[r.geo_precision] = (a[r.geo_precision] || 0) + 1), a), {});
console.log(`Listo: ${ok} de ${conTexto.length} ubicadas (${out.filter((x) => x.confiable).length} con confianza alta)`, por);

if (aplicar) {
  let n2 = 0;
  for (const r of out.filter((x) => x.confiable)) {
    const { id, direccion, consulta, encontrado, similitud, confiable, osm_key, ...campos } = r;
    // el filtro geo_precision=eq.sin_ubicar garantiza que NUNCA se pisa una ubicación que ya existe
    const res = await fetch(REST + `clientas?id=eq.${id}&geo_precision=eq.sin_ubicar`, { method: "PATCH", headers: H, body: JSON.stringify({ ...campos, geo_actualizado: new Date().toISOString() }) });
    if (res.ok) n2++; else console.log("error", id, await res.text());
  }
  console.log(`Actualizadas en la base: ${n2}`);
}
