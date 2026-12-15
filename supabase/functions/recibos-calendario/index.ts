// Supabase Edge Function: recibos-calendario
// Lee el Google Calendar de UNA sucursal (SOLO LECTURA, scope calendar.readonly) y extrae el número de recibo de Zettle
// que recepción anota en la descripción de la cita ("#4130"). Lo guarda en tarj_recibos (tabla aislada, solo service role).
// No modifica ningún evento y no manda mensajes.
//
// POST/GET .../functions/v1/recibos-calendario?suc=Coapa   con el header  x-key: <RECIBOS_KEY>
//   ?dry=1          calcula y devuelve cifras SIN escribir nada
//   ?desde=<días>   cuántos días hacia atrás leer (por defecto 430)
//   ?hasta=<días>   cuántos días hacia adelante (por defecto 120)
// Secretos: GOOGLE_SERVICE_ACCOUNT_JSON (el mismo de agenda-publica), RECIBOS_KEY. SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY ya existen.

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

// Números de recibo: "#4130", "recibo 4130", "ticket: 4130", "folio 4130" y el de Coapa: "T:4130", "t:4130", "T.4130" (a veces "T:00 4130"). La validación real es después, contra los recibos de Zettle.
// Un evento puede traer DOS números (anticipo y liquidación): "#6920/6936", "#1750 y 1751", "#2978, #3002". Se captura el 1º y los que le siguen unidos por , / y e & +
const RE_RECIBO = /(?:#|recibo|ticket|folio|\bt\s*[:.\-])\s*[:#.]?\s*(?:0{1,3}\s+)?(\d{2,6})\b((?:\s*(?:,|\/|y|e|&|\+)\s*(?:#|t\s*[:.])?\s*\d{2,6}\b)*)/gi;
const limpia = (d: string) => String(d ?? "").replace(/<\s*(br|\/p|\/div|\/li)\s*\/?>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
  .replace(/🪪 TARJETA CIRE[\s\S]*$/, ""); // bloque que escribe la propia tarjeta
const tel10 = (t: string) => { const m = String(t ?? "").replace(/[\s\-()+.]/g, "").match(/\d{10,}/); return m ? m[0].slice(-10) : null; };
// Al cortar texto a N caracteres puede quedar la mitad de un emoji (par sustituto suelto): la base lo rechaza como JSON inválido.
const sano = (t: string) => t.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "");
const fechaMx = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });


// ── Búsqueda amplia (SOLO LECTURA, no escribe nada): ¿aparecen en CUALQUIER parte de los eventos los números de los recibos que siguen sin ligar? ──
// Incluye eventos cancelados, ubicación e invitados, números sin prefijo (se descartan teléfonos y montos con $) y una ventana de fechas mayor.
async function busquedaAmplia(s: { nombre: string; calendar_id: string }, tk: string, dDesde: number, dHasta: number, ventana = 180, sep = false) {
  const cuentaDe = (n: string) => (n === "Valle" || n === "Polanco" ? "valle_polanco" : n.toLowerCase());
  // deno-lint-ignore no-explicit-any
  const todos: any[] = await (await sb("zettle_sin_cita?select=zettle_uuid,numero,fecha,total,sucursal_nombre&fecha=gte.2026-01-01&limit=3000")).json();
  const mios = todos.filter((r) => cuentaDe(r.sucursal_nombre) === cuentaDe(s.nombre));
  const porNumero = new Map<number, (typeof mios)[number]>(mios.map((r) => [Number(r.numero), r]));
  const ahora = Date.now();
  const quita = (t: string) => t.replace(/\$\s*[\d.,]+/g, " ").replace(/\b\d{2}[\s.-]?\d{4}[\s.-]?\d{4}\b/g, " ").replace(/\b\d{3}[\s.-]\d{3}[\s.-]\d{4}\b/g, " ").replace(/\b\d{10}\b/g, " ");
  const PREF = /(?:#|recibo|ticket|folio|\bt\s*[:.\-])\s*[:#.]?\s*$/i;
  type Hit = { numero: number; campo: string; estado: string; prefijo: boolean; fragmento: string; total: number };
  const mejor = new Map<number, Hit>(); let eventos = 0, cancelados = 0, page = "";
  do {
    const u = new URL(`https://www.googleapis.com/calendar/v3/calendars/${enc(s.calendar_id)}/events`);
    u.searchParams.set("timeMin", new Date(ahora - dDesde * 864e5).toISOString()); u.searchParams.set("timeMax", new Date(ahora + dHasta * 864e5).toISOString());
    u.searchParams.set("singleEvents", "true"); u.searchParams.set("showDeleted", "true"); u.searchParams.set("maxResults", "2500"); if (page) u.searchParams.set("pageToken", page);
    const r = await fetch(u, { headers: { Authorization: `Bearer ${tk}` } }); const j = await r.json();
    if (!r.ok) throw new Error(`Google Calendar ${r.status}: ${JSON.stringify(j).slice(0, 200)}`);
    for (const e of j.items ?? []) {
      eventos++; if (e.status === "cancelled") cancelados++;
      const ini = e.start?.dateTime ?? e.start?.date; const fEv = ini ? (e.start?.dateTime ? fechaMx(ini) : ini) : null;
      const campos: Record<string, string> = { titulo: String(e.summary ?? ""), descripcion: limpia(e.description ?? ""), ubicacion: String(e.location ?? ""), invitados: JSON.stringify(e.attendees ?? []) };
      for (const [campo, txt] of Object.entries(campos)) {
        if (!/\d/.test(txt)) continue;
        const lim = sep ? quita(txt).replace(/(?<!\d)(\d)[.,\s](\d{3})(?!\d)/g, "$1$2") : quita(txt); // sep: "4 162" / "4.162" → 4162
        for (const m of lim.matchAll(/(?<!\d)\d{2,6}(?!\d)/g)) {
          const rec = porNumero.get(+m[0]); if (!rec) continue;
          if (fEv && Math.abs((Date.parse(rec.fecha) - Date.parse(fEv)) / 864e5) > ventana) continue;
          const prefijo = PREF.test(lim.slice(Math.max(0, m.index! - 14), m.index!));
          const h: Hit = { numero: rec.numero, campo, estado: e.status ?? "confirmed", prefijo, total: Number(rec.total),
            fragmento: sano(lim.slice(Math.max(0, m.index! - 40), m.index! + 50).replace(/\s+/g, " ").trim()) };
          const previo = mejor.get(h.numero);
          if (!previo || (!previo.prefijo && h.prefijo)) mejor.set(h.numero, h); // se conserva el hallazgo más confiable (con prefijo)
        }
      }
    }
    page = j.nextPageToken ?? "";
  } while (page);
  const hits = [...mejor.values()]; const cuenta = (f: (h: Hit) => string) => hits.reduce((a: Record<string, number>, h) => ((a[f(h)] = (a[f(h)] || 0) + 1), a), {});
  return { sucursal: s.nombre, recibos_sin_ligar_de_esta_cuenta: mios.length, eventos_leidos: eventos, de_ellos_cancelados: cancelados,
    recibos_encontrados: hits.length, monto_encontrado: hits.reduce((a, h) => a + h.total, 0), por_campo: cuenta((h) => h.campo), por_estado: cuenta((h) => h.estado),
    con_prefijo: hits.filter((h) => h.prefijo).length, sin_prefijo: hits.filter((h) => !h.prefijo).length,
    ejemplos_sin_prefijo: hits.filter((h) => !h.prefijo).slice(0, 8).map((h) => ({ n: h.numero, campo: h.campo, estado: h.estado, fragmento: h.fragmento })),
    ejemplos_con_prefijo: hits.filter((h) => h.prefijo).slice(0, 4).map((h) => ({ n: h.numero, campo: h.campo, estado: h.estado, fragmento: h.fragmento })) };
}

Deno.serve(async (req) => {
  const q = new URL(req.url).searchParams;
  const k = req.headers.get("x-key") ?? "";
  // ROJOS_KEY solo abre el modo de lectura "rojos"; RECIBOS_KEY abre todo.
  const okKey = (env("RECIBOS_KEY") && k === env("RECIBOS_KEY")) || (q.get("modo") === "rojos" && env("ROJOS_KEY") && k === env("ROJOS_KEY"));
  if (!okKey) return new Response("no", { status: 401 });
  const dry = q.get("dry") === "1"; const solo = q.get("suc");
  const dDesde = +(q.get("desde") ?? 430), dHasta = +(q.get("hasta") ?? 120);
  const buscar = (q.get("buscar") ?? "").split(",").map((x) => x.trim()).filter((x) => /^\d{2,9}$/.test(x));
  const hallados: { buscado: string; donde: string; fragmento: string }[] = [];
  try {
    const sucs = await (await sb("agenda_sucursales?select=nombre,calendar_id&calendar_id=not.is.null")).json();
    if (!solo) return json({ error: "Indica ?suc=<Sucursal>. Con calendario: " + sucs.map((s: { nombre: string }) => s.nombre).join(", ") }, 400);
    // Modo de SOLO LECTURA: devuelve los eventos rojos (colorId 11 = primera cita de una clienta nueva) con su descripción. No escribe nada.
    //   ?modo=rojos&suc=Metepec|todas&desde=2026-12-01&hasta=2026-12-31   (fechas YYYY-MM-DD, hora de México)
    if (q.get("modo") === "rojos") {
      const lista = solo === "todas" ? sucs : sucs.filter((x: { nombre: string }) => x.nombre === solo);
      if (!lista.length) return json({ error: "Esa sucursal no tiene calendario" }, 400);
      const d0 = q.get("desde") ?? new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10), d1 = q.get("hasta") ?? new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
      const tk = await token(); const rojos: Record<string, unknown>[] = []; const totales: Record<string, number> = {};
      for (const sc of lista) {
        let page = ""; totales[sc.nombre] = 0;
        do {
          const u = new URL(`https://www.googleapis.com/calendar/v3/calendars/${enc(sc.calendar_id)}/events`);
          u.searchParams.set("timeMin", new Date(d0 + "T00:00:00-06:00").toISOString()); u.searchParams.set("timeMax", new Date(d1 + "T23:59:59-06:00").toISOString());
          u.searchParams.set("singleEvents", "true"); u.searchParams.set("maxResults", "2500"); if (page) u.searchParams.set("pageToken", page);
          const r = await fetch(u, { headers: { Authorization: `Bearer ${tk}` } }); const j = await r.json();
          if (!r.ok) throw new Error(`Google Calendar ${r.status} (${sc.nombre}): ${JSON.stringify(j).slice(0, 200)}`);
          for (const e of j.items ?? []) {
            if (e.status === "cancelled") continue; totales[sc.nombre]++;
            if (e.colorId !== "11") continue;
            const ini = e.start?.dateTime ?? e.start?.date; if (!ini) continue;
            rojos.push({ sucursal: sc.nombre, evento_id: e.id, fecha: e.start?.dateTime ? fechaMx(ini) : ini, titulo: sano(String(e.summary ?? "")), tel: tel10(e.summary ?? "") ?? tel10(e.description ?? ""), descripcion: sano(limpia(e.description ?? "").trim().slice(0, 600)) });
          }
          page = j.nextPageToken ?? "";
        } while (page);
      }
      rojos.sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
      return json({ modo: "rojos (solo lectura)", rango: [d0, d1], eventos_por_sucursal: totales, rojos: rojos.length, eventos: rojos });
    }
    const s = sucs.find((x: { nombre: string }) => x.nombre === solo); if (!s) return json({ error: "Esa sucursal no tiene calendario" }, 400);

    const tk = await token(); const ahora = Date.now();
    if (q.get("calendarios") === "1") { // lista (solo nombres) de los calendarios a los que tiene acceso la cuenta del sistema
      const cl = await (await fetch("https://www.googleapis.com/calendar/v3/users/me/calendarList?maxResults=250", { headers: { Authorization: `Bearer ${tk}` } })).json();
      return json({ configurados: sucs.map((x: { nombre: string }) => x.nombre), calendarios_con_acceso: (cl.items ?? []).map((c: { summary: string; accessRole: string; id: string }) => ({ nombre: c.summary, rol: c.accessRole, es_de_una_sucursal: sucs.some((x: { calendar_id: string }) => x.calendar_id === c.id) })) });
    }
    if (q.get("amplia") === "1") return json(await busquedaAmplia(s, tk, +(q.get("desde") ?? 600), +(q.get("hasta") ?? 400), +(q.get("ventana") ?? 180), q.get("sep") === "1"));
    const filas = new Map<string, Record<string, unknown>>(); let eventos = 0, conTexto = 0; const muestra: string[] = []; let page = "";
    do {
      const u = new URL(`https://www.googleapis.com/calendar/v3/calendars/${enc(s.calendar_id)}/events`);
      u.searchParams.set("timeMin", new Date(ahora - dDesde * 864e5).toISOString()); u.searchParams.set("timeMax", new Date(ahora + dHasta * 864e5).toISOString());
      u.searchParams.set("singleEvents", "true"); u.searchParams.set("maxResults", "2500"); if (page) u.searchParams.set("pageToken", page);
      const r = await fetch(u, { headers: { Authorization: `Bearer ${tk}` } }); const j = await r.json();
      if (!r.ok) throw new Error(`Google Calendar ${r.status}: ${JSON.stringify(j).slice(0, 200)}`);
      for (const e of j.items ?? []) {
        if (e.status === "cancelled") continue; eventos++;
        const d = limpia(e.description ?? ""); if (d.trim()) conTexto++;
        for (const b of buscar) {
          const rx = new RegExp(`(?<!\\d)${b}(?!\\d)`); const tt = String(e.summary ?? ""); const mt = rx.exec(tt); const md = rx.exec(d);
          if (mt || md) { const src = mt ? tt : d, ix = (mt ?? md)!.index; hallados.push({ buscado: b, donde: mt ? "titulo" : "descripcion", fragmento: sano(src.slice(Math.max(0, ix - 45), ix + 55).replace(/\s+/g, " ").trim()) }); }
        }
        const nums = new Set<number>(); let frag = "";
        for (const m of d.matchAll(RE_RECIBO)) { nums.add(+m[1]); for (const x of (m[2] ?? "").matchAll(/\d{2,6}/g)) nums.add(+x[0]); if (!frag) frag = d.slice(Math.max(0, m.index! - 30), m.index! + 60).replace(/\s+/g, " ").trim(); }
        if (!nums.size) continue;
        const ini = e.start?.dateTime ?? e.start?.date; if (!ini) continue;
        filas.set(e.id, { sucursal: s.nombre, evento_id: e.id, fecha: e.start?.dateTime ? fechaMx(ini) : ini, titulo: sano(String(e.summary ?? "").slice(0, 200)),
          tel: tel10(e.summary ?? ""), recibos: [...nums], fragmento: sano(frag.slice(0, 160)), actualizado_en: new Date().toISOString() });
        if (muestra.length < 6) muestra.push(frag);
      }
      page = j.nextPageToken ?? "";
    } while (page);

    const lista = [...filas.values()]; const distintos = new Set(lista.flatMap((f) => f.recibos as number[]));
    if (!dry && lista.length) {
      for (let i = 0; i < lista.length; i += 400) {
        const r = await sb("tarj_recibos?on_conflict=sucursal,evento_id", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(lista.slice(i, i + 400)) });
        if (!r.ok) throw new Error("tarj_recibos: " + (await r.text()).slice(0, 300));
      }
    }
    return json({ modo: dry ? "dry (no se escribió nada)" : "escribir", sucursal: s.nombre, ventana_dias: [-dDesde, dHasta], eventos, con_descripcion: conTexto,
      eventos_con_numero: lista.length, ...(buscar.length ? { buscados: buscar, hallados, no_hallados: buscar.filter((b) => !hallados.some((h) => h.buscado === b)) } : {}), numeros_distintos: distintos.size, con_telefono_en_titulo: lista.filter((f) => f.tel).length, muestra_fragmentos: muestra });
  } catch (e) { console.error(e); return json({ error: String(e instanceof Error ? e.message : e).slice(0, 500) }, 500); }
});
