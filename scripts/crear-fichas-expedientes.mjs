// Crea en Coapa las fichas (tabla `clientas`) de expedientes en papel que NO existen (ni por celular ni por nombre exacto).
// Uso: node scripts/crear-fichas-expedientes.mjs <archivo.json> <n,n,...> [--aplicar]
import fs from "fs";
import { createClient } from "@supabase/supabase-js";
for (const l of fs.readFileSync(".env.local", "utf8").split("\n")) { const m = l.match(/^\s*([\w.-]+)\s*=\s*(.*)\s*$/); if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, ""); }
const [archivo, lista] = process.argv.slice(2), aplicar = process.argv.includes("--aplicar");
const sb = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_KEY);
const ns = lista.split(",").map(Number);
for (const r of JSON.parse(fs.readFileSync(archivo, "utf8")).filter((x) => ns.includes(x.n))) {
  const { data: ex } = await sb.from("clientas").select("id,nombre,telefono").eq("sucursal_nombre", "Coapa").or(`nombre.ilike.${r.nombre},${r.tel ? `telefono.eq.${r.tel}` : "id.is.null"}`);
  if (ex?.length) { console.log(`#${r.n} ${r.nombre}: YA EXISTE (${ex.map((e) => `${e.nombre}|${e.telefono}`).join("; ")}) → no se crea`); continue; }
  const f = { nombre: r.nombre, telefono: r.tel || null, sucursal_id: 1, sucursal_nombre: "Coapa", email: r.email || null, fecha_nacimiento: r.nac || null, fecha_ingreso: r.ing || null,
    direccion: r.dir || null, geo_precision: r.dir ? "sin_ubicar" : null, expediente: r.exp || null, tickets_papel: r.tickets?.length ? r.tickets : null, promo_papel: r.promo || null };
  console.log(`#${r.n} CREAR`, JSON.stringify(f));
  if (aplicar) { const { error } = await sb.from("clientas").insert([f]); console.log(error ? "  error: " + error.message : "  creada"); }
}
