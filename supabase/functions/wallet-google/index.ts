// Supabase Edge Function: wallet-google
// Pase de la tarjeta de lealtad en Google Wallet (un pase por clienta). Crea / actualiza el objeto en Google y devuelve el enlace "Agregar a Google Wallet".
//
//   link        { token, usuario?, hash? }   -> { url }   Público con el código privado de la tarjeta, SOLO si está publicada; recepción (usuario+hash) puede aun sin publicar.
//   actualizar  (header x-sync-key) ?token=<t> | sin token = todos los pases ya registrados -> parchea en Google los que cambiaron.
//
// Secretos: GOOGLE_WALLET_ISSUER_ID, GOOGLE_WALLET_SA_JSON (llave de la cuenta de servicio con permiso de emisor), SYNC_KEY.
import { estrellasDe } from "../_shared/estrellas.ts";
import { fotosPase } from "../_shared/fotos.ts";
import { armarObjeto, claseId, enlaceGuardar, firmarJwt, huella, ultimaSesion, urlEvaluacion } from "../_shared/wallet-pase.ts";
const fechaLarga = (f: string) => { const d = new Date(f + "T12:00:00"); return `${d.toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Mexico_City" })}`; };

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-sync-key", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const env = (k: string) => Deno.env.get(k) ?? "";
const enc = encodeURIComponent;
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" } });
class Falla extends Error {}
const falla = (m: string): never => { throw new Falla(m); };
const sb = (path: string, init: RequestInit = {}) =>
  fetch(`${env("SUPABASE_URL")}/rest/v1/${path}`, { ...init, headers: { apikey: env("SUPABASE_SERVICE_ROLE_KEY"), Authorization: `Bearer ${env("SUPABASE_SERVICE_ROLE_KEY")}`, "Content-Type": "application/json", ...(init.headers ?? {}) } });
// deno-lint-ignore no-explicit-any
const rows = async (path: string): Promise<any[]> => { const r = await sb(path); const j = await r.json(); if (!Array.isArray(j)) throw new Error(`REST ${path.split("?")[0]}: ${JSON.stringify(j).slice(0, 200)}`); return j; };
const WALLET = "https://walletobjects.googleapis.com/walletobjects/v1";

function credenciales() {
  const issuer = env("GOOGLE_WALLET_ISSUER_ID"); const raw = env("GOOGLE_WALLET_SA_JSON");
  if (!issuer || !raw) falla("Google Wallet aún no está configurado.");
  try { return { issuer, sa: JSON.parse(raw) as { client_email: string; private_key: string } }; } catch { return falla("Google Wallet aún no está configurado."); }
}
async function accessToken(sa: { client_email: string; private_key: string }) {
  const jwt = await firmarJwt(sa, { scope: "https://www.googleapis.com/auth/wallet_object.issuer", aud: "https://oauth2.googleapis.com/token", exp: Math.floor(Date.now() / 1000) + 3600 });
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: jwt }) });
  const j = await r.json(); if (!j.access_token) throw new Error("Google auth: " + JSON.stringify(j).slice(0, 200)); return j.access_token as string;
}
async function staff(b: Record<string, string>) {
  const u = String(b.usuario ?? ""), h = String(b.hash ?? "");
  if (!u || !/^[0-9a-f]{64}$/.test(h)) return false;
  return (await rows(`system_users?select=username&username=eq.${enc(u)}&password_hash=eq.${h}`)).length > 0;
}
// deno-lint-ignore no-explicit-any
async function datosPase(c: any) {
  const ps = await rows(`tarj_paquetes?select=nombre,estado,sellos,total,total_supuesto,mant,regalo,proxima,ultima&clienta_id=eq.${c.id}&order=orden`);
  const suc = (await rows(`agenda_sucursales?select=slug&nombre=eq.${enc(c.sucursal)}`))[0];
  return { ps, slug: suc?.slug ?? null, estrellas: await estrellasDe(rows, c.id).catch(() => null), fotos: await fotosPase(rows, c.id, new Date().toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" })).catch(() => null) };
}
async function gw(H: Record<string, string>, method: string, path: string, body?: unknown) {
  const r = await fetch(`${WALLET}/${path}`, { method, headers: { ...H, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, j: await r.json().catch(() => ({})) };
}
async function asegurarClase(H: Record<string, string>, issuer: string, sucursal: string) {
  const id = claseId(issuer, sucursal);
  const g = await gw(H, "GET", `genericClass/${enc(id)}`);
  if (g.status === 200) return;
  if (g.status !== 404) throw new Error("genericClass GET " + g.status + " " + JSON.stringify(g.j).slice(0, 200));
  const p = await gw(H, "POST", "genericClass", { id });
  if (p.status !== 200 && p.status !== 409) throw new Error("genericClass POST " + p.status + " " + JSON.stringify(p.j).slice(0, 300));
}
// Crea el objeto en Google (o lo parcha si ya existe) y lo registra para las actualizaciones diarias
// deno-lint-ignore no-explicit-any
async function sincronizar(H: Record<string, string>, issuer: string, c: any, previa?: { huella: string } | null) {
  const { ps, slug, estrellas, fotos } = await datosPase(c);
  const obj = armarObjeto({ issuer, clienta: { nombre: c.nombre, sucursal: c.sucursal, token: c.token }, paquetes: ps, slug, agendar: true, estrellas, fotos });
  const h = await huella(obj);
  if (previa && previa.huella === h) return { id: obj.id, cambio: false };
  await asegurarClase(H, issuer, c.sucursal);
  let r = await gw(H, "POST", "genericObject", obj);
  if (r.status === 409) r = await gw(H, "PATCH", `genericObject/${enc(obj.id)}`, obj);
  if (r.status !== 200) throw new Error("genericObject " + r.status + " " + JSON.stringify(r.j).slice(0, 300));
  const up = await sb("tarj_wallet_google?on_conflict=clienta_id", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ clienta_id: c.id, objeto_id: obj.id, huella: h, actualizado_en: new Date().toISOString() }) });
  if (!up.ok) throw new Error("tarj_wallet_google: " + (await up.text()).slice(0, 200));
  return { id: obj.id, cambio: true };
}

// deno-lint-ignore no-explicit-any
async function accion(b: Record<string, any>, req: Request) {
  if (b.accion === "estado") return { configurado: !!(env("GOOGLE_WALLET_ISSUER_ID") && env("GOOGLE_WALLET_SA_JSON")) };
  if (b.accion === "link") {
    if (!/^[0-9a-f-]{36}$/i.test(String(b.token ?? ""))) falla("Tarjeta no encontrada.");
    const c = (await rows(`tarj_clientas?select=id,nombre,sucursal,token,publicada&token=eq.${b.token}`))[0];
    if (!c) falla("Tarjeta no encontrada.");
    if (!c.publicada && !(await staff(b))) falla("Tu tarjeta aún no está disponible.");
    const { issuer, sa } = credenciales();
    const H = { Authorization: `Bearer ${await accessToken(sa)}` };
    const r = await sincronizar(H, issuer, c, null);
    return { url: await enlaceGuardar(sa, r.id) };
  }
  if (b.accion === "mensaje") {
    // Mensaje con notificación en el pase de la clienta (solo si ya agregó su pase). tipo: "evaluacion" (¿cómo te fue?) | "siguiente" (fecha y hora de la siguiente sesión).
    if (!env("SYNC_KEY") || req.headers.get("x-sync-key") !== env("SYNC_KEY")) return new Response("no", { status: 401 });
    const c = (await rows(`tarj_clientas?select=id,nombre,sucursal,token&token=eq.${enc(String(b.token ?? ""))}`))[0];
    if (!c) falla("Tarjeta no encontrada.");
    const reg = (await rows(`tarj_wallet_google?select=objeto_id&clienta_id=eq.${c.id}`))[0];
    if (!reg) return { ok: true, enviado: false, motivo: "sin pase" };
    const tipo = b.tipo === "siguiente" ? "siguiente" : b.tipo === "estrella" ? "estrella" : "evaluacion";
    const { ps, slug } = await datosPase(c);
    const ult = ultimaSesion(ps) ?? "sin-fecha";
    const referencia = tipo === "estrella" ? String(b.ref ?? "").slice(0, 80) || "x" : tipo === "siguiente" ? `${ult}|${String(b.fecha ?? "")} ${String(b.hora ?? "")}` : ult;
    const ya = await sb("tarj_wallet_mensajes?on_conflict=clienta_id,tipo,referencia", { method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=representation" }, body: JSON.stringify({ clienta_id: c.id, tipo, referencia }) });
    const nuevo = await ya.json(); if (!Array.isArray(nuevo) || !nuevo.length) return { ok: true, enviado: false, motivo: "ya enviado" };
    const nombre = String(c.nombre).split(/\s+/)[0];
    const mensaje = tipo === "estrella"
      ? { header: "¡Ganaste una ⭐!", body: `${nombre}, tu amiga ya es parte de CIRE. Gracias por recomendarnos 🩷 Mira tus estrellas en tu tarjeta.` }
      : tipo === "siguiente"
      ? { header: "Tu siguiente sesión ya está agendada 📅", body: `${nombre}, te esperamos el ${fechaLarga(String(b.fecha))} a las ${String(b.hora)}.` }
      : { header: "¿Cómo te fue hoy? 💙", body: `${nombre}, cuéntanos cómo estuvo tu sesión. Entra a tu tarjeta y toca "Califica tu sesión"${slug ? `: ${urlEvaluacion(slug, c.token)}` : "."}` };
    const { sa } = credenciales(); const H = { Authorization: `Bearer ${await accessToken(sa)}` };
    const r = await gw(H, "POST", `genericObject/${enc(reg.objeto_id)}/addMessage`, { message: { ...mensaje, messageType: "TEXT_AND_NOTIFY" } });
    if (r.status !== 200) { await sb(`tarj_wallet_mensajes?clienta_id=eq.${c.id}&tipo=eq.${tipo}&referencia=eq.${enc(referencia)}`, { method: "DELETE", headers: { Prefer: "return=minimal" } }); throw new Error("addMessage " + r.status + " " + JSON.stringify(r.j).slice(0, 300)); }
    return { ok: true, enviado: true, tipo };
  }
  if (b.accion === "actualizar") {
    if (!env("SYNC_KEY") || req.headers.get("x-sync-key") !== env("SYNC_KEY")) return new Response("no", { status: 401 });
    const { issuer, sa } = credenciales(); const H = { Authorization: `Bearer ${await accessToken(sa)}` };
    const filtro = b.token ? `&clienta_id=eq.${(await rows(`tarj_clientas?select=id&token=eq.${enc(String(b.token))}`))[0]?.id ?? "00000000-0000-0000-0000-000000000000"}` : "";
    const reg = await rows(`tarj_wallet_google?select=clienta_id,huella&order=actualizado_en.asc&limit=${b.token ? 1 : 150}${filtro}`);
    let cambiados = 0, errores = 0;
    for (const x of reg) {
      try {
        const c = (await rows(`tarj_clientas?select=id,nombre,sucursal,token,publicada&id=eq.${x.clienta_id}`))[0]; if (!c) continue;
        if ((await sincronizar(H, issuer, c, x)).cambio) cambiados++;
      } catch (e) { errores++; console.error(String(e).slice(0, 300)); }
    }
    return { ok: true, revisados: reg.length, cambiados, errores };
  }
  return falla("Acción no válida.");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const b = req.method === "POST" ? await req.json().catch(() => ({})) : {};
    const url = new URL(req.url);
    for (const k of ["token", "accion", "tipo", "fecha", "hora", "ref"]) if (!b[k] && url.searchParams.get(k)) b[k] = url.searchParams.get(k);
    if (!b.accion && req.headers.get("x-sync-key")) b.accion = "actualizar";
    const r = await accion(b, req);
    return r instanceof Response ? r : json(r);
  } catch (e) {
    if (e instanceof Falla) return json({ error: e.message }, 400);
    console.error(e); return json({ error: "No pudimos completar la solicitud. Intenta de nuevo." }, 500);
  }
});
