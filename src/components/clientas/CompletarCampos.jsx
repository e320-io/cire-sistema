import { useState } from "react";
import { supabase } from "../../lib/supabase.js";
import { fmt } from "../../lib/constantes.js";
import { ALCALDIAS, ESTADOS, cpValido, domicilioDe, hayDomicilio } from "../../lib/domicilio.js";
import { candidatosRecibos, celular10, guardarDomicilioClienta, guardarTelefono, guardarTicket } from "../../lib/captura.js";
import { estilos, fechaCorta, sinTicketP } from "./ui.jsx";

// Campos para completar lo que falta, en la misma fila de la lista. `que` = "telefono" | "ticket" | "domicilio" (según el filtro activo).
// Al guardar llaman a onGuardado(mensaje): la lista se recarga y la fila desaparece sola cuando ya no le falta nada.

const Boton = ({ S, T, disabled, children, ...r }) => (
  <button disabled={disabled} {...r} style={{ ...S.chip(true), padding: "6px 12px", opacity: disabled ? 0.5 : 1, cursor: disabled ? "default" : "pointer" }}>{children}</button>);
const Error_ = ({ t }) => (t ? <div style={{ fontSize: 11, color: "#ef4444", marginTop: 4 }}>{t}</div> : null);

function EditorTelefono({ c, usuario, onGuardado, S, T }) {
  const sugerido = celular10(c.ficha_telefono);
  const [tel, setTel] = useState(sugerido);
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const guardar = async () => { setErr(""); setBusy(true); try { await guardarTelefono(supabase, { tarjId: c.id, telefono: tel, usuario }); onGuardado("Celular guardado"); } catch (e) { setErr(e.message); } setBusy(false); };
  return (
    <div>
      <div style={{ display: "flex", gap: 6 }}>
        <input style={{ ...S.input, padding: "6px 8px", fontSize: 12, width: 130 }} inputMode="numeric" maxLength={14} placeholder="Celular (10 dígitos)" value={tel}
          onChange={(e) => setTel(e.target.value)} onKeyDown={(e) => e.key === "Enter" && celular10(tel).length === 10 && guardar()} />
        <Boton S={S} T={T} disabled={busy || celular10(tel).length !== 10} onClick={guardar}>{busy ? "…" : "Guardar"}</Boton>
      </div>
      {sugerido && <div style={{ fontSize: 11, color: T.faint, marginTop: 4 }}>Sugerido: el de su ficha del sistema.</div>}
      <Error_ t={err} />
    </div>
  );
}

function EditorTicket({ c, p, usuario, onGuardado, S, T }) {
  const [txt, setTxt] = useState(""); const [cand, setCand] = useState(null);
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const verCandidatos = async () => { if (cand) return; try { setCand(await candidatosRecibos(supabase, c.sucursal_nombre, p.primera)); } catch { setCand([]); } };
  const guardar = async () => {
    setErr(""); setBusy(true);
    try { const r = await guardarTicket(supabase, { c, paquete: p, texto: txt, usuario }); onGuardado(`Ticket ${r.map((x) => `#${x.numero} (${fechaCorta(x.fecha)}, ${fmt(x.total)})`).join(" y ")} ligado a "${p.nombre}"`); }
    catch (e) { setErr(e.message); }
    setBusy(false);
  };
  const poner = (n) => setTxt((t) => (t.trim() ? t.trim() + ", " + n : String(n)));
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ fontSize: 11, color: T.sub, marginBottom: 3 }}>Ticket de <b style={{ color: S.txt }}>{p.nombre}</b>{p.primera ? ` · 1ª sesión ${fechaCorta(p.primera)}` : ""}</div>
      <div style={{ display: "flex", gap: 6 }}>
        <input style={{ ...S.input, padding: "6px 8px", fontSize: 12, width: 130 }} placeholder="# recibo (o 2)" value={txt} onFocus={verCandidatos}
          onChange={(e) => setTxt(e.target.value)} onKeyDown={(e) => e.key === "Enter" && txt.trim() && guardar()} />
        <Boton S={S} T={T} disabled={busy || !txt.trim()} onClick={guardar}>{busy ? "…" : "Guardar"}</Boton>
      </div>
      {cand && cand.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 5 }}>
          {cand.map((r) => (
            <button key={r.numero} onClick={() => poner(r.numero)} title={(r.servicios || []).join(", ")}
              style={{ ...S.chip(false), padding: "3px 8px", fontSize: 11 }}>#{r.numero} · {fechaCorta(r.fecha)} · {fmt(r.total)}</button>))}
          <span style={{ fontSize: 10, color: T.faint, alignSelf: "center" }}>sin ligar cerca de su 1ª sesión</span>
        </div>)}
      {cand && !cand.length && <div style={{ fontSize: 10, color: T.faint, marginTop: 4 }}>No hay recibos sin ligar cerca de esa fecha: escribe el número.</div>}
      <Error_ t={err} />
    </div>
  );
}

function EditorDomicilio({ c, usuario, onGuardado, S, T }) {
  const [abierto, setAbierto] = useState(false);
  const [dom, setDom] = useState(() => domicilioDe(c));
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setDom({ ...dom, [k]: e.target.value });
  const inp = { ...S.input, padding: "6px 8px", fontSize: 12, width: "100%", boxSizing: "border-box" };
  const guardar = async () => {
    setErr(""); setBusy(true);
    try { const r = await guardarDomicilioClienta(supabase, { c, dom, usuario }); onGuardado(r.mensaje); } catch (e) { setErr(e.message); }
    setBusy(false);
  };
  if (!c.clienta_id && !celular10(c.telefono))
    return <div style={{ fontSize: 11, color: "#f59e0b" }}>Sin celular ni ficha: captura primero su celular (filtro "Sin teléfono").</div>;
  if (!abierto)
    return <button onClick={() => setAbierto(true)} style={{ ...S.chip(false), padding: "5px 10px" }}>＋ {c.direccion ? "Corregir domicilio" : "Capturar domicilio"}</button>;
  return (
    <div style={{ minWidth: 300 }}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
        <input style={{ ...inp, gridColumn: "1 / -1" }} placeholder="Calle y número" value={dom.direccion} onChange={set("direccion")} />
        <input style={inp} placeholder="Colonia" value={dom.colonia} onChange={set("colonia")} />
        <input style={{ ...inp, ...(cpValido(dom.cp) ? {} : { borderColor: "#ef4444" }) }} placeholder="C.P. (5 dígitos)" inputMode="numeric" maxLength={5} value={dom.cp} onChange={set("cp")} />
        <input style={inp} list="alcaldias-lista" placeholder="Alcaldía / municipio" value={dom.alcaldia} onChange={set("alcaldia")} />
        <select style={inp} value={dom.estado} onChange={set("estado")}>{ESTADOS.map((e) => <option key={e}>{e}</option>)}</select>
        <datalist id="alcaldias-lista">{ALCALDIAS.map((a) => <option key={a} value={a} />)}</datalist>
      </div>
      <div style={{ display: "flex", gap: 6, marginTop: 6, alignItems: "center" }}>
        <Boton S={S} T={T} disabled={busy || !hayDomicilio(dom) || !cpValido(dom.cp)} onClick={guardar}>{busy ? "Ubicando…" : "Guardar y ubicar"}</Boton>
        <button onClick={() => setAbierto(false)} style={{ ...S.chip(false), padding: "5px 10px" }}>Cancelar</button>
      </div>
      <div style={{ fontSize: 10, color: T.faint, marginTop: 4 }}>Se guarda en su ficha y se ubica en el mapa. Necesita colonia, alcaldía o C.P.{!c.clienta_id && " Se creará su ficha."}</div>
      <Error_ t={err} />
    </div>
  );
}

export default function CompletarCampos({ c, que, usuario, onGuardado, T, light }) {
  const S = estilos(T, light);
  const comun = { c, usuario, onGuardado, S, T };
  if (que === "telefono") return <EditorTelefono {...comun} />;
  if (que === "ticket") return <div>{(c.paquetes || []).filter(sinTicketP).map((p) => <EditorTicket key={p.nombre} p={p} {...comun} />)}</div>;
  if (que === "domicilio") return <EditorDomicilio {...comun} />;
  return null;
}
