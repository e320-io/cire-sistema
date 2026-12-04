// Crea la ficha en `clientas` de las clientas del Google Calendar que no tienen ninguna (requiere la migración 067).
// Reglas de seguridad: celular de 10 dígitos, nombre completo (2 palabras), al menos un paquete, NINGUNA ficha con ese celular en ninguna sucursal
// y ninguna homónima en la misma sucursal. La ficha se fecha con su PRIMERA sesión, sin pasar de hoy (no con la fecha de creación ni a futuro), para no inundar el inicio de la lista del POS.
// Se marcan con ficha_origen = 'calendario'. Es repetible: lo ya creado deja de ser candidato.
// Uso:  node scripts/crear-fichas-calendario.mjs Polanco            → simulación (cuántas y una muestra)
//       node scripts/crear-fichas-calendario.mjs Polanco --aplicar  → crea las fichas
// Deshacer (solo las que aún no tengan paquetes/citas/tickets ligados): delete from clientas where ficha_origen = 'calendario' and sucursal_nombre = '<Sucursal>';
import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";
import { fileURLToPath } from "url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const SUC = { Coapa: 1, Valle: 2, Oriente: 3, Polanco: 4, Metepec: 5 };
const [suc, ...flags] = process.argv.slice(2);
const sinPaquete = flags.includes("--sin-paquete"); // incluye también a las que aún no tienen ningún paquete (solo celular y nombre completo)
if (!SUC[suc]) { console.error("Uso: node scripts/crear-fichas-calendario.mjs <Coapa|Valle|Oriente|Polanco|Metepec> [--aplicar] [--sin-paquete]"); process.exit(1); }
const aplicar = flags.includes("--aplicar");

const candidatas = `from clientas_calendario v
  where v.clienta_id is null and v.sucursal_nombre = '${suc}' and v.telefono ~ '^[0-9]{10}$' and cire_nom2(v.nombre) like '% %' and ${sinPaquete ? "true" : "v.n_paquetes > 0"}
    and not exists (select 1 from clientas c where c.sucursal_nombre = v.sucursal_nombre and cire_nom2(c.nombre) = cire_nom2(v.nombre))
    and not exists (select 1 from clientas c where right(regexp_replace(coalesce(c.telefono, ''), '\\D', '', 'g'), 10) = v.telefono)`;
const nombre = `initcap(btrim(regexp_replace(regexp_replace(v.nombre, '[^[:alpha:] ]', ' ', 'g'), ' +', ' ', 'g')))`;
const sql = aplicar
  ? `insert into clientas (nombre, telefono, sucursal_id, sucursal_nombre, created_at, ficha_origen)
     select ${nombre}, v.telefono, ${SUC[suc]}, v.sucursal_nombre,
            least(coalesce((select min((s->>'fecha')::date) from tarj_paquetes p cross join lateral jsonb_array_elements(coalesce(p.sesiones, '[]'::jsonb)) s
                      where p.clienta_id = v.id and s->>'fecha' is not null), current_date), current_date)::timestamp, 'calendario'
     ${candidatas} returning id;`
  : `select count(*) candidatas, string_agg(${nombre}, ' | ' order by ${nombre}) filter (where true) muestra ${candidatas.replace("from clientas_calendario v", "from clientas_calendario v")};`;
const tmp = path.join(root, ".cache", "fichas.sql"); fs.mkdirSync(path.dirname(tmp), { recursive: true }); fs.writeFileSync(tmp, sql);
const out = execFileSync("supabase", ["db", "query", "--linked", "-f", tmp], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const j = JSON.parse(out.slice(out.indexOf("{"), out.lastIndexOf("}") + 1));
if (aplicar) console.log(`${suc}: ${j.rows.length} fichas creadas (ficha_origen = 'calendario').`);
else console.log(`${suc}: ${j.rows[0].candidatas} candidatas. Muestra: ${String(j.rows[0].muestra || "").slice(0, 400)}\nSimulación. Agrega --aplicar para crearlas.`);
