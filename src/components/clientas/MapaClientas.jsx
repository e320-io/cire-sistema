import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "leaflet.heat";
import { supabase } from "../../lib/supabase.js";
import { COLORES, SUCURSALES_NAMES, fmtN } from "../../lib/constantes.js";
import { Barra, colorSuc, estilos, pct } from "./ui.jsx";

// Coordenadas de las sucursales (migración 044; Oriente aproximada por su colonia).
const SUC_COORD = {
  Coapa: [19.3054028, -99.1270765], Polanco: [19.4315989, -99.1788088], Valle: [19.3862705, -99.1694226],
  Metepec: [19.2679641, -99.5746308], Oriente: [19.3987, -99.0976],
};
const RADIOS = [3, 5, 10];
const km = ([a, b], [c, d]) => {
  const r = Math.PI / 180, x = (d - b) * r * Math.cos(((a + c) / 2) * r), y = (c - a) * r;
  return Math.sqrt(x * x + y * y) * 6371;
};

export default function MapaClientas({ filas, suc, sucNames, T, light }) {
  const S = estilos(T, light);
  const mapEl = useRef(null), mapRef = useRef(null), capaRef = useRef(null);
  const [modo, setModo] = useState("calor");
  const [aprox, setAprox] = useState(false);
  const [historicas, setHistoricas] = useState(false);
  const [extra, setExtra] = useState([]);
  const [zona, setZona] = useState(null);

  // Clientas del directorio (CSV) con domicilio que NO están en el calendario: opcionales.
  useEffect(() => {
    if (!historicas || extra.length) return;
    (async () => {
      const ids = sucNames.map((n) => SUCURSALES_NAMES.indexOf(n) + 1), out = [];
      for (let from = 0; ; from += 1000) {
        const { data } = await supabase.from("clientas_resumen").select("id,sucursal_nombre,colonia,alcaldia,lat,lng,geo_precision")
          .not("lat", "is", null).in("sucursal_id", ids).order("id").range(from, from + 999);
        out.push(...(data || [])); if (!data || data.length < 1000) break;
      }
      setExtra(out);
    })();
  }, [historicas]);

  const puntos = useMemo(() => {
    const enCal = new Set(filas.map((c) => c.clienta_id).filter(Boolean));
    const todas = [...filas, ...(historicas ? extra.filter((c) => !enCal.has(c.id) && (suc === "Todas" || c.sucursal_nombre === suc)) : [])];
    return todas.filter((c) => c.lat != null && (aprox || c.geo_precision !== "alcaldia"));
  }, [filas, extra, historicas, aprox, suc]);
  const visibles = useMemo(() => (zona ? puntos.filter((c) => (c.alcaldia || c.colonia) === zona) : puntos), [puntos, zona]);
  const totalConDom = filas.filter((c) => c.lat != null).length;

  const top = useMemo(() => {
    const m = {};
    puntos.forEach((c) => { const k = c.alcaldia || c.colonia; if (k) m[k] = (m[k] || 0) + 1; });
    return Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 8);
  }, [puntos]);

  const cercania = useMemo(() => sucNames.map((n) => {
    const d = puntos.filter((c) => c.sucursal_nombre === n).map((c) => km(SUC_COORD[n], [+c.lat, +c.lng]));
    return { n, total: d.length, r: RADIOS.map((r) => pct(d.filter((x) => x <= r).length, d.length)) };
  }).filter((x) => x.total >= 5), [puntos, sucNames.join(",")]);

  useEffect(() => {
    if (!mapEl.current) return;
    const map = L.map(mapEl.current).setView([19.38, -99.15], 11);
    // Mapa base gris de Esri (no pide clave; CARTO ya exige una). Va en dos capas: el fondo y las etiquetas de calles/colonias.
    const tono = light ? "Light" : "Dark";
    const capa = (n) => `https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_${tono}_Gray_${n}/MapServer/tile/{z}/{y}/{x}`;
    const opc = { maxNativeZoom: 16, maxZoom: 18, attribution: "Tiles © Esri — Esri, DeLorme, NAVTEQ · © OpenStreetMap" };
    L.tileLayer(capa("Base"), opc).addTo(map);
    L.tileLayer(capa("Reference"), { ...opc, attribution: "" }).addTo(map);
    mapRef.current = map;
    return () => { map.remove(); mapRef.current = null; };
  }, []);

  useEffect(() => {
    const map = mapRef.current; if (!map) return;
    if (capaRef.current) map.removeLayer(capaRef.current);
    const g = L.layerGroup();
    if (modo === "calor") {
      L.heatLayer(visibles.map((c) => [+c.lat, +c.lng, 0.6]), { radius: 18, blur: 20, minOpacity: 0.35,
        gradient: { 0.2: "#49B8D3", 0.5: "#a855f7", 0.8: "#f97316", 1: "#ef4444" } }).addTo(g);
    } else {
      visibles.forEach((c) => L.circleMarker([+c.lat, +c.lng], { radius: 4, weight: 0, fillColor: COLORES[c.sucursal_nombre] || "#2721E8",
        fillOpacity: c.geo_precision === "calle" ? 0.85 : 0.45 }).bindTooltip(c.colonia || c.alcaldia || "").addTo(g));
    }
    sucNames.forEach((n) => SUC_COORD[n] && L.marker(SUC_COORD[n], { icon: L.divIcon({ className: "", iconSize: [26, 26], iconAnchor: [13, 13],
      html: `<div style="width:26px;height:26px;border-radius:50%;background:${COLORES[n]};border:3px solid #fff;box-shadow:0 0 0 2px ${COLORES[n]}66"></div>` }) }).bindTooltip(`Cire ${n}`).addTo(g));
    if (suc !== "Todas" && SUC_COORD[suc]) RADIOS.forEach((r) => L.circle(SUC_COORD[suc], { radius: r * 1000, color: COLORES[suc], weight: 1, dashArray: "4 4", fill: false }).bindTooltip(`${r} km`).addTo(g));
    g.addTo(map); capaRef.current = g;
    if (visibles.length && suc !== "Todas") map.fitBounds(L.latLngBounds(visibles.map((c) => [+c.lat, +c.lng])).pad(0.15), { maxZoom: 13 });
    else if (suc === "Todas") map.setView([19.38, -99.15], 11);
  }, [visibles, modo, suc]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <button style={S.chip(modo === "calor")} onClick={() => setModo("calor")}>🔥 Calor</button>
        <button style={S.chip(modo === "puntos")} onClick={() => setModo("puntos")}>📍 Puntos</button>
        <span style={{ flex: 1 }} />
        <label style={{ fontSize: 12, color: T.sub, cursor: "pointer" }}><input type="checkbox" checked={aprox} onChange={(e) => setAprox(e.target.checked)} /> Incluir ubicaciones aproximadas (solo alcaldía)</label>
        <label style={{ fontSize: 12, color: T.sub, cursor: "pointer" }}><input type="checkbox" checked={historicas} onChange={(e) => setHistoricas(e.target.checked)} /> Sumar clientas históricas fuera del calendario</label>
      </div>
      <div style={{ ...S.card, padding: "10px 14px", fontSize: 12, color: T.sub }}>
        Mostrando <b style={{ color: S.txt }}>{fmtN(visibles.length)}</b> clientas ubicadas. Del calendario, <b style={{ color: S.txt }}>{fmtN(totalConDom)}</b> de {fmtN(filas.length)} ({pct(totalConDom, filas.length)}%) tienen domicilio: el resto no aparece hasta capturarlo.
        {zona && <> · Filtrando por <b style={{ color: S.txt }}>{zona}</b> <a style={{ cursor: "pointer", color: "#2721E8" }} onClick={() => setZona(null)}>quitar</a></>}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(300px,1fr))", gap: 12, alignItems: "start" }}>
        <div style={{ ...S.card, padding: 0, overflow: "hidden", gridColumn: "span 2", minWidth: 0 }}>
          <div ref={mapEl} style={{ height: 560, width: "100%" }} />
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={S.card}>
            <div style={S.h}>ZONAS CON MÁS CLIENTAS</div>
            {top.map(([k, v]) => (
              <div key={k} onClick={() => setZona(zona === k ? null : k)} style={{ cursor: "pointer", marginBottom: 9, opacity: zona && zona !== k ? 0.4 : 1 }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: S.txt }}><span>{k}</span><b>{fmtN(v)}</b></div>
                <Barra valor={v} max={top[0][1]} T={T} alto={5} />
              </div>))}
            {!top.length && <div style={{ fontSize: 12, color: T.faint }}>Sin clientas ubicadas con estos filtros.</div>}
          </div>
          {cercania.length > 0 && (
            <details style={S.card}>
              <summary style={{ ...S.h, cursor: "pointer", marginBottom: 0 }}>CERCANÍA A LA SUCURSAL</summary>
              <table style={{ width: "100%", fontSize: 12, color: S.txt, borderCollapse: "collapse", marginTop: 10 }}>
                <thead><tr style={{ color: T.sub, textAlign: "right" }}><th style={{ textAlign: "left" }} />{RADIOS.map((r) => <th key={r}>≤{r} km</th>)}</tr></thead>
                <tbody>{cercania.map((x) => (
                  <tr key={x.n} style={{ textAlign: "right", borderTop: `1px solid ${T.div}` }}>
                    <td style={{ textAlign: "left", padding: "6px 0", color: colorSuc(x.n, light), fontWeight: 600 }}>{x.n}</td>{x.r.map((p, i) => <td key={i}>{p}%</td>)}</tr>))}</tbody>
              </table>
              <div style={{ fontSize: 11, color: T.faint, marginTop: 8 }}>% de las clientas ubicadas que viven dentro de cada radio de su sucursal.</div>
            </details>)}
        </div>
      </div>
    </div>
  );
}
