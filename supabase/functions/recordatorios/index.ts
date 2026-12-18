// Supabase Edge Function: recordatorios
// Recordatorio de cita por WhatsApp el día antes, con botones "Confirmo" / "Quiero reagendar" (ver _shared/recordatorio.ts).
// Protegida con x-sync-key. Por defecto NO envía: devuelve la lista de a quién le tocaría (dry). Para enviar de verdad hacen falta
// ?enviar=1 Y agenda_sucursales.recordatorio_activo = true Y las plantillas aprobadas en Meta.
//   GET ?suc=<slug>[&dia=AAAA-MM-DD][&enviar=1]   (dia por defecto: mañana, hora de CDMX)
import { clasificar } from "../_shared/calendario-clasificador.ts";
import { cuandoTxt, enviarRecordatorio, horaTxt, waListo } from "../_shared/recordatorio.ts";

const env = (k: string) => Deno.env.get(k) ?? "";
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
const sb = (path: string, init: RequestInit = {}) =>
  fetch(`${env("SUPABASE_URL")}/rest/v1/${path}`, { ...init, headers: { apikey: env("SUPABASE_SERVICE_ROLE_KEY"), Authorization: `Bearer ${env("SUPABASE_SERVICE_ROLE_KEY")}`, "Content-Type": "application/json", ...(init.headers ?? {}) } });

const b64u = (b: ArrayBuffer | string) => { const u = typeof b === "string" ? new TextEncoder().encode(b) : new Uint8Array(b); let t = ""; u.forEach((c) => (t += String.fromCharCode(c))); return btoa(t).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
async function token(): Promise<string> {
  const sa = JSON.parse(env("GOOGLE_SERVICE_ACCOUNT_JSON")); const now = Math.floor(Date.now() / 1000);
  const head = b64u(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64u(JSON.stringify({ iss: sa.client_email, scope: "https://www.googleapis.com/auth/calendar.readonly", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 }));
  const der = Uint8Array.from(atob(sa.private_key.replace(/-----[^-]+-----/g, "").replace(/\s/g, "")), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(`${head}.${claim}`));
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${head}.${claim}.${b64u(sig)}` }) });
  const j = await r.json(); if (!j.access_token) throw new Error("Google auth: " + JSON.stringify(j).slice(0, 200));
  return j.access_token;
}

const manana = () => new Date(Date.now() - 6 * 3600e3 + 864e5).toISOString().slice(0, 10); // fecha de mañana en CDMX (UTC-6 fijo desde 2022)

Deno.serve(async (req) => {
  if (!env("SYNC_KEY") || req.headers.get("x-sync-key") !== env("SYNC_KEY")) return new Response("no", { status: 401 });
  const q = new URL(req.url).searchParams; const slug = q.get("suc") ?? ""; const dia = q.get("dia") ?? manana();
  if (!slug || !/^\d{4}-\d{2}-\d{2}$/.test(dia)) return json({ error: "Indica ?suc=<slug>[&dia=AAAA-MM-DD]" }, 400);
  try {
    const cfg = await sb(`agenda_sucursales?slug=eq.${encodeURIComponent(slug)}&select=slug,nombre,calendar_id,recordatorio_activo`).then((r) => r.json()).then((a) => a?.[0]);
    if (!cfg?.calendar_id) return json({ error: "Sucursal sin calendario" }, 400);
    const enviar = q.get("enviar") === "1";
    if (enviar && !cfg.recordatorio_activo) return json({ error: "recordatorio_activo está apagado para esta sucursal: no se envía nada", dia }, 403);
    if (enviar && !waListo()) return json({ error: "Faltan WA_TOKEN / WA_PHONE_ID" }, 500);

    const u = new URL(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(cfg.calendar_id)}/events`);
    u.searchParams.set("timeMin", `${dia}T00:00:00-06:00`); u.searchParams.set("timeMax", `${dia}T23:59:59-06:00`);
    u.searchParams.set("singleEvents", "true"); u.searchParams.set("orderBy", "startTime"); u.searchParams.set("maxResults", "250");
    const rg = await fetch(u, { headers: { Authorization: `Bearer ${await token()}` } }); const jg = await rg.json();
    if (!rg.ok) throw new Error(`Google Calendar ${rg.status}: ${JSON.stringify(jg).slice(0, 200)}`);

    const lista = []; const vistos = new Set<string>();
    for (const e of jg.items ?? []) {
      if (e.status === "cancelled" || !e.start?.dateTime) continue;
      const c = clasificar({ id: e.id, ini: e.start.dateTime, fin: e.end?.dateTime, t: e.summary ?? "", d: String(e.description ?? "").replace(/<[^>]+>/g, " ").slice(0, 900) });
      const base = { event_id: e.id, inicio: e.start.dateTime, titulo: e.summary ?? "", nombre: c.nombre, tel: c.tel };
      const esLaser = c.sesiones.some((s) => s.laser);
      let motivo = "";
      if (!["sesion", "valoracion", "cita_sin_detalle"].includes(c.categoria)) motivo = `categoría ${c.categoria}`;
      else if (!c.tel) motivo = "sin celular";
      else if (c.noLlego) motivo = "marcada como no llegó";
      else if (c.confirmada || c.ok) motivo = "ya confirmada a mano (✅/🆗)";
      else if (!esLaser && c.categoria === "sesion") motivo = "no es láser (el texto habla de zona rasurada)";
      else if (vistos.has(c.tel)) motivo = "otra cita de la misma clienta ese día";
      if (!motivo) vistos.add(c.tel);
      lista.push({ ...base, enviar: !motivo, motivo: motivo || undefined, servicio_asumido: !motivo && c.categoria === "cita_sin_detalle" });
    }
    const resultado = { sucursal: cfg.nombre, dia, activo: !!cfg.recordatorio_activo, total: lista.length, a_enviar: lista.filter((x) => x.enviar).length, omitidas: lista.filter((x) => !x.enviar).map((x) => ({ titulo: x.titulo, motivo: x.motivo })), enviadas: 0, errores: 0, destinatarias: lista.filter((x) => x.enviar).map((x) => ({ nombre: x.nombre, tel: "…" + x.tel.slice(-4), cuando: cuandoTxt(x.inicio), ...(x.servicio_asumido ? { aviso: "cita sin detalle: se asume láser" } : {}) })) };
    if (!enviar) return json({ ...resultado, nota: "Prueba en seco: no se envió nada. Usa ?enviar=1 con recordatorio_activo=true para enviar." });

    for (const x of lista.filter((y) => y.enviar)) {
      // una fila por cita (unique); si ya existe, ya se mandó
      const ins = await sb("recordatorios_cita?on_conflict=sucursal,event_id,inicio", { method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=representation" }, body: JSON.stringify({ sucursal: cfg.slug, event_id: x.event_id, inicio: x.inicio, tel: x.tel, nombre: x.nombre, servicio: "Depilación Láser Diodo" }) }).then((r) => r.json());
      const fila = Array.isArray(ins) ? ins[0] : null; if (!fila) continue;
      const dd = new Date(x.inicio).toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Mexico_City" });
      const r = await enviarRecordatorio(x.tel, fila.id, [x.nombre.split(" ")[0] || "", "Depilación Láser Diodo", dd, horaTxt(x.inicio)]);
      await sb(`recordatorios_cita?id=eq.${fila.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify(r.ok ? { wamid: r.wamid ?? null } : { estado: "error", error: r.error ?? null }) });
      r.ok ? resultado.enviadas++ : resultado.errores++;
    }
    return json(resultado);
  } catch (e) { console.error("recordatorios", e); return json({ error: String(e).slice(0, 300) }, 500); }
});
