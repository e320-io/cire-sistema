// Recordatorio de cita por WhatsApp: plantillas, envío y manejo de la respuesta de los botones.
// Las plantillas hay que crearlas y aprobarlas en Meta (scripts/crear-plantillas-recordatorio.mjs) antes de activar nada.

export type PlantillaRec = { name: string; body: string; ejemplo: string[]; botones?: string[] };
export const PLANTILLA_RECORDATORIO: PlantillaRec = {
  name: "agenda_recordatorio_cita",
  body: "Confirmación de cita\n\nHola {{1}}, te escribimos de CIRE Depilación 😊\nQueremos confirmar tu cita de {{2}} para el día {{3}} en el horario {{4}}.\nTe recordamos asistir con la zona limpia y rasurada. Si estás tomando algún medicamento o necesitas reagendar, puedes avisarnos por este medio.\nEn caso de no poder asistir, agradecemos nos informes con anticipación para ayudarte a reprogramar tu sesión.\n\nPor favor responde este mensaje",
  ejemplo: ["María", "Depilación Láser Diodo", "sábado 19 de diciembre", "2:30 pm"],
  botones: ["Confirmo", "Quiero reagendar"],
};
export const PLANTILLA_AVISO_RESPUESTA: PlantillaRec = {
  name: "agenda_recordatorio_respuesta",
  body: "📩 Una clienta respondió el recordatorio de cita en CIRE {{1}}.\n\nClienta: {{2}}\nCelular: {{3}}\nCita: {{4}}\nRespondió: {{5}}\n\nSi pidió reagendar, ya le mandamos el enlace de la agenda en línea.",
  ejemplo: ["Coapa", "María López", "5512345678", "Sábado 19 de diciembre · 2:30 pm", "Confirmo"],
};

const env = (k: string) => Deno.env.get(k) ?? "";
const sb = (path: string, init: RequestInit = {}) =>
  fetch(`${env("SUPABASE_URL")}/rest/v1/${path}`, { ...init, headers: { apikey: env("SUPABASE_SERVICE_ROLE_KEY"), Authorization: `Bearer ${env("SUPABASE_SERVICE_ROLE_KEY")}`, "Content-Type": "application/json", ...(init.headers ?? {}) } });
export const waListo = () => !!env("WA_TOKEN") && !!env("WA_PHONE_ID");
const limpio = (t: unknown) => String(t ?? "").replace(/[\n\r\t]+/g, " ").replace(/ {4,}/g, "   ").trim().slice(0, 900) || "-";

async function graph(cuerpo: Record<string, unknown>): Promise<{ ok: boolean; wamid?: string; error?: string }> {
  const r = await fetch(`https://graph.facebook.com/v21.0/${env("WA_PHONE_ID")}/messages`, {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${env("WA_TOKEN")}` }, body: JSON.stringify({ messaging_product: "whatsapp", ...cuerpo }),
  });
  const t = await r.text();
  if (!r.ok) return { ok: false, error: t.slice(0, 400) };
  try { return { ok: true, wamid: JSON.parse(t).messages?.[0]?.id }; } catch { return { ok: true }; }
}

/** Manda el recordatorio con sus dos botones. El id de la fila viaja en el payload de cada botón. */
export function enviarRecordatorio(tel10: string, id: string, vars: string[]) {
  return graph({
    to: "52" + tel10, type: "template",
    template: { name: PLANTILLA_RECORDATORIO.name, language: { code: "es_MX" }, components: [
      { type: "body", parameters: vars.map((t) => ({ type: "text", text: limpio(t) })) },
      { type: "button", sub_type: "quick_reply", index: "0", parameters: [{ type: "payload", payload: `conf:${id}` }] },
      { type: "button", sub_type: "quick_reply", index: "1", parameters: [{ type: "payload", payload: `reag:${id}` }] },
    ] },
  });
}

const cap1 = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
export const cuandoTxt = (inicio: string) => {
  const d = new Date(inicio);
  return `${cap1(d.toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Mexico_City" }))} · ${horaTxt(inicio)}`;
};
export const horaTxt = (inicio: string) => new Date(inicio).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "America/Mexico_City" }).replace(" ", " ").replace(/\s?(AM|PM)/, (_m, x) => " " + x.toLowerCase());

/** Procesa los mensajes entrantes de un cambio del webhook de Meta: solo atiende los botones del recordatorio. */
// deno-lint-ignore no-explicit-any
export async function manejarMensajes(value: any) {
  for (const m of value?.messages ?? []) {
    const payload: string = m.button?.payload ?? m.interactive?.button_reply?.id ?? "";
    const mt = payload.match(/^(conf|reag):([0-9a-f-]{36})$/);
    if (!mt) continue;
    try { await responder(mt[1] === "conf" ? "confirmada" : "reagendar", mt[2], String(m.from ?? "")); } catch (e) { console.error("recordatorio respuesta", e); }
  }
}

async function responder(estado: "confirmada" | "reagendar", id: string, from: string) {
  const filas = await sb(`recordatorios_cita?id=eq.${id}&select=*`).then((r) => r.json());
  const f = Array.isArray(filas) ? filas[0] : null;
  if (!f) return;
  if (f.estado === estado) return; // ya registrada (Meta puede repetir el webhook)
  await sb(`recordatorios_cita?id=eq.${id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ estado, respuesta_en: new Date().toISOString() }) });
  const cfg = await sb(`agenda_sucursales?slug=eq.${encodeURIComponent(f.sucursal)}&select=nombre,avisos_tel`).then((r) => r.json()).then((a) => a?.[0]);
  const cuando = cuandoTxt(f.inicio);
  // Respuesta a la clienta (texto libre: está dentro de las 24 h de su mensaje)
  const a = from || "52" + f.tel;
  const texto = estado === "confirmada"
    ? `¡Gracias por confirmar, ${String(f.nombre ?? "").split(" ")[0] || ""}! 🩷 Te esperamos el ${cuando.toLowerCase()}.`.replace("  ", " ")
    : `Claro 🩷 Elige tu nuevo horario aquí: https://agenda.ciredepilacion.com/agendar/${f.sucursal}\nSi prefieres, también puedes responder este mensaje con el día y la hora que te acomodan y te ayudamos.`;
  await graph({ to: a, type: "text", text: { body: texto, preview_url: true } });
  // Aviso al equipo de la sucursal (plantilla; el equipo no está dentro de una conversación abierta)
  for (const t of cfg?.avisos_tel ?? []) {
    await graph({ to: String(t).replace(/\D/g, ""), type: "template", template: { name: PLANTILLA_AVISO_RESPUESTA.name, language: { code: "es_MX" }, components: [
      { type: "body", parameters: [cfg.nombre, f.nombre ?? "Clienta", f.tel, cuando, estado === "confirmada" ? "✅ Confirmo" : "🔁 Quiero reagendar"].map((x) => ({ type: "text", text: limpio(x) })) },
    ] } });
  }
}
