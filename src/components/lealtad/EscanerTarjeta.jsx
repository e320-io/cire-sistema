import React, { useEffect, useRef, useState } from "react";
import jsQR from "jsqr";
import { tokenDe } from "../../lib/lealtad.js";

// Botón flotante "Escanear tarjeta" + modal. Lee el QR con la cámara (BarcodeDetector si existe, jsQR si no)
// o acepta el texto/enlace pegado — un lector USB de códigos "teclea" el enlace aquí y manda Enter.
export default function EscanerTarjeta({ onToken, onHoy }) {
  const [abierto, setAbierto] = useState(false);
  const [txt, setTxt] = useState("");
  const [err, setErr] = useState("");
  const [cam, setCam] = useState(false);
  const video = useRef(null);
  // Se pueden esconder los botones flotantes (tapaban "Registrar"/fechas en pantallas chicas); queda una pestañita al borde.
  const [oculto, setOculto] = useState(() => { try { return localStorage.getItem("cire_botones_flotantes") === "0"; } catch { return false; } });
  const alternar = (v) => { setOculto(v); try { localStorage.setItem("cire_botones_flotantes", v ? "0" : "1"); } catch { /* sin storage */ } };

  // Lector USB de códigos: "teclea" el enlace muy rápido y termina con Enter. Se escucha en toda la pantalla (sin abrir el escáner),
  // salvo cuando el cursor está en un campo de texto. Una persona tecleando no llega a 36 caracteres con menos de 50 ms entre teclas.
  useEffect(() => {
    let buf = "", ultimo = 0;
    const f = (e) => {
      const el = e.target, escribiendo = el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
      if (escribiendo) { buf = ""; return; }
      if (e.key === "Enter") { const tk = buf.length >= 36 ? tokenDe(buf) : null; buf = ""; if (tk) { e.preventDefault(); onToken(tk); } return; }
      if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = performance.now(); if (t - ultimo > 50) buf = ""; buf += e.key; ultimo = t;
    };
    window.addEventListener("keydown", f, true);
    return () => window.removeEventListener("keydown", f, true);
  }, [onToken]);

  const entregar = (t) => { const tk = tokenDe(t); if (!tk) { setErr("Ese código no es de una tarjeta CIRE."); return false; } setAbierto(false); setCam(false); setTxt(""); setErr(""); onToken(tk); return true; };

  useEffect(() => {
    if (!cam) return;
    let stop = false, stream = null, raf = 0;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        if (stop) { stream.getTracks().forEach((t) => t.stop()); return; }
        const v = video.current; v.srcObject = stream; await v.play();
        const det = "BarcodeDetector" in window ? new window.BarcodeDetector({ formats: ["qr_code"] }) : null;
        const cv = document.createElement("canvas"), cx = cv.getContext("2d", { willReadFrequently: true });
        const tick = async () => {
          if (stop) return;
          if (v.readyState >= 2) {
            let texto = null;
            if (det) { try { texto = (await det.detect(v))[0]?.rawValue || null; } catch { /* sigue */ } }
            else { cv.width = v.videoWidth; cv.height = v.videoHeight; cx.drawImage(v, 0, 0); texto = jsQR(cx.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height)?.data || null; }
            if (texto && entregar(texto)) return;
          }
          raf = requestAnimationFrame(tick);
        };
        tick();
      } catch { setErr("No pude abrir la cámara. Revisa el permiso del navegador o pega el código abajo."); setCam(false); }
    })();
    return () => { stop = true; cancelAnimationFrame(raf); stream?.getTracks().forEach((t) => t.stop()); };
  }, [cam]); // eslint-disable-line

  return (
    <>
      {oculto ? (
        <button onClick={() => alternar(false)} title="Mostrar Hoy / Escanear tarjeta"
          style={{ position: "fixed", right: 0, bottom: 18, zIndex: 900, padding: "10px 6px", borderRadius: "12px 0 0 12px", border: "none", background: "rgba(39,33,232,.9)", color: "#fff", fontSize: 14, cursor: "pointer" }}>🪪 ‹</button>
      ) : (
        <>
          <button onClick={() => alternar(true)} title="Esconder estos botones"
            style={{ position: "fixed", right: 18, bottom: onHoy ? 116 : 64, zIndex: 900, width: 28, height: 28, borderRadius: 14, border: "none", background: "rgba(20,30,60,.85)", color: "#fff", fontSize: 14, cursor: "pointer" }}>✕</button>
          {onHoy && <button className="btn-ghost" onClick={onHoy} style={{ position: "fixed", right: 18, bottom: 70, zIndex: 900, padding: "10px 16px", borderRadius: 30, fontSize: 13, background: "rgba(20,30,60,.85)", color: "#fff" }}>📅 Hoy</button>}
          <button className="btn-blue" onClick={() => { setAbierto(true); setErr(""); }}
            style={{ position: "fixed", right: 18, bottom: 18, zIndex: 900, padding: "12px 18px", borderRadius: 30, fontSize: 14, boxShadow: "0 6px 20px rgba(0,0,0,.3)" }}>
            🪪 Escanear tarjeta
          </button>
        </>
      )}
      {abierto && (
        <div style={{ position: "fixed", inset: 0, zIndex: 1000, background: "rgba(0,0,0,.6)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }} onClick={() => { setAbierto(false); setCam(false); }}>
          <div className="glass" style={{ width: "100%", maxWidth: 420, padding: 22 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 12 }}>Escanear tarjeta de la clienta</div>
            {cam
              ? <video ref={video} playsInline muted style={{ width: "100%", borderRadius: 12, background: "#000", marginBottom: 12 }} />
              : <button className="btn-blue" style={{ width: "100%", padding: 12, marginBottom: 12 }} onClick={() => { setErr(""); setCam(true); }}>📷 Usar la cámara</button>}
            <div style={{ fontSize: 12, opacity: .7, marginBottom: 6 }}>O pega el enlace / usa un lector de códigos:</div>
            <input className="inp" autoFocus={!cam} placeholder="https://…/sello/…" value={txt} onChange={(e) => setTxt(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && entregar(txt)} style={{ width: "100%", boxSizing: "border-box", marginBottom: 10 }} />
            {err && <div style={{ color: "#ff6b6b", fontSize: 13, marginBottom: 10 }}>{err}</div>}
            <div style={{ display: "flex", gap: 8 }}>
              <button className="btn-ghost" style={{ flex: 1 }} onClick={() => { setAbierto(false); setCam(false); }}>Cancelar</button>
              <button className="btn-blue" style={{ flex: 1 }} onClick={() => entregar(txt)}>Continuar</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
