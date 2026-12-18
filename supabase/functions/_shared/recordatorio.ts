// Recordatorio de cita por WhatsApp: plantillas, envío y manejo de la respuesta de los botones.
// La plantilla hay que crearla y aprobarla en Meta (scripts/crear-plantillas-recordatorio.mjs) antes de activar nada.
// Al confirmar, la cita queda marcada con 🆗 en Google Calendar (la marca de "confirmada" del equipo); no se avisa a nadie por WhatsApp.

export type PlantillaRec = { name: string; body: string; ejemplo: string[]; botones?: string[] };
export const PLANTILLA_RECORDATORIO: PlantillaRec = {
  name: "agenda_recordatorio_cita",
  body: "Confirmación de cita\n\nHola {{1}}, te escribimos de CIRE Depilación 😊\nQueremos confirmar tu cita de {{2}} para el día {{3}} en el horario {{4}}.\nTe recordamos asistir con la zona limpia y rasurada. Si estás tomando algún medicamento o necesitas reagendar, puedes avisarnos por este medio.\nEn caso de no poder asistir, agradecemos nos informes con anticipación para ayudarte a reprogramar tu sesión.\n\nPor favor responde este mensaje",
  ejemplo: ["María", "Depilación Láser Diodo", "sábado 19 de diciembre", "2:30 pm"],
  botones: ["Confirmo", "Quiero reagendar"],
};

const env = (k: string) => Deno.env.get(k) ?? "";
const b64u = (b: ArrayBuffer | string) => { const u = typeof b === "string" ? new TextEncoder().encode(b) : new Uint8Array(b); let t = ""; u.forEach((c) => (t += String.fromCharCode(c))); return btoa(t).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
async function tokenCalendario(): Promise<string> {
  const sa = JSON.parse(env("GOOGLE_SERVICE_ACCOUNT_JSON")); const now = Math.floor(Date.now() / 1000);
  const head = b64u(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64u(JSON.stringify({ iss: sa.client_email, scope: "https://www.googleapis.com/auth/calendar.events", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 }));
  const der = Uint8Array.from(atob(sa.private_key.replace(/-----[^-]+-----/g, "").replace(/\s/g, "")), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(`${head}.${claim}`));
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${head}.${claim}.${b64u(sig)}` }) });
  const j = await r.json(); if (!j.access_token) throw new Error("Google auth"); return j.access_token;
}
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
  const cfg = await sb(`agenda_sucursales?slug=eq.${encodeURIComponent(f.sucursal)}&select=nombre,calendar_id`).then((r) => r.json()).then((a) => a?.[0]);
  const cuando = cuandoTxt(f.inicio);
  // Respuesta a la clienta (texto libre: está dentro de las 24 h de su mensaje)
  const a = from || "52" + f.tel;
  const texto = estado === "confirmada"
    ? `¡Gracias por confirmar, ${String(f.nombre ?? "").split(" ")[0] || ""}! 🩷 Te esperamos el ${cuando.toLowerCase()}.`.replace("  ", " ")
    : `Claro 🩷 Elige tu nuevo horario aquí: https://agenda.ciredepilacion.com/agendar/${f.sucursal}\nSi prefieres, también puedes responder este mensaje con el día y la hora que te acomodan y te ayudamos.`;
  await graph({ to: a, type: "text", text: { body: texto, preview_url: true } });
  // Confirmó: se marca la cita en Google Calendar con 🆗 al inicio del título (no ✅: ese es "ya vino" y mueve los sellos de la tarjeta)
  if (estado === "confirmada" && cfg?.calendar_id) {
    try {
      const tk = await tokenCalendario();
      const url = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(cfg.calendar_id)}/events/${encodeURIComponent(f.event_id)}`;
      const ev = await fetch(url, { headers: { Authorization: `Bearer ${tk}` } }).then((r) => r.json());
      const tit = String(ev.summary ?? "");
      if (ev.id && ev.status !== "cancelled" && !tit.includes("🆗")) {
        const r = await fetch(url, { method: "PATCH", headers: { Authorization: `Bearer ${tk}`, "Content-Type": "application/json" }, body: JSON.stringify({ summary: "🆗" + tit }) });
        if (!r.ok) console.error("recordatorio: no pude marcar 🆗", r.status, (await r.text()).slice(0, 200));
      }
    } catch (e) { console.error("recordatorio: calendario", e); }
  }
}
