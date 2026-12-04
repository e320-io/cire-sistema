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
import LeadMagnet from "./LeadMagnet.jsx";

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

// Clientas "antiguas": fichas del POS que no están en el calendario, una fila por persona (vista clientas_historicas, migración 069).
async function cargarHistoricas(sucNames) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from("clientas_historicas")
      .select("id,nombre,telefono,tel10,nfull,email,sucursal_nombre,colonia,alcaldia,cp,lat,lng,geo_precision,direccion,como_nos_conocio,fecha_ingreso")
      .in("sucursal_nombre", sucNames).order("id").range(from, from + 999);
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) break;
  }
  return out;
}
// Les da la misma forma que las clientas del calendario (sin paquetes ni sellos) para que lista, mapa, zonas y resumen las traten igual
// Mismo criterio que cire_norm() de la base (sin acentos ni signos, minúsculas, espacios simples): sirve para saber si una antigua ya está en el calendario
const MAP_ACENTOS = { á: "a", é: "e", í: "i", ó: "o", ú: "u", ü: "u", ñ: "n" };
const nombreNorm = (t) => String(t || "").replace(/[áéíóúüñÁÉÍÓÚÜÑ]/g, (ch) => MAP_ACENTOS[ch.toLowerCase()]).toLowerCase().replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();
const lev = (a, b) => { const p = Array.from({ length: b.length + 1 }, (_, j) => j); for (let i = 1; i <= a.length; i++) { let prev = p[0]; p[0] = i; for (let j = 1; j <= b.length; j++) { const t = p[j]; p[j] = Math.min(p[j] + 1, p[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; } } return p[b.length]; };
// Dos nombres "se parecen" si comparten una palabra de 4+ letras (con 1-2 letras de error): sirve para juntar a la misma clienta capturada con faltas de ortografía
const palabras = (n) => nombreNorm(n).split(" ").filter((w) => w.length >= 4);
const seParecen = (a, b) => palabras(a).some((x) => palabras(b).some((y) => lev(x, y) <= (Math.min(x.length, y.length) >= 6 ? 2 : 1)));
// Entre las antiguas: mismo celular + nombre parecido = misma persona (se queda la que ya tiene punto en el mapa o correo). Compartir celular con un nombre distinto (familia) no se junta.
function sinRepetidas(rows) {
  const orden = [...rows].sort((a, b) => (a.lat == null) - (b.lat == null) || (!a.email) - (!b.email));
  const porCel = new Map(), out = [];
  for (const h of orden) {
    const k = h.sucursal_nombre + "|" + h.tel10;
    if (h.tel10 && (porCel.get(k) || []).some((x) => seParecen(x.nombre, h.nombre))) continue;
    if (h.tel10) porCel.set(k, [...(porCel.get(k) || []), h]);
    out.push(h);
  }
  return out;
}
const comoFila = (h) => ({ ...h, historica: true, clienta_id: h.id, telefono: h.tel10 || h.telefono || null, nombre: h.nombre, nivel: null, n_paquetes: 0, n_paquetes_activos: 0,
  sesiones_total: 0, sesiones_usadas: 0, paquetes: [], ingreso_total: 0, n_ventas: 0, proxima_cita: null, ultima_cita: null, tiene_tarjeta: false });

const VISTAS = [["resumen", "📊", "Resumen"], ["mapa", "🗺", "Mapa"], ["clientas", "👥", "Clientas"], ["zonas", "📍", "Zonas"], ["ligar", "🔗", "Sin ligar"], ["leads", "✉️", "Lead magnet"]];

export default function ClientasTab({ sucNames = SUCURSALES_NAMES, usuario = null }) {
  const { light, T } = useT();
  const S = estilos(T, light);
  const [vista, setVista] = useState("resumen");
  const [suc, setSuc] = useState("Todas");
  const [preset, setPreset] = useState("todas"); // filtro rápido con el que se abre la lista de clientas
  const [cal, setCal] = useState(null);
  const [todas, setTodas] = useState(false); // false = solo las del calendario · true = calendario + antiguas del POS
  const [hist, setHist] = useState({}); // antiguas ya cargadas, por sucursal (solo se carga la que se está viendo)
  const [cargandoHist, setCargandoHist] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    cargarCalendario(sucNames).then(setCal).catch((e) =>
      setError(/clientas_calendario|schema cache/i.test(e.message || "") ? "Falta aplicar la migración 063_clientas_calendario.sql en Supabase." : e.message));
  }, [sucNames.join(",")]);

  const necesarias = suc === "Todas" ? sucNames : [suc];
  useEffect(() => {
    const faltan = necesarias.filter((s) => !(s in hist));
    if (!todas || !faltan.length) return;
    setCargandoHist(true);
    cargarHistoricas(faltan).then((rows) => setHist((h) => ({ ...h, ...Object.fromEntries(faltan.map((s) => [s, rows.filter((r) => r.sucursal_nombre === s)])) })))
      .catch((e) => setError(/clientas_historicas|schema cache/i.test(e.message || "") ? "Falta aplicar la migración 069_clientas_historicas.sql en Supabase." : e.message))
      .finally(() => setCargandoHist(false));
  }, [todas, suc, sucNames.join(",")]);

  // Recarga las clientas sin vaciar la lista (se usa después de completar un dato desde la fila)
  const recargar = async () => {
    try { setCal(await cargarCalendario(sucNames)); const ya = Object.keys(hist); if (ya.length) { const rows = await cargarHistoricas(ya); setHist(Object.fromEntries(ya.map((s) => [s, rows.filter((r) => r.sucursal_nombre === s)]))); } } catch (e) { setError(e.message); }
  };
  const filas = useMemo(() => {
    const delCal = (cal || []).filter((c) => suc === "Todas" || c.sucursal_nombre === suc);
    const antiguasCargadas = necesarias.every((s) => s in hist);
    if (!todas || !antiguasCargadas) return delCal;
    // una antigua se omite si ya está en el calendario: misma ficha, mismo celular o mismo nombre completo en la misma sucursal
    const fichas = new Set((cal || []).map((c) => c.clienta_id).filter(Boolean));
    const cels = new Set((cal || []).filter((c) => c.telefono).map((c) => c.sucursal_nombre + "|" + c.telefono));
    const calLista = (cal || []).map((c) => ({ s: c.sucursal_nombre, n: nombreNorm(c.nombre) }));
    const calNombres = new Set((cal || []).map((c) => c.sucursal_nombre + "|" + nombreNorm(c.nombre)));
    const antiguas = sinRepetidas(necesarias.flatMap((s) => hist[s] || []).filter((h) => !fichas.has(h.id) && !(h.tel10 && cels.has(h.sucursal_nombre + "|" + h.tel10))
      && !(h.nfull && h.nfull.includes(" ") && calNombres.has(h.sucursal_nombre + "|" + h.nfull))
      // sin celular: si su nombre (3+ palabras) es el comienzo del nombre de una clienta del calendario, o al revés, es la misma persona con el apellido incompleto
      && !(!h.tel10 && h.nfull && h.nfull.split(" ").length >= 3 && calLista.some((c) => c.s === h.sucursal_nombre && (c.n.startsWith(h.nfull + " ") || h.nfull.startsWith(c.n + " ") && c.n.split(" ").length >= 3))))).map(comoFila);
    return [...delCal, ...antiguas];
  }, [cal, hist, todas, suc]);
  const cargandoAntiguas = todas && necesarias.some((s) => !(s in hist)) && !error;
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
        {vista !== "leads" && <div style={{ display: "flex", gap: 6, flexWrap: "wrap", paddingBottom: 6, alignItems: "center" }}>
          {[[false, "Activas (calendario)"], [true, "Todas (con antiguas)"]].map(([v, l]) => (
            <button key={l} onClick={() => setTodas(v)} style={S.chip(todas === v)} title={v ? "Suma las clientas del POS que ya no están en el calendario, una por persona" : "Solo las clientas que están en el calendario"}>{l}</button>))}
          {(cargandoHist || cargandoAntiguas) && <span style={{ fontSize: 12, color: T.faint }}>cargando antiguas…</span>}
        </div>}
        {sucNames.length > 1 && vista !== "leads" && (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", paddingBottom: 6 }}>
            {["Todas", ...sucNames].map((s) => (
              <button key={s} onClick={() => setSuc(s)} style={{ ...S.chip(suc === s), ...(suc === s && s !== "Todas" ? { background: COLORES[s], borderColor: COLORES[s] } : {}) }}>{s}</button>))}
          </div>)}
      </div>

      {vista === "leads" ? <LeadMagnet sucNames={sucNames} T={T} light={light} usuario={usuario} />
        : error ? <div style={{ ...S.card, color: "#ef4444" }}>{error}</div>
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
