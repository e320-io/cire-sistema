import { createClient } from "@supabase/supabase-js";
import { SUPABASE_URL, SUPABASE_KEY } from "./supabase.js";

// Llamadas a la edge function `puente`: las claves de Claude, Meta y la base del bot viven en el servidor, nunca aquí.
let cred = null;
export const setCredencialesPuente = (usuario, hash) => { cred = usuario && hash ? { usuario, hash } : null; };

const llamar = (accion, datos) =>
  fetch(`${SUPABASE_URL}/functions/v1/puente`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` },
    body: JSON.stringify({ ...datos, accion, ...(cred || {}) }),
  });

/** Igual que fetch a /v1/messages de Claude: devuelve la Response. */
export const pedirIA = (cuerpo) => llamar("ia", { cuerpo });
/** Igual que fetch a graph.facebook.com, sin token: devuelve la Response. */
export const pedirMeta = (url) => llamar("meta", { ruta: String(url) });

/** Cliente de la base del bot: misma API de supabase-js, pero cada petición pasa por el puente. */
export const botSB = createClient("https://bot.invalid", "sin-clave", {
  auth: { persistSession: false, autoRefreshToken: false },
  global: {
    fetch: (url, init = {}) => {
      const u = new URL(String(url));
      return llamar("bot", {
        metodo: init.method || "GET", ruta: u.pathname + u.search,
        cabeceras: Object.fromEntries(new Headers(init.headers)), cuerpo: init.body ?? null,
      });
    },
  },
});
