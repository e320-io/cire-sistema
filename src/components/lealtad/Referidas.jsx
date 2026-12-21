import React, { useEffect, useState } from "react";
import { apiTarjetas } from "../../lib/tarjetas.js";

// Recepción, con la tarjeta escaneada: (1) si es una clienta NUEVA, anota quién la recomendó (la ⭐ se abona cuando compra su paquete);
// (2) si la clienta ya tiene estrellas, las ve y canjea el premio.
const Caja = ({ children, style }) => <div className="glass" style={{ padding: 16, marginBottom: 12, ...style }}>{children}</div>;
const ESTADO = { pendiente: "⏳ Pendiente: se abona cuando compre su paquete", abonada: "✅ ⭐ ya abonada a quien la recomendó", rechazada: "✖ Rechazada" };

export default function Referidas({ sucursal, token, d, onCambio }) {
  const [q, setQ] = useState(""); const [res, setRes] = useState([]); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState("");
  useEffect(() => {
    if (q.trim().length < 3) { setRes([]); return; }
    const t = setTimeout(() => apiTarjetas("referente_buscar", { q }, { recepcion: true }).then((r) => setRes(r.resultados.filter((x) => x.nombre !== d.clienta.nombre))).catch((e) => setErr(e.message)), 350);
    return () => clearTimeout(t);
  }, [q]); // eslint-disable-line

  const act = async (accion, datos, ok) => {
    setBusy(true); setErr(""); setMsg("");
    try { await apiTarjetas(accion, { token, sucursal, ...datos }, { recepcion: true }); setMsg(ok); setQ(""); setRes([]); await onCambio?.(); }
    catch (e) { setErr(e.message); }
    setBusy(false);
  };
  const e = d.estrellas, r = d.referida;

  return (
    <Caja>
      <div style={{ fontSize: 11, letterSpacing: 2, opacity: .6, marginBottom: 8 }}>RECOMENDACIÓN Y ESTRELLAS ⭐</div>
      {err && <div style={{ color: "#ff6b6b", marginBottom: 8 }}>{err}</div>}
      {msg && <div style={{ color: "#10b981", marginBottom: 8 }}>{msg}</div>}

      {r ? <div style={{ marginBottom: 10 }}>
        <div>Recomendada por <b>{r.referente}</b></div>
        <div style={{ fontSize: 13, opacity: .85 }}>{ESTADO[r.estado]}</div>
        {r.estado === "pendiente" && <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
          <button className="btn-ghost" disabled={busy} onClick={() => act("referida_abonar", { id: r.id }, "⭐ abonada.")}>Ya compró: abonar ⭐</button>
          <button className="btn-ghost" disabled={busy} onClick={() => confirm("¿Quitar esta recomendación?") && act("referida_rechazar", { id: r.id }, "Recomendación quitada.")}>Quitar</button>
        </div>}
      </div> : <div style={{ marginBottom: 10 }}>
        <div style={{ fontSize: 13, opacity: .85, marginBottom: 6 }}>¿Es clienta nueva y la recomendó alguien? Busca a quien la recomendó (nombre o celular):</div>
        <input className="inp" value={q} onChange={(x) => setQ(x.target.value)} placeholder="Nombre o celular de quien la recomendó" style={{ width: "100%" }} />
        {res.map((x) => <div key={x.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, padding: "8px 0", borderTop: "1px solid rgba(128,128,128,.2)" }}>
          <span>{x.nombre} <span style={{ opacity: .6, fontSize: 12 }}>· {x.sucursal}{x.tel4 ? ` · …${x.tel4}` : ""}</span></span>
          <button className="btn-ghost" disabled={busy} onClick={() => act("referida_registrar", { referente_id: x.id }, `Registrado: la recomendó ${x.nombre}.`)}>Fue ella</button>
        </div>)}
        {q.trim().length >= 3 && res.length === 0 && <div style={{ fontSize: 12, opacity: .6, marginTop: 6 }}>Sin resultados.</div>}
      </div>}

      {e && (e.ganadas > 0 || e.pendientes > 0) && <div style={{ borderTop: "1px solid rgba(128,128,128,.2)", paddingTop: 10 }}>
        <div>Sus estrellas: <b>{e.disponibles} ⭐</b> <span style={{ opacity: .6, fontSize: 12 }}>({e.ganadas} ganadas{e.usadas ? `, ${e.usadas} canjeadas` : ""}{e.pendientes ? `, ${e.pendientes} por confirmar` : ""})</span></div>
        <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
          {e.premios.map((p) => <button key={p.tipo} className="btn-ghost" disabled={busy || !p.alcanza} title={p.alcanza ? "" : `Faltan ${p.costo - e.disponibles} ⭐`}
            onClick={() => confirm(`¿Canjear ${p.costo} ⭐ por ${p.nombre.toLowerCase()}?`) && act("premio_canjear", { tipo: p.tipo }, `Canjeado: ${p.nombre}.`)}>🎁 {p.nombre} ({p.costo}⭐)</button>)}
        </div>
      </div>}
    </Caja>
  );
}
