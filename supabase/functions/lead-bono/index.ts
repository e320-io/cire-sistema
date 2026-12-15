// Supabase Edge Function: lead-bono
// La llama ciredepilacion.com (cire-site, api/bono/*) para copiar a la tabla leads_bono a quien deja su correo en el cuadrito del bono.
// Solo escribe en leads_bono; no lee ni toca nada más.
//
// POST .../functions/v1/lead-bono   header  x-key: <LEADS_KEY>
//   { "accion": "registro", "correo", "nombre", "codigo", "vence": "AAAA-MM-DD", "origen" }
//   { "accion": "baja", "correo" }
// Secretos: LEADS_KEY (el mismo valor va en Vercel de cire-site como SISTEMA_LEADS_KEY). SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY ya existen.
// Desplegar con --no-verify-jwt (la protege LEADS_KEY, no el JWT de Supabase).

const env = (k: string) => Deno.env.get(k) ?? "";
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json; charset=utf-8" } });
const SK = () => env("SUPABASE_SERVICE_ROLE_KEY");
const sb = (path: string, init: RequestInit = {}) =>
  fetch(`${env("SUPABASE_URL")}/rest/v1/${path}`, { ...init, headers: { apikey: SK(), Authorization: `Bearer ${SK()}`, "Content-Type": "application/json", ...(init.headers ?? {}) } });

const iguales = (a: string, b: string) => {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  if (x.length !== y.length) return false;
  let d = 0; for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i];
  return d === 0;
};
const texto = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Solo POST" }, 405);
  const clave = env("LEADS_KEY");
  if (!clave || !iguales(req.headers.get("x-key") ?? "", clave)) return json({ error: "No autorizado" }, 401);

  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return json({ error: "JSON inválido" }, 400); }
  const correo = texto(b.correo, 120).toLowerCase();
  if (!CORREO.test(correo)) return json({ error: "Correo inválido" }, 422);
  const ahora = new Date().toISOString();

  if (b.accion === "baja") {
    const r = await sb(`leads_bono?correo=eq.${encodeURIComponent(correo)}`, { method: "PATCH", body: JSON.stringify({ baja: true, baja_en: ahora, actualizado_en: ahora }) });
    return r.ok ? json({ ok: true }) : json({ error: await r.text() }, 502);
  }

  if (b.accion === "registro") {
    const nombre = texto(b.nombre, 80);
    if (!nombre) return json({ error: "Falta nombre" }, 422);
    const vence = texto(b.vence, 10);
    const fila = {
      correo, nombre,
      codigo: texto(b.codigo, 40) || null,
      vence: FECHA.test(vence) ? vence : null,
      origen: texto(b.origen, 120) || null,
      fuente: texto(b.fuente, 30) || "bono_web",
      baja: false, baja_en: null, // volvió a aceptar promociones
      actualizado_en: ahora,
    };
    // Si ya existía se actualiza (mismo código si seguía vigente); creado_en y lo de "usado" no se tocan.
    const r = await sb("leads_bono?on_conflict=correo", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(fila) });
    return r.ok ? json({ ok: true }) : json({ error: await r.text() }, 502);
  }

  return json({ error: "accion debe ser registro o baja" }, 422);
});
