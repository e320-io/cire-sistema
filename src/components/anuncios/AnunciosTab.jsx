import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase.js";
import { useT } from "../../lib/theme.jsx";

// Pestaña Anuncios: muestra el reporte "ROAS por creativo" (HTML guardado en reporte_anuncios, migración 071).
// Versión de validación: se actualiza a mano con scripts/publicar-reporte-anuncios.mjs. Falta que se genere solo.
export default function AnunciosTab() {
  const T = useT();
  const [rep, setRep] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let vivo = true;
    (async () => {
      const { data, error: e } = await supabase.from("reporte_anuncios").select("html,nota,actualizado_en").eq("id", "trimestre").maybeSingle();
      if (!vivo) return;
      if (e) setError(e.message);
      else setRep(data);
      setCargando(false);
    })();
    return () => { vivo = false; };
  }, []);

  const fecha = rep?.actualizado_en ? new Date(rep.actualizado_en).toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Mexico_City" }) : "";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px 16px", alignItems: "center", justifyContent: "space-between" }}>
        <div>
          <div style={{ fontSize: "15px", fontWeight: 700, color: T.text }}>🎯 Anuncios · qué creativos traen clientas y ventas</div>
          {rep && <div style={{ fontSize: "12px", color: T.sub }}>{rep.nota || ""}{rep.nota ? " · " : ""}publicado {fecha}</div>}
        </div>
        <div style={{ fontSize: "11px", color: "#c98a00", background: "rgba(201,138,0,0.12)", border: "1px solid rgba(201,138,0,0.35)", borderRadius: "8px", padding: "5px 10px" }}>
          Versión de validación: se actualiza a mano. Estamos trabajando para que se actualice sola.
        </div>
      </div>
      {cargando && <div style={{ padding: "40px", textAlign: "center", color: T.sub, fontSize: "13px" }}>Cargando reporte…</div>}
      {!cargando && error && <div style={{ padding: "24px", color: "#ff6b6b", fontSize: "13px" }}>No se pudo cargar el reporte: {error}</div>}
      {!cargando && !error && !rep && <div style={{ padding: "40px", textAlign: "center", color: T.sub, fontSize: "13px" }}>Todavía no hay un reporte publicado.</div>}
      {rep?.html && (
        <iframe
          title="Reporte de anuncios"
          srcDoc={rep.html}
          sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
          style={{ width: "100%", height: "calc(100vh - 230px)", minHeight: "600px", border: "1px solid rgba(128,128,128,0.25)", borderRadius: "12px", background: "#fff" }}
        />
      )}
    </div>
  );
}
