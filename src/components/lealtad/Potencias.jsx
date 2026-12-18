import React, { useEffect, useMemo, useState } from "react";
import { apiTarjetas } from "../../lib/tarjetas.js";

// Potencias del equipo láser por zona para la sesión de HOY. La cosmetóloga escanea la tarjeta, ve las zonas de la sesión,
// parte de lo que se usó la vez anterior y anota 000/000 (o marca la zona como no realizada). Misma lógica que "parámetros del equipo" del POS.
const ZONAS = ["Piernas", "Brazos", "Axilas", "Pezones", "Espalda", "Glúteos", "Zona Interglútea", "Abdomen", "Línea Abdomen", "Pecho", "Rostro Completo", "Medio Rostro", "Bigote", "Mentón", "Patillas", "Bikini", "General"];
const Caja = ({ children, style }) => <div className="glass" style={{ padding: 16, marginBottom: 12, ...style }}>{children}</div>;
const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
const fecha = (f) => new Date(f + "T12:00:00").toLocaleDateString("es-MX", { day: "numeric", month: "short" });

export default function Potencias({ sucursal, token, onClose }) {
  const [d, setD] = useState(null);
  const [filas, setFilas] = useState(null); // [{zona, valores, estado, razon, paquete, sesion_n}]
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false); const [ok, setOk] = useState(false); const [nueva, setNueva] = useState("");

  useEffect(() => {
    apiTarjetas("potencias_ver", { token, sucursal }, { recepcion: true }).then((r) => {
      setD(r);
      if (r.hoy.length) setFilas(r.hoy.map((x) => ({ zona: x.zona, valores: x.valores, estado: x.estado, razon: x.razon || "", paquete: x.paquete, sesion_n: x.sesion_n })));
      else {
        const vistas = new Set(); const f = [];
        for (const s of r.deHoy) for (const z of s.zonas.length ? s.zonas : []) if (!vistas.has(norm(z))) { vistas.add(norm(z)); f.push({ zona: z, valores: "", estado: "realizada", razon: "", paquete: s.paquete, sesion_n: s.n }); }
        setFilas(f);
      }
    }).catch((e) => setErr(e.message));
  }, [token]); // eslint-disable-line

  // última potencia usada en cada zona (para mostrarla como referencia y poder copiarla con un toque)
  const ultima = useMemo(() => { const m = new Map(); for (const x of d?.anteriores ?? []) if (x.estado === "realizada" && x.valores && !m.has(norm(x.zona))) m.set(norm(x.zona), x); return m; }, [d]);
  const set = (i, c) => setFilas((f) => f.map((x, j) => (j === i ? { ...x, ...c } : x)));
  const agregar = () => { const z = nueva.trim(); if (!z || filas.some((x) => norm(x.zona) === norm(z))) return; setFilas([...filas, { zona: z, valores: "", estado: "realizada", razon: "", paquete: d?.paquetes?.[0]?.nombre ?? null, sesion_n: null }]); setNueva(""); };

  const guardar = async () => {
    setBusy(true); setErr("");
    try { await apiTarjetas("potencias_guardar", { token, sucursal, items: filas }, { recepcion: true }); setOk(true); }
    catch (e) { setErr(e.message); }
    setBusy(false);
  };

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 1200, background: "rgba(0,0,0,.7)", overflowY: "auto", padding: 16 }}>
      <div style={{ maxWidth: 560, margin: "0 auto" }}>
        <Caja style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <div><div style={{ fontSize: 11, letterSpacing: 2, opacity: .6 }}>POTENCIAS DE HOY</div><div style={{ fontSize: 20, fontWeight: 700 }}>{d ? d.clienta.nombre : "…"}</div></div>
          <button className="btn-ghost" onClick={onClose}>Cerrar ✕</button>
        </Caja>
        {err && <Caja style={{ color: "#ff6b6b" }}>{err}</Caja>}
        {ok && <Caja style={{ borderColor: "rgba(16,185,129,.5)" }}>✅ Potencias guardadas. <button className="btn-ghost" style={{ marginLeft: 8 }} onClick={onClose}>Listo</button></Caja>}
        {filas && <Caja>
          {d.deHoy.length > 0 && <div style={{ fontSize: 12, opacity: .7, marginBottom: 10 }}>{d.deHoy.map((s) => `${s.paquete}${s.n ? ` · sesión ${s.n}` : ""}`).join(" · ")}</div>}
          {filas.length === 0 && <div style={{ opacity: .75, marginBottom: 10 }}>No hay zonas de hoy en su tarjeta: agrégalas abajo.</div>}
          {filas.map((x, i) => {
            const u = ultima.get(norm(x.zona));
            return <div key={x.zona} style={{ padding: "10px 0", borderTop: i ? "1px solid rgba(128,128,128,.2)" : "none" }}>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <b style={{ flex: 1, textDecoration: x.estado === "perdida" ? "line-through" : "none", opacity: x.estado === "perdida" ? .6 : 1 }}>{x.zona}</b>
                <input className="inp" inputMode="decimal" value={x.valores} disabled={x.estado === "perdida"} onChange={(e) => set(i, { valores: e.target.value })} placeholder="000/000" style={{ width: 96, textAlign: "center" }} />
                <button className="btn-ghost" title="No se realizó esta zona" onClick={() => set(i, { estado: x.estado === "perdida" ? "realizada" : "perdida" })} style={{ color: x.estado === "perdida" ? "#f59e0b" : undefined }}>{x.estado === "perdida" ? "↩" : "✕"}</button>
                <button className="btn-ghost" title="Quitar" onClick={() => setFilas(filas.filter((_, j) => j !== i))}>🗑</button>
              </div>
              {u && x.estado !== "perdida" && <button onClick={() => set(i, { valores: u.valores })} style={{ background: "none", border: "none", cursor: "pointer", fontSize: 12, opacity: .75, padding: "4px 0", color: "inherit" }}>Última vez ({fecha(u.fecha)}): <b>{u.valores}</b> · tocar para usarla</button>}
              {x.estado === "perdida" && <input className="inp" value={x.razon} onChange={(e) => set(i, { razon: e.target.value })} placeholder="¿Por qué no se hizo? (opcional)" style={{ marginTop: 6, width: "100%" }} />}
            </div>;
          })}
          <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
            <select className="inp" value={nueva} onChange={(e) => setNueva(e.target.value)} style={{ flex: 1 }}>
              <option value="">+ Agregar zona…</option>
              {ZONAS.filter((z) => !filas.some((x) => norm(x.zona) === norm(z))).map((z) => <option key={z} value={z}>{z}</option>)}
            </select>
            <button className="btn-ghost" disabled={!nueva} onClick={agregar}>Agregar</button>
          </div>
          <button className="btn-ghost" disabled={busy || ok} onClick={guardar} style={{ width: "100%", marginTop: 14, padding: 12, fontWeight: 700 }}>{busy ? "Guardando…" : "Guardar potencias"}</button>
        </Caja>}
        {d && d.anteriores.length > 0 && <Caja>
          <div style={{ fontSize: 11, letterSpacing: 2, opacity: .6, marginBottom: 6 }}>SESIONES ANTERIORES</div>
          {[...new Set(d.anteriores.map((x) => x.fecha))].slice(0, 3).map((f) => <div key={f} style={{ marginBottom: 8 }}>
            <div style={{ fontSize: 12, opacity: .7 }}>{fecha(f)}</div>
            {d.anteriores.filter((x) => x.fecha === f).map((x) => <div key={x.zona} style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}><span>{x.zona}</span><span>{x.estado === "perdida" ? "no realizada" : x.valores}</span></div>)}
          </div>)}
        </Caja>}
      </div>
    </div>
  );
}
