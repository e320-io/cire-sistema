import { useEffect, useState } from "react";
import { cargarRevisiones } from "./RevisionWallet.jsx";
import { COLORES, fmtN } from "../../lib/constantes.js";
import { Barra, colorSuc, estilos, estadoDe, pct, porTerminar, sinTicket } from "./ui.jsx";

export default function ResumenClientas({ filas, suc, sucNames, T, light, irALista }) {
  const S = estilos(T, light);
  const [malBien, setMalBien] = useState(() => new Set()); // tarjetas que recepción ya marcó "Está bien" (salen de "por revisar")
  useEffect(() => { cargarRevisiones().then((r) => setMalBien(new Set(r.filter((x) => x.veredicto === "bien").map((x) => x.tarj_id)))).catch(() => {}); }, []);
  // Con el interruptor "Todas" prendido, `filas` trae también las clientas antiguas del POS (marcadas historica). Todo lo que depende del calendario
  // (paquetes, citas, tarjeta, teléfono del calendario) se cuenta solo con las del calendario; el domicilio se cuenta con todas.
  const cal = filas.filter((c) => !c.historica);
  const nAnt = filas.length - cal.length;
  const n = cal.length;
  const conPaquete = cal.filter((c) => c.n_paquetes_activos > 0).length;
  const sinCita = cal.filter((c) => estadoDe(c) === "sin_cita").length;
  const conDomicilio = filas.filter((c) => c.lat != null).length;
  const terminar = cal.filter(porTerminar).length;
  const sinPunto = filas.filter((c) => c.lat == null);
  const porCorregir = sinPunto.filter((c) => (c.direccion || "").trim()).length; // dirección escrita que el mapa no ubicó
  const sinDireccion = sinPunto.length - porCorregir;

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
    ["Sin teléfono en el calendario", cal.filter((c) => !c.telefono).length, "No se les puede escribir por WhatsApp ni empatar con su ficha. Hay que agregar su celular en el título de su evento del calendario.", "sin_telefono"],
    ["Sin ficha en el sistema", cal.filter((c) => !c.clienta_id).length, "Están en el calendario, pero no hay una ficha con su celular en el sistema (POS): nunca se registraron ahí, el celular del calendario es distinto al de su ficha, o su ficha está en otra sucursal.", "sin_ficha"],
    ["Paquete sin ticket", cal.filter(sinTicket).length, "Alguno de sus paquetes activos no tiene un recibo de Zettle ligado: ni en los eventos de sus sesiones, ni en el concepto de sus recibos, ni en el POS. Revisa su ficha.", "sin_ticket"],
    ["Sin domicilio", sinPunto.length, `${fmtN(sinDireccion)} no tienen dirección escrita y ${fmtN(porCorregir)} la tienen pero incompleta o con errores, así que el mapa no la ubicó. Se completan o corrigen con «Completar aquí» en la lista.`, "sin_domicilio"],
    ["Tarjeta por revisar", cal.filter((c) => c.nivel === "revisar" && !malBien.has(c.id)).length, "El cálculo de sus sellos tiene baja confianza: conviene que recepción lo confirme.", "revisar"],
  ];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 12 }}>
        {kpi(nAnt ? "Clientas (calendario + antiguas)" : "Clientas en el calendario", fmtN(filas.length), nAnt ? `${fmtN(n)} del calendario · ${fmtN(nAnt)} antiguas` : (suc === "Todas" ? "Todas las sucursales" : suc), "#2721E8", () => irALista("todas"))}
        {kpi("Con paquete activo", fmtN(conPaquete), `${pct(conPaquete, n)}% de las clientas`, "#10b981", () => irALista("activas"))}
        {kpi("Sin próxima cita", fmtN(sinCita), terminar ? `${fmtN(terminar)} están por terminar su paquete` : "Con paquete activo y sin cita agendada", "#f59e0b", () => irALista("sin_cita"))}
        {kpi("Con domicilio", `${pct(conDomicilio, filas.length)}%`, `${fmtN(conDomicilio)} de ${fmtN(filas.length)} ubicadas en el mapa`, "#a855f7", () => irALista("sin_domicilio"))}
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
