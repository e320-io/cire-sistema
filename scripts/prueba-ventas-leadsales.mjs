// Prueba (solo lectura): compara los eventos ROJOS de Google Calendar con la tabla ventas_anuncios.
// Uso: node scripts/prueba-ventas-leadsales.mjs rojos.json [--desde=2026-12-01]
//   rojos.json = respuesta de recibos-calendario?modo=rojos&suc=todas&desde=...&hasta=...
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
for (const l of fs.readFileSync(path.join(root, ".env.local"), "utf8").split("\n")) { const m = l.match(/^\s*([\w.-]+)\s*=\s*(.*)\s*$/); if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, ""); }
const archivo = process.argv[2]; if (!archivo) { console.error("Uso: node scripts/prueba-ventas-leadsales.mjs rojos.json"); process.exit(1); }
const desde = (process.argv.find((x) => x.startsWith("--desde=")) || "--desde=2026-12-01").slice(8);
const rojos = JSON.parse(fs.readFileSync(archivo, "utf8")).eventos || [];
const h = { apikey: process.env.VITE_SUPABASE_KEY, Authorization: "Bearer " + process.env.VITE_SUPABASE_KEY };
const ventas = await (await fetch(`${process.env.VITE_SUPABASE_URL}/rest/v1/ventas_anuncios?fecha=gte.${desde}&select=fecha,nombre_clienta,telefono,sucursal,servicio,paquete,precio_total,anticipo,estado&order=fecha`, { headers: h })).json();

const sin = (s) => String(s || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();
const tel = (s) => (String(s || "").replace(/\D/g, "").slice(-10)) || "";
const palabras = (s) => new Set(sin(s).split(" ").filter((w) => w.length > 2));
const parecido = (a, b) => { const A = palabras(a), B = palabras(b); let c = 0; for (const w of A) if (B.has(w)) c++; return c >= 2; };
const casa = (v, e) => v.sucursal === e.sucursal && ((tel(v.telefono) && tel(v.telefono) === tel(e.tel)) || parecido(v.nombre_clienta, e.titulo));

const usadas = new Set(); const ok = [], faltan = [];
for (const e of rojos) { const v = ventas.find((x, i) => !usadas.has(i) && casa(x, e)); if (v) { usadas.add(ventas.indexOf(v)); ok.push({ e, v }); } else faltan.push(e); }
const sobran = ventas.filter((_, i) => !usadas.has(i));
console.log(`Eventos rojos: ${rojos.length} | ventas_anuncios desde ${desde}: ${ventas.length}`);
console.log(`\n✔ Coinciden: ${ok.length}`); ok.forEach(({ e, v }) => console.log(`  ${e.fecha} ${e.sucursal} · ${e.titulo}  ↔  ${v.nombre_clienta}`));
console.log(`\n＋ Rojo en Calendar pero NO en la tabla (posibles ventas faltantes): ${faltan.length}`); faltan.forEach((e) => console.log(`  ${e.fecha} ${e.sucursal} · ${e.titulo} · ${(e.descripcion || "").replace(/\s+/g, " ").slice(0, 110)}`));
console.log(`\n－ En la tabla sin evento rojo: ${sobran.length}`); sobran.forEach((v) => console.log(`  ${v.fecha} ${v.sucursal} · ${v.nombre_clienta}`));
