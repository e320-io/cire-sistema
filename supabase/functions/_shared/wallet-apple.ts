// Pase de Apple Wallet (.pkpass) de la tarjeta de lealtad: contenido, manifiesto, firma PKCS#7 y empaquetado.
// Las librerías (node-forge y fflate) se inyectan desde la función para poder probar este módulo en Node sin Deno.
import { citaAbierta, corta, cuentaTxt, DOMINIO_EQUIPO, DOMINIO_PUBLICO, FONDO, FONDO_NEUTRO, ordenarPaquetes, sellosTxt, ultimaSesion, urlEvaluacion, type ClientaFila, type PaqueteFila } from "./wallet-pase.ts";
import { estrellasTxt, type Estrellas } from "./estrellas.ts";
import { fotosTxt, type FotosPase } from "./fotos.ts";
import { IMAGENES } from "./wallet-apple-imagenes.ts";

const hexRgb = (h: string) => { const n = parseInt(h.slice(1), 16); return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`; };
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

export interface ConfigApple { passTypeId: string; teamId: string; webServiceURL: string; authSecret: string }

// Token de autenticación del pase (lo guarda Wallet y lo manda al pedir actualizaciones). Sin base de datos: sale de la clave secreta + el número de serie.
export async function hmacHex(secret: string, texto: string) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(texto)));
}
export const tokenPase = async (secret: string, serial: string) => (await hmacHex(secret, "apple:" + serial)).slice(0, 32);

export function armarPassJson(a: { cfg: ConfigApple; clienta: ClientaFila; paquetes: PaqueteFila[]; slug?: string | null; agendar?: boolean; estrellas?: Estrellas | null; fotos?: FotosPase | null; authToken: string; ahoraMs?: number }) {
  const { cfg, clienta, slug } = a;
  const { activos, completos } = ordenarPaquetes(a.paquetes, a.ahoraMs);
  const primero = activos[0];
  const fondo = FONDO[clienta.sucursal] ?? FONDO_NEUTRO;
  const nombre = String(clienta.nombre).split(/\s+/)[0];
  const proxima = primero?.proxima ? `${primero.proxima.n != null ? `S${primero.proxima.n} · ` : ""}${corta(primero.proxima.fecha)}` : primero && citaAbierta(primero) ? "Por agendar" : "—";

  const atras = activos.slice(0, 8).map((p, i) => ({
    key: `paq${i + 1}`, label: p.nombre + (p.mant ? " (mantenimiento)" : p.regalo ? " (regalo)" : ""),
    value: `${sellosTxt(p.sellos, p.total && !p.total_supuesto ? p.total : null)}  ${cuentaTxt(p)}\n` +
      (p.proxima ? `Próxima: ${p.proxima.n != null ? `sesión ${p.proxima.n} · ` : ""}${corta(p.proxima.fecha)}` : citaAbierta(p) ? "Cita abierta: agenda tu siguiente sesión" : ""),
  })).map((f) => ({ ...f, value: f.value.trim() }));
  if (completos.length) atras.push({ key: "completos", label: "Paquetes completos 🎉", value: completos.slice(0, 4).map((p) => p.nombre).join(" · ") });
  { const e = estrellasTxt(a.estrellas); atras.push({ key: "estrellas", label: e.header, value: e.body, ...(a.estrellas && a.estrellas.ganadas > 0 ? { changeMessage: "Tus estrellas: %@" } : {}) } as typeof atras[number]); }
  { const f = fotosTxt(a.fotos?.progreso, !!a.fotos?.pendiente); atras.push({ key: "fotos", label: f.header, value: f.body + `\n${DOMINIO_PUBLICO}/tarjeta/${clienta.token}#fotos`, ...(a.fotos?.pendiente ? { changeMessage: "📸 Hoy toca tu foto de avance" } : {}) } as typeof atras[number]); }
  atras.push({ key: "ver", label: "Mi tarjeta completa", value: `${DOMINIO_PUBLICO}/tarjeta/${clienta.token}` });
  if (a.agendar && slug && activos.some(citaAbierta)) atras.push({ key: "agendar", label: "Agendar mi siguiente sesión", value: `${DOMINIO_PUBLICO}/agendar/${slug}?t=${clienta.token}` });

  // Evaluación de la sesión: el valor lleva la fecha de la última sesión, así que cambia en cada sesión nueva y Wallet muestra el aviso (changeMessage)
  const ult = ultimaSesion(a.paquetes);
  const evaluacion = slug && ult ? (() => { const txt = `Sesión del ${corta(ult)} · califícanos`; const url = urlEvaluacion(slug, clienta.token);
    return { key: "evaluacion", label: "¿Cómo te fue?", value: txt, attributedValue: `<a href='${url}'>${txt}</a>`, changeMessage: "¿Cómo te fue en tu sesión de hoy? Cuéntanos en un toque." }; })() : null;
  if (evaluacion) atras.unshift(evaluacion as typeof atras[number]);

  const qr = { format: "PKBarcodeFormatQR", message: `${DOMINIO_EQUIPO}/r/${clienta.token}`, messageEncoding: "iso-8859-1", altText: "Muéstralo en recepción" };
  return {
    formatVersion: 1,
    passTypeIdentifier: cfg.passTypeId,
    teamIdentifier: cfg.teamId,
    serialNumber: clienta.token,
    organizationName: "CIRE Depilación",
    description: "Tarjeta de sesiones CIRE",
    logoText: `CIRE ${clienta.sucursal}`,
    backgroundColor: hexRgb(fondo),
    foregroundColor: "rgb(255, 255, 255)",
    labelColor: "rgb(235, 225, 240)",
    webServiceURL: cfg.webServiceURL,
    authenticationToken: a.authToken,
    barcodes: [qr],
    barcode: qr,
    storeCard: {
      headerFields: [{ key: "hola", label: "HOLA", value: nombre }],
      primaryFields: [primero
        ? { key: "principal", label: primero.nombre.toUpperCase(), value: cuentaTxt(primero) }
        : { key: "principal", label: "TARJETA DE SESIONES", value: "Sin paquetes en curso" }],
      secondaryFields: primero ? [
        { key: "sellos", label: "SELLOS", value: sellosTxt(primero.sellos, primero.total && !primero.total_supuesto ? primero.total : null) },
        { key: "proxima", label: "PRÓXIMA CITA", value: proxima, textAlignment: "PKTextAlignmentRight", changeMessage: "Tu próxima sesión: %@" },
      ] : [],
      auxiliaryFields: activos.length > 1 ? [{ key: "otros", label: "OTROS PAQUETES", value: `${activos.length - 1} más · ver al reverso` }] : [],
      backFields: atras,
    },
  };
}

// Resumen del contenido (sin los datos fijos): sirve para saber si el pase cambió y hay que avisar a los teléfonos
export async function huellaPase(passJson: Record<string, unknown>) {
  const { authenticationToken: _a, ...resto } = passJson;
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(resto))));
}

const aBytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const b64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

// deno-lint-ignore no-explicit-any
export async function construirPkpass(a: { forge: any; zipSync: (f: Record<string, Uint8Array>, o?: unknown) => Uint8Array; passJson: Record<string, unknown>; certPem: string; keyPem: string; wwdrPem: string }) {
  const { forge } = a;
  const archivos: Record<string, Uint8Array> = { "pass.json": new TextEncoder().encode(JSON.stringify(a.passJson)) };
  for (const [n, v] of Object.entries(IMAGENES)) archivos[n] = b64(v);
  // manifest.json: SHA-1 de cada archivo
  const manifest: Record<string, string> = {};
  for (const [n, bytes] of Object.entries(archivos)) manifest[n] = hex(await crypto.subtle.digest("SHA-1", bytes));
  const manifestBytes = new TextEncoder().encode(JSON.stringify(manifest));
  archivos["manifest.json"] = manifestBytes;
  // signature: PKCS#7 desprendida con el certificado del Pass Type ID + el WWDR de Apple
  const cert = forge.pki.certificateFromPem(a.certPem), wwdr = forge.pki.certificateFromPem(a.wwdrPem), key = forge.pki.privateKeyFromPem(a.keyPem);
  const p7 = forge.pkcs7.createSignedData();
  p7.content = new forge.util.ByteStringBuffer(String.fromCharCode(...manifestBytes));
  p7.addCertificate(wwdr); p7.addCertificate(cert);
  p7.addSigner({ key, certificate: cert, digestAlgorithm: forge.pki.oids.sha256,
    authenticatedAttributes: [{ type: forge.pki.oids.contentType, value: forge.pki.oids.data }, { type: forge.pki.oids.messageDigest }, { type: forge.pki.oids.signingTime, value: new Date() }] });
  p7.sign({ detached: true });
  archivos["signature"] = aBytes(forge.asn1.toDer(p7.toAsn1()).getBytes());
  return a.zipSync(archivos, { level: 0 });
}
