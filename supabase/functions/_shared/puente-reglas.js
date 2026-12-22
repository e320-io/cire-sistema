// Qué deja pasar la función `puente`. Aparte para poder probarlo con node.
const MODELOS = ["claude-haiku-4-5-20251001"];
export function validarIA(c) {
  if (!c || !MODELOS.includes(c.model) || !Array.isArray(c.messages) || !c.messages.length) return null;
  return {
    model: c.model,
    max_tokens: Math.min(Math.max(Number(c.max_tokens) || 500, 1), 1000),
    messages: c.messages,
    ...(typeof c.system === "string" ? { system: c.system } : {}),
  };
}

/** Solo lectura de /insights de una cuenta (act_123) o un conjunto (123). Devuelve la URL sin token, o null. */
export function validarMeta(ruta) {
  let u;
  try { u = new URL(String(ruta ?? ""), "https://graph.facebook.com"); } catch { return null; }
  if (u.origin !== "https://graph.facebook.com" || !/^\/v\d+\.\d+\/(act_)?\d+\/insights$/.test(u.pathname)) return null;
  u.searchParams.delete("access_token");
  return u;
}

/** Meta repite el token en los enlaces de "siguiente página": se quita antes de contestar al navegador. */
export function limpiarPaginacion(texto) {
  let j;
  try { j = JSON.parse(texto); } catch { return JSON.stringify({ error: { message: "Respuesta no válida de Meta." } }); }
  for (const k of ["next", "previous"]) {
    if (j?.paging?.[k]) { const u = new URL(j.paging[k]); u.searchParams.delete("access_token"); j.paging[k] = u.toString(); }
  }
  return JSON.stringify(j);
}

const LEER = ["branches", "leads", "conversations", "messages", "pending_appointments"];
const EDITAR = ["leads", "conversations", "pending_appointments"];
const CABECERAS = ["accept", "prefer", "content-type", "accept-profile", "content-profile", "range", "range-unit"];
export function validarBot({ metodo, ruta, cabeceras, cuerpo }) {
  let u;
  try { u = new URL(String(ruta ?? ""), "https://bot.invalid"); } catch { return null; }
  const m = u.pathname.match(/^\/rest\/v1\/([a-z_]+)$/);
  if (u.origin !== "https://bot.invalid" || !m) return null;
  if (metodo === "PATCH") {
    // Siempre un solo registro, por id
    const ids = u.searchParams.getAll("id");
    if (!EDITAR.includes(m[1]) || ids.length !== 1 || !/^eq\.[\w-]+$/.test(ids[0])) return null;
  } else if (metodo !== "GET" || !LEER.includes(m[1])) return null;
  const h = {};
  for (const [k, v] of Object.entries(cabeceras ?? {})) if (CABECERAS.includes(k.toLowerCase())) h[k.toLowerCase()] = String(v);
  return { metodo, ruta: u.pathname + u.search, cabeceras: h, cuerpo: metodo === "PATCH" ? String(cuerpo ?? "") : undefined };
}
