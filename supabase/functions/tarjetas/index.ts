// Supabase Edge Function: tarjetas
// Lo que ve la clienta (tarjeta publicada), la vista previa para recepción y el "está bien / no me cuadra".
// Lee de tarj_* (las llena sync-tarjetas). NO manda mensajes ni escribe en Google Calendar.
//
// Público (con el código privado de la tarjeta):
//   ver      { token }                                   -> tarjeta de la clienta (solo si está publicada)
//   preview  { token }                                   -> la misma tarjeta + datos internos (para recepción; funciona aunque no esté publicada)
//   feedback { token, veredicto: si|no, paquete?, sellosReales?, nota?, origen: clienta|recepcion }
// Recepción (usuario + hash de system_users, igual que la función lealtad):
//   hoy      { usuario, hash, sucursal }                 -> citas de HOY del calendario de la sucursal, ligadas a su tarjeta

import { telDe, nombreDe } from "../_shared/calendario-clasificador.ts";
import { cabe, delDia, horaDe, ocupadosDe, servicioOcupa, type Ocupa } from "../_shared/cupo.ts";
import { estrellasDe, MIN_TICKET_PAQUETE, PREMIOS } from "../_shared/estrellas.ts";
import { calcularFotos, fotosDe, MAX_POR_DIA, MAX_POR_SESION, META_FOTOS, PREMIO_FOTOS, sesionesElegibles, ZONAS_FOTO } from "../_shared/fotos.ts";
import { duracionPaqueteLaser } from "../agenda-publica/duraciones.ts";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const env = (k: string) => Deno.env.get(k) ?? "";
const enc = encodeURIComponent;
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" } });
class Falla extends Error {}
const falla = (m: string): never => { throw new Falla(m); };
const sb = (path: string, init: RequestInit = {}) =>
  fetch(`${env("SUPABASE_URL")}/rest/v1/${path}`, { ...init, headers: { apikey: env("SUPABASE_SERVICE_ROLE_KEY"), Authorization: `Bearer ${env("SUPABASE_SERVICE_ROLE_KEY")}`, "Content-Type": "application/json", ...(init.headers ?? {}) } });
// deno-lint-ignore no-explicit-any
const rows = async (path: string): Promise<any[]> => { const r = await sb(path); const j = await r.json(); if (!Array.isArray(j)) throw new Error(`REST ${path.split("?")[0]}: ${JSON.stringify(j).slice(0, 200)}`); return j; };
const hoyMx = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });
const DIA = 864e5;

// deno-lint-ignore no-explicit-any
function visible(p: any) { // qué paquetes aparecen en la tarjeta: activos y los completos recientes (los inactivos no)
  if (p.estado === "inactivo") return false;
  if (p.estado === "completo" && p.ultima && Date.now() - Date.parse(p.ultima) > 150 * DIA) return false;
  return true;
}
// deno-lint-ignore no-explicit-any
function paquetePublico(p: any) {
  return {
    nombre: p.nombre, sellos: p.sellos, total: p.total, mant: p.mant, regalo: p.regalo, totalSupuesto: p.total_supuesto, combo: p.combo, estado: p.estado,
    porConfirmar: p.por_confirmar, proxima: p.proxima, ultima: p.ultima, leyendas: p.leyendas ?? [],
    citaAbierta: p.estado === "activo" && !!p.total && !p.proxima && p.sellos < p.total,
    // deno-lint-ignore no-explicit-any
    sesiones: (p.sesiones ?? []).map((s: any) => ({ fecha: s.fecha, n: s.n, inf: s.inf, ok: s.ok, no: s.no, fut: s.fut, suelta: s.suelta, zonas: s.zonas })),
  };
}
async function tarjeta(token: string, interno: boolean) {
  if (!/^[0-9a-f-]{36}$/i.test(String(token ?? ""))) falla("Tarjeta no encontrada.");
  const c = (await rows(`tarj_clientas?select=*&token=eq.${token}`))[0];
  if (!c) falla("Tarjeta no encontrada.");
  if (!interno && !c.publicada) falla("Tu tarjeta aún no está disponible.");
  const ps = (await rows(`tarj_paquetes?select=*&clienta_id=eq.${c.id}&order=orden`)).filter(visible);
  ps.sort((a, b) => Number(b.estado === "activo") - Number(a.estado === "activo"));
  const slug = (await rows(`agenda_sucursales?select=slug&nombre=eq.${enc(c.sucursal)}`))[0]?.slug ?? null;
  await revisarReferidas(c.id).catch(() => {}); // si una amiga suya ya compró, se abona antes de mostrar
  const base = { nombre: String(c.nombre).split(/\s+/)[0], sucursal: c.sucursal, slug, agendar: AGENDA_CLIENTA.includes(c.sucursal), paquetes: ps.map(paquetePublico), estrellas: await estrellasDe(rows, c.id) };
  if (!interno) return base;
  return { ...base, interno: { nombreCompleto: c.nombre, nivel: c.nivel, estricta: c.estricta, publicada: c.publicada, tituloCalendario: c.titulo_calendario, tel4: String(c.tel ?? "").slice(-4),
    // deno-lint-ignore no-explicit-any
    motivos: ps.map((p: any) => ({ paquete: p.nombre, alta: p.confianza?.alta, motivos: p.confianza?.motivos ?? [] })), sinAsignar: c.sin_asignar ?? [] } };
}

async function staff(b: Record<string, string>) {
  const u = String(b.usuario ?? ""), h = String(b.hash ?? "");
  if (!u || !/^[0-9a-f]{64}$/.test(h)) falla("Sesión no válida. Vuelve a entrar al sistema.");
  if (!(await rows(`system_users?select=username&username=eq.${enc(u)}&password_hash=eq.${h}`)).length) falla("Sesión no válida. Vuelve a entrar al sistema.");
}

// ---------- Google Calendar (solo lectura) para la lista de Hoy ----------
const b64u = (b: ArrayBuffer | string) => { const u = typeof b === "string" ? new TextEncoder().encode(b) : new Uint8Array(b); let t = ""; u.forEach((c) => (t += String.fromCharCode(c))); return btoa(t).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
async function token(): Promise<string> {
  const sa = JSON.parse(env("GOOGLE_SERVICE_ACCOUNT_JSON")); const now = Math.floor(Date.now() / 1000);
  const head = b64u(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64u(JSON.stringify({ iss: sa.client_email, scope: "https://www.googleapis.com/auth/calendar.events", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 }));
  const der = Uint8Array.from(atob(sa.private_key.replace(/-----[^-]+-----/g, "").replace(/\s/g, "")), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(`${head}.${claim}`));
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${head}.${claim}.${b64u(sig)}` }) });
  const j = await r.json(); if (!j.access_token) throw new Error("Google auth"); return j.access_token as string;
}
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { timeZone: "America/Mexico_City", hour: "2-digit", minute: "2-digit" });

// deno-lint-ignore no-explicit-any
const AGENDA_CLIENTA = ["Metepec", "Coapa", "Valle", "Polanco", "Oriente"]; // sucursales donde la clienta puede agendar su siguiente sesión (/agendar)
const PILOTO = ["Metepec", "Coapa"]; // sucursales donde recepción puede cerrar sesiones (escribe ✅ en Calendar)
const CAPTURA = ["Coapa"]; // sucursales donde la ficha sale vacía y recepción captura paquete / total / sesión al terminar (tarj_captura, migración 073)
const INI = "🪪 TARJETA CIRE", FIN = "🪪 FIN";
const QUITAR = new RegExp(`(?:\\s|<br\\s*/?>|&nbsp;)*${INI}[\\s\\S]*?${FIN}[^\\n<]*`, "i");
const limpio = (d: string) => d.replace(QUITAR, "").replace(/<\s*(br|\/p|\/div|\/li)\s*\/?>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\n{3,}/g, "\n\n").trim();
const esHtml = (d: string) => /<\/?(br|p|div|span|b|i|a|ul|li)\b/i.test(d);
async function llamar(fn: string, qs: string) {
  const r = await fetch(`${env("SUPABASE_URL")}/functions/v1/${fn}?${qs}`, { method: "POST", headers: { "x-sync-key": env("SYNC_KEY"), Authorization: `Bearer ${env("SUPABASE_SERVICE_ROLE_KEY")}` } });
  if (!r.ok) throw new Error(`${fn} ${r.status}`);
}
// Tras un cambio en la tarjeta, se avisa a Google / Apple Wallet para que actualicen el pase de esa clienta al momento.
// Si esas funciones aún no existen o no están configuradas, no pasa nada (la actualización diaria lo cubre).
// `msg`: además del cambio, un aviso con notificación en el pase de Google (en Apple el aviso sale solo al cambiar el campo):
//   { tipo: "evaluacion" } al terminar la sesión · { tipo: "siguiente", fecha, hora } al agendar la siguiente.
async function avisarWallets(token: string, msg?: { tipo: "evaluacion" | "siguiente" | "estrella"; fecha?: string; hora?: string; ref?: string }) {
  for (const fn of ["wallet-google", "wallet-apple"]) { try { await llamar(fn, `accion=actualizar&token=${enc(String(token))}`); } catch { /* aún no configurado */ } }
  if (msg) { try { await llamar("wallet-google", `accion=mensaje&token=${enc(String(token))}&tipo=${msg.tipo}${msg.fecha ? `&fecha=${enc(msg.fecha)}&hora=${enc(msg.hora ?? "")}` : ""}${msg.ref ? `&ref=${enc(msg.ref)}` : ""}`); } catch { /* sin pase o sin configurar */ } }
}
// deno-lint-ignore no-explicit-any
async function clientaPorToken(t: any) {
  if (!/^[0-9a-f-]{36}$/i.test(String(t ?? ""))) falla("Tarjeta no encontrada.");
  const c = (await rows(`tarj_clientas?select=*&token=eq.${t}`))[0]; if (!c) falla("Tarjeta no encontrada.");
  const suc = (await rows(`agenda_sucursales?select=nombre,calendar_id&nombre=eq.${enc(c.sucursal)}&calendar_id=not.is.null`))[0];
  if (!suc) falla("Esa sucursal no tiene calendario conectado.");
  return { c, suc };
}

// ---------- Agendar la siguiente sesión (recepción, piloto) ----------
const TZ = "America/Mexico_City", OFFSET = "-06:00";
const ymd = (ms: number) => new Date(ms).toLocaleDateString("en-CA", { timeZone: TZ });
const hm = (ms: number) => new Date(ms).toLocaleTimeString("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
const addDays = (d: string, n: number) => { const x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
// Espera mínima entre sesiones: 4 semanas (Valle, 8).
const minDias = (suc: string) => (suc === "Valle" ? 56 : 28);
const addMeses = (d: string, n: number) => { const x = new Date(d + "T12:00:00Z"); x.setUTCMonth(x.getUTCMonth() + n); return x.toISOString().slice(0, 10); };
const dow = (d: string) => new Date(d + "T12:00:00Z").getUTCDay();
const toMin = (h: string) => { const [a, b] = h.split(":").map(Number); return a * 60 + b; };
const inst = (dia: string, min: number) => new Date(`${dia}T${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}:00${OFFSET}`).getTime();
// deno-lint-ignore no-explicit-any
const rango = (e: any): [number, number] => e.start.dateTime ? [Date.parse(e.start.dateTime), Date.parse(e.end.dateTime)] : [Date.parse(`${e.start.date}T00:00:00${OFFSET}`), Date.parse(`${e.end.date}T00:00:00${OFFSET}`)];
const VENTANA = 365; // días hacia adelante (un año corrido: la agenda queda abierta a futuro)
// deno-lint-ignore no-explicit-any
async function eventosFuturos(calId: string, desde: number, hasta: number): Promise<any[]> {
  const tk = await token(); const out = []; let page = "";
  do {
    const u = new URL(`https://www.googleapis.com/calendar/v3/calendars/${enc(calId)}/events`);
    u.searchParams.set("timeMin", new Date(desde).toISOString()); u.searchParams.set("timeMax", new Date(hasta).toISOString()); u.searchParams.set("singleEvents", "true"); u.searchParams.set("maxResults", "2500"); if (page) u.searchParams.set("pageToken", page);
    const r = await fetch(u, { headers: { Authorization: `Bearer ${tk}` } }); const j = await r.json(); if (!r.ok) throw new Error("Google Calendar " + r.status);
    out.push(...(j.items ?? [])); page = j.nextPageToken ?? "";
  } while (page);
  return out;
}
// deno-lint-ignore no-explicit-any
function huecos(cfg: any, evs: any[], durMin: number, ocupa: Ocupa): Record<string, string[]> {
  const ahora = Date.now(); const ocupados = ocupadosDe(cfg, evs.filter((e) => e.status !== "cancelled" && e.transparency !== "transparent" && rango(e)[1] > ahora), rango);
  const hoy = ymd(ahora); const dias: Record<string, string[]> = {};
  for (let i = 0; i < VENTANA; i++) {
    const dia = addDays(hoy, i); const h = cfg.horario?.[String(dow(dia))]; if (!h) continue;
    const libres: string[] = [], hoyOcupan = delDia(ocupados, inst(dia, 0));
    for (let t = toMin(h[0]); t + durMin <= toMin(h[1]); t += cfg.intervalo_min) {
      const s = inst(dia, t), e = s + durMin * 60_000; if (s < ahora + 3600e3) continue;
      if (!cabe(cfg, hoyOcupan, s, e, ocupa)) continue;
      libres.push(horaDe(t));
    }
    if (libres.length) dias[dia] = libres;
  }
  return dias;
}
// Color de la cita nueva, igual que la agenda del sistema (colorCita): láser sesión 1 = rojo (11), sesión 2+ = azul (7, Peacock);
// facial / HIFU / corporal conservan el color de la cita de hoy (o el de su tipo si la de hoy no traía color).
function colorSiguiente(paquete: string, sesion: number, colorHoy?: string) {
  const n = paquete.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (/hifu|lift/.test(n)) return colorHoy ?? "9";
  if (/facial|skin|despigment/.test(n)) return colorHoy ?? "4";
  if (/moldeo|cire body|radiofrecuencia|cavi|corporal/.test(n)) return colorHoy ?? "3";
  return sesion <= 1 ? "11" : "7";
}
// Contexto común: cita de hoy de la clienta (para duración y datos), paquete elegido y número de la siguiente sesión.
// deno-lint-ignore no-explicit-any
async function contextoSiguiente(b: Record<string, any>) {
  await staff(b);
  const { c, suc } = await clientaPorToken(b.token);
  if (!PILOTO.includes(c.sucursal)) falla("Esta función aún no está activa en esta sucursal.");
  if (b.sucursal !== c.sucursal) falla(`Esta clienta es de ${c.sucursal}. Inicia sesión con esa sucursal.`);
  const cfg = (await rows(`agenda_sucursales?select=nombre,calendar_id,horario,intervalo_min,capacidad,cabinas_extra&nombre=eq.${enc(c.sucursal)}`))[0]; if (!cfg) falla("Sucursal sin agenda.");
  const H = { Authorization: `Bearer ${await token()}` };
  const g = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${enc(suc.calendar_id)}/events/${enc(String(b.eventoId ?? ""))}`, { headers: H }); const ev = await g.json();
  if (!g.ok || ev.status === "cancelled" || !ev.start?.dateTime) falla("No encontramos la cita de hoy en el calendario.");
  if (!c.tel || telDe(ev.summary ?? "") !== c.tel) falla("Esa cita no corresponde a esta clienta.");
  const suelta = b.modo === "suelta";
  const durMin = suelta ? Math.min(120, Math.max(15, Number(b.duracion) || 30)) : Math.max(15, Math.round((Date.parse(ev.end.dateTime) - Date.parse(ev.start.dateTime)) / 60000));
  const dia = ymd(Date.parse(ev.start.dateTime));
  const ps = (await rows(`tarj_paquetes?select=nombre,estado,sellos,total,total_supuesto,sesiones&clienta_id=eq.${c.id}&order=orden`)).filter(visible);
  // deno-lint-ignore no-explicit-any
  const p = ps.find((x: any) => x.nombre === b.paquete) ?? ps.find((x: any) => (x.sesiones ?? []).some((s: any) => s.fecha === dia)) ?? ps.find((x: any) => x.estado === "activo");
  if (!p) falla("No encontramos el paquete de esta clienta.");
  // deno-lint-ignore no-explicit-any
  const hoyS = (p.sesiones ?? []).find((s: any) => s.fecha === dia);
  const base = hoyS?.n ?? p.sellos + (/✅/.test(ev.summary ?? "") ? 0 : 1);
  const siguiente = base + 1;
  if (!suelta && p.total && !p.total_supuesto && siguiente > p.total) falla(`${p.nombre} ya está completo (${p.total} de ${p.total}). No hay siguiente sesión.`);
  const ocupa: Ocupa = suelta ? "laser" : servicioOcupa(p.nombre);
  return { c, suc, cfg, ev, durMin, ocupa, dia, p, siguiente, H, suelta };
}

const sinAc = (t: string) => String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
// Desde /agendar sin el enlace de la tarjeta: se identifica con celular + nombre (igual que "Reagendar mi cita").
// deno-lint-ignore no-explicit-any
async function identificarClienta(b: Record<string, any>) {
  const slug = String(b.slug ?? ""); const tel = String(b.telefono ?? "").replace(/\D/g, "").slice(-10);
  const nombre = sinAc(b.nombre).split(/\s+/).filter((w) => w.length >= 3);
  if (!slug || tel.length !== 10 || !nombre.length) falla("Escribe tu nombre y tu celular a 10 dígitos.");
  const suc = (await rows(`agenda_sucursales?select=nombre,calendar_id&slug=eq.${enc(slug)}&activa=eq.true&calendar_id=not.is.null`))[0]; if (!suc) falla("Esta sucursal aún no tiene agenda en línea.");
  const c = (await rows(`tarj_clientas?select=*&sucursal=eq.${enc(suc.nombre)}&tel=eq.${tel}`))[0];
  const palabras = c ? sinAc(c.nombre).split(/\s+/) : [];
  if (!c || !nombre.some((w) => palabras.includes(w))) falla("No encontramos un paquete con esos datos. Revisa tu nombre y celular, o escríbenos por WhatsApp.");
  return { c, suc };
}

// Agendar desde la tarjeta (la clienta). Reglas: tarjeta publicada (o recepción con sesión para probar), piloto, ≥4 semanas desde su última sesión (Valle 8),
// una sola cita por paquete, y si no es del grupo estricto: nunca sábados y el número de sesión lo confirma recepción.
// deno-lint-ignore no-explicit-any
async function contextoClienta(b: Record<string, any>) {
  const { c, suc } = b.token ? await clientaPorToken(b.token) : await identificarClienta(b);
  if (b.token && !c.publicada) await staff(b); // con el enlace de una tarjeta sin publicar solo sirve para probar con sesión de recepción
  if (!AGENDA_CLIENTA.includes(c.sucursal)) falla("Agendar desde tu tarjeta estará disponible pronto en tu sucursal.");
  if (!c.tel) falla("No encontramos tu celular en el calendario. Escríbenos por WhatsApp.");
  const cfg = (await rows(`agenda_sucursales?select=nombre,calendar_id,horario,intervalo_min,capacidad,cabinas_extra&nombre=eq.${enc(c.sucursal)}`))[0]; if (!cfg) falla("Sucursal sin agenda.");
  const ps = (await rows(`tarj_paquetes?select=nombre,estado,sellos,total,total_supuesto,tipo,mant,regalo,proxima,ultima,sesiones&clienta_id=eq.${c.id}&order=orden`)).filter(visible);
  // deno-lint-ignore no-explicit-any
  const opciones = ps.filter((p: any) => p.estado === "activo" && p.total && !p.total_supuesto && p.tipo === "laser" && !p.mant && !p.regalo && !p.proxima && p.sellos < p.total);
  const evs = await eventosFuturos(suc.calendar_id, Date.now() - 420 * DIA, Date.now() + (VENTANA + 2) * DIA);
  // deno-lint-ignore no-explicit-any
  const mias = evs.filter((e: any) => e.status !== "cancelled" && e.start?.dateTime && telDe(e.summary ?? "") === c.tel);
  // deno-lint-ignore no-explicit-any
  const futura = mias.filter((e: any) => Date.parse(e.start.dateTime) > Date.now() + 2 * 3600e3).sort((p: any, q: any) => p.start.dateTime.localeCompare(q.start.dateTime))[0];
  const H = { Authorization: `Bearer ${await token()}` };
  const base = { c, suc, cfg, opciones, H, p: null, siguiente: 0, minimo: "", durMin: 60, dias: {} as Record<string, string[]>, yaTiene: null, mensaje: null };
  if (!opciones.length) return { ...base, mensaje: "No encontramos un paquete con una siguiente sesión pendiente por agendar. Si ya tienes cita, usa «Reagendar mi cita»; si no, escríbenos por WhatsApp." };
  // deno-lint-ignore no-explicit-any
  const p = opciones.find((x: any) => x.nombre === b.paquete) ?? (opciones.length === 1 ? opciones[0] : null);
  if (!p) return { ...base, mensaje: "Elige el paquete que quieres agendar." };
  if (futura) return { ...base, p, yaTiene: { fecha: ymd(Date.parse(futura.start.dateTime)), hora: hm(Date.parse(futura.start.dateTime)) }, mensaje: `Ya tienes una cita agendada el ${ymd(Date.parse(futura.start.dateTime))} a las ${hm(Date.parse(futura.start.dateTime))}. Si quieres cambiarla usa «Reagendar mi cita».` };
  // duración: la de las zonas de su paquete (Axilas 15, French bikini 30…); si alguna zona no se reconoce, la de su última cita ✅; si no hay, 60
  // deno-lint-ignore no-explicit-any
  const ultima = mias.filter((e: any) => /✅/.test(e.summary ?? "")).sort((p: any, q: any) => q.start.dateTime.localeCompare(p.start.dateTime))[0];
  const durMin = duracionPaqueteLaser(p.nombre) ?? (ultima ? Math.max(15, Math.round((Date.parse(ultima.end.dateTime) - Date.parse(ultima.start.dateTime)) / 60000)) : 60);
  const desde = p.ultima ? addDays(String(p.ultima).slice(0, 10), minDias(c.sucursal)) : hoyMx();
  const minimo = desde > hoyMx() ? desde : hoyMx();
  const todos = huecos(cfg, evs, durMin, "laser"); const dias: Record<string, string[]> = {};
  for (const [f, hs] of Object.entries(todos)) { if (f < minimo) continue; if (!c.estricta && dow(f) === 6) continue; dias[f] = hs; }
  // deno-lint-ignore no-explicit-any
  const hechas = (p.sesiones ?? []).filter((s: any) => !s.fut && !s.suelta && s.n != null).map((s: any) => s.n);
  const siguiente = (hechas.length ? Math.max(...hechas) : p.sellos) + 1;
  return { ...base, p, siguiente, minimo, durMin, dias };
}

// ---------- Referidas con estrellitas ----------
const t10 = (t: unknown) => { const d = String(t ?? "").replace(/\D/g, ""); return d.length >= 10 ? d.slice(-10) : ""; };
// ¿La amiga ya compró un paquete? Ticket con "(N ses)" y total >= MIN_TICKET_PAQUETE (el anticipo de $250 no cuenta). Se liga por el celular de su ficha.
async function compraPaquete(tel: string, desde: string) {
  const cands = await rows(`clientas?select=id,telefono&telefono=ilike.*${tel.slice(-4)}*`);
  const ids = cands.filter((x) => t10(x.telefono) === tel).map((x) => x.id);
  if (!ids.length) return null;
  const tks = await rows(`tickets?select=id,servicios,total,fecha&clienta_id=in.(${ids.join(",")})&fecha=gte.${desde}&order=fecha`);
  return tks.find((t) => (t.servicios ?? []).some((x: string) => /\(\d+\s*ses\)/i.test(x)) && Number(t.total) >= MIN_TICKET_PAQUETE) ?? null;
}
// deno-lint-ignore no-explicit-any
async function abonarReferida(r: any, motivo: string, ticketId?: string) {
  const u = await sb(`tarj_referidas?id=eq.${r.id}&estado=eq.pendiente`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ estado: "abonada", motivo, ticket_id: ticketId ?? null, abonada_en: new Date().toISOString() }) }).then((x) => x.json());
  if (!Array.isArray(u) || !u.length) return false; // ya estaba abonada
  const ref = (await rows(`tarj_clientas?select=token&id=eq.${r.referente_id}`))[0];
  if (ref) await avisarWallets(ref.token, { tipo: "estrella", ref: r.id });
  return true;
}
// Abona las referidas pendientes cuya amiga ya compró un paquete (de una referente o de todas)
async function revisarReferidas(referenteId?: string) {
  const pend = await rows(`tarj_referidas?select=*&estado=eq.pendiente${referenteId ? `&referente_id=eq.${referenteId}` : ""}&limit=60`);
  let n = 0;
  for (const r of pend) {
    const desde = new Date(Date.parse(r.creado_en) - 3 * DIA).toISOString().slice(0, 10);
    const t = await compraPaquete(r.nueva_tel, desde);
    if (t && await abonarReferida(r, "Paquete comprado (ticket del sistema)", t.id)) n++;
  }
  return n;
}

// ---------- Fotos de avance (bucket privado "avances") ----------
const ST = () => `${env("SUPABASE_URL")}/storage/v1`;
const stH = () => ({ apikey: env("SUPABASE_SERVICE_ROLE_KEY"), Authorization: `Bearer ${env("SUPABASE_SERVICE_ROLE_KEY")}` });
async function urlsFirmadas(paths: string[]): Promise<Record<string, string>> {
  if (!paths.length) return {};
  const r = await fetch(`${ST()}/object/sign/avances`, { method: "POST", headers: { ...stH(), "Content-Type": "application/json" }, body: JSON.stringify({ expiresIn: 3600, paths }) });
  const j = await r.json(); if (!r.ok || !Array.isArray(j)) return {};
  // deno-lint-ignore no-explicit-any
  return Object.fromEntries(j.filter((x: any) => x.signedURL).map((x: any) => [x.path, `${env("SUPABASE_URL")}/storage/v1${x.signedURL}`]));
}
// deno-lint-ignore no-explicit-any
async function fotosPropias(c: any) {
  const fs = await rows(`tarj_fotos?select=id,sesion_fecha,sesion_n,paquete,zona,path,comentario,estado,creado_en&tarj_id=eq.${c.id}&order=sesion_fecha.desc,creado_en.desc&limit=60`);
  const urls = await urlsFirmadas(fs.map((f) => f.path));
  return fs.map((f) => ({ id: f.id, fecha: f.sesion_fecha, n: f.sesion_n, paquete: f.paquete, zona: f.zona, comentario: f.comentario, estado: f.estado, url: urls[f.path] ?? null }));
}
// deno-lint-ignore no-explicit-any
async function estadoFotos(c: any) {
  const ps = (await rows(`tarj_paquetes?select=nombre,estado,sesiones,ultima&clienta_id=eq.${c.id}&order=orden`)).filter(visible);
  const fs = await rows(`tarj_fotos?select=sesion_fecha,estado,sesion_n&tarj_id=eq.${c.id}`);
  const canj = await rows(`tarj_premios?select=id&tarj_id=eq.${c.id}&origen=eq.fotos`);
  const consent = (await rows(`tarj_fotos_consentimiento?select=aceptado_en,uso_publicitario&tarj_id=eq.${c.id}`))[0] ?? null;
  return { consentido: !!consent, publicitario: !!consent?.uso_publicitario, progreso: calcularFotos(fs, canj.length), elegibles: sesionesElegibles(ps, fs, hoyMx()), zonas: ZONAS_FOTO, premio: PREMIO_FOTOS, meta: META_FOTOS, fotos: await fotosPropias(c) };
}
async function clientaPublicada(t: unknown) {
  if (!/^[0-9a-f-]{36}$/i.test(String(t ?? ""))) falla("Tarjeta no encontrada.");
  const c = (await rows(`tarj_clientas?select=*&token=eq.${t}`))[0]; if (!c) falla("Tarjeta no encontrada.");
  if (!c.publicada) falla("Tu tarjeta aún no está disponible.");
  return c;
}

// deno-lint-ignore no-explicit-any
async function accion(b: Record<string, any>) {
  switch (b.accion) {
    case "ver": return await tarjeta(b.token, false);
    case "preview": return await tarjeta(b.token, true);

    case "feedback": {
      const c = (await rows(`tarj_clientas?select=id,publicada&token=eq.${enc(String(b.token ?? ""))}`))[0];
      if (!c) falla("Tarjeta no encontrada.");
      const origen = b.origen === "recepcion" ? "recepcion" : "clienta";
      if (origen === "clienta" && !c.publicada) falla("Tu tarjeta aún no está disponible.");
      if (!["si", "no"].includes(b.veredicto)) falla("Respuesta no válida.");
      const hace = new Date(Date.now() - DIA).toISOString();
      if ((await rows(`tarj_feedback?select=id&clienta_id=eq.${c.id}&created_at=gte.${hace}`)).length >= 20) falla("Ya recibimos varias respuestas hoy. Gracias.");
      const sr = Number.isInteger(b.sellosReales) && b.sellosReales >= 0 && b.sellosReales <= 30 ? b.sellosReales : null;
      const r = await sb("tarj_feedback", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ clienta_id: c.id, paquete: String(b.paquete ?? "").slice(0, 80) || null, veredicto: b.veredicto, sellos_reales: sr, nota: String(b.nota ?? "").slice(0, 500) || null, origen }) });
      if (!r.ok) throw new Error("feedback: " + (await r.text()).slice(0, 200));
      return { ok: true };
    }

    case "hoy": {
      await staff(b);
      const suc = (await rows(`agenda_sucursales?select=nombre,calendar_id&nombre=eq.${enc(String(b.sucursal ?? ""))}&calendar_id=not.is.null`))[0];
      if (!suc) falla("Esa sucursal no tiene calendario conectado.");
      const dia = hoyMx(); const ini = new Date(`${dia}T00:00:00-06:00`), fin = new Date(ini.getTime() + DIA);
      const u = new URL(`https://www.googleapis.com/calendar/v3/calendars/${enc(suc.calendar_id)}/events`);
      u.searchParams.set("timeMin", ini.toISOString()); u.searchParams.set("timeMax", fin.toISOString()); u.searchParams.set("singleEvents", "true"); u.searchParams.set("orderBy", "startTime"); u.searchParams.set("maxResults", "250");
      const r = await fetch(u, { headers: { Authorization: `Bearer ${await token()}` } }); const j = await r.json(); if (!r.ok) throw new Error("Google Calendar " + r.status);
      const cl = await rows(`tarj_clientas?select=id,clave,nombre,token,nivel,estricta,publicada&sucursal=eq.${enc(suc.nombre)}`);
      const porClave = new Map(cl.map((x) => [x.clave, x]));
      const ids = cl.map((x) => x.id); void ids;
      // deno-lint-ignore no-explicit-any
      const citas = (j.items ?? []).filter((e: any) => e.status !== "cancelled" && e.start?.dateTime).map((e: any) => ({ e, tel: telDe(e.summary ?? ""), nombre: nombreDe(e.summary ?? "") })).filter((x: { tel: string }) => x.tel);
      const claves = [...new Set(citas.map((x: { tel: string }) => x.tel))];
      // deno-lint-ignore no-explicit-any
      const paq: any[] = claves.length ? await rows(`tarj_paquetes?select=clienta_id,nombre,sellos,total,estado,proxima&clienta_id=in.(${claves.map((t) => porClave.get(t as string)?.id).filter(Boolean).join(",") || "00000000-0000-0000-0000-000000000000"})`) : [];
      // deno-lint-ignore no-explicit-any
      const lista = citas.map((x: any) => {
        const c = porClave.get(x.tel); const ps = c ? paq.filter((p) => p.clienta_id === c.id && p.estado === "activo") : [];
        return { hora: hhmm(x.e.start.dateTime), titulo: String(x.e.summary ?? "").slice(0, 90), vino: /✅/.test(x.e.summary ?? ""),
          clienta: c ? { nombre: c.nombre, token: c.token, nivel: c.nivel, estricta: c.estricta, publicada: c.publicada, resumen: ps.map((p) => `${p.nombre} ${p.sellos}${p.total ? "/" + p.total : ""}`).join(" · ") } : null };
      });
      return { sucursal: suc.nombre, dia, citas: lista };
    }
    case "sesion_hoy": {
      await staff(b);
      const { c, suc } = await clientaPorToken(b.token);
      const dia = hoyMx(); const ini = new Date(`${dia}T00:00:00-06:00`), fin = new Date(ini.getTime() + DIA);
      const u = new URL(`https://www.googleapis.com/calendar/v3/calendars/${enc(suc.calendar_id)}/events`);
      u.searchParams.set("timeMin", ini.toISOString()); u.searchParams.set("timeMax", fin.toISOString()); u.searchParams.set("singleEvents", "true"); u.searchParams.set("orderBy", "startTime"); u.searchParams.set("maxResults", "250");
      const r = await fetch(u, { headers: { Authorization: `Bearer ${await token()}` } }); const j = await r.json(); if (!r.ok) throw new Error("Google Calendar " + r.status);
      const ps = (await rows(`tarj_paquetes?select=nombre,estado,sellos,total,total_supuesto,sesiones,combo&clienta_id=eq.${c.id}&order=orden`)).filter(visible);
      const cierres = await rows(`tarj_cierres?select=evento_id,faltaron&clienta_id=eq.${c.id}&fecha=eq.${dia}`);
      const abiertas = (await rows(`tarj_abiertas?select=paquete&clienta_id=eq.${c.id}&fecha=eq.${dia}`)).map((x: { paquete: string }) => x.paquete);
      // deno-lint-ignore no-explicit-any
      const citas = (j.items ?? []).filter((e: any) => e.status !== "cancelled" && e.start?.dateTime && c.tel && telDe(e.summary ?? "") === c.tel).map((e: any) => {
        // deno-lint-ignore no-explicit-any
        const hoySes = ps.flatMap((p: any) => (p.sesiones ?? []).filter((s: any) => s.fecha === dia).map((s: any) => ({ paquete: p.nombre, n: s.n ?? null, zonas: s.zonas ?? [] })));
        return { id: e.id, hora: hhmm(e.start.dateTime), titulo: String(e.summary ?? ""), vino: /✅/.test(e.summary ?? ""), descripcion: limpio(String(e.description ?? "")).slice(0, 300), sesionesHoy: hoySes,
          // deno-lint-ignore no-explicit-any
          cierre: cierres.find((x: any) => x.evento_id === e.id)?.faltaron ?? null };
      });
      // deno-lint-ignore no-explicit-any
      const resumen = ps.filter((p: any) => p.estado === "activo").map((p: any) => ({ nombre: p.nombre, sellos: p.sellos, total: p.total_supuesto ? null : p.total, incluye: p.combo?.incluye ?? null }));
      // Coapa: recepción VALIDA la wallet en cada clienta (bien / no está bien). Si no está bien, se borra y se captura lo de hoy.
      const captura = CAPTURA.includes(c.sucursal);
      // deno-lint-ignore no-explicit-any
      const caps: any[] = captura ? await rows(`tarj_captura?select=paquete,total,sesion_n,fecha&clienta_id=eq.${c.id}&order=fecha.desc,creado_en.desc`) : [];
      const validacion = captura ? ((await rows(`tarj_revision?select=veredicto,revisado_por,revisado_en&tarj_id=eq.${c.id}`))[0] ?? null) : null;
      const vistos = new Set<string>(); const capturados = caps.filter((x) => (vistos.has(x.paquete) ? false : (vistos.add(x.paquete), true)));
      // Combos del catálogo del POS (columna `incluye`): "Combo Playa Brazilian Mujer (8 ses)" → { nombre: "Combo Playa Brazilian", zonas: ["Medias piernas", "Axilas", "Bikini brazilian"] }
      // deno-lint-ignore no-explicit-any
      const combos = captura ? (await rows("catalogo?select=nombre,incluye&activo=eq.true&incluye=not.is.null")).map((x: any) => ({
        nombre: String(x.nombre).replace(/\s*\(\d+\s*ses\)\s*$/i, "").replace(/\s+(mujer|hombre)\s*$/i, "").trim(),
        zonas: String(x.incluye).replace(/\s+a elegir/gi, "").split(/,\s*|\s+y\s+/).map((z: string) => z.trim()).filter(Boolean).map((z: string) => z[0].toUpperCase() + z.slice(1)),
      })).filter((x: { zonas: string[] }) => x.zonas.length) : [];
      await revisarReferidas(c.id).catch(() => {});
      const tel = t10(c.tel);
      const refRow = tel ? (await rows(`tarj_referidas?select=id,estado,referente_id&nueva_tel=eq.${tel}`))[0] : null;
      const refNombre = refRow ? (await rows(`tarj_clientas?select=nombre&id=eq.${refRow.referente_id}`))[0]?.nombre ?? null : null;
      const referida = refRow ? { id: refRow.id, estado: refRow.estado, referente: refNombre } : null;
      return { clienta: { nombre: c.nombre, sucursal: c.sucursal, token: c.token, estricta: c.estricta }, piloto: PILOTO.includes(c.sucursal), captura, capturados, validacion, combos, dia, citas, paquetes: resumen, abiertas, referida, estrellas: await estrellasDe(rows, c.id) };
    }

    case "referente_buscar": {
      await staff(b);
      const q = String(b.q ?? "").trim().slice(0, 60);
      if (q.length < 3) return { resultados: [] };
      const digs = q.replace(/\D/g, "");
      const filtro = digs.length >= 4 ? `tel=ilike.*${digs.slice(-10)}*` : `nombre=ilike.*${enc(q.replace(/[*%]/g, " "))}*`;
      const r = await rows(`tarj_clientas?select=id,nombre,sucursal,tel&${filtro}&order=nombre&limit=8`);
      return { resultados: r.map((x) => ({ id: x.id, nombre: x.nombre, sucursal: x.sucursal, tel4: String(x.tel ?? "").slice(-4) })) };
    }
    case "referida_registrar": {
      // Recepción, con la tarjeta de la amiga (nueva) escaneada: anota quién la recomendó. La ⭐ se abona cuando compra su paquete.
      await staff(b);
      const { c } = await clientaPorToken(b.token);
      if (b.sucursal !== c.sucursal) falla(`Esta clienta es de ${c.sucursal}. Inicia sesión con esa sucursal.`);
      const tel = t10(c.tel); if (!tel) falla("Esta clienta no tiene celular en su ficha: sin él no se puede registrar la recomendación.");
      const ref = (await rows(`tarj_clientas?select=id,nombre,tel&id=eq.${enc(String(b.referente_id ?? ""))}`))[0]; if (!ref) falla("No encontramos a la clienta que la recomendó.");
      if (ref.id === c.id || t10(ref.tel) === tel) falla("Una clienta no se puede recomendar a sí misma.");
      const antes = new Date(Date.now() - 30 * DIA).toISOString().slice(0, 10);
      // deno-lint-ignore no-explicit-any
      const yaViene = (await rows(`tarj_paquetes?select=sesiones&clienta_id=eq.${c.id}`)).some((p: any) => (p.sesiones ?? []).some((s: any) => s.fecha && s.fecha < antes && !s.fut));
      if (yaViene) falla("Esta clienta ya viene desde antes: la recomendación solo cuenta para clientas nuevas.");
      const ya = (await rows(`tarj_referidas?select=id,estado&nueva_tel=eq.${tel}`))[0]; if (ya) falla("Esta clienta ya tiene una recomendación registrada.");
      const ins = await sb("tarj_referidas", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify({ referente_id: ref.id, nueva_id: c.id, nueva_tel: tel, nueva_nombre: c.nombre, sucursal: c.sucursal, registrado_por: String(b.usuario ?? "").slice(0, 60) || null }) });
      const fila = await ins.json(); if (!ins.ok) throw new Error("tarj_referidas: " + JSON.stringify(fila).slice(0, 200));
      await revisarReferidas(ref.id).catch(() => {}); // si ya compró, se abona al momento
      const est = (await rows(`tarj_referidas?select=estado&id=eq.${fila[0].id}`))[0]?.estado;
      return { ok: true, estado: est, referente: ref.nombre };
    }
    case "referida_abonar": {
      // Recepción confirma a mano (la compra no se ve en el sistema, p. ej. pagó con otro número)
      await staff(b);
      const r = (await rows(`tarj_referidas?select=*&id=eq.${enc(String(b.id ?? ""))}`))[0]; if (!r) falla("Recomendación no encontrada.");
      if (r.estado !== "pendiente") falla("Esta recomendación ya no está pendiente.");
      await abonarReferida(r, `Abonada a mano por ${String(b.usuario ?? "").slice(0, 40)}`);
      return { ok: true };
    }
    case "referida_rechazar": {
      await staff(b);
      const r = await sb(`tarj_referidas?id=eq.${enc(String(b.id ?? ""))}&estado=eq.pendiente`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ estado: "rechazada", motivo: String(b.motivo ?? "Rechazada en recepción").slice(0, 200) }) });
      if (!r.ok) throw new Error("tarj_referidas: " + (await r.text()).slice(0, 200));
      return { ok: true };
    }
    case "premio_canjear": {
      // Recepción canjea un premio de la clienta (escaneada): descuenta las estrellas
      await staff(b);
      const { c } = await clientaPorToken(b.token);
      const p = PREMIOS.find((x) => x.tipo === b.tipo) ?? falla("Premio no válido.");
      const e = await estrellasDe(rows, c.id);
      if (e.disponibles < p.costo) falla(`Le faltan ${p.costo - e.disponibles} ⭐ para ${p.nombre.toLowerCase()}.`);
      const r = await sb("tarj_premios", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ tarj_id: c.id, tipo: p.tipo, estrellas: p.costo, canjeado_por: String(b.usuario ?? "").slice(0, 60) || null }) });
      if (!r.ok) throw new Error("tarj_premios: " + (await r.text()).slice(0, 200));
      await avisarWallets(c.token);
      return { ok: true, estrellas: await estrellasDe(rows, c.id) };
    }
    case "referidas_revisar": {
      if (!b._sync) falla("No autorizado.");
      return { ok: true, abonadas: await revisarReferidas() };
    }
    case "fotos_estado": return await estadoFotos(await clientaPublicada(b.token));
    case "foto_subir": {
      const c = await clientaPublicada(b.token);
      // Consentimiento 1 (obligatorio, seguimiento interno) y 2 (opcional, uso anónimo en publicidad/redes/sitio). Solo se registran la primera vez.
      if (b.consentimiento === true && !(await rows(`tarj_fotos_consentimiento?select=tarj_id&tarj_id=eq.${c.id}`)).length) {
        const pub = b.uso_publicitario === true;
        await sb("tarj_fotos_consentimiento?on_conflict=tarj_id", { method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=minimal" }, body: JSON.stringify({ tarj_id: c.id, version: "v2-interno+publicitario-anonimo", uso_publicitario: pub, publicitario_en: pub ? new Date().toISOString() : null }) });
      }
      if (!(await rows(`tarj_fotos_consentimiento?select=tarj_id&tarj_id=eq.${c.id}`)).length) falla("Para subir fotos necesitamos tu autorización.");
      const fecha = String(b.sesion_fecha ?? ""); if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) falla("Elige la sesión de tu foto.");
      const ps = (await rows(`tarj_paquetes?select=nombre,estado,sesiones,ultima&clienta_id=eq.${c.id}&order=orden`)).filter(visible);
      const previas = await rows(`tarj_fotos?select=sesion_fecha,estado,creado_en&tarj_id=eq.${c.id}`);
      const sesion = sesionesElegibles(ps, previas.filter((f) => f.sesion_fecha !== fecha), hoyMx()).find((x) => x.fecha === fecha) ?? falla("Esa sesión ya no admite foto (pasaron más de 21 días) o todavía no se realiza.");
      if (previas.filter((f) => f.sesion_fecha === fecha && f.estado !== "rechazada").length >= MAX_POR_SESION) falla(`Ya subiste ${MAX_POR_SESION} fotos de esta sesión.`);
      if (previas.filter((f) => String(f.creado_en).slice(0, 10) === new Date().toISOString().slice(0, 10)).length >= MAX_POR_DIA) falla("Ya subiste varias fotos hoy. Mañana puedes seguir.");
      const zona = ZONAS_FOTO.includes(String(b.zona)) ? String(b.zona) : "Otra";
      const m = String(b.imagen ?? "").match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/); if (!m) falla("La foto no es válida. Intenta de nuevo.");
      const bin = Uint8Array.from(atob(m![1]), (ch) => ch.charCodeAt(0));
      if (bin.length > 1_800_000) falla("La foto es muy pesada. Intenta con otra.");
      if (!(bin[0] === 0xff && bin[1] === 0xd8)) falla("La foto no es válida. Intenta de nuevo.");
      const path = `${c.id}/${fecha}-${crypto.randomUUID().slice(0, 8)}.jpg`;
      const up = await fetch(`${ST()}/object/avances/${path}`, { method: "POST", headers: { ...stH(), "Content-Type": "image/jpeg" }, body: bin });
      if (!up.ok) throw new Error("storage: " + (await up.text()).slice(0, 200));
      const r = await sb("tarj_fotos", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ tarj_id: c.id, sesion_fecha: fecha, sesion_n: sesion.n, paquete: sesion.paquete, zona, path, estado: "valida", comentario: String(b.comentario ?? "").trim().slice(0, 500) || null }) }); // cuenta desde que se sube; el equipo solo la quita si algo está mal
      if (!r.ok) { await fetch(`${ST()}/object/avances/${path}`, { method: "DELETE", headers: stH() }); throw new Error("tarj_fotos: " + (await r.text()).slice(0, 200)); }
      await avisarWallets(c.token); // el pase muestra el avance al momento
      return await estadoFotos(c);
    }
    case "foto_permiso": {
      // La clienta cambia cuando quiera su permiso de uso anónimo en publicidad / redes / sitio web
      const c = await clientaPublicada(b.token);
      if (!(await rows(`tarj_fotos_consentimiento?select=tarj_id&tarj_id=eq.${c.id}`)).length) falla("Primero sube una foto para dar tu autorización.");
      const dar = b.uso_publicitario === true;
      const r = await sb(`tarj_fotos_consentimiento?tarj_id=eq.${c.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify(dar ? { uso_publicitario: true, publicitario_en: new Date().toISOString(), publicitario_revocado_en: null } : { uso_publicitario: false, publicitario_revocado_en: new Date().toISOString() }) });
      if (!r.ok) throw new Error("consentimiento: " + (await r.text()).slice(0, 200));
      return await estadoFotos(c);
    }
    case "foto_borrar": {
      const c = await clientaPublicada(b.token);
      const f = (await rows(`tarj_fotos?select=id,path&id=eq.${enc(String(b.id ?? ""))}&tarj_id=eq.${c.id}`))[0]; if (!f) falla("Foto no encontrada.");
      await fetch(`${ST()}/object/avances/${f.path}`, { method: "DELETE", headers: stH() });
      await sb(`tarj_fotos?id=eq.${f.id}`, { method: "DELETE", headers: { Prefer: "return=minimal" } });
      return await estadoFotos(c);
    }
    case "fotos_staff": {
      // Recepción / cosmetóloga: fotos de la clienta escaneada y su avance hacia el premio
      await staff(b);
      const { c } = await clientaPorToken(b.token);
      const fs = await rows(`tarj_fotos?select=id,sesion_fecha,sesion_n,paquete,zona,path,comentario,estado,revisado_por&tarj_id=eq.${c.id}&order=sesion_fecha.desc,creado_en.desc&limit=60`);
      const urls = await urlsFirmadas(fs.map((f) => f.path));
      const prog = await fotosDe(rows, c.id);
      const perm = (await rows(`tarj_fotos_consentimiento?select=uso_publicitario,publicitario_en&tarj_id=eq.${c.id}`))[0] ?? null;
      return { clienta: c.nombre, publicitario: !!perm?.uso_publicitario, publicitario_en: perm?.publicitario_en ?? null, progreso: prog, premio: PREMIO_FOTOS, fotos: fs.map((f) => ({ id: f.id, fecha: f.sesion_fecha, n: f.sesion_n, paquete: f.paquete, zona: f.zona, comentario: f.comentario, estado: f.estado, revisado_por: f.revisado_por, url: urls[f.path] ?? null })) };
    }
    case "foto_revisar": {
      await staff(b);
      if (!["valida", "rechazada", "pendiente"].includes(b.estado)) falla("Estado no válido.");
      const f = (await rows(`tarj_fotos?select=id,tarj_id&id=eq.${enc(String(b.id ?? ""))}`))[0]; if (!f) falla("Foto no encontrada.");
      const r = await sb(`tarj_fotos?id=eq.${f.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ estado: b.estado, revisado_por: String(b.usuario ?? "").slice(0, 60) || null, revisado_en: new Date().toISOString() }) });
      if (!r.ok) throw new Error("tarj_fotos: " + (await r.text()).slice(0, 200));
      const t = (await rows(`tarj_clientas?select=token&id=eq.${f.tarj_id}`))[0]; if (t) await avisarWallets(t.token);
      return { ok: true };
    }
    case "foto_premio_canjear": {
      await staff(b);
      const { c } = await clientaPorToken(b.token);
      const prog = await fotosDe(rows, c.id);
      if (prog.disponibles < 1) falla(`Le faltan ${prog.faltan} sesiones con foto para su ${PREMIO_FOTOS.toLowerCase()}.`);
      const r = await sb("tarj_premios", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ tarj_id: c.id, tipo: "facial", estrellas: 0, origen: "fotos", canjeado_por: String(b.usuario ?? "").slice(0, 60) || null }) });
      if (!r.ok) throw new Error("tarj_premios: " + (await r.text()).slice(0, 200));
      await avisarWallets(c.token);
      return { ok: true, progreso: await fotosDe(rows, c.id) };
    }
    case "potencias_ver": {
      // Cosmetóloga: zonas de la sesión de hoy, lo ya capturado hoy y las últimas potencias por zona (para partir de lo anterior).
      await staff(b);
      const { c } = await clientaPorToken(b.token);
      if (b.sucursal !== c.sucursal) falla(`Esta clienta es de ${c.sucursal}. Inicia sesión con esa sucursal.`);
      const dia = hoyMx();
      const ps = (await rows(`tarj_paquetes?select=nombre,estado,sellos,sesiones,combo&clienta_id=eq.${c.id}&order=orden`)).filter(visible);
      // deno-lint-ignore no-explicit-any
      const deHoy = ps.flatMap((p: any) => (p.sesiones ?? []).filter((s: any) => s.fecha === dia).map((s: any) => ({ paquete: p.nombre, n: s.n ?? null, zonas: s.zonas ?? [] })));
      const hist = await rows(`tarj_potencias?select=fecha,paquete,sesion_n,zona,valores,estado,razon&tarj_id=eq.${c.id}&order=fecha.desc&limit=80`);
      return { clienta: { nombre: c.nombre, sucursal: c.sucursal }, dia, deHoy, hoy: hist.filter((x) => x.fecha === dia), anteriores: hist.filter((x) => x.fecha !== dia),
        // deno-lint-ignore no-explicit-any
        paquetes: ps.filter((p: any) => p.estado === "activo").map((p: any) => ({ nombre: p.nombre, sellos: p.sellos, incluye: p.combo?.incluye ?? null })) };
    }
    case "potencias_guardar": {
      await staff(b);
      const { c } = await clientaPorToken(b.token);
      if (b.sucursal !== c.sucursal) falla(`Esta clienta es de ${c.sucursal}. Inicia sesión con esa sucursal.`);
      if (!Array.isArray(b.items) || b.items.length > 30) falla("Datos no válidos.");
      const dia = hoyMx(); const vistos = new Set<string>();
      // deno-lint-ignore no-explicit-any
      const filas = (b.items as any[]).map((x) => ({
        tarj_id: c.id, fecha: dia, paquete: x.paquete ? String(x.paquete).slice(0, 120) : null, sesion_n: Number.isInteger(x.sesion_n) ? x.sesion_n : null,
        zona: String(x.zona ?? "").trim().slice(0, 60), valores: String(x.valores ?? "").trim().slice(0, 30), estado: x.estado === "perdida" ? "perdida" : "realizada",
        razon: x.razon ? String(x.razon).slice(0, 200) : null, capturado_por: String(b.usuario ?? "").slice(0, 60) || null,
      })).filter((x) => x.zona && !vistos.has(x.zona) && (vistos.add(x.zona), true));
      for (const f of filas) if (f.estado === "realizada" && !/^[\d.,]{1,6}(\s*[\/-]\s*[\d.,]{1,6}){0,3}$/.test(f.valores) && f.valores !== "") falla(`Potencia no válida en ${f.zona}: usa números como 000/000.`);
      const d = await sb(`tarj_potencias?tarj_id=eq.${c.id}&fecha=eq.${dia}`, { method: "DELETE", headers: { Prefer: "return=minimal" } });
      if (!d.ok) throw new Error("tarj_potencias: " + (await d.text()).slice(0, 200));
      if (filas.length) { const r = await sb("tarj_potencias", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify(filas) }); if (!r.ok) throw new Error("tarj_potencias: " + (await r.text()).slice(0, 200)); }
      return { ok: true, guardadas: filas.length };
    }

    case "validar_wallet": {
      // Recepción marca si la wallet calculada está bien o no. "No está bien" = se borra el registro calculado de esa clienta (queda guardado en tarj_revision como snapshot)
      // y su wallet pasa a armarse solo con lo que recepción capture (sync-tarjetas respeta eso).
      await staff(b);
      const { c } = await clientaPorToken(b.token);
      if (!CAPTURA.includes(c.sucursal)) falla("La validación de wallets aún no está activa en esta sucursal.");
      if (b.sucursal !== c.sucursal) falla(`Esta clienta es de ${c.sucursal}. Inicia sesión con esa sucursal.`);
      const veredicto = b.veredicto === "bien" ? "bien" : b.veredicto === "mal" ? "mal" : falla("Veredicto no válido.");
      const ps = await rows(`tarj_paquetes?select=nombre,estado,sellos,total,mant,combo,proxima,ultima&clienta_id=eq.${c.id}&order=orden`);
      const fila = { tarj_id: c.id, veredicto, motivos: veredicto === "mal" ? ["Marcada en recepción"] : [], nota: null, snapshot: { nombre: c.nombre, sucursal: c.sucursal, nivel: c.nivel, paquetes: ps },
        revisado_por: String(b.usuario ?? "").slice(0, 60) || null, revisado_en: new Date().toISOString(), resuelto: false, resuelto_en: null, resuelto_nota: null };
      const r = await sb("tarj_revision?on_conflict=tarj_id", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(fila) });
      if (!r.ok) throw new Error("tarj_revision: " + (await r.text()).slice(0, 200));
      if (veredicto === "mal") {
        const d = await sb(`tarj_paquetes?clienta_id=eq.${c.id}`, { method: "DELETE", headers: { Prefer: "return=minimal" } });
        if (!d.ok) throw new Error("borrar paquetes: " + (await d.text()).slice(0, 200));
      }
      await avisarWallets(c.token);
      return { ok: true, veredicto };
    }

    case "captura": {
      // Recepción anota, con la clienta enfrente: paquete, total y cuál sesión fue hoy. Manda sobre el cálculo del Calendar para ese paquete.
      await staff(b);
      const { c } = await clientaPorToken(b.token);
      if (!CAPTURA.includes(c.sucursal)) falla("La captura de paquetes aún no está activa en esta sucursal.");
      if (b.sucursal !== c.sucursal) falla(`Esta clienta es de ${c.sucursal}. Inicia sesión con esa sucursal.`);
      const dia = hoyMx();
      const lista = (Array.isArray(b.paquetes) ? b.paquetes : []).slice(0, 6);
      if (!lista.length) falla("Elige al menos un paquete.");
      const usuario = String(b.usuario ?? "").slice(0, 60);
      const guardados: { nombre: string; sesion: number; total: number | null }[] = [];
      for (const x of lista) {
        const nombre = String(x?.nombre ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
        const sesion = Math.floor(Number(x?.sesion)); const total = x?.total == null || x?.total === "" ? null : Math.floor(Number(x.total));
        if (!nombre) falla("Falta el nombre del paquete.");
        if (!Number.isFinite(sesion) || sesion < 1 || sesion > 60) falla(`Revisa la sesión de ${nombre}.`);
        if (total != null && (!Number.isFinite(total) || total < 1 || total > 60)) falla(`Revisa el total de ${nombre}.`);
        if (total != null && sesion > total) falla(`${nombre}: la sesión ${sesion} no cabe en un paquete de ${total}.`);
        const r = await sb("tarj_captura?on_conflict=clienta_id,paquete,fecha", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ clienta_id: c.id, paquete: nombre, total, sesion_n: sesion, fecha: dia, usuario }) });
        if (!r.ok) throw new Error("tarj_captura: " + (await r.text()).slice(0, 200));
        guardados.push({ nombre, sesion, total });
      }
      // La tarjeta se actualiza al momento: se reemplaza cada paquete capturado (mismo criterio que la corrida nocturna)
      const actuales = await rows(`tarj_paquetes?select=id,orden,nombre,proxima&clienta_id=eq.${c.id}&order=orden`);
      let orden = actuales.reduce((m, p) => Math.max(m, p.orden), -1) + 1;
      for (const g of guardados) {
        const igual = actuales.filter((p) => sinAc(p.nombre) === sinAc(g.nombre));
        for (const p of igual) await sb(`tarj_paquetes?id=eq.${p.id}`, { method: "DELETE", headers: { Prefer: "return=minimal" } });
        const fin = g.total != null && g.sesion >= g.total;
        const ins = await sb("tarj_paquetes", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ clienta_id: c.id, orden: igual[0]?.orden ?? orden++, nombre: g.nombre, tipo: "captura", mant: false, regalo: false, total: g.total, total_supuesto: false,
          sellos: g.sesion, estado: fin ? "completo" : "activo", proxima: igual.find((p) => p.proxima)?.proxima ?? null, ultima: dia, confianza: { alta: true, motivos: ["Capturado por recepción"] }, sesiones: [], actualizado_en: new Date().toISOString() }) });
        if (!ins.ok) throw new Error("tarj_paquetes: " + (await ins.text()).slice(0, 200));
      }
      await avisarWallets(c.token, { tipo: "evaluacion" });
      return { ok: true, guardados };
    }

    case "cerrar_sesion": {
      await staff(b);
      const { c, suc } = await clientaPorToken(b.token);
      if (!PILOTO.includes(c.sucursal)) falla("Esta función aún no está activa en esta sucursal.");
      if (b.sucursal !== c.sucursal) falla(`Esta clienta es de ${c.sucursal}. Inicia sesión con esa sucursal para marcar su sesión.`);
      const dia = hoyMx(); const evId = String(b.eventoId ?? "");
      if (!/^[A-Za-z0-9_]{5,200}$/.test(evId)) falla("Cita no válida.");
      const H = { Authorization: `Bearer ${await token()}`, "Content-Type": "application/json" };
      const cal = `https://www.googleapis.com/calendar/v3/calendars/${enc(suc.calendar_id)}/events/${enc(evId)}`;
      const g = await fetch(cal, { headers: H }); const e = await g.json(); if (!g.ok) falla("No encontramos esa cita en el calendario.");
      if (e.status === "cancelled" || !e.start?.dateTime || new Date(e.start.dateTime).toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" }) !== dia) falla("Solo se puede marcar una cita de HOY.");
      if (!c.tel || telDe(e.summary ?? "") !== c.tel) falla("Esa cita no corresponde a esta clienta.");
      const faltaron: string[] = (Array.isArray(b.faltaron) ? b.faltaron : []).map((x: unknown) => String(x).trim().slice(0, 40)).filter(Boolean).slice(0, 12);
      const tit = String(e.summary ?? ""); const desc = String(e.description ?? "");
      const nuevoTit = /✅/.test(tit) ? tit : "✅" + tit;
      let nuevoDesc = desc;
      if (faltaron.length && !/FALT[ÓO]:/i.test(desc)) {
        const linea = `FALTÓ: ${faltaron.join(", ")} (reagendar como sesión individual)`;
        const html = esHtml(desc); const sep = html ? "<br>" : "\n"; const i = desc.indexOf(INI);
        const cabeza = (i >= 0 ? desc.slice(0, i) : desc).replace(/(?:\s|<br\s*\/?>|&nbsp;)+$/i, ""); const cola = i >= 0 ? desc.slice(i) : "";
        nuevoDesc = (cabeza ? cabeza + sep + sep : "") + linea + (cola ? sep + sep + cola : "");
      }
      if (nuevoTit === tit && nuevoDesc === desc) return { ok: true, sinCambios: true };
      const p = await fetch(`${cal}?sendUpdates=none`, { method: "PATCH", headers: { ...H, "If-Match": e.etag }, body: JSON.stringify({ summary: nuevoTit, description: nuevoDesc }) });
      if (!p.ok) falla(p.status === 412 ? "La cita cambió mientras la marcabas. Vuelve a abrirla." : "No pudimos escribir en el calendario. Intenta de nuevo.");
      await sb("tarj_calendario_log", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ sucursal: c.sucursal, evento_id: evId, accion: "cierre", antes: desc, despues: nuevoDesc, titulo_antes: tit, titulo_despues: nuevoTit }) });
      await sb("tarj_cierres?on_conflict=sucursal,evento_id", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ clienta_id: c.id, sucursal: c.sucursal, evento_id: evId, fecha: dia, paquete: String(b.paquete ?? "").slice(0, 80) || null, faltaron, nota: String(b.nota ?? "").slice(0, 300) || null, usuario: String(b.usuario ?? "").slice(0, 60) }) });
      // la tarjeta se recalcula al momento (sin esperar las 5 am) y el bloque de la cita se actualiza
      let recalculada = true; try { await llamar("sync-tarjetas", `suc=${enc(c.sucursal)}`); await llamar("tarjeta-calendario", `suc=${enc(c.sucursal)}&escribir=1&evento=${enc(evId)}`); } catch (er) { recalculada = false; console.error(er); }
      await avisarWallets(c.token, { tipo: "evaluacion" });
      return { ok: true, recalculada, tarjeta: await tarjeta(c.token, true) };
    }
    case "siguiente_horarios": {
      const x = await contextoSiguiente(b);
      const evs = await eventosFuturos(x.suc.calendar_id, Date.now() - 864e5, Date.now() + (VENTANA + 2) * DIA);
      // deno-lint-ignore no-explicit-any
      const yaTiene = x.suelta ? [] : evs.filter((e: any) => e.status !== "cancelled" && e.start?.dateTime && Date.parse(e.start.dateTime) > Date.now() + 2 * 3600e3 && ymd(Date.parse(e.start.dateTime)) !== x.dia && telDe(e.summary ?? "") === x.c.tel)
        // deno-lint-ignore no-explicit-any
        .map((e: any) => ({ fecha: ymd(Date.parse(e.start.dateTime)), hora: hm(Date.parse(e.start.dateTime)), titulo: String(e.summary ?? "").slice(0, 80) }));
      return { paquete: x.p.nombre, siguiente: x.siguiente, total: x.p.total_supuesto ? null : x.p.total, duracionMin: x.durMin, minimo: x.suelta ? addDays(x.dia, 1) : addDays(x.dia, minDias(x.c.sucursal)), suelta: x.suelta, dias: huecos(x.cfg, evs, x.durMin, x.ocupa), yaTiene };
    }

    case "siguiente_agendar": {
      const x = await contextoSiguiente(b);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(b.fecha)) || !/^\d{2}:\d{2}$/.test(String(b.hora))) falla("Horario inválido.");
      const evs = await eventosFuturos(x.suc.calendar_id, Date.now() - 864e5, Date.now() + (VENTANA + 2) * DIA);
      // deno-lint-ignore no-explicit-any
      const ya = evs.find((e: any) => e.status !== "cancelled" && e.start?.dateTime && Date.parse(e.start.dateTime) > Date.now() + 2 * 3600e3 && ymd(Date.parse(e.start.dateTime)) !== x.dia && telDe(e.summary ?? "") === x.c.tel);
      if (!x.suelta && ya && !b.forzar) falla(`Ya tiene una cita el ${ymd(Date.parse(ya.start.dateTime))} a las ${hm(Date.parse(ya.start.dateTime))}. Para cambiarla usa Reagendar.`);
      if (!x.suelta && b.fecha < addDays(x.dia, minDias(x.c.sucursal)) && !b.forzar) falla("Es antes de la espera mínima entre sesiones (4 semanas; Valle, 8). Confirma que quieres saltarlo.");
      if (!huecos(x.cfg, evs, x.durMin, x.ocupa)[b.fecha]?.includes(b.hora)) falla("Ese horario ya no está disponible. Elige otro.");
      const ini = inst(b.fecha, toMin(b.hora)), fin = ini + x.durMin * 60_000;
      const nombreTel = String(x.ev.summary ?? "").replace(/\p{Extended_Pictographic}[\u{FE0F}\u{200D}]*/gu, "").replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "").replace(/\s+/g, " ").trim();
      const zonasTxt = (Array.isArray(b.zonas) ? b.zonas : []).map((z: unknown) => String(z).trim().slice(0, 40)).filter(Boolean).slice(0, 8).join(" ").toUpperCase();
      if (x.suelta && !zonasTxt) falla("Indica la zona que falta.");
      const cuerpo = { summary: nombreTel, description: x.suelta ? `DIODO ${zonasTxt}` : `${String(x.p.nombre).toUpperCase()} SESION ${x.siguiente}`,
        start: { dateTime: `${b.fecha}T${b.hora}:00${OFFSET}`, timeZone: TZ }, end: { dateTime: `${ymd(fin)}T${hm(fin)}:00${OFFSET}`, timeZone: TZ },
        colorId: colorSiguiente(String(x.p.nombre), x.suelta ? 2 : x.siguiente, x.ev.colorId), reminders: { useDefault: false, overrides: [{ method: "popup", minutes: 30 }] },
        extendedProperties: { private: { origen: "recepcion", paquete: String(x.p.nombre).slice(0, 80), sesion: x.suelta ? "suelta" : String(x.siguiente) } } };
      const cr = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${enc(x.suc.calendar_id)}/events?sendUpdates=none`, { method: "POST", headers: { ...x.H, "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
      const nuevo = await cr.json(); if (!cr.ok) { console.error(JSON.stringify(nuevo).slice(0, 300)); falla("No pudimos crear la cita en el calendario. Intenta de nuevo."); }
      // si dos personas tomaron el mismo hueco a la vez, se queda la creada primero
      const tras = (await eventosFuturos(x.suc.calendar_id, ini, fin)).filter((e) => e.status !== "cancelled" && e.transparency !== "transparent" && e.start?.dateTime && rango(e)[0] < fin && rango(e)[1] > ini)
        .sort((p, q) => String(p.created).localeCompare(String(q.created)) || p.id.localeCompare(q.id));
      if (!cabe(x.cfg, ocupadosDe(x.cfg, tras.slice(0, Math.max(0, tras.findIndex((e) => e.id === nuevo.id))), rango), ini, fin, x.ocupa)) {
        await fetch(`https://www.googleapis.com/calendar/v3/calendars/${enc(x.suc.calendar_id)}/events/${enc(nuevo.id)}?sendUpdates=none`, { method: "DELETE", headers: x.H }).catch(() => {});
        falla("Alguien más acaba de tomar ese horario. Elige otro.");
      }
      await sb("tarj_calendario_log", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ sucursal: x.c.sucursal, evento_id: nuevo.id, accion: "crear", antes: null, despues: `${cuerpo.summary} | ${cuerpo.description} | ${b.fecha} ${b.hora}` }) });
      let recalculada = true; try { await llamar("sync-tarjetas", `suc=${enc(x.c.sucursal)}`); await llamar("tarjeta-calendario", `suc=${enc(x.c.sucursal)}&escribir=1&evento=${enc(nuevo.id)}`); } catch (er) { recalculada = false; console.error(er); }
      await avisarWallets(x.c.token, x.suelta ? undefined : { tipo: "siguiente", fecha: b.fecha, hora: b.hora });
      return { ok: true, fecha: b.fecha, hora: b.hora, sesion: x.suelta ? null : x.siguiente, recalculada };
    }
    case "cita_abierta": {
      await staff(b);
      const { c } = await clientaPorToken(b.token);
      if (!PILOTO.includes(c.sucursal)) falla("Esta función aún no está activa en esta sucursal.");
      if (b.sucursal !== c.sucursal) falla(`Esta clienta es de ${c.sucursal}. Inicia sesión con esa sucursal.`);
      const paq = String(b.paquete ?? "").slice(0, 80); if (!paq) falla("Indica el paquete.");
      const r = await sb("tarj_abiertas?on_conflict=clienta_id,paquete,fecha", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ clienta_id: c.id, sucursal: c.sucursal, paquete: paq, fecha: hoyMx(), usuario: String(b.usuario ?? "").slice(0, 60) }) });
      if (!r.ok) throw new Error("cita_abierta: " + (await r.text()).slice(0, 200));
      return { ok: true };
    }

    case "clienta_horarios": case "clienta_agendar": {
      const x = await contextoClienta(b);
      if (b.accion === "clienta_horarios") return { nombre: String(x.c.nombre).split(/\s+/)[0], paquetes: x.opciones.map((o: { nombre: string }) => o.nombre), paquete: x.p?.nombre ?? null, siguiente: x.siguiente, total: x.p && !x.p.total_supuesto ? x.p.total : null,
        confiable: x.c.estricta, minimo: x.minimo, duracionMin: x.durMin, dias: x.p ? x.dias : {}, yaTiene: x.yaTiene ?? null, mensaje: x.mensaje ?? null };
      if (!x.p || x.yaTiene) falla(x.mensaje || "No hay una siguiente sesión por agendar.");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(b.fecha)) || !/^\d{2}:\d{2}$/.test(String(b.hora))) falla("Horario inválido.");
      if (!x.dias[b.fecha]?.includes(b.hora)) falla("Ese horario ya no está disponible. Elige otro.");
      const ini = inst(b.fecha, toMin(b.hora)), fin = ini + x.durMin * 60_000;
      const desc = x.c.estricta ? `${String(x.p.nombre).toUpperCase()} SESION ${x.siguiente}\n📲 AGENDADA EN LÍNEA por la clienta.` : `${String(x.p.nombre).toUpperCase()}\n📲 AGENDADA EN LÍNEA por la clienta.\n⚠️ Recepción: confirmar número de sesión.`;
      const cuerpo = { summary: `${x.c.nombre} ${x.c.tel}`, description: desc, start: { dateTime: `${b.fecha}T${b.hora}:00${OFFSET}`, timeZone: TZ }, end: { dateTime: `${ymd(fin)}T${hm(fin)}:00${OFFSET}`, timeZone: TZ },
        reminders: { useDefault: false, overrides: [{ method: "popup", minutes: 30 }] }, extendedProperties: { private: { origen: "lealtad", paquete: String(x.p.nombre).slice(0, 80), sesion: String(x.siguiente) } } };
      const cr = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${enc(x.suc.calendar_id)}/events?sendUpdates=none`, { method: "POST", headers: { ...x.H, "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
      const nuevo = await cr.json(); if (!cr.ok) { console.error(JSON.stringify(nuevo).slice(0, 300)); falla("No pudimos agendar. Intenta de nuevo o escríbenos por WhatsApp."); }
      const tras = (await eventosFuturos(x.suc.calendar_id, ini, fin)).filter((e) => e.status !== "cancelled" && e.transparency !== "transparent" && e.start?.dateTime && rango(e)[0] < fin && rango(e)[1] > ini)
        .sort((p, q) => String(p.created).localeCompare(String(q.created)) || p.id.localeCompare(q.id));
      if (!cabe(x.cfg, ocupadosDe(x.cfg, tras.slice(0, Math.max(0, tras.findIndex((e) => e.id === nuevo.id))), rango), ini, fin, "laser")) {
        await fetch(`https://www.googleapis.com/calendar/v3/calendars/${enc(x.suc.calendar_id)}/events/${enc(nuevo.id)}?sendUpdates=none`, { method: "DELETE", headers: x.H }).catch(() => {});
        falla("Alguien más acaba de tomar ese horario. Elige otro.");
      }
      await sb("tarj_calendario_log", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ sucursal: x.c.sucursal, evento_id: nuevo.id, accion: "crear", antes: null, despues: `CLIENTA | ${cuerpo.summary} | ${cuerpo.description.replace(/\n/g, " / ")} | ${b.fecha} ${b.hora}` }) });
      try { await llamar("sync-tarjetas", `suc=${enc(x.c.sucursal)}`); if (PILOTO.includes(x.c.sucursal)) await llamar("tarjeta-calendario", `suc=${enc(x.c.sucursal)}&escribir=1&evento=${enc(nuevo.id)}`); } catch (er) { console.error(er); }
      return { ok: true, fecha: b.fecha, hora: b.hora, horaFin: hm(fin), sesion: x.c.estricta ? x.siguiente : null, sucursal: x.c.sucursal };
    }
    default: return falla("Acción desconocida.");
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try { const b = await req.json(); b._sync = !!env("SYNC_KEY") && req.headers.get("x-sync-key") === env("SYNC_KEY"); return json(await accion(b)); }
  catch (e) { if (e instanceof Falla) return json({ error: e.message }, 400); console.error(e); return json({ error: "No pudimos completar la solicitud. Intenta de nuevo." }, 500); }
});
