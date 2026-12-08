// Completa fichas de Coapa (tabla `clientas`) con expedientes en papel transcritos a mano (JSON de scripts/data).
// Reglas: empata por celular dentro de Coapa Y el nombre debe parecerse (salvo "forzar_nombre"); SOLO escribe campos vacíos (nunca pisa);
// la dirección se guarda como texto con geo_precision 'sin_ubicar'. No crea fichas.
// Uso: node scripts/importar-expedientes-coapa.mjs <archivo.json>            → simulación
//      node scripts/importar-expedientes-coapa.mjs <archivo.json> --aplicar  → escribe
import fs from "fs";
import { createClient } from "@supabase/supabase-js";
for (const l of fs.readFileSync(".env.local", "utf8").split("\n")) { const m = l.match(/^\s*([\w.-]+)\s*=\s*(.*)\s*$/); if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, ""); }
const [archivo] = process.argv.slice(2), aplicar = process.argv.includes("--aplicar");
const sb = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_KEY);
const sa = (s) => String(s || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const pal = (n) => sa(n).replace(/[^a-z\s]/g, " ").split(/\s+/).filter((w) => w.length >= 3);
const lev = (a, b) => { const p = Array.from({ length: b.length + 1 }, (_, j) => j); for (let i = 1; i <= a.length; i++) { let prev = p[0]; p[0] = i; for (let j = 1; j <= b.length; j++) { const t = p[j]; p[j] = Math.min(p[j] + 1, p[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; } } return p[b.length]; };
const seParecen = (a, b) => pal(a).some((x) => pal(b).some((y) => lev(x, y) <= (Math.min(x.length, y.length) >= 6 ? 2 : Math.min(x.length, y.length) >= 4 ? 1 : 0)));
const filas = JSON.parse(fs.readFileSync(archivo, "utf8"));
const plan = [], sin = [];
for (const r of filas) {
  if (!r.tel) { sin.push(`#${r.n} ${r.nombre}: sin celular en el papel`); continue; }
  const { data } = await sb.from("clientas").select("id,nombre,telefono,email,fecha_nacimiento,fecha_ingreso,direccion,lat,expediente,tickets_papel,promo_papel").eq("sucursal_nombre", "Coapa").eq("telefono", r.tel);
  if (!data?.length) { sin.push(`#${r.n} ${r.nombre} (${r.tel}): no hay ficha en Coapa con ese celular`); continue; }
  for (const c of data) {
    if (!r.forzar_nombre && !seParecen(r.nombre, c.nombre)) { sin.push(`#${r.n} ${r.nombre} ≠ ficha «${c.nombre}» (${r.tel}): el nombre no se parece`); continue; }
    const set = {};
    if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(r.email || "") && !(c.email || "").trim()) set.email = r.email;
    if (r.nac && !c.fecha_nacimiento) set.fecha_nacimiento = r.nac;
    if (r.ing && !c.fecha_ingreso) set.fecha_ingreso = r.ing;
    if (r.dir && !(c.direccion || "").trim()) { set.direccion = r.dir; if (c.lat == null) set.geo_precision = "sin_ubicar"; }
    // El "Expediente No." del papel es en realidad el número de recibo/ticket (confirmado contra el Calendar: "recibo #1394"): se guarda junto a los tickets.
    const tk = [...new Set([...(r.tickets || []), ...(r.exp ? [String(r.exp)] : [])])];
    if (tk.length && !c.tickets_papel?.length) set.tickets_papel = tk;
    if (r.promo && !c.promo_papel) set.promo_papel = r.promo;
    if (Object.keys(set).length) plan.push({ n: r.n, id: c.id, nombre: c.nombre, set });
  }
}
for (const p of plan) console.log(`#${p.n} ${p.nombre}: ${Object.entries(p.set).filter(([k]) => k !== "geo_precision").map(([k, v]) => `${k}=${v}`).join(" | ")}`);
console.log("\nSin escribir:"); sin.forEach((s) => console.log("  -", s));
console.log(`\nFichas a completar: ${plan.length}`);
if (aplicar) { let ok = 0; for (const p of plan) { const { error } = await sb.from("clientas").update(p.set).eq("id", p.id); if (error) console.log("error", p.nombre, error.message); else ok++; } console.log("Actualizadas:", ok); }
