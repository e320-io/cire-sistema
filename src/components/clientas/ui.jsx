// Piezas compartidas de la pestaña Clientas: estados de la clienta, formato y estilos.
import { COLORES } from "../../lib/constantes.js";
// Color de texto por sucursal: el azul de Coapa casi no se lee sobre fondo oscuro, ahí se aclara
export const colorSuc = (s, light) => (!light && s === "Coapa" ? "#8F89FF" : COLORES[s]);
export const norm = (v) => String(v ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
// El título del evento del calendario trae emojis de estado (🧊 💰 🔁 ✅) pegados al nombre; se quitan al mostrar (en algunos equipos salen como un cuadro vacío).
export const nombreLimpio = (n) => String(n || "").replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\u{FE0F}\u{200D}\u{20E3}]/gu, "").replace(/\s+/g, " ").trim();
export const pct = (n, d) => (d ? Math.round((n / d) * 100) : 0);
export const fechaCorta = (f) => {
  if (!f) return "";
  const d = new Date(f + "T00:00:00");
  return d.toLocaleDateString("es-MX", { day: "numeric", month: "short" }).replace(".", "") + (d.getFullYear() !== new Date().getFullYear() ? " " + String(d.getFullYear()).slice(2) : "");
};
export const zonaDe = (c) => c.colonia || c.alcaldia || "";

// Estado de seguimiento de una clienta (lo que importa a recepción):
//  agendada = paquete activo con próxima cita · sin_cita = paquete activo SIN próxima cita (hay que agendarla) · sin_paquete = nada activo.
export function estadoDe(c) {
  if (c.historica) return "antigua"; // clienta del POS que no está en el calendario
  if (c.n_paquetes_activos > 0) return c.proxima_cita ? "agendada" : "sin_cita";
  return "sin_paquete";
}
export const ESTADO = {
  agendada: { l: "Agendada", c: "#10b981" },
  sin_cita: { l: "Sin próxima cita", c: "#f59e0b" },
  sin_paquete: { l: "Sin paquete activo", c: "#94a3b8" },
  antigua: { l: "Antigua (fuera del calendario)", c: "#64748b" },
};
// Paquetes de la clienta (un elemento por paquete, nunca sumados). total = null en mantenimiento (no tiene tope de sesiones).
export const paqActivos = (c) => (c.paquetes || []).filter((p) => p.estado === "activo");
export const textoSellos = (p) => (p.total ? `${p.sellos} de ${p.total}` : `${p.sellos} ${p.sellos === 1 ? "sesión" : "sesiones"}`);
// "Por terminar" = algún paquete activo al que le quedan 2 sesiones o menos.
export const porTerminar = (c) => paqActivos(c).some((p) => p.total && p.total - p.sellos <= 2);
// Posible upsell a Cuerpo completo: tiene un paquete de láser activo por zonas (no cuerpo completo, no mantenimiento) con 3 o más sesiones
// y todavía no tiene un Cuerpo completo activo.
const esCuerpoCompleto = (p) => norm(p.nombre).includes("cuerpo completo");
export const paqUpsell = (c) => paqActivos(c).filter((p) => p.tipo === "laser" && !p.mant && !esCuerpoCompleto(p) && p.sellos >= 3);
export const posibleUpsell = (c) => !paqActivos(c).some(esCuerpoCompleto) && paqUpsell(c).length > 0;
// "Sin ticket": paquete ACTIVO de láser (no mantenimiento ni regalo) sin un recibo de Zettle ligado (ver la marca `ticket` de clientas_calendario).
export const elegibleTicket = (p) => !!p && p.estado === "activo" && p.tipo === "laser" && !p.mant && !p.regalo;
export const sinTicketP = (p) => elegibleTicket(p) && p.ticket === false;
export const sinTicket = (c) => (c.paquetes || []).some(sinTicketP);
export const minRestantes = (c) => { const r = paqActivos(c).filter((p) => p.total).map((p) => p.total - p.sellos); return r.length ? Math.min(...r) : null; };

export function estilos(T, light) {
  const txt = light ? "#1a1a2e" : "#fff";
  return {
    txt,
    card: { background: T.cardBg, border: `1px solid ${T.cardBdr}`, borderRadius: 14, padding: 16 },
    chip: (act) => ({ padding: "6px 12px", borderRadius: 20, fontSize: 12, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap",
      border: `1px solid ${act ? "#2721E8" : T.chipBdr}`, background: act ? "#2721E8" : "transparent", color: act ? "#fff" : T.sub }),
    input: { padding: "8px 12px", borderRadius: 10, fontSize: 13, fontFamily: "inherit", background: T.dropBg, color: txt, border: `1px solid ${T.dropBdr}`, outline: "none" },
    h: { fontSize: 11, letterSpacing: 2, color: T.sub, marginBottom: 10 },
  };
}

export const Badge = ({ k }) => (
  <span style={{ fontSize: 11, fontWeight: 600, padding: "3px 9px", borderRadius: 20, whiteSpace: "nowrap",
    color: ESTADO[k].c, background: ESTADO[k].c + "22" }}>{ESTADO[k].l}</span>
);

export const Barra = ({ valor, max, color = "linear-gradient(90deg,#2721E8,#a855f7)", T, alto = 6 }) => (
  <div style={{ height: alto, borderRadius: alto, background: T.dotBg, overflow: "hidden" }}>
    <div style={{ height: alto, width: `${Math.min(100, max ? (valor / max) * 100 : 0)}%`, background: color, borderRadius: alto }} />
  </div>
);
