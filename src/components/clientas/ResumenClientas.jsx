import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase.js";
import { COLORES, fmtN } from "../../lib/constantes.js";
import { Barra, colorSuc, estilos, estadoDe, pct, porTerminar, sinTicket } from "./ui.jsx";

export default function ResumenClientas({ filas, suc, sucNames, T, light, irALista }) {
  const S = estilos(T, light);
  const [sinUbicar, setSinUbicar] = useState(null); // { conTexto, sinTexto }
  // Fichas con domicilio sin ubicar en el mapa (respeta la sucursal elegida): con dirección escrita y sin dirección escrita
  useEffect(() => {
    const base = () => { const q = supabase.from("clientas").select("id", { count: "exact", head: true }).eq("geo_precision", "sin_ubicar"); return suc === "Todas" ? q.in("sucursal_nombre", sucNames) : q.eq("sucursal_nombre", suc); };
    Promise.all([base().not("direccion", "is", null), base().is("direccion", null)]).then(([a, b]) => setSinUbicar({ conTexto: a.count ?? 0, sinTexto: b.count ?? 0 }));
  }, [suc, sucNames.join(",")]);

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
    ["Sin teléfono en el calendario", filas.filter((c) => !c.telefono).length, "No se les puede escribir por WhatsApp ni empatar con su ficha. Hay que agregar su celular en el título de su evento del calendario.", "sin_telefono"],
    ["Sin ficha en el sistema", filas.filter((c) => !c.clienta_id).length, "Están en el calendario, pero no hay una ficha con su celular en el sistema (POS): nunca se registraron ahí, el celular del calendario es distinto al de su ficha, o su ficha está en otra sucursal.", "sin_ficha"],
    ["Paquete sin ticket", filas.filter(sinTicket).length, "Alguno de sus paquetes activos no tiene un recibo de Zettle ligado: ni en los eventos de sus sesiones, ni en el concepto de sus recibos, ni en el POS. Revisa su ficha.", "sin_ticket"],
    ["Sin domicilio", filas.filter((c) => c.lat == null).length, "Falta pedirles CP o colonia para ubicarlas en el mapa.", "sin_domicilio"],
    ["Tarjeta por revisar", filas.filter((c) => c.nivel === "revisar").length, "El cálculo de sus sellos tiene baja confianza: conviene que recepción lo confirme.", "revisar"],
    ...(sinUbicar != null ? [["Direcciones que no se pudieron ubicar", sinUbicar.conTexto, "Tienen la dirección escrita, pero el mapa no la encontró: calle mal escrita, solo manzana y lote, o sin colonia." + (sinUbicar.sinTexto ? ` Además hay ${sinUbicar.sinTexto} fichas sin dirección escrita (la tiene el expediente).` : ""), null]] : []),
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
