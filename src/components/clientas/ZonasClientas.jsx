import { useMemo, useState } from "react";
import { fmt, fmtN } from "../../lib/constantes.js";
import { estilos, pct } from "./ui.jsx";

export default function ZonasClientas({ filas, T, light }) {
  const S = estilos(T, light);
  const [nivel, setNivel] = useState("colonia");
  const [orden, setOrden] = useState({ k: "clientas", dir: -1 });
  const [minCli, setMinCli] = useState(2);

  const conDom = filas.filter((c) => c.lat != null || c.colonia || c.alcaldia).length;
  const zonas = useMemo(() => {
    const m = {};
    for (const c of filas) {
      const z = c[nivel]; if (!z) continue;
      const g = (m[z] ??= { zona: z, alcaldia: c.alcaldia, clientas: 0, activas: 0, ventas: 0, ingreso: 0, tops: {} });
      g.clientas++; if (c.n_paquetes_activos > 0) g.activas++;
      g.ventas += c.n_ventas || 0; g.ingreso += +c.ingreso_total || 0;
      if (c.servicio_top) g.tops[c.servicio_top] = (g.tops[c.servicio_top] || 0) + 1;
    }
    return Object.values(m).map((g) => ({ ...g, ticket: g.ventas ? g.ingreso / g.ventas : 0, top: Object.entries(g.tops).sort((a, b) => b[1] - a[1])[0]?.[0] || "—" }));
  }, [filas, nivel]);

  const ver = zonas.filter((z) => z.clientas >= minCli).sort((a, b) => {
    const A = a[orden.k], B = b[orden.k];
    return (typeof A === "number" ? A - B : String(A).localeCompare(String(B), "es")) * orden.dir;
  });
  const cols = [["zona", nivel === "colonia" ? "Colonia" : "Alcaldía / municipio"], ...(nivel === "colonia" ? [["alcaldia", "Alcaldía"]] : []),
    ["clientas", "Clientas"], ["activas", "Con paquete activo"], ["ingreso", "Compras ligadas"], ["ticket", "Ticket promedio"], ["top", "Servicio top"]];
  const th = { padding: "10px", textAlign: "left", fontSize: 11, color: T.sub, fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap", position: "sticky", top: 0, background: T.pageBg };
  const td = { padding: "9px 10px" };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {pct(conDom, filas.length) < 25 && (
        <div style={{ ...S.card, borderLeft: "3px solid #f59e0b", fontSize: 13, color: S.txt }}>
          <b>Cobertura baja:</b> solo {pct(conDom, filas.length)}% de las clientas tiene domicilio, así que estas cifras son una muestra y no el negocio completo.
          Las compras solo cuentan recibos de Zettle ligados por el número que se anota en la cita (más tickets del POS), no todo lo vendido.
        </div>)}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", fontSize: 12, color: T.sub }}>
        <button style={S.chip(nivel === "colonia")} onClick={() => setNivel("colonia")}>Por colonia</button>
        <button style={S.chip(nivel === "alcaldia")} onClick={() => setNivel("alcaldia")}>Por alcaldía</button>
        <label style={{ marginLeft: 8 }}>Mínimo de clientas <input type="number" min={1} value={minCli} onChange={(e) => setMinCli(+e.target.value || 1)} style={{ ...S.input, width: 56, padding: "4px 8px" }} /></label>
        <span style={{ flex: 1 }} /><span>{fmtN(ver.length)} zonas</span>
      </div>
      <div style={{ ...S.card, padding: 0, overflow: "auto", maxHeight: 620 }}>
        <table style={{ borderCollapse: "collapse", width: "100%", fontSize: 13, color: S.txt }}>
          <thead><tr>{cols.map(([k, l]) => (
            <th key={k} style={th} onClick={() => setOrden({ k, dir: orden.k === k ? -orden.dir : ["zona", "alcaldia", "top"].includes(k) ? 1 : -1 })}>{l}{orden.k === k ? (orden.dir > 0 ? " ▲" : " ▼") : ""}</th>))}</tr></thead>
          <tbody>{ver.map((z) => (
            <tr key={z.zona} style={{ borderTop: `1px solid ${T.div}` }}>
              <td style={{ ...td, fontWeight: 600 }}>{z.zona.replace(/^Colonia\s+/i, "")}</td>
              {nivel === "colonia" && <td style={{ ...td, color: T.sub }}>{z.alcaldia || "—"}</td>}
              <td style={{ ...td, textAlign: "right" }}>{fmtN(z.clientas)}</td>
              <td style={{ ...td, textAlign: "right" }}>{fmtN(z.activas)}</td>
              <td style={{ ...td, textAlign: "right", fontWeight: 600 }}>{z.ingreso ? fmt(z.ingreso) : "—"}</td>
              <td style={{ ...td, textAlign: "right" }}>{z.ticket ? fmt(Math.round(z.ticket)) : "—"}</td>
              <td style={td}>{z.top}</td>
            </tr>))}
            {!ver.length && <tr><td colSpan={cols.length} style={{ padding: 30, textAlign: "center", color: T.faint }}>Aún no hay zonas con tantas clientas. Baja el mínimo.</td></tr>}
          </tbody>
        </table>
      </div>
      <div style={{ fontSize: 11, color: T.faint }}>Compras ligadas = recibos de Zettle ligados a la clienta por el número de recibo de su cita, más tickets del POS que no sean ese mismo recibo. Ticket promedio = compras ÷ número de recibos.</div>
    </div>
  );
}
