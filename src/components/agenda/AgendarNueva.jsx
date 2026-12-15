import React, { useEffect, useState } from "react";
import { C, S, cap, fechaLarga, h12, Pasos, Calendario } from "./ui.jsx";
import AseguraLugar, { guardarPendiente } from "./AseguraLugar.jsx";
import CierreCita from "./CierreCita.jsx";
import EsperaPublica from "./EsperaPublica.jsx";

// Flujo "Agendar mi cita": datos -> servicio (catálogo del sistema) -> día/hora (duración del servicio) -> reservar.
const ETAPAS = ["Tus datos", "Servicio", "Horario", "Asegura tu lugar"];
const pesos = (n) => (n > 0 ? "$" + Math.round(n).toLocaleString("en-US") : "");
const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

const esCombo = (g) => /^combo/i.test(g.categoria);
const esZona = (g) => /^l[aá]ser/i.test(g.categoria);
const nombreZona = (c) => c.replace(/^l[aá]ser\s+\w+\s*-\s*/i, ""); // "Láser Mujer - Rostro" -> "Rostro"

// `compra`: datos de una compra en la tienda en línea (ver leerCompra en AgendarPublico). Llena nombre y celular,
// arranca en "Servicio" y manda folio + firma al reservar para que la cita quede pagada.
export default function AgendarNueva({ api, slug, sucursal, info, compra, onVolver, setErr, setTitulo }) {
  const [paso, setPaso] = useState(compra ? "servicio" : "datos"); // datos | servicio | horarios | asegura | listo
  const [preparando, setPreparando] = useState(!!compra); // compra: buscando su servicio, se muestra "Preparando tu agenda…"
  const [nombre, setNombre] = useState(compra?.nombre || "");
  const [tel, setTel] = useState(compra?.tel || "");
  const [web, setWeb] = useState(""); // honeypot: las personas no lo ven ni lo llenan
  const [grupos, setGrupos] = useState(null);
  const [q, setQ] = useState("");
  const [abierta, setAbierta] = useState("");
  const [sv, setSv] = useState(null);
  const [dias, setDias] = useState({});
  const [esp, setEsp] = useState({}); // horarios especiales: hasta 15 min antes de abrir o después del cierre (requieren aprobación)
  const [horarios, setHorarios] = useState({}); // [abre, cierra] de los días que tienen horarios especiales
  const [dia, setDia] = useState("");
  const [mes, setMes] = useState("");
  const [hora, setHora] = useState("");
  const [cargando, setCargando] = useState(false);
  const [listo, setListo] = useState(null);

  const correr = async (fn) => { setErr(""); setCargando(true); try { await fn(); } catch (e) { setErr(e.message); } setCargando(false); };

  useEffect(() => { setTitulo?.(paso === "asegura" ? "asegura" : ""); }, [paso]); // eslint-disable-line

  useEffect(() => {
    if (paso !== "servicio" || grupos) return;
    correr(async () => {
      const j = await api("servicios"); setGrupos(j.grupos); setAbierta(j.grupos.find((g) => esCombo(g))?.categoria || "zonas");
      // Compra en línea: si la zona comprada aparece en el catálogo, se busca de una vez. Se compara palabra por
      // palabra porque los nombres no siempre van en el mismo orden ("Bikini Sexy" en la tienda, "Sexy Bikini Mujer" aquí).
      const zonasIndividuales = j.grupos.filter((g) => !esCombo(g)).flatMap((g) => g.items);
      const buscar = (texto) => {
        const palabras = norm(String(texto || "").replace(/\([^)]*\)/g, "").split(",")[0]).split(/\s+/).filter(Boolean);
        return palabras.length ? zonasIndividuales.find((i) => palabras.every((w) => norm(i.nombre).split(/\s+/).includes(w))) : null;
      };
      const item = buscar(compra?.zonas);
      const regaloItem = buscar(compra?.regalo); // la zona de regalo se hace en la misma cita
      try {
        if (item) {
          setQ(norm(item.nombre.replace(/\s*\(.*\)\s*$/, "")));
          await cargarHorarios(item, regaloItem && regaloItem.id !== item.id ? [regaloItem] : []); // ya lo pagó: directo a día y hora
        }
      } finally {
        setPreparando(false); // si no se encontró (o falló), la clienta elige su servicio en la lista
      }
    }).finally(() => setPreparando(false));
  }, [paso]); // eslint-disable-line

  const continuar = (ev) => {
    ev.preventDefault();
    if (nombre.trim().split(/\s+/).length < 2) return setErr("Escribe tu nombre y apellido.");
    if (tel.replace(/\D/g, "").length < 10) return setErr("Escribe tu celular a 10 dígitos.");
    setErr(""); setPaso("servicio");
  };
  const [extras, setExtras] = useState([]); // compra en línea: zona de regalo en la misma cita
  const cargarHorarios = async (s, conExtras = []) => {
    setExtras(conExtras);
    const j = await api("disponibilidad_nueva", { servicioId: s.id, extraIds: conExtras.map((e) => e.id) });
    const fechas = Object.keys(j.dias);
    // Si no hay ningún espacio no es un error sin salida: la clienta ve la lista de espera en el paso de horarios.
    const especiales = j.especiales || {};
    const todas = [...new Set([...fechas, ...Object.keys(especiales)])].sort(); // un día con solo horarios especiales también se puede elegir
    setSv({ ...s, duracionMin: j.duracionMin }); setDias(j.dias); setEsp(especiales); setHorarios(j.horarios || {}); setDia(todas[0] || ""); setMes(todas[0] ? todas[0].slice(0, 7) : ""); setHora(""); setPaso("horarios");
  };
  const elegir = (s) => correr(() => cargarHorarios(s, compra ? extras : []));
  const reservar = () => correr(async () => {
    const deCompra = compra
      ? { folio: compra.folio, vence: compra.vence, firma: compra.firma, zonas: compra.zonas, regalo: compra.regalo, total: compra.total, pago: compra.pago }
      : {};
    const j = await api("agendar", { nombre, telefono: tel, servicioId: sv.id, extraIds: extras.map((e) => e.id), fecha: dia, hora, web, ...deCompra });
    setListo(j);
    // La valoración no lleva anticipo, y una compra de la tienda en línea ya está pagada.
    if (j.anticipo && j.reservaId && !compra) { guardarPendiente({ slug, reservaId: j.reservaId, telefono: tel }); setPaso("asegura"); }
    else setPaso("listo");
  });

  const diasCal = { ...Object.fromEntries(Object.keys(esp).map((f) => [f, []])), ...dias }; // [] cuenta como día elegible
  const hayDias = Object.keys(diasCal).length > 0;
  const esEsp = !!hora && (esp[dia] || []).includes(hora);
  const valoracion = grupos?.flatMap((g) => g.items).find((i) => i.id === "valoracion");
  const catalogo = (grupos || []).filter((g) => g.categoria !== "Empieza aquí");
  const busca = norm(q).trim();
  const resultados = busca ? catalogo.map((g) => ({ ...g, items: g.items.filter((i) => norm(i.nombre).includes(busca) || norm(g.categoria).includes(busca)) })).filter((g) => g.items.length) : catalogo;

  // Aviso de una compra en la tienda en línea (ver leerCompra en AgendarPublico).
  const avisoCompra = (pide) => compra && (
    <div style={{ ...S.pildora, marginBottom: 12 }}>
      🛍️ <b>¡Gracias por tu compra{compra.nombre ? `, ${compra.nombre.split(" ")[0]}` : ""}!</b> Ya pagaste {compra.zonas}
      {compra.regalo ? ` + ${compra.regalo} de regalo` : ""}{compra.folio ? ` (folio ${compra.folio})` : ""}. {pide}{compra.firma ? ": no tienes que pagar anticipo" : ""}.
    </div>
  );

  const fila = (i) => (
    <button key={i.id} disabled={cargando} onClick={() => elegir(i)}
      style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, width: "100%", textAlign: "left", background: C.menta, border: "none", borderRadius: 14, padding: "12px 14px", marginBottom: 8, cursor: "pointer", fontFamily: "inherit", color: C.verde }}>
      <span>
        <span style={{ display: "block", fontWeight: 600, fontSize: 14, lineHeight: 1.3 }}>{i.nombre}</span>
        {i.incluye && <span style={{ display: "block", fontSize: 12, fontWeight: 500, color: C.suave, marginTop: 3, lineHeight: 1.35 }}>Incluye: {i.incluye}</span>}
      </span>
      <span style={{ fontSize: 12, color: C.suave, textAlign: "right", flex: "0 0 auto" }}>
        {pesos(i.precio) && <b style={{ display: "block", color: C.verde, fontSize: 14 }}>{pesos(i.precio)}</b>}{i.duracionMin} min
      </span>
    </button>
  );

  const desplegable = (clave, titulo, contenido) => {
    const abiertaG = !!busca || abierta === clave;
    return (
      <div key={clave} style={{ marginBottom: 8 }}>
        <button onClick={() => setAbierta(abiertaG && !busca ? "" : clave)}
          style={{ display: "flex", justifyContent: "space-between", width: "100%", background: abiertaG ? C.verde : C.verdeMedio, color: "#fff", border: "none", borderRadius: 14, padding: "12px 14px", fontWeight: 700, fontSize: 14, cursor: "pointer", fontFamily: "inherit", marginBottom: abiertaG ? 8 : 0, textAlign: "left" }}>
          <span>{titulo}</span><span>{abiertaG ? "–" : "+"}</span>
        </button>
        {abiertaG && contenido}
      </div>
    );
  };

  return (
    <>
      {paso !== "listo" && <Pasos n={paso === "datos" ? 1 : paso === "servicio" ? 2 : paso === "horarios" ? 3 : 4} etapas={sv?.id === "valoracion" || compra ? ETAPAS.slice(0, 3) : ETAPAS} />}

      {paso === "datos" && (
        <>
          <form style={S.tarjeta} onSubmit={continuar}>
            <label style={S.etiqueta}>Tu nombre completo</label>
            <input style={S.input} value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Nombre y apellido" autoComplete="name" required />
            <label style={S.etiqueta}>Tu celular (10 dígitos)</label>
            <input style={S.input} value={tel} onChange={(e) => setTel(e.target.value)} placeholder="5512345678" inputMode="tel" autoComplete="tel" required />
            <input value={web} onChange={(e) => setWeb(e.target.value)} tabIndex={-1} autoComplete="off" aria-hidden="true" style={{ position: "absolute", left: -9999, width: 1, height: 1, opacity: 0 }} />
            <div style={{ fontSize: 12, color: C.suave, margin: "-4px 4px 14px" }}>Usaremos tu celular para confirmar tu cita por WhatsApp.</div>
            <button style={S.boton(true)}>Continuar</button>
          </form>
          <button style={S.link} onClick={onVolver}>← Volver</button>
        </>
      )}

      {paso === "servicio" && preparando && (
        <>
          {avisoCompra("Elige el día y la hora de tu primera sesión")}
          <div style={{ ...S.tarjeta, textAlign: "center", color: C.suave, fontSize: 14 }}>Preparando tu agenda…</div>
        </>
      )}

      {paso === "servicio" && !preparando && (
        <>
          {avisoCompra("Elige el servicio de tu primera sesión, el día y la hora")}
          <div style={S.tarjeta}>
            <div style={{ fontWeight: 800, fontSize: 20, color: C.verde, marginBottom: 4 }}>Elige tu servicio</div>
            <div style={{ fontSize: 13, color: C.suave, marginBottom: 12 }}>Agendas tu 1ª sesión. La duración es la de cada sesión.</div>
            <input style={S.input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar: axilas, bikini, piernas…" />
            {!grupos && <div style={{ color: C.suave, fontSize: 14 }}>Cargando servicios…</div>}
            {grupos && !resultados.length && <div style={{ color: C.suave, fontSize: 14 }}>No encontramos ese servicio. Prueba con otra palabra.</div>}
            {resultados.filter(esCombo).map((g) => desplegable(g.categoria, g.categoria, g.items.map(fila)))}
            {resultados.some(esZona) && desplegable("zonas", "O si prefieres zonas individuales…", resultados.filter(esZona).map((g) => (
              <div key={g.categoria}>
                <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: C.suave, margin: "8px 4px" }}>{nombreZona(g.categoria)}</div>
                {g.items.map(fila)}
              </div>
            )))}
            {resultados.filter((g) => !esCombo(g) && !esZona(g)).map((g) => desplegable(g.categoria, g.categoria, g.items.map(fila)))}
          </div>
          {valoracion && (
            <button disabled={cargando} onClick={() => elegir(valoracion)}
              style={{ display: "flex", alignItems: "center", gap: 12, width: "100%", textAlign: "left", background: "rgba(255,255,255,.35)", border: "2px dashed #fff", borderRadius: 20, padding: "14px 16px", marginBottom: 6, cursor: "pointer", fontFamily: "inherit", color: C.enlace }}>
              <span style={{ fontSize: 26 }}>💬</span>
              <span>
                <span style={{ display: "block", fontWeight: 800, fontSize: 15 }}>¿No sabes qué necesitas?</span>
                <span style={{ display: "block", fontSize: 13, fontWeight: 500 }}>Agenda una valoración y te asesoramos · {valoracion.duracionMin} min</span>
              </span>
            </button>
          )}
          <button style={S.link} onClick={() => { setPaso("datos"); setErr(""); }}>← Volver</button>
        </>
      )}

      {paso === "horarios" && sv && (
        <>
          {avisoCompra("Elige el día y la hora de tu primera sesión")}
          <div style={S.pildora}>
            <span style={{ opacity: 0.85 }}>Tu servicio:</span> <b>{sv.nombre}{extras.map((e) => ` + ${e.nombre} (regalo)`).join("")}</b> · {sv.duracionMin} min{compra ? " · pagado en línea" : pesos(sv.precio) ? ` · ${pesos(sv.precio)}` : ""}
          </div>
          {!hayDias && (
          <div style={S.tarjeta}>
            <div style={{ fontWeight: 800, fontSize: 18, color: C.verde, marginBottom: 6 }}>Por ahora no hay horarios libres</div>
            <div style={{ fontSize: 14, lineHeight: 1.45, color: C.texto }}>Para este servicio no hay espacio en los próximos días. Anótate en la lista de espera y te avisamos en cuanto se abra un lugar.</div>
          </div>
          )}
          {/* Arriba del calendario para que se vea antes de elegir; siempre cerrado de entrada */}
          <EsperaPublica key={sv.id} api={api} nombre={nombre} tel={tel} servicio={sv} />
          {hayDias && (
          <div style={S.tarjeta}>
            <div style={{ fontWeight: 800, fontSize: 18, color: C.verde, marginBottom: 12 }}>Elige el día</div>
            <Calendario dias={diasCal} dia={dia} mes={mes} setMes={setMes} onPick={(d) => { setDia(d); setHora(""); }} />
            <div style={{ fontWeight: 800, fontSize: 18, color: C.verde, margin: "22px 0 4px" }}>Elige la hora</div>
            <div style={{ fontSize: 13, color: C.suave, marginBottom: 12 }}>{cap(fechaLarga(dia))}</div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 8 }}>
              {(dias[dia] || []).map((h) => <button key={h} style={S.hora(h === hora)} onClick={() => setHora(h)}>{h}</button>)}
            </div>
            {(esp[dia] || []).length > 0 && (
              <div style={{ marginTop: 16, border: `2px dashed ${C.rosa}`, borderRadius: 16, padding: 14 }}>
                <div style={{ fontWeight: 800, fontSize: 14, color: C.verde, marginBottom: 6 }}>⚠️ Horario especial</div>
                <div style={{ fontSize: 13, lineHeight: 1.45, color: C.texto, marginBottom: 12 }}>
                  Nuestra sucursal cierra a las <b>{h12((horarios[dia] || [])[1] || "19:00")}</b>, pero <b>podemos habilitar el horario especial por ti</b>. Estos horarios quedan <b>pendientes de aprobación</b> y te confirmaremos por WhatsApp.
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 8 }}>
                  {esp[dia].map((h) => <button key={h} style={{ ...S.hora(h === hora), borderStyle: "dashed", borderColor: h === hora ? C.verde : C.rosa }} onClick={() => setHora(h)}>⚠️ {h}</button>)}
                </div>
              </div>
            )}
          </div>
          )}
          {hayDias && (
          <button style={S.boton(!!hora && !cargando)} disabled={!hora || cargando} onClick={reservar}>
            {cargando ? "Reservando…" : hora ? `${esEsp ? "Reservar horario especial" : "Reservar"} ${cap(fechaLarga(dia))} · ${hora}` : "Elige una hora"}
          </button>
          )}
          <button style={S.link} onClick={() => { setPaso("servicio"); setErr(""); }}>← Cambiar servicio</button>
        </>
      )}

      {paso === "asegura" && listo && (
        <AseguraLugar api={api} sucursal={sucursal} info={info} d={{ ...listo, telefono: tel }} setErr={setErr} onSalir={onVolver} />
      )}

      {paso === "listo" && listo && (
        <>
        <div style={S.tarjeta}>
          <div style={{ display: "flex", gap: 14, alignItems: "center", marginBottom: 14 }}>
            <div style={{ background: C.verde, color: "#fff", borderRadius: "50%", width: 52, height: 52, display: "grid", placeItems: "center", fontSize: 28, flex: "0 0 auto" }}>✓</div>
            <div>
              <div style={{ fontWeight: 800, fontSize: 20, color: C.verde }}>{listo.hora} – {listo.horaFin}</div>
              <div style={{ fontSize: 14, color: C.suave }}>{cap(fechaLarga(listo.fecha))}</div>
              <div style={{ fontSize: 13, color: C.suave }}>{listo.servicio}</div>
            </div>
          </div>
          <div style={{ ...S.pildora, marginBottom: 10 }}>Tu cita en CIRE {sucursal} quedó reservada.</div>
          {listo.especial && <div style={{ ...S.pildora, background: C.rosa, marginBottom: 10 }}>⚠️ <b>Horario especial pendiente de aprobación.</b> Te confirmaremos por WhatsApp.</div>}
          <div style={{ fontSize: 13, color: C.suave, lineHeight: 1.5 }}>
            {listo.pagado || compra
              ? <>Tu primera sesión ya está pagada{compra?.folio ? ` (compra ${compra.folio})` : ""}: no tienes que dar anticipo. Te escribiremos por WhatsApp para confirmar tu cita.</>
              : <>Te escribiremos por WhatsApp para confirmar tu cita{listo.servicio === "Valoración" ? "" : " y coordinar tu anticipo"}.</>} Si necesitas cambiarla, entra de nuevo a este link y elige <b>Reagendar mi cita</b> (hasta {listo.reagendarHoras ?? 12} h antes).
          </div>
        </div>
        <CierreCita info={info || { nombre: sucursal }} fecha={listo.fecha} hora={listo.hora} horaFin={listo.horaFin} servicio={listo.servicio} especial={listo.especial} />
        </>
      )}
    </>
  );
}
