import React, { useEffect, useState } from "react";
import { apiTarjetas } from "../../lib/tarjetas.js";

// Equipo (al escanear la tarjeta): fotos de avance de la clienta por sesión, con su comentario. Se marca cada foto como válida o no
// Las fotos cuentan desde que se suben; el equipo solo quita las que no sirven (no cuentan para el premio) y canjea el facial al completar 8 sesiones.
const Caja = ({ children, style }) => <div className="glass" style={{ padding: 16, marginBottom: 12, ...style }}>{children}</div>;
const fecha = (f) => new Date(f + "T12:00:00").toLocaleDateString("es-MX", { day: "numeric", month: "short" });

export default function FotosStaff({ sucursal, token }) {
  const [d, setD] = useState(null); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false); const [grande, setGrande] = useState(null);
  const cargar = () => apiTarjetas("fotos_staff", { token, sucursal }, { recepcion: true }).then(setD).catch((e) => setErr(e.message));
  useEffect(() => { cargar(); }, [token]); // eslint-disable-line
  const revisar = async (id, estado) => { setBusy(true); setErr(""); try { await apiTarjetas("foto_revisar", { id, estado }, { recepcion: true }); await cargar(); } catch (e) { setErr(e.message); } setBusy(false); };
  const canjear = async () => {
    if (!confirm(`¿Canjear el ${d.premio.toLowerCase()} de regalo por sus ${d.progreso.meta} fotos?`)) return;
    setBusy(true); setErr(""); try { await apiTarjetas("foto_premio_canjear", { token, sucursal }, { recepcion: true }); await cargar(); } catch (e) { setErr(e.message); } setBusy(false);
  };
  if (!d) return err ? <Caja style={{ color: "#ff6b6b" }}>{err}</Caja> : null;
  const p = d.progreso;
  if (!d.fotos.length && !p.disponibles) return <Caja><div style={{ fontSize: 11, letterSpacing: 2, opacity: .6, marginBottom: 4 }}>FOTOS DE AVANCE 📸</div><div style={{ fontSize: 13, opacity: .75 }}>Todavía no ha subido fotos.</div></Caja>;
  return (
    <Caja>
      <div style={{ fontSize: 11, letterSpacing: 2, opacity: .6, marginBottom: 6 }}>FOTOS DE AVANCE 📸</div>
      <div style={{ marginBottom: 8 }}>Sesiones con foto: <b>{p.disponibles > 0 ? p.meta : p.total % p.meta} de {p.meta}</b>{p.perdonadas > 0 ? <span style={{ opacity: .7 }}> ({p.perdonadas} perdonadas)</span> : null}{p.pendientes ? <span style={{ opacity: .7 }}> · {p.pendientes} en revisión</span> : null}</div>
      <div style={{ fontSize: 12, marginBottom: 8, padding: "6px 10px", borderRadius: 8, background: d.publicitario ? "rgba(16,185,129,.15)" : "rgba(128,128,128,.15)" }}>
        {d.publicitario ? "📣 Autorizó el uso ANÓNIMO de sus fotos en publicidad, redes y sitio web. Nunca con nombre; si es rostro, recortar o tapar." : "🔒 NO autorizó usar sus fotos en publicidad: solo seguimiento interno."}
      </div>
      {err && <div style={{ color: "#ff6b6b", marginBottom: 8 }}>{err}</div>}
      {p.disponibles > 0 && <button className="btn-ghost" disabled={busy} onClick={canjear} style={{ marginBottom: 10, fontWeight: 700 }}>🎁 Canjear {d.premio.toLowerCase()}</button>}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
        {d.fotos.map((f) => <div key={f.id}>
          {f.url ? <img src={f.url} alt="" onClick={() => setGrande(f)} style={{ width: "100%", aspectRatio: "3/4", objectFit: "cover", borderRadius: 8, cursor: "zoom-in", display: "block", opacity: f.estado === "rechazada" ? .4 : 1 }} /> : <div style={{ aspectRatio: "3/4", background: "rgba(128,128,128,.2)", borderRadius: 8 }} />}
          <div style={{ fontSize: 11, marginTop: 2 }}>{fecha(f.fecha)}{f.n ? ` · #${f.n}` : ""} · {f.zona}</div>
          {f.comentario && <div style={{ fontSize: 11, opacity: .8, fontStyle: "italic" }}>“{f.comentario}”</div>}
          {f.estado === "rechazada"
            ? <button className="btn-ghost" disabled={busy} onClick={() => revisar(f.id, "valida")} style={{ width: "100%", padding: "2px 0", marginTop: 4, fontSize: 12 }}>↩ Volver a contar</button>
            : <button className="btn-ghost" disabled={busy} onClick={() => confirm("¿Quitar esta foto del avance? (no cuenta para el premio)") && revisar(f.id, "rechazada")} style={{ width: "100%", padding: "2px 0", marginTop: 4, fontSize: 12 }}>✖ No cuenta</button>}
        </div>)}
      </div>
      {grande && <div onClick={() => setGrande(null)} style={{ position: "fixed", inset: 0, zIndex: 1300, background: "rgba(0,0,0,.88)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 16, cursor: "zoom-out" }}>
        <img src={grande.url} alt="" style={{ maxWidth: "100%", maxHeight: "80vh", borderRadius: 10 }} />
        <div style={{ color: "#fff", marginTop: 8, textAlign: "center" }}>{fecha(grande.fecha)} · {grande.zona}{grande.comentario ? ` · “${grande.comentario}”` : ""}</div>
      </div>}
    </Caja>
  );
}
