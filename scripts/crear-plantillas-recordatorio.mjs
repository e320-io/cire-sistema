// Crea en Meta las 2 plantillas del recordatorio de cita (UTILITY, es_MX). NO se corre sola: requiere autorización de Fer.
// Uso: WA_TOKEN=... node scripts/crear-plantillas-recordatorio.mjs [--crear]   (sin --crear solo muestra lo que mandaría)
// WABA "Cire Depilación": 1292123859733216. Los textos viven en supabase/functions/_shared/recordatorio.ts (si se cambian, plantilla nueva).
const WABA = "1292123859733216";
const crear = process.argv.includes("--crear");
const src = await (await import("node:fs/promises")).readFile(new URL("../supabase/functions/_shared/recordatorio.ts", import.meta.url), "utf8");
const grab = (nombre) => { const m = src.match(new RegExp(`${nombre}: PlantillaRec = \\{[\\s\\S]*?\\n\\};`)); return eval("(" + m[0].replace(/^[^=]*=\s*/, "").replace(/;$/, "") + ")"); };
const plantillas = [grab("PLANTILLA_RECORDATORIO"), grab("PLANTILLA_AVISO_RESPUESTA")];
for (const p of plantillas) {
  const body = { name: p.name, language: "es_MX", category: "UTILITY", components: [
    { type: "BODY", text: p.body, example: { body_text: [p.ejemplo] } },
    ...(p.botones ? [{ type: "BUTTONS", buttons: p.botones.map((t) => ({ type: "QUICK_REPLY", text: t })) }] : []),
  ] };
  if (!crear) { console.log(JSON.stringify(body, null, 2)); continue; }
  const r = await fetch(`https://graph.facebook.com/v21.0/${WABA}/message_templates`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.WA_TOKEN}` }, body: JSON.stringify(body) });
  console.log(p.name, r.status, await r.text());
}
