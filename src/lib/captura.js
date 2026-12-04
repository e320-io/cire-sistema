// Captura desde la pestaña Clientas: lo que el equipo completa en la misma fila de la lista (celular, ticket de un paquete, domicilio).
//  - Domicilio → en la ficha (`clientas`), con su punto en el mapa calculado al guardar (src/lib/domicilio.js). Si la clienta no tiene ficha, se crea.
//  - Celular → tabla `clientas_ajustes` (el calendario es la fuente de los celulares y no se modifica desde aquí).
//  - Ticket → tabla `clientas_recibos_manuales`, validando que el recibo exista en Zettle de la cuenta de su sucursal.
// Las vistas (clientas_calendario, zettle_sin_cita…) usan estos datos como uno más, así que la fila se actualiza sola al recargar.
import { guardarDomicilio } from "./domicilio.js";
import { SUCURSALES_NAMES, fmt } from "./constantes.js";
import { fechaCorta, nombreLimpio } from "../components/clientas/ui.jsx";

export const celular10 = (t) => { const d = String(t || "").replace(/\D/g, ""); return d.length >= 10 ? d.slice(-10) : ""; };
const cuentaDe = (s) => (s === "Valle" || s === "Polanco" ? "valle_polanco" : String(s).toLowerCase());
export const numerosDe = (txt) => [...new Set((String(txt || "").match(/\d{2,6}/g) || []).map(Number))];

// ── Celular ──
export async function guardarTelefono(supabase, { tarjId, telefono, usuario }) {
  const tel = celular10(telefono);
  if (tel.length !== 10) throw new Error("El celular debe tener 10 dígitos.");
  const { error } = await supabase.from("clientas_ajustes").upsert(
    { tarj_id: tarjId, telefono: tel, capturado_por: usuario || null, capturado_en: new Date().toISOString() }, { onConflict: "tarj_id" });
  if (error) throw new Error(error.message);
  return tel;
}

// ── Ficha: si la clienta aún no tiene, se crea (necesita celular) ──
export async function asegurarFicha(supabase, c, usuario) {
  if (c.clienta_id) return c.clienta_id;
  const tel = celular10(c.telefono);
  if (!tel) throw new Error("Primero captura su celular: sin él no se puede crear su ficha.");
  const { data: ya } = await supabase.from("clientas").select("id").ilike("telefono", `%${tel}`).limit(1);
  if (ya?.[0]) return ya[0].id; // ya existe una ficha con ese celular (en cualquier sucursal): no se duplica
  const { data, error } = await supabase.from("clientas").insert([{ nombre: nombreLimpio(c.nombre), telefono: tel, sucursal_id: SUCURSALES_NAMES.indexOf(c.sucursal_nombre) + 1,
    sucursal_nombre: c.sucursal_nombre, ficha_origen: "dashboard" }]).select("id").single();
  if (error) throw new Error("No se pudo crear su ficha: " + error.message);
  return data.id;
}

// ── Domicilio ──
export async function guardarDomicilioClienta(supabase, { c, dom, usuario }) {
  const clientaId = await asegurarFicha(supabase, c, usuario);
  return guardarDomicilio(supabase, { clientaId, dom, usuario, sucursalNombre: c.sucursal_nombre });
}

// ── Ticket de un paquete ──
export async function validarRecibos(supabase, sucursal, numeros) {
  const { data, error } = await supabase.from("zettle_recibos_consulta").select("numero,fecha,total,servicios").eq("cuenta", cuentaDe(sucursal)).in("numero", numeros);
  if (error) throw new Error(error.message);
  const hallados = new Map((data || []).map((r) => [Number(r.numero), r]));
  return { encontrados: numeros.filter((n) => hallados.has(n)).map((n) => hallados.get(n)), faltan: numeros.filter((n) => !hallados.has(n)) };
}

export async function guardarTicket(supabase, { c, paquete, texto, usuario }) {
  const nums = numerosDe(texto);
  if (!nums.length) throw new Error("Escribe el número del recibo (por ejemplo 4162).");
  if (nums.length > 4) throw new Error("Máximo 4 recibos por paquete.");
  const v = await validarRecibos(supabase, c.sucursal_nombre, nums);
  if (v.faltan.length) throw new Error(`No encontré en Zettle de ${c.sucursal_nombre} el recibo ${v.faltan.map((n) => "#" + n).join(", ")}. Revisa el número.`);
  // Un recibo muy lejos de la primera sesión del paquete (más de 180 días, la misma ventana de las vistas) probablemente es otro: no se acepta.
  if (paquete.primera) {
    const ref = new Date(paquete.primera + "T00:00:00");
    const lejos = v.encontrados.find((r) => Math.abs((new Date(r.fecha + "T00:00:00") - ref) / 864e5) > 180);
    if (lejos) throw new Error(`El recibo #${lejos.numero} es del ${fechaCorta(lejos.fecha)} (${fmt(lejos.total)}), muy lejos de la primera sesión de este paquete (${fechaCorta(paquete.primera)}). Revisa que sea el correcto.`);
  }
  const { data: previo } = await supabase.from("clientas_recibos_manuales").select("id,numeros").eq("tarj_id", c.id).eq("paquete_nombre", paquete.nombre).maybeSingle();
  const ahora = new Date().toISOString();
  const r = previo
    ? await supabase.from("clientas_recibos_manuales").update({ numeros: [...new Set([...(previo.numeros || []).map(Number), ...nums])], capturado_por: usuario || null, capturado_en: ahora }).eq("id", previo.id)
    : await supabase.from("clientas_recibos_manuales").insert([{ tarj_id: c.id, sucursal: c.sucursal_nombre, paquete_nombre: paquete.nombre, fecha_ref: paquete.primera || null, numeros: nums, capturado_por: usuario || null }]);
  if (r.error) throw new Error(r.error.message);
  return v.encontrados;
}

// Recibos de Zettle sin ligar de la misma cuenta, cerca de la primera sesión del paquete (hasta 6, los más cercanos): el equipo elige en vez de teclear
export async function candidatosRecibos(supabase, sucursal, fechaRef) {
  const sucs = sucursal === "Valle" || sucursal === "Polanco" ? ["Valle", "Polanco"] : [sucursal];
  const ref = fechaRef ? new Date(fechaRef + "T00:00:00") : new Date();
  const dia = (n) => new Date(ref.getTime() + n * 864e5).toISOString().slice(0, 10);
  const { data, error } = await supabase.from("zettle_sin_cita").select("numero,fecha,total,servicios,sucursal_nombre")
    .in("sucursal_nombre", sucs).gte("fecha", dia(-45)).lte("fecha", dia(45)).limit(300);
  if (error) throw new Error(error.message);
  return (data || []).sort((a, b) => Math.abs(new Date(a.fecha) - ref) - Math.abs(new Date(b.fecha) - ref)).slice(0, 6);
}
