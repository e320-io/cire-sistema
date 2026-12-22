import { createClient } from "@supabase/supabase-js";

export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
export const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_KEY;
// Cuenta principal: VITE_META_ACCOUNT, o la primera de VITE_META_ACCOUNTS ("id:Nombre,id:Nombre") si falta.
export const META_ACCOUNT = import.meta.env.VITE_META_ACCOUNT
  || (import.meta.env.VITE_META_ACCOUNTS || "").split(",")[0].split(":")[0].trim().replace(/^act_/, "")
  || undefined;
export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

export const BOT_API_URL = "https://whatsapp-lead-bot-three.vercel.app";
// Claves privadas (Claude, Meta, base del bot): en el servidor, ver lib/puente.js. Todo lo que empieza con VITE_ es público.
