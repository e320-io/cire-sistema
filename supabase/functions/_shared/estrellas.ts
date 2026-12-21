// Estrellitas por referidas: reglas y textos (los usan la tarjeta web, los pases de Wallet y los avisos). Funciones puras.
export const PREMIOS = [
  { tipo: "facial", nombre: "Facial de regalo", costo: 3 },
  { tipo: "moldeo", nombre: "Sesión de moldeo", costo: 5 },
] as const;
export const MIN_TICKET_PAQUETE = 1000; // un ticket con "(N ses)" y al menos este total cuenta como paquete comprado (el anticipo de $250 no)

export interface Estrellas {
  ganadas: number; usadas: number; disponibles: number; pendientes: number;
  meta: number | null; // siguiente premio al que apunta (costo en ⭐), null si ya alcanza el más caro
  premios: { tipo: string; nombre: string; costo: number; alcanza: boolean }[];
  canjeados: { tipo: string; fecha: string }[];
}
export function calcularEstrellas(ganadas: number, canjes: { tipo: string; estrellas: number; creado_en: string }[], pendientes = 0): Estrellas {
  const usadas = canjes.reduce((a, x) => a + x.estrellas, 0);
  const disponibles = Math.max(ganadas - usadas, 0);
  const premios = PREMIOS.map((p) => ({ ...p, alcanza: disponibles >= p.costo }));
  const sig = PREMIOS.find((p) => disponibles < p.costo);
  return { ganadas, usadas, disponibles, pendientes, meta: sig?.costo ?? null, premios, canjeados: canjes.map((x) => ({ tipo: x.tipo, fecha: x.creado_en.slice(0, 10) })) };
}
export const estrellasBarra = (disponibles: number, meta: number | null) => { const t = meta ?? Math.max(disponibles, 1); return "⭐".repeat(Math.min(disponibles, t)) + "☆".repeat(Math.max(t - disponibles, 0)); };

/** Texto corto para el pase. Siempre incluye cómo ganar; si ya hay estrellas, el avance y los premios que alcanza. */
export function estrellasTxt(e: Estrellas | null | undefined): { header: string; body: string } {
  const como = `Recomienda a una amiga: cuando compre su paquete y diga tu nombre, ganas ⭐. ${PREMIOS.map((p) => `${p.costo}⭐ = ${p.nombre.toLowerCase()}`).join(" · ")}.`;
  if (!e || (e.disponibles === 0 && e.pendientes === 0 && e.ganadas === 0)) return { header: "Recomienda y gana ⭐", body: como };
  const listos = e.premios.filter((p) => p.alcanza);
  const linea = listos.length
    ? `🎁 ¡Ya puedes canjear! ${listos.map((p) => `${p.nombre} (${p.costo}⭐)`).join(" o ")}. Pídelo en recepción.`
    : `Te faltan ${(e.meta ?? 0) - e.disponibles} para tu ${PREMIOS.find((p) => p.costo === e.meta)?.nombre.toLowerCase() ?? "premio"}.`;
  return { header: `Mis estrellas ${e.disponibles}⭐`, body: `${estrellasBarra(e.disponibles, e.meta)}\n${linea}${e.pendientes ? `\n${e.pendientes} amiga${e.pendientes > 1 ? "s" : ""} por confirmar su paquete.` : ""}` };
}

/** Carga las estrellas de una tarjeta con un lector REST (`rows`). */
// deno-lint-ignore no-explicit-any
export async function estrellasDe(rows: (path: string) => Promise<any[]>, tarjId: string): Promise<Estrellas> {
  const refs = await rows(`tarj_referidas?select=estado&referente_id=eq.${tarjId}`);
  const canjes = await rows(`tarj_premios?select=tipo,estrellas,creado_en&tarj_id=eq.${tarjId}&order=creado_en`);
  return calcularEstrellas(refs.filter((r) => r.estado === "abonada").length, canjes, refs.filter((r) => r.estado === "pendiente").length);
}
