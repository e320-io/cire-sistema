// Fotos de avance: reglas puras (las usan la tarjeta web, los pases y las pantallas de recepción).
export const META_FOTOS = 8;            // sesiones con foto válida para ganar el premio
export const PREMIO_FOTOS = "Facial de regalo";
export const VENTANA_DIAS = 21;         // una sesión admite foto hasta 21 días después
export const MAX_POR_SESION = 3;        // fotos por sesión (zonas distintas); cuenta la sesión, no la cantidad
export const MAX_POR_DIA = 6;
// Sin zonas íntimas: por decisión de CIRE no se piden fotos de bikini, brazilian ni glúteos.
export const ZONAS_FOTO = ["Piernas", "Brazos", "Axilas", "Espalda", "Abdomen", "Rostro", "Otra"];

export interface FotoFila { sesion_fecha: string; estado: string; sesion_n?: number | null }
// perdonadas: si su primera foto es de la sesión 3, las sesiones 1 y 2 se le perdonan (cuentan como hechas) y esa foto es la 3 de 8.
// total = perdonadas + sesiones con foto: es lo que se muestra y lo que cuenta para el premio.
export interface ProgresoFotos { sesiones: number; perdonadas: number; total: number; meta: number; ganados: number; canjeados: number; disponibles: number; faltan: number; pendientes: number }

export function calcularFotos(fotos: FotoFila[], premiosFotosCanjeados = 0): ProgresoFotos {
  const validas = fotos.filter((f) => f.estado === "valida").sort((a, b) => a.sesion_fecha.localeCompare(b.sesion_fecha));
  const sesiones = new Set(validas.map((f) => f.sesion_fecha)).size;
  const n0 = validas[0]?.sesion_n;
  const perdonadas = n0 && n0 > 1 ? Math.min(n0 - 1, META_FOTOS - 1) : 0;
  const total = sesiones + perdonadas, ganados = Math.floor(total / META_FOTOS);
  const disponibles = Math.max(ganados - premiosFotosCanjeados, 0);
  return { sesiones, perdonadas, total, meta: META_FOTOS, ganados, canjeados: premiosFotosCanjeados, disponibles, faltan: disponibles > 0 ? 0 : META_FOTOS - (total % META_FOTOS),
    pendientes: new Set(fotos.filter((f) => f.estado === "pendiente").map((f) => f.sesion_fecha)).size };
}

const dias = (a: string, b: string) => Math.round((Date.parse(b + "T12:00:00") - Date.parse(a + "T12:00:00")) / 864e5);
// Sesiones ya hechas (últimos 21 días) que todavía no tienen foto (válida o por revisar)
// deno-lint-ignore no-explicit-any
export function sesionesElegibles(paquetes: any[], fotos: FotoFila[], hoy: string) {
  const con = new Set(fotos.filter((f) => f.estado !== "rechazada").map((f) => f.sesion_fecha));
  const vistos = new Set<string>(); const out: { fecha: string; n: number | null; paquete: string }[] = [];
  for (const p of paquetes) for (const s of p.sesiones ?? []) {
    if (!s.fecha || s.fut || s.suelta || s.fecha > hoy || dias(s.fecha, hoy) > VENTANA_DIAS || con.has(s.fecha) || vistos.has(s.fecha)) continue;
    vistos.add(s.fecha); out.push({ fecha: s.fecha, n: s.n ?? null, paquete: p.nombre });
  }
  return out.sort((a, b) => b.fecha.localeCompare(a.fecha));
}

/** Texto para el pase: avance y premio. */
export function fotosTxt(p: ProgresoFotos | null | undefined, hayPendienteDeSubir = false): { header: string; body: string } {
  const sube = hayPendienteDeSubir ? "\n📸 Hoy toca tu foto: súbela desde tu tarjeta." : "";
  if (!p || (p.total === 0 && p.pendientes === 0)) return { header: "Mis fotos de avance 📸", body: `Sube una foto después de cada sesión y, con ${META_FOTOS}, te regalamos un ${PREMIO_FOTOS.toLowerCase()}.${sube}` };
  if (p.disponibles > 0) return { header: `Fotos de avance ${p.total}/${p.meta} 🎁`, body: `¡Lo lograste! Pide tu ${PREMIO_FOTOS.toLowerCase()} en recepción.${sube}` };
  return { header: `Fotos de avance ${p.total % META_FOTOS}/${p.meta}`, body: `${"📸".repeat(p.total % META_FOTOS)}${"▫️".repeat(META_FOTOS - (p.total % META_FOTOS))}${p.perdonadas ? `\nTus primeras ${p.perdonadas} sesiones ya cuentan 🩷` : ""}\nTe faltan ${p.faltan} para tu ${PREMIO_FOTOS.toLowerCase()}.${p.pendientes ? `\n${p.pendientes} foto${p.pendientes > 1 ? "s" : ""} por revisar.` : ""}${sube}` };
}

// deno-lint-ignore no-explicit-any
export async function fotosDe(rows: (path: string) => Promise<any[]>, tarjId: string) {
  const fotos = await rows(`tarj_fotos?select=sesion_fecha,estado,sesion_n&tarj_id=eq.${tarjId}`);
  const canj = await rows(`tarj_premios?select=id&tarj_id=eq.${tarjId}&origen=eq.fotos`);
  return calcularFotos(fotos, canj.length);
}

export interface FotosPase { progreso: ProgresoFotos; pendiente: boolean }
/** Lo que necesita el pase: avance y si hay una sesión reciente sin foto. */
// deno-lint-ignore no-explicit-any
export async function fotosPase(rows: (path: string) => Promise<any[]>, tarjId: string, hoy: string): Promise<FotosPase> {
  const fotos = await rows(`tarj_fotos?select=sesion_fecha,estado,sesion_n&tarj_id=eq.${tarjId}`);
  const canj = await rows(`tarj_premios?select=id&tarj_id=eq.${tarjId}&origen=eq.fotos`);
  const ps = (await rows(`tarj_paquetes?select=nombre,estado,sesiones&clienta_id=eq.${tarjId}&estado=eq.activo`));
  return { progreso: calcularFotos(fotos, canj.length), pendiente: sesionesElegibles(ps, fotos, hoy).length > 0 };
}
