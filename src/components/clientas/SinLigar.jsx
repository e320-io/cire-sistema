import { useEffect, useMemo, useState } from "react";
import { supabase } from "../../lib/supabase.js";
import { COLORES, fmt, fmtN } from "../../lib/constantes.js";
import { colorSuc, estilos, fechaCorta, norm } from "./ui.jsx";

async function todo(vista, sucNames, desde) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    let q = supabase.from(vista).select("*").in("sucursal_nombre", sucNames).order("fecha", { ascending: false }).range(from, from + 999);
    if (desde) q = q.gte("fecha", desde);
    const { data, error } = await q;
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) break;
  }
  return out;
}

const POR = 40;

export default function SinLigar({ suc, sucNames, T, light }) {
  const S = estilos(T, light);
  const [modo, setModo] = useState("ventas"); // ventas | citas
  const [ventas, setVentas] = useState(null);
  const [citas, setCitas] = useState(null);
  const [error, setError] = useState("");
  const [mes, setMes] = useState("Todos");
  const [minimo, setMinimo] = useState(1000);
  const [q, setQ] = useState("");
  const [pag, setPag] = useState(0);

  useEffect(() => {
    todo("zettle_sin_cita", sucNames, "2026-01-01").then(setVentas).catch((e) => setError(/schema cache|zettle_sin_cita/i.test(e.message) ? "Falta aplicar la migración 064_ligar_ventas_citas.sql en Supabase." : e.message));
    todo("citas_cobro_sin_recibo", sucNames).then(setCitas).catch(() => {});
  }, [sucNames.join(",")]);
  useEffect(() => { setPag(0); }, [modo, mes, minimo, q, suc]);

  const base = useMemo(() => (modo === "ventas" ? ventas : citas) || [], [modo, ventas, citas]);
  const meses = useMemo(() => ["Todos", ...[...new Set(base.map((r) => String(r.fecha).slice(0, 7)))].sort().reverse()], [base]);
  const lista = useMemo(() => {
    const nq = norm(q).trim();
    return base.filter((r) => (suc === "Todas" || r.sucursal_nombre === suc) && (mes === "Todos" || String(r.fecha).startsWith(mes))
      && (modo !== "ventas" || +r.total >= minimo)
      && (!nq || norm(modo === "ventas" ? (r.servicios || []).join(" ") + " " + r.numero : [r.clienta_nombre, r.servicio].join(" ")).includes(nq)));
  }, [base, suc, mes, minimo, q, modo]);
  const total = lista.reduce((s, r) => s + (+(modo === "ventas" ? r.total : r.total_pagado) || 0), 0);
  const pages = Math.max(1, Math.ceil(lista.length / POR)), pg = Math.min(pag, pages - 1);
  const th = { padding: "10px", textAlign: "left", fontSize: 11, color: T.sub, fontWeight: 600, whiteSpace: "nowrap", position: "sticky", top: 0, background: T.pageBg };
  const td = { padding: "9px 10px", verticalAlign: "top" };

  if (error) return <div style={{ ...S.card, color: "#ef4444" }}>{error}</div>;
  if (!ventas) return <div style={{ ...S.card, color: T.sub }}>Cargando…</div>;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ ...S.card, fontSize: 13, color: S.txt }}>
        Cada venta de Zettle debería tener su número de recibo (el "#4130") en la descripción de la cita del Google Calendar o en el ticket del POS (si hubo anticipo y liquidación, los dos números). Aquí ves lo que <b>no se pudo ligar</b>:
        las ventas que ningún evento del calendario, cita del sistema ni ticket del POS menciona, y las citas del sistema de cobro sin número. Cuando se anota el número, la venta queda ligada a la clienta
        (los números nuevos del calendario aparecen cuando se vuelve a leer el calendario).
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <button style={S.chip(modo === "ventas")} onClick={() => setModo("ventas")}>💳 Ventas de Zettle sin ligar</button>
        <button style={S.chip(modo === "citas")} onClick={() => setModo("citas")}>📅 Citas del sistema sin recibo{citas ? ` (${fmtN(citas.length)})` : ""}</button>
        <span style={{ flex: 1 }} />
        <select value={mes} onChange={(e) => setMes(e.target.value)} style={S.input}>{meses.map((m) => <option key={m}>{m}</option>)}</select>
        {modo === "ventas" && <label style={{ fontSize: 12, color: T.sub }}>Monto mínimo $<input type="number" min={0} step={100} value={minimo} onChange={(e) => setMinimo(+e.target.value || 0)} style={{ ...S.input, width: 80, marginLeft: 6, padding: "6px 8px" }} /></label>}
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={modo === "ventas" ? "🔍 servicio o # recibo" : "🔍 clienta o servicio"} style={{ ...S.input, width: 200 }} />
      </div>
      <div style={{ fontSize: 12, color: T.sub }}>
        <b style={{ color: S.txt }}>{fmtN(lista.length)}</b> {modo === "ventas" ? "ventas" : "citas"}{total ? <> · <b style={{ color: S.txt }}>{fmt(total)}</b></> : null}
        {modo === "ventas" && minimo === 1000 && " · montos de $1,000 o más (lo más probable es que sean paquetes; baja el mínimo para ver todo)"}
        {modo === "citas" && " · desde ene-2026 · casi ninguna tiene el monto capturado, por eso no se pueden ligar solas"}
      </div>
      <div style={{ ...S.card, padding: 0, overflow: "auto", maxHeight: 620 }}>
        <table style={{ borderCollapse: "collapse", width: "100%", fontSize: 13, color: S.txt }}>
          <thead><tr>{(modo === "ventas" ? ["Fecha", "Sucursal", "Recibo", "Servicios", "Monto", "Pago"] : ["Fecha", "Sucursal", "Clienta", "Servicio", "Sesión", "Monto pagado"]).map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
          <tbody>
            {lista.slice(pg * POR, (pg + 1) * POR).map((r) => modo === "ventas" ? (
              <tr key={r.zettle_uuid} style={{ borderTop: `1px solid ${T.div}` }}>
                <td style={td}>{fechaCorta(r.fecha)}</td>
                <td style={{ ...td, color: colorSuc(r.sucursal_nombre, light), fontWeight: 600 }}>{r.sucursal_nombre}</td>
                <td style={{ ...td, fontFamily: "monospace" }}>#{r.numero}</td>
                <td style={td}>{(r.servicios || []).join(", ") || <span style={{ color: T.faint }}>—</span>}</td>
                <td style={{ ...td, textAlign: "right", fontWeight: 600 }}>{fmt(r.total)}</td>
                <td style={td}>{r.metodo_pago}</td>
              </tr>) : (
              <tr key={r.id} style={{ borderTop: `1px solid ${T.div}` }}>
                <td style={td}>{fechaCorta(r.fecha)}</td>
                <td style={{ ...td, color: colorSuc(r.sucursal_nombre, light), fontWeight: 600 }}>{r.sucursal_nombre}</td>
                <td style={td}>{r.clienta_nombre}</td>
                <td style={td}>{r.servicio}</td>
                <td style={td}>{r.sesion_numero ?? "—"}</td>
                <td style={{ ...td, textAlign: "right" }}>{r.total_pagado ? fmt(r.total_pagado) : <span style={{ color: T.faint }}>—</span>}</td>
              </tr>))}
            {!lista.length && <tr><td colSpan={6} style={{ padding: 30, textAlign: "center", color: T.faint }}>Nada pendiente con estos filtros</td></tr>}
          </tbody>
        </table>
      </div>
      {pages > 1 && (
        <div style={{ display: "flex", gap: 8, alignItems: "center", justifyContent: "flex-end", fontSize: 12, color: T.sub }}>
          <button style={S.chip(false)} disabled={pg === 0} onClick={() => setPag(pg - 1)}>← Anterior</button>Página {pg + 1} de {pages}
          <button style={S.chip(false)} disabled={pg >= pages - 1} onClick={() => setPag(pg + 1)}>Siguiente →</button>
        </div>)}
    </div>
  );
}
