import React, { useEffect, useState } from "react";
import { apiTarjetas } from "../../lib/tarjetas.js";
import { urlPreview } from "../../lib/lealtad.js";
import { SUCURSALES_NAMES } from "../../lib/constantes.js";
import SelloRecepcion from "./SelloRecepcion.jsx";
import Potencias from "./Potencias.jsx";
import Referidas from "./Referidas.jsx";
import FotosStaff from "./FotosStaff.jsx";
import CapturaPaquetes, { filasIniciales, errorFilas } from "./CapturaPaquetes.jsx";

// Recepción escanea el QR de la clienta al terminar su sesión: ve la cita de HOY del Google Calendar, marca si se hicieron
// todas las zonas (o cuáles faltaron) y la sesión queda con ✅ en Calendar. Piloto: solo Metepec. Si el QR es de la tarjeta
// anterior (sin cálculo nuevo), cae a la pantalla de sellos de antes.
const Caja = ({ children, style }) => <div className="glass" style={{ padding: 16, marginBottom: 12, ...style }}>{children}</div>;
const Barra = ({ sellos, total }) => total ? (
  <div style={{ display: "flex", gap: 4, marginTop: 6 }}>{Array.from({ length: total }, (_, i) => <div key={i} style={{ flex: 1, height: 8, borderRadius: 4, background: i < sellos ? "#10b981" : "rgba(128,128,128,.25)" }} />)}</div>
) : null;


const fechaLarga = (f) => new Date(f + "T12:00:00").toLocaleDateString("es-MX", { weekday: "short", day: "numeric", month: "short" });

// Calendario del mes con los días que tienen horarios libres (los demás, apagados). `permitidos` = días que se pueden elegir.
function Calendario({ dias, permitidos, minimo, valor, onElegir }) {
  const primero = permitidos[0] || minimo || Object.keys(dias)[0] || new Date().toISOString().slice(0, 10);
  const [mes, setMes] = useState(primero.slice(0, 7));
  const [y, m] = mes.split("-").map(Number);
  const ini = new Date(y, m - 1, 1), nDias = new Date(y, m, 0).getDate();
  const huecoIni = (ini.getDay() + 6) % 7; // semana desde lunes
  const celdas = [...Array(huecoIni).fill(null), ...Array.from({ length: nDias }, (_, i) => `${mes}-${String(i + 1).padStart(2, "0")}`)];
  const mover = (n) => { const t = new Date(y, m - 1 + n, 1); setMes(`${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}`); };
  const set = new Set(permitidos);
  const nombre = ini.toLocaleDateString("es-MX", { month: "long", year: "numeric" });
  return (
    <div style={{ margin: "10px 0", padding: 10, borderRadius: 12, background: "rgba(128,128,128,.12)" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
        <button className="btn-ghost" style={{ padding: "4px 12px" }} onClick={() => mover(-1)}>‹</button>
        <b style={{ textTransform: "capitalize" }}>{nombre}</b>
        <button className="btn-ghost" style={{ padding: "4px 12px" }} onClick={() => mover(1)}>›</button>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(7,1fr)", gap: 4, textAlign: "center", fontSize: 11, opacity: .6, marginBottom: 4 }}>{["L", "M", "M", "J", "V", "S", "D"].map((x, i) => <div key={i}>{x}</div>)}</div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(7,1fr)", gap: 4 }}>
        {celdas.map((f, i) => f === null ? <div key={i} /> : (
          <button key={f} disabled={!set.has(f)} onClick={() => onElegir(f)} title={dias[f] ? `${dias[f].length} horarios` : "Sin horarios"}
            style={{ padding: "8px 0", borderRadius: 8, fontSize: 13, fontWeight: valor === f ? 800 : 500, cursor: set.has(f) ? "pointer" : "default",
              border: valor === f ? "2px solid #2721E8" : "1px solid transparent", background: valor === f ? "#2721E8" : set.has(f) ? "rgba(16,185,129,.22)" : "transparent",
              color: valor === f ? "#fff" : "inherit", opacity: set.has(f) ? 1 : 0.28 }}>{Number(f.slice(8))}</button>))}
      </div>
      <div style={{ fontSize: 11, opacity: .6, marginTop: 6 }}>Verde = hay horarios libres{minimo ? ` · primera fecha permitida: ${fechaLarga(minimo)}` : ""}</div>
    </div>
  );
}

// Agendar la siguiente sesión: misma duración que la cita de hoy, horarios libres del Calendar de la sucursal.
function AgendarSiguiente({ token, sucursal, cita, paquete, zonas, onListo }) {
  const [d, setD] = useState(null); const [err, setErr] = useState(""); const [dia, setDia] = useState(""); const [hora, setHora] = useState("");
  const [antes, setAntes] = useState(false); const [busy, setBusy] = useState(false); const [ok, setOk] = useState(null);
  const suelta = !!zonas?.length; const [dur, setDur] = useState(30);
  const base = { token, sucursal, eventoId: cita.id, paquete, ...(suelta ? { modo: "suelta", zonas, duracion: dur } : {}) };
  useEffect(() => { setD(null); setDia(""); setHora(""); apiTarjetas("siguiente_horarios", base, { recepcion: true }).then(setD).catch((e) => setErr(e.message)); }, [dur]); // eslint-disable-line
  if (ok) return <div style={{ marginTop: 10, padding: 12, borderRadius: 10, background: "rgba(16,185,129,.18)", fontWeight: 600 }}>📅 {ok.sesion ? `Sesión ${ok.sesion}` : `Zona ${zonas.join(", ")}`} agendada: {fechaLarga(ok.fecha)} a las {ok.hora}.</div>;
  if (err && !d) return <div style={{ marginTop: 10, color: "#ff6b6b", fontSize: 13 }}>{err}</div>;
  if (!d) return <div style={{ marginTop: 10, opacity: .7, fontSize: 13 }}>Buscando horarios…</div>;
  const dias = Object.keys(d.dias).filter((f) => suelta || antes || f >= d.minimo);
  const temprano = !suelta && dia && dia < d.minimo;
  const agendar = async () => {
    setBusy(true); setErr("");
    try { const r = await apiTarjetas("siguiente_agendar", { ...base, fecha: dia, hora, forzar: temprano || d.yaTiene.length > 0 }, { recepcion: true }); setOk(r); onListo?.(); }
    catch (e) { setErr(e.message); }
    setBusy(false);
  };
  return (
    <div style={{ marginTop: 12, paddingTop: 12, borderTop: "1px solid rgba(128,128,128,.3)" }}>
      {suelta ? <>
        <div style={{ fontWeight: 700 }}>Sesión individual: {zonas.join(", ")}</div>
        <div style={{ fontSize: 12, opacity: .7, display: "flex", gap: 8, alignItems: "center", marginTop: 4 }}>Duración
          <select className="inp" value={dur} onChange={(e) => setDur(Number(e.target.value))} style={{ width: "auto", padding: "4px 8px" }}>{[15, 30, 45, 60].map((m) => <option key={m} value={m}>{m} min</option>)}</select></div>
      </> : <>
        <div style={{ fontWeight: 700 }}>Siguiente: {d.paquete} · sesión {d.siguiente}{d.total ? ` de ${d.total}` : ""}</div>
        <div style={{ fontSize: 12, opacity: .7 }}>Duración {d.duracionMin} min · mínimo 1 mes entre sesiones (desde {fechaLarga(d.minimo)})</div></>}
      {d.yaTiene.length > 0 && <div style={{ margin: "8px 0", padding: 8, borderRadius: 8, background: "rgba(245,158,11,.2)", fontSize: 13 }}>⚠️ Ya tiene cita: {d.yaTiene.map((y) => `${fechaLarga(y.fecha)} ${y.hora}`).join(", ")}. Si quieres cambiarla, muévela en Calendar; agendar otra la duplicaría.</div>}
      <Calendario key={antes ? "antes" : "normal"} dias={d.dias} permitidos={dias} minimo={suelta ? null : d.minimo} valor={dia} onElegir={(f) => { setDia(f); setHora(""); }} />
      {!suelta && !antes && <button className="btn-ghost" style={{ fontSize: 12 }} onClick={() => setAntes(true)}>Ver también fechas antes del mes mínimo</button>}
      {dia && <div style={{ display: "flex", flexWrap: "wrap", gap: 6, margin: "10px 0" }}>
        {d.dias[dia].map((h) => <button key={h} className={hora === h ? "btn-blue" : "btn-ghost"} style={{ padding: "6px 12px" }} onClick={() => setHora(h)}>{h}</button>)}
      </div>}
      {temprano && <div style={{ fontSize: 12, color: "#f59e0b", marginBottom: 6 }}>Esta fecha es antes del mes mínimo.</div>}
      {err && <div style={{ color: "#ff6b6b", fontSize: 13, marginBottom: 6 }}>{err}</div>}
      {dia && hora && <button className="btn-blue" style={{ width: "100%", padding: 12 }} disabled={busy || d.yaTiene.length > 0} onClick={agendar}>{busy ? "Agendando…" : `📅 Agendar ${fechaLarga(dia)} a las ${hora}`}</button>}
    </div>
  );
}

export default function CerrarSesion({ session, token, onClose }) {
  const [d, setD] = useState(null);
  // usuario de una sucursal: la suya (el servidor rechaza clientas de otra). Admin/dueñas: la sucursal de la clienta escaneada.
  const sucursal = session.rol === "sucursal" ? session.nombre : (d?.clienta?.sucursal || session.sucursales?.[0] || session.sucursalesPropias?.[0] || SUCURSALES_NAMES[0]); const [err, setErr] = useState(""); const [anterior, setAnterior] = useState(false);
  const [siguiente, setSiguiente] = useState(null); const [suelta, setSuelta] = useState(null); const [sel, setSel] = useState({}); const [confirmar, setConfirmar] = useState(null); const [busy, setBusy] = useState(false); const [listo, setListo] = useState(null);

  const [verPot, setVerPot] = useState(false); // potencias del equipo (cosmetóloga)
  const [filas, setFilas] = useState(null); const [paqSel, setPaqSel] = useState(""); // captura de paquetes (Coapa)
  const cargar = async () => {
    setErr("");
    try { const r = await apiTarjetas("sesion_hoy", { token }, { recepcion: true }); setD(r); setFilas((f) => f ?? (r.captura ? filasIniciales(r.capturados) : null)); }
    catch (e) { if (/no encontrada/i.test(e.message)) setAnterior(true); else setErr(e.message); }
  };
  useEffect(() => { cargar(); }, [token]); // eslint-disable-line

  if (anterior) return <SelloRecepcion session={session} token={token} onClose={onClose} />;

  const modoCaptura = !!(d?.captura && d.validacion?.veredicto === "mal"); // la wallet se marcó "no está bien": se captura lo de hoy
  const sinValidar = !!(d?.captura && !d.validacion);
  const validar = async (veredicto) => {
    setBusy(true); setErr("");
    try { await apiTarjetas("validar_wallet", { token, sucursal, veredicto }, { recepcion: true }); setFilas(null); await cargar(); } catch (e) { setErr(e.message); }
    setBusy(false);
  };
  // Zonas del paquete (combo): las de la cita de hoy + las que incluye el paquete elegido + las de combos conocidos
  const norma = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  const zonasDe = (c) => {
    const base = c.sesionesHoy.flatMap((s) => s.zonas);
    if (!modoCaptura || !filas) return [...new Set(base)];
    const extra = filas.flatMap((f) => [...((d.combos || []).find((x) => norma(x.nombre) === norma(f.nombre))?.zonas || []), ...((d.paquetes || []).find((p) => norma(p.nombre) === norma(f.nombre))?.incluye || [])]);
    return [...new Set([...base, ...extra])];
  };
  const noHechas = (c) => zonasDe(c).filter((z) => sel[c.id + z] === false);
  const cerrar = async (c) => {
    setBusy(true); setErr("");
    try {
      let paquete = c.sesionesHoy[0]?.paquete;
      if (modoCaptura) { // primero la captura (paquete, total, sesión de hoy), luego el ✅ en el calendario
        const e = errorFilas(filas); if (e) throw new Error(e);
        await apiTarjetas("captura", { token, sucursal, paquetes: filas.map((f) => ({ nombre: f.nombre.trim(), total: f.total, sesion: f.sesion })) }, { recepcion: true });
        paquete = filas[0].nombre.trim(); setPaqSel(paquete);
      }
      const r = await apiTarjetas("cerrar_sesion", { token, sucursal, eventoId: c.id, faltaron: noHechas(c), paquete }, { recepcion: true });
      setListo(r); setConfirmar(null); cargar();
    } catch (e) { setErr(e.message); setConfirmar(null); }
    setBusy(false);
  };

  const paqueteDe = (c) => (modoCaptura ? (paqSel || d.capturados?.[0]?.paquete) : (c.sesionesHoy[0]?.paquete || d?.paquetes?.[0]?.nombre));
  // Coapa: recepción ya pone el ✅ en el calendario por su cuenta; aquí solo falta capturar el paquete (sin tocar el calendario)
  const guardarCaptura = async (c) => {
    setBusy(true); setErr("");
    try {
      const e = errorFilas(filas); if (e) throw new Error(e);
      await apiTarjetas("captura", { token, sucursal, paquetes: filas.map((f) => ({ nombre: f.nombre.trim(), total: f.total, sesion: f.sesion })) }, { recepcion: true });
      setPaqSel(filas[0].nombre.trim());
      const falt = noHechas(c); // zonas del combo que NO se hicieron hoy: se anotan en la cita (FALTÓ) para reagendarlas
      if (falt.length) await apiTarjetas("cerrar_sesion", { token, sucursal, eventoId: c.id, faltaron: falt, paquete: filas[0].nombre.trim() }, { recepcion: true });
      await cargar();
    } catch (er) { setErr(er.message); }
    setBusy(false);
  };
  const dejarAbierta = async (c) => {
    setBusy(true); setErr("");
    try { await apiTarjetas("cita_abierta", { token, sucursal, paquete: paqueteDe(c) }, { recepcion: true }); await cargar(); } catch (e) { setErr(e.message); }
    setBusy(false);
  };

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 1100, background: "rgba(0,0,0,.65)", overflowY: "auto", padding: 16 }}>
      <div style={{ maxWidth: 560, margin: "0 auto" }}>
        <Caja style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <div><div style={{ fontSize: 11, letterSpacing: 2, opacity: .6 }}>CERRAR SESIÓN DE HOY</div><div style={{ fontSize: 20, fontWeight: 700 }}>{d ? d.clienta.nombre : "…"}</div></div>
          <div style={{ display: "flex", gap: 6 }}>{d && <button className="btn-ghost" onClick={() => setVerPot(true)}>⚡ Potencias</button>}<button className="btn-ghost" onClick={onClose}>Cerrar ✕</button></div>
        </Caja>
        {verPot && <Potencias sucursal={sucursal} token={token} onClose={() => setVerPot(false)} />}
        {err && <Caja style={{ color: "#ff6b6b" }}>{err}</Caja>}
        {d && <Referidas sucursal={sucursal} token={token} d={d} onCambio={cargar} />}
        {d && <FotosStaff sucursal={sucursal} token={token} />}
        {d && !d.captura && d.paquetes.length > 0 && <Caja>
          {d.paquetes.map((p, i) => <div key={i} style={{ marginBottom: i < d.paquetes.length - 1 ? 10 : 0 }}><b>{p.nombre}</b> · {p.sellos}{p.total ? ` de ${p.total}` : " sesiones"}<Barra sellos={p.sellos} total={p.total} /></div>)}
          <a href={urlPreview(d.clienta.token)} target="_blank" rel="noreferrer" style={{ fontSize: 12, display: "inline-block", marginTop: 10 }}>Ver tarjeta completa</a>
        </Caja>}
        {d && d.captura && !modoCaptura && <Caja>
          <div style={{ fontSize: 11, letterSpacing: 2, opacity: .6, marginBottom: 6 }}>WALLET DE LA CLIENTA</div>
          {d.paquetes.length === 0 ? <div style={{ opacity: .75 }}>Sin paquetes en curso en su wallet.</div>
            : d.paquetes.map((p, i) => <div key={i} style={{ marginBottom: 10 }}><b>{p.nombre}</b> · {p.sellos}{p.total ? ` de ${p.total}` : " sesiones"}<Barra sellos={p.sellos} total={p.total} /></div>)}
          {sinValidar ? <>
            <div style={{ margin: "8px 0", fontWeight: 600 }}>¿Esta wallet está bien?</div>
            <div style={{ display: "flex", gap: 8 }}>
              <button className="btn-blue" style={{ flex: 1, padding: 12, background: "#10b981" }} disabled={busy} onClick={() => validar("bien")}>✅ Está bien</button>
              <button className="btn-ghost" style={{ flex: 1, padding: 12, borderColor: "#ef4444", color: "#ef4444" }} disabled={busy} onClick={() => validar("mal")}>❌ No está bien</button>
            </div>
            <div style={{ fontSize: 11, opacity: .6, marginTop: 6 }}>Si no está bien, se borra su registro y capturas lo que está haciendo y en qué sesión va hoy.</div>
          </> : <div style={{ fontSize: 12, opacity: .7 }}>✅ Wallet validada{d.validacion?.revisado_por ? ` por ${d.validacion.revisado_por}` : ""}. <button className="btn-ghost" style={{ fontSize: 12, padding: "2px 8px" }} disabled={busy} onClick={() => validar("mal")}>Ya no cuadra: corregir</button></div>}
        </Caja>}
        {d && modoCaptura && d.capturados.length > 0 && <Caja>
          {d.capturados.map((p, i) => <div key={i} style={{ marginBottom: i < d.capturados.length - 1 ? 10 : 0 }}><b>{p.paquete}</b> · {p.sesion_n}{p.total ? ` de ${p.total}` : " sesiones"} <span style={{ fontSize: 12, opacity: .6 }}>(última visita capturada)</span><Barra sellos={p.sesion_n} total={p.total} /></div>)}
        </Caja>}
        {d && !d.piloto && <Caja>Marcar sesiones desde aquí aún no está activo en {d.clienta.sucursal}. Puedes ver su tarjeta con el enlace de arriba.</Caja>}
        {d && d.piloto && !sinValidar && d.citas.length === 0 && <Caja>No hay una cita de hoy en el calendario con el celular de esta clienta.</Caja>}
        {listo && <Caja style={{ background: "rgba(16,185,129,.18)" }}>✅ Sesión marcada en el calendario.{listo.recalculada === false ? " La tarjeta se actualizará en la corrida de la mañana." : " La tarjeta ya se actualizó."}</Caja>}
        {d && d.piloto && !sinValidar && d.citas.map((c) => {
          const zonas = zonasDe(c); const falt = noHechas(c); const ya = c.vino;
          return (
            <Caja key={c.id}>
              <div style={{ fontWeight: 700 }}>{c.hora} · {c.titulo}</div>
              {c.descripcion && <div style={{ fontSize: 12, opacity: .7, margin: "4px 0 8px", whiteSpace: "pre-line" }}>{c.descripcion}</div>}
              {c.sesionesHoy.map((s, i) => <div key={i} style={{ fontSize: 13, marginTop: 4 }}>{s.paquete}{s.n ? ` · sesión ${s.n}` : ""}</div>)}
              {ya && modoCaptura && !(d.capturados || []).some((x) => x.fecha === d.dia) ? <div style={{ marginTop: 10 }}>
                <div style={{ fontWeight: 600 }}>✅ La sesión ya está marcada en el calendario.</div>
                {filas && <CapturaPaquetes filas={filas} setFilas={setFilas} deshabilitado={busy} combos={d.combos} />}
                {zonas.length > 0 && <div style={{ margin: "10px 0 4px", fontSize: 13, opacity: .8 }}>Zonas incluidas: desmarca las que NO se hicieron hoy</div>}
                {zonas.map((z) => (
                  <label key={z} style={{ display: "flex", gap: 8, alignItems: "center", padding: "6px 0", fontSize: 15 }}>
                    <input type="checkbox" checked={sel[c.id + z] !== false} onChange={(e) => setSel({ ...sel, [c.id + z]: e.target.checked })} /> {z}
                  </label>
                ))}
                <button className="btn-blue" style={{ width: "100%", padding: 12, marginTop: 10 }} disabled={busy} onClick={() => guardarCaptura(c)}>{busy ? "Guardando…" : "💾 Guardar paquete y seguir a agendar"}</button>
              </div> : ya ? <div style={{ marginTop: 10 }}>
                <div style={{ fontWeight: 600 }}>✅ Ya está marcada.{c.cierre?.length ? ` Faltó: ${c.cierre.join(", ")}.` : ""}</div>
                {siguiente === c.id ? <AgendarSiguiente token={token} sucursal={sucursal} cita={c} paquete={paqueteDe(c)} onListo={cargar} />
                  : suelta === c.id ? <AgendarSiguiente token={token} sucursal={sucursal} cita={c} paquete={paqueteDe(c)} zonas={c.cierre} onListo={cargar} />
                  : <>
                    {c.cierre?.length > 0 && <button className="btn-blue" style={{ width: "100%", padding: 12, marginTop: 10 }} onClick={() => setSuelta(c.id)}>📅 Agendar zona que faltó: {c.cierre.join(", ")}</button>}
                    <button className="btn-blue" style={{ width: "100%", padding: 12, marginTop: 10 }} onClick={() => setSiguiente(c.id)}>📅 Agendar siguiente sesión</button>
                    {(d.abiertas || []).includes(paqueteDe(c))
                      ? <div style={{ marginTop: 10, fontSize: 13, opacity: .85 }}>🕓 Cita abierta registrada para {paqueteDe(c)}.</div>
                      : <button className="btn-ghost" style={{ width: "100%", padding: 12, marginTop: 10 }} disabled={busy} onClick={() => dejarAbierta(c)}>🕓 Dejar cita abierta (la clienta agenda después)</button>}
                  </>}
              </div> : <>
                {modoCaptura && filas && <CapturaPaquetes filas={filas} setFilas={setFilas} deshabilitado={busy} combos={d.combos} />}
                {zonas.length > 0 && <div style={{ margin: "10px 0 4px", fontSize: 13, opacity: .8 }}>Zonas incluidas: desmarca las que NO se hicieron hoy</div>}
                {zonas.map((z) => (
                  <label key={z} style={{ display: "flex", gap: 8, alignItems: "center", padding: "6px 0", fontSize: 15 }}>
                    <input type="checkbox" checked={sel[c.id + z] !== false} onChange={(e) => setSel({ ...sel, [c.id + z]: e.target.checked })} /> {z}
                  </label>
                ))}
                {confirmar === c.id ? <div style={{ marginTop: 10 }}>
                  <div style={{ fontSize: 13, marginBottom: 8 }}>Se pondrá ✅ en esta cita del calendario{falt.length ? ` y se anotará: faltó ${falt.join(", ")}` : ""}.</div>
                  <div style={{ display: "flex", gap: 8 }}>
                    <button className="btn-ghost" style={{ flex: 1 }} onClick={() => setConfirmar(null)} disabled={busy}>Cancelar</button>
                    <button className="btn-blue" style={{ flex: 1 }} onClick={() => cerrar(c)} disabled={busy}>{busy ? "Guardando…" : "Confirmar"}</button>
                  </div>
                </div> : <button className="btn-blue" style={{ width: "100%", padding: 12, marginTop: 10 }} onClick={() => setConfirmar(c.id)}>
                  {modoCaptura ? (falt.length ? `✅ Guardar y cerrar sesión (faltó ${falt.join(", ")})` : "✅ Guardar y cerrar sesión") : falt.length ? `✅ Marcar sesión (faltó ${falt.join(", ")})` : "✅ Sesión completa"}
                </button>}
              </>}
            </Caja>
          );
        })}
      </div>
    </div>
  );
}
