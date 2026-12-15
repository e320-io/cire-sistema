import { useState, useEffect, useCallback } from "react";
import { COLORES, fmt, hoy } from "../../lib/constantes.js";
import { supabase } from "../../lib/supabase.js";

const SUPA = import.meta.env.VITE_SUPABASE_URL, KEY = import.meta.env.VITE_SUPABASE_KEY;

// Citas rojas de Google Calendar (primera cita de una clienta nueva) del mes, pasadas y futuras, que aún no se han revisado.
// "Es de anuncio" la agrega a ventas_anuncios con lo que recepción anotó (editable después en la tabla); "No es de anuncio" la descarta.
export default function CandidatasCalendar({ mes, sucursales, filtroSuc, usuario, T, onCambio }) {
  const [filas, setFilas] = useState([]);
  const [abierto, setAbierto] = useState(false);
  const [cargando, setCargando] = useState(false);
  const [msg, setMsg] = useState("");
  const [sinTabla, setSinTabla] = useState(false);
  const [soloAnuncio, setSoloAnuncio] = useState(true); // solo leads Importante de anuncio según LeadSales

  const cargar = useCallback(async () => {
    const [y, m] = mes.split("-").map(Number);
    const fin = `${mes}-${String(new Date(y, m, 0).getDate()).padStart(2, "0")}`;
    const { data, error } = await supabase.from("ventas_candidatas").select("*").eq("estado", "nueva").gte("fecha", `${mes}-01`).lte("fecha", fin).order("fecha");
    if (error) { setSinTabla(true); return; }
    setSinTabla(false); setFilas(data || []);
  }, [mes]);
  useEffect(() => { cargar(); }, [cargar]);

  const sincronizar = async () => {
    setCargando(true); setMsg("");
    try {
      const r = await fetch(`${SUPA}/functions/v1/ventas-candidatas?mes=${mes}`, { headers: { Authorization: `Bearer ${KEY}` } });
      const j = await r.json(); if (!r.ok || j.error) throw new Error(j.error || r.status);
      await cargar(); setMsg(`✓ ${j.candidatas} citas rojas leídas`);
    } catch (e) { setMsg(`No se pudo leer Calendar: ${e.message}`); }
    setCargando(false);
  };

  const agregar = async (c) => {
    let precio = Number(c.precio_sugerido);
    if (!(precio > 0)) { const x = window.prompt(`Precio total del paquete de ${c.nombre}:`); precio = Number(x); if (!(precio > 0)) return; }
    const anticipo = Math.min(Number(c.anticipo_sugerido ?? 0), precio);
    const { data, error } = await supabase.from("ventas_anuncios").insert([{
      nombre_clienta: c.nombre, fecha: c.fecha, sucursal: c.sucursal, servicio: c.servicio || "Láser CC", paquete: c.paquete || "Por revisar", ...(c.telefono ? { telefono: c.telefono } : {}),
      origen: "No sé", notas: "Desde Calendar (revisar paquete y origen)", monto: precio, anticipo, precio_total: precio, liquidado: true, estado: "liquidada", fecha_liquidacion: c.fecha, creado_por: usuario || null,
    }]).select("id").single();
    if (error) { setMsg(`No se agregó: ${error.message}`); return; }
    await supabase.from("ventas_candidatas").update({ estado: "agregada", venta_id: data.id }).eq("id", c.id);
    setMsg(`✓ ${c.nombre} agregada: revísala en la tabla`); await cargar(); onCambio();
  };
  const descartar = async (c) => { await supabase.from("ventas_candidatas").update({ estado: "descartada" }).eq("id", c.id); await cargar(); };

  const enSuc = filas.filter((c) => (filtroSuc === "todas" ? sucursales.includes(c.sucursal) : c.sucursal === filtroSuc));
  const conMarca = enSuc.filter((c) => c.lead_anuncio).length;
  const verSolo = soloAnuncio && conMarca > 0; // sin cruce de LeadSales se muestran todas
  const lista = (verSolo ? enSuc.filter((c) => c.lead_anuncio) : enSuc).slice().sort((a, b) => Number(b.lead_anuncio) - Number(a.lead_anuncio) || (a.fecha < b.fecha ? -1 : 1));
  const btn = { padding: "4px 10px", fontSize: "11px", whiteSpace: "nowrap" };
  return (
    <div style={{ margin: "0 0 12px", border: `1px solid ${T.div}`, borderRadius: "10px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "10px", padding: "8px 12px", flexWrap: "wrap" }}>
        <button className="btn-ghost" style={btn} onClick={() => setAbierto((x) => !x)}>{abierto ? "–" : "+"} Por revisar desde Calendar{sinTabla ? "" : ` (${lista.length})`}</button>
        <span style={{ fontSize: "11px", color: T.sub }}>Citas en rojo del mes, pasadas y futuras, que aún no están en la tabla.</span>
        {conMarca > 0 && <label style={{ fontSize: "11px", color: T.sub, display: "flex", gap: "4px", alignItems: "center", cursor: "pointer" }}><input type="checkbox" checked={soloAnuncio} onChange={(e) => setSoloAnuncio(e.target.checked)} />Solo leads de anuncio en LeadSales ({conMarca} de {enSuc.length})</label>}
        <span style={{ marginLeft: "auto", fontSize: "12px", color: msg.startsWith("✓") ? "#10b981" : "#ff6b6b" }}>{msg}</span>
        {!sinTabla && <button className="btn-ghost" style={btn} onClick={sincronizar} disabled={cargando}>{cargando ? "Leyendo…" : "Actualizar desde Calendar"}</button>}
      </div>
      {sinTabla && <div style={{ padding: "0 12px 10px", fontSize: "12px", color: "#c99a00" }}>Falta crear la tabla: ejecuta <b>068_ventas_candidatas.sql</b> (supabase/migrations) en el SQL Editor.</div>}
      {abierto && !sinTabla && (
        <div style={{ maxHeight: "260px", overflow: "auto", borderTop: `1px solid ${T.div}` }}>
          {lista.length === 0 && <div style={{ padding: "14px", fontSize: "12px", color: T.faint }}>Nada por revisar. Usa “Actualizar desde Calendar”.</div>}
          {lista.map((c) => (
            <div key={c.id} title={c.descripcion} style={{ display: "grid", gridTemplateColumns: "84px 74px 1.2fr 1.4fr 80px 70px auto", gap: "10px", alignItems: "center", padding: "6px 12px", borderBottom: `1px solid ${T.div}`, fontSize: "12px" }}>
              <span>{c.fecha.slice(8)}/{c.fecha.slice(5, 7)}{c.fecha > hoy() && <em style={{ color: "#49B8D3", marginLeft: "4px" }}>próx.</em>}</span>
              <b style={{ color: COLORES[c.sucursal] }}>{c.sucursal}</b>
              <span>{c.nombre}{c.lead_anuncio && <b style={{ marginLeft: "6px", fontSize: "9px", padding: "1px 6px", borderRadius: "99px", background: "rgba(16,185,129,0.15)", color: "#10b981" }}>ANUNCIO · LeadSales</b>}<div style={{ color: T.sub, fontSize: "11px" }}>{c.telefono || "sin teléfono"}</div></span>
              <span>{c.servicio} · {c.paquete}</span>
              <span>{c.precio_sugerido ? fmt(Number(c.precio_sugerido)) : "—"}</span>
              <span>{c.anticipo_sugerido ? `ant. ${fmt(Number(c.anticipo_sugerido))}` : ""}</span>
              <span style={{ display: "flex", gap: "6px" }}>
                <button className="btn-ghost" style={{ ...btn, color: "#10b981" }} onClick={() => agregar(c)}>Es de anuncio</button>
                <button className="btn-ghost" style={btn} onClick={() => descartar(c)}>No es de anuncio</button>
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
