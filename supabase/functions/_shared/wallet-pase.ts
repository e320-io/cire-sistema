// Pase de Google Wallet de la tarjeta de lealtad: arma el objeto (UN pase por clienta) y firma el enlace "Agregar a Google Wallet".
// Sin dependencias de Deno: se puede probar en Node.

import { estrellasTxt, type Estrellas } from "./estrellas.ts";
import { fotosTxt, type FotosPase } from "./fotos.ts";
export const DOMINIO_PUBLICO = "https://ciredepilacion.com";
export const DOMINIO_EQUIPO = "https://ciredepilacion.com/sistema";
export const ORIGENES = ["https://ciredepilacion.com", "https://sistema.ciredepilacion.com", "https://agenda.ciredepilacion.com"];

// Mismo fondo por sucursal que la tarjeta web (TarjetaPublica.jsx)
export const FONDO: Record<string, string> = { Coapa: "#4B2380", Valle: "#A04566", Oriente: "#9B3A6A", Polanco: "#8B3F82", Metepec: "#0F7F7D" };
export const FONDO_NEUTRO = "#6D1736";
const MES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
export const corta = (f: string) => { const [y, m, d] = String(f).slice(0, 10).split("-"); return `${+d} ${MES[+m - 1]}${y !== String(new Date().getFullYear()) ? " " + y : ""}`; };
const sinAc = (t: string) => String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
const loc = (value: string) => ({ defaultValue: { language: "es-MX", value } });

export interface PaqueteFila { nombre: string; estado: string; sellos: number; total: number | null; total_supuesto?: boolean; mant?: boolean; regalo?: boolean; proxima?: { fecha: string; n?: number | null } | null; ultima?: string | null }
export interface ClientaFila { nombre: string; sucursal: string; token: string }

export const claseId = (issuer: string, sucursal: string) => `${issuer}.cire_tarjeta_${sinAc(sucursal)}`;
export const objetoId = (issuer: string, token: string) => `${issuer}.t_${token}`;

// ✓✓✓○○○○○  (máx. 16)
export function sellosTxt(n: number, tot: number | null) {
  if (!tot) return "✓".repeat(Math.min(Math.max(n, 0), 16)) + (n > 0 ? " ?" : "?");
  const t = Math.min(tot, 16);
  return "✓".repeat(Math.min(n, t)) + "○".repeat(Math.max(t - n, 0));
}

// Paquetes que se muestran (mismo criterio que la tarjeta web: activos y completos recientes; los inactivos no)
export function visibles(ps: PaqueteFila[], ahoraMs = Date.now()) {
  return ps.filter((p) => p.estado !== "inactivo" && !(p.estado === "completo" && p.ultima && ahoraMs - Date.parse(p.ultima) > 150 * 864e5));
}

// Activos ordenados por la próxima cita más cercana (los sin cita al final) y completos recientes
export function ordenarPaquetes(todos: PaqueteFila[], ahoraMs = Date.now()) {
  const ps = visibles(todos, ahoraMs);
  const activos = ps.filter((p) => p.estado === "activo").sort((x, y) => {
    const fx = x.proxima?.fecha ?? "9999", fy = y.proxima?.fecha ?? "9999";
    return fx === fy ? String(y.ultima ?? "").localeCompare(String(x.ultima ?? "")) : fx.localeCompare(fy);
  });
  return { activos, completos: ps.filter((p) => p.estado === "completo") };
}
export const cuentaTxt = (p: PaqueteFila) => (p.total && !p.total_supuesto ? `${p.sellos} de ${p.total}` : `${p.sellos} ${p.sellos === 1 ? "sesión" : "sesiones"}`);
export const citaAbierta = (p: PaqueteFila) => p.estado === "activo" && !!p.total && !p.proxima && p.sellos < p.total;

// Fecha (AAAA-MM-DD) de la última sesión realizada: la más reciente de sus paquetes que ya pasó
export function ultimaSesion(ps: PaqueteFila[], hoy = new Date().toISOString().slice(0, 10)) {
  const f = ps.map((p) => String(p.ultima ?? "").slice(0, 10)).filter((x) => x && x <= hoy).sort();
  return f.length ? f[f.length - 1] : null;
}
// Enlace de la evaluación de la sesión: lleva el código de la tarjeta para saber quién calificó
export const urlEvaluacion = (slug: string, token: string) => `${DOMINIO_PUBLICO}/opinion/${slug}?t=${token}`;

export function armarObjeto(a: { issuer: string; clienta: ClientaFila; paquetes: PaqueteFila[]; slug?: string | null; agendar?: boolean; estrellas?: Estrellas | null; fotos?: FotosPase | null; ahoraMs?: number }) {
  const { issuer, clienta, slug } = a;
  const { activos, completos } = ordenarPaquetes(a.paquetes, a.ahoraMs);
  const cuenta = cuentaTxt, abierta = citaAbierta;
  const primero = activos[0];
  const modulos = activos.slice(0, 6).map((p, i) => ({
    id: `p${i + 1}`,
    header: p.nombre + (p.mant ? " (mantenimiento)" : p.regalo ? " (regalo)" : ""),
    body: (`${sellosTxt(p.sellos, p.total && !p.total_supuesto ? p.total : null)}  ${cuenta(p)}\n` +
      (p.proxima ? `Próxima: ${p.proxima.n != null ? `sesión ${p.proxima.n} · ` : ""}${corta(p.proxima.fecha)}` : abierta(p) ? "Cita abierta: agenda tu siguiente sesión" : "")).trim(),
  }));
  { const e = estrellasTxt(a.estrellas); modulos.push({ id: "estrellas", header: e.header, body: e.body }); }
  { const f = fotosTxt(a.fotos?.progreso, !!a.fotos?.pendiente); modulos.push({ id: "fotos", header: f.header, body: f.body }); }
  if (completos.length) modulos.push({ id: "completos", header: "Paquetes completos 🎉", body: completos.slice(0, 4).map((p) => p.nombre).join(" · ") });

  const uris = [{ id: "ver", uri: `${DOMINIO_PUBLICO}/tarjeta/${clienta.token}`, description: "Ver mi tarjeta completa" }];
  if (a.agendar && slug && activos.some(abierta)) uris.push({ id: "agendar", uri: `${DOMINIO_PUBLICO}/agendar/${slug}?t=${clienta.token}`, description: "Agendar mi siguiente sesión" });

  if (a.fotos?.pendiente) uris.push({ id: "foto", uri: `${DOMINIO_PUBLICO}/tarjeta/${clienta.token}#fotos`, description: "Subir mi foto de avance 📸" });
  const ult = ultimaSesion(a.paquetes);
  if (slug && ult) uris.push({ id: "evaluar", uri: urlEvaluacion(slug, clienta.token), description: `Califica tu sesión del ${corta(ult)}` });
  const nombre = String(clienta.nombre).split(/\s+/)[0];
  return {
    id: objetoId(issuer, clienta.token),
    classId: claseId(issuer, clienta.sucursal),
    state: "ACTIVE",
    hexBackgroundColor: FONDO[clienta.sucursal] ?? FONDO_NEUTRO,
    cardTitle: loc(`CIRE ${clienta.sucursal}`),
    subheader: loc(`Hola, ${nombre}`),
    header: loc(primero ? `${primero.nombre} · ${cuenta(primero)}` : "Tarjeta de sesiones"),
    textModulesData: modulos.length ? modulos : [{ id: "vacio", header: "Sin paquetes en curso", body: "Cuando tengas uno, aquí verás tus sellos." }],
    linksModuleData: { uris },
    // El mismo código que la tarjeta web: recepción lo escanea para cerrar la sesión
    barcode: { type: "QR_CODE", value: `${DOMINIO_EQUIPO}/r/${clienta.token}`, alternateText: "Muéstralo en recepción" },
  };
}

export async function huella(o: unknown) {
  const { id: _i, classId: _c, ...resto } = o as Record<string, unknown>;
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(resto)));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// ---------- JWT RS256 (llave de la cuenta de servicio) ----------
const b64u = (b: ArrayBuffer | string) => { const u = typeof b === "string" ? new TextEncoder().encode(b) : new Uint8Array(b); let t = ""; u.forEach((c) => (t += String.fromCharCode(c))); return btoa(t).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
export async function firmarJwt(sa: { client_email: string; private_key: string }, claims: Record<string, unknown>) {
  const head = b64u(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const cuerpo = b64u(JSON.stringify({ iss: sa.client_email, iat: Math.floor(Date.now() / 1000), ...claims }));
  const der = Uint8Array.from(atob(sa.private_key.replace(/-----[^-]+-----/g, "").replace(/\s/g, "")), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(`${head}.${cuerpo}`));
  return `${head}.${cuerpo}.${b64u(sig)}`;
}
// Enlace "Agregar a Google Wallet" que referencia un objeto que ya existe en Google
export async function enlaceGuardar(sa: { client_email: string; private_key: string }, objetoIdStr: string) {
  const jwt = await firmarJwt(sa, { aud: "google", typ: "savetowallet", origins: ORIGENES, payload: { genericObjects: [{ id: objetoIdStr }] } });
  return `https://pay.google.com/gp/v/save/${jwt}`;
}
