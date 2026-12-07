import { useState, useEffect, useMemo, useCallback } from "react";
import { ComposedChart, Area, Line, ReferenceDot, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import { useT } from "../../lib/theme.jsx";
import { fetchZettleRaw } from "../../lib/zettle.js";
import { supabase } from "../../lib/supabase.js";

const REFRESCO_MS = 5 * 60 * 1000; // se re-sincroniza solo con Zettle cada 5 min
const COLORES_ANIO = ["#cfc9be", "#a8a398", "#6f86b3", "#0f766e"]; // del más viejo al año en curso: grises → azul (año pasado) → verde fuerte (actual)
const GROSOR = [1.3, 1.5, 2.2, 3.6];
const DASH = ["4 3", undefined, undefined, undefined];
const k$ = (n) => (n >= 1000 ? `$${Math.round(n / 1000)}k` : `$${Math.round(n)}`);
const $ = (n) => `$${Math.round(n).toLocaleString("es-MX")}`;

// mesY/mesM: mes del selector de periodo del Resumen. hoy: "YYYY-MM-DD" (CDMX).
const META_PCT = 0.2; // meta = mejor mismo mes de los últimos 3 años, por sucursal, +20%
const COLOR_META = "#d97706", COLOR_PRON = "#6b7280";
const mediana = (a) => { const o = [...a].sort((x, y) => x - y); const m = o.length >> 1; return o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2; };

// historial: [{mes:"YYYY-MM", [sucursal]: venta}] (el mismo que usa el comparativo de sucursales)
const LS_OCULTAS = "cire_ventasdia_ocultas";

export default function VentasDiaMes({ mesY, mesM, hoy, historial = [] }) {
  const { T, light } = useT();
  const [tickets, setTickets] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [actualizado, setActualizado] = useState(null);
  const [acum, setAcum] = useState(false);
  const [tickMode, setTickMode] = useState(false);
  const [suc, setSuc] = useState("Todas");
  const [foco, setFoco] = useState(null); // año resaltado al pasar el cursor por la leyenda
  // Líneas apagadas (años y escenarios). Por defecto solo se ve lo esencial: este año, el pasado, meta y ritmo.
  const [ocultas, setOcultas] = useState(() => {
    try { const g = JSON.parse(localStorage.getItem(LS_OCULTAS)); if (Array.isArray(g)) return new Set(g.map((k) => (/^a-?\d+$/.test(k) ? mesY + Number(k.slice(1)) : k))); } catch {}
    return new Set([mesY - 3, mesY - 2, "pron"]);
  });
  useEffect(() => { try { localStorage.setItem(LS_OCULTAS, JSON.stringify([...ocultas].map((k) => (typeof k === "number" ? `a${k - mesY}` : k)))); } catch {} }, [ocultas]);
  const [modal, setModal] = useState(false);
  const ver = (k) => !ocultas.has(k);
  const alternar = (k) => setOcultas((prev) => { const n = new Set(prev); n.has(k) ? n.delete(k) : n.add(k); return n; });

  const mm = String(mesM).padStart(2, "0");
  const nombreMes = new Date(mesY, mesM - 1, 1).toLocaleDateString("es-MX", { month: "long" });
  const anios = [mesY - 3, mesY - 2, mesY - 1, mesY];
  const diasMes = new Date(mesY, mesM, 0).getDate();

  const cargar = useCallback(async () => {
    try {
      const fin = String(diasMes).padStart(2, "0");
      // Años anteriores: de la tabla `tickets` (ya guardada, no depende del límite de 3 años de Zettle).
      const historicos = [];
      for (const a of [mesY - 3, mesY - 2, mesY - 1]) {
        for (let desde = 0; ; desde += 1000) {
          const { data: filas, error } = await supabase.from("tickets")
            .select("fecha,sucursal_nombre,total")
            .eq("fuente", "zettle") // sin las copias manuales: igual que el Comparativo de sucursales
            .gte("fecha", `${a}-${mm}-01`).lte("fecha", `${a}-${mm}-${fin}`)
            .order("fecha").range(desde, desde + 999);
          if (error || !filas?.length) break;
          historicos.push(...filas.map((t) => ({ fecha: t.fecha, sucursal: t.sucursal_nombre, total: t.total })));
          if (filas.length < 1000) break;
        }
      }
      // Año en curso: en vivo desde Zettle (el cron de sync está desactivado, `tickets` puede ir atrasada).
      let actual = [];
      try { actual = await fetchZettleRaw(`${mesY}-${mm}-01`, `${mesY}-${mm}-${fin}`); } catch {}
      if (!actual.length) {
        const { data: filas } = await supabase.from("tickets").select("fecha,sucursal_nombre,total")
          .eq("fuente", "zettle")
          .gte("fecha", `${mesY}-${mm}-01`).lte("fecha", `${mesY}-${mm}-${fin}`).limit(1000);
        actual = (filas || []).map((t) => ({ fecha: t.fecha, sucursal: t.sucursal_nombre, total: t.total }));
      }
      setTickets([...historicos, ...actual].filter((t) => t.fecha && t.fecha.slice(5, 7) === mm));
      setActualizado(new Date());
    } finally {
      setCargando(false);
    }
  }, [mesY, mm, diasMes]);

  useEffect(() => {
    setCargando(true);
    cargar();
    const id = setInterval(cargar, REFRESCO_MS);
    const onVis = () => { if (document.visibilityState === "visible") cargar(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", onVis); };
  }, [cargar]);

  const sucursales = useMemo(() => [...new Set(tickets.map((t) => t.sucursal))].filter(Boolean).sort(), [tickets]);

  // Series por año: arreglo [{dia, [año]: valor}]
  const { data, series, resumen, esc } = useMemo(() => {
    const porAnio = {};
    anios.forEach((a) => { porAnio[a] = { vals: Array(diasMes + 1).fill(0), tiene: false, ultimo: 0 }; });
    tickets.forEach((t) => {
      if (suc !== "Todas" && t.sucursal !== suc) return;
      const a = Number(t.fecha.slice(0, 4));
      if (!porAnio[a]) return;
      const d = Number(t.fecha.slice(8, 10));
      porAnio[a].vals[d] += tickMode ? 1 : Number(t.total) || 0;
      porAnio[a].tiene = true;
      porAnio[a].ultimo = Math.max(porAnio[a].ultimo, d);
    });
    const hoyMes = hoy.slice(0, 7) === `${mesY}-${mm}`;
    const limiteActual = hoyMes ? Number(hoy.slice(8, 10)) : diasMes;
    const series = anios.filter((a) => porAnio[a].tiene);
    const diaCorte0 = Math.min(limiteActual, porAnio[mesY].ultimo || 0);

    // Escenarios por sucursal: meta (mejor mismo mes +20%) y pronóstico (mismo mes del año pasado × tendencia 2026/2025).
    // Ambos se reparten por día con la forma de curva del mejor año de esa sucursal.
    const pad = (n) => String(n).padStart(2, "0");
    const curYM = hoy.slice(0, 7);
    const histDe = (ym, s) => historial.find((h) => h.mes === ym)?.[s];
    const sucEsc = suc === "Todas" ? [...new Set(tickets.map((t) => t.sucursal))].filter(Boolean) : [suc];
    const metaCum = Array(diasMes + 1).fill(0), pronCum = Array(diasMes + 1).fill(0);
    let hayMeta = false, hayPron = false;
    sucEsc.forEach((sc) => {
      let mejor = null;
      [mesY - 3, mesY - 2, mesY - 1].forEach((a) => {
        const vals = Array(diasMes + 1).fill(0);
        tickets.forEach((t) => { if (t.sucursal !== sc || Number(t.fecha.slice(0, 4)) !== a) return; vals[Number(t.fecha.slice(8, 10))] += tickMode ? 1 : Number(t.total) || 0; });
        const tot = vals.reduce((x, y) => x + y, 0);
        if (tot > 0 && (!mejor || tot > mejor.tot)) mejor = { tot, vals };
      });
      if (!mejor) return;
      hayMeta = true;
      let pron = null;
      const base = tickMode ? 0 : histDe(`${mesY - 1}-${mm}`, sc);
      if (base > 0) {
        const ratios = [];
        for (let i = 1; i <= 18 && ratios.length < 6; i++) {
          const d = new Date(mesY, mesM - 1 - i, 1);
          const ym = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
          if (ym >= curYM) continue; // solo meses completos
          const act = histDe(ym, sc), ant = histDe(`${d.getFullYear() - 1}-${pad(d.getMonth() + 1)}`, sc);
          if (act > 0 && ant > 0) ratios.push(act / ant);
        }
        if (ratios.length >= 3) pron = base * mediana(ratios);
      }
      let r = 0;
      mejor.vals.forEach((v, d) => {
        if (d === 0) return;
        r += v;
        const f = r / mejor.tot;
        metaCum[d] += mejor.tot * (1 + META_PCT) * f;
        if (pron != null) pronCum[d] += pron * f;
      });
      if (pron != null) hayPron = true;
    });
    const metaTotal = hayMeta ? metaCum[diasMes] : 0;
    const pronTotal = hayPron ? pronCum[diasMes] : 0;
    // Ritmo en vivo: lo llevado hasta hoy, proyectado con la misma curva de la meta
    const actualCorte = porAnio[mesY].vals.slice(1, diaCorte0 + 1).reduce((x, y) => x + y, 0);
    let ritmoCierre = 0;
    if (hoyMes && hayMeta && diaCorte0 >= 3 && actualCorte > 0 && metaCum[diaCorte0] > 0) ritmoCierre = actualCorte / (metaCum[diaCorte0] / metaTotal);
    const valorEsc = (cumArr, d) => (acum ? cumArr[d] : cumArr[d] - cumArr[d - 1]);
    const data = [];
    for (let d = 1; d <= diasMes; d++) {
      const row = { dia: d };
      series.forEach((a) => {
        if (a === mesY && d > limiteActual) return; // el año en curso corta en el último día con datos
        let v = porAnio[a].vals[d];
        if (acum) v = porAnio[a].vals.slice(1, d + 1).reduce((s, x) => s + x, 0);
        row[a] = v;
      });
      if (hayMeta) row.meta = valorEsc(metaCum, d);
      if (hayPron) row.pron = valorEsc(pronCum, d);
      if (hayPron && acum) row.banda = [row.pron, row.meta];
      if (ritmoCierre && d >= diaCorte0) {
        const f = (x) => (metaCum[x] / metaTotal) * ritmoCierre;
        row.ritmo = acum ? f(d) : d === diaCorte0 ? null : f(d) - f(d - 1);
      }
      data.push(row);
    }
    // Resumen (siempre sobre el acumulado): día de corte, comparación contra cada año y cierre estimado
    const cum = {};
    anios.forEach((a) => { let r = 0; cum[a] = porAnio[a].vals.map((v, d) => (d === 0 ? 0 : (r += v))); });
    const diaCorte = Math.min(limiteActual, porAnio[mesY].ultimo || 0);
    const comps = [mesY - 1, mesY - 2, mesY - 3].filter((a) => porAnio[a].tiene && cum[a][diaCorte] > 0)
      .map((a) => ({ a, v: cum[a][diaCorte], pct: ((cum[mesY][diaCorte] - cum[a][diaCorte]) / cum[a][diaCorte]) * 100, cierre: cum[a][diasMes] }));
    let proy = null;
    if (hoyMes && diaCorte >= 5 && comps.length >= 2) {
      const ratios = comps.map((c) => c.cierre / c.v);
      // Rango: del año que menos creció al que más creció en lo que resta del mes (con ≥2 años de base)
      const base = cum[mesY][diaCorte];
      proy = { min: base * Math.min(...ratios), max: base * Math.max(...ratios), años: ratios.length };
    }
    return { data, series, resumen: { diaCorte, actual: cum[mesY][diaCorte], comps, proy, hoyMes }, cum, esc: { metaTotal, pronTotal, ritmoCierre, diaCorte: diaCorte0 } };
  }, [tickets, suc, acum, tickMode, mesY, mm, diasMes, hoy, historial]);

  const fmtVal = (v) => (tickMode ? `${Math.round(v)}` : $(v));
  const fmtCorto = (v) => (tickMode ? `${Math.round(v)}` : k$(v));
  const mesCorto = nombreMes.slice(0, 3).replace(/^./, (c) => c.toUpperCase());
  const signo = (n) => `${n >= 0 ? "+" : "−"}${Math.abs(n).toFixed(0)}%`;
  const colorPct = (n) => (n >= 0 ? "#10b981" : "#ef4444");

  const TooltipComp = ({ active, payload, label }) => {
    if (!active || !payload?.length) return null;
    const porA = {}; payload.forEach((p) => { porA[p.dataKey] = p.value; });
    const orden = [...series].reverse().filter((a) => porA[a] != null);
    const ref = porA[mesY - 1];
    return (
      <div style={{ background: "#fff", border: `1px solid ${T.div}`, borderRadius: 10, padding: "10px 12px", fontSize: 12, boxShadow: "0 4px 14px rgba(0,0,0,.12)", color: "#1a1a2e" }}>
        <div style={{ fontWeight: 700, marginBottom: 6 }}>Día {label}{acum ? " · acumulado" : ""}</div>
        {[["meta", "Meta", COLOR_META], ["ritmo", "Ritmo en vivo", COLORES_ANIO[3]], ["pron", "Pronóstico", COLOR_PRON]].filter(([k]) => porA[k] != null).map(([k, l, c]) => (
          <div key={k} style={{ display: "flex", justifyContent: "space-between", gap: 18, padding: "1px 0", color: "#555" }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><span style={{ width: 9, height: 9, borderRadius: 2, background: c }} />{l}</span>
            <span>{fmtVal(porA[k])}</span>
          </div>
        ))}
        {orden.map((a) => (
          <div key={a} style={{ display: "flex", justifyContent: "space-between", gap: 18, fontWeight: a === mesY ? 700 : 400, padding: "1px 0" }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <span style={{ width: 9, height: 9, borderRadius: 2, background: COLORES_ANIO[anios.indexOf(a)] }} />{mesCorto} {a}
            </span>
            <span>
              {fmtVal(porA[a])}
              {a === mesY && ref > 0 && <span style={{ color: colorPct(porA[a] - ref), marginLeft: 8 }}>{signo(((porA[a] - ref) / ref) * 100)} vs {mesY - 1}</span>}
            </span>
          </div>
        ))}
      </div>
    );
  };

  // Etiqueta directa al final de la línea: a la derecha del último punto, con contorno para no confundirse con otras líneas
  const etiqueta = (a, texto) => ({ viewBox }) => {
    if (!viewBox) return null;
    const actual = a === mesY;
    return (
      <text x={viewBox.x + 10} y={viewBox.y} dy={4} fontSize={actual ? 12.5 : 11} fontWeight={actual ? 700 : 500}
        fill={COLORES_ANIO[anios.indexOf(a)]} stroke={light ? "#faf9f6" : "#12121a"} strokeWidth={4} paintOrder="stroke" strokeLinejoin="round">
        {texto}
      </text>
    );
  };

  const lineas = [
    ...series.map((a) => ({ k: a, nombre: `${mesCorto} ${a}`, color: COLORES_ANIO[anios.indexOf(a)], estilo: "solid" })),
    ...(esc.metaTotal > 0 ? [{ k: "meta", nombre: `Meta (mejor ${mesCorto} +20%)`, color: COLOR_META, estilo: "solid" }] : []),
    ...(esc.pronTotal > 0 ? [{ k: "pron", nombre: "Pronóstico", color: COLOR_PRON, estilo: "dashed" }] : []),
    ...(esc.ritmoCierre > 0 ? [{ k: "ritmo", nombre: "Ritmo en vivo", color: COLORES_ANIO[3], estilo: "dotted" }] : []),
  ];
  const muestra = (l) => l.estilo === "solid"
    ? <span style={{ width: 14, height: 4, borderRadius: 2, background: l.color }} />
    : <span style={{ width: 14, height: 0, borderTop: `3px ${l.estilo} ${l.color}` }} />;

  const btn = (activo) => ({
    padding: "9px 18px", fontSize: "13px", cursor: "pointer", border: "none",
    background: activo ? "#111" : "transparent", color: activo ? "#fff" : T.text, fontWeight: activo ? 600 : 400,
  });
  const grupo = { display: "inline-flex", borderRadius: "10px", overflow: "hidden", border: `1px solid ${T.div}` };

  return (
    <div className="glass" style={{ padding: "22px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: "8px" }}>
        <div style={{ fontSize: "18px", fontWeight: 700 }}>Ventas día a día de cada {nombreMes}</div>
        <div style={{ fontSize: "11px", color: T.faint }}>
          {cargando && !actualizado ? "Sincronizando con Zettle…" : actualizado ? `Zettle · actualizado ${actualizado.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" })} · se actualiza solo` : ""}
        </div>
      </div>
      <div style={{ fontSize: "12.5px", color: T.sub, margin: "6px 0 14px" }}>
        Ventas por día del mes: años anteriores desde el historial guardado y el año en curso en vivo desde Zettle. El año en curso llega hasta el último día con datos. Elige una sucursal o todas, y cambia entre el día suelto y el acumulado, y entre pesos y tickets.
      </div>
      {resumen.actual > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: "6px 18px", padding: "12px 14px", marginBottom: "14px", borderRadius: "10px", background: "rgba(15,118,110,0.07)", border: "1px solid rgba(15,118,110,0.18)" }}>
          <span style={{ fontSize: "13px", color: T.sub }}>
            {resumen.hoyMes ? `Al día ${resumen.diaCorte} llevas` : `${mesCorto} ${mesY} cerró en`}{" "}
            <b style={{ fontSize: "22px", color: "#0f766e" }}>{fmtVal(resumen.actual)}</b>
          </span>
          {resumen.comps.map((c) => (
            <span key={c.a} style={{ fontSize: "13px", color: T.sub }}>
              <b style={{ color: colorPct(c.pct) }}>{signo(c.pct)}</b> vs {c.a} <span style={{ color: T.faint }}>({fmtVal(c.v)})</span>
            </span>
          ))}
          {resumen.proy != null && (
            <span title={`Rango según cómo cerraron ${resumen.proy.años} años anteriores desde este mismo día: del que menos creció al que más. Es una estimación, no un pronóstico.`} style={{ fontSize: "13px", color: T.sub, cursor: "help" }}>
              · cierre estimado <b style={{ color: T.text }}>{fmtVal(resumen.proy.min)} – {fmtVal(resumen.proy.max)}</b>
            </span>
          )}
        </div>
      )}
      {esc.metaTotal > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: "6px 18px", padding: "10px 14px", marginBottom: "14px", borderRadius: "10px", background: "rgba(217,119,6,0.07)", border: "1px solid rgba(217,119,6,0.22)", fontSize: "13px", color: T.sub }}>
          <span title="Mejor mismo mes de los últimos 3 años de cada sucursal, más 20%">Meta {mesCorto} {mesY}: <b style={{ color: COLOR_META, fontSize: "18px" }}>{fmtVal(esc.metaTotal)}</b></span>
          {esc.pronTotal > 0 && <span title={`El mismo mes del año pasado de cada sucursal × cómo van los últimos meses de ${mesY} contra ${mesY - 1} (mediana de hasta 6 meses completos)`}>Pronóstico: <b style={{ color: T.text }}>{fmtVal(esc.pronTotal)}</b></span>}
          {esc.ritmoCierre > 0 && <span title={`Lo llevado al día ${esc.diaCorte}, proyectado con la curva de la meta`}>Al ritmo de hoy cierras en <b style={{ color: esc.ritmoCierre >= esc.metaTotal ? "#10b981" : T.text }}>{fmtVal(esc.ritmoCierre)}</b> ({Math.round((esc.ritmoCierre / esc.metaTotal) * 100)}% de la meta)</span>}
        </div>
      )}
      <div style={{ display: "flex", gap: "12px", flexWrap: "wrap", marginBottom: "12px" }}>
        <div style={grupo}>
          <button style={btn(!acum)} onClick={() => setAcum(false)}>Por día</button>
          <button style={btn(acum)} onClick={() => setAcum(true)}>Acumulado</button>
        </div>
        <div style={grupo}>
          <button style={btn(!tickMode)} onClick={() => setTickMode(false)}>Ventas ($)</button>
          <button style={btn(tickMode)} onClick={() => setTickMode(true)}>Tickets</button>
        </div>
      </div>
      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center", marginBottom: "14px" }}>
        <span style={{ fontSize: "12px", color: T.sub }}>Sucursal:</span>
        {["Todas", ...sucursales].map((s) => (
          <button key={s} onClick={() => setSuc(s)} style={{
            padding: "6px 16px", borderRadius: "99px", fontSize: "13px", cursor: "pointer",
            border: `1px solid ${T.div}`, background: suc === s ? "#111" : "transparent", color: suc === s ? "#fff" : T.text,
          }}>{s}</button>
        ))}
      </div>
      <div style={{ height: 340 }}>
        {series.length === 0 ? (
          <div style={{ color: T.faint, fontSize: "13px", padding: "40px 0", textAlign: "center" }}>{cargando ? "Cargando…" : "Sin datos de Zettle para este mes."}</div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={data} margin={{ top: 8, right: 96, bottom: 0, left: 0 }}>
              <CartesianGrid stroke={T.div} vertical={false} />
              <XAxis dataKey="dia" tick={{ fontSize: 11, fill: T.faint }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: T.faint }} axisLine={false} tickLine={false} width={48} tickFormatter={tickMode ? undefined : k$} />
              <Tooltip content={<TooltipComp />} cursor={{ stroke: T.faint, strokeDasharray: "3 3" }} />
              {acum && esc.pronTotal > 0 && ver("pron") && ver("meta") && <Area dataKey="banda" stroke="none" fill={COLOR_META} fillOpacity={0.1} isAnimationActive={false} activeDot={false} tooltipType="none" legendType="none" />}
              {esc.metaTotal > 0 && ver("meta") && <Line type="linear" dataKey="meta" stroke={COLOR_META} strokeWidth={2.6} dot={false} isAnimationActive={false} connectNulls={false} />}
              {esc.pronTotal > 0 && ver("pron") && <Line type="linear" dataKey="pron" stroke={COLOR_PRON} strokeWidth={2.2} strokeDasharray="6 4" dot={false} isAnimationActive={false} connectNulls={false} />}
              {esc.ritmoCierre > 0 && ver("ritmo") && <Line type="linear" dataKey="ritmo" stroke={COLORES_ANIO[3]} strokeWidth={2.6} strokeDasharray="2 4" dot={false} isAnimationActive={false} connectNulls={false} />}
              {series.filter(ver).map((a) => {
                const apagada = foco != null && foco !== a;
                return (
                  <Line key={a} type="linear" dataKey={a} name={String(a)} stroke={COLORES_ANIO[anios.indexOf(a)]}
                    strokeWidth={GROSOR[anios.indexOf(a)]} strokeDasharray={DASH[anios.indexOf(a)]} strokeOpacity={apagada ? 0.2 : 1}
                    dot={false} connectNulls={false} isAnimationActive={false} activeDot={{ r: 4 }} />
                );
              })}
              {acum && [["Meta", esc.metaTotal, COLOR_META], ["Pronóstico", esc.pronTotal, COLOR_PRON], ["Ritmo", esc.ritmoCierre, COLORES_ANIO[3]]].filter(([n, v]) => v > 0 && ver({ Meta: "meta", Pronóstico: "pron", Ritmo: "ritmo" }[n])).map(([n, v, c]) => (
                <ReferenceDot key={`esc${n}`} x={diasMes} y={v} r={4} fill={c} stroke="none" ifOverflow="visible"
                  label={({ viewBox }) => viewBox ? <text x={viewBox.x + 10} y={viewBox.y} dy={4} fontSize={11.5} fontWeight={700} fill={c} stroke={light ? "#faf9f6" : "#12121a"} strokeWidth={4} paintOrder="stroke" strokeLinejoin="round">{`${n} · ${fmtCorto(v)}`}</text> : null} />
              ))}
              {acum && [mesY, mesY - 1].filter((a) => series.includes(a) && ver(a)).map((a) => {
                const dia = a === mesY ? Math.max(1, resumen.diaCorte) : diasMes;
                const v = data[dia - 1]?.[a];
                if (v == null) return null;
                return (
                  <ReferenceDot key={`et${a}`} x={dia} y={v} r={4} fill={COLORES_ANIO[anios.indexOf(a)]} stroke="none"
                    ifOverflow="visible" label={etiqueta(a, `${a} · ${fmtCorto(v)}`)} />
                );
              })}
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </div>
      <div style={{ display: "flex", gap: "8px 10px", flexWrap: "wrap", alignItems: "center", marginTop: "10px", fontSize: "12.5px", color: T.sub }}>
        <button onClick={() => setModal(true)} style={{ padding: "6px 14px", borderRadius: 99, fontSize: 12.5, cursor: "pointer", border: `1px solid ${T.div}`, background: "transparent", color: T.text, fontWeight: 600 }}>
          ⚙ Líneas ({lineas.filter((l) => ver(l.k)).length}/{lineas.length})
        </button>
        {lineas.map((l) => (
          <button key={String(l.k)} onClick={() => alternar(l.k)} title={ver(l.k) ? "Clic para ocultar" : "Clic para mostrar"}
            onMouseEnter={() => typeof l.k === "number" && setFoco(l.k)} onMouseLeave={() => setFoco(null)}
            style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "4px 10px", borderRadius: 99, cursor: "pointer", border: `1px solid ${T.div}`, background: "transparent", color: T.sub, fontSize: 12.5,
              fontWeight: l.k === mesY ? 700 : 400, opacity: ver(l.k) ? 1 : 0.4, textDecoration: ver(l.k) ? "none" : "line-through" }}>
            {muestra(l)}{l.nombre}
          </button>
        ))}
      </div>
      {modal && (
        <div onClick={() => setModal(false)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.45)", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: light ? "#fff" : "#1b1b27", color: T.text, borderRadius: 16, padding: 22, width: "100%", maxWidth: 400, boxShadow: "0 20px 60px rgba(0,0,0,.35)" }}>
            <div style={{ fontSize: 17, fontWeight: 700 }}>Qué líneas ver</div>
            <div style={{ fontSize: 12.5, color: T.sub, margin: "4px 0 14px" }}>Apaga lo que no necesitas para leer la gráfica más fácil.</div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
              {[["Solo este año", () => setOcultas(new Set(lineas.map((l) => l.k).filter((k) => k !== mesY)))],
                [`${mesY} vs ${mesY - 1}`, () => setOcultas(new Set(lineas.map((l) => l.k).filter((k) => k !== mesY && k !== mesY - 1)))],
                ["Todo", () => setOcultas(new Set())]].map(([t, f]) => (
                <button key={t} onClick={f} style={{ padding: "5px 12px", borderRadius: 99, fontSize: 12.5, cursor: "pointer", border: `1px solid ${T.div}`, background: "transparent", color: T.text }}>{t}</button>
              ))}
            </div>
            {lineas.map((l) => (
              <label key={String(l.k)} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 2px", cursor: "pointer", fontSize: 14, borderTop: `1px solid ${T.div}` }}>
                <input type="checkbox" checked={ver(l.k)} onChange={() => alternar(l.k)} style={{ width: 17, height: 17 }} />
                {muestra(l)}<span style={{ fontWeight: l.k === mesY ? 700 : 400 }}>{l.nombre}</span>
              </label>
            ))}
            <button onClick={() => setModal(false)} style={{ marginTop: 16, width: "100%", padding: "10px", borderRadius: 10, border: "none", background: "#111", color: "#fff", fontSize: 14, fontWeight: 600, cursor: "pointer" }}>Listo</button>
          </div>
        </div>
      )}
    </div>
  );
}
