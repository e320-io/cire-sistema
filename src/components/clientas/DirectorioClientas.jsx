import { useEffect, useMemo, useState } from "react";
import { COLORES, fmt, fmtN } from "../../lib/constantes.js";
import { Badge, Barra, colorSuc, estilos, estadoDe, fechaCorta, minRestantes, nombreLimpio, norm, paqActivos, posibleUpsell, porTerminar, sinTicket, sinTicketP, textoSellos, zonaDe } from "./ui.jsx";
import ComprasLigadas from "./ComprasLigadas.jsx";
import CompletarCampos from "./CompletarCampos.jsx";
import TarjetaPreview from "./TarjetaPreview.jsx";

const CHIPS = [
  ["todas", "Todas", () => true],
  ["activas", "Con paquete activo", (c) => c.n_paquetes_activos > 0],
  ["sin_cita", "Sin próxima cita", (c) => estadoDe(c) === "sin_cita"],
  ["por_terminar", "Paquete por terminar", porTerminar],
  ["sin_ticket", "Paquete sin ticket", sinTicket],
  ["upsell", "💡 Posible upsell", posibleUpsell],
  ["sin_domicilio", "Sin domicilio", (c) => c.lat == null],
  ["revisar", "Tarjeta por revisar", (c) => c.nivel === "revisar"],
  ["sin_telefono", "Sin teléfono", (c) => !c.historica && !c.telefono],
  ["sin_ficha", "Sin ficha en el sistema", (c) => !c.historica && !c.clienta_id],
  ["antiguas", "Antiguas (fuera del calendario)", (c) => !!c.historica],
];
const POR_PAGINA = 40;

export default function DirectorioClientas({ filas, preset, setPreset, T, light, usuario, onGuardado }) {
  const S = estilos(T, light);
  const [q, setQ] = useState("");
  const [orden, setOrden] = useState({ k: "nombre", dir: 1 });
  const [pag, setPag] = useState(0);
  const [ficha, setFicha] = useState(null);

  const conteos = useMemo(() => Object.fromEntries(CHIPS.map(([k, , f]) => [k, filas.filter(f).length])), [filas]);
  const lista = useMemo(() => {
    const f = CHIPS.find(([k]) => k === preset)?.[2] || (() => true);
    const nq = norm(q).trim();
    const out = filas.filter(f).filter((c) => !nq || norm([c.nombre, c.telefono, c.email, c.colonia, c.alcaldia, ...paqActivos(c).map((p) => p.nombre)].join(" ")).includes(nq));
    const val = {
      nombre: (c) => norm(nombreLimpio(c.nombre)), sucursal: (c) => c.sucursal_nombre, zona: (c) => norm(zonaDe(c)) || null, correo: (c) => (c.email || "").toLowerCase() || null,
      paquetes: (c) => minRestantes(c), proxima: (c) => c.proxima_cita || null,
    }[orden.k];
    return out.sort((a, b) => {
      const A = val(a), B = val(b);
      if (A === B) return 0;
      if (A == null) return 1;   // vacíos al final, sin importar el sentido
      if (B == null) return -1;
      return (typeof A === "number" ? A - B : String(A).localeCompare(String(B), "es")) * orden.dir;
    });
  }, [filas, preset, q, orden]);

  useEffect(() => { setPag(0); }, [preset, q, orden, filas]);
  const pages = Math.max(1, Math.ceil(lista.length / POR_PAGINA));
  const pg = Math.min(pag, pages - 1);

  // Con estos filtros la fila trae campos para completar lo que falta, ahí mismo
  const QUE = { sin_telefono: "telefono", sin_ticket: "ticket", sin_domicilio: "domicilio", sin_ficha: "domicilio" };
  const que = QUE[preset];
  const [aviso, setAviso] = useState("");
  const guardado = async (msg) => { setAviso(msg); setTimeout(() => setAviso(""), 8000); await onGuardado?.(); };
  const cols = [["nombre", "Clienta"], ["sucursal", "Sucursal"], ["zona", "Zona"], ["correo", "Correo"], ["paquetes", "Paquetes activos y sellos"], ["proxima", "Próxima cita"], [null, "Estado"]];
  const colsVista = que ? [...cols, [null, "Completar aquí"]] : cols;
  const th = { padding: "10px 10px", textAlign: "left", fontSize: 11, color: T.sub, fontWeight: 600, whiteSpace: "nowrap", position: "sticky", top: 0, background: T.pageBg, zIndex: 1 };
  const td = { padding: "10px", verticalAlign: "middle" };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔍 Buscar por nombre, teléfono o colonia…" style={{ ...S.input, flex: "1 1 260px", maxWidth: 380 }} />
        <span style={{ fontSize: 12, color: T.sub }}><b style={{ color: S.txt }}>{fmtN(lista.length)}</b> clientas</span>
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {CHIPS.filter(([k]) => k !== "antiguas" || conteos.antiguas > 0).map(([k, l]) => (
          <button key={k} style={S.chip(preset === k)} onClick={() => setPreset(k)}>
            {l} <span style={{ opacity: 0.7, marginLeft: 4 }}>{fmtN(conteos[k])}</span>
          </button>))}
      </div>

      {preset === "upsell" && (
        <div style={{ ...S.card, borderLeft: "3px solid #a855f7", fontSize: 12, color: T.sub, padding: "10px 14px" }}>
          💡 <b style={{ color: S.txt }}>Posible upsell a Cuerpo completo:</b> paquete de láser activo por zonas (no cuerpo completo ni mantenimiento) con <b>3 o más sesiones</b> hechas
          y sin un Cuerpo completo activo. Ordénalas por "Paquetes activos y sellos" para ver primero a las más avanzadas.
        </div>)}
      <div style={{ ...S.card, padding: 0, overflow: "auto", maxHeight: 620 }}>
        <table style={{ borderCollapse: "collapse", width: "100%", fontSize: 13, color: S.txt }}>
          <thead><tr>{colsVista.map(([k, l]) => (
            <th key={l} style={{ ...th, cursor: k ? "pointer" : "default" }} onClick={k ? () => setOrden({ k, dir: orden.k === k ? -orden.dir : 1 }) : undefined}>
              {l}{orden.k === k ? (orden.dir > 0 ? " ▲" : " ▼") : ""}</th>))}</tr></thead>
          <tbody>
            {lista.slice(pg * POR_PAGINA, (pg + 1) * POR_PAGINA).map((c) => (
              <tr key={c.id} onClick={() => setFicha(c)} style={{ borderTop: `1px solid ${T.div}`, cursor: "pointer" }}
                onMouseEnter={(e) => (e.currentTarget.style.background = T.hoverBg)} onMouseLeave={(e) => (e.currentTarget.style.background = "")}>
                <td style={td}><div style={{ fontWeight: 600 }}>{nombreLimpio(c.nombre)}</div><div style={{ fontSize: 11, color: T.faint }}>{c.telefono || "sin teléfono"}</div></td>
                <td style={{ ...td, color: colorSuc(c.sucursal_nombre, light), fontWeight: 600 }}>{c.sucursal_nombre}</td>
                <td style={{ ...td, color: zonaDe(c) ? S.txt : T.faint }}>{zonaDe(c) || "—"}</td>
                <td style={{ ...td, fontSize: 12, color: c.email ? S.txt : T.faint, maxWidth: 200, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={c.email || ""}>{c.email || "—"}</td>
                <td style={{ ...td, minWidth: 230 }}><Paquetes c={c} T={T} /></td>
                <td style={td}>{c.proxima_cita ? fechaCorta(c.proxima_cita) : <span style={{ color: T.faint }}>—</span>}</td>
                <td style={td}><Badge k={estadoDe(c)} /></td>
                {que && <td style={{ ...td, minWidth: 310, verticalAlign: "top", cursor: "default" }} onClick={(e) => e.stopPropagation()}>
                  <CompletarCampos c={c} que={que} usuario={usuario} onGuardado={guardado} T={T} light={light} /></td>}
              </tr>))}
            {!lista.length && <tr><td colSpan={colsVista.length} style={{ padding: 30, textAlign: "center", color: T.faint }}>Sin resultados</td></tr>}
          </tbody>
        </table>
      </div>
      {pages > 1 && (
        <div style={{ display: "flex", gap: 8, alignItems: "center", justifyContent: "flex-end", fontSize: 12, color: T.sub }}>
          <button style={S.chip(false)} disabled={pg === 0} onClick={() => setPag(pg - 1)}>← Anterior</button>
          Página {pg + 1} de {pages}
          <button style={S.chip(false)} disabled={pg >= pages - 1} onClick={() => setPag(pg + 1)}>Siguiente →</button>
        </div>)}

      {aviso && <div style={{ position: "fixed", right: 24, bottom: 24, zIndex: 6000, maxWidth: 380, padding: "12px 16px", borderRadius: 12, fontSize: 13, background: "#10b981", color: "#fff", boxShadow: "0 8px 24px rgba(0,0,0,.25)" }}>✓ {aviso}</div>}
      {ficha && <Ficha c={ficha} onClose={() => setFicha(null)} T={T} light={light} S={S} />}
    </div>
  );
}

// Cada paquete activo con SU propio avance (nunca la suma de varios paquetes).
function Paquetes({ c, T }) {
  const act = paqActivos(c);
  if (!act.length) return <span style={{ color: T.faint }}>—</span>;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      {act.slice(0, 3).map((p, i) => (
        <div key={i}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 12 }}>
            <span style={{ display: "flex", gap: 6, alignItems: "baseline", minWidth: 0 }}><span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 140 }}>{p.nombre}{p.mant ? " (mant.)" : ""}</span>{sinTicketP(p) && <span title="No hay un recibo de Zettle ligado a este paquete" style={{ color: "#f59e0b", fontSize: 10, whiteSpace: "nowrap" }}>⚠ sin ticket</span>}</span>
            <b style={{ whiteSpace: "nowrap" }}>{textoSellos(p)}</b>
          </div>
          {p.total ? <Barra valor={p.sellos} max={p.total} T={T} alto={4} /> : null}
        </div>))}
      {act.length > 3 && <div style={{ fontSize: 11, color: T.faint }}>+{act.length - 3} paquete{act.length - 3 > 1 ? "s" : ""} más</div>}
    </div>
  );
}

// ── Ficha lateral: todo el detalle de una clienta, sin ensuciar la tabla ──
function Ficha({ c, onClose, T, light, S }) {
  useEffect(() => {
    const f = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", f); return () => window.removeEventListener("keydown", f);
  }, []);
  const fila = (l, v) => v ? (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "7px 0", borderTop: `1px solid ${T.div}`, fontSize: 13 }}>
      <span style={{ color: T.sub }}>{l}</span><span style={{ color: S.txt, textAlign: "right" }}>{v}</span>
    </div>) : null;
  const sec = (t, hijos) => <div style={{ marginTop: 18 }}><div style={S.h}>{t}</div>{hijos}</div>;
  const PREC = { calle: "calle y número", colonia: "centro de la colonia", alcaldia: "solo alcaldía (aproximada)" };
  const tel = c.telefono;

  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.45)", zIndex: 5000, display: "flex", justifyContent: "flex-end" }}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: "min(460px,100%)", height: "100%", overflowY: "auto", background: T.pageBg, padding: 22, boxShadow: "-8px 0 30px rgba(0,0,0,.3)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
          <div>
            <div style={{ fontSize: 20, fontWeight: 800, color: S.txt }}>{nombreLimpio(c.nombre)}</div>
            <div style={{ fontSize: 13, color: colorSuc(c.sucursal_nombre, light), fontWeight: 600, marginTop: 2 }}>Cire {c.sucursal_nombre}</div>
          </div>
          <button onClick={onClose} style={{ ...S.chip(false), fontSize: 16, padding: "2px 10px" }}>✕</button>
        </div>
        <div style={{ marginTop: 10 }}><Badge k={estadoDe(c)} /></div>
        {c.ficha_via === "nombre" && <div style={{ marginTop: 8, fontSize: 12, color: "#f59e0b" }}>⚠ Su ficha del sistema se empató por <b>nombre</b> (no por celular): verifica que sea la misma persona.</div>}
        {c.ficha_via === "otra_sucursal" && <div style={{ marginTop: 8, fontSize: 12, color: T.sub }}>Su ficha del sistema está en <b>{c.ficha_sucursal}</b> (mismo celular). La ficha no se mueve de sucursal.</div>}
        {tel && (
          <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
            <a href={`https://wa.me/52${tel}`} target="_blank" rel="noreferrer" style={{ ...S.chip(true), textDecoration: "none", background: "#10b981", borderColor: "#10b981" }}>💬 WhatsApp</a>
            <a href={`tel:+52${tel}`} style={{ ...S.chip(false), textDecoration: "none" }}>📞 {tel}</a>
          </div>)}

        {c.email && <div style={{ marginTop: 10, fontSize: 13 }}><a href={`mailto:${c.email}`} style={{ color: "#2721E8", textDecoration: "none" }}>✉ {c.email}</a></div>}

        {!c.historica && sec("TARJETA WALLET · VISTA PREVIA", <TarjetaPreview c={c} T={T} />)}
        {sec("DOMICILIO", c.lat != null || c.direccion ? <>
          {fila("Dirección capturada", c.direccion)}
          {fila("Colonia", c.colonia)}{fila("Alcaldía / municipio", c.alcaldia)}{fila("C.P.", c.cp)}
          {fila("Precisión en el mapa", PREC[c.geo_precision])}
        </> : <div style={{ fontSize: 13, color: T.faint }}>Sin domicilio. Hay que pedirle CP o colonia.</div>)}
        {!c.historica && sec("RECIBOS LIGADOS", <ComprasLigadas c={c} T={T} S={S} />)}
        {c.historica && <div style={{ marginTop: 18, fontSize: 12, color: T.faint }}>Clienta del POS que no está en el calendario: no tiene paquetes ni sellos aquí.</div>}
        {(c.como_nos_conocio || c.fecha_ingreso) && sec("OTROS", <>{fila("Cómo nos conoció", c.como_nos_conocio)}{fila("Fecha de ingreso", c.fecha_ingreso && fechaCorta(c.fecha_ingreso))}</>)}
      </div>
    </div>
  );
}
