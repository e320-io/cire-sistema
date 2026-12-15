// Aplica scripts/data/<sucursal>_geo.json a la tabla `clientas` (requiere migración 059).
//  - Si la clienta ya existe en esa sucursal (mismo teléfono): solo COMPLETA datos vacíos y escribe domicilio/geo.
//  - Si no existe: la crea.   Nunca borra ni pisa nombre/teléfono existentes.
// Uso: node scripts/importar-clientas-geo.mjs polanco [--aplicar]      (sin --aplicar solo muestra el resumen)
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { createClient } from "@supabase/supabase-js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
for (const f of [".env.local", ".env"]) {
  const p = path.join(root, f); if (!fs.existsSync(p)) continue;
  for (const l of fs.readFileSync(p, "utf8").split("\n")) { const m = l.match(/^\s*([\w.-]+)\s*=\s*(.*)\s*$/); if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, ""); }
}
const [slug, flag] = process.argv.slice(2);
const SUC = { coapa: [1, "Coapa"], valle: [2, "Valle"], oriente: [3, "Oriente"], polanco: [4, "Polanco"], metepec: [5, "Metepec"] }[slug];
if (!SUC) { console.error("Sucursal: coapa|valle|oriente|polanco|metepec"); process.exit(1); }
const aplicar = flag === "--aplicar";
const sb = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_KEY);
const datos = JSON.parse(fs.readFileSync(path.join(root, "scripts", "data", `${slug}_geo.json`), "utf8"));

const { error: eMig } = await sb.from("clientas").select("lat").limit(1);
if (eMig) { console.error("Falta aplicar supabase/migrations/059_clientas_domicilio.sql:", eMig.message); process.exit(1); }

const existentes = [];
for (let f = 0; ; f += 1000) {
  const { data, error } = await sb.from("clientas").select("*").eq("sucursal_id", SUC[0]).order("id").range(f, f + 999);
  if (error) throw error; existentes.push(...data); if (data.length < 1000) break;
}
const porTel = new Map(existentes.filter((c) => c.telefono).map((c) => [c.telefono.replace(/\D/g, "").slice(-10), c]));

const norm = (x) => (x || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const cuentaNom = {}; existentes.forEach((c) => { const k = norm(c.nombre); cuentaNom[k] = (cuentaNom[k] || 0) + 1; });
const porNombre = new Map(existentes.filter((c) => cuentaNom[norm(c.nombre)] === 1).map((c) => [norm(c.nombre), c])); // solo nombres únicos
const usadas = new Set();
const GEO = ["direccion", "colonia", "alcaldia", "estado", "cp", "lat", "lng", "geo_precision", "geo_fuente"];
const RELLENAR = ["email", "sexo", "fecha_ingreso", "fecha_nacimiento", "como_nos_conocio"];
const nuevas = [], updates = [];
const fechaOk = (f) => { if (!f) return null; const d = new Date(f + "T00:00:00Z"); return !isNaN(d) && d.toISOString().slice(0, 10) === f && +f.slice(0, 4) > 1920 && d < new Date() ? f : null; };
let fechasMalas = 0;
for (const c of datos) {
  for (const k of ["fecha_nacimiento", "fecha_ingreso"]) if (c[k] && !fechaOk(c[k])) { fechasMalas++; c[k] = null; }
  // 1) mismo teléfono (si esa ficha no la usó ya otra fila del CSV: familiares comparten número) 2) mismo nombre único
  let ex = c.telefono && porTel.get(c.telefono);
  if (ex && usadas.has(ex.id) && norm(ex.nombre) !== norm(c.nombre)) ex = null;
  if (!ex) ex = porNombre.get(norm(c.nombre));
  // sin teléfono y nombre repetido en la base: usar una ficha libre con ese nombre (prefiere la que aún no tiene ubicación)
  if (!ex && !c.telefono) ex = existentes.filter((e) => norm(e.nombre) === norm(c.nombre) && !usadas.has(e.id)).sort((a, b) => (a.lat != null) - (b.lat != null))[0];
  if (ex && usadas.has(ex.id)) continue; // fila repetida del CSV
  if (ex) usadas.add(ex.id);
  const geo = Object.fromEntries(GEO.filter((k) => c[k] != null).map((k) => [k, c[k]]));
  if (c.lat != null) geo.geo_actualizado = new Date().toISOString();
  if (ex) {
    const patch = { ...geo };
    for (const k of RELLENAR) if (c[k] && !ex[k]) patch[k] = c[k];
    if (Object.keys(patch).length) updates.push([ex.id, patch]);
  } else {
    nuevas.push({ nombre: c.nombre, telefono: c.telefono || null, sucursal_id: SUC[0], sucursal_nombre: SUC[1],
      ...Object.fromEntries(RELLENAR.filter((k) => c[k]).map((k) => [k, c[k]])), ...geo });
  }
}
console.log(`(${fechasMalas} fechas inválidas descartadas)`);
console.log(`${SUC[1]}: ${datos.length} en CSV · ${updates.length} fichas existentes a completar · ${nuevas.length} nuevas`);
if (!aplicar) { console.log("Simulación. Agrega --aplicar para escribir."); process.exit(0); }
const conReintento = async (fn) => { for (let i = 0; i < 4; i++) { try { return await fn(); } catch (e) { if (i === 3) throw e; await new Promise((r) => setTimeout(r, 1500 * (i + 1))); } } };
for (let i = 0; i < nuevas.length; i += 50) { await conReintento(async () => { const { error } = await sb.from("clientas").insert(nuevas.slice(i, i + 50)); if (error) throw new Error(error.message); }); }
let n = 0;
for (let i = 0; i < updates.length; i += 5) {
  await Promise.all(updates.slice(i, i + 5).map(([id, patch]) => conReintento(async () => { const { error } = await sb.from("clientas").update(patch).eq("id", id); if (error) throw new Error(error.message); n++; })));
  if ((i / 5) % 20 === 0) console.log(`  ${n}/${updates.length} actualizadas`);
}
console.log(`Listo: ${nuevas.length} creadas, ${n} actualizadas.`);
