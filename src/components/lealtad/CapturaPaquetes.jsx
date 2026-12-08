import React from "react";

// Captura de wallet al terminar la sesión (Coapa): recepción anota, con la clienta enfrente, qué paquete se hace, de cuántas
// sesiones y cuál sesión fue hoy. La ficha sale vacía; en la siguiente visita se precarga con la sesión siguiente.
export const CATALOGO = [
  ["Cuerpo completo", 8], ["Axilas", 8], ["Brazilian", 8], ["French bikini", 8], ["Sexy bikini", 8], ["Bikini", 8], ["Combo bikini", 8], ["Combo axilas", 8], ["Combo sexy", 8],
  ["Combo piernas", 8], ["Piernas completas", 8], ["Brazos", 8], ["Rostro completo", 8], ["Medio rostro", 8], ["Bigote", 8], ["Mentón", 8],
  ["Facial", null], ["Moldeo", null], ["Despigmentante", null], ["Hifu", null], ["Hifu facial", null], ["Cire body", null],
];
export const TOTALES = [1, 2, 4, 6, 8, 10, 12, 16];
const OTRO = "__otro";

// Filas iniciales: lo ya capturado que sigue en curso (sesión + 1) o una fila vacía
export function filasIniciales(capturados = []) {
  const f = capturados.filter((x) => x.total == null || x.sesion_n < x.total).map((x) => ({ nombre: x.paquete, otro: !CATALOGO.some(([n]) => n === x.paquete) && !/^combo/i.test(x.paquete), total: x.total, sesion: x.sesion_n + 1 }));
  return f.length ? f : [{ nombre: "", otro: false, total: 8, sesion: 1 }];
}
// null = todo bien; texto = qué falta
export function errorFilas(filas) {
  for (const f of filas) {
    if (!f.nombre.trim()) return "Elige el paquete.";
    if (!f.sesion || f.sesion < 1) return `Indica qué sesión fue hoy de ${f.nombre}.`;
    if (f.total && f.sesion > f.total) return `${f.nombre}: la sesión ${f.sesion} no cabe en un paquete de ${f.total}.`;
  }
  return null;
}

export default function CapturaPaquetes({ filas, setFilas, deshabilitado, combos = [] }) {
  // Los combos salen del catálogo del POS (con su variante de bikini); los demás paquetes, de la lista fija
  const opciones = [...CATALOGO.filter(([n]) => !/^combo/i.test(n)).map(([n, t]) => [n, t]), ...combos.map((c) => [c.nombre, 8])];
  const set = (i, c) => setFilas(filas.map((f, j) => (j === i ? { ...f, ...c } : f)));
  const lbl = { fontSize: 11, opacity: .65, marginBottom: 2 };
  return (
    <div style={{ margin: "10px 0" }}>
      <div style={{ fontWeight: 700, marginBottom: 6 }}>Paquete que se hace hoy</div>
      {filas.map((f, i) => (
        <div key={i} style={{ padding: 10, marginBottom: 8, borderRadius: 10, background: "rgba(128,128,128,.12)" }}>
          <div style={lbl}>Paquete</div>
          <select className="inp" disabled={deshabilitado} value={f.otro ? OTRO : f.nombre}
            onChange={(e) => { const v = e.target.value; if (v === OTRO) return set(i, { otro: true, nombre: "" }); const cat = opciones.find(([n]) => n === v); set(i, { otro: false, nombre: v, ...(cat ? { total: cat[1] } : {}) }); }}>
            <option value="">Elegir…</option>
            {opciones.map(([n]) => <option key={n} value={n}>{n}</option>)}
            <option value={OTRO}>Otro…</option>
          </select>
          {f.otro && <input className="inp" disabled={deshabilitado} style={{ marginTop: 6 }} placeholder="Nombre del paquete" value={f.nombre} onChange={(e) => set(i, { nombre: e.target.value })} />}
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            <div style={{ flex: 1 }}>
              <div style={lbl}>Total de sesiones</div>
              <select className="inp" disabled={deshabilitado} value={f.total ?? ""} onChange={(e) => set(i, { total: e.target.value === "" ? null : Number(e.target.value) })}>
                <option value="">Sin total</option>
                {TOTALES.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
            <div style={{ flex: 1 }}>
              <div style={lbl}>Sesión de hoy</div>
              <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <button className="btn-ghost" disabled={deshabilitado || f.sesion <= 1} style={{ padding: "6px 12px" }} onClick={() => set(i, { sesion: f.sesion - 1 })}>−</button>
                <b style={{ minWidth: 28, textAlign: "center", fontSize: 18 }}>{f.sesion}</b>
                <button className="btn-ghost" disabled={deshabilitado || (f.total && f.sesion >= f.total)} style={{ padding: "6px 12px" }} onClick={() => set(i, { sesion: f.sesion + 1 })}>+</button>
              </div>
            </div>
          </div>
          {filas.length > 1 && <button className="btn-ghost" disabled={deshabilitado} style={{ fontSize: 12, marginTop: 8 }} onClick={() => setFilas(filas.filter((_, j) => j !== i))}>Quitar este paquete</button>}
        </div>
      ))}
      {filas.length < 4 && <button className="btn-ghost" disabled={deshabilitado} style={{ fontSize: 12 }} onClick={() => setFilas([...filas, { nombre: "", otro: false, total: 8, sesion: 1 }])}>+ Otro paquete hoy</button>}
    </div>
  );
}
