// Ubica en el mapa los domicilios de las fichas de Metepec que quedaron como texto con geo_precision 'sin_ubicar' (los que dejó importar-metepec.mjs).
// Usa la misma lógica de src/lib/domicilio.js (Nominatim/OpenStreetMap con validaciones: la calle encontrada se parece a la escrita, la zona coincide y
// queda a ≤ 50 km de Metepec). Solo se acepta un punto de CALLE; si no, se intenta la zona (colonia/municipio) únicamente cuando el nombre escrito aparece
// en lo que devuelve el mapa. Caché en .cache/metepec-geo.json (se puede interrumpir y reanudar).
// Uso: node scripts/ubicar-metepec.mjs            → simula y escribe scripts/data/metepec_geo.json (NO toca la base)
//      node scripts/ubicar-metepec.mjs --aplicar  → actualiza SOLO filas que siguen 'sin_ubicar'
// Deshacer: update clientas set lat=null,lng=null,geo_precision='sin_ubicar',geo_fuente=null where geo_fuente='metepec_csv';
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { geocodificarDomicilio } from "../src/lib/domicilio.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
for (const f of [".env.local", ".env"]) {
  const p = path.join(root, f); if (!fs.existsSync(p)) continue;
  for (const l of fs.readFileSync(p, "utf8").split("\n")) { const m = l.match(/^\s*([\w.-]+)\s*=\s*(.*)\s*$/); if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, ""); }
}
const aplicar = process.argv.includes("--aplicar");
// En Node, Nominatim exige un User-Agent (en el navegador lo manda solo); solo se agrega a sus consultas
const fetchOriginal = globalThis.fetch;
globalThis.fetch = (u, o) => (String(u).includes("nominatim.openstreetmap.org") ? fetchOriginal(u, { ...(o || {}), headers: { ...(o?.headers || {}), "User-Agent": "cire-sistema-geocoder/1.0", "Accept-Language": "es" } }) : fetchOriginal(u, o));
let erroresSeguidos = 0;
const H = { apikey: process.env.VITE_SUPABASE_KEY, Authorization: "Bearer " + process.env.VITE_SUPABASE_KEY, "Content-Type": "application/json" };
const REST = process.env.VITE_SUPABASE_URL + "/rest/v1/";
const dataDir = path.join(root, "scripts", "data"), cacheFile = path.join(root, ".cache", "metepec-geo.json");
fs.mkdirSync(dataDir, { recursive: true }); fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
const cache = fs.existsSync(cacheFile) ? JSON.parse(fs.readFileSync(cacheFile, "utf8")) : {};
const sinAcento = (s) => String(s || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

// filas pendientes (Metepec, con texto y sin punto)
const filas = [];
for (let f = 0; ; f += 1000) {
  let j; for (let i = 0; ; i++) { try { j = await (await fetch(REST + `clientas?select=id,direccion&sucursal_nombre=eq.Metepec&geo_precision=eq.sin_ubicar&direccion=not.is.null&order=id&limit=1000&offset=${f}`, { headers: H, signal: AbortSignal.timeout(30000) })).json(); break; } catch (e) { if (i >= 4) throw e; await new Promise((r) => setTimeout(r, 3000)); } }
   filas.push(...j.filter((x) => (x.direccion || "").trim())); if (j.length < 1000) break;
}
console.log(`${filas.length} fichas de Metepec con domicilio sin ubicar`);

const ZONAS = ["Metepec", "Toluca", "Lerma", "San Mateo Atenco", "Zinacantepec", "Calimaya", "Mexicaltzingo", "Chapultepec", "Tenango del Valle", "Ocoyoacac", "Almoloya de Juárez", "Rayón", "Santiago Tianguistenco"];
const limpiar = (t) => t.replace(/\b(edo\.?\s*mex(ico)?|estado de mexico|m[eé]xico|toluca|metepec|mex)\b/gi, " ").replace(/#|no\.?\s*(?=\d)|n[uú]m\.?\s*(?=\d)/gi, " ").replace(/\s+/g, " ").trim();
const mencionada = (t) => ZONAS.find((z) => sinAcento(t).includes(sinAcento(z)));

async function ubicar(texto) {
  if (texto in cache) return cache[texto];
  const calle = limpiar(texto);
  const prefer = mencionada(texto);
  const municipios = [...new Set([prefer, "Metepec", "Toluca"].filter(Boolean))];
  let res = { ok: false };
  for (const alc of municipios) {
    try {
      const g = await geocodificarDomicilio({ direccion: calle, colonia: "", alcaldia: alc, estado: "Estado de México", cp: "" }, "Metepec");
      // solo se acepta un punto de CALLE encontrado como calle (soloZona = el mapa solo halló el municipio: no sirve, solo repite el centro de Metepec/Toluca)
      erroresSeguidos = 0;
      if (g.ok && g.geo_precision === "calle" && !g.soloZona) { res = { ...g, municipio: alc }; break; }
    } catch (e) { res = { ok: false, error: true }; if (++erroresSeguidos >= 8) { console.error("Demasiados errores seguidos al consultar el mapa:", e.message); process.exit(1); } }
  }
  // texto sin calle (solo una zona: "Zinacantepec", "San Mateo Atenco") → centro de esa zona, solo si es una zona conocida
  if (!res.ok && !res.error && prefer && sinAcento(calle).replace(/[^a-z]/g, "").length < 4 + 0 && !/\d/.test(texto)) {
    try { const g = await geocodificarDomicilio({ direccion: "", colonia: "", alcaldia: prefer, estado: "Estado de México", cp: "" }, "Metepec"); if (g.ok) res = { ...g, geo_precision: "alcaldia", municipio: prefer }; } catch { /* nada */ }
  }
  if (!res.error) { cache[texto] = res; fs.writeFileSync(cacheFile, JSON.stringify(cache)); }
  return res;
}

const out = [];
let i = 0;
for (const f of filas) {
  const r = await ubicar(f.direccion.trim());
  out.push({ id: f.id, direccion: f.direccion, ...r });
  if (++i % 25 === 0) console.log(`  ${i}/${filas.length} · ubicadas hasta ahora: ${out.filter((x) => x.ok).length}`);
}
fs.writeFileSync(path.join(dataDir, "metepec_geo.json"), JSON.stringify(out, null, 1));
const ok = out.filter((x) => x.ok);
console.log(`Ubicables: ${ok.length} de ${out.length} (calle ${ok.filter((x) => x.geo_precision === "calle").length}, zona ${ok.filter((x) => x.geo_precision !== "calle").length})`);
for (const x of ok.slice(0, 15)) console.log(`  ✓ ${x.direccion.slice(0, 40).padEnd(40)} → [${x.geo_precision}] ${x.encontrado}`);

if (aplicar) {
  let n = 0;
  for (const x of ok) {
    const campos = { lat: x.lat, lng: x.lng, geo_precision: x.geo_precision, geo_fuente: "metepec_csv", geo_actualizado: new Date().toISOString() };
    let r; for (let i = 0; i < 4; i++) { try { r = await fetch(REST + `clientas?id=eq.${x.id}&geo_precision=eq.sin_ubicar`, { method: "PATCH", headers: H, body: JSON.stringify(campos), signal: AbortSignal.timeout(30000) }); break; } catch { await new Promise((q) => setTimeout(q, 3000)); } }
    if (r?.ok) n++; else console.log("error", x.id, r ? await r.text() : "sin conexión");
  }
  console.log(`Actualizadas en la base: ${n}`);
}
