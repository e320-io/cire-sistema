// Carga scripts/data/zettle_raw.json (compras de Zettle: salida de sync-zettle?raw=true, solo lectura) en la tabla zettle_recibos.
// Uso: node scripts/cargar-zettle-recibos.mjs [--aplicar]   (sin --aplicar solo cuenta). Re-ejecutable (upsert).
// El SQL temporal se escribe en .cache/zr.sql (ignorado por git; se sobrescribe en cada corrida).
import fs from "fs";
import { execFileSync } from "child_process";
import path from "path";
import { fileURLToPath } from "url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const raw = JSON.parse(fs.readFileSync(path.join(root, "scripts", "data", "zettle_raw.json"), "utf8"));
const filas = Object.entries(raw).flatMap(([cuenta, rows]) =>
  rows.filter((p) => p.ticket_num != null).map((p) => ({
    zettle_uuid: p.zettle_uuid, cuenta, numero: p.ticket_num, fecha: p.fecha, sucursal_nombre: p.sucursal,
    servicios: p.servicios || [], total: p.total, metodo_pago: p.metodo_pago,
  })));
console.log(filas.length + " recibos");
if (!process.argv.includes("--aplicar")) process.exit(0);

const tmp = path.join(root, ".cache", "zr.sql");
fs.mkdirSync(path.dirname(tmp), { recursive: true });
const TAG = "$zj$";
for (let i = 0; i < filas.length; i += 1500) {
  const json = JSON.stringify(filas.slice(i, i + 1500)).split(TAG).join("");
  const sql = [
    "insert into zettle_recibos (zettle_uuid,cuenta,numero,fecha,sucursal_nombre,servicios,total,metodo_pago)",
    "select x.zettle_uuid,x.cuenta,x.numero,x.fecha::date,x.sucursal_nombre,array(select jsonb_array_elements_text(x.servicios)),x.total,x.metodo_pago",
    "from jsonb_to_recordset(" + TAG + json + TAG + "::jsonb) as x(zettle_uuid text,cuenta text,numero bigint,fecha text,sucursal_nombre text,servicios jsonb,total numeric,metodo_pago text)",
    "on conflict (zettle_uuid) do update set numero=excluded.numero, total=excluded.total, fecha=excluded.fecha, sucursal_nombre=excluded.sucursal_nombre, servicios=excluded.servicios, metodo_pago=excluded.metodo_pago;",
  ].join("\n");
  fs.writeFileSync(tmp, sql);
  execFileSync("supabase", ["db", "query", "--linked", "-f", tmp], { stdio: "pipe" });
  console.log("  " + Math.min(i + 1500, filas.length) + "/" + filas.length);
}
