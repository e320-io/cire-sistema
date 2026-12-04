import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase.js";
import { fechaCorta, nombreLimpio, sinTicketP } from "./ui.jsx";

// Vista previa de la tarjeta de lealtad de la clienta, igual que la que ve ella: un bloque por paquete con sus sellos.
// Se arma con los mismos datos (tarj_*, vista clientas_calendario_paquetes). No usa el token de la tarjeta a propósito.
const C = { turquesa: "#14D0CF", verde: "#0B5F5E", verdeMedio: "#0F7F7D", menta: "#E4FAF9", rosa: "#F0357A", texto: "#0B3F3E", suave: "#4C8483", gris: "#B7D8D7" };

const Sello = ({ tipo, n }) => (
  <div style={{ width: 28, height: 28, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, flex: "none",
    background: tipo === "on" ? C.verde : "transparent", color: tipo === "on" ? "#fff" : C.suave, fontSize: tipo === "on" ? 15 : 11,
    border: `2px ${tipo === "dud" ? "dashed" : tipo === "q" ? "dotted" : "solid"} ${tipo === "on" ? C.verde : C.gris}` }}>
    {tipo === "on" ? "✓" : tipo === "q" || tipo === "dud" ? "?" : n}
  </div>
);

export function Paquete({ p, sinTicket = false }) {
  const n = p.sellos, tot = p.total, fin = tot && n >= tot;
  const sellos = [];
  if (tot) { const dud = p.por_confirmar && n < tot; for (let i = 1; i <= Math.min(tot, 16); i++) sellos.push(<Sello key={i} n={i} tipo={i <= n ? "on" : i === n + 1 && dud ? "dud" : "off"} />); }
  else { for (let i = 0; i < Math.max(n, 1); i++) sellos.push(<Sello key={i} n={i + 1} tipo={n > 0 ? "on" : "off"} />); sellos.push(<Sello key="q" tipo="q" />); }
  const pildora = { display: "inline-block", background: C.menta, color: C.verde, borderRadius: 20, padding: "1px 8px", fontSize: 10, marginLeft: 6, fontWeight: 600 };
  const barra = (bg, col) => ({ marginTop: 10, background: bg, color: col, borderRadius: 10, padding: "7px 11px", fontSize: 12, fontWeight: 600 });
  return (
    <div style={{ background: "#fff", borderRadius: 18, padding: 14, marginBottom: 10, boxShadow: "0 4px 14px rgba(0,0,0,.12)" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, marginBottom: 6 }}>
        <div style={{ fontWeight: 700, color: C.verde, fontSize: 14, lineHeight: 1.25 }}>
          {p.nombre}{p.mant && <span style={pildora}>Mantenimiento</span>}{p.regalo && <span style={pildora}>Regalo</span>}
        </div>
        <div style={{ fontSize: 12, color: C.suave, whiteSpace: "nowrap", fontWeight: 700 }}>{tot ? `${n} de ${tot}` : `${n} ${n === 1 ? "sesión" : "sesiones"}`}{p.total_supuesto ? " (est.)" : ""}</div>
      </div>
      {sinTicket && <div style={{ display: "inline-block", fontSize: 11, fontWeight: 600, color: "#6b5200", background: "#FFF3C4", borderRadius: 8, padding: "3px 9px", marginBottom: 8 }}>⚠ Sin ticket de Zettle ligado</div>}
      {p.combo && <div style={{ fontSize: 11, color: C.suave, marginBottom: 8 }}>Incluye: {p.combo.incluye.join(" · ")}</div>}
      {(p.leyendas || []).length > 0 && <div style={{ fontSize: 11, color: C.suave, marginBottom: 8 }}>📝 {p.leyendas.map((l) => l.texto).join(" · ")}</div>}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>{sellos}</div>
      {fin && <div style={{ marginTop: 10, fontSize: 12, fontWeight: 700, color: C.verdeMedio }}>🎉 ¡Paquete completo!</div>}
      {!fin && p.proxima && <div style={barra(C.menta, C.verde)}>📅 Próxima: {p.proxima.n != null ? `sesión ${p.proxima.n} · ` : ""}{fechaCorta(p.proxima.fecha)}</div>}
      {!fin && !p.proxima && p.estado === "activo" && <div style={barra("#FFF3C4", "#6b5200")}>📅 Cita abierta · pendiente de agendar</div>}
      {(p.sesiones || []).length > 0 && (
        <details style={{ marginTop: 10 }}>
          <summary style={{ cursor: "pointer", fontSize: 12, fontWeight: 600, color: C.verde }}>Ver detalle por fecha</summary>
          <div style={{ fontSize: 12, color: C.texto, marginTop: 6 }}>
            {p.sesiones.map((s, i) => (
              <div key={i} style={{ padding: "4px 0", borderBottom: `1px solid ${C.menta}` }}>
                {s.suelta ? <>↳ <b>{fechaCorta(s.fecha)}</b> zona suelta: {(s.zonas || []).join(", ")}</>
                  : <><b>{s.n != null ? "S" + s.n : "Sesión"}</b> · {fechaCorta(s.fecha)} · {s.ok ? "✅ vino" : s.fut ? "📅 agendada" : s.no ? "❌ no vino" : "realizada"}{p.combo ? " · " + (s.zonas || []).join(", ") : ""}</>}
              </div>))}
          </div>
        </details>)}
    </div>
  );
}

export default function TarjetaPreview({ c }) {
  const [paq, setPaq] = useState(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    setPaq(null); setErr("");
    supabase.from("clientas_calendario_paquetes").select("*").eq("tarj_id", c.id).order("orden").then(({ data, error }) => (error ? setErr(error.message) : setPaq(data)));
  }, [c.id]);

  const activos = (paq || []).filter((p) => p.estado === "activo"), completos = (paq || []).filter((p) => p.estado === "completo");
  return (
    <div style={{ background: `radial-gradient(circle at 85% 8%, #7FE6E4 0, transparent 45%), ${C.turquesa}`, borderRadius: 22, padding: 14 }}>
      <div style={{ color: "#fff", fontWeight: 800, letterSpacing: 4, fontSize: 18, textAlign: "center" }}>CIRE</div>
      <div style={{ color: "#fff", fontSize: 12, textAlign: "center", opacity: 0.95, margin: "2px 0 12px" }}>Tarjeta de sesiones</div>
      {err && <div style={{ background: C.verdeMedio, color: "#fff", borderRadius: 14, padding: 12, fontSize: 12 }}>{err}</div>}
      {!paq && !err && <div style={{ color: "#fff", fontSize: 12, textAlign: "center", padding: 10 }}>Cargando tarjeta…</div>}
      {paq && <>
        <div style={{ color: "#fff", fontSize: 15, fontWeight: 700, margin: "0 2px 10px" }}>Hola, {nombreLimpio(c.nombre).split(/\s+/).find((w) => w.length > 1) || ""} 👋</div>
        {!activos.length && <div style={{ background: C.verdeMedio, color: "#fff", borderRadius: 14, padding: 12, fontSize: 12 }}>No tiene paquetes en curso.</div>}
        {activos.map((p, i) => <Paquete key={i} p={p} sinTicket={sinTicketP({ ...(c.paquetes || [])[paq.indexOf(p)], estado: p.estado, tipo: p.tipo, mant: p.mant, regalo: p.regalo })} />)}
        {completos.length > 0 && (
          <details>
            <summary style={{ cursor: "pointer", color: "#fff", fontWeight: 700, fontSize: 13, padding: "6px 2px" }}>Paquetes completos ({completos.length})</summary>
            <div style={{ marginTop: 8 }}>{completos.map((p, i) => <Paquete key={i} p={p} />)}</div>
          </details>)}
      </>}
    </div>
  );
}
