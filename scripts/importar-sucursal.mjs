// Completa las fichas de Metepec (tabla `clientas`) con la base "CLIENTES METEPEC" (correo, fecha de nacimiento, domicilio escrito, cómo nos conoció, fecha de ingreso).
// Reglas: se empata por celular (10 dígitos) dentro de Metepec Y el nombre debe parecerse (si no, queda en "revisar": un celular puede ser de la mamá);
// SOLO se escriben campos que están vacíos (nunca se pisa un dato); se omiten celulares repetidos dentro del CSV. El domicilio se guarda como texto con
// geo_precision 'sin_ubicar' (luego se ubica con el mismo proceso de Polanco). No crea fichas.
// Uso: node scripts/importar-metepec.mjs "<archivo.csv>"            → simulación (escribe scripts/data/metepec_plan.json)
//      node scripts/importar-metepec.mjs "<archivo.csv>" --aplicar  → escribe en la base
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { createClient } from "@supabase/supabase-js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
for (const f of [".env.local", ".env"]) {
  const p = path.join(root, f); if (!fs.existsSync(p)) continue;
  for (const l of fs.readFileSync(p, "utf8").split("\n")) { const m = l.match(/^\s*([\w.-]+)\s*=\s*(.*)\s*$/); if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, ""); }
}
const archivo = process.argv[2], aplicar = process.argv.includes("--aplicar");
const SUCURSAL = (process.argv.find((x) => x.startsWith("--sucursal=")) || "--sucursal=Metepec").slice(11); // Metepec (por defecto), Valle, Coapa, Oriente, Polanco
const SLUG = SUCURSAL.toLowerCase();
if (!archivo) { console.error('Uso: node scripts/importar-metepec.mjs "<archivo.csv>" [--aplicar]'); process.exit(1); }
const sb = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_KEY);

// ── CSV (con comillas y saltos de línea dentro de campos) ──
function parseCSV(t) {
  const rows = []; let r = [], c = "", q = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) { if (ch === '"') { if (t[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += ch; }
    else if (ch === '"') q = true;
    else if (ch === ",") { r.push(c); c = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && t[i + 1] === "\n") i++; r.push(c); rows.push(r); r = []; c = ""; }
    else c += ch;
  }
  if (c || r.length) { r.push(c); rows.push(r); }
  return rows;
}
const sinAcento = (s) => String(s || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const tel10 = (x) => { const d = String(x || "").replace(/\D/g, ""); return d.length >= 10 ? d.slice(-10) : ""; };
const correo = (x) => { const s = String(x || "").trim().toLowerCase(); return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s) ? s : ""; };
const MESES = { ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, set: 9, oct: 10, nov: 11, dic: 12 };
function fecha(x, { nacimiento = false } = {}) {
  const t = sinAcento(x).replace(/[.\s]+/g, " ").trim(); if (!t) return "";
  let d, m, y;
  let g = t.match(/^(\d{1,2})\s*[-\/ ]\s*([a-z]+)\s*[-\/ ]\s*(\d{2,4})$/);
  if (g) { d = +g[1]; m = MESES[g[2].slice(0, 3)]; y = +g[3]; }
  else { g = t.match(/^(\d{1,2})\s*[-\/ ]\s*(\d{1,2})\s*[-\/ ]\s*(\d{2,4})$/); if (g) { d = +g[1]; m = +g[2]; y = +g[3]; } }
  if (!m || !d) return "";
  if (y < 100) y += nacimiento ? (y > 26 ? 1900 : 2000) : 2000;
  const ok = nacimiento ? y >= 1930 && y <= 2012 : y >= 2015 && y <= 2026;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (!ok || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return "";
  return dt.toISOString().slice(0, 10);
}
const nombres = (n) => new Set(sinAcento(n).replace(/[^a-z\s]/g, " ").split(/\s+/).filter((w) => w.length >= 3));
const lev = (a, b) => { const p = Array.from({ length: b.length + 1 }, (_, j) => j); for (let i = 1; i <= a.length; i++) { let prev = p[0]; p[0] = i; for (let j = 1; j <= b.length; j++) { const t = p[j]; p[j] = Math.min(p[j] + 1, p[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; } } return p[b.length]; };
// los nombres se parecen si comparten al menos una palabra (tolerando 1 letra de error en palabras cortas y 2 en largas)
const seParecen = (a, b) => { for (const x of nombres(a)) for (const y of nombres(b)) if (lev(x, y) <= (Math.min(x.length, y.length) >= 6 ? 2 : Math.min(x.length, y.length) >= 4 ? 1 : 0)) return true; return false; };

const filas = parseCSV(fs.readFileSync(archivo, "utf8"));
const h = filas[0].map((x) => sinAcento(x).trim());
const ix = (re) => h.findIndex((x) => re.test(x));
const I = { nom: ix(/^nombre/), ap: ix(/paterno/), am: ix(/materno/), conoc: ix(/conocido/), nac: ix(/nacimiento/), tel: ix(/tel/), mail: ix(/mail/), dir: ix(/direcc/), ing: ix(/ingreso/) };
const d = filas.slice(1).filter((r) => r.some((x) => x.trim()));
const cuenta = {}; for (const r of d) { const t = tel10(r[I.tel]); if (t) cuenta[t] = (cuenta[t] || 0) + 1; }

const fichas = [];
for (let f = 0; ; f += 1000) {
  const { data, error } = await sb.from("clientas").select("id,nombre,created_at,telefono,email,fecha_nacimiento,direccion,como_nos_conocio,fecha_ingreso,lat,geo_precision").eq("sucursal_nombre", SUCURSAL).order("id").range(f, f + 999);
  if (error) throw error; fichas.push(...data); if (data.length < 1000) break;
}
// Hay VARIAS fichas por persona (una por visita). Se escribe en UNA por celular: la que usa el dashboard (clientas_calendario.clienta_id) y, si no hay, la más antigua.
const { data: usadas } = await sb.from("clientas_calendario").select("clienta_id").eq("sucursal_nombre", SUCURSAL).not("clienta_id", "is", null).limit(2000);
const idsDashboard = new Set((usadas || []).map((x) => x.clienta_id));
const porTelTodas = new Map();
for (const c of fichas) { const t = tel10(c.telefono); if (t) porTelTodas.set(t, [...(porTelTodas.get(t) || []), c]); }
const porTel = new Map();
for (const [t, cs] of porTelTodas) {
  const elegidas = cs.filter((c) => idsDashboard.has(c.id));
  if (!elegidas.length) elegidas.push(cs.slice().sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)) || a.id.localeCompare(b.id))[0]);
  porTel.set(t, elegidas);
}

const plan = [], revisar = [], omitidas = { sin_celular: 0, repetido_en_csv: 0, sin_ficha: 0 };
// Celular repetido en el CSV: si TODAS las filas parecen la misma persona (el nombre se parece) se fusionan (primer valor no vacío de cada columna); si no, se omite.
const nombreDe = (r) => [r[I.nom], r[I.ap], r[I.am]].join(" ").replace(/\s+/g, " ").trim();
const porCel = new Map(); for (const r of d) { const t = tel10(r[I.tel]); if (t) porCel.set(t, [...(porCel.get(t) || []), r]); }
const yaVistos = new Set();
for (let r of d) {
  const t = tel10(r[I.tel]);
  if (!t) { omitidas.sin_celular++; continue; }
  if (cuenta[t] > 1) {
    if (yaVistos.has(t)) continue; yaVistos.add(t);
    const grupo = porCel.get(t);
    if (!grupo.every((x) => seParecen(nombreDe(grupo[0]), nombreDe(x)))) { omitidas.repetido_en_csv++; continue; }
    r = grupo[0].map((_, k) => (grupo.map((x) => x[k]).find((v) => String(v || "").trim()) ?? ""));
  }
  const cs = porTel.get(t); if (!cs) { omitidas.sin_ficha++; continue; }
  const nombreCsv = [r[I.nom], r[I.ap], r[I.am]].join(" ").replace(/\s+/g, " ").trim();
  for (const c of cs) {
    if (!seParecen(nombreCsv, c.nombre)) { revisar.push({ tel: t, csv: nombreCsv, ficha: c.nombre }); continue; }
    const set = {};
    const mail = correo(r[I.mail]); if (mail && !(c.email || "").trim()) set.email = mail;
    const nac = fecha(r[I.nac], { nacimiento: true }); if (nac && !c.fecha_nacimiento) set.fecha_nacimiento = nac;
    const dir = r[I.dir].replace(/\s+/g, " ").trim(); if (dir && !(c.direccion || "").trim()) { set.direccion = dir; if (c.lat == null) set.geo_precision = "sin_ubicar"; }
    const con = r[I.conoc].replace(/\s+/g, " ").trim(); if (con && !(c.como_nos_conocio || "").trim()) set.como_nos_conocio = con;
    const ing = fecha(r[I.ing]); if (ing && !c.fecha_ingreso) set.fecha_ingreso = ing;
    if (Object.keys(set).length) plan.push({ id: c.id, nombre: c.nombre, set });
  }
}
fs.mkdirSync(path.join(root, "scripts", "data"), { recursive: true });
fs.writeFileSync(path.join(root, "scripts", "data", `${SLUG}_plan.json`), JSON.stringify({ plan, revisar, omitidas }, null, 1));
const n = (k) => plan.filter((p) => k in p.set).length;
console.log(`CSV: ${d.length} filas | fichas a completar: ${plan.length} (correo ${n("email")}, nacimiento ${n("fecha_nacimiento")}, domicilio ${n("direccion")}, cómo nos conoció ${n("como_nos_conocio")}, fecha de ingreso ${n("fecha_ingreso")})`);
console.log("Omitidas:", omitidas, "| celular coincide pero el nombre NO se parece (a revisar):", revisar.length);
for (const x of revisar.slice(0, 12)) console.log(`   ${x.tel}  CSV «${x.csv}»  ≠  ficha «${x.ficha}»`);
for (const p of plan.slice(0, 6)) console.log("  ej:", p.nombre, JSON.stringify(p.set));

if (aplicar) {
  let ok = 0, err = 0;
  const cola = [...plan];
  await Promise.all(Array.from({ length: 5 }, async () => {
    while (cola.length) {
      const p = cola.pop();
      for (let i = 0; i < 3; i++) {
        const { error } = await sb.from("clientas").update(p.set).eq("id", p.id);
        if (!error) { ok++; break; } if (i === 2) { err++; console.log("error", p.id, error.message); }
      }
    }
  }));
  console.log(`Actualizadas: ${ok} | con error: ${err}`);
}
