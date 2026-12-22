// Supabase Edge Function: puente
// Guarda en el servidor las claves que antes viajaban en el JavaScript público (Claude, Meta Ads y la base del bot).
// Solo para el equipo: usuario + hash de system_users, igual que `lealtad` y `opiniones`.
//
//   ia    { usuario, hash, cuerpo }                        -> respuesta de la API de Claude
//   meta  { usuario, hash, ruta }                          -> respuesta de Meta (solo lectura de /insights)
//   bot   { usuario, hash, metodo, ruta, cabeceras, cuerpo } -> respuesta de la base del bot (tablas de la lista)
//
// Secretos: CLAUDE_KEY, META_TOKEN, BOT_SUPABASE_URL, BOT_SUPABASE_KEY (SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY ya existen).
import { limpiarPaginacion, validarBot, validarIA, validarMeta } from "../_shared/puente-reglas.js";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Expose-Headers": "content-range",
};
const env = (k: string) => Deno.env.get(k) ?? "";
const error = (mensaje: string, status: number) =>
  new Response(JSON.stringify({ error: { message: mensaje }, message: mensaje }), {
    status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" },
  });

async function esEquipo(usuario: unknown, hash: unknown) {
  const u = String(usuario ?? ""), h = String(hash ?? "");
  if (!u || !/^[0-9a-f]{64}$/.test(h)) return false;
  const key = env("SUPABASE_SERVICE_ROLE_KEY");
  const r = await fetch(`${env("SUPABASE_URL")}/rest/v1/system_users?select=username&username=eq.${encodeURIComponent(u)}&password_hash=eq.${h}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
  });
  if (!r.ok) throw new Error(`system_users ${r.status}`);
  return (await r.json()).length > 0;
}

async function reenviar(r: Response, transformar = (t: string) => t) {
  const h: Record<string, string> = { ...CORS, "Content-Type": r.headers.get("content-type") ?? "application/json" };
  const rango = r.headers.get("content-range");
  if (rango) h["content-range"] = rango;
  const texto = await r.text();
  return new Response(r.status === 204 ? null : transformar(texto), { status: r.status, headers: h });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const b = await req.json();
    if (!(await esEquipo(b.usuario, b.hash))) return error("Sesión no válida. Vuelve a entrar al sistema.", 401);

    if (b.accion === "ia") {
      const cuerpo = validarIA(b.cuerpo);
      if (!cuerpo) return error("Solicitud no permitida.", 400);
      if (!env("CLAUDE_KEY")) return error("Falta configurar la clave de la IA en el servidor.", 503);
      return await reenviar(await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "x-api-key": env("CLAUDE_KEY"), "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify(cuerpo),
      }));
    }

    if (b.accion === "meta") {
      const url = validarMeta(b.ruta);
      if (!url) return error("Solicitud no permitida.", 400);
      url.searchParams.set("access_token", env("META_TOKEN"));
      return await reenviar(await fetch(url), limpiarPaginacion);
    }

    if (b.accion === "bot") {
      const p = validarBot(b);
      if (!p) return error("Solicitud no permitida.", 400);
      const key = env("BOT_SUPABASE_KEY"), base = env("BOT_SUPABASE_URL");
      if (!key || !base) return error("Falta configurar la base del bot en el servidor.", 503);
      return await reenviar(await fetch(`${base.replace(/\/$/, "")}${p.ruta}`, {
        method: p.metodo,
        headers: { ...p.cabeceras, apikey: key, Authorization: `Bearer ${key}` },
        body: p.cuerpo,
      }));
    }

    return error("Acción no válida.", 400);
  } catch (e) {
    console.error("puente:", (e as Error).name);
    return error("No pudimos completar la solicitud. Intenta de nuevo.", 500);
  }
});
