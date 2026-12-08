// Publica el reporte HTML de Anuncios en la tabla reporte_anuncios (la pestaña Anuncios lo muestra).
// Uso: node scripts/publicar-reporte-anuncios.mjs <ruta-al-html> ["nota con el periodo"] [--aplicar]
//   sin --aplicar solo muestra el tamaño. El SQL temporal se escribe en .cache/ra.sql (ignorado por git).
import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";
import { fileURLToPath } from "url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const [archivo, nota = ""] = args;
if (!archivo) { console.error("Falta la ruta del HTML"); process.exit(1); }
const html = fs.readFileSync(archivo, "utf8");
console.log(`HTML: ${(html.length / 1024).toFixed(0)} KB`);
if (!process.argv.includes("--aplicar")) process.exit(0);

const TAG = "$ra$";
if (html.includes(TAG)) { console.error("El HTML contiene el delimitador " + TAG); process.exit(1); }
const sql = `insert into reporte_anuncios (id, html, nota, actualizado_en) values ('trimestre', ${TAG}${html}${TAG}, ${TAG}${nota}${TAG}, now())
on conflict (id) do update set html = excluded.html, nota = excluded.nota, actualizado_en = now();`;
const tmp = path.join(root, ".cache", "ra.sql");
fs.mkdirSync(path.dirname(tmp), { recursive: true });
fs.writeFileSync(tmp, sql);
execFileSync("supabase", ["db", "query", "--linked", "-f", tmp], { stdio: "pipe" });
console.log("Publicado.");
