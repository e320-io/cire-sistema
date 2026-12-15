// Domicilio de la clienta capturado por el equipo (expediente): formato, ubicación en el mapa (OpenStreetMap) y guardado.
// El equipo escribe el domicilio; el PUNTO en el mapa lo calcula OpenStreetMap al guardar y solo se acepta si pasa validaciones
// (la calle encontrada se parece a la escrita, la zona coincide y queda a ≤ 50 km de la sucursal). Si no se encuentra, el texto se guarda igual.

export const ESTADOS = ["Ciudad de México", "Estado de México", "Otro"];
export const ALCALDIAS = ["Álvaro Obregón", "Azcapotzalco", "Benito Juárez", "Coyoacán", "Cuajimalpa de Morelos", "Cuauhtémoc", "Gustavo A. Madero", "Iztacalco", "Iztapalapa",
  "La Magdalena Contreras", "Miguel Hidalgo", "Milpa Alta", "Tláhuac", "Tlalpan", "Venustiano Carranza", "Xochimilco",
  "Naucalpan de Juárez", "Tlalnepantla de Baz", "Ecatepec de Morelos", "Atizapán de Zaragoza", "Huixquilucan", "Nezahualcóyotl", "Chimalhuacán", "Chicoloapan", "Texcoco",
  "Tultitlán", "Cuautitlán", "Cuautitlán Izcalli", "Coacalco de Berriozábal", "Tecámac", "Nicolás Romero", "Toluca", "Metepec", "Chalco", "Valle de Chalco Solidaridad",
  "Ixtapaluca", "La Paz", "Tepotzotlán", "Tultepec", "Zumpango", "Lerma", "San Mateo Atenco", "Zinacantepec"];

const CAMPOS = ["direccion", "colonia", "alcaldia", "estado", "cp"];
export const domicilioVacio = () => ({ direccion: "", colonia: "", alcaldia: "", estado: "Ciudad de México", cp: "" });
export const domicilioDe = (c) => ({ direccion: c?.direccion || "", colonia: c?.colonia || "", alcaldia: c?.alcaldia || "", estado: c?.estado || "Ciudad de México", cp: c?.cp || "" });
export const domicilioIgual = (a, b) => CAMPOS.every((k) => String(a?.[k] || "").trim() === String(b?.[k] || "").trim());
// ¿Escribieron algo? (el estado viene preseleccionado, no cuenta)
export const hayDomicilio = (d) => ["direccion", "colonia", "alcaldia", "cp"].some((k) => String(d?.[k] || "").trim());
export const cpValido = (cp) => !String(cp || "").trim() || /^\d{5}$/.test(String(cp).trim());
export const domicilioTexto = (c) => [c?.direccion, c?.colonia, c?.cp && `C.P. ${c.cp}`, c?.alcaldia].filter(Boolean).join(", ");

// ── Ubicación en el mapa ──
const SUC = { Coapa: [19.3054, -99.1271], Polanco: [19.4316, -99.1788], Valle: [19.3863, -99.1694], Metepec: [19.2680, -99.5746], Oriente: [19.3987, -99.0976] };
const km = ([a, b], [c, d]) => { const r = Math.PI / 180, x = (d - b) * r * Math.cos(((a + c) / 2) * r), y = (c - a) * r; return Math.sqrt(x * x + y * y) * 6371; };
const sinAcento = (s) => String(s || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const lev = (a, b) => { const m = a.length, n = b.length, d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 1; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[m][n]; };
const VACIAS = new Set(["calle", "avenida", "privada", "cerrada", "colonia", "ciudad", "mexico", "estado", "edo", "del", "los", "las", "norte", "sur", "oriente", "poniente", "andador", "calzada", "boulevard", "bulevard", "residencial", "fraccionamiento", "unidad", "conjunto", "primera", "segunda", "tercera", "cdmx", "cdad", "cda", "priv", "gral"]);
const claves = (t) => sinAcento(t).replace(/[^a-z\s]/g, " ").split(/\s+/).filter((w) => w.length >= 4 && !VACIAS.has(w));
const parecido = (a, b) => { const q = claves(a), f = claves(b); if (!q.length || !f.length) return 0;
  return q.filter((w) => f.some((x) => lev(w, x) <= (w.length >= 10 ? 3 : w.length >= 8 ? 2 : w.length >= 5 ? 1 : 0))).length / q.length; };
const PREFIJOS = /\b(calle|avenida|av|c|cda|cerrada|privada|priv|andador|calzada|boulevard|bulevard|blvd|callejon|circuito|prolongacion|prol|norte|nte|sur|oriente|ote|poniente|pte)\b\.?/g;
const compacto = (t) => sinAcento(t).replace(PREFIJOS, " ").replace(/[^a-z]/g, "");
const contiene = (a, b) => { const x = compacto(a), y = compacto(b); return x.length >= 4 && (y.includes(x) || (y.length >= 4 && x.includes(y))) ? 1 : 0; };
const precision = (r) => { const t = r.addresstype || "", c = r.category || r.class || "";
  if (["house", "building", "road", "residential", "pedestrian", "tertiary", "secondary", "primary", "service", "unclassified"].includes(t) || c === "highway" || c === "building") return "calle";
  return ["suburb", "neighbourhood", "quarter", "village", "hamlet"].includes(t) ? "colonia" : "alcaldia"; };

let ultima = 0;
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
async function nominatim(q) {
  const espera = 1100 - (Date.now() - ultima); if (espera > 0) await esperar(espera); // política de uso de Nominatim: máx. 1 consulta por segundo
  ultima = Date.now();
  const url = "https://nominatim.openstreetmap.org/search?" + new URLSearchParams({ q, format: "jsonv2", addressdetails: "1", limit: "3", countrycodes: "mx",
    viewbox: "-99.75,19.80,-98.80,19.00", bounded: "1", "accept-language": "es" });
  const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error("Nominatim " + r.status);
  return r.json();
}

// Devuelve { ok:true, lat, lng, geo_precision, encontrado } o { ok:false, motivo }
export async function geocodificarDomicilio(dom, sucursalNombre) {
  const calle = String(dom.direccion || "").trim(), col = String(dom.colonia || "").trim(), alc = String(dom.alcaldia || "").trim();
  const cp = String(dom.cp || "").trim(), est = dom.estado === "Otro" ? "" : String(dom.estado || "").trim();
  if (!col && !alc && !cp) return { ok: false, motivo: "falta la colonia, la alcaldía o el C.P. para saber dónde buscar" };
  const zona = [col, alc].filter(Boolean).join(" ");
  const intentos = [];
  if (calle) {
    intentos.push({ q: [calle, col, [cp, alc].filter(Boolean).join(" "), est, "México"].filter(Boolean).join(", "), nivel: "calle" });
    if (cp) intentos.push({ q: [calle, cp, alc, est, "México"].filter(Boolean).join(", "), nivel: "calle" });
  }
  intentos.push({ q: [col, cp, alc, est, "México"].filter(Boolean).join(", "), nivel: "zona" });
  for (const { q, nivel } of intentos) {
    for (const r of await nominatim(q)) {
      const a = r.address || {}, pr = precision(r);
      if (nivel === "calle") {
        const calleOSM = a.road || a.pedestrian || r.name || "";
        if (pr !== "calle" || Math.max(parecido(calle, calleOSM), contiene(calle, calleOSM)) < 0.6) continue;
      }
      // la zona debe coincidir: mismo C.P. o la colonia/alcaldía escrita aparece en lo que devuelve el mapa
      const okZona = (cp && a.postcode === cp) || (zona && parecido(zona, r.display_name) >= 0.4);
      if (!okZona) continue;
      const lat = +r.lat, lng = +r.lon;
      if (SUC[sucursalNombre] && km(SUC[sucursalNombre], [lat, lng]) > 50) continue;
      // soloZona: escribieron una calle pero no se encontró; el punto es el de la colonia/zona (aproximado)
      return { ok: true, lat: +lat.toFixed(6), lng: +lng.toFixed(6), geo_precision: nivel === "calle" ? "calle" : pr === "calle" ? "colonia" : pr, soloZona: !!calle && nivel === "zona", encontrado: String(r.display_name).slice(0, 100) };
    }
  }
  return { ok: false, motivo: calle ? "no se encontró esa calle en esa zona; revisa la ortografía, la colonia y el C.P." : "no se encontró la colonia" };
}

const TXT_PRECISION = { calle: "ubicada en el mapa (calle)", colonia: "ubicada en el mapa (centro de la colonia)", alcaldia: "ubicada en el mapa (solo la zona)" };

// Guarda el domicilio en la ficha (clientas) y calcula su punto en el mapa. Si no se encuentra el punto, el texto se guarda igual.
export async function guardarDomicilio(supabase, { clientaId, dom, usuario, sucursalNombre }) {
  const d = Object.fromEntries(CAMPOS.map((k) => [k, String(dom[k] || "").trim()]));
  let geo;
  try { geo = await geocodificarDomicilio(d, sucursalNombre); } catch { geo = { ok: false, motivo: "no se pudo consultar el mapa en este momento" }; }
  const ahora = new Date().toISOString();
  const base = { direccion: d.direccion || null, colonia: d.colonia || null, alcaldia: d.alcaldia || null, estado: d.estado === "Otro" ? null : d.estado || null, cp: d.cp || null,
    geo_fuente: "equipo", geo_actualizado: ahora, domicilio_capturado_por: usuario || null, domicilio_capturado_en: ahora };
  const patch = geo.ok ? { ...base, lat: geo.lat, lng: geo.lng, geo_precision: geo.geo_precision } : { ...base, lat: null, lng: null, geo_precision: "sin_ubicar" };
  const { error } = await supabase.from("clientas").update(patch).eq("id", clientaId);
  if (error) throw new Error(error.message);
  return { ok: true, ubicada: geo.ok, precision: geo.geo_precision || null, soloZona: !!geo.soloZona,
    mensaje: !geo.ok ? "Domicilio guardado, pero no se pudo ubicar en el mapa: " + geo.motivo
      : geo.soloZona ? "Domicilio guardado. No se encontró la calle en el mapa: quedó ubicada solo por la zona (aproximada). Revisa la ortografía de la calle, la colonia y el C.P."
      : "Domicilio guardado y " + TXT_PRECISION[geo.geo_precision] };
}
