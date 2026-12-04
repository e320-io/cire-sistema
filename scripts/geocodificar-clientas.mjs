// Lee un CSV de directorio de clientas, limpia y geocodifica domicilios con Nominatim (OSM, gratis).
// Paso 1 (no toca la base):  node scripts/geocodificar-clientas.mjs "<ruta.csv>" polanco
//   -> scripts/data/<sucursal>_geo.json  (caché en .cache/geocache.json: se puede interrumpir y reanudar)
// Paso 2 (escribe en Supabase, requiere migración 059):  node scripts/importar-clientas-geo.mjs polanco
import XLSX from "xlsx";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const [csvPath, slug] = process.argv.slice(2);
if (!csvPath || !slug) { console.error('Uso: node scripts/geocodificar-clientas.mjs "<csv>" <sucursal>'); process.exit(1); }

const MESES = { ene:1, feb:2, mar:3, abr:4, may:5, jun:6, jul:7, ago:8, sep:9, oct:10, nov:11, dic:12 };
const t = (v) => String(v ?? "").replace(/\s+/g, " ").trim();
const titulo = (s) => t(s).toLowerCase().replace(/(^|[\s.-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase());
const tel10 = (v) => { const d = t(v).replace(/\D/g, ""); return d.length >= 10 ? d.slice(-10) : ""; };
function fechaISO(v) { // "23-Feb-24"
  const m = t(v).match(/^(\d{1,2})-([A-Za-z]{3})[a-z]*-(\d{2,4})$/); if (!m) return null;
  const mes = MESES[m[2].toLowerCase()]; if (!mes) return null;
  const y = +m[3] < 100 ? 2000 + +m[3] : +m[3];
  return `${y}-${String(mes).padStart(2, "0")}-${String(+m[1]).padStart(2, "0")}`;
}
function nacISO(v) { const m = t(v).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); return m ? `${m[3]}-${m[2].padStart(2,"0")}-${m[1].padStart(2,"0")}` : null; }

// ── Lectura ──
const wb = XLSX.read(fs.readFileSync(csvPath, "utf8"), { type: "string", raw: true }); // texto UTF-8 (readFile asume latin1)
const filas = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { range: 1, defval: "" });
const clientas = filas.map((r) => ({
  nombre: titulo([r["Nombre"], r["Apellido Paterno"], r["Apellido Materno"]].map(t).filter(Boolean).join(" ")),
  telefono: tel10(r["Teléfono 1"]),
  email: t(r["E-mail"]).toLowerCase() || null,
  sexo: t(r["Sexo"]) || null,
  fecha_nacimiento: nacISO(r["Fecha nacimiento"]),
  como_nos_conocio: t(r["¿Cómo nos has conocido?"]) || null,
  fecha_ingreso: fechaISO(r["Fecha de ingreso "]),
  direccion: t(r["Dirección"]) || null,
})).filter((c) => c.nombre);

// ── Geocodificación ──
const cacheFile = path.join(root, ".cache", "geocache.json");
fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
const cache = fs.existsSync(cacheFile) ? JSON.parse(fs.readFileSync(cacheFile, "utf8")) : {};
const guardar = () => fs.writeFileSync(cacheFile, JSON.stringify(cache));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ultima = 0;
async function nominatim(q) {
  if (q in cache) return cache[q];
  const espera = 1100 - (Date.now() - ultima); if (espera > 0) await sleep(espera); // política: máx 1 req/s
  ultima = Date.now();
  const url = "https://nominatim.openstreetmap.org/search?" + new URLSearchParams({
    q, format: "jsonv2", addressdetails: "1", limit: "1", countrycodes: "mx",
    viewbox: "-99.75,19.80,-98.80,19.00", bounded: "1", // CDMX + zona metropolitana + Toluca/Metepec
  });
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": "cire-sistema-geocoder/1.0", "Accept-Language": "es" } });
      if (res.status === 429) { await sleep(5000); continue; }
      const j = await res.json(); cache[q] = j[0] || null; return cache[q];
    } catch { await sleep(2000); }
  }
  return null;
}
function limpiaDir(d) {
  return d.replace(/\b(c|cll|calle)\.\s*/gi, "").replace(/#\s*/g, " ").replace(/\b(lt|mz|int|depto|dpto)\.?\s*\w+/gi, "")
    .replace(/\bcol\.?\s*/gi, "").replace(/\bsta\b\.?/gi, "Santa").replace(/\bav\.?\s*/gi, "Avenida ")
    .replace(/\b(\d{5})\b/g, "").replace(/\s+/g, " ").trim();
}
const precisionDe = (r) => {
  const tipo = r.addresstype || "", cls = r.category || r.class || "";
  if (["house", "building", "road", "residential", "pedestrian", "tertiary", "secondary", "primary", "service", "unclassified"].includes(tipo) || cls === "highway" || cls === "building") return "calle";
  if (["suburb", "neighbourhood", "quarter", "village", "hamlet"].includes(tipo)) return "colonia";
  return "alcaldia";
};
const ZONAS = ["Álvaro Obregón","Azcapotzalco","Benito Juárez","Coyoacán","Cuajimalpa","Cuauhtémoc","Gustavo A. Madero","Iztacalco","Iztapalapa","Magdalena Contreras","Miguel Hidalgo","Milpa Alta","Tláhuac","Tlalpan","Venustiano Carranza","Xochimilco","Naucalpan","Tlalnepantla","Ecatepec","Atizapán","Huixquilucan","Nezahualcóyotl","Satélite","Lindavista","Polanco","Anzures","Lomas"];
const sinAcento = (s) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
function geocodificar_fin(r) {
  const a = r.address || {};
  return {
    lat: +(+r.lat).toFixed(6), lng: +(+r.lon).toFixed(6), geo_precision: precisionDe(r), geo_fuente: "nominatim",
    colonia: a.suburb || a.neighbourhood || a.quarter || null,
    alcaldia: a.city_district || a.borough || a.municipality || a.county || a.city || null,
    estado: a.state || null, cp: a.postcode || null, geo_texto: r.display_name,
  };
}
async function geocodificar(dir) {
  const base = limpiaDir(dir);
  const sinNum = base.replace(/\d+/g, "").replace(/\s+/g, " ").trim();
  const partes = base.split(/[,.]/).map((x) => x.trim()).filter((x) => x.length > 3 && !/^\d+$/.test(x));
  const mencionada = ZONAS.find((z) => sinAcento(dir).includes(sinAcento(z)));
  const intentos = [`${base}, Ciudad de México`, `${sinNum}, Ciudad de México`,
    ...(partes.length > 1 ? [`${partes[partes.length - 1]}, Ciudad de México`] : []),
    ...(mencionada ? [`${mencionada}, Ciudad de México`] : [])];
  for (const q of [...new Set(intentos)]) {
    if (q.replace(/[, ]+/g, "").length < 6) continue;
    const r = await nominatim(q);
    if (!r) continue;
    const g = geocodificar_fin(r);
    // Si la clienta menciona su zona y el punto cae en otra, es un falso positivo: seguir con el siguiente intento.
    if (mencionada && !sinAcento([g.alcaldia, g.colonia, r.display_name].join(" ")).includes(sinAcento(mencionada)) && q !== intentos[intentos.length - 1]) continue;
    return g;
  }
  return null;
}

let n = 0, ok = 0;
const total = clientas.filter((c) => c.direccion).length;
for (const c of clientas) {
  if (!c.direccion) { c.geo_precision = "sin_ubicar"; continue; }
  const g = await geocodificar(c.direccion); n++;
  if (g) { Object.assign(c, g); ok++; } else c.geo_precision = "sin_ubicar";
  if (n % 25 === 0) { guardar(); console.log(`${n}/${total} direcciones (${ok} ubicadas)`); }
}
guardar();
const out = path.join(root, "scripts", "data", `${slug}_geo.json`);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(clientas, null, 1));
const porPrec = clientas.reduce((a, c) => ((a[c.geo_precision] = (a[c.geo_precision] || 0) + 1), a), {});
console.log(`Listo: ${clientas.length} clientas →`, out, porPrec);
