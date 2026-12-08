import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase.js";

// Revisión de wallets: "Está bien" / "Algo está mal" por tarjeta. Se guarda en tarj_revision (migración 072), una fila por clienta,
// con el estado de la tarjeta en ese momento para poder corregir el cálculo después.
export const MOTIVOS = ["Sesiones de más", "Sesiones de menos", "Total del paquete incorrecto", "Paquete de más (no existe)", "Falta un paquete", "Paquetes que deberían ser uno solo", "Combo mal armado", "Próxima cita incorrecta", "Otro"];

export async function cargarRevisiones() {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from("tarj_revision").select("tarj_id,veredicto,motivos,nota,revisado_por,revisado_en,resuelto").order("tarj_id").range(from, from + 999);
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) break;
  }
  return out;
}

export default function RevisionWallet({ c, rev, usuario, onGuardado, S, T }) {
  const [modo, setModo] = useState(null); // null | "mal"
  const [motivos, setMotivos] = useState([]);
  const [nota, setNota] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => { setModo(null); setMotivos(rev?.motivos || []); setNota(rev?.nota || ""); setErr(""); }, [c.id]);

  const guardar = async (veredicto) => {
    setBusy(true); setErr("");
    const fila = { tarj_id: c.id, veredicto, motivos: veredicto === "mal" ? motivos : [], nota: veredicto === "mal" ? nota.trim() || null : null,
      snapshot: { nombre: c.nombre, sucursal: c.sucursal_nombre, nivel: c.nivel, paquetes: c.paquetes || [] },
      revisado_por: usuario || null, revisado_en: new Date().toISOString(), resuelto: false, resuelto_en: null, resuelto_nota: null };
    const { error } = await supabase.from("tarj_revision").upsert(fila, { onConflict: "tarj_id" });
    setBusy(false);
    if (error) return setErr(/tarj_revision|schema cache/i.test(error.message) ? "Falta aplicar la migración 072_tarj_revision.sql en Supabase." : error.message);
    setModo(null);
    onGuardado?.({ ...fila, snapshot: undefined });
  };

  const btn = (bg, on) => ({ flex: 1, padding: "10px 12px", borderRadius: 10, border: `1px solid ${bg}`, background: on ? bg : "transparent", color: on ? "#fff" : bg, fontWeight: 700, fontSize: 13, cursor: "pointer", opacity: busy ? 0.6 : 1 });
  const marcado = rev?.veredicto;

  return (
    <div style={{ ...S.card, marginTop: 10, padding: 12 }}>
      <div style={{ fontSize: 12, color: T.sub, marginBottom: 8 }}>
        {marcado === "bien" && <>✅ Marcada como <b style={{ color: "#10b981" }}>bien</b></>}
        {marcado === "mal" && <>⚠️ Marcada con <b style={{ color: "#ef4444" }}>error</b>{rev.resuelto ? " · ya corregida" : ""}</>}
        {!marcado && "¿La tarjeta refleja lo que realmente tiene la clienta?"}
        {marcado && rev.revisado_por && <span style={{ color: T.faint }}> · {rev.revisado_por}</span>}
      </div>
      {marcado === "mal" && (rev.motivos?.length > 0 || rev.nota) && modo !== "mal" && (
        <div style={{ fontSize: 12, color: S.txt, marginBottom: 8 }}>{(rev.motivos || []).join(" · ")}{rev.nota ? <div style={{ color: T.sub, marginTop: 2 }}>“{rev.nota}”</div> : null}</div>)}
      <div style={{ display: "flex", gap: 8 }}>
        <button disabled={busy} style={btn("#10b981", marcado === "bien")} onClick={() => guardar("bien")}>✅ Está bien</button>
        <button disabled={busy} style={btn("#ef4444", marcado === "mal" || modo === "mal")} onClick={() => setModo("mal")}>⚠️ Algo está mal</button>
      </div>
      {modo === "mal" && (
        <div style={{ marginTop: 10 }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {MOTIVOS.map((m) => <button key={m} style={S.chip(motivos.includes(m))} onClick={() => setMotivos((x) => x.includes(m) ? x.filter((y) => y !== m) : [...x, m])}>{m}</button>)}
          </div>
          <textarea value={nota} onChange={(e) => setNota(e.target.value)} rows={3} placeholder="¿Qué está mal y cómo debería verse? (ej. lleva 5 de 8 en axilas, no 3)"
            style={{ ...S.input, width: "100%", marginTop: 8, resize: "vertical", boxSizing: "border-box" }} />
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            <button disabled={busy || (!motivos.length && !nota.trim())} style={{ ...btn("#ef4444", true), opacity: busy || (!motivos.length && !nota.trim()) ? 0.5 : 1 }} onClick={() => guardar("mal")}>Guardar error</button>
            <button disabled={busy} style={S.chip(false)} onClick={() => setModo(null)}>Cancelar</button>
          </div>
        </div>)}
      {err && <div style={{ marginTop: 8, fontSize: 12, color: "#ef4444" }}>{err}</div>}
    </div>
  );
}
