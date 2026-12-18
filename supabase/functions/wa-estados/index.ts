// Supabase Edge Function: wa-estados
// Webhook de Meta (override del WABA "Cire Depilación") que guarda los estados de entrega de cada mensaje en wa_estados.
// Protegido con un token en la URL (?k=WA_ESTADOS_KEY), porque Meta no manda nuestros headers.
// Meta verifica el endpoint con GET ?hub.mode=subscribe&hub.verify_token=...&hub.challenge=...

import { manejarMensajes } from "../_shared/recordatorio.ts";

const env = (k: string) => Deno.env.get(k) ?? "";

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const clave = env("WA_ESTADOS_KEY");
  if (!clave || url.searchParams.get("k") !== clave) return new Response("No autorizado", { status: 401 });

  if (req.method === "GET") {
    if (url.searchParams.get("hub.verify_token") === clave) return new Response(url.searchParams.get("hub.challenge") ?? "", { status: 200 });
    return new Response("Token inválido", { status: 403 });
  }

  try {
    const body = await req.json();
    const filas: Record<string, unknown>[] = [];
    for (const entry of body.entry ?? []) for (const ch of entry.changes ?? []) {
      await manejarMensajes(ch.value); // botones del recordatorio de cita (Confirmo / Quiero reagendar)
      for (const s of ch.value?.statuses ?? []) {
        const err = s.errors?.[0];
        filas.push({
          wamid: s.id, estado: s.status, tel: s.recipient_id ?? null,
          error_code: err?.code ?? null, error_msg: err ? `${err.title ?? ""} ${err.message ?? ""} ${err.error_data?.details ?? ""}`.trim().slice(0, 500) : null,
          categoria: s.pricing?.category ?? null,
          meta_ts: s.timestamp ? new Date(Number(s.timestamp) * 1000).toISOString() : null,
        });
      }
    }
    if (filas.length) {
      const r = await fetch(`${env("SUPABASE_URL")}/rest/v1/wa_estados`, {
        method: "POST",
        headers: { apikey: env("SUPABASE_SERVICE_ROLE_KEY"), Authorization: `Bearer ${env("SUPABASE_SERVICE_ROLE_KEY")}`, "Content-Type": "application/json" },
        body: JSON.stringify(filas),
      });
      if (!r.ok) console.error("wa_estados insert", r.status, await r.text());
    }
  } catch (e) { console.error("wa-estados", e); }
  return new Response("ok", { status: 200 }); // siempre 200 para que Meta no reintente en bucle
});
