import React, { useEffect, useRef, useState } from "react";
import { apiTarjetas } from "../../lib/tarjetas.js";
import { S } from "../agenda/ui.jsx";

// Fotos de avance (tarjeta de la clienta): una foto después de cada sesión, con comentario. 8 sesiones con foto válida = facial de regalo.
// La foto se reduce en el teléfono (1280 px, JPEG) antes de subirse. Se guarda en un espacio privado: solo la ve la clienta y el equipo de CIRE.
const BLANCO = "#fff", SUAVE = "rgba(255,255,255,.82)";
const fechaCorta = (f) => new Date(f + "T12:00:00").toLocaleDateString("es-MX", { day: "numeric", month: "short" });
const ESTADO = { pendiente: "⏳ En revisión", valida: "✅ Guardada", rechazada: "✖ No cuenta: sube otra" };

// Reduce la imagen a un JPEG de máximo 1280 px por lado (y la endereza según el EXIF, que el navegador ya aplica al dibujarla)
const reducir = (file) => new Promise((ok, mal) => {
  const img = new Image(), url = URL.createObjectURL(file);
  img.onload = () => {
    const k = Math.min(1, 1280 / Math.max(img.width, img.height)), cv = document.createElement("canvas");
    cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
    cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height); URL.revokeObjectURL(url);
    ok(cv.toDataURL("image/jpeg", 0.8));
  };
  img.onerror = () => { URL.revokeObjectURL(url); mal(new Error("No pudimos leer esa foto. Prueba con otra.")); };
  img.src = url;
});

export default function FotosAvance({ token, T }) {
  const [d, setD] = useState(null); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const [fecha, setFecha] = useState(""); const [zona, setZona] = useState("Piernas"); const [coment, setComent] = useState(""); const [ok, setOk] = useState(false);
  const [vista, setVista] = useState(null); const [verFotos, setVerFotos] = useState(false); const [mas, setMas] = useState(false); const [acepto, setAcepto] = useState(false); const [aceptoPub, setAceptoPub] = useState(false); const input = useRef(null);
  const cargar = () => apiTarjetas("fotos_estado", { token }).then((r) => { setD(r); setFecha((f) => f && r.elegibles.some((x) => x.fecha === f) ? f : r.elegibles[0]?.fecha ?? ""); }).catch((e) => setErr(e.message));
  useEffect(() => { cargar(); }, [token]); // eslint-disable-line

  const elegir = async (e) => {
    const f = e.target.files?.[0]; e.target.value = ""; if (!f) return;
    setErr(""); try { setVista(await reducir(f)); } catch (x) { setErr(x.message); }
  };
  const subir = async () => {
    setBusy(true); setErr(""); setOk(false);
    try { const r = await apiTarjetas("foto_subir", { token, sesion_fecha: fecha, zona, comentario: coment, imagen: vista, ...(d.consentido ? {} : { consentimiento: acepto, uso_publicitario: aceptoPub }) }); setD(r); setVista(null); setComent(""); setOk(true); setFecha(r.elegibles[0]?.fecha ?? ""); }
    catch (x) { setErr(x.message); }
    setBusy(false);
  };
  const borrar = async (id) => { if (!confirm("¿Borrar esta foto?")) return; try { setD(await apiTarjetas("foto_borrar", { token, id })); } catch (x) { setErr(x.message); } };

  if (!d) return err ? <div style={S.pildora}>{err}</div> : null;
  const p = d.progreso, hecho = p.total % p.meta;
  const puede = d.consentido || acepto;

  return (
    <div id="fotos" style={{ ...S.pildora, marginBottom: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 8 }}>
        <div style={{ fontWeight: 700, fontSize: 15, color: BLANCO }}>📸 Fotos de avance</div>
        <div style={{ fontSize: 13, fontWeight: 700, color: BLANCO }}>{p.disponibles > 0 ? `${p.meta} de ${p.meta}` : `${hecho} de ${p.meta}`}</div>
      </div>
      <div style={{ display: "flex", gap: 4, marginBottom: 8 }}>
        {Array.from({ length: p.meta }, (_, i) => <div key={i} style={{ flex: 1, height: 6, borderRadius: 3, background: i < (p.disponibles > 0 ? p.meta : hecho) ? T.brillo : "rgba(255,255,255,.25)" }} />)}
      </div>
      <div style={{ fontSize: 12, color: SUAVE, marginBottom: 8 }}>
        {p.disponibles > 0 ? <b style={{ color: T.brillo }}>🎁 ¡Lo lograste! Pide tu {d.premio.toLowerCase()} en recepción.</b> : <>{d.premio} al llegar a {p.meta}.</>}
        {p.pendientes > 0 && ` (${p.pendientes} en revisión)`}
      </div>

      {d.elegibles.length > 0 && !vista && <button onClick={() => input.current?.click()} style={{ ...S.boton(true), width: "100%", boxSizing: "border-box", padding: "11px 14px", fontSize: 14 }}>📸 Subir foto de la sesión del {fechaCorta(d.elegibles[0].fecha)}</button>}
      {d.elegibles.length === 0 && <div style={{ fontSize: 12, color: SUAVE }}>Se habilita después de tu siguiente sesión.</div>}
      <input ref={input} type="file" accept="image/*" capture="environment" onChange={elegir} style={{ display: "none" }} />

      {vista && <div style={{ marginTop: 10 }}>
        <img src={vista} alt="Tu foto" style={{ width: "100%", borderRadius: 14, display: "block", marginBottom: 10 }} />
        {d.elegibles.length > 1 && <select value={fecha} onChange={(e) => setFecha(e.target.value)} style={{ ...S.input, marginBottom: 8 }}>{d.elegibles.map((x) => <option key={x.fecha} value={x.fecha}>Sesión del {fechaCorta(x.fecha)}{x.n ? ` (#${x.n})` : ""} · {x.paquete}</option>)}</select>}
        <select value={zona} onChange={(e) => setZona(e.target.value)} style={{ ...S.input, marginBottom: 8 }}>{d.zonas.map((z) => <option key={z}>{z}</option>)}</select>
        <textarea value={coment} onChange={(e) => setComent(e.target.value)} maxLength={500} rows={2} placeholder="¿Cómo la ves? Cuéntanos tu avance (opcional)" style={{ ...S.input, marginBottom: 8, resize: "vertical" }} />
        {!d.consentido && <div style={{ marginBottom: 8 }}>
          <label style={{ display: "flex", gap: 8, fontSize: 12, color: SUAVE, marginBottom: 8, alignItems: "flex-start" }}>
            <input type="checkbox" checked={acepto} onChange={(e) => setAcepto(e.target.checked)} style={{ marginTop: 2 }} />
            <span><b style={{ color: BLANCO }}>Seguimiento de mi avance (necesario).</b> Autorizo a CIRE a guardar mis fotos y comentarios para dar seguimiento a mi tratamiento. Solo las ve el equipo de CIRE y puedo borrarlas cuando quiera desde aquí.</span></label>
          <label style={{ display: "flex", gap: 8, fontSize: 12, color: SUAVE, alignItems: "flex-start" }}>
            <input type="checkbox" checked={aceptoPub} onChange={(e) => setAceptoPub(e.target.checked)} style={{ marginTop: 2 }} />
            <span><b style={{ color: BLANCO }}>Casos de éxito (opcional).</b> Autorizo a CIRE a usar mis fotos de forma <b>totalmente anónima</b> (sin mi nombre ni datos personales) como caso de éxito en publicidad, redes sociales y el sitio web. Puedo retirar este permiso cuando quiera.</span></label>
        </div>}
        <div style={{ display: "flex", gap: 8 }}>
          <button onClick={() => setVista(null)} style={{ ...S.boton(false), flex: 1 }}>Cancelar</button>
          <button onClick={subir} disabled={busy || !puede || !fecha} style={{ ...S.boton(true), flex: 2, opacity: busy || !puede ? .6 : 1 }}>{busy ? "Subiendo…" : "Guardar foto"}</button>
        </div>
        <div style={{ fontSize: 11, color: SUAVE, marginTop: 6 }}>Por privacidad, no pedimos fotos de zonas íntimas: elige una zona como piernas, brazos, axilas, espalda o rostro.</div>
      </div>}

      {(d.consentido || d.fotos.length > 0 || p.perdonadas > 0) && <button onClick={() => setMas((v) => !v)} style={{ marginTop: 8, background: "none", border: "none", color: SUAVE, fontSize: 12, cursor: "pointer", padding: 0, textDecoration: "underline" }}>{mas ? "Menos ▴" : "Más detalles ▾"}</button>}
      {mas && p.perdonadas > 0 && <div style={{ fontSize: 12, color: SUAVE, marginTop: 6 }}>Tus primeras {p.perdonadas} sesiones ya cuentan 🩷</div>}
      {mas && d.consentido && <label style={{ display: "flex", gap: 8, fontSize: 12, color: SUAVE, marginTop: 10, alignItems: "flex-start" }}>
        <input type="checkbox" checked={d.publicitario} onChange={async (e) => { try { setD(await apiTarjetas("foto_permiso", { token, uso_publicitario: e.target.checked })); } catch (x) { setErr(x.message); } }} style={{ marginTop: 2 }} />
        <span>Permito que CIRE use mis fotos de forma totalmente anónima como caso de éxito (publicidad, redes y sitio web).</span></label>}
      {ok && <div style={{ marginTop: 8, fontWeight: 700, color: T.brillo }}>✅ ¡Gracias! Tu foto quedó guardada y ya cuenta para tu avance.</div>}
      {err && <div style={{ marginTop: 8, fontSize: 12, color: BLANCO }}>{err}</div>}

      {mas && d.fotos.length > 0 && <button onClick={() => setVerFotos((v) => !v)} style={{ marginTop: 12, background: "none", border: "none", color: BLANCO, fontWeight: 700, fontSize: 13, cursor: "pointer", padding: 0, textDecoration: "underline" }}>{verFotos ? "Ocultar mis fotos ▴" : `Ver mis fotos (${d.fotos.length}) ▾`}</button>}
      {verFotos && d.fotos.length > 0 && <div style={{ marginTop: 10, display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
        {d.fotos.map((f) => <div key={f.id} style={{ position: "relative" }}>
          {f.url ? <img src={f.url} alt="" style={{ width: "100%", aspectRatio: "3/4", objectFit: "cover", borderRadius: 10, display: "block", opacity: f.estado === "rechazada" ? .45 : 1 }} /> : <div style={{ aspectRatio: "3/4", background: "rgba(255,255,255,.1)", borderRadius: 10 }} />}
          <div style={{ fontSize: 10, color: SUAVE, marginTop: 2 }}>{fechaCorta(f.fecha)} · {ESTADO[f.estado]}</div>
          <button onClick={() => borrar(f.id)} title="Borrar" style={{ position: "absolute", top: 4, right: 4, background: "rgba(0,0,0,.55)", color: "#fff", border: "none", borderRadius: 10, fontSize: 11, padding: "2px 6px", cursor: "pointer" }}>🗑</button>
        </div>)}
      </div>}
    </div>
  );
}
