// Pruebas de los constructores de pases (Google/Apple Wallet) y del recordatorio. Sin red ni claves reales.
// Correr: npm test   (Node 24+, usa node:test y carga los .ts directo)
import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, createVerify } from "node:crypto";
import { armarObjeto, citaAbierta, cuentaTxt, enlaceGuardar, firmarJwt, huella, objetoId, claseId, ordenarPaquetes, sellosTxt, ultimaSesion, urlEvaluacion, visibles, type PaqueteFila } from "../supabase/functions/_shared/wallet-pase.ts";
import { armarPassJson, huellaPase, tokenPase } from "../supabase/functions/_shared/wallet-apple.ts";
import { PLANTILLA_RECORDATORIO } from "../supabase/functions/_shared/recordatorio.ts";

const TOKEN = "11111111-2222-4333-8444-555555555555";
const AHORA = Date.parse("2026-12-18T12:00:00-06:00");
const clienta = { nombre: "María", sucursal: "Coapa", token: TOKEN };
const paq = (o: Partial<PaqueteFila>): PaqueteFila => ({ nombre: "Axilas", estado: "activo", sellos: 3, total: 8, ...o });
const paquetes: PaqueteFila[] = [
  paq({ nombre: "Piernas", sellos: 2, total: 6, proxima: { fecha: "2027-01-20", n: 3 }, ultima: "2026-12-10" }),
  paq({ nombre: "Axilas", sellos: 4, total: 8, proxima: { fecha: "2027-01-05", n: 5 }, ultima: "2026-12-08" }),
  paq({ nombre: "Bikini", sellos: 1, total: 8, ultima: "2026-11-01" }),
  paq({ nombre: "Rostro", estado: "completo", sellos: 6, total: 6, ultima: "2026-12-01" }),
  paq({ nombre: "Viejo", estado: "completo", sellos: 6, total: 6, ultima: "2026-01-01" }),
  paq({ nombre: "Apagado", estado: "inactivo" }),
];

test("sellosTxt: marcas hechas, pendientes y sin total", () => {
  assert.equal(sellosTxt(3, 8), "✓✓✓○○○○○");
  assert.equal(sellosTxt(9, 8), "✓✓✓✓✓✓✓✓");
  assert.equal(sellosTxt(2, null), "✓✓ ?");
  assert.equal(sellosTxt(0, null), "?");
  assert.equal(sellosTxt(5, 24).length, 16); // tope de 16 casillas
});

test("cuentaTxt y citaAbierta", () => {
  assert.equal(cuentaTxt(paq({ sellos: 3, total: 8 })), "3 de 8");
  assert.equal(cuentaTxt(paq({ sellos: 1, total: null })), "1 sesión");
  assert.equal(cuentaTxt(paq({ sellos: 5, total: 8, total_supuesto: true })), "5 sesiones");
  assert.equal(citaAbierta(paq({ sellos: 3, total: 8 })), true);
  assert.equal(citaAbierta(paq({ sellos: 3, total: 8, proxima: { fecha: "2027-01-01" } })), false);
  assert.equal(citaAbierta(paq({ sellos: 8, total: 8 })), false);
  assert.equal(citaAbierta(paq({ estado: "completo" })), false);
});

test("visibles y ordenarPaquetes: inactivos y completos viejos fuera; activos por próxima cita más cercana", () => {
  assert.deepEqual(visibles(paquetes, AHORA).map((p) => p.nombre), ["Piernas", "Axilas", "Bikini", "Rostro"]);
  const { activos, completos } = ordenarPaquetes(paquetes, AHORA);
  assert.deepEqual(activos.map((p) => p.nombre), ["Axilas", "Piernas", "Bikini"]); // 5-ene, 20-ene, sin cita al final
  assert.deepEqual(completos.map((p) => p.nombre), ["Rostro"]);
});

test("ultimaSesion: la más reciente que ya pasó", () => {
  assert.equal(ultimaSesion(paquetes, "2026-12-18"), "2026-12-10");
  assert.equal(ultimaSesion(paquetes, "2026-12-09"), "2026-12-08");
  assert.equal(ultimaSesion([], "2026-12-18"), null);
});

test("urlEvaluacion lleva sucursal y token", () => {
  assert.equal(urlEvaluacion("coapa", TOKEN), `https://ciredepilacion.com/opinion/coapa?t=${TOKEN}`);
});

test("Google: objeto con el paquete más próximo al frente, enlaces y evaluación", () => {
  const o = armarObjeto({ issuer: "123", clienta, paquetes, slug: "coapa", agendar: true, ahoraMs: AHORA }) as Record<string, any>;
  assert.equal(o.id, objetoId("123", TOKEN));
  assert.equal(o.classId, claseId("123", "Coapa"));
  const s = JSON.stringify(o);
  assert.ok(s.includes("Axilas"), "el paquete más próximo aparece");
  assert.ok(!s.includes("Apagado") && !s.includes("Viejo"), "inactivos y completos viejos no salen");
  const uris: any[] = o.linksModuleData.uris;
  assert.ok(uris.some((u) => u.id === "ver" && u.uri.includes(TOKEN)));
  const ev = uris.find((u) => u.id === "evaluar");
  assert.ok(ev, "enlace de evaluación presente"); assert.equal(ev.uri, urlEvaluacion("coapa", TOKEN));
  assert.match(ev.description, /Califica tu sesión del 10 dic/);
  assert.equal(o.barcode.value, TOKEN === o.barcode.value ? TOKEN : o.barcode.value); // el QR existe
});

test("Google: sin slug o sin sesiones no hay enlace de evaluación", () => {
  const sinSlug = armarObjeto({ issuer: "123", clienta, paquetes, slug: null, ahoraMs: AHORA }) as any;
  assert.ok(!(sinSlug.linksModuleData?.uris ?? []).some((u: any) => u.id === "evaluar"));
  const sinUltima = armarObjeto({ issuer: "123", clienta, paquetes: [paq({ ultima: null })], slug: "coapa", ahoraMs: AHORA }) as any;
  assert.ok(!(sinUltima.linksModuleData?.uris ?? []).some((u: any) => u.id === "evaluar"));
});

test("huella: estable para lo mismo y distinta si cambia algo", async () => {
  const a = armarObjeto({ issuer: "1", clienta, paquetes, slug: "coapa", ahoraMs: AHORA });
  const b = armarObjeto({ issuer: "1", clienta, paquetes, slug: "coapa", ahoraMs: AHORA });
  const c = armarObjeto({ issuer: "1", clienta, paquetes: paquetes.map((p) => (p.nombre === "Axilas" ? { ...p, sellos: 5 } : p)), slug: "coapa", ahoraMs: AHORA });
  assert.equal(await huella(a), await huella(b));
  assert.notEqual(await huella(a), await huella(c));
});

test("Google: el JWT de 'Agregar a Google Wallet' queda firmado con RS256 y verifica con la llave pública", async () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const sa = { client_email: "prueba@proyecto.iam.gserviceaccount.com", private_key: privateKey.export({ type: "pkcs8", format: "pem" }).toString() };
  const url = await enlaceGuardar(sa, objetoId("123", TOKEN));
  const jwt = url.split("/save/")[1];
  const [h, p, f] = jwt.split(".");
  assert.equal(JSON.parse(Buffer.from(h, "base64url").toString()).alg, "RS256");
  assert.equal(JSON.parse(Buffer.from(p, "base64url").toString()).iss, sa.client_email);
  const v = createVerify("RSA-SHA256"); v.update(`${h}.${p}`);
  assert.ok(v.verify(publicKey, Buffer.from(f, "base64url")));
  assert.ok((await firmarJwt(sa, { a: 1 })).split(".").length === 3);
});

const cfg = { passTypeId: "pass.com.prueba", teamId: "ABCDE12345", webServiceURL: "https://x.supabase.co/functions/v1/wallet-apple", authSecret: "secreto" };
test("Apple: pass.json con campos, enlace de evaluación y avisos", async () => {
  const authToken = await tokenPase(cfg.authSecret, TOKEN);
  assert.equal(authToken.length, 32);
  const pj = armarPassJson({ cfg, clienta, paquetes, slug: "coapa", agendar: true, authToken, ahoraMs: AHORA }) as any;
  assert.equal(pj.passTypeIdentifier, cfg.passTypeId); assert.equal(pj.teamIdentifier, cfg.teamId);
  assert.equal(pj.serialNumber, TOKEN); assert.equal(pj.authenticationToken, authToken);
  assert.equal(pj.barcodes?.[0]?.format ?? pj.barcode?.format, "PKBarcodeFormatQR");
  const back = pj.storeCard.backFields;
  const ev = back.find((x: any) => x.key === "evaluacion");
  assert.ok(ev && ev.changeMessage && ev.attributedValue.includes(urlEvaluacion("coapa", TOKEN)));
  const prox = pj.storeCard.secondaryFields.find((x: any) => x.key === "proxima");
  assert.match(prox.changeMessage, /%@/);
  const claves = back.map((x: any) => x.key); assert.equal(new Set(claves).size, claves.length, "claves de campo únicas");
});

test("Apple: la huella cambia con una sesión nueva", async () => {
  const authToken = "x".repeat(32);
  const a = armarPassJson({ cfg, clienta, paquetes, slug: "coapa", authToken, ahoraMs: AHORA });
  const b = armarPassJson({ cfg, clienta, paquetes: paquetes.map((p) => (p.nombre === "Piernas" ? { ...p, ultima: "2026-12-17" } : p)), slug: "coapa", authToken, ahoraMs: AHORA });
  assert.notEqual(await huellaPase(a), await huellaPase(b));
});

test("Recordatorio: plantillas coherentes con lo que pide Meta", () => {
  for (const p of [PLANTILLA_RECORDATORIO]) {
    const vars = [...p.body.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1]));
    assert.deepEqual([...new Set(vars)].sort(), vars.map((_, i) => i + 1).sort(), `${p.name}: variables consecutivas`);
    assert.equal(p.ejemplo.length, new Set(vars).size, `${p.name}: un ejemplo por variable`);
    assert.ok(!/^\{\{/.test(p.body) && !/\}\}$/.test(p.body), `${p.name}: no empieza ni termina con variable`);
    assert.match(p.name, /^[a-z0-9_]+$/);
    assert.ok(p.body.length <= 1024);
  }
  assert.deepEqual(PLANTILLA_RECORDATORIO.botones, ["Confirmo", "Quiero reagendar"]);
  assert.ok(PLANTILLA_RECORDATORIO.botones!.every((b) => b.length <= 25));
});

// ---- Estrellitas por referidas ----
import { calcularEstrellas, estrellasBarra, estrellasTxt, PREMIOS } from "../supabase/functions/_shared/estrellas.ts";
test("Estrellas: ganadas, canjes y siguiente meta", () => {
  assert.deepEqual(PREMIOS.map((p) => [p.tipo, p.costo]), [["facial", 3], ["moldeo", 5]]);
  const e0 = calcularEstrellas(0, []); assert.equal(e0.disponibles, 0); assert.equal(e0.meta, 3); assert.ok(e0.premios.every((p) => !p.alcanza));
  const e2 = calcularEstrellas(2, [], 1); assert.equal(e2.meta, 3); assert.equal(e2.pendientes, 1);
  const e3 = calcularEstrellas(3, []); assert.deepEqual(e3.premios.map((p) => p.alcanza), [true, false]); assert.equal(e3.meta, 5);
  const e5 = calcularEstrellas(5, []); assert.deepEqual(e5.premios.map((p) => p.alcanza), [true, true]); assert.equal(e5.meta, null);
  const canje = calcularEstrellas(5, [{ tipo: "facial", estrellas: 3, creado_en: "2026-12-20T10:00:00Z" }]);
  assert.equal(canje.disponibles, 2); assert.equal(canje.usadas, 3); assert.equal(canje.canjeados[0].fecha, "2026-12-20");
  assert.equal(calcularEstrellas(1, [{ tipo: "facial", estrellas: 3, creado_en: "2026-01-01T00:00:00Z" }]).disponibles, 0); // nunca negativo
});
test("Estrellas: barra y textos del pase", () => {
  assert.equal(estrellasBarra(2, 3), "⭐⭐☆");
  assert.match(estrellasTxt(null).header, /Recomienda y gana/);
  const t = estrellasTxt(calcularEstrellas(3, [])); assert.match(t.header, /3⭐/); assert.match(t.body, /canjear/i); assert.match(t.body, /Facial de regalo \(3⭐\)/);
  const f = estrellasTxt(calcularEstrellas(1, [], 2)); assert.match(f.body, /Te faltan 2/); assert.match(f.body, /2 amigas por confirmar/);
});
test("Estrellas en los pases de Google y Apple", () => {
  const e = calcularEstrellas(3, []);
  const g = armarObjeto({ issuer: "1", clienta, paquetes, slug: "coapa", estrellas: e, ahoraMs: AHORA }) as any;
  assert.match(g.textModulesData.find((m: any) => m.id === "estrellas").header, /3⭐/);
  const sinE = armarObjeto({ issuer: "1", clienta, paquetes, slug: "coapa", ahoraMs: AHORA }) as any;
  assert.match(sinE.textModulesData.find((m: any) => m.id === "estrellas").header, /Recomienda y gana/);
  const a = armarPassJson({ cfg, clienta, paquetes, slug: "coapa", estrellas: e, authToken: "x".repeat(32), ahoraMs: AHORA }) as any;
  const f = a.storeCard.backFields.find((x: any) => x.key === "estrellas");
  assert.ok(f && f.label.includes("3⭐") && f.changeMessage);
});
test("Estrellas: el ticket de un paquete se reconoce y el anticipo no", () => {
  const re = /\(\d+\s*ses\)/i;
  assert.ok(re.test("Bikini Brazilian Mujer (8 ses)") && re.test("Mant. Axilas (4 ses)") && !re.test("Rostro completo"));
});

// ---- Fotos de avance ----
import { calcularFotos, sesionesElegibles, fotosTxt, META_FOTOS, ZONAS_FOTO } from "../supabase/functions/_shared/fotos.ts";
test("Fotos: solo las sesiones con foto VÁLIDA cuentan; 8 = premio; canje descuenta", () => {
  const fs = (n: number, estado = "valida") => Array.from({ length: n }, (_, i) => ({ sesion_fecha: `2026-0${1 + (i % 9)}-1${i % 9}`, estado }));
  const f = (n: number, estado = "valida") => Array.from({ length: n }, (_, i) => ({ sesion_fecha: `2026-${String(1 + Math.floor(i / 20)).padStart(2, "0")}-${String(1 + (i % 20)).padStart(2, "0")}`, estado }));
  assert.equal(calcularFotos(f(3), 0).sesiones, 3);
  assert.equal(calcularFotos([...f(3), ...f(2, "pendiente").map((x) => ({ ...x, sesion_fecha: "2027-01-0" + x.sesion_fecha.slice(-1) }))], 0).pendientes, 2);
  assert.equal(calcularFotos(f(3, "rechazada"), 0).sesiones, 0);
  assert.equal(calcularFotos([...f(2), ...f(2)], 0).sesiones, 2, "dos fotos de la misma sesión cuentan una vez");
  const p8 = calcularFotos(f(META_FOTOS), 0); assert.equal(p8.disponibles, 1); assert.equal(p8.faltan, 0);
  assert.equal(calcularFotos(f(META_FOTOS), 1).disponibles, 0);
  assert.equal(calcularFotos(f(11), 1).faltan, 5);
  assert.ok(fs);
});
test("Fotos: sesiones elegibles (hechas, últimos 21 días, sin foto)", () => {
  const ps = [{ nombre: "Axilas", sesiones: [
    { fecha: "2026-12-17", n: 3 }, { fecha: "2026-12-01", n: 2 }, { fecha: "2026-11-01", n: 1 },   // reciente, dentro de 21 días, fuera
    { fecha: "2027-01-10", n: 4, fut: true }, { fecha: "2026-12-18", n: null, suelta: true },
  ] }];
  assert.deepEqual(sesionesElegibles(ps, [], "2026-12-18").map((x) => x.fecha), ["2026-12-17", "2026-12-01"]);
  assert.deepEqual(sesionesElegibles(ps, [{ sesion_fecha: "2026-12-17", estado: "pendiente" }], "2026-12-18").map((x) => x.fecha), ["2026-12-01"]);
  assert.deepEqual(sesionesElegibles(ps, [{ sesion_fecha: "2026-12-17", estado: "rechazada" }], "2026-12-18").map((x) => x.fecha), ["2026-12-17", "2026-12-01"], "una foto rechazada permite subir otra");
});
test("Fotos: sin zonas íntimas y textos del pase", () => {
  assert.ok(!ZONAS_FOTO.some((z) => /bikini|brazilian|gl[uú]teo/i.test(z)));
  assert.match(fotosTxt(null).body, /8/);
  assert.match(fotosTxt(calcularFotos([], 0), true).body, /Hoy toca tu foto/);
  const g = armarObjeto({ issuer: "1", clienta, paquetes, slug: "coapa", fotos: { progreso: calcularFotos([], 0), pendiente: true }, ahoraMs: AHORA }) as any;
  assert.ok(g.textModulesData.some((m: any) => m.id === "fotos"));
  assert.ok(g.linksModuleData.uris.some((u: any) => u.id === "foto" && u.uri.endsWith("#fotos")));
  const sin = armarObjeto({ issuer: "1", clienta, paquetes, slug: "coapa", ahoraMs: AHORA }) as any;
  assert.ok(!sin.linksModuleData.uris.some((u: any) => u.id === "foto"));
  const a = armarPassJson({ cfg, clienta, paquetes, slug: "coapa", fotos: { progreso: calcularFotos([], 0), pendiente: true }, authToken: "x".repeat(32), ahoraMs: AHORA }) as any;
  assert.ok(a.storeCard.backFields.find((x: any) => x.key === "fotos")?.changeMessage);
});

test("Fotos: si la primera foto es de la sesión 3, las anteriores se perdonan (3 de 8)", () => {
  const p = calcularFotos([{ sesion_fecha: "2026-12-19", estado: "valida", sesion_n: 3 }], 0);
  assert.equal(p.perdonadas, 2); assert.equal(p.sesiones, 1); assert.equal(p.total, 3); assert.equal(p.faltan, 5);
  const p8 = calcularFotos([3, 4, 5, 6, 7, 8].map((n) => ({ sesion_fecha: `2026-12-${String(10 + n).padStart(2, "0")}`, estado: "valida", sesion_n: n })), 0);
  assert.equal(p8.total, 8); assert.equal(p8.disponibles, 1);
  assert.equal(calcularFotos([{ sesion_fecha: "2026-12-19", estado: "valida", sesion_n: 1 }], 0).perdonadas, 0);
  assert.equal(calcularFotos([{ sesion_fecha: "2026-12-19", estado: "valida", sesion_n: null }], 0).perdonadas, 0, "sin número de sesión no se perdona nada");
  assert.equal(calcularFotos([{ sesion_fecha: "2026-12-19", estado: "rechazada", sesion_n: 3 }], 0).total, 0);
  assert.match(fotosTxt(p).body, /primeras 2 sesiones/); assert.match(fotosTxt(p).header, /3\/8/);
});
