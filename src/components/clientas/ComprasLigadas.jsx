import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase.js";
import { fmt } from "../../lib/constantes.js";
import { fechaCorta } from "./ui.jsx";

// Recibos ligados a la clienta (vista clientas_calendario_recibos): fecha, número, concepto y monto de cada uno, para compararlos con sus
// paquetes y ver de un vistazo a cuál le falta su ticket. Un recibo puede pagar uno o varios paquetes (o ser un anticipo / liquidación).
export default function ComprasLigadas({ c, T, S }) {
  const [filas, setFilas] = useState(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    setFilas(null); setErr("");
    supabase.from("clientas_calendario_recibos").select("numero,fecha,total,servicios,metodo_pago,origen").eq("tarj_id", c.id).order("fecha", { ascending: false })
      .then(({ data, error }) => (error ? setErr(error.message) : setFilas(data)));
  }, [c.id]);

  if (err) return <div style={{ fontSize: 12, color: "#ef4444" }}>{/schema cache|clientas_calendario_recibos/i.test(err) ? "Falta aplicar la migración 063_clientas_calendario.sql en Supabase." : err}</div>;
  if (!filas) return <div style={{ fontSize: 12, color: T.faint }}>Cargando recibos…</div>;
  if (!filas.length) return <div style={{ fontSize: 13, color: T.faint }}>Sin recibos ligados. Se ligan con el número del recibo de Zettle anotado en la descripción de sus citas (Google Calendar) o en el ticket del POS.</div>;
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, padding: "4px 0 8px", color: S.txt }}>
        <span style={{ color: T.sub }}>{filas.length} recibo{filas.length > 1 ? "s" : ""} ligado{filas.length > 1 ? "s" : ""}</span><b>{fmt(c.ingreso_total)}</b>
      </div>
      {filas.map((r, i) => (
        <div key={i} style={{ display: "grid", gridTemplateColumns: "56px 1fr auto", gap: 8, padding: "7px 0", borderTop: `1px solid ${T.div}`, fontSize: 12, color: S.txt }}>
          <div><div>{fechaCorta(r.fecha)}</div><div style={{ color: T.faint, fontSize: 11, fontFamily: "monospace" }}>{r.origen === "pos" ? "POS" : "#" + r.numero}</div></div>
          <div style={{ color: T.sub, minWidth: 0 }}>{(r.servicios || []).join(", ") || "—"}</div>
          <div style={{ fontWeight: 600, textAlign: "right" }}>{fmt(r.total)}</div>
        </div>))}
      <div style={{ fontSize: 11, color: T.faint, marginTop: 8 }}>Compáralos con los paquetes de la tarjeta: un recibo puede pagar varios paquetes, o ser un anticipo o una liquidación.</div>
    </div>
  );
}
