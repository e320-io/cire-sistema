import { useEffect, useMemo, useState } from "react";
import { supabase } from "../../lib/supabase.js";
import { useT } from "../../lib/theme.jsx";
import { COLORES, SUCURSALES_NAMES } from "../../lib/constantes.js";
import { estilos } from "./ui.jsx";
import ResumenClientas from "./ResumenClientas.jsx";
import MapaClientas from "./MapaClientas.jsx";
import DirectorioClientas from "./DirectorioClientas.jsx";
import ZonasClientas from "./ZonasClientas.jsx";
import SinLigar from "./SinLigar.jsx";

// Clientas del Google Calendar (sync-tarjetas → tarj_*) con domicilio y ventas empatados por celular (vista clientas_calendario, migración 061).
async function cargarCalendario(sucNames) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from("clientas_calendario").select("*").in("sucursal_nombre", sucNames).order("id").range(from, from + 999);
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) break;
  }
  // Correo: vive en la ficha (clientas.email), no en la vista; se trae aparte (solo las fichas que lo tienen) y se une por clienta_id
  const correos = new Map();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from("clientas").select("id,email").in("sucursal_nombre", sucNames).not("email", "is", null).neq("email", "").order("id").range(from, from + 999);
    if (error) break; // sin correos no se rompe la pestaña
    for (const r of data) correos.set(r.id, r.email.trim());
    if (data.length < 1000) break;
  }
  return out.map((c) => (c.clienta_id && correos.has(c.clienta_id) ? { ...c, email: correos.get(c.clienta_id) } : c));
}

const VISTAS = [["resumen", "📊", "Resumen"], ["mapa", "🗺", "Mapa"], ["clientas", "👥", "Clientas"], ["zonas", "📍", "Zonas"], ["ligar", "🔗", "Sin ligar"]];

export default function ClientasTab({ sucNames = SUCURSALES_NAMES, usuario = null }) {
  const { light, T } = useT();
  const S = estilos(T, light);
  const [vista, setVista] = useState("resumen");
  const [suc, setSuc] = useState("Todas");
  const [preset, setPreset] = useState("todas"); // filtro rápido con el que se abre la lista de clientas
  const [cal, setCal] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    cargarCalendario(sucNames).then(setCal).catch((e) =>
      setError(/clientas_calendario|schema cache/i.test(e.message || "") ? "Falta aplicar la migración 063_clientas_calendario.sql en Supabase." : e.message));
  }, [sucNames.join(",")]);

  // Recarga las clientas sin vaciar la lista (se usa después de completar un dato desde la fila)
  const recargar = async () => { try { setCal(await cargarCalendario(sucNames)); } catch (e) { setError(e.message); } };
  const filas = useMemo(() => (cal || []).filter((c) => suc === "Todas" || c.sucursal_nombre === suc), [cal, suc]);
  const irALista = (p) => { setPreset(p); setVista("clientas"); };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center", justifyContent: "space-between", borderBottom: `1px solid ${T.div}` }}>
        <div style={{ display: "flex", gap: 4 }}>
          {VISTAS.map(([k, ico, l]) => (
            <div key={k} onClick={() => setVista(k)} style={{ padding: "10px 16px", cursor: "pointer", fontSize: 13, fontWeight: vista === k ? 700 : 500,
              color: vista === k ? S.txt : T.sub, borderBottom: `2px solid ${vista === k ? "#2721E8" : "transparent"}`, marginBottom: -1 }}>
              {ico} {l}
            </div>))}
        </div>
        {sucNames.length > 1 && (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", paddingBottom: 6 }}>
            {["Todas", ...sucNames].map((s) => (
              <button key={s} onClick={() => setSuc(s)} style={{ ...S.chip(suc === s), ...(suc === s && s !== "Todas" ? { background: COLORES[s], borderColor: COLORES[s] } : {}) }}>{s}</button>))}
          </div>)}
      </div>

      {error ? <div style={{ ...S.card, color: "#ef4444" }}>{error}</div>
        : !cal ? <div style={{ ...S.card, color: T.sub }}>Cargando clientas…</div>
        : <>
          {vista === "resumen" && <ResumenClientas filas={filas} suc={suc} sucNames={sucNames} T={T} light={light} irALista={irALista} />}
          {vista === "mapa" && <MapaClientas key={light ? "claro" : "oscuro"} filas={filas} suc={suc} sucNames={sucNames} T={T} light={light} />}
          {vista === "clientas" && <DirectorioClientas filas={filas} preset={preset} setPreset={setPreset} T={T} light={light} usuario={usuario} onGuardado={recargar} />}
          {vista === "zonas" && <ZonasClientas filas={filas} T={T} light={light} />}
          {vista === "ligar" && <SinLigar suc={suc} sucNames={sucNames} T={T} light={light} />}
        </>}
    </div>
  );
}
