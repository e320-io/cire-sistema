import { test } from "node:test";
import assert from "node:assert/strict";
import { limpiarPaginacion, validarBot, validarIA, validarMeta } from "../supabase/functions/_shared/puente-reglas.js";

test("meta: solo insights de graph.facebook.com y sin token ajeno", () => {
  assert.equal(validarMeta("https://graph.facebook.com/v19.0/act_12/insights?limit=1&access_token=x")?.toString(), "https://graph.facebook.com/v19.0/act_12/insights?limit=1");
  assert.ok(validarMeta("https://graph.facebook.com/v19.0/12/insights"));
  for (const r of ["https://malo.com/v19.0/act_1/insights", "//malo.com/v19.0/act_1/insights", "https://graph.facebook.com/v19.0/me/accounts", "https://graph.facebook.com/v19.0/act_1/insights/../campaigns", ""]) assert.equal(validarMeta(r), null, r);
});
test("meta: la siguiente página no trae el token", () => {
  const t = limpiarPaginacion(JSON.stringify({ data: [1], paging: { next: "https://graph.facebook.com/v19.0/act_1/insights?access_token=SECRETO&after=a" } }));
  assert.ok(!t.includes("SECRETO")); assert.ok(t.includes("after=a"));
});
test("bot: lee tablas de la lista y edita de una en una", () => {
  assert.ok(validarBot({ metodo: "GET", ruta: "/rest/v1/leads?select=id" }));
  assert.ok(validarBot({ metodo: "PATCH", ruta: "/rest/v1/leads?id=eq.ab-1", cuerpo: "{}" }));
  for (const p of [["GET", "/rest/v1/otra"], ["GET", "/auth/v1/admin/users"], ["DELETE", "/rest/v1/leads?id=eq.1"], ["POST", "/rest/v1/leads"], ["PATCH", "/rest/v1/leads"], ["PATCH", "/rest/v1/leads?id=neq.1"], ["PATCH", "/rest/v1/messages?id=eq.1"], ["GET", "https://malo.com/rest/v1/leads"]]) assert.equal(validarBot({ metodo: p[0], ruta: p[1] }), null, p.join(" "));
  assert.deepEqual(validarBot({ metodo: "GET", ruta: "/rest/v1/leads", cabeceras: { apikey: "x", Authorization: "y", Accept: "z" } })?.cabeceras, { accept: "z" });
});
test("ia: modelo de la lista y tope de respuesta", () => {
  assert.equal(validarIA({ model: "otro", messages: [{}] }), null);
  assert.equal(validarIA({ model: "claude-haiku-4-5-20251001", max_tokens: 99999, messages: [{}], tools: [] })?.max_tokens, 1000);
});
