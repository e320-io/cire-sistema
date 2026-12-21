import React, { useEffect, useState } from "react";
import { C, S, fechaLarga, cap, Calendario } from "./ui.jsx";
import { apiTarjetas } from "../../lib/tarjetas.js";

// "Tengo un paquete y no he agendado mi siguiente sesión": la clienta llega con el enlace privado de su tarjeta (?t=<código>).
// Las reglas viven en el servidor (edge function tarjetas): mínimo 1 mes desde su última sesión (Valle 2), una sola cita por paquete,
// sin sábados si su tarjeta no es de las verificadas, y nada se agenda sin horario libre en el Calendar de la sucursal.
export default function AgendarSiguienteClienta({ token, slug, onVolver, setErr }) {
  const [d, setD] = useState(null); const [paquete, setPaquete] = useState(""); const [dia, setDia] = useState(""); const [hora, setHora] = useState("");
  const [busy, setBusy] = useState(false); const [ok, setOk] = useState(null); const [fallo, setFallo] = useState("");
  const [mes, setMes] = useState(""); const [nombre, setNombre] = useState(""); const [tel, setTel] = useState(""); const [datos, setDatos] = useState(token ? { token } : null);
  const cargar = (p, dts = datos) => { setD(null); setDia(""); setHora(""); apiTarjetas("clienta_horarios", { ...dts, paquete: p || undefined }).then(setD).catch((e) => { if (token) setFallo(e.message); else { setErr?.(e.message); setDatos(null); } }); };
  useEffect(() => { if (datos) cargar("", datos); }, []); // eslint-disable-line
  // al llegar los horarios se deja elegido el primer día libre (igual que en "Reagendar") y el calendario en ese mes
  useEffect(() => { const f = Object.keys(d?.dias ?? {}).sort(); if (f.length) { setMes(f[0].slice(0, 7)); setDia(f[0]); setHora(""); } }, [d]);
  const buscar = () => { setErr?.(""); const dts = { slug, nombre: nombre.trim(), telefono: tel }; setDatos(dts); cargar("", dts); };
  const volver = <button style={S.link} onClick={onVolver}>← Volver</button>;

  if (ok) return (
    <div style={S.tarjeta}>
      <div style={{ fontSize: 22, fontWeight: 800, color: C.verde }}>¡Listo! 🎉</div>
      <div style={{ margin: "10px 0", fontSize: 16 }}>Tu siguiente sesión quedó agendada:</div>
      <div style={{ fontSize: 18, fontWeight: 700, color: C.verde }}>{cap(fechaLarga(ok.fecha))}</div>
      <div style={{ fontSize: 18, fontWeight: 700, color: C.verde }}>{ok.hora} – {ok.horaFin} · CIRE {ok.sucursal}</div>
      {!ok.sesion && <div style={{ fontSize: 13, marginTop: 10, opacity: .8 }}>Recepción confirmará contigo el número de sesión al llegar.</div>}
      <div style={{ fontSize: 13, marginTop: 10, opacity: .8 }}>Si necesitas cambiarla, usa «Reagendar mi cita».</div>
    </div>
  );
  if (!datos) return (
    <div style={S.tarjeta}>
      <div style={{ fontWeight: 800, color: C.verde, fontSize: 18, marginBottom: 4 }}>Agenda tu siguiente sesión</div>
      <div style={{ fontSize: 14, marginBottom: 14 }}>Escribe tus datos para encontrar tu paquete.</div>
      <label style={S.etiqueta}>Nombre y apellido</label>
      <input style={S.input} value={nombre} onChange={(e) => setNombre(e.target.value)} autoComplete="name" />
      <label style={S.etiqueta}>Celular (10 dígitos)</label>
      <input style={S.input} inputMode="numeric" value={tel} onChange={(e) => setTel(e.target.value.replace(/\D/g, "").slice(0, 10))} autoComplete="tel" />
      <button style={S.boton(nombre.trim().length > 2 && tel.length === 10)} disabled={!(nombre.trim().length > 2 && tel.length === 10)} onClick={buscar}>Buscar mi paquete</button>
      <div style={{ marginTop: 6 }}>{volver}</div>
    </div>
  );
  if (fallo) return <div style={S.tarjeta}><div style={{ fontWeight: 700, color: C.verde, marginBottom: 6 }}>No pudimos continuar</div>{fallo}<div style={{ marginTop: 10 }}>{volver}</div></div>;
  if (!d) return <div style={S.pildora}>Buscando tus horarios…</div>;
  if (d.mensaje && !d.paquetes?.length) return <div style={S.tarjeta}>{d.mensaje}<div style={{ marginTop: 10 }}>{volver}</div></div>;
  if (!d.paquete) return (
    <div style={S.tarjeta}>
      <div style={{ fontWeight: 800, color: C.verde, marginBottom: 10 }}>Hola, {d.nombre} 👋 ¿Cuál paquete quieres continuar?</div>
      {d.paquetes.map((p) => <button key={p} style={{ ...S.boton(true), marginBottom: 8 }} onClick={() => { setPaquete(p); cargar(p, datos); }}>{p}</button>)}
      {volver}
    </div>
  );
  if (d.yaTiene) return <div style={S.tarjeta}><div style={{ fontWeight: 800, color: C.verde, marginBottom: 6 }}>Ya tienes una cita 💛</div>{d.mensaje}<div style={{ marginTop: 10 }}>{volver}</div></div>;
  const dias = Object.keys(d.dias);
  const agendar = async () => {
    setBusy(true); setErr?.("");
    try { setOk(await apiTarjetas("clienta_agendar", { ...datos, paquete: d.paquete, fecha: dia, hora })); }
    catch (e) { setErr?.(e.message); cargar(d.paquete, datos); }
    setBusy(false);
  };
  return (
    <div style={S.tarjeta}>
      <div style={{ fontWeight: 800, color: C.verde, fontSize: 18 }}>Hola, {d.nombre} 👋</div>
      <div style={{ margin: "6px 0 12px", fontSize: 15 }}>Agenda tu siguiente sesión de <b>{d.paquete}</b>{d.total ? ` (sesión ${d.siguiente} de ${d.total})` : ""}.</div>
      {dias.length === 0 ? <div style={S.pildora}>Por ahora no hay horarios libres a partir de {cap(fechaLarga(d.minimo))}. Escríbenos por WhatsApp y te ayudamos.</div> : <>
        <div style={{ ...S.pildora, fontSize: 13 }}>Disponible desde el <b>{fechaLarga(d.minimo)}</b> (deben pasar 4 semanas desde tu última sesión; en Valle, 8).</div>
        <div style={{ fontWeight: 800, fontSize: 18, color: C.verde, margin: "14px 0 12px" }}>Elige el día</div>
        {mes && <Calendario dias={d.dias} dia={dia} mes={mes} setMes={setMes} onPick={(f) => { setDia(f); setHora(""); }} />}
        {dia && <>
          <div style={{ fontWeight: 800, fontSize: 18, color: C.verde, margin: "22px 0 4px" }}>Elige la hora</div>
          <div style={{ fontSize: 13, color: C.suave, marginBottom: 12 }}>{cap(fechaLarga(dia))}</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 8, marginBottom: 16 }}>
            {(d.dias[dia] || []).map((h) => <button key={h} style={S.hora(hora === h)} onClick={() => setHora(h)}>{h}</button>)}
          </div></>}
        {dia && hora && <button style={S.boton(!busy)} disabled={busy} onClick={agendar}>{busy ? "Agendando…" : `Confirmar ${cap(fechaLarga(dia))} · ${hora}`}</button>}
      </>}
      <div style={{ marginTop: 6 }}>{volver}</div>
    </div>
  );
}
