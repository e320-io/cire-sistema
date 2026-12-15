// Ubica A NIVEL DE COLONIA las fichas que siguen 'sin_ubicar' cuando su dirección MENCIONA una colonia conocida (catálogo de colonias de OpenStreetMap descargado con Overpass).
// El punto es el centro de la colonia, NO la casa: geo_precision 'colonia' y geo_fuente '<sucursal>_colonia'.
// Reglas (conservadoras):
//  - la colonia debe venir marcada en el texto ("col. roma", "colonia del valle", "fracc. X", "barrio X", "U.H. X") o el texto completo ES el nombre de la colonia ("San Rafael");
//  - si el nombre existe en varias partes, se elige la que esté a ≤ 25 km de la sucursal; si hay más de una a esa distancia y no se puede decidir, se omite;
//  - se ignoran nombres demasiado genéricos (centro, norte, sur…) y de menos de 5 letras.
// Uso: node scripts/ubicar-colonia.mjs --sucursal=Valle [--aplicar] [--excluir="texto1|texto2"]   (simula por defecto, escribe scripts/data/<sucursal>_colonia.json)
// Deshacer: update clientas set lat=null,lng=null,geo_precision='sin_ubicar',geo_fuente=null where geo_fuente='<sucursal>_colonia';
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
for (const f of [".env.local", ".env"]) {
  const p = path.join(root, f); if (!fs.existsSync(p)) continue;
  for (const l of fs.readFileSync(p, "utf8").split("\n")) { const m = l.match(/^\s*([\w.-]+)\s*=\s*(.*)\s*$/); if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, ""); }
}
const aplicar = process.argv.includes("--aplicar");
const SUC = (process.argv.find((x) => x.startsWith("--sucursal=")) || "--sucursal=Valle").slice(11), SLUG = SUC.toLowerCase();
const excluir = ((process.argv.find((x) => x.startsWith("--excluir=")) || "").slice(10).split("|")).filter(Boolean).map((x) => x.toLowerCase());
const CENTROS = { Metepec: [19.268, -99.5746], Valle: [19.3863, -99.1694], Coapa: [19.3054, -99.1271], Polanco: [19.4316, -99.1788], Oriente: [19.3987, -99.0976] };
const CENTRO = CENTROS[SUC], LIMITE_KM = 25;
const dataDir = path.join(root, "scripts", "data");
const archivoCatalogo = SUC === "Metepec" ? "osm_colonias_toluca.json" : "osm_colonias_cdmx.json";
const H = { apikey: process.env.VITE_SUPABASE_KEY, Authorization: "Bearer " + process.env.VITE_SUPABASE_KEY, "Content-Type": "application/json" };
const REST = process.env.VITE_SUPABASE_URL + "/rest/v1/";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const km = ([a, b], [c, d]) => { const r = Math.PI / 180, x = (d - b) * r * Math.cos(((a + c) / 2) * r), y = (c - a) * r; return Math.sqrt(x * x + y * y) * 6371; };

// texto → palabras normalizadas (sin acentos ni signos), con abreviaturas comunes expandidas
const ABREV = { sta: "santa", sn: "san", sto: "santo", fco: "francisco", gral: "general", ampl: "ampliacion", u: "unidad", uh: "unidad habitacional" };
const norm = (t) => String(t || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(Boolean).map((w) => ABREV[w] || w).join(" ").trim();
const GENERICOS = new Set(["centro", "norte", "sur", "oriente", "poniente", "la", "el", "los", "las", "pueblo", "barrio", "colonia", "unidad", "ampliacion", "residencial", "jardines", "lomas", "villas", "bosques", "valle", "parque", "santa cruz", "san pedro", "san juan", "san jose", "san miguel", "san antonio", "san francisco", "san lucas", "san mateo", "san andres", "san pablo", "santa maria", "santa ana"]);
const PREFIJOS = /\b(col|colonia|fracc|fraccionamiento|barrio|bo|unidad habitacional|unidad)\b/;

// catálogo: nombre normalizado → lugares [{lat,lng,nombre}]
const crudo = JSON.parse(fs.readFileSync(path.join(dataDir, archivoCatalogo), "utf8")).elements;
const catalogo = new Map();
for (const e of crudo) {
  const lat = e.lat ?? e.center?.lat, lng = e.lon ?? e.center?.lon; if (lat == null) continue;
  const nombre = e.tags.name, n = norm(nombre);
  if (n.length < 5 || GENERICOS.has(n)) continue;
  catalogo.set(n, [...(catalogo.get(n) || []), { lat, lng, nombre, place: e.tags.place }]);
}
console.log(`catálogo: ${catalogo.size} nombres de colonia utilizables (${archivoCatalogo})`);

// Nombres que son una alcaldía o un municipio entero: el punto es el centro de toda la alcaldía (solo aproximado), no de una colonia
const ALCALDIAS = new Set(["alvaro obregon", "azcapotzalco", "benito juarez", "coyoacan", "cuajimalpa de morelos", "cuauhtemoc", "gustavo a madero", "iztacalco", "iztapalapa", "la magdalena contreras", "miguel hidalgo", "milpa alta", "tlahuac", "tlalpan", "venustiano carranza", "xochimilco", "naucalpan de juarez", "tlalnepantla de baz", "ecatepec de morelos", "nezahualcoyotl", "metepec", "toluca"]);
// elige el lugar correcto de un nombre repetido: el que esté a ≤ LIMITE_KM de la sucursal; si hay varios distintos, el más cercano solo si los demás quedan lejos
function elegir(lugares) {
  const cerca = lugares.map((l) => ({ ...l, d: km(CENTRO, [l.lat, l.lng]) })).filter((l) => l.d <= LIMITE_KM).sort((a, b) => a.d - b.d);
  if (!cerca.length) return null;
  const otros = cerca.filter((l) => km([cerca[0].lat, cerca[0].lng], [l.lat, l.lng]) > 1.5); // otro lugar distinto con el mismo nombre
  return otros.length ? null : cerca[0];
}

function buscarColonia(texto) {
  const t = norm(texto);
  const sinNum = t.replace(/\b\d+[a-z]?\b/g, " ").replace(/\s+/g, " ").trim();
  // (b) el texto completo ES una colonia
  if (catalogo.has(sinNum)) { const l = elegir(catalogo.get(sinNum)); if (l) return { ...l, via: "texto completo" }; }
  // (a) colonia marcada con prefijo: lo que sigue a "col/colonia/fracc/barrio…" (hasta 4 palabras), probando de más larga a más corta
  const m = t.match(PREFIJOS);
  if (!m) return buscarSuelta(sinNum);
  const despues = t.slice(t.indexOf(m[0]) + m[0].length).trim().split(" ").filter((w) => !/^\d+[a-z]?$/.test(w));
  for (let n = Math.min(4, despues.length); n >= 1; n--) {
    const cand = despues.slice(0, n).join(" ");
    if (catalogo.has(cand)) { const l = elegir(catalogo.get(cand)); if (l) return { ...l, via: "prefijo «" + m[0] + "»" }; }
  }
  return buscarSuelta(sinNum);
}
// Colonia mencionada SIN prefijo ("pilares 206 narvarte"): se busca después de la primera palabra (la calle suele ir al inicio) y solo con nombres de 2+ palabras o de 8+ letras
function buscarSuelta(sinNum) {
  const w = sinNum.split(" ");
  for (let n = Math.min(4, w.length - 1); n >= 1; n--) {
    for (let i = 1; i + n <= w.length; i++) {
      const cand = w.slice(i, i + n).join(" ");
      if (!(n >= 2 || cand.length >= 8) || !catalogo.has(cand)) continue;
      const l = elegir(catalogo.get(cand)); if (l) return { ...l, via: "mencionada sin prefijo" };
    }
  }
  return null;
}

const filas = [];
for (let f = 0; ; f += 1000) {
  let j; for (let i = 0; ; i++) { try { j = await (await fetch(REST + `clientas?select=id,direccion&sucursal_nombre=eq.${SUC}&geo_precision=eq.sin_ubicar&direccion=not.is.null&order=id&limit=1000&offset=${f}`, { headers: H, signal: AbortSignal.timeout(30000) })).json(); break; } catch (e) { if (i >= 4) throw e; await sleep(3000); } }
  filas.push(...j.filter((x) => (x.direccion || "").trim())); if (j.length < 1000) break;
}
const porTexto = new Map();
for (const f of filas) { const k = f.direccion.replace(/\s+/g, " ").trim(); porTexto.set(k, [...(porTexto.get(k) || []), f.id]); }
console.log(`${filas.length} fichas con dirección sin ubicar · ${porTexto.size} textos distintos`);

const out = [];
for (const [texto, ids] of porTexto) {
  const r = buscarColonia(texto);
  out.push(r ? { texto, ids, ok: true, lat: +r.lat.toFixed(6), lng: +r.lng.toFixed(6), colonia: r.nombre, precision: ALCALDIAS.has(norm(r.nombre)) || r.place === "city_district" ? "alcaldia" : "colonia", via: r.via, km: Math.round(km(CENTRO, [r.lat, r.lng])) } : { texto, ids, ok: false });
}
fs.writeFileSync(path.join(dataDir, `${SLUG}_colonia.json`), JSON.stringify(out, null, 1));
const ok = out.filter((x) => x.ok && !excluir.some((e) => x.texto.toLowerCase().includes(e)));
console.log(`Ubicables por colonia: ${ok.length} de ${out.length} textos (${ok.reduce((n, x) => n + x.ids.length, 0)} fichas)`);
for (const x of ok.slice(0, 60)) console.log(`  ✓ ${x.texto.slice(0, 42).padEnd(42)} → ${x.colonia} (${x.km} km) [${x.precision} · ${x.via}]`);

if (aplicar) {
  let n = 0;
  for (const x of ok) {
    const campos = { lat: x.lat, lng: x.lng, geo_precision: x.precision, geo_fuente: `${SLUG}_colonia`, colonia: x.precision === "colonia" ? x.colonia : null, alcaldia: x.precision === "alcaldia" ? x.colonia : null, geo_actualizado: new Date().toISOString() };
    for (const id of x.ids) {
      let r; for (let k = 0; k < 4; k++) { try { r = await fetch(REST + `clientas?id=eq.${id}&geo_precision=eq.sin_ubicar`, { method: "PATCH", headers: H, body: JSON.stringify(campos), signal: AbortSignal.timeout(30000) }); break; } catch { await sleep(3000); } }
      if (r?.ok) n++; else console.log("error", id, r ? await r.text() : "sin conexión");
    }
  }
  console.log(`Actualizadas en la base: ${n}`);
}
