import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase.js";
import { COLORES, fmtN } from "../../lib/constantes.js";
import { Barra, colorSuc, estilos, estadoDe, pct, porTerminar } from "./ui.jsx";

export default function ResumenClientas({ filas, suc, sucNames, T, light, irALista }) {
  const S = estilos(T, light);
  const [sinUbicar, setSinUbicar] = useState(null);
  useEffect(() => {
    supabase.from("clientas").select("id", { count: "exact", head: true }).eq("geo_precision", "sin_ubicar").then(({ count }) => setSinUbicar(count ?? null));
  }, []);

  const n = filas.length;
  const conPaquete = filas.filter((c) => c.n_paquetes_activos > 0).length;
  const sinCita = filas.filter((c) => estadoDe(c) === "sin_cita").length;
  const conDomicilio = filas.filter((c) => c.lat != null).length;
  const terminar = filas.filter(porTerminar).length;

  const kpi = (l, v, sub, color, onClick) => (
    <div onClick={onClick} style={{ ...S.card, cursor: onClick ? "pointer" : "default", borderTop: `3px solid ${color}` }}>
      <div style={{ fontSize: 12, color: T.sub }}>{l}</div>
      <div style={{ fontSize: 30, fontWeight: 800, color: S.txt, marginTop: 4, lineHeight: 1.1 }}>{v}</div>
      <div style={{ fontSize: 12, color: T.faint, marginTop: 6 }}>{sub}</div>
    </div>
  );

  const porSuc = sucNames.map((s) => {
    const f = filas.filter((c) => c.sucursal_nombre === s);
    return { s, total: f.length, dom: f.filter((c) => c.lat != null).length };
  }).filter((x) => x.total);

  const calidad = [
    ["Sin teléfono en el calendario", filas.filter((c) => !c.telefono).length, "No se les puede escribir ni empatar con su ficha.", null],
    ["Sin ficha en el sistema", filas.filter((c) => !c.clienta_id).length, "Están en el calendario pero no en la base de clientas (no se empató su celular).", null],
    ["Paquete activo sin compra ligada", filas.filter((c) => c.n_paquetes_activos > 0 && !(c.ingreso_total > 0)).length, "Falta el número de recibo de Zettle en la descripción de su cita de la primera sesión: sin él no se sabe cuánto compró.", "sin_compra"],
    ["Sin domicilio", filas.filter((c) => c.lat == null).length, "Falta pedirles CP o colonia para ubicarlas en el mapa.", "sin_domicilio"],
    ["Tarjeta por revisar", filas.filter((c) => c.nivel === "revisar").length, "El cálculo de sus sellos tiene baja confianza: conviene que recepción lo confirme.", "revisar"],
    ...(sinUbicar != null ? [["Direcciones que no se pudieron ubicar", sinUbicar, "Capturadas en el directorio pero el geocodificador no las encontró.", null]] : []),
  ];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 12 }}>
        {kpi("Clientas en el calendario", fmtN(n), suc === "Todas" ? "Todas las sucursales" : suc, "#2721E8", () => irALista("todas"))}
        {kpi("Con paquete activo", fmtN(conPaquete), `${pct(conPaquete, n)}% de las clientas`, "#10b981", () => irALista("activas"))}
        {kpi("Sin próxima cita", fmtN(sinCita), terminar ? `${fmtN(terminar)} están por terminar su paquete` : "Con paquete activo y sin cita agendada", "#f59e0b", () => irALista("sin_cita"))}
        {kpi("Con domicilio", `${pct(conDomicilio, n)}%`, `${fmtN(conDomicilio)} de ${fmtN(n)} ubicables en el mapa`, "#a855f7", () => irALista("sin_domicilio"))}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(320px,1fr))", gap: 12 }}>
        <div style={S.card}>
          <div style={S.h}>COBERTURA DE DOMICILIO POR SUCURSAL</div>
          {porSuc.map((x) => (
            <div key={x.s} style={{ marginBottom: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: S.txt, marginBottom: 4 }}>
                <b style={{ color: colorSuc(x.s, light) }}>{x.s}</b><span>{pct(x.dom, x.total)}% <span style={{ color: T.faint }}>({fmtN(x.dom)} de {fmtN(x.total)})</span></span>
              </div>
              <Barra valor={x.dom} max={x.total} color={colorSuc(x.s, light)} T={T} />
            </div>))}
          <div style={{ fontSize: 12, color: T.faint, marginTop: 4 }}>
            El mapa y las zonas solo pueden mostrar clientas con domicilio. La forma más rápida de subir esto es pedir CP o colonia al activar su tarjeta.
          </div>
        </div>

        <div style={S.card}>
          <div style={S.h}>CALIDAD DE LOS DATOS</div>
          {calidad.map(([l, v, ayuda, p]) => (
            <div key={l} style={{ display: "flex", gap: 12, alignItems: "center", padding: "9px 0", borderTop: `1px solid ${T.div}` }}>
              <div style={{ minWidth: 44, fontSize: 18, fontWeight: 800, color: v ? S.txt : "#10b981", textAlign: "right" }}>{fmtN(v)}</div>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 13, color: S.txt }}>{l}</div>
                <div style={{ fontSize: 11, color: T.faint }}>{ayuda}</div>
              </div>
              {p && v > 0 && <button style={S.chip(false)} onClick={() => irALista(p)}>Ver</button>}
            </div>))}
        </div>
      </div>
    </div>
  );
}
