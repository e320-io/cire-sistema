import { useEffect, useState } from "react";
import LogoCire from "../agenda/LogoCire.jsx";
import { supabase } from "../../lib/supabase.js";
import { fechaCorta, nombreLimpio, sinTicketP } from "./ui.jsx";

// Vista previa de la tarjeta de lealtad de la clienta, igual que la que ve ella: un bloque por paquete con sus sellos.
// Se arma con los mismos datos (tarj_*, vista clientas_calendario_paquetes). No usa el token de la tarjeta a propósito.
// Diseño final por sucursal (mismos colores que /agendar): fondo profundo, letras blancas, sellos brillantes.
const TEMAS = {
  Coapa:   { fondo: "#4B2380", glow: "#7A47B8", brillo: "#FFFFFF", tinta: "#2E1150" },
  Valle:   { fondo: "#A04566", glow: "#F7A7C3", brillo: "#F7A7C3", tinta: "#45182B" },
  Oriente: { fondo: "#9B3A6A", glow: "#F2438F", brillo: "#F2438F", tinta: "#451230" },
  Polanco: { fondo: "#8B3F82", glow: "#F4A6E3", brillo: "#F4A6E3", tinta: "#3E1A3A" },
  Metepec: { fondo: "#0F7F7D", glow: "#14D0CF", brillo: "#14D0CF", tinta: "#0B3F3E" },
};
const NEUTRO = { fondo: "#6D1736", glow: "#9B3A6A", brillo: "#FFFFFF", tinta: "#6D1736" };
const BL = "#fff", BL2 = "rgba(255,255,255,.82)";

const Sello = ({ tipo, n, T }) => (
  <div style={{ width: 28, height: 28, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, flex: "none",
    background: tipo === "on" ? T.brillo : "transparent", color: tipo === "on" ? T.tinta : BL, fontSize: tipo === "on" ? 15 : 11,
    border: `2px ${tipo === "dud" ? "dashed" : tipo === "q" ? "dotted" : "solid"} ${tipo === "on" ? T.brillo : "rgba(255,255,255,.7)"}` }}>
    {tipo === "on" ? "✓" : tipo === "q" || tipo === "dud" ? "?" : n}
  </div>
);

export function Paquete({ p, sinTicket = false, T = NEUTRO }) {
  const n = p.sellos, tot = p.total, fin = tot && n >= tot;
  const sellos = [];
  if (tot) { const dud = p.por_confirmar && n < tot; for (let i = 1; i <= Math.min(tot, 16); i++) sellos.push(<Sello T={T} key={i} n={i} tipo={i <= n ? "on" : i === n + 1 && dud ? "dud" : "off"} />); }
  else { for (let i = 0; i < Math.max(n, 1); i++) sellos.push(<Sello T={T} key={i} n={i + 1} tipo={n > 0 ? "on" : "off"} />); sellos.push(<Sello T={T} key="q" tipo="q" />); }
  const pildora = { display: "inline-block", background: "rgba(255,255,255,.2)", color: BL, borderRadius: 20, padding: "1px 8px", fontSize: 10, marginLeft: 6, fontWeight: 600 };
  const barra = (bg, col) => ({ marginTop: 10, background: bg, color: col, borderRadius: 10, padding: "7px 11px", fontSize: 12, fontWeight: 600 });
  return (
    <div style={{ background: "rgba(255,255,255,.12)", border: "1px solid rgba(255,255,255,.22)", color: BL, borderRadius: 18, padding: 14, marginBottom: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, marginBottom: 6 }}>
        <div style={{ fontWeight: 700, color: BL, fontSize: 14, lineHeight: 1.25 }}>
          {p.nombre}{p.mant && <span style={pildora}>Mantenimiento</span>}{p.regalo && <span style={pildora}>Regalo</span>}
        </div>
        <div style={{ fontSize: 12, color: BL2, whiteSpace: "nowrap", fontWeight: 700 }}>{tot ? `${n} de ${tot}` : `${n} ${n === 1 ? "sesión" : "sesiones"}`}{p.total_supuesto ? " (est.)" : ""}</div>
      </div>
      {sinTicket && <div style={{ display: "inline-block", fontSize: 11, fontWeight: 600, color: "#6b5200", background: "#FFF3C4", borderRadius: 8, padding: "3px 9px", marginBottom: 8 }}>⚠ Sin ticket de Zettle ligado</div>}
      {p.combo && <div style={{ fontSize: 11, color: BL2, marginBottom: 8 }}>Incluye: {p.combo.incluye.join(" · ")}</div>}
      {(p.leyendas || []).length > 0 && <div style={{ fontSize: 11, color: BL2, marginBottom: 8 }}>📝 {p.leyendas.map((l) => l.texto).join(" · ")}</div>}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>{sellos}</div>
      {fin && <div style={{ marginTop: 10, fontSize: 12, fontWeight: 700, color: BL }}>🎉 ¡Paquete completo!</div>}
      {!fin && p.proxima && <div style={barra("rgba(255,255,255,.18)", BL)}>📅 Próxima: {p.proxima.n != null ? `sesión ${p.proxima.n} · ` : ""}{fechaCorta(p.proxima.fecha)}</div>}
      {!fin && !p.proxima && p.estado === "activo" && <div style={barra("rgba(255,243,196,.92)", "#6b5200")}>📅 Cita abierta · pendiente de agendar</div>}
      {(p.sesiones || []).length > 0 && (
        <details style={{ marginTop: 10 }}>
          <summary style={{ cursor: "pointer", fontSize: 12, fontWeight: 600, color: BL }}>Ver detalle por fecha</summary>
          <div style={{ fontSize: 12, color: BL, marginTop: 6 }}>
            {p.sesiones.map((s, i) => (
              <div key={i} style={{ padding: "4px 0", borderBottom: "1px solid rgba(255,255,255,.2)" }}>
                {s.suelta ? <>↳ <b>{fechaCorta(s.fecha)}</b> zona suelta: {(s.zonas || []).join(", ")}</>
                  : <><b>{s.n != null ? "S" + s.n : "Sesión"}</b> · {fechaCorta(s.fecha)} · {s.ok ? "✅ vino" : s.fut ? "📅 agendada" : s.no ? "❌ no vino" : "realizada"}{p.combo ? " · " + (s.zonas || []).join(", ") : ""}</>}
              </div>))}
          </div>
        </details>)}
    </div>
  );
}

export default function TarjetaPreview({ c }) {
  const T = TEMAS[c.sucursal_nombre] || NEUTRO;
  const [paq, setPaq] = useState(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    setPaq(null); setErr("");
    supabase.from("clientas_calendario_paquetes").select("*").eq("tarj_id", c.id).order("orden").then(({ data, error }) => (error ? setErr(error.message) : setPaq(data)));
  }, [c.id]);

  const activos = (paq || []).filter((p) => p.estado === "activo"), completos = (paq || []).filter((p) => p.estado === "completo");
  return (
    <div style={{ background: `radial-gradient(ellipse 120% 55% at 50% 0%, ${T.glow}66 0%, transparent 70%), ${T.fondo}`, borderRadius: 22, padding: 14 }}>
      <div style={{ color: "#fff" }}><LogoCire size={110} /></div>
      <div style={{ color: "#fff", fontSize: 12, textAlign: "center", opacity: 0.95, margin: "2px 0 12px" }}>Tarjeta de sesiones</div>
      {err && <div style={{ background: "rgba(255,255,255,.18)", color: "#fff", borderRadius: 14, padding: 12, fontSize: 12 }}>{err}</div>}
      {!paq && !err && <div style={{ color: "#fff", fontSize: 12, textAlign: "center", padding: 10 }}>Cargando tarjeta…</div>}
      {paq && <>
        <div style={{ color: "#fff", fontSize: 15, fontWeight: 700, margin: "0 2px 10px" }}>Hola, {nombreLimpio(c.nombre).split(/\s+/).find((w) => w.length > 1) || ""} 👋</div>
        {!activos.length && <div style={{ background: "rgba(255,255,255,.18)", color: "#fff", borderRadius: 14, padding: 12, fontSize: 12 }}>No tiene paquetes en curso.</div>}
        {activos.map((p, i) => <Paquete key={i} p={p} T={T} sinTicket={sinTicketP({ ...(c.paquetes || [])[paq.indexOf(p)], estado: p.estado, tipo: p.tipo, mant: p.mant, regalo: p.regalo })} />)}
        {completos.length > 0 && (
          <details>
            <summary style={{ cursor: "pointer", color: "#fff", fontWeight: 700, fontSize: 13, padding: "6px 2px" }}>Paquetes completos ({completos.length})</summary>
            <div style={{ marginTop: 8 }}>{completos.map((p, i) => <Paquete key={i} p={p} T={T} />)}</div>
          </details>)}
      </>}
    </div>
  );
}
