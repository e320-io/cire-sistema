// Buzón de errores y sugerencias sobre Carla (el bot de WhatsApp en HighLevel). La página es public/reporte-carla.html.
// Busca el contacto por celular, deja una nota y pone la etiqueta error_carla. No manda mensajes ni crea contactos.
//
// Deploy: supabase functions deploy reporte-carla --no-verify-jwt
// Secretos: GHL_TOKEN (el mismo de agenda-publica) y REPORTE_CARLA_CLAVE (va en el link del equipo, después de #k=).

const API = "https://services.leadconnectorhq.com";
const LOCATION = "653IFf8th0nUwFfwg4Qf"; // sub-cuenta Cire Depilación
const ETIQUETA = "error_carla";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const env = (k: string) => Deno.env.get(k) ?? "";
const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" } });
const texto = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

function igual(a: string, b: string) { // compara sin revelar en qué letra difieren
  if (!b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

function tel10(v: unknown) {
  const t = texto(v, 30).replace(/\D/g, "");
  if (t.length === 13 && t.startsWith("521")) return t.slice(3);
  if (t.length === 12 && t.startsWith("52")) return t.slice(2);
  return t.length === 10 ? t : "";
}

async function ghl(method: string, path: string, body?: unknown): Promise<Record<string, unknown>> {
  const r = await fetch(API + path, {
    method,
    headers: { Authorization: `Bearer ${env("GHL_TOKEN")}`, Version: "v3", Accept: "application/json", "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const t = await r.text();
  if (!r.ok) throw new Error(`GHL ${method} ${path.split("?")[0]} ${r.status}: ${t.slice(0, 200)}`);
  return t ? JSON.parse(t) : {};
}

/** WhatsApp guarda los celulares de México como +521…; los formularios como +52…. */
async function buscarContacto(tel: string): Promise<string | null> {
  for (const number of [`+521${tel}`, `+52${tel}`]) {
    const j = await ghl("GET", `/contacts/search/duplicate?${new URLSearchParams({ locationId: LOCATION, number })}`);
    if (j.contact) return (j.contact as { id: string }).id;
  }
  return null;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return json({ error: "Método no permitido." }, 405);
  let b: Record<string, unknown>;
  try { b = Object(await req.json()); } catch { return json({ error: "Reporte inválido." }, 400); }
  if (!igual(texto(b.clave, 200), env("REPORTE_CARLA_CLAVE"))) return json({ error: "Este link no es válido. Pide el link correcto." }, 403);

  const tel = tel10(b.tel), que = texto(b.que, 2000), mejor = texto(b.mejor, 2000), quien = texto(b.quien, 60);
  const tipo = b.tipo === "Sugerencia" ? "Sugerencia" : "Error";
  if (!tel) return json({ error: "Revisa el celular: deben ser 10 dígitos." }, 400);
  if (!que) return json({ error: "Escribe qué pasó." }, 400);
  if (!quien) return json({ error: "Escribe tu nombre." }, 400);

  try {
    const id = await buscarContacto(tel);
    if (!id) return json({ error: "No encontramos ese celular en GHL. Revisa el número." }, 404);
    await ghl("POST", `/contacts/${id}/notes`, {
      body: `🤖 Reporte de Carla: ${tipo}\nQué pasó: ${que}\nQué debió hacer: ${mejor || "(sin respuesta)"}\nReporta: ${quien}`,
    });
    await ghl("POST", `/contacts/${id}/tags`, { tags: [ETIQUETA] });
    return json({ ok: true });
  } catch (e) {
    console.error(`Reporte de Carla sin guardar (…${tel.slice(-4)}):`, (e as Error).message);
    return json({ error: "No se pudo guardar. Intenta otra vez en un minuto." }, 502);
  }
});
