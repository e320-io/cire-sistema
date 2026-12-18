import { SUPABASE_URL, SUPABASE_KEY } from "./supabase";
import { getCredLealtad } from "./lealtad.js";

// Llamadas a la edge function `tarjetas` (tarjeta de la clienta, vista previa, feedback y lista de Hoy).
export const apiTarjetas = (accion, datos = {}, opts = {}) => llamarFuncion("tarjetas", accion, datos, opts);
// Pase de Google Wallet (función wallet-google): devuelve { url } para "Agregar a Google Wallet"
export const apiWalletGoogle = (accion, datos = {}, opts = {}) => llamarFuncion("wallet-google", accion, datos, opts);
// Pase de Apple Wallet (función wallet-apple, se despliega sin verificación de JWT porque Wallet la llama directo)
export const apiWalletApple = (accion, datos = {}, opts = {}) => llamarFuncion("wallet-apple", accion, datos, opts);
export const urlPaseApple = (token) => `${SUPABASE_URL}/functions/v1/wallet-apple?accion=pase&token=${token}`;
const llamarFuncion = async (fn, accion, datos = {}, { recepcion = false } = {}) => {
  const cred = recepcion ? getCredLealtad() : null;
  if (recepcion && !cred) throw new Error("Vuelve a entrar al sistema para continuar.");
  const r = await fetch(`${SUPABASE_URL}/functions/v1/${fn}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` },
    body: JSON.stringify({ accion, ...(cred ?? {}), ...datos }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "No pudimos completar la solicitud. Intenta de nuevo.");
  return j;
};
