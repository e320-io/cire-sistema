// @ts-nocheck
// Motor de tarjetas de lealtad: de eventos de Google Calendar a paquetes por clienta (con confianza y grupo estricto).
// Portado SIN CAMBIOS DE LÓGICA del prototipo validado por Fer (tandas y controles, nov-2026). Funciones puras: sin red ni archivos.
// Las reglas del negocio están documentadas en docs/calendario-clasificador.md y en la memoria del proyecto.
import { clasificar as clasificarBase, UP } from "./calendario-clasificador.ts";
const cacheClas = new WeakMap(); // el mismo evento se clasifica ~7 veces: se guarda el resultado (la función tiene límite de CPU)
const cambioPaq = (e) => { // "Cambió el rostro a combo axilas": el pago es del paquete nuevo, no del que decía el título
  const m = /CAMBI[OÓ]\s+(?:EL\s+|LA\s+)?[A-ZÁÉÍÓÚ]+\s+A\s+((?:COMBO\s+)+[A-ZÁÉÍÓÚ]+)/i.exec(e.d || ""); if (!m) return e;
  const zona = m[1].replace(/(?:COMBO\s+)+/i, "COMBO "); const l = e.d.split("\n"); const l0 = l[0].replace(/^.*?(?=\s+pago\b)/i, zona);
  return l0 === l[0] ? e : { ...e, d: [l0, ...l.slice(1)].join("\n") };
};
const clasificar = (e) => { let r = cacheClas.get(e); if (!r) { r = clasificarBase(cambioPaq(e)); cacheClas.set(e, r); } return r; };
const DIA = 864e5;
let ENLACE_ESTRICTO = false;
const Enlace = (() => {
const limpia = (n) => UP(String(n ?? "").replace(/\p{Extended_Pictographic}[\u{FE0F}\u{200D}]*/gu, "").replace(/\(.*?\)/g, " ").replace(/^\s*\d{1,2}\s?(TA|RA|DA|VA|MA|ER|A|O|°)?(?=\p{L})/iu, "")).replace(/[^A-Z ]/g, " ").replace(/\s+/g, " ").trim();
const STOP = new Set(["DE", "LA", "DEL", "LOS", "LAS", "Y", "SIN", "CON", "MA", "MARIA"].filter((x) => x !== "MARIA"));
const toks = (n) => limpia(n).split(" ").filter((w) => w.length > 1 && !STOP.has(w));
const lev = (a, b) => { if (Math.abs(a.length - b.length) > 1) return 9; const m = a.length, n = b.length, d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]); for (let j = 1; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[m][n]; };
const tel10 = (t) => { const d = String(t ?? "").replace(/\D/g, ""); return d.length >= 10 ? d.slice(-10) : ""; };
const GEN = new Set(["COMBO", "COMPLETO", "COMPLETA", "COMPLETAS", "MEDIO", "MEDIA", "MEDIAS", "Y", "BASICO", "SEXY", "FRENCH"]);
const zt = (z) => new Set(UP(z).split(/[^A-Z]+/).filter((w) => w.length > 2 && !GEN.has(w)));

function armarPool(ev, sis, paq) { // ev: [{e,i,r}] eventos clasificados · sis: clientas del sistema (de la sucursal) · paq: paquetes del sistema (de la sucursal)
  const paqPorId = new Map(); for (const p of paq) paqPorId.set(p.clienta_id, [...(paqPorId.get(p.clienta_id) ?? []), p]);
  const pool = new Map(); const get = (t) => { let c = pool.get(t); if (!c) pool.set(t, (c = { tel: t, evs: [], sisNames: [], sisZonas: new Set() })); return c; };
  for (const x of ev) if (x.r.tel) { const nT = toks(x.r.nombre); get(x.r.tel).evs.push({ i: x.i, fecha: x.e.ini.slice(0, 10), toks: nT, zonas: x.r.sesiones.map((s) => s.zona), ns: x.r.sesiones.map((s) => s.n).filter((n) => n != null) }); }
  for (const c of sis) { if (!tel10(c.telefono)) continue; const g = get(tel10(c.telefono)); g.sisNames.push(toks(c.nombre)); for (const p of paqPorId.get(c.id) ?? []) zt(p.servicio).forEach((w) => g.sisZonas.add(w)); }
  const vocab = new Map(); for (const c of pool.values()) { const all = new Set([...c.evs.flatMap((e) => e.toks), ...c.sisNames.flat()]); for (const t of all) { if (!vocab.has(t)) vocab.set(t, new Set()); vocab.get(t).add(c.tel); } }
  return { ev, pool, vocab };
}
const cacheExp = new WeakMap();
const expand = (t, vocab) => { let m = cacheExp.get(vocab); if (!m) cacheExp.set(vocab, (m = new Map())); const k = t; if (m.has(k)) return m.get(k); const r = []; for (const v of vocab.keys()) { if (v === t) r.push([v, 1]); else if (t.length >= 5 && lev(t, v) <= 1) r.push([v, 0.85]); else if (t.length >= 4 && v.startsWith(t)) r.push([v, 0.8]); } m.set(k, r); return r; };

// Devuelve candidatos ordenados {tel, score, nombre, ctx}. excluirEv: índice del evento a ignorar (validación).
function resolver({ vocab, pool }, nombre, fecha, zonas, ns, excluirEv = -1) {
  const T = toks(nombre); if (!T.length) return [];
  const cand = new Map();
  for (const t of T) for (const [v, w] of expand(t, vocab)) for (const tel of vocab.get(v)) { const c = cand.get(tel) ?? { hit: new Map() }; cand.set(tel, c); c.hit.set(t, Math.max(c.hit.get(t) ?? 0, w)); }
  const zE = new Set(zonas.flatMap((z) => [...zt(z)]));
  const out = [];
  for (const [tel, c] of cand) {
    const P = pool.get(tel); const evs = P.evs.filter((e) => e.i !== excluirEv);
    // el candidato debe seguir existiendo sin el evento excluido
    if (!evs.length && !P.sisNames.length) continue;
    // ¿los tokens que coincidieron siguen respaldados sin el evento excluido?
    const aval = new Set([...evs.flatMap((e) => e.toks), ...P.sisNames.flat()]);
    let suma = 0, cubiertos = 0; for (const t of T) { const w = [...expand(t, vocab)].filter(([v]) => aval.has(v)).map(([, w]) => w); if (w.length) { cubiertos++; suma += Math.max(...w); } }
    if (!cubiertos) continue;
    const cobertura = cubiertos / T.length; let name = 0;
    if (T.length >= 2) name = cobertura === 1 ? (suma / T.length >= 0.99 ? 1 : 0.85) : cubiertos >= 2 && cobertura >= 0.66 ? 0.7 : 0; else name = suma >= 1 ? 0.5 : 0.35;
    // Metepec: si el evento trae un apellido que la candidata no tiene Y la candidata trae otros que el evento no (Valeria Rodríguez Alonso ≠ Valeria Monserrat Rodríguez Solis) no se liga
    if (ENLACE_ESTRICTO && name === 0.7) { const cub = new Set(); for (const t of T) for (const [v] of expand(t, vocab)) cub.add(v); const extras = [...aval].filter((v) => !cub.has(v)); const ajeno = T.some((t) => ![...expand(t, vocab)].some(([v]) => aval.has(v)) && !extras.some((v) => lev(t, v) <= 2)); if (extras.length > 0 && ajeno) name = 0; }
    if (!name) continue;
    let ctx = 0; const previos = evs.filter((e) => e.fecha <= fecha).map((e) => e.fecha).sort();
    if (previos.length) { const dias = (Date.parse(fecha) - Date.parse(previos.at(-1))) / 864e5; if (dias <= 200) ctx += 0.25; if (dias <= 60) ctx += 0.1; }
    const zC = new Set([...evs.flatMap((e) => e.zonas.flatMap((z) => [...zt(z)])), ...P.sisZonas]); if ([...zE].some((w) => zC.has(w))) ctx += 0.3;
    if (ns.length) { const prev = Math.max(0, ...evs.filter((e) => e.fecha < fecha).flatMap((e) => e.ns)); const n = Math.max(...ns); if (prev && n === prev + 1) ctx += 0.3; else if (prev && n > prev && n <= prev + 2) ctx += 0.15; }
    out.push({ tel, score: +(name + ctx).toFixed(2), name, ctx: +ctx.toFixed(2) });
  }
  return out.sort((a, b) => b.score - a.score);
}
function decidir(c) { // A = automática, B = probable, C = sin resolver
  if (!c.length) return { tier: "C", tel: null }; const [a, b] = c;
  if (a.score >= 1.15 && (!b || a.score - b.score >= 0.35)) return { tier: "A", tel: a.tel };
  if (a.score >= 0.85 && (!b || a.score - b.score >= 0.2)) return { tier: "B", tel: a.tel };
  return { tier: "C", tel: null };
}

return { armarPool, resolver, decidir, toks };
})();

// Clientas con citas RECIENTES sin ligar cuyo mejor candidato se les parece (≥0.85): su tarjeta puede estar incompleta -> no es del grupo estricto.
// ---- Reglas de captura SOLO de Metepec (revisión con recepción, dic-2026) ----
// 1) una VALORACIÓN no es sesión ni paquete; 2) "1 DE 12 SESIONES" es la sesión 1 de 12; 3) "DESPIGMENTANTE 3 SESIONES Y 8 DE LÁSER AXILAS" (descripción de la compra, antes de la línea de sesión) no es una sesión;
// 4) lo que va después de PAGO / COMPRO / ANTICIPO en la misma línea que una sesión es nota de cobro, no sesiones.
const MZ = "[A-ZÁÉÍÓÚÑ]+";
function limpiarMetepec(e) {
  let d = String(e.d ?? "");
  if (/VALORAC/i.test(d) && !/SESI[OÓ]N\s*\d/i.test(d)) return null;
  // Borradores: los sábados después de las 4 pm y cualquier día después de las 8 pm son citas que no se hicieron / no contestaron y se dejan ahí "por si se reactivan".
  // Solo se descartan las que no tienen ✅ y no son una sesión ya numerada (salvo 🧊 / "aún no da anticipo").
  if (/T\d\d:/.test(String(e.ini))) { const h = +String(e.ini).slice(11, 13), sab = new Date(String(e.ini).slice(0, 10) + "T12:00:00Z").getUTCDay() === 6;
    if ((h >= 20 || (sab && h >= 16)) && !/✅/.test(e.t) && (!/SESI[OÓ]N\s*\d/i.test(d) || /🧊|A[UÚ]N NO DA ANTICIPO/i.test(e.t + " " + d))) return null; }
  d = d.replace(/(\d{1,2})\s+DE\s+(\d{1,2})\s+SESIONES/gi, "SESION $1 DE $2");
  d = d.replace(new RegExp(MZ + "\\s+\\d{1,2}\\s+SESIONES(?:\\s+Y\\s+\\d{1,2}\\s+DE\\s+L[AÁ]SER\\s+" + MZ + ")?\\s+(?=" + MZ + "\\s+SESI[OÓ]N\\s*\\d)", "gi"), "");
  d = d.replace(/(SESI[OÓ]N\s*\d+(?:\s*DE\s*\d+)?[^\n]*?)(?:\s+\b(?:PAGO|ANTICIPO)|[ \t]+\bCOMPRO(?!\s+MANTENIMIENTO))\b[^\n]*/gi, "$1");
  return d === e.d ? e : { ...e, d };
}
export function armarTarjetas({ sucursal, eventos, tickets = [], clientasSis = [], paquetesSis = [], ahoraMs, hoy }) {
  const ahora = ahoraMs ?? Date.now();
  const MET = sucursal === "Metepec", VAL = sucursal === "Valle", ORI = sucursal === "Oriente" || VAL, COA = sucursal === "Coapa", POL = sucursal === "Polanco" || ORI || COA; let valoraciones = 0; // Oriente usa las reglas de Polanco + las suyas
  // Polanco: una VALORACIÓN no es sesión ni paquete (evento amarillo o no: si no compró, no hay paquete).
  if (POL) { const n0 = eventos.length; eventos = eventos.filter((e) => !(/VALORAC/i.test(String(e.d ?? "") + " " + String(e.t ?? "")) && !/SESI[OÓ]N|\bSES\b/i.test(String(e.d ?? "")) && !(VAL && /\b\d{1,2}\s?(?:°|º|ª|ER|DO|RA|TA|VA|MA)(?![A-Za-z])/i.test(String(e.d ?? "") + " " + String(e.t ?? "")) && !/^\s*[^\n]*VALORACI[OÓ]N[^\n]*\n/i.test(String(e.d ?? "").split("\n").slice(0, 1).join("\n") + "\n") ))); valoraciones = n0 - eventos.length;
    // "5ta sesion de french y 1ra de axilas" (french = french bikini) y "Última de french bikini y 4 de axilas" (4 = 4ta)
    if (VAL) eventos = eventos.map((e) => { const d = String(e.d ?? "").replace(/(\d\s?[°ºª])\s?(BB|BF|SB)\b/gi, "$1 $2").replace(/\bMR\b/g, "MEDIO ROSTRO").replace(/\bA(?:D|B)OMEN\b/gi, "ABDOMEN").replace(/ABIERATA/gi, "ABIERTA"); return d === e.d ? e : { ...e, d }; });
    eventos = eventos.map((e) => { const d = String(e.d ?? "").replace(/\bde\s+french\s+y\b/gi, "de french bikini y").replace(/\by\s+(\d{1,2})\s+de\s+/gi, "y $1ta de "); return d === e.d ? e : { ...e, d }; }); }
  ENLACE_ESTRICTO = MET; let ajenos = 0;
  if (MET) { const n0 = eventos.length; const crudos = eventos; eventos = eventos.map(limpiarMetepec).filter(Boolean); valoraciones = n0 - eventos.length;
    // Un pago (sin sesión) cuyo # de recibo aparece en las citas de OTRA persona lo hizo otra: la mamá/hija paga y la sesión es de la otra (caso Grisell / Mariana Becerra).
    const tel10m = (t) => { const d = String(t ?? "").replace(/\D/g, ""); return d.length >= 10 ? d.slice(-10) : ""; }; const rec = (d) => [...String(d).matchAll(/RECIBO\s*(?:#|N[OUÚ]\.?)?\s*(\d{3,5})/gi)].map((m) => m[1]);
    const duenos = new Map(); for (const e of crudos) if (/SESI[OÓ]N\s*\d/i.test(e.d)) for (const r of rec(e.d)) duenos.set(r, new Set([...(duenos.get(r) ?? []), tel10m(e.t)]));
    const n1 = eventos.length; eventos = eventos.filter((e) => { if (/SESI[OÓ]N\s*\d/i.test(e.d)) return true; const rs = rec(e.d), t = tel10m(e.t); return !(rs.length && t && rs.every((r) => duenos.get(r)?.size && ![...duenos.get(r)].includes(t))); }); ajenos = n1 - eventos.length; }
  const HOY = hoy ?? new Date(ahora).toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });
  // ---- 1) enlace por nombre de las citas sin celular ----
  const evC = eventos.map((e, i) => ({ e, i, r: clasificar(e) }));
  const POOL = Enlace.armarPool(evC, clientasSis.filter((c) => c.sucursal_nombre === sucursal), paquetesSis.filter((p) => p.sucursal_nombre === sucursal));
  const nomsTel = new Map(); if (POL) for (const e of eventos) { const r = clasificar(e); const f = r.tel && r.nombre ? r.nombre.toUpperCase().replace(/[^A-ZÁÉÍÓÚÑ ]/g, " ").trim().split(/\s+/)[0] : ""; if (f) { if (!nomsTel.has(r.tel)) nomsTel.set(r.tel, new Set()); nomsTel.get(r.tel).add(f); } } // celulares usados por más de un nombre (amiga que agenda con el de otra)
  const linkDe = new Map(); const sospechosas = new Set(); const corte120 = new Date(ahora - 120 * DIA).toISOString().slice(0, 10);
  for (const { e, i, r } of evC) { if (r.categoria !== "cita_sin_celular") continue;
    const c = Enlace.resolver(POOL, r.nombre, e.ini.slice(0, 10), r.sesiones.map((x) => x.zona), r.sesiones.map((x) => x.n).filter((n) => n != null));
    const d = Enlace.decidir(c); linkDe.set(e.id, { id: e.id, tier: d.tier, tel: d.tel });
    if (d.tier === "C" && e.ini.slice(0, 10) >= corte120 && c[0] && c[0].score >= 0.85) sospechosas.add(c[0].tel); }
  // ---- 2) paquetes ----
const MOD = new Set(["MEDIA", "MEDIO", "MEDIAS", "COMPLETO", "COMPLETA", "COMPLETAS", "BAJA", "ALTA", "SUPERIOR", "INFERIOR", "Y", "DE", "SIN", "ZONA", "ZONAS", "CON", "DIODO", "LASER", "MANTENIMIENTO"]);
const COMBOS = { "COMBO SEXY": ["PIERNAS", "AXILAS", "BIKINI"], "COMBO PLAYA": ["PIERNAS", "AXILAS", "BIKINI"], "COMBO BIKINI": ["AXILAS", "BIKINI"], "COMBO PIERNAS": ["PIERNAS", "BIKINI"], "COMBO AXILAS": ["AXILAS", "PIERNAS"] };
const CUERPO = ["AXILAS", "BIKINI", "BRAZILIAN", "PIERNAS", "BRAZOS", "ABDOMEN", "ESPALDA", "GLUTEOS", "PECHO", "MANOS", "PIES", "CUELLO"];
const comboDe = (z) => { const k = Object.keys(COMBOS).find((c) => z.includes(c)); return k ? { nombre: k, incluye: COMBOS[k] } : null; };
const tokens = (z) => { const t = new Set(z.split(/[^A-Z]+/).filter((w) => w.length > 2 && !MOD.has(w))); const c = comboDe(z); if (c) c.incluye.forEach((x) => t.add(x)); if (/CUERPO COMPLETO/.test(z)) CUERPO.forEach((x) => t.add(x)); return t; };
const sub = (a, b) => [...a].every((x) => b.has(x));
const dd = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / DIA;
const TRAT = /DESPIGMENT|HIFU|MOLDEO|FACIAL|SKIN|PDRN|LIPOLASER|BABY CLEAN|CIRE|SCULPT|ANTICEL|POST/;
const familia = (G) => [...new Set([...G.zonas].map((z) => (z.match(TRAT) ?? [""])[0]))].filter(Boolean).sort().join("+");
const cerro = (G) => { const L = [...G.ev].sort((a, b) => a.fecha.localeCompare(b.fecha)); let mx = 0; for (const e of L) { if (!e.fut && ((e.n != null && e.n >= 8) || (POL && e.ultima && mx >= 6))) return e.fecha; if (e.n != null) mx = Math.max(mx, e.n); } return undefined; }; // Polanco: "Última…" cierra el paquete solo si ya iba en la sesión 6+
const nuevoDespues = (A, B) => { const d = cerro(A); return !!d && B.ev.some((y) => y.n != null && y.n < 8 && y.fecha > d); }; // sesiones bajas DESPUÉS de una S8 = paquete nuevo
const minF = (G) => G.ev.map((e) => e.fecha).sort()[0], maxF = (G) => G.ev.map((e) => e.fecha).sort().pop(), mxN = (G) => Math.max(0, ...G.ev.map((e) => e.n ?? 0)), mnN = (G) => Math.min(99, ...G.ev.filter((e) => e.n != null).map((e) => e.n));
const nuevoPaqPol = (A, B) => POL && B.ev.some((e) => e.pg) && ((mxN(A) >= 6 && mnN(B) <= 2 && minF(A) < minF(B)) || (maxF(A) < minF(B) && dd(maxF(A), minF(B)) > 21 && mnN(B) < mxN(A)) || (cerro(A) && minF(B) > cerro(A) && dd(cerro(A), minF(B)) > 21)); // Polanco: el número vuelve a bajar, o empieza algo >3 semanas después de cerrar (S8 / última) = otro paquete // Polanco: el número vuelve a bajar tras >3 semanas = otro paquete
const esCeraG = (G) => [...G.zonas].some((z) => /\bCERA\b/.test(z));
const compat = (A, B) => { if (familia(A) !== familia(B)) return false; if (esCeraG(A) !== esCeraG(B)) return false; if (nuevoPaqPol(A, B) || nuevoPaqPol(B, A)) return false; if (nuevoDespues(A, B) || nuevoDespues(B, A)) return false; if (!!A.mant !== !!B.mant) return false; if (A.total && B.total && A.total !== B.total) return false; for (const x of A.ev) for (const y of B.ev) if (x.n != null && y.n != null && x.n === y.n && !x.fut && !y.fut && dd(x.fecha, y.fecha) > 20) return false; return true; };
const nums = (G) => [...new Set(G.ev.map((e) => e.n).filter((n) => n != null))].sort((a, b) => a - b);
const contiguo = (n) => n.length > 0 && n[n.length - 1] - n[0] + 1 === n.length;
// Una sesión numerada baja (<8) DESPUÉS de una S8 de la misma zona = otro paquete (ej. recompra o mantenimiento): se parte en ciclos.
function partirCiclos(g) {
  const ev = [...g.ev].sort((a, b) => a.fecha.localeCompare(b.fecha)); const ciclos = [[]]; let fecha8 = null, maxN = 0;
  for (const e of ev) {
    const cur = ciclos[ciclos.length - 1];
    const bajaS8 = e.n != null && fecha8 && e.n < 8 && e.fecha > fecha8 && dd(e.fecha, fecha8) > 28;                                             // sesión baja después de una S8
    const bajaFuerte = e.n != null && maxN >= 4 && e.n <= maxN - 3 && cur.length && dd(e.fecha, cur[cur.length - 1].fecha) > 14; // el número cae ≥3 (S7 → S2): paquete nuevo
    const bajaPol = POL && e.pg && e.n != null && maxN >= 2 && e.n < maxN && cur.length && dd(e.fecha, cur[cur.length - 1].fecha) > 21; // Polanco: el número baja tras >3 semanas (3 → 1) = paquete nuevo
    const nuevaCompra = POL && e.pg && ((e.n == null && !e.ultima) || (VAL && e.n != null && e.n <= 2 && maxN >= 6)) && ((fecha8 && e.fecha > fecha8 && dd(e.fecha, fecha8) > 21) || (maxN >= 6 && cur.length && dd(e.fecha, cur[cur.length - 1].fecha) > 45)); // cita sin número mucho después de cerrar el paquete = compra nueva
    if (bajaS8 || bajaPol || nuevaCompra) { const mov = POL && fecha8 ? cur.filter((x) => x.n == null && x.fecha > fecha8) : []; for (const m of mov) cur.splice(cur.indexOf(m), 1); ciclos.push([...mov]); fecha8 = null; maxN = 0; } // las citas sin número posteriores a la S8 (la compra) abren el paquete nuevo
    else if (bajaFuerte) { const pico = cur.map((x) => x.n).lastIndexOf(maxN); const cola = cur.splice(pico + 1); ciclos.push(cola); fecha8 = null; maxN = 0; }
    ciclos[ciclos.length - 1].push(e); if (e.n != null) maxN = Math.max(maxN, e.n); if (((e.n != null && e.n >= 8) || (POL && e.ultima && maxN >= 6)) && !e.fut && !fecha8) fecha8 = e.fecha;
  }
  const conReglas = (cc, base) => { const total = Math.max(0, ...cc.map((x) => x.t ?? 0)) || null; const mant = cc.some((x) => x.m) || (total === 4 && base.laser);   // láser de 4 sesiones = mantenimiento
    return { ...base, zonas: new Set(base.zonas), ev: cc, total: total ?? (ciclos.length > 1 ? null : base.total), mant, regalo: cc.some((x) => x.reg), tk: base.tk }; };
  return ciclos.length === 1 ? [conReglas(ciclos[0], g)] : ciclos.map((c) => conReglas(c, g));
}
function unir(A, B) { A.ev.push(...B.ev); B.zonas.forEach((z) => A.zonas.add(z)); A.laser = A.laser || B.laser; A.mant = A.mant || B.mant; A.regalo = A.regalo || B.regalo; A.total = Math.max(A.total ?? 0, B.total ?? 0) || null; A.tk = tokens([...A.zonas].sort((a, b) => b.length - a.length)[0] + " " + [...A.zonas].join(" ")); }
function fusionar(gs) {
  let cambio = true;
  while (cambio) { cambio = false; gs.sort((a, b) => b.tk.size - a.tk.size || b.ev.length - a.ev.length);
    // paso 1: una zona contenida en otra (o igual) y sin contradicciones
    out1: for (let i = 0; i < gs.length; i++) for (let j = gs.length - 1; j > i; j--) { const A = gs[i], B = gs[j];
      if (!B.tk.size || !sub(B.tk, A.tk) || !compat(A, B)) continue;
      const otros = A.tk.size === B.tk.size ? [] : gs.filter((x, k) => k !== i && k !== j && x.tk.size !== A.tk.size && sub(B.tk, x.tk) && compat(x, B)); if (otros.length) continue;
      unir(A, B); gs.splice(j, 1); cambio = true; break out1; }
    if (cambio) continue;
    // paso 3: una sola cita S1 (zona "huérfana") que cae 14–60 días antes de la S2 de OTRO paquete sin S1 = zona mal escrita en la 1ª cita
    out3: for (let i = 0; i < gs.length; i++) { const O = gs[i], nO = nums(O); if (nO.length !== 1 || nO[0] !== 1 || O.ev.length !== 1 || O.ev[0].fut || familia(O) !== "") continue;
      for (let j = 0; j < gs.length; j++) { if (i === j) continue; const B = gs[j], nB = nums(B); if (!nB.length || Math.min(...nB) !== 2 || familia(B) !== "" || !!B.mant !== !!O.mant) continue;
        const s2 = B.ev.filter((e) => e.n === 2).sort((x, y) => x.fecha.localeCompare(y.fecha))[0]; const g = dd(O.ev[0].fecha, s2.fecha); if (O.ev[0].fecha < s2.fecha && g >= 14 && g <= 60) { B.nombreFijo = B.nombreFijo ?? [...B.zonas].sort((x, y) => tokens(y).size - tokens(x).size || y.length - x.length)[0]; B.nota1 = "la 1ª cita decía «" + [...O.zonas][0] + "» (parece error de captura de la zona)"; unir(B, O); gs.splice(i, 1); cambio = true; break out3; } } }
    if (cambio) continue;
    // paso 2: zonas que comparten una zona base y cuyas sesiones continúan una misma secuencia (combos con zona "a elegir")
    out2: for (let i = 0; i < gs.length; i++) for (let j = i + 1; j < gs.length; j++) { const A = gs[i], B = gs[j];
      const famBik = (G) => [...G.zonas].some((z) => /BRAZILIAN|FRENCH|SEXY BIKINI|BASICO|^BIKINI$/.test(z) && !/COMBO/.test(z));
      const comun = [...A.tk].filter((x) => B.tk.has(x) && x !== "COMBO"); const mismaFamilia = famBik(A) && famBik(B);
      if ((!comun.length && !mismaFamilia) || !compat(A, B)) continue;
      const nA = nums(A), nB = nums(B); if (!nA.length || !nB.length) continue;
      const u = [...new Set([...nA, ...nB])].sort((a, b) => a - b); if (!contiguo(u)) continue;
      if (mismaFamilia && !comun.length) { const za = [...A.zonas].sort((x, y) => y.length - x.length)[0], zb = [...B.zonas].sort((x, y) => y.length - x.length)[0]; A.notaCambio = "la zona de bikini cambió durante el paquete: " + (nums(A)[0] <= nums(B)[0] ? bonito(za) + " → " + bonito(zb) : bonito(zb) + " → " + bonito(za)); A.nombreFijo = A.nombreFijo ?? (nums(A)[0] <= nums(B)[0] ? zb : za); } // se queda el nombre más reciente
      unir(A, B); gs.splice(j, 1); cambio = true; break out2; }
  }
  return gs;
}

// ---- Segunda fuente: tickets de Zettle (qué se compró y de cuántas sesiones) ----
const TKS = tickets, CLIS = clientasSis;
const t10 = (t) => { const d = String(t ?? "").replace(/\D/g, ""); return d.length >= 10 ? d.slice(-10) : ""; };
const UPs = (x) => String(x ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
const telDeId = new Map(CLIS.map((c) => [c.id, t10(c.telefono)]));
const STOPN = new Set(["DE", "LA", "DEL", "LOS", "LAS", "Y"]); const GEN2 = new Set(["MUJER", "HOMBRE", "PACK", "ZONAS", "SES", "SESION", "SESIONES", "COMBO"]);
const memoNom = new Map(); // el mismo nombre se normaliza miles de veces (un paquete × cada ticket): se guarda
  const nomTk = (n) => { let r = memoNom.get(n); if (!r) { r = new Set(UPs(n).replace(/[^A-Z ]/g, " ").split(/\s+/).filter((w) => w.length > 1 && !STOPN.has(w))); memoNom.set(n, r); } return r; };
const mismoNombre = (A, B) => { if (A.size < 2 || B.size < 2) return false; const [c, l] = A.size <= B.size ? [A, B] : [B, A]; return [...c].every((x) => l.has(x)) || [...c].filter((x) => l.has(x)).length >= 3; };
const totalDeServ = (s) => { const m = s.match(/\((\d{1,2})\s*SES/) || s.match(/(\d{1,2})\s*SES(?:ION|IONES)?\b/) || s.match(/\bSESIONES?\s*(\d{1,2})\b/); return m ? +m[1] : null; };
const ticketsDe = (suc) => TKS.filter((t) => t.sucursal_nombre === suc).map((t) => ({ fecha: t.fecha, tel: t.clienta_id ? telDeId.get(t.clienta_id) ?? "" : "", nom: nomTk(t.clienta_nombre),
  servs: (Array.isArray(t.servicios) ? t.servicios : []).map((raw) => { const up = UPs(raw).replace(/FULL BODY|CUERPO COMPLETO \*?\s*LASER/g, "CUERPO COMPLETO"); const tk = new Set([...tokens(up)].filter((x) => !GEN2.has(x))); return { raw, mant: /MANT/.test(up), total: totalDeServ(up), tk }; }) }));
function mejorTicket(tickets, c, g, dias) {
  const pk = new Set([...tokens([...g.zonas].join(" "))].filter((x) => x !== "COMBO")); if (!pk.size || !dias.length) return null;
  const f0 = dias[0].fecha, f1 = dias[dias.length - 1].fecha; let mejor = null;
  for (const t of tickets) {
    if (!((c.tel && t.tel === c.tel) || mismoNombre(nomTk(c.nombre), t.nom))) continue;
    if (dd(t.fecha, f0) > 120 && t.fecha < f0) continue; if (t.fecha > f1 && dd(t.fecha, f1) > 45) continue;
    for (const s of t.servs) { if (!!s.mant !== !!g.mant) continue; const inter = [...s.tk].filter((x) => pk.has(x)).length; if (!inter || inter < Math.min(pk.size, s.tk.size) * 0.5) continue;
      const sc = inter - 0.3 * (s.tk.size - inter) - Math.min(dd(t.fecha, f0), 120) / 400; if (!mejor || sc > mejor.sc) mejor = { sc, fecha: t.fecha, servicio: s.raw, total: s.total }; } }
  return mejor;
}
// ---- Confianza: ¿puedo mandar esta tarjeta sin que nadie la revise? ----
const mediana = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
function confianza({ dias, total, porConfirmar, tkt, conflicto, pasadas }) {
  const mot = []; const num = dias.filter((d) => d.n != null && !d.suelta).sort((x, y) => x.fecha.localeCompare(y.fecha));
  if (!num.length) { if (!(pasadas.length && pasadas.every((d) => d.ok))) mot.push("sin números"); } // sin números pero todas con ✅: se cuenta por días
  // (total desconocido ya no bloquea: la tarjeta muestra "N sesiones" sin "de N")
  if (conflicto) mot.push("total distinto al del ticket");
  if (porConfirmar) mot.push("por confirmar");
  if (dias.some((d) => d.ligada === "B")) mot.push("ligada probable");
  // cadencia entre sesiones consecutivas (≈ 4 semanas; en Valle ≈ 6)
  const gaps = []; for (let i = 1; i < num.length; i++) if (num[i].n === num[i - 1].n + 1) gaps.push(dd(num[i].fecha, num[i - 1].fecha)); const m = mediana(gaps) ?? 35;
  for (let i = 1; i < num.length; i++) if (num[i].n < num[i - 1].n) { mot.push("numeración fuera de orden"); break; }
  const ns = [...new Set(num.map((d) => d.n))].sort((a, b) => a - b);
  for (let i = 1; i < ns.length; i++) { const k = ns[i] - ns[i - 1] - 1; if (k > 0) { const a = num.find((d) => d.n === ns[i - 1]), b = num.find((d) => d.n === ns[i]); if (dd(a.fecha, b.fecha) < (k + 1) * m * 0.7) { mot.push("huecos no explicados"); break; } } }
  // números repetidos: no bloquean (el número más alto manda y el conteo no cambia)
  const inf = dias.filter((d) => d.inf); if (inf.length) { const sig = num.find((d) => !d.inf); const g1 = sig ? dd(inf[inf.length - 1].fecha, sig.fecha) : 999; if (!(g1 >= 10 && g1 <= 75)) mot.push("numeración inferida sin cadencia"); }
  return { alta: mot.length === 0, motivos: mot };
}
const P = { BASICO: "básico", GLUTEOS: "glúteos", ESPALDA: "espalda", Y: "y", DE: "de", MENTON: "mentón", COMBO: "combo" };
const bonito = (z) => { const s = z.toLowerCase().split(" ").map((w) => P[w.toUpperCase()] ?? w).join(" "); return s.charAt(0).toUpperCase() + s.slice(1); };
const NO_8 = /HIFU|MOLDEO|FACIAL|DESPIGMENT|SKIN|PDRN|LIPOLASER|BABY CLEAN|RFF|CIRE BODY|CIRE LIFT|SCULPT|ANTICEL|POST/;


  // ---- 3) paquetes por clienta ----

  const ev = eventos;
  // Metepec: un mismo celular a veces es de dos personas (mamá/hija: Andrea Romero y Flor Camacho). Se separan por nombre; la persona con la cita más antigua conserva la clave = celular.
  const gruposTel = new Map();
  if (MET) { const porTel = new Map(); for (const x of evC) if (x.r.tel && x.r.sesiones.length) porTel.set(x.r.tel, [...(porTel.get(x.r.tel) ?? []), { f: x.e.ini, t: new Set(Enlace.toks(x.r.nombre).filter((w) => w.length > 2)) }]);
    for (const [tel, L] of porTel) { L.sort((a, b) => a.f.localeCompare(b.f)); const gs = []; for (const x of L) { const g = gs.find((g) => [...x.t].some((w) => g.t.has(w))); if (g) x.t.forEach((w) => g.t.add(w)); else gs.push({ t: new Set(x.t), id: [...x.t].sort()[0] ?? "x" }); }
      for (let i = 0; i < gs.length; i++) for (let j = i + 1; j < gs.length; j++) if ([...gs[j].t].some((w) => gs[i].t.has(w))) { gs[i].t = new Set([...gs[i].t, ...gs[j].t]); gs.splice(j, 1); j = i; }
      if (gs.length > 1) gruposTel.set(tel, gs); } }
  const claveTelMet = (tel, nombre) => { const gs = gruposTel.get(tel); if (!gs) return tel; const t = Enlace.toks(nombre).filter((w) => w.length > 2); const i = gs.findIndex((g) => t.some((w) => g.t.has(w))); return i <= 0 ? tel : tel + "|" + gs[i].id; };
  const TICKETS = ticketsDe(sucursal);
  const C = new Map(), UPx = (x) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
  const compraMant = new Map(); // tel -> {fecha, tk}  ("COMPRO MANTENIMIENTO DE AXILAS GLUTEOS Y BIKINI ...")
  for (const e of ev) { const r0 = clasificar(e); const m = UPx(e.d).match(/COMPRO\s+MANTENIMIENTO\s+(?:DE\s+)?([A-Z ,Y]{4,60})/); if (m && r0.tel) { const prev = compraMant.get(r0.tel); const tk = tokens(m[1]); if (!prev || e.ini.slice(0, 10) < prev.fecha) compraMant.set(r0.tel, { fecha: e.ini.slice(0, 10), tk }); } }
  // Metepec: el equipo casi no pone ✅/❌; cuando la clienta agenda y no viene (pierde la sesión) cambian el evento a AMARILLO (colorId 5).
  // Amarillo = sesión perdida = CUENTA como usada, salvo que la hayan reagendado: otro evento de la misma clienta en los siguientes 15 días cuya descripción sea de la misma sesión/zona.
  const AMARILLO = MET || POL ? "5" : null; const porClave = new Map(); const claveEv = (e, r) => { const lk = r.categoria === "cita_sin_celular" ? linkDe.get(e.id) : null; const tel = lk && lk.tier !== "C" ? lk.tel : r.tel; return tel || "N:" + r.nombre.toUpperCase(); };
  const estAmarillo = { total: 0, perdidas: 0, reagendadas: 0, conOtraCita15d: 0, conOtraCita15dDistintoN: 0, sinClave: 0 };
  if (AMARILLO) for (const e of ev) { const r = clasificar(e); if (!r.sesiones.length || !["sesion", "cita_sin_celular"].includes(r.categoria)) continue; const k = claveEv(e, r); porClave.set(k, [...(porClave.get(k) ?? []), { id: e.id, fecha: e.ini.slice(0, 10), ini: e.ini, r }]); }
  const reagendadoCerca = (e, r) => { const f = e.ini.slice(0, 10); const nY = r.sesiones.map((s) => s.n).filter((n) => n != null); const zY = new Set(r.sesiones.flatMap((s) => [...tokens(s.zona)])); // número y zonas de la cita amarilla
    return (porClave.get(claveEv(e, r)) ?? []).some((o) => { if (o.id === e.id || o.fecha <= f || dd(o.fecha, f) > 15) return false;
      const nO = o.r.sesiones.map((s) => s.n).filter((n) => n != null), zO = new Set(o.r.sesiones.flatMap((s) => [...tokens(s.zona)]));
      const mismaZona = !zY.size || !zO.size || [...zY].some((w) => zO.has(w)); const mismoN = !nY.length || !nO.length || nO.some((n) => nY.includes(n)); // si la nueva cita trae OTRO número (la siguiente sesión), la amarilla sí se perdió
      return mismaZona && mismoN; }); };
  const norm = (x) => String(x ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
  const sinAc = (x) => COA ? x.normalize("NFD").replace(/\p{M}/gu, "") : x; // Coapa: Martínez = Martinez
  const limpNom = (n) => sinAc(n).replace(/^(?:(?:\d+\s?(?:ER|DO|RO|TO|VO|MO|O|°)?|PRIMER|SEGUNDO|TERCER|PRIMERO)\s+PAGO\s+|VALORACI[OÓ]N\s+)/i, "").replace(/^\d{1,2}\s?(?:ta|ra|da|va|ma|er|a|o|°)?\s*(?=\p{L})/iu, "").replace(/^(?:a|er)\s+(?=\p{Lu})/u, "").replace(/[-\s]+$/, "").trim().toUpperCase();
  const telCnt = new Map(), telPorNombre = new Map(); // Oriente: misma clienta con otro teléfono en un evento suelto = se une al teléfono principal
  if (ORI || COA) { for (const e of ev) { const r = clasificar(e); if (!r.tel || !r.sesiones.length) continue; telCnt.set(r.tel, (telCnt.get(r.tel) ?? 0) + 1); const nn = limpNom(r.nombre); const m = telPorNombre.get(nn) ?? new Map(); m.set(r.tel, (m.get(r.tel) ?? 0) + 1); telPorNombre.set(nn, m); } for (const [nn, m] of telPorNombre) telPorNombre.set(nn, [...m.entries()].sort((a, b) => b[1] - a[1])[0][0]); }
  const pagosTxt = new Map(); // Oriente: texto de los pagos (para leer "12 Ss" del paquete comprado)
  const vacios = new Map(); // Polanco/Oriente/Valle: citas futuras sin descripción (solo nombre y teléfono) por teléfono
  if (POL) for (const e of ev) { if (String(e.d ?? "").trim() || Date.parse(e.ini) <= ahora) continue; const t = clasificar(e).tel; if (t) vacios.set(t, [...(vacios.get(t) ?? []), e.ini.slice(0, 10)]); }
  const pagosPor = new Map(); // Polanco/Oriente: eventos de pago (sin sesión) = marcadores de compra de un paquete nuevo
  if (ORI) for (const e of ev) { if (/RECIBO|PAGO/i.test(e.d)) { const r = clasificar(e); const k = claveEv(e, r); pagosTxt.set(k, [...(pagosTxt.get(k) ?? []), { f: e.ini.slice(0, 10), d: norm(e.d) }]); } }
  if (POL) for (const e of ev) { const r = clasificar(e); if (r.categoria === "pago" || (!r.sesiones.length && /PAGO|RECIBO/i.test(e.d))) { const k = claveEv(e, r); pagosPor.set(k, [...(pagosPor.get(k) ?? []), e.ini.slice(0, 10)]); } }
  for (const e of ev) {
    let r = clasificar(e); if (!r.sesiones.length || !["sesion", "cita_sin_celular"].includes(r.categoria)) continue;
    // Oriente: cera y facial suelto (una sola sesión, no hay paquetes) no generan tarjeta
    if (ORI && Date.parse(e.ini) <= ahora && r.sesiones.every((x) => x.n == null) && /^\s*FACIAL\b/i.test(e.d)) continue;
    if (ORI && /VINO A (PAGAR|LIQUIDAR)/i.test(e.d) && r.sesiones.every((x) => x.n == null)) continue; // visita solo a pagar: no es sesión
    // Todas las sucursales: cera sin número de sesión = una sola sesión, nunca paquete. Si se hizo/pagó queda como paquete COMPLETADO ("Axilas cera"); si no vino (amarillo), es futura o no se cobró, no cuenta.
    const ceraEv = r.sesiones.every((x) => x.n == null) && /\bCERA\b/i.test(e.t + " " + e.d);
    if (ceraEv) {
      if (e.c === "5" || Date.parse(e.ini) > ahora || (!r.ok && !/[💰🧾]/u.test(e.t) && !/\$\s?\d/.test(e.d))) continue;
      r = { ...r, sesiones: r.sesiones.map((x) => ({ ...x, zona: /\bCERA\b/.test(x.zona) ? x.zona : x.zona + " CERA" })) };
    }
    // Todas las sucursales: primera sesión agendada sin anticipo/pago (sin 💰/🧾 y sin ✅) = todavía no compró, no hay paquete
    if (!r.ok && /ANTICIPO PENDIENTE|PENDIENTE (?:DE )?ANTICIPO|A[UÚ]N NO DA ANTICIPO|PENDIENTE DE PAGO|NO HA PAGADO/i.test(e.d) && !/[💰🧾]/u.test(e.t) && r.sesiones.every((x) => x.n == null || x.n === 1)) continue;
    // Combo clearance: el evento de pago ("dio $3000 recibo") es la compra, no una sesión
    if (POL && /CLEAR[AE]NCE/i.test(e.d) && r.sesiones.every((x) => x.n == null) && !/SESI[OÓ]N|\bSES\b/i.test(e.d)) continue;
    if (VAL) {
      const tt = String(e.t ?? ""), dd0 = String(e.d ?? ""), pasado = Date.parse(e.ini) <= ahora, sinN = r.sesiones.every((x) => x.n == null);
      if (/CAPACITACI[OÓ]N/i.test(tt)) continue; // capacitación / modelo de entrenamiento: no es clienta
      if (/^\s*[^\p{L}]*(?:\d+\s?(?:ER|DO|RO|TO|VO|MO|O|°)?|PRIMER|SEGUNDO|TERCER|PRIMERO)\s+PAGO\b/iu.test(tt)) continue; // evento solo de pago parcial
      if (pasado && sinN && !ceraEv) { const m = dd0.match(/\$\s?(\d[\d,]*)/); if (m && +m[1].replace(/,/g, "") <= 400) continue; } // cobro chico sin número = cera / servicio suelto
      if (pasado && !r.ok && (/🧊/.test(tt) || /PAGO PENDIENTE/i.test(dd0))) continue; // anticipo/pago pendiente y no se hizo
      if (pasado && sinN && /PAGO PENDIENTE|ANTICIPO PENDIENTE|PENDIENTE (?:DE )?ANTICIPO/i.test(dd0)) continue;
      if (e.c === "5" && /CITA ABIER/i.test(dd0)) continue; // la sesión no se hizo: queda con cita abierta
    }
    if (ORI && r.reagendada && !r.ok) continue; // 🔄 sin ✅ = la cita se movió: la sesión es la del evento nuevo
    if (ORI && /🧊/.test(e.t) && !r.ok && Date.parse(e.ini) <= ahora && r.sesiones.every((x) => x.n == null)) continue; // anticipo pendiente, sin sesión numerada y no se hizo
    let perdida = false;
    if (AMARILLO && (e.c === AMARILLO || (COA && /❌/u.test(e.t))) && Date.parse(e.ini) <= ahora) { // Coapa: la ❌ (no vino sin avisar) pierde la sesión igual que el amarillo en las demás // reagendada: no se cuenta, manda el evento nuevo
      estAmarillo.total++; const f0 = e.ini.slice(0, 10);
      if ((porClave.get(claveEv(e, r)) ?? []).some((o) => o.id !== e.id && o.fecha > f0 && dd(o.fecha, f0) <= 15)) estAmarillo.conOtraCita15d++;
      if (reagendadoCerca(e, r)) { estAmarillo.reagendadas++; continue; }
      // Polanco: amarillo sin número de sesión (ej. "Paga paquete") o de una 1ª sesión con anticipo pendiente = no vino y no hay paquete
      if (/COMPRAR[AÁ]/i.test(e.d) && r.sesiones.every((x) => x.n == null && !x.ultima)) continue; // amarillo sin sesión numerada ("comprará mantenimiento"): no vino y no hay paquete (todas las sucursales)
      if (MET && r.sesiones.every((x) => x.n == null && !x.ultima)) continue; // idem: amarillo sin número de sesión no genera paquete (Polanco/Oriente/Valle ya lo tenían)
      if (/ANTICIPO PENDIENTE|PENDIENTE (?:DE )?ANTICIPO|A[UÚ]N NO DA ANTICIPO|A[UÚ]N NO (?:HA )?PAGA|NO HA PAGADO|PENDIENTE DE PAGO/i.test(e.d) && !/[💰🧾]/u.test(e.t)) continue; // amarillo sin anticipo/pago: no vino y no hay paquete (todas las sucursales)
      if (POL && (/ANTICIPO PENDIENTE|PENDIENTE (?:DE )?ANTICIPO|A[UÚ]N NO|NO HA PAGADO|PENDIENTE DE PAGO|SESI[OÓ]N GRATIS|SESION GRATIS/i.test(e.d) || r.sesiones.every((x) => x.n == null && !x.ultima))) continue;
      estAmarillo.perdidas++; perdida = true;
    }
    const lk = r.categoria === "cita_sin_celular" ? linkDe.get(e.id) : null; let tel = r.tel, ligada = null; if (lk && lk.tier !== "C") { tel = lk.tel; ligada = lk.tier; }
    const nombre = (ORI ? r.nombre.replace(/^(?:(?:\d+\s?(?:ER|DO|RO|TO|VO|MO|O|°)?|PRIMER|SEGUNDO|TERCER|PRIMERO)\s+PAGO\s+|VALORACI[OÓ]N\s+)/i, "").replace(/^\d{1,2}\s?(?:ta|ra|da|va|ma|er|a|o|°)?\s*(?=\p{L})/iu, "").replace(/^(?:a|er)\s+(?=\p{Lu})/u, "") : r.nombre).replace(/^\d{1,2}\s?(ta|ra|da|va|ma|er|a|o|°)?(?=\p{L})/iu, "").replace(/[-\s]+$/, "").trim();
    if ((ORI || COA) && tel && (telCnt.get(tel) ?? 0) <= 1) { const alt = telPorNombre.get(sinAc(nombre).toUpperCase()); if (alt && alt !== tel) tel = alt; }
    const amiga = POL && tel && /\bAMIGA\b/i.test(e.d) && (nomsTel.get(tel)?.size ?? 0) > 1 ? "|" + (nombre.toUpperCase().split(/\s+/)[0] || "") : ""; // amiga que agenda con el celular de otra: su paquete va aparte
    const key = tel ? (MET ? claveTelMet(tel, nombre) : tel) + amiga : "N:" + nombre.toUpperCase(); const c = C.get(key) ?? { key, tel, nombre, titulos: [], gs: new Map() }; C.set(key, c);
    c.titulos.push({ f: e.ini.slice(0, 10), t: e.t.replace(/[‎‏‪-‮]/g, "") });
    const fecha = e.ini.slice(0, 10), fut = Date.parse(e.ini) > ahora;
    const nMant = new Set(r.sesiones.filter((s) => s.mant && s.n != null).map((s) => s.n)); const cm = tel ? compraMant.get(tel) : null;
    const zMant = MET ? r.sesiones.filter((s) => s.mant && s.n != null).map((s) => tokens(s.zona)) : [];
    for (const s of r.sesiones) {
      if (s.n != null && nMant.has(s.n) && (!MET || zMant.some((t) => [...tokens(s.zona)].some((w) => t.has(w))))) s.mant = true;  // mismo evento y misma sesión que una línea de mantenimiento (Metepec: solo si es la MISMA zona; si no, un Brazilian de 8 comprado ese día se vuelve mantenimiento)
      if (cm && fecha >= cm.fecha && s.n != null && s.n <= 4 && sub(new Set([...tokens(s.zona)].filter((x) => x !== "COMBO")), cm.tk) && tokens(s.zona).size) s.mant = true; // posterior a "COMPRO MANTENIMIENTO"
      const gk = s.zona + (s.mant ? "|M" : "");
      const g = c.gs.get(gk) ?? { zonas: new Set([s.zona]), ev: [], laser: false, mant: false, total: null, tk: tokens(s.zona) }; c.gs.set(gk, g);
      g.laser = g.laser || s.laser; g.mant = g.mant || s.mant; if (s.total) g.total = Math.max(g.total ?? 0, s.total);
      g.regalo = g.regalo || !!s.regalo;
      g.ev.push({ pg: (VAL ? /PAGO|PAGADO|RECIBO|ANTICIPO|#\d{4}/i : /\bPAGO\b|RECIBO|ANTICIPO/i).test(e.d) || (POL && (pagosPor.get(key) ?? []).some((f) => f <= fecha && dd(f, fecha) <= 60)), nr: !!s.noRealizada, nt: s.nota, t: s.total, m: s.mant, reg: !!s.regalo, n: s.n, fecha, ok: (r.ok || perdida || (COA && !r.reagendada)) && !fut && !(r.noLlego && !perdida) && !s.noRealizada && ligada !== "B", no: (r.noLlego && !perdida) || !!s.noRealizada, fut, ligada, z: s.zona, ultima: s.ultima });
    }
  }
  const salida = [];
  for (const c of C.values()) {
    c.clave = c.key.startsWith("N:") ? "N:" + c.nombre : c.key;
    const sinZona = []; const grupos = [...c.gs.values()].flatMap(partirCiclos).filter((g) => { if ([...g.zonas].every((z) => z === "SIN ZONA")) { sinZona.push(...g.ev.map((x) => ({ fecha: x.fecha, n: x.n }))); return false; } return true; });
    const paquetes = fusionar(grupos).filter((g) => !g.ev.every((e) => e.no && !e.fut)).map((g) => {
      if (ORI && g.ev.length >= 3 && g.ev.every((x) => x.n == null)) { const fechasDe = (o) => [...new Set(o.ev.map((y) => y.fecha))].sort(); const otro = grupos.find((o) => o !== g && o.ev.some((y) => y.n != null && y.fecha === fechasDe(o)[0]) && g.ev.filter((x) => o.ev.some((y) => y.fecha === x.fecha)).length >= Math.max(2, g.ev.length * 0.6)); if (otro) { const fo = fechasDe(otro), base = otro.ev.find((y) => y.fecha === fo[0]).n; for (const x of g.ev) { const k = fo.indexOf(x.fecha); if (k >= 0) x.n = base + k; } } } // axilas "a la par" con medias piernas: mismas sesiones
      // 1) una sesión por día
      const porDia = new Map(); for (const x of g.ev.sort((a, b) => a.fecha.localeCompare(b.fecha))) { const d = porDia.get(x.fecha) ?? { fecha: x.fecha, ns: new Set(), ok: false, no: false, fut: x.fut, zonas: new Set(), ligada: null }; porDia.set(x.fecha, d);
        if (x.n != null) d.ns.add(x.n); d.ok = d.ok || x.ok; d.no = d.no || x.no; d.ult = d.ult || x.ultima; if (x.nt) d.nt = x.nt; d.zonas.add(x.z); if (x.ligada) d.ligada = x.ligada; }
      let dias = [...porDia.values()].map((d) => ({ ...d, n: d.ns.size ? Math.max(...d.ns) : null, inf: false, suelta: false, zonas: [...d.zonas] }));
      // 2) sesiones sin número ANTES de la primera numerada: se numeran hacia atrás; después de una numerada y a ≤21 días: zona suelta (no cuenta como sesión)
      const iPrimera = dias.findIndex((d) => d.n != null);
      if (iPrimera > 0) { const k = iPrimera, firstN = dias[iPrimera].n; if (firstN - 1 >= k) for (let i = 0; i < k; i++) { dias[i].n = firstN - (k - i); dias[i].inf = true; } }
      for (let i = 0; i < dias.length; i++) for (let j = 0; j < i; j++) if (dias[i].n != null && dias[i].n === dias[j].n && !dias[j].suelta && !dias[i].fut && dd(dias[i].fecha, dias[j].fecha) <= 21) { dias[i].suelta = true; break; }
      if (MET && [...g.zonas].some((z) => /CUERPO COMPLETO|COMBO/.test(z))) { const esC = (d) => d.zonas.some((z) => /CUERPO COMPLETO|COMBO/.test(z)); // zona que faltó en la sesión anterior (agendada aparte): no es otra sesión del paquete
        for (let i = 1; i < dias.length; i++) if (!esC(dias[i]) && dias.slice(0, i).some((x) => esC(x) && !x.suelta && dd(x.fecha, dias[i].fecha) <= 21)) { dias[i].suelta = true; } }
      if (ORI) { let prev = null; for (const d of dias) { if (d.n != null && !d.suelta) prev = d; else if (d.n == null && prev && d.ok && !d.fut && !d.suelta && dd(d.fecha, prev.fecha) > 21) { d.n = prev.n + 1; d.inf = true; prev = d; } } } // "Axilas" con ✅ tras la 7 = la 8
      let ultimaNum = null; for (const d of dias) { if (d.n != null && !d.inf) ultimaNum = d; else if (d.n == null && ultimaNum && dd(d.fecha, ultimaNum.fecha) <= 21 && !d.fut) d.suelta = true; }
      // 2b) total previo y "Última sesión": si el evento dice "última", ese día es la sesión N del paquete
      const zTxt0 = [...g.zonas].join(" "); const tkt = mejorTicket(TICKETS, c, g, dias); const conflicto = !!(g.total && tkt?.total && g.total !== tkt.total);
      const totalDePago = () => { if (!ORI) return null; const f0 = dias[0]?.fecha, w = norm(zTxt0).slice(0, 6); for (const p of pagosTxt.get(c.key) ?? []) if (f0 && p.f <= f0 && dd(p.f, f0) <= 60 && p.d.includes(w)) { const m = p.d.slice(p.d.indexOf(w)).match(/^[^\d\n]{0,30}?(\d{1,2})\s*(?:SS|SESIONES|SESION)\b/); if (m && +m[1] >= 3) return +m[1]; } return null; };
      const totalPre = g.regalo ? 1 : g.total ?? tkt?.total ?? totalDePago() ?? (g.laser && !g.mant && !NO_8.test(zTxt0) ? 8 : null);
      let totalPre2 = totalPre; if (POL && !g.total && !tkt?.total && dias.some((d) => d.ult && d.n == null)) { const pm = Math.max(0, ...dias.filter((d) => d.n != null).map((d) => d.n)); if (pm >= 1 && pm <= 3) totalPre2 = pm + 1; } // "Última de retoque cc" tras la sesión 3 = paquete de 4
      for (const d of dias) if (d.ult && d.n == null && totalPre2) d.n = totalPre2;
      // 3) sellos
      const pasadas = dias.filter((d) => !d.fut && !d.suelta), oks = pasadas.filter((d) => d.ok), numerados = dias.filter((d) => d.n != null && !d.suelta);
      const viejas = pasadas.filter((d) => d.n != null && !d.no && d.fecha < HOY), maxVieja = Math.max(0, ...viejas.map((d) => d.n));
      const maxOk = Math.max(0, ...oks.filter((d) => d.n != null).map((d) => d.n), maxVieja), anyMax = Math.max(0, ...numerados.map((d) => d.n)), implicado = MET || POL ? Math.max(0, ...numerados.filter((d) => d.n >= 2 && !dias.some((x) => x.n === d.n - 1 && x.fut)).map((d) => d.n - 1)) : anyMax >= 2 ? anyMax - 1 : 0; // Metepec: si la sesión anterior también está a futuro (agendaron la 6 y la 7 con anticipación) no se hizo
      const primeraN = numerados.length ? Math.min(...numerados.map((d) => d.n)) : 1, conteo = COA && !numerados.length ? pasadas.filter((d) => !d.no && (d.ok || d.fecha < HOY)).length : oks.length; // Coapa sin números: cada visita pasada cuenta (la ❌/amarillo ya vienen como perdida = usada)
      // total
      const zTxt = [...g.zonas].join(" "), comboInfo = [...g.zonas].map(comboDe).find(Boolean), noOcho = NO_8.test(zTxt);
      let total = totalPre2 !== totalPre ? totalPre2 : totalPre; let totalSupuesto = false; const ns0 = numerados.map((d) => d.n), repetido = ns0.length !== new Set(ns0).size, diasPas = pasadas.filter((d) => !d.no && d.fecha < HOY).length;
      let sellos = VAL && numerados.length >= 3 ? Math.max(maxOk, implicado) : Math.max(maxOk, implicado, conteo, repetido ? diasPas : 0); // Valle: la numeración de recepción manda (a veces repiten el mismo número) // "1° 1° 1° 1°" copiado y pegado: cada día pasado es una sesión
      if (g.mant && !total && sellos >= 4) { total = 4; totalSupuesto = true; } // mantenimiento con ≥4 sesiones: casi seguro ya terminó (los totales conocidos son 1, 2 o 4)
      if (!total && /FACIAL|SKIN|HIFU|CIRE LIFT|BIENESTAR/.test(zTxt0) && !dias.some((d) => d.fut) && sellos >= 1) { total = sellos; totalSupuesto = true; }
      if (MET && !total && /FACIAL|SKIN|HIFU|CIRE LIFT|BIENESTAR/.test(zTxt0)) { total = 1; totalSupuesto = true; } // Metepec: es de 1 sesión; si fuera de 2 la descripción lo dice // facial/HIFU suelen ser de 1 sesión
      if ((ORI || COA) && !total && /FACIAL|SKIN|HIFU|CIRE LIFT|BIENESTAR/.test(zTxt0)) { total = 1; totalSupuesto = true; } // una sola sesión salvo que la descripción diga otra cosa
      if (POL && !g.laser && !total && !numerados.length && !dias.some((d) => d.fut) && oks.length) { total = oks.length; totalSupuesto = true; sellos = total; } // despigmentante/otro de una sola sesión pagada: queda completado
      if (/\bCERA\b/.test(zTxt0)) { const vis = pasadas.filter((d) => !d.no).length; total = Math.max(1, vis); totalSupuesto = true; sellos = total; } // la cera es una sesión suelta: no se venden paquetes de cera
      if (total) sellos = Math.min(sellos, total);
      const ultPas = [...pasadas].reverse().find((d) => d.n != null); const porConfirmar = ultPas && ultPas.n > sellos && !ultPas.ok ? { n: ultPas.n, fecha: ultPas.fecha } : null;
      const prox = dias.filter((d) => d.fut && !(MET && d.suelta)).sort((a, b) => a.fecha.localeCompare(b.fecha))[0]; const ultFecha = pasadas.map((d) => d.fecha).sort().pop();
      const estado = total && sellos >= total ? "completo" : ORI && total === 1 && totalSupuesto && !(dias.some((d) => d.fut)) ? "inactivo" : POL && !total && !prox && !g.laser && sellos >= 5 ? "inactivo" : prox || (ultFecha && (ahora - Date.parse(ultFecha)) / DIA <= 120) ? "activo" : "inactivo";
      const nombre = g.nombreFijo ? g.nombreFijo : comboInfo ? [...g.zonas].filter((z) => z.includes("COMBO")).sort((a, b) => b.length - a.length)[0] : [...g.zonas].sort((a, b) => tokens(b).size - tokens(a).size || b.length - a.length)[0];
      const conf = confianza({ dias, total, porConfirmar, tkt, conflicto, pasadas });
      if (COA && total && sellos >= total) { conf.motivos = conf.motivos.filter((m) => !/huecos|sin cadencia|fuera de orden/.test(m)); conf.alta = conf.motivos.length === 0; } // paquete completo: las rarezas de numeración ya no cambian lo que se muestra
      if (COA && !numerados.length) { conf.motivos = conf.motivos.filter((m) => m !== "sin números"); conf.alta = conf.motivos.length === 0; } // Coapa: sin números se cuenta con las visitas del calendario
      if (COA && /FACIAL|SKIN/.test(zTxt0) && !/HIFU/.test(zTxt0)) { conf.motivos = conf.motivos.filter((m) => m !== "sin números"); conf.alta = conf.motivos.length === 0; } // Coapa: facial sin números = sesión suelta o regalo; si trae números, se revisa como cualquier paquete
      if (COA && /HIFU/.test(zTxt0)) { conf.motivos = conf.motivos.filter((m) => !/sin números|huecos|sin cadencia|fuera de orden/.test(m)); conf.alta = conf.motivos.length === 0; } // Coapa: el HIFU es de 1 o 2 sesiones separadas hasta 6 meses y casi no se numera: eso no es duda
      const notas = []; if (g.nota1) notas.push(g.nota1); if (g.notaCambio) notas.push(g.notaCambio); if (dias.some((d) => d.inf)) notas.push("numeré la(s) sesión(es) anterior(es) a la primera con número"); if (dias.some((d) => d.suelta)) notas.push("hay citas de zona suelta pegadas a una sesión del combo");
      return { totalSupuesto, confianza: conf, ticket: tkt ? { fecha: tkt.fecha, servicio: tkt.servicio, total: tkt.total } : null, regalo: !!g.regalo, nombre: bonito(nombre), crudo: nombre, combo: comboInfo ? { nombre: bonito(comboInfo.nombre), incluye: comboInfo.incluye.map((x) => bonito(x)) } : null, mant: g.mant, tipo: g.mant ? "mantenimiento" : noOcho ? "otro" : g.laser ? "laser" : "otro", total, sellos, porConfirmar, estado, proxima: prox ? { fecha: prox.fecha, n: prox.n <= sellos ? sellos + 1 : prox.n } : null,
        ultima: ultFecha ?? null, variantes: [...g.zonas].filter((z) => z !== nombre).map(bonito), notas,
        leyendas: dias.filter((d) => d.nt).map((d) => ({ fecha: d.fecha, texto: d.nt })), sesiones: dias.map((d) => ({ fecha: d.fecha, n: d.n, inf: d.inf, ok: d.ok, no: d.no, fut: d.fut, suelta: d.suelta, zonas: d.zonas.map(bonito), ligada: d.ligada })) };
    });
    if (VAL && paquetes.length > 1) { // un paquete que ya está englobado en otro más amplio (zona incluida y mismas fechas) es duplicado
      const tk = (p) => { const w = new Set(norm([p.crudo, ...p.variantes].join(" ")).split(/[^A-Z]+/).filter((x) => x.length > 2)); if ([...w].some((x) => ["BRAZILIAN", "FRENCH", "SEXY", "BASICO"].includes(x))) w.add("BIKINI"); return w; };
      const fechas = (p) => p.sesiones.filter((d) => !d.suelta).map((d) => d.fecha);
      const cubre = (Q, P) => { const a = tk(Q), b = tk(P); if (a.has("CERA") !== b.has("CERA")) return false; const cc = a.has("CUERPO") && a.has("COMPLETO") && ![...b].some((x) => /ROSTRO|FACIAL|HIFU|MOLDEO|CIRE|RADIOFRECUENCIA|DESPIGMENTANTE|ABDOMEN|BIGOTE/.test(x)); if (!cc && !(b.size && [...b].every((x) => a.has(x)) && a.size > b.size)) return false; const fq = fechas(Q).sort(), fp = fechas(P).filter((f) => f <= HOY); if (!fq.length || !fp.length) return false; return fp.filter((f) => f >= fq[0] && f <= fq[fq.length - 1]).length >= Math.ceil(fp.length * 0.6); };
      const quitar = new Set(); for (const P of paquetes) if (!P.mant && paquetes.some((Q) => Q !== P && !Q.mant && !quitar.has(Q) && cubre(Q, P))) quitar.add(P);
      if (quitar.size) for (let i = paquetes.length - 1; i >= 0; i--) if (quitar.has(paquetes[i])) paquetes.splice(i, 1);
    }
    if (POL && c.tel && (vacios.get(c.tel) ?? []).some((f) => f > HOY)) { // cita futura sin descripción: es la próxima del único paquete activo sin próxima
      const act = paquetes.filter((p) => p.estado === "activo"); const f = vacios.get(c.tel).filter((f) => f > HOY).sort()[0];
      if (act.length === 1 && !act[0].proxima && !/\bCERA\b/.test(act[0].crudo)) act[0].proxima = { fecha: f, n: act[0].sellos + 1 };
    }
    const t = c.titulos.sort((a, b) => b.f.localeCompare(a.f))[0]?.t ?? "";
    salida.push({ clave: c.clave, tel: c.tel, nombre: c.nombre, titulo: t, paquetes, sinAsignar: sinZona });
  }

  // ---- 4) grupo estricto ----
  const esEstricta = (c) => { if (c.tel && sospechosas.has(c.tel)) return false; const ps = c.paquetes.filter((p) => p.estado !== "inactivo"); if (!ps.some((p) => p.estado === "activo") || ps.length > 3) return false;
    return ps.every((p) => { const num = p.sesiones.filter((s) => !s.suelta); const ns = num.map((s) => s.n);
      return p.confianza.alta && p.tipo === "laser" && !p.mant && !p.regalo && !p.totalSupuesto && p.total === 8 && num.length && ns.every((n) => n != null) && !p.sesiones.some((s) => s.inf) && ns.length === new Set(ns).size; }); };
  for (const c of salida) { c.estricta = esEstricta(c); c.nivel = c.estricta ? "estricto" : (c.paquetes.filter((p) => p.estado !== "inactivo").length <= 4 && c.paquetes.filter((p) => p.estado !== "inactivo").every((p) => p.confianza.alta)) ? "alta" : "revisar"; }
  return { clientas: salida, sospechosas: [...sospechosas], amarillo: { ...estAmarillo, descartados: valoraciones, pagosDeOtra: ajenos } };
}
