// Avisa a HighLevel (GHL) de una cita reservada en /agendar: contacto, etiquetas, sucursal, nota y tarjetas en "Cita Agendada".
// La cita vive en Google Calendar; GHL no la ve, así que sin esto la tarjeta se queda atrás en el embudo.
//
// Secretos: GHL_TOKEN (Private Integration de la sub-cuenta Cire Depilación; permisos de ver y editar contactos y oportunidades).
// Sin GHL_TOKEN no se manda nada. Un error aquí nunca afecta la reserva.

const API = "https://services.leadconnectorhq.com";
const LOCATION = "653IFf8th0nUwFfwg4Qf"; // sub-cuenta Cire Depilación
const CAMPO = { sucursal: "dXpnalT6BC7DiRKAmd8J", servicio: "vDu1E3sdBrA10HralvVx" };
const VENTAS = { pipeline: "Tb0nE1OGv4101tIduGtM", citaAgendada: "16a4ca81-1fe5-4ef9-87e3-f53b855535d5" };
const GENERAL = "SINy9DAWBsqDieQEomP6";
const WF_SIN_CONTESTAR = "3fadd192-55e1-4e82-9b54-b5c1430e540d"; // "Ventas- Sin Contestar y Perdido."

// slug de agenda_sucursales -> opción del campo Sucursal, etiqueta y etapa del embudo General
const SUCURSALES: Record<string, { nombre: string; tag: string; etapa: string }> = {
  valle: { nombre: "Del Valle", tag: "del_valle", etapa: "58771170-1726-4287-9a04-1e190405940a" },
  coapa: { nombre: "Coapa", tag: "coapa", etapa: "020238d2-b3f8-4718-bc28-924e5b7308e7" },
  polanco: { nombre: "Polanco", tag: "polanco", etapa: "3e110eb2-bfd8-4fae-b5b3-874335bf5a79" },
  oriente: { nombre: "Oriente", tag: "oriente", etapa: "afe1bf9d-841b-4e73-9c48-d83cd3dcaf53" },
  metepec: { nombre: "Metepec", tag: "metepec", etapa: "2bd36bd9-b827-4871-baf3-c921fc9d3251" },
};

export type CitaGhl = { slug: string; nombre: string; tel: string; servicio: string; laser: boolean; cuando: string; estatus: string };
type Contacto = { id: string; tags?: string[]; customFields?: { id: string; value?: unknown }[] };
type Oportunidad = { id: string; pipelineId: string; pipelineStageId: string; status: string; contactId: string };

async function ghl(token: string, method: string, path: string, body?: unknown, intento = 0): Promise<Record<string, unknown>> {
  const r = await fetch(API + path, {
    method,
    headers: { Authorization: `Bearer ${token}`, Version: "v3", Accept: "application/json", "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  if (r.status === 429 && intento < 2) { // límite de velocidad: la petición no se procesó, es seguro repetirla
    await r.body?.cancel();
    await new Promise((ok) => setTimeout(ok, 1500 * (intento + 1)));
    return ghl(token, method, path, body, intento + 1);
  }
  const t = await r.text();
  if (!r.ok) throw new Error(`GHL ${method} ${path.split("?")[0]} ${r.status}: ${t.slice(0, 200)}`);
  return t ? JSON.parse(t) : {};
}

/** WhatsApp guarda los celulares de México como +521…; los formularios como +52…. Hay que buscar los dos. */
async function buscarContacto(token: string, tel: string): Promise<Contacto | null> {
  for (const numero of [`+521${tel}`, `+52${tel}`]) {
    const j = await ghl(token, "GET", `/contacts/search/duplicate?${new URLSearchParams({ locationId: LOCATION, number: numero })}`);
    if (j.contact) return j.contact as Contacto;
  }
  return null;
}

async function ponerTarjeta(token: string, tarjetas: Oportunidad[], contactId: string, nombre: string, pipelineId: string, pipelineStageId: string) {
  // Ganadas no se tocan: una cita nueva después de una venta es otra tarjeta. Las perdidas se reabren.
  const mias = tarjetas.filter((o) => o.pipelineId === pipelineId && o.contactId === contactId && o.status !== "won");
  const o = mias.find((x) => x.status === "open") ?? mias[0];
  if (!o) await ghl(token, "POST", "/opportunities/", { locationId: LOCATION, pipelineId, pipelineStageId, contactId, name: nombre, status: "open" });
  else if (o.pipelineStageId !== pipelineStageId || o.status !== "open") await ghl(token, "PUT", `/opportunities/${o.id}`, { pipelineId, pipelineStageId, status: "open" });
}

export async function citaEnGhl(token: string, c: CitaGhl): Promise<void> {
  const suc = SUCURSALES[c.slug];
  if (!suc) throw new Error(`GHL: sucursal sin configurar: ${c.slug}`);

  const contacto = (await buscarContacto(token, c.tel)) ??
    ((await ghl(token, "POST", "/contacts/", { locationId: LOCATION, name: c.nombre, phone: `+52${c.tel}`, country: "MX", source: "Agenda en línea" })).contact as Contacto);
  const id = contacto.id;

  // Cada paso va por separado: si uno falla, los demás se intentan y al final se reportan todos los errores.
  const errores: string[] = [];
  const paso = async (fn: () => Promise<unknown>) => { try { await fn(); } catch (e) { errores.push(String((e as Error).message ?? e)); } };

  // 1) Etiquetas primero: cita_agendada evita que "Ventas - Respondió" la regrese a Interesado.
  await paso(() => ghl(token, "POST", `/contacts/${id}/tags`, { tags: ["cita_agendada", "con_sucursal", suc.tag] }));
  const sobran = ["sin_contestar", ...Object.values(SUCURSALES).map((s) => s.tag).filter((t) => t !== suc.tag)].filter((t) => contacto.tags?.includes(t));
  if (sobran.length) await paso(() => ghl(token, "DELETE", `/contacts/${id}/tags`, { tags: sobran }));

  // 2) Tarjetas ANTES del campo Sucursal: ese campo dispara "Ventas - Sucursal confirmada" (etapa Nuevo),
  //    que no puede regresar una tarjeta que ya está en Cita Agendada.
  await paso(async () => {
    const q = new URLSearchParams({ locationId: LOCATION, contactId: id, status: "all", limit: "100" });
    const tarjetas = ((await ghl(token, "GET", `/opportunities/search?${q}`)).opportunities ?? []) as Oportunidad[];
    await paso(() => ponerTarjeta(token, tarjetas, id, c.nombre, VENTAS.pipeline, VENTAS.citaAgendada));
    await paso(() => ponerTarjeta(token, tarjetas, id, c.nombre, GENERAL, suc.etapa));
  });

  // 3) Campos: la sucursal es la de la cita; el servicio solo se llena si está vacío.
  const valor = (campo: string) => contacto.customFields?.find((f) => f.id === campo)?.value;
  const campos: { id: string; fieldValue: string }[] = [];
  if (valor(CAMPO.sucursal) !== suc.nombre) campos.push({ id: CAMPO.sucursal, fieldValue: suc.nombre });
  if (c.laser && !valor(CAMPO.servicio)) campos.push({ id: CAMPO.servicio, fieldValue: "Láser" });
  if (campos.length) await paso(() => ghl(token, "PUT", `/contacts/${id}`, { customFields: campos }));

  // 4) Nota para quien atiende el chat.
  await paso(() => ghl(token, "POST", `/contacts/${id}/notes`, {
    body: `📅 Cita agendada en línea\nSucursal: ${suc.nombre}\nA nombre de: ${c.nombre}\nServicio: ${c.servicio}\nCuándo: ${c.cuando}\n${c.estatus}`,
  }));

  // 5) Sacarla del seguimiento de "Sin Contestar y Perdido". Si no estaba inscrita, GHL puede contestar 4xx y no importa.
  await ghl(token, "DELETE", `/contacts/${id}/workflow/${WF_SIN_CONTESTAR}`, {}).catch((e) => {
    if (!/ 4\d\d: /.test(String(e.message)) || / (401|403|429): /.test(String(e.message))) errores.push(String(e.message));
  });

  if (errores.length) throw new Error(errores.join(" | "));
}
