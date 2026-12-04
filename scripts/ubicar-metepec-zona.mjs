// Ubica A NIVEL DE ZONA (colonia, pueblo o municipio) las fichas de Metepec cuyo domicilio es solo un lugar, sin calle ni número ("San Mateo Atenco", "Villas del Campo").
// El punto es el centro de ese lugar en OpenStreetMap, NO la casa: geo_precision 'colonia' (o 'alcaldia' si es un municipio) y geo_fuente 'metepec_zona'.
// Reglas: solo textos SIN número; el lugar que devuelve el mapa debe contener las palabras del texto (tolera 1-2 letras de error) y quedar a ≤ 50 km de Metepec.
// Uso: node scripts/ubicar-metepec-zona.mjs            → simula y escribe scripts/data/metepec_zona.json (NO toca la base)
//      node scripts/ubicar-metepec-zona.mjs --aplicar  → actualiza SOLO filas que siguen 'sin_ubicar'
// Deshacer: update clientas set lat=null,lng=null,geo_precision='sin_ubicar',geo_fuente=null where geo_fuente='metepec_zona';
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
const dataDir = path.join(root, "scripts", "data"), cacheFile = path.join(root, ".cache", "metepec-zona.json");
fs.mkdirSync(dataDir, { recursive: true }); fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
const cache = fs.existsSync(cacheFile) ? JSON.parse(fs.readFileSync(cacheFile, "utf8")) : {};
const METEPEC = [19.268, -99.5746];
const km = ([a, b], [c, d]) => { const r = Math.PI / 180, x = (d - b) * r * Math.cos(((a + c) / 2) * r), y = (c - a) * r; return Math.sqrt(x * x + y * y) * 6371; };
const sinAcento = (s) => String(s || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const lev = (a, b) => { const p = Array.from({ length: b.length + 1 }, (_, j) => j); for (let i = 1; i <= a.length; i++) { let prev = p[0]; p[0] = i; for (let j = 1; j <= b.length; j++) { const t = p[j]; p[j] = Math.min(p[j] + 1, p[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; } } return p[b.length]; };
const VACIAS = new Set(["colonia", "col", "fracc", "fraccionamiento", "barrio", "bo", "pueblo", "estado", "mexico", "edo", "mex", "santa", "san", "sta", "del", "los", "las", "norte", "sur", "poniente", "oriente", "centro", "calle", "avenida"]);
const claves = (t) => sinAcento(t).replace(/[^a-z\s]/g, " ").split(/\s+/).filter((w) => w.length >= 4 && !VACIAS.has(w));
const contiene = (texto, lugar) => { const k = claves(texto), tokens = claves(lugar); return k.length > 0 && k.every((w) => tokens.some((x) => lev(w, x) <= (w.length >= 9 ? 2 : w.length >= 5 ? 1 : 0))); };
const limpiar = (t) => t.replace(/\b(col|colonia|fracc|fraccionamiento|barrio|bo|b[oº])\b\.?/gi, " ").replace(/[.,"']/g, " ").replace(/\s+/g, " ").trim();
const precision = (r) => ["suburb", "neighbourhood", "quarter", "village", "hamlet", "town", "city_district"].includes(r.addresstype) ? "colonia" : ["municipality", "city", "county", "state_district"].includes(r.addresstype) ? "alcaldia" : null;

const fetchOriginal = globalThis.fetch;
let ultima = 0, erroresSeguidos = 0;
async function nominatim(q) {
  const espera = 1100 - (Date.now() - ultima); if (espera > 0) await new Promise((r) => setTimeout(r, espera));
  ultima = Date.now();
  const url = "https://nominatim.openstreetmap.org/search?" + new URLSearchParams({ q, format: "jsonv2", addressdetails: "1", limit: "4", countrycodes: "mx", viewbox: "-99.95,19.50,-99.30,19.00", bounded: "1", "accept-language": "es" });
  const r = await fetchOriginal(url, { headers: { "User-Agent": "cire-sistema-geocoder/1.0" }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error("Nominatim " + r.status);
  return r.json();
}
async function ubicar(texto) {
  if (texto in cache) return cache[texto];
  const t = limpiar(texto);
  let res = { ok: false };
  for (const q of [`${t}, Metepec, Estado de México, México`, `${t}, Estado de México, México`, `${t}, Toluca, Estado de México, México`]) {
    let lista; try { lista = await nominatim(q); erroresSeguidos = 0; } catch (e) { if (++erroresSeguidos >= 8) { console.error("Demasiados errores seguidos:", e.message); process.exit(1); } return { ok: false, error: true }; }
    for (const r of lista) {
      const pr = precision(r); if (!pr) continue;
      const nombreLugar = r.name || (r.display_name || "").split(",")[0];
      if (!contiene(t, nombreLugar) && !contiene(t, r.display_name.split(",").slice(0, 2).join(" "))) continue;
      if (km(METEPEC, [+r.lat, +r.lon]) > 50) continue;
      res = { ok: true, lat: +(+r.lat).toFixed(6), lng: +(+r.lon).toFixed(6), geo_precision: pr, encontrado: r.display_name.slice(0, 90) }; break;
    }
    if (res.ok) break;
  }
  cache[texto] = res; fs.writeFileSync(cacheFile, JSON.stringify(cache));
  return res;
}

const filas = [];
for (let f = 0; ; f += 1000) {
  let j; for (let i = 0; ; i++) { try { j = await (await fetchOriginal(REST + `clientas?select=id,direccion&sucursal_nombre=eq.Metepec&geo_precision=eq.sin_ubicar&direccion=not.is.null&order=id&limit=1000&offset=${f}`, { headers: H, signal: AbortSignal.timeout(30000) })).json(); break; } catch (e) { if (i >= 4) throw e; await new Promise((r) => setTimeout(r, 3000)); } }
  filas.push(...j.filter((x) => (x.direccion || "").trim() && !/\d/.test(x.direccion))); if (j.length < 1000) break;
}
console.log(`${filas.length} fichas de Metepec con domicilio sin número y sin ubicar`);
const out = []; let i = 0;
for (const f of filas) {
  const r = await ubicar(f.direccion.trim());
  out.push({ id: f.id, direccion: f.direccion, ...r });
  if (++i % 25 === 0) console.log(`  ${i}/${filas.length} · ubicadas hasta ahora: ${out.filter((x) => x.ok).length}`);
}
fs.writeFileSync(path.join(dataDir, "metepec_zona.json"), JSON.stringify(out, null, 1));
const excluir = ((process.argv.find((x) => x.startsWith("--excluir=")) || "").slice(10).split("|")).filter(Boolean).map((x) => x.toLowerCase()); // --excluir="col benito juarez|residencial san luis" (parte del texto escrito)
const ok = out.filter((x) => x.ok && !excluir.some((e) => x.direccion.toLowerCase().includes(e)));
console.log(`Ubicables por zona: ${ok.length} de ${out.length} (colonia/pueblo ${ok.filter((x) => x.geo_precision === "colonia").length}, municipio ${ok.filter((x) => x.geo_precision === "alcaldia").length})`);
for (const x of ok.slice(0, 20)) console.log(`  ✓ ${x.direccion.slice(0, 36).padEnd(36)} → [${x.geo_precision}] ${x.encontrado}`);

if (aplicar) {
  let n = 0;
  for (const x of ok) {
    const campos = { lat: x.lat, lng: x.lng, geo_precision: x.geo_precision, geo_fuente: "metepec_zona", geo_actualizado: new Date().toISOString() };
    let r; for (let k = 0; k < 4; k++) { try { r = await fetchOriginal(REST + `clientas?id=eq.${x.id}&geo_precision=eq.sin_ubicar`, { method: "PATCH", headers: H, body: JSON.stringify(campos), signal: AbortSignal.timeout(30000) }); break; } catch { await new Promise((q) => setTimeout(q, 3000)); } }
    if (r?.ok) n++; else console.log("error", x.id, r ? await r.text() : "sin conexión");
  }
  console.log(`Actualizadas en la base: ${n}`);
}
