// Supabase Edge Function: ventas-candidatas
// Lee los eventos ROJOS (colorId 11 = primera cita de una clienta nueva) de los 5 Google Calendar (SOLO LECTURA, calendar.readonly),
// del mes completo (días pasados y futuros), les saca lo que recepción anota en la descripción (servicio, precio, anticipo, recibos)
// y los guarda en `ventas_candidatas` para que se revisen en Meta Ads > Rendimiento > Ventas ("Por revisar").
// No toca los eventos, no manda mensajes y NO crea ventas: una candidata solo pasa a `ventas_anuncios` cuando alguien la agrega.
//
// POST/GET .../functions/v1/ventas-candidatas            (Authorization: Bearer <anon key>, igual que sync-zettle)
//   ?mes=2026-12   mes a sincronizar (por defecto, el actual en hora de México)
//   ?dry=1         devuelve lo que encontró sin escribir
// Secretos: GOOGLE_SERVICE_ACCOUNT_JSON (el de agenda-publica). SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY ya existen.

const env = (k: string) => Deno.env.get(k) ?? "";
const enc = encodeURIComponent;
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o, null, 1), { status, headers: { "Content-Type": "application/json; charset=utf-8" } });
const SK = () => env("SUPABASE_SERVICE_ROLE_KEY");
const sb = (path: string, init: RequestInit = {}) =>
  fetch(`${env("SUPABASE_URL")}/rest/v1/${path}`, { ...init, headers: { apikey: SK(), Authorization: `Bearer ${SK()}`, "Content-Type": "application/json", ...(init.headers ?? {}) } });

// ---------- Google Calendar (cuenta de servicio, solo lectura) ----------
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

// ---------- Lectura de la cita ----------
const limpia = (d: string) => String(d ?? "").replace(/<\s*(br|\/p|\/div|\/li)\s*\/?>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
  .replace(/🪪 TARJETA CIRE[\s\S]*$/, "");
// Recepción a veces escribe en negritas Unicode (𝗖𝗢𝗠𝗕𝗢): se normalizan a letras normales para poder leerlas.
const plano = (t: string) => t.normalize("NFKC");
const sano = (t: string) => t.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "");
const tel10 = (t: string) => { const m = String(t ?? "").replace(/[\s\-()+.]/g, "").match(/\d{10,}/); return m ? m[0].slice(-10) : null; };
const fechaMx = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });
const num = (s: string) => Number(s.replace(/,/g, ""));

function nombreDe(titulo: string): string {
  return plano(titulo).replace(/[\p{Extended_Pictographic}️‍]/gu, "").replace(/\d[\d\s\-()+.]{8,}\d/g, "").replace(/[-–_]+\s*$/, "").replace(/\s+/g, " ").trim();
}
function categoria(t: string): string {
  if (/hifu|lift|contur/i.test(t)) return "HIFU 4D";
  if (/facial|skin (renew|repair|reset)|hydra|pompa|limpieza/i.test(t)) return "Facial";
  if (/moldeo|drenaje|cire body|sculpt|post ?op/i.test(t)) return "Moldeo (drenaje)";
  if (/\b(bb|bf|bikini|brazilian|baby bikini)\b/i.test(t) && !/combo|\bcc\b|cuerpo|axila|pierna/i.test(t)) return "Bikini";
  return "Láser CC";
}
function leer(desc: string) {
  const d = plano(limpia(desc)).trim();
  const ant = d.match(/anticipo\s*(?:de\s*)?\$\s*([\d,]+)/i);
  const montos = [...d.matchAll(/\$\s*([\d,]+(?:\.\d+)?)/g)].map((m) => num(m[1])).filter((n) => n > 0);
  const lista = d.match(/\(\s*\d+\s*ses[^)]*\)\s*\$\s*([\d,]+)/i); // "Cuerpo Completo Mujer (8 ses) $9,500" = precio de lista
  const precio = lista ? num(lista[1]) : montos.length ? montos.reduce((a, b) => a + b, 0) : null;
  const recibos = [...new Set([...d.matchAll(/(?:#|recibo|folio)\s*[:#.]?\s*(\d{2,6})\b/gi)].map((m) => +m[1]))];
  const linea = (d.split("\n").find((l) => l.trim()) ?? "").replace(/\s+/g, " ").trim();
  return { descripcion: sano(d.slice(0, 600)), servicio: categoria(d), paquete: sano(linea.slice(0, 90)), precio_sugerido: precio, anticipo_sugerido: ant ? num(ant[1]) : null, recibos };
}

Deno.serve(async (req) => {
  const q = new URL(req.url).searchParams; const dry = q.get("dry") === "1";
  try {
    const hoyMx = fechaMx(new Date().toISOString());
    const mes = /^\d{4}-\d{2}$/.test(q.get("mes") ?? "") ? q.get("mes")! : hoyMx.slice(0, 7);
    const [A, M] = mes.split("-").map(Number); const ultimo = new Date(A, M, 0).getDate();
    const d0 = `${mes}-01`, d1 = `${mes}-${String(ultimo).padStart(2, "0")}`;

    // Las ventas se buscan desde 3 meses antes: una venta movida a un mes anterior (pagó antes de su primera sesión) sigue contando como ya agregada.
    const desdeVentas = new Date(A, M - 4, 1).toLocaleDateString("en-CA");
    const sucs = await (await sb("agenda_sucursales?select=nombre,calendar_id&calendar_id=not.is.null")).json();
    if (!Array.isArray(sucs)) throw new Error("agenda_sucursales: " + JSON.stringify(sucs).slice(0, 200));
    const tk = await token(); const filas: Record<string, unknown>[] = []; const porSuc: Record<string, number> = {};
    for (const sc of sucs) {
      porSuc[sc.nombre] = 0; let page = "";
      do {
        const u = new URL(`https://www.googleapis.com/calendar/v3/calendars/${enc(sc.calendar_id)}/events`);
        u.searchParams.set("timeMin", new Date(d0 + "T00:00:00-06:00").toISOString()); u.searchParams.set("timeMax", new Date(d1 + "T23:59:59-06:00").toISOString());
        u.searchParams.set("singleEvents", "true"); u.searchParams.set("maxResults", "2500"); if (page) u.searchParams.set("pageToken", page);
        const r = await fetch(u, { headers: { Authorization: `Bearer ${tk}` } }); const j = await r.json();
        if (!r.ok) throw new Error(`Google Calendar ${r.status} (${sc.nombre}): ${JSON.stringify(j).slice(0, 200)}`);
        for (const e of j.items ?? []) {
          if (e.status === "cancelled" || e.colorId !== "11") continue;
          const ini = e.start?.dateTime ?? e.start?.date; if (!ini) continue;
          const titulo = String(e.summary ?? ""); const nombre = nombreDe(titulo);
          if (!/\p{L}{3}/u.test(nombre) || /^expedient/i.test(nombre)) continue; // "EXPEDIENTE 2140" y similares no son clientas
          const tel = tel10(titulo) ?? tel10(e.description ?? "");
          filas.push({ sucursal: sc.nombre, evento_id: e.id, fecha: e.start?.dateTime ? fechaMx(ini) : ini, nombre: sano(nombre), telefono: tel, titulo: sano(titulo.slice(0, 200)), ...leer(e.description ?? ""), actualizado_en: new Date().toISOString() });
          porSuc[sc.nombre]++;
        }
        page = j.nextPageToken ?? "";
      } while (page);
    }

    let yaAgregadas = 0;
    if (!dry && filas.length) {
      // No se pisan `estado` ni `venta_id` (no vienen en el payload): lo que ya se revisó se conserva.
      for (let i = 0; i < filas.length; i += 400) {
        const r = await sb("ventas_candidatas?on_conflict=sucursal,evento_id", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(filas.slice(i, i + 400)) });
        if (!r.ok) throw new Error("ventas_candidatas: " + (await r.text()).slice(0, 300));
      }
      // Las que ya están en ventas_anuncios (mismo teléfono y sucursal, o mismo nombre) quedan como "agregada".
      const ventas = await (await sb(`ventas_anuncios?select=id,sucursal,telefono,nombre_clienta&fecha=gte.${desdeVentas}&order=fecha`)).json();
      const norm = (s: string) => String(s ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();
      const pal = (s: string) => new Set(norm(s).split(" ").filter((w) => w.length > 2));
      const comp = (a: string, b: string) => { const A = pal(a), B = pal(b); let c = 0; for (const w of A) if (B.has(w)) c++; return c >= 2; };
      const cand = await (await sb(`ventas_candidatas?select=id,sucursal,telefono,nombre&estado=eq.nueva&fecha=gte.${d0}&fecha=lte.${d1}`)).json();
      for (const c of Array.isArray(cand) ? cand : []) {
        const v = (Array.isArray(ventas) ? ventas : []).find((x: Record<string, string>) => x.sucursal === c.sucursal && ((x.telefono && c.telefono && x.telefono === c.telefono) || comp(x.nombre_clienta, c.nombre)));
        if (v) { await sb(`ventas_candidatas?id=eq.${c.id}`, { method: "PATCH", body: JSON.stringify({ estado: "agregada", venta_id: v.id }) }); yaAgregadas++; }
      }
    }
    let promovidas = 0;
    if (!dry) { const r = await sb("rpc/promover_candidatas", { method: "POST", body: "{}" }); if (r.ok) promovidas = Number(await r.json()); }
    return json({ modo: dry ? "dry (no se escribió nada)" : "sincronizado", promovidas, mes, candidatas: filas.length, por_sucursal: porSuc, ya_en_ventas: yaAgregadas, muestra: dry ? filas.slice(0, 12) : undefined });
  } catch (e) { console.error(e); return json({ error: String(e instanceof Error ? e.message : e).slice(0, 500) }, 500); }
});
