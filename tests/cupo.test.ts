// Regla de cupo por cabinas (Coapa: 2 citas a la vez, nunca 2 de láser). Correr: npm test
import test from "node:test";
import assert from "node:assert/strict";
import { cabe, eventoOcupa, ocupadosDe, servicioOcupa, type EventoCupo } from "../supabase/functions/_shared/cupo.ts";

const h = (x: string) => Date.parse(`2027-02-02T${x}:00-06:00`);
const ev = (a: string, b: string, summary: string, description = "", servicio_id = ""): EventoCupo => ({
  summary, description, start: { dateTime: `2027-02-02T${a}:00-06:00` }, end: { dateTime: `2027-02-02T${b}:00-06:00` },
  ...(servicio_id ? { extendedProperties: { private: { servicio_id } } } : {}),
});
const rango = (e: EventoCupo): [number, number] => [Date.parse(e.start.dateTime!), Date.parse(e.end.dateTime!)];
const COAPA = { capacidad: 1, cabinas_extra: 1 }, OTRA = { capacidad: 1, cabinas_extra: 0 };
const va = (cfg: typeof COAPA, evs: EventoCupo[], a: string, b: string, o: "laser" | "otro") => cabe(cfg, ocupadosDe(cfg, evs, rango), h(a), h(b), o);
const T = "Ana Prueba 5500000000";
const facial = ev("11:00", "12:00", T, "Tx facial"), laser = ev("11:00", "12:00", T, "BIKINI SESION 3"), comida = ev("11:00", "12:00", "🍽️Comida");

test("qué ocupa cada evento", () => {
  for (const d of ["Tx facial", "Moldeo corporal", "drenaje linfático", "3era despigmentante", "lipo laser y moldeo", "HIFU: LOCALIZADO EN PAPADA.", "Valoración"]) assert.equal(eventoOcupa(ev("11:00", "12:00", T, d)), "otro", d);
  for (const d of ["BIKINI SESION 3", "Coapa Bikini Brazilian Mujer (8 ses) $3,500 Pendiente Anticipo", "4ta ses combo bikini", "7ma de axilas (se agendará su próxima sesión despigmentante)", "Valoración + Axilas", ""]) assert.equal(eventoOcupa(ev("11:00", "12:00", T, d)), "laser", d);
  assert.equal(eventoOcupa(ev("11:00", "12:00", T, "Coapa Valoración", "valoracion")), "otro");
  assert.equal(eventoOcupa(ev("11:00", "12:00", T, "Coapa Valoración + Axilas Mujer", "valoracion")), "laser");
  for (const t of ["🍽️Comida", "REFRIGERIO", "Capacitación curso peelings", "Bloquear consulta", "pendiente"]) assert.equal(eventoOcupa(ev("11:00", "12:00", t)), "cierra", t);
  assert.equal(eventoOcupa({ summary: "Facial", start: { date: "2027-02-02" }, end: { date: "2027-02-03" } }), "cierra");
  assert.equal(servicioOcupa("Combo Bikini"), "laser"); assert.equal(servicioOcupa("Skin Reset"), "otro");
});
test("Coapa: láser junto a otro servicio sí, dos de láser no", () => {
  assert.equal(va(COAPA, [facial], "11:00", "12:00", "laser"), true);
  assert.equal(va(COAPA, [laser], "11:00", "12:00", "otro"), true);
  assert.equal(va(COAPA, [laser], "11:30", "12:30", "laser"), false);
  assert.equal(va(COAPA, [facial, laser], "11:00", "12:00", "otro"), false);
  assert.equal(va(COAPA, [facial, facial], "11:00", "12:00", "laser"), false);
  assert.equal(va(COAPA, [comida], "11:00", "12:00", "laser"), false);
});
test("Coapa: dos faciales seguidos usan una sola cabina", () => {
  assert.equal(va(COAPA, [facial, ev("12:00", "13:00", T, "Moldeo")], "11:30", "12:30", "laser"), true);
});
test("sin cabinas_extra todo sigue igual", () => {
  assert.equal(va(OTRA, [facial], "11:00", "12:00", "laser"), false);
  assert.equal(va(OTRA, [facial], "12:00", "13:00", "laser"), true);
  assert.equal(cabe({ capacidad: 2 }, ocupadosDe({ capacidad: 2 }, [laser], rango), h("11:00"), h("12:00"), "laser"), true);
});
