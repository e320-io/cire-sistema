// ¿Cabe otra cita a esta hora? Regla común de agenda-publica, tarjetas y lealtad (funciones puras, sin red).
//
// capacidad      = citas a la vez; en una sucursal con cabinas_extra, cuántas de LÁSER a la vez.
// cabinas_extra  = cabinas adicionales donde solo caben OTROS servicios (facial, moldeo, HIFU, valoración...). 0 = regla de siempre:
//                  cualquier evento ocupa un lugar, sin ver de qué es.
// Coapa: capacidad 1 + cabinas_extra 1 = dos citas a la vez, pero nunca dos de láser.
//
// Ante la duda se protege el láser: una cita cuenta como "otro" solo si su texto lo dice claramente y no menciona ninguna zona
// ni paquete de láser. Lo que no parece cita (comida, junta, bloqueo, día completo, sin celular ni servicio) cierra las dos cabinas.

import { clasificar, telDe } from "./calendario-clasificador.ts";

export type Ocupa = "laser" | "otro" | "cierra";
export type EventoCupo = {
  summary?: string; description?: string; start: { dateTime?: string; date?: string }; end: { dateTime?: string; date?: string };
  extendedProperties?: { private?: Record<string, string> };
};
export type Ocupado = { ini: number; fin: number; ocupa: Ocupa };
export type CfgCupo = { capacidad?: number | null; cabinas_extra?: number | null };

const norm = (t: unknown) => String(t ?? "").replace(/<[^>]+>/g, " ").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const OTRO = /\b(faciale?s?|facila|moldeos?|drenajes?|hifu|skin|despigmenta\w*|peelings?|radiofrecuencia|lipo ?laser|lift|cavitacion|masajes?|cire body|corporal(es)?|post ?op\w*)\b/;
// Zonas y palabras de depilación. "lipo láser" es un tratamiento corporal: se quita antes de buscar.
const LASER = /\b(laser|diodo|depila\w*|bikinis?|brazil\w*|brasil\w*|french|axilas?|piernas?|muslos?|pantorrillas?|brazos?|antebrazos?|bigote|labio|menton|patillas?|barba|rostro|espalda|pecho|abdomen|linea|gluteos?|interglute\w*|ingles?|manos?|pies|nuca|cuello|cuerpo completo|combos?|cc|zonas?)\b/;

/** Tipo de servicio a partir de su texto (nombre del paquete, título + descripción de la cita...). Lo dudoso es láser. */
export function servicioOcupa(texto: string): "laser" | "otro" {
  const t = norm(texto);
  return OTRO.test(t) && !LASER.test(t.replace(/\blipo ?laser\b/g, " ")) ? "otro" : "laser";
}

const NO_ES_CITA = new Set(["comida", "junta", "bloqueo", "tarea", "cumple", "dia_completo", "venta_producto"]);
/** Qué ocupa un evento del calendario. */
export function eventoOcupa(e: EventoCupo): Ocupa {
  if (!e.start.dateTime) return "cierra";
  const t = e.summary ?? "", d = e.description ?? "";
  const k = clasificar({ ini: e.start.dateTime, fin: e.end.dateTime, t, d });
  if (NO_ES_CITA.has(k.categoria)) return "cierra";
  const srv = e.extendedProperties?.private?.servicio_id;
  if (k.sesiones.some((s) => s.laser)) return "laser";
  // La valoración (también la de láser) va en la otra cabina, salvo que la cita incluya además una zona ("Valoración + Axilas").
  if ((srv === "valoracion" || k.categoria === "valoracion") && !/valoracion \+/.test(norm(d))) return "otro";
  if (servicioOcupa(`${t} ${d}`) === "otro") return "otro";
  return telDe(t) || k.sesiones.length || srv ? "laser" : "cierra";
}

const mixta = (cfg: CfgCupo) => (cfg.cabinas_extra ?? 0) > 0;
/** Prepara los eventos (ya filtrados: sin cancelados ni "Disponible"). Solo clasifica si la sucursal lo necesita. */
export function ocupadosDe<E extends EventoCupo>(cfg: CfgCupo, evs: E[], rango: (e: E) => [number, number]): Ocupado[] {
  return evs.map((e) => { const [ini, fin] = rango(e); return { ini, fin, ocupa: mixta(cfg) ? eventoOcupa(e) : "laser" }; });
}

// Los horarios se calculan para meses enteros en cada consulta: estas dos ayudas evitan agotar el cómputo de la función.
/** Solo lo que toca ese día (desde las 00:00, en ms). */
export const delDia = (ocupados: Ocupado[], inicioDia: number) => ocupados.filter((o) => o.ini < inicioDia + 864e5 && o.fin > inicioDia);
/** 630 -> "10:30" (sin pasar por Intl, que es lento). */
export const horaDe = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/** ¿Cabe una cita de [s, e) de ese tipo entre los ocupados? */
export function cabe(cfg: CfgCupo, ocupados: Ocupado[], s: number, e: number, ocupa: Ocupa): boolean {
  const cap = cfg.capacidad ?? 1, tras = ocupados.filter((o) => o.ini < e && o.fin > s);
  if (!mixta(cfg)) return tras.length < cap;
  if (tras.some((o) => o.ocupa === "cierra")) return false;
  // Se revisa cada momento en que empieza algo: dos faciales seguidos durante un láser largo usan una sola cabina.
  return [s, ...tras.map((o) => o.ini).filter((i) => i > s)].every((m) => {
    const ahi = tras.filter((o) => o.ini <= m && o.fin > m);
    return ahi.length < cap + (cfg.cabinas_extra ?? 0) && (ocupa === "otro" || ahi.filter((o) => o.ocupa === "laser").length < cap);
  });
}
