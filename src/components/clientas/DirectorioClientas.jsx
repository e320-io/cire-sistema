import { useEffect, useMemo, useState } from "react";
import { COLORES, fmt, fmtN } from "../../lib/constantes.js";
import { supabase } from "../../lib/supabase.js";
import { Badge, Barra, colorSuc, estilos, estadoDe, fechaCorta, minRestantes, nombreLimpio, norm, paqActivos, posibleUpsell, porTerminar, sinTicket, sinTicketP, textoSellos, zonaDe } from "./ui.jsx";
import ComprasLigadas from "./ComprasLigadas.jsx";
import CompletarCampos from "./CompletarCampos.jsx";
import TarjetaPreview from "./TarjetaPreview.jsx";
import RevisionWallet, { cargarRevisiones } from "./RevisionWallet.jsx";

const CHIPS = [
  ["todas", "Todas", () => true],
  ["activas", "Con paquete activo", (c) => c.n_paquetes_activos > 0],
  ["sin_cita", "Sin próxima cita", (c) => estadoDe(c) === "sin_cita"],
  ["por_terminar", "Paquete por terminar", porTerminar],
  ["sin_ticket", "Paquete sin ticket", sinTicket],
  ["upsell", "💡 Posible upsell", posibleUpsell],
  ["sin_domicilio", "Sin domicilio", (c) => c.lat == null],
  ["segura", "🛡 Seguras (no hace falta revisarlas)", (c, r) => !c.historica && (c.nivel === "estricto" || r.get(c.id)?.veredicto === "bien")],
  ["muestra", "🎯 Muestra por validar", (c, r, m) => m.has(c.id) && !r.get(c.id)], // muestra aleatoria (tarj_muestra) para medir la confiabilidad del cálculo
  ["revisar", "Tarjeta por revisar", (c, r) => c.nivel === "revisar" && r.get(c.id)?.veredicto !== "bien"], // las que recepción ya marcó "Está bien" salen de la lista
  ["rev_pend", "↳ Sin calificar", (c, r) => c.nivel === "revisar" && !r.get(c.id)],
  ["rev_bien", "↳ ✅ Bien", (c, r) => r.get(c.id)?.veredicto === "bien"],
  ["rev_mal", "↳ ⚠️ Con error", (c, r) => r.get(c.id)?.veredicto === "mal" && !r.get(c.id).resuelto],
  ["sin_telefono", "Sin teléfono", (c) => !c.historica && !c.telefono],
  ["sin_ficha", "Sin ficha en el sistema", (c) => !c.historica && !c.clienta_id],
  ["antiguas", "Antiguas (fuera del calendario)", (c) => !!c.historica],
];
const POR_PAGINA = 40;

// CSV con todas las wallets revisadas (para trabajar las correcciones)
function descargarRevisiones(filas, revs) {
  const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const resumen = (c) => (c.paquetes || []).map((p) => `${p.nombre}${p.mant ? " (mant.)" : ""}: ${p.sellos}${p.total ? "/" + p.total : ""} ${p.estado}`).join(" | ");
  const rows = [["sucursal", "clienta", "telefono", "veredicto", "motivos", "nota", "revisado_por", "revisado_en", "corregida", "paquetes_en_la_tarjeta", "id"]];
  for (const c of filas) { const r = revs.get(c.id); if (r) rows.push([c.sucursal_nombre, nombreLimpio(c.nombre), c.telefono, r.veredicto === "bien" ? "bien" : "error", (r.motivos || []).join("; "), r.nota, r.revisado_por, r.revisado_en, r.resuelto ? "si" : "no", resumen(c), c.id]); }
  const blob = new Blob(["\ufeff" + rows.map((r) => r.map(q).join(",")).join("\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `revision_wallets_${new Date().toISOString().slice(0, 10)}.csv`; a.click(); URL.revokeObjectURL(a.href);
}

// Datos del expediente en papel (cumpleaños, tickets, promo): viven en la ficha (tabla clientas) y se leen solo para las filas de la página visible.
const fichaId = (c) => (c.historica ? c.id : c.clienta_id);
function useExtras(filas) {
  const [mapa, setMapa] = useState(() => new Map());
  const clave = filas.map(fichaId).filter(Boolean).join(",");
  useEffect(() => {
    const ids = [...new Set(filas.map(fichaId).filter(Boolean))].filter((i) => !mapa.has(i));
    if (!ids.length) return;
    let vivo = true;
    supabase.from("clientas").select("id,fecha_nacimiento,tickets_papel,promo_papel").in("id", ids).then(({ data }) => {
      if (!vivo || !data) return;
      setMapa((m) => { const n = new Map(m); ids.forEach((i) => n.set(i, null)); data.forEach((r) => n.set(r.id, r)); return n; });
    });
    return () => { vivo = false; };
  }, [clave]); // eslint-disable-line react-hooks/exhaustive-deps
  return mapa;
}
const cumple = (f) => (f ? new Date(f + "T12:00:00").toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" }) : "");
const ticketsTxt = (x) => (x?.tickets_papel?.length ? x.tickets_papel.map((t) => "T-" + t).join(", ") : "");

export default function DirectorioClientas({ filas, preset, setPreset, T, light, usuario, onGuardado }) {
  const S = estilos(T, light);
  const [q, setQ] = useState("");
  const [orden, setOrden] = useState({ k: "nombre", dir: 1 });
  const [pag, setPag] = useState(0);
  const [ficha, setFicha] = useState(null);
  const [revs, setRevs] = useState(() => new Map()); // revisión de wallet por tarj_id (tarj_revision)
  const [errRev, setErrRev] = useState("");
  useEffect(() => { cargarRevisiones().then((r) => setRevs(new Map(r.map((x) => [x.tarj_id, x])))).catch((e) => setErrRev(/tarj_revision|schema cache/i.test(e.message || "") ? "Falta aplicar la migración 072_tarj_revision.sql en Supabase (revisión de wallets)." : e.message)); }, []);
  const [muestra, setMuestra] = useState(() => new Set()); // ids de tarj_clientas en la muestra de validación (migración 074)
  useEffect(() => { supabase.from("tarj_muestra").select("tarj_id").limit(2000).then(({ data }) => { if (data) setMuestra(new Set(data.map((x) => x.tarj_id))); }); }, []);
  const guardarRev = (id, fila) => setRevs((m) => new Map(m).set(id, fila));

  const conteos = useMemo(() => Object.fromEntries(CHIPS.map(([k, , f]) => [k, filas.filter((c) => f(c, revs, muestra)).length])), [filas, revs, muestra]);
  const lista = useMemo(() => {
    const f = CHIPS.find(([k]) => k === preset)?.[2] || (() => true);
    const nq = norm(q).trim();
    const out = filas.filter((c) => f(c, revs, muestra)).filter((c) => !nq || norm([c.nombre, c.telefono, c.email, c.colonia, c.alcaldia, ...paqActivos(c).map((p) => p.nombre)].join(" ")).includes(nq));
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
  }, [filas, preset, q, orden, revs, muestra]);

  useEffect(() => { setPag(0); }, [preset, q, orden, filas]);
  const pages = Math.max(1, Math.ceil(lista.length / POR_PAGINA));
  const pg = Math.min(pag, pages - 1);
  const visibles = lista.slice(pg * POR_PAGINA, (pg + 1) * POR_PAGINA);
  const extras = useExtras(visibles);

  // Con estos filtros la fila trae campos para completar lo que falta, ahí mismo
  const QUE = { sin_telefono: "telefono", sin_ticket: "ticket", sin_domicilio: "domicilio", sin_ficha: "domicilio" };
  const que = QUE[preset];
  const [aviso, setAviso] = useState("");
  const guardado = async (msg) => { setAviso(msg); setTimeout(() => setAviso(""), 8000); await onGuardado?.(); };
  const cols = [["nombre", "Clienta"], ["sucursal", "Sucursal"], ["zona", "Zona"], ["correo", "Correo"], [null, "Cumpleaños"], [null, "Domicilio"], [null, "Tickets"], [null, "Promo"], ["paquetes", "Paquetes activos y sellos"], ["proxima", "Próxima cita"], [null, "Estado"]];
  const colsVista = que ? [...cols, [null, "Completar aquí"]] : cols;
  const th = { padding: "10px 10px", textAlign: "left", fontSize: 11, color: T.sub, fontWeight: 600, whiteSpace: "nowrap", position: "sticky", top: 0, background: T.pageBg, zIndex: 1 };
  const td = { padding: "10px", verticalAlign: "middle" };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔍 Buscar por nombre, teléfono o colonia…" style={{ ...S.input, flex: "1 1 260px", maxWidth: 380 }} />
        <span style={{ fontSize: 12, color: T.sub }}><b style={{ color: S.txt }}>{fmtN(lista.length)}</b> clientas</span>
        {revs.size > 0 && <button style={S.chip(false)} onClick={() => descargarRevisiones(filas, revs)} title="Descarga todas las revisiones de wallets (bien y con error) en CSV">⬇ Descargar revisiones</button>}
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
            {visibles.map((c) => (
              <tr key={c.id} onClick={() => setFicha(c)} style={{ borderTop: `1px solid ${T.div}`, cursor: "pointer" }}
                onMouseEnter={(e) => (e.currentTarget.style.background = T.hoverBg)} onMouseLeave={(e) => (e.currentTarget.style.background = "")}>
                <td style={td}><div style={{ fontWeight: 600 }}>{nombreLimpio(c.nombre)}{revs.get(c.id) && <span title={revs.get(c.id).veredicto === "bien" ? "Wallet revisada: está bien" : "Wallet revisada: con error" + (revs.get(c.id).resuelto ? " (corregida)" : "")} style={{ marginLeft: 6 }}>{revs.get(c.id).veredicto === "bien" ? "✅" : revs.get(c.id).resuelto ? "🔧" : "⚠️"}</span>}</div><div style={{ fontSize: 11, color: T.faint }}>{c.telefono || "sin teléfono"}</div></td>
                <td style={{ ...td, color: colorSuc(c.sucursal_nombre, light), fontWeight: 600 }}>{c.sucursal_nombre}</td>
                <td style={{ ...td, color: zonaDe(c) ? S.txt : T.faint }}>{zonaDe(c) || "—"}</td>
                <td style={{ ...td, fontSize: 12, color: c.email ? S.txt : T.faint, maxWidth: 200, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={c.email || ""}>{c.email || "—"}</td>
                <td style={{ ...td, fontSize: 12, whiteSpace: "nowrap", color: extras.get(fichaId(c))?.fecha_nacimiento ? S.txt : T.faint }}>{cumple(extras.get(fichaId(c))?.fecha_nacimiento) || "—"}</td>
                <td style={{ ...td, fontSize: 12, color: c.direccion ? S.txt : T.faint, maxWidth: 200, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={c.direccion || ""}>{c.direccion || "—"}</td>
                <td style={{ ...td, fontSize: 12, whiteSpace: "nowrap", color: ticketsTxt(extras.get(fichaId(c))) ? S.txt : T.faint }}>{ticketsTxt(extras.get(fichaId(c))) || "—"}</td>
                <td style={{ ...td, fontSize: 12, color: extras.get(fichaId(c))?.promo_papel ? S.txt : T.faint, maxWidth: 190, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={extras.get(fichaId(c))?.promo_papel || ""}>{extras.get(fichaId(c))?.promo_papel || "—"}</td>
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
      {errRev && <div style={{ ...S.card, borderLeft: "3px solid #f59e0b", fontSize: 12, padding: "10px 14px" }}>{errRev}</div>}
      {ficha && <Ficha c={ficha} onClose={() => setFicha(null)} T={T} light={light} S={S} usuario={usuario} rev={revs.get(ficha.id)} onRev={(f) => guardarRev(ficha.id, f)}
        onSiguiente={(() => { const i = lista.findIndex((x) => x.id === ficha.id); const sig = lista.slice(i + 1).find((x) => !x.historica && !revs.get(x.id)) || lista[i + 1]; return sig ? () => setFicha(sig) : null; })()} />}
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
function Ficha({ c, onClose, T, light, S, usuario, rev, onRev, onSiguiente }) {
  const ex = useExtras([c]).get(fichaId(c));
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
        {ex?.fecha_nacimiento && <div style={{ marginTop: 6, fontSize: 13, color: S.txt }}>🎂 {cumple(ex.fecha_nacimiento)}</div>}

        {!c.historica && sec("TARJETA WALLET · VISTA PREVIA", <TarjetaPreview c={c} T={T} />)}
        {!c.historica && <RevisionWallet c={c} rev={rev} usuario={usuario} onGuardado={onRev} S={S} T={T} />}
        {!c.historica && onSiguiente && <button style={{ ...S.chip(false), marginTop: 8, width: "100%" }} onClick={onSiguiente}>Siguiente clienta (sin calificar primero) →</button>}
        {sec("DOMICILIO", c.lat != null || c.direccion ? <>
          {fila("Dirección capturada", c.direccion)}
          {fila("Colonia", c.colonia)}{fila("Alcaldía / municipio", c.alcaldia)}{fila("C.P.", c.cp)}
          {fila("Precisión en el mapa", PREC[c.geo_precision])}
        </> : <div style={{ fontSize: 13, color: T.faint }}>Sin domicilio. Hay que pedirle CP o colonia.</div>)}
        {!c.historica && sec("RECIBOS LIGADOS", <ComprasLigadas c={c} T={T} S={S} />)}
        {c.historica && <div style={{ marginTop: 18, fontSize: 12, color: T.faint }}>Clienta del POS que no está en el calendario: no tiene paquetes ni sellos aquí.</div>}
        {(ticketsTxt(ex) || ex?.promo_papel) && sec("EXPEDIENTE EN PAPEL", <>{fila("Tickets", ticketsTxt(ex))}{fila("Promo", ex?.promo_papel)}</>)}
        {(c.como_nos_conocio || c.fecha_ingreso) && sec("OTROS", <>{fila("Cómo nos conoció", c.como_nos_conocio)}{fila("Fecha de ingreso", c.fecha_ingreso && fechaCorta(c.fecha_ingreso))}</>)}
      </div>
    </div>
  );
}
