// Clientas → Lead magnet: personas que dejaron su correo en el cuadrito del bono de ciredepilacion.com (tabla leads_bono, migración 070).
// Sirve para ver quién se registra, validar el código cuando la persona escribe por WhatsApp y marcarlo como usado.
// La lista para mandar campañas sigue siendo la de Resend; aquí solo se lee (y se marca "usado").
import { useEffect, useMemo, useState } from "react";
import { supabase } from "../../lib/supabase.js";
import { fmtN } from "../../lib/constantes.js";
import { colorSuc, estilos, norm, pct } from "./ui.jsx";

const hoyMx = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });
const fechaHora = (iso) => (iso ? new Date(iso).toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "2-digit", timeZone: "America/Mexico_City" }).replace(".", "") : "");
const fechaDia = (d) => (d ? new Date(d + "T12:00:00").toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "2-digit" }).replace(".", "") : "");

export function estadoLead(l, hoy = hoyMx()) {
  if (l.usado_en) return "usado";
  if (!l.codigo) return "sin_codigo";
  if (l.vence && l.vence < hoy) return "vencido";
  return "vigente";
}
const ESTADO_LEAD = {
  vigente: { l: "Bono vigente", c: "#10b981" },
  usado: { l: "Bono usado", c: "#2721E8" },
  vencido: { l: "Bono vencido", c: "#94a3b8" },
  sin_codigo: { l: "Sin código", c: "#94a3b8" },
};
const FILTROS = [["todos", "Todos"], ["vigente", "Vigentes"], ["usado", "Usados"], ["vencido", "Vencidos"], ["clienta", "Ya son clientas"], ["baja", "No quieren promos"]];
const POR = 50;

async function cargar() {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from("leads_bono_vista").select("*").order("creado_en", { ascending: false }).range(from, from + 999);
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) break;
  }
  return out;
}

function descargarCsv(filas) {
  const cols = [["creado_en", "Registro"], ["nombre", "Nombre"], ["correo", "Correo"], ["codigo", "Código"], ["vence", "Vence"], ["estado", "Estado"], ["baja", "No quiere promos"], ["clienta_sucursal", "Ya es clienta (sucursal)"], ["origen", "Página"]];
  const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const csv = [cols.map(([, h]) => esc(h)).join(","), ...filas.map((l) => cols.map(([k]) =>
    esc(k === "estado" ? ESTADO_LEAD[estadoLead(l)].l : k === "baja" ? (l.baja ? "Sí" : "") : k === "creado_en" ? l.creado_en?.slice(0, 10) : l[k])).join(","))].join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
  a.download = `lead-magnet-${hoyMx()}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

export default function LeadMagnet({ sucNames, T, light, usuario }) {
  const S = estilos(T, light);
  const [leads, setLeads] = useState(null);
  const [error, setError] = useState("");
  const [filtro, setFiltro] = useState("todos");
  const [q, setQ] = useState("");
  const [pag, setPag] = useState(0);
  const [marcando, setMarcando] = useState(null); // correo al que se le está eligiendo sucursal
  const [sucUso, setSucUso] = useState(sucNames.length === 1 ? sucNames[0] : "");
  const [guardando, setGuardando] = useState(false);

  const recargar = () => cargar().then(setLeads).catch((e) =>
    setError(/leads_bono|schema cache/i.test(e.message || "") ? "Falta aplicar la migración 070_leads_bono.sql en Supabase." : e.message));
  useEffect(() => { recargar(); }, []);
  useEffect(() => { setPag(0); }, [filtro, q]);

  const hoy = hoyMx();
  const mes = hoy.slice(0, 7);
  const cifras = useMemo(() => {
    const L = leads || [];
    return {
      total: L.length,
      mes: L.filter((l) => l.creado_en && new Date(l.creado_en).toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" }).startsWith(mes)).length,
      vigentes: L.filter((l) => estadoLead(l, hoy) === "vigente").length,
      usados: L.filter((l) => l.usado_en).length,
      clientas: L.filter((l) => l.clienta_id).length,
      bajas: L.filter((l) => l.baja).length,
    };
  }, [leads]);

  const lista = useMemo(() => {
    const nq = norm(q).trim();
    return (leads || []).filter((l) => {
      if (filtro === "clienta" && !l.clienta_id) return false;
      if (filtro === "baja" && !l.baja) return false;
      if (["vigente", "usado", "vencido"].includes(filtro) && estadoLead(l, hoy) !== filtro) return false;
      return !nq || norm([l.nombre, l.correo, l.codigo].join(" ")).includes(nq);
    });
  }, [leads, filtro, q]);
  const pages = Math.max(1, Math.ceil(lista.length / POR)), pg = Math.min(pag, pages - 1);

  async function marcarUsado(l, usado) {
    setGuardando(true);
    const cambios = usado ? { usado_en: new Date().toISOString(), usado_por: usuario || null, usado_sucursal: sucUso || null } : { usado_en: null, usado_por: null, usado_sucursal: null };
    const { error } = await supabase.from("leads_bono").update(cambios).eq("correo", l.correo);
    setGuardando(false);
    if (error) { alert("No se pudo guardar: " + error.message); return; }
    setMarcando(null);
    setLeads((prev) => prev.map((x) => (x.correo === l.correo ? { ...x, ...cambios } : x)));
  }

  const th = { padding: "10px", textAlign: "left", fontSize: 11, color: T.sub, fontWeight: 600, whiteSpace: "nowrap", position: "sticky", top: 0, background: T.pageBg, zIndex: 1 };
  const td = { padding: "9px 10px", verticalAlign: "top" };
  const Tarjeta = ({ n, l, sub }) => (
    <div style={{ ...S.card, flex: "1 1 140px", minWidth: 140 }}>
      <div style={{ fontSize: 24, fontWeight: 700, color: S.txt }}>{fmtN(n)}</div>
      <div style={{ fontSize: 12, color: T.sub }}>{l}</div>
      {sub && <div style={{ fontSize: 11, color: T.faint, marginTop: 2 }}>{sub}</div>}
    </div>);

  if (error) return <div style={{ ...S.card, color: "#ef4444" }}>{error}</div>;
  if (!leads) return <div style={{ ...S.card, color: T.sub }}>Cargando…</div>;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ ...S.card, fontSize: 13, color: S.txt }}>
        Personas que dejaron su correo en <b>ciredepilacion.com</b> a cambio del bono de $200. A cada una le llega por correo un código (<span style={{ fontFamily: "monospace" }}>CIRE200-XXXX</span>) que vale 15 días.
        Cuando alguien escriba por WhatsApp con su código, <b>búscalo aquí</b>: si sale "Bono vigente", aplícalo y márcalo como usado.
      </div>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <Tarjeta n={cifras.total} l="Registros en total" />
        <Tarjeta n={cifras.mes} l="Este mes" />
        <Tarjeta n={cifras.vigentes} l="Bonos vigentes" />
        <Tarjeta n={cifras.usados} l="Bonos usados" sub={cifras.total ? `${pct(cifras.usados, cifras.total)}% de los registros` : null} />
        <Tarjeta n={cifras.clientas} l="Ya son clientas" sub="mismo correo en su ficha" />
        <Tarjeta n={cifras.bajas} l="No quieren promos" sub="el bono les sigue valiendo" />
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        {FILTROS.map(([k, l]) => <button key={k} style={S.chip(filtro === k)} onClick={() => setFiltro(k)}>{l}</button>)}
        <span style={{ flex: 1 }} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔍 código, nombre o correo" style={{ ...S.input, width: 230 }} />
        <button style={S.chip(false)} onClick={() => descargarCsv(lista)} disabled={!lista.length}>⬇ Descargar lista</button>
      </div>
      <div style={{ fontSize: 12, color: T.sub }}><b style={{ color: S.txt }}>{fmtN(lista.length)}</b> {lista.length === 1 ? "persona" : "personas"}</div>
      <div style={{ ...S.card, padding: 0, overflow: "auto", maxHeight: 640 }}>
        <table style={{ borderCollapse: "collapse", width: "100%", fontSize: 13, color: S.txt }}>
          <thead><tr>{["Registro", "Nombre", "Correo", "Código", "Vence", "Estado", "¿Ya es clienta?", "Página", ""].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
          <tbody>
            {lista.slice(pg * POR, (pg + 1) * POR).map((l) => {
              const e = estadoLead(l, hoy);
              return (
                <tr key={l.correo} style={{ borderTop: `1px solid ${T.div}` }}>
                  <td style={{ ...td, whiteSpace: "nowrap" }}>{fechaHora(l.creado_en)}</td>
                  <td style={td}>{l.nombre}</td>
                  <td style={td}>{l.correo}{l.baja && <div style={{ fontSize: 11, color: T.faint }}>no quiere promociones</div>}</td>
                  <td style={{ ...td, fontFamily: "monospace", whiteSpace: "nowrap" }}>{l.codigo || <span style={{ color: T.faint }}>—</span>}</td>
                  <td style={{ ...td, whiteSpace: "nowrap" }}>{fechaDia(l.vence)}</td>
                  <td style={td}>
                    <span style={{ fontSize: 11, fontWeight: 600, padding: "3px 9px", borderRadius: 20, whiteSpace: "nowrap", color: ESTADO_LEAD[e].c, background: ESTADO_LEAD[e].c + "22" }}>{ESTADO_LEAD[e].l}</span>
                    {l.usado_en && <div style={{ fontSize: 11, color: T.faint, marginTop: 4 }}>{fechaHora(l.usado_en)}{l.usado_sucursal ? ` · ${l.usado_sucursal}` : ""}{l.usado_por ? ` · ${l.usado_por}` : ""}</div>}
                  </td>
                  <td style={td}>{l.clienta_id ? <span style={{ color: colorSuc(l.clienta_sucursal, light), fontWeight: 600 }}>Sí · {l.clienta_sucursal}</span> : <span style={{ color: T.faint }}>No</span>}</td>
                  <td style={{ ...td, fontSize: 12, color: T.sub, maxWidth: 180, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={l.origen || ""}>{l.origen || "—"}</td>
                  <td style={{ ...td, whiteSpace: "nowrap", textAlign: "right" }}>
                    {e === "vigente" && marcando !== l.correo && <button style={S.chip(false)} onClick={() => setMarcando(l.correo)}>Marcar usado</button>}
                    {e === "vigente" && marcando === l.correo && (
                      <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                        <select value={sucUso} onChange={(ev) => setSucUso(ev.target.value)} style={{ ...S.input, padding: "5px 8px" }}>
                          <option value="">¿Sucursal?</option>{sucNames.map((s) => <option key={s}>{s}</option>)}
                        </select>
                        <button style={S.chip(true)} disabled={!sucUso || guardando} onClick={() => marcarUsado(l, true)}>{guardando ? "…" : "Guardar"}</button>
                        <button style={S.chip(false)} onClick={() => setMarcando(null)}>✕</button>
                      </span>)}
                    {e === "usado" && <button style={{ ...S.chip(false), fontSize: 11 }} disabled={guardando} onClick={() => confirm(`¿Quitar la marca de usado al bono de ${l.nombre}?`) && marcarUsado(l, false)}>Deshacer</button>}
                  </td>
                </tr>);
            })}
            {!lista.length && <tr><td colSpan={9} style={{ padding: 30, textAlign: "center", color: T.faint }}>{leads.length ? "Nadie con estos filtros" : "Todavía no se registra nadie. Aparecerán aquí en cuanto se encienda el cuadrito del bono en el sitio."}</td></tr>}
          </tbody>
        </table>
      </div>
      {pages > 1 && (
        <div style={{ display: "flex", gap: 8, alignItems: "center", justifyContent: "flex-end", fontSize: 12, color: T.sub }}>
          <button style={S.chip(false)} disabled={pg === 0} onClick={() => setPag(pg - 1)}>← Anterior</button>Página {pg + 1} de {pages}
          <button style={S.chip(false)} disabled={pg >= pages - 1} onClick={() => setPag(pg + 1)}>Siguiente →</button>
        </div>)}
    </div>
  );
}
