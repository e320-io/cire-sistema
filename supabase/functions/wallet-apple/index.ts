// Supabase Edge Function: wallet-apple
// Pase de la tarjeta de lealtad en Apple Wallet (.pkpass, un pase por clienta) y el servicio web que Wallet usa para mantenerlo al día.
// Se despliega con --no-verify-jwt (Wallet no manda el JWT de Supabase); cada ruta valida por su cuenta.
//
//   GET  ?accion=pase&token=<t>[&exp=&firma=]      -> .pkpass (solo tarjeta publicada, o enlace firmado para recepción)
//   POST {accion:"enlace", token, usuario, hash}   -> { url } enlace firmado de 10 min (vista previa de recepción)
//   GET  ?accion=estado                            -> { configurado }  (el front decide si muestra el botón)
//   POST (x-sync-key) ?accion=actualizar[&token=]  -> recalcula pases registrados y avisa por push a los teléfonos de los que cambiaron
// Servicio web de Apple (webServiceURL = .../functions/v1/wallet-apple):
//   POST   /v1/devices/{dev}/registrations/{passType}/{serial}   registra el teléfono (body { pushToken })
//   DELETE /v1/devices/{dev}/registrations/{passType}/{serial}
//   GET    /v1/devices/{dev}/registrations/{passType}?passesUpdatedSince=<tag>
//   GET    /v1/passes/{passType}/{serial}                        pase actualizado (Authorization: ApplePass <token>)
//   POST   /v1/log
// Secretos: APPLE_PASS_TYPE_ID, APPLE_TEAM_ID, APPLE_PASS_CERT_PEM, APPLE_PASS_KEY_PEM, APPLE_WWDR_PEM, APPLE_WALLET_AUTH_SECRET, SYNC_KEY.
import forge from "npm:node-forge@1.3.1";
import { estrellasDe } from "../_shared/estrellas.ts";
import { fotosPase } from "../_shared/fotos.ts";
import { zipSync } from "npm:fflate@0.8.2";
import { armarPassJson, construirPkpass, hmacHex, huellaPase, tokenPase } from "../_shared/wallet-apple.ts";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-sync-key", "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS" };
const env = (k: string) => Deno.env.get(k) ?? "";
const enc = encodeURIComponent;
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" } });
const vacio = (status: number, h: Record<string, string> = {}) => new Response(null, { status, headers: { ...CORS, ...h } });
class Falla extends Error { constructor(m: string, public status = 400) { super(m); } }
const falla = (m: string, status = 400): never => { throw new Falla(m, status); };
const sb = (path: string, init: RequestInit = {}) =>
  fetch(`${env("SUPABASE_URL")}/rest/v1/${path}`, { ...init, headers: { apikey: env("SUPABASE_SERVICE_ROLE_KEY"), Authorization: `Bearer ${env("SUPABASE_SERVICE_ROLE_KEY")}`, "Content-Type": "application/json", ...(init.headers ?? {}) } });
// deno-lint-ignore no-explicit-any
const rows = async (path: string): Promise<any[]> => { const r = await sb(path); const j = await r.json(); if (!Array.isArray(j)) throw new Error(`REST ${path.split("?")[0]}: ${JSON.stringify(j).slice(0, 200)}`); return j; };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const configurado = () => ["APPLE_PASS_TYPE_ID", "APPLE_TEAM_ID", "APPLE_PASS_CERT_PEM", "APPLE_PASS_KEY_PEM", "APPLE_WWDR_PEM", "APPLE_WALLET_AUTH_SECRET"].every((k) => !!env(k));
const cfg = () => ({ passTypeId: env("APPLE_PASS_TYPE_ID"), teamId: env("APPLE_TEAM_ID"), webServiceURL: `${env("SUPABASE_URL")}/functions/v1/wallet-apple`, authSecret: env("APPLE_WALLET_AUTH_SECRET") });
const pem = (k: string) => env(k).replace(/\\n/g, "\n");

async function staff(b: Record<string, string>) {
  const u = String(b.usuario ?? ""), h = String(b.hash ?? "");
  if (!u || !/^[0-9a-f]{64}$/.test(h)) return false;
  return (await rows(`system_users?select=username&username=eq.${enc(u)}&password_hash=eq.${h}`)).length > 0;
}
// deno-lint-ignore no-explicit-any
async function clientaPorToken(token: string): Promise<any> {
  if (!UUID.test(String(token ?? ""))) falla("Tarjeta no encontrada.", 404);
  const c = (await rows(`tarj_clientas?select=id,nombre,sucursal,token,publicada&token=eq.${token}`))[0];
  return c ?? falla("Tarjeta no encontrada.", 404);
}
// Contenido actual del pase; si cambió desde la última vez, se anota (esa marca de tiempo es lo que Wallet compara)
// deno-lint-ignore no-explicit-any
async function pase(c: any) {
  const ps = await rows(`tarj_paquetes?select=nombre,estado,sellos,total,total_supuesto,mant,regalo,proxima,ultima&clienta_id=eq.${c.id}&order=orden`);
  const slug = (await rows(`agenda_sucursales?select=slug&nombre=eq.${enc(c.sucursal)}`))[0]?.slug ?? null;
  const conf = cfg();
  const passJson = armarPassJson({ cfg: conf, clienta: { nombre: c.nombre, sucursal: c.sucursal, token: c.token }, paquetes: ps, slug, agendar: true, estrellas: await estrellasDe(rows, c.id).catch(() => null), fotos: await fotosPase(rows, c.id, new Date().toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" })).catch(() => null), authToken: await tokenPase(conf.authSecret, c.token) });
  const h = await huellaPase(passJson);
  const prev = (await rows(`tarj_wallet_apple?select=huella,actualizado_en&clienta_id=eq.${c.id}`))[0];
  let actualizado = prev?.actualizado_en as string | undefined; let cambio = false;
  if (!prev || prev.huella !== h) {
    actualizado = new Date().toISOString(); cambio = !!prev;
    const up = await sb("tarj_wallet_apple?on_conflict=clienta_id", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ clienta_id: c.id, huella: h, actualizado_en: actualizado }) });
    if (!up.ok) throw new Error("tarj_wallet_apple: " + (await up.text()).slice(0, 200));
  }
  return { passJson, actualizado: actualizado!, cambio };
}
async function pkpass(c: unknown) {
  const p = await pase(c);
  const bytes = await construirPkpass({ forge, zipSync, passJson: p.passJson, certPem: pem("APPLE_PASS_CERT_PEM"), keyPem: pem("APPLE_PASS_KEY_PEM"), wwdrPem: pem("APPLE_WWDR_PEM") });
  return new Response(bytes, { headers: { ...CORS, "Content-Type": "application/vnd.apple.pkpass", "Content-Disposition": 'attachment; filename="tarjeta-cire.pkpass"', "Last-Modified": new Date(p.actualizado).toUTCString() } });
}
// Aviso push a Wallet (carga vacía, con el certificado del Pass Type ID). Si el entorno no permite certificado de cliente, el pase se actualiza cuando la clienta lo abre.
async function empujar(pushToken: string) {
  // deno-lint-ignore no-explicit-any
  const D = Deno as any;
  if (typeof D.createHttpClient !== "function") return false;
  const client = D.createHttpClient({ cert: pem("APPLE_PASS_CERT_PEM"), key: pem("APPLE_PASS_KEY_PEM") });
  try {
    // deno-lint-ignore no-explicit-any
    const r = await fetch(`https://api.push.apple.com/3/device/${pushToken}`, { method: "POST", headers: { "apns-topic": env("APPLE_PASS_TYPE_ID") }, body: "{}", client } as any);
    if (!r.ok) console.error("APNs", r.status, (await r.text()).slice(0, 120));
    return r.ok;
  } finally { client.close?.(); }
}

// ---------- servicio web de Apple ----------
// deno-lint-ignore no-explicit-any
async function servicioApple(req: Request, ruta: string[]): Promise<Response> {
  if (!configurado()) return vacio(404);
  const conf = cfg();
  if (ruta[0] === "log") return vacio(200);
  if (ruta[0] === "passes") { // passes/{passType}/{serial}
    const [, passType, serial] = ruta; if (passType !== conf.passTypeId) return vacio(404);
    const auth = (req.headers.get("authorization") ?? "").replace(/^ApplePass\s+/i, "");
    if (!UUID.test(serial) || auth !== await tokenPase(conf.authSecret, serial)) return vacio(401);
    const c = (await rows(`tarj_clientas?select=id,nombre,sucursal,token,publicada&token=eq.${serial}`))[0]; if (!c) return vacio(404);
    const desde = req.headers.get("if-modified-since");
    const p = await pase(c);
    if (desde && Date.parse(desde) >= Math.floor(Date.parse(p.actualizado) / 1000) * 1000) return vacio(304);
    return await pkpass(c);
  }
  if (ruta[0] === "devices") { // devices/{dev}/registrations/{passType}[/{serial}]
    const [, dev, , passType, serial] = ruta; if (!dev || passType !== conf.passTypeId) return vacio(404);
    if (req.method === "GET") { // qué pases cambiaron desde la última vez
      const desde = new URL(req.url).searchParams.get("passesUpdatedSince");
      const regs = await rows(`tarj_wallet_apple_registros?select=clienta_id&dispositivo=eq.${enc(dev)}`);
      if (!regs.length) return vacio(204);
      const ids = regs.map((r) => r.clienta_id);
      const ap = await rows(`tarj_wallet_apple?select=clienta_id,actualizado_en&clienta_id=in.(${ids.join(",")})`);
      const cambiados = ap.filter((x) => !desde || Date.parse(x.actualizado_en) > Number(desde));
      if (!cambiados.length) return vacio(204);
      const cl = await rows(`tarj_clientas?select=id,token&id=in.(${cambiados.map((x) => x.clienta_id).join(",")})`);
      const tag = String(Math.max(...cambiados.map((x) => Date.parse(x.actualizado_en))));
      return json({ lastUpdated: tag, serialNumbers: cl.map((x) => x.token) });
    }
    if (!serial || !UUID.test(serial)) return vacio(404);
    const auth = (req.headers.get("authorization") ?? "").replace(/^ApplePass\s+/i, "");
    if (auth !== await tokenPase(conf.authSecret, serial)) return vacio(401);
    const c = (await rows(`tarj_clientas?select=id&token=eq.${serial}`))[0]; if (!c) return vacio(404);
    if (req.method === "DELETE") {
      await sb(`tarj_wallet_apple_registros?dispositivo=eq.${enc(dev)}&clienta_id=eq.${c.id}`, { method: "DELETE", headers: { Prefer: "return=minimal" } });
      return vacio(200);
    }
    if (req.method === "POST") {
      const b = await req.json().catch(() => ({})); const pushToken = String(b.pushToken ?? "").slice(0, 200); if (!pushToken) return vacio(400);
      const ya = (await rows(`tarj_wallet_apple_registros?select=dispositivo&dispositivo=eq.${enc(dev)}&clienta_id=eq.${c.id}`)).length > 0;
      const r = await sb("tarj_wallet_apple_registros?on_conflict=dispositivo,clienta_id", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ dispositivo: dev, clienta_id: c.id, push_token: pushToken }) });
      if (!r.ok) throw new Error("registro: " + (await r.text()).slice(0, 200));
      return vacio(ya ? 200 : 201);
    }
  }
  return vacio(404);
}

// deno-lint-ignore no-explicit-any
async function accion(req: Request, url: URL, b: Record<string, any>) {
  const a = b.accion ?? url.searchParams.get("accion");
  if (a === "estado") return json({ configurado: configurado() });
  if (!configurado()) falla("Apple Wallet aún no está configurado.", 503);
  if (a === "pase") { // descarga: tarjeta publicada, o enlace firmado (recepción)
    const c = await clientaPorToken(url.searchParams.get("token") ?? "");
    const exp = Number(url.searchParams.get("exp") ?? 0), firma = url.searchParams.get("firma") ?? "";
    const firmado = exp > Date.now() && firma === await hmacHex(env("APPLE_WALLET_AUTH_SECRET"), `pase:${c.token}:${exp}`);
    if (!c.publicada && !firmado) falla("Tu tarjeta aún no está disponible.", 403);
    return await pkpass(c);
  }
  if (a === "enlace") { // recepción: enlace firmado de 10 minutos para probar una tarjeta aunque no esté publicada
    if (!(await staff(b))) falla("Sesión no válida. Vuelve a entrar al sistema.", 401);
    const c = await clientaPorToken(b.token); const exp = Date.now() + 10 * 60_000;
    const firma = await hmacHex(env("APPLE_WALLET_AUTH_SECRET"), `pase:${c.token}:${exp}`);
    return json({ url: `${cfg().webServiceURL}?accion=pase&token=${c.token}&exp=${exp}&firma=${firma}` });
  }
  if (a === "actualizar") {
    if (!env("SYNC_KEY") || req.headers.get("x-sync-key") !== env("SYNC_KEY")) return vacio(401);
    const filtro = b.token ?? url.searchParams.get("token");
    const idUno = filtro ? (await rows(`tarj_clientas?select=id&token=eq.${enc(String(filtro))}`))[0]?.id : null;
    const regs = await rows(`tarj_wallet_apple_registros?select=clienta_id,push_token${idUno ? `&clienta_id=eq.${idUno}` : ""}&limit=2000`);
    const porClienta = new Map<string, string[]>(); for (const r of regs) porClienta.set(r.clienta_id, [...(porClienta.get(r.clienta_id) ?? []), r.push_token]);
    let cambiados = 0, avisos = 0, errores = 0;
    for (const [id, tokens] of [...porClienta].slice(0, 150)) {
      try {
        const c = (await rows(`tarj_clientas?select=id,nombre,sucursal,token,publicada&id=eq.${id}`))[0]; if (!c) continue;
        const p = await pase(c);
        if (p.cambio) { cambiados++; for (const t of tokens) if (await empujar(t)) avisos++; }
      } catch (e) { errores++; console.error(String(e).slice(0, 300)); }
    }
    return json({ ok: true, clientas: porClienta.size, cambiados, avisos, errores });
  }
  return falla("Acción no válida.");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const url = new URL(req.url);
    const m = url.pathname.match(/\/v1\/(.*)$/);
    if (m) return await servicioApple(req, m[1].split("/").map(decodeURIComponent));
    const b = req.method === "POST" ? await req.json().catch(() => ({})) : {};
    return await accion(req, url, b);
  } catch (e) {
    if (e instanceof Falla) return json({ error: e.message }, e.status);
    console.error(e); return json({ error: "No pudimos completar la solicitud. Intenta de nuevo." }, 500);
  }
});
