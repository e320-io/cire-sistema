# Pestaña Clientas: lista, mapa, zonas y ventas ligadas

Pestaña **🗺 Clientas** del dashboard (dueñas, socias y admin). Código en `src/components/clientas/` (contenedor: `ClientasTab.jsx`).

| Sub-pestaña | Qué responde |
|---|---|
| 📊 Resumen | Cuántas clientas hay, cuántas con paquete activo / sin próxima cita / con domicilio, cobertura por sucursal y calidad de los datos |
| 🗺 Mapa | De dónde vienen las clientas (calor o puntos), top de zonas, cercanía a la sucursal |
| 👥 Clientas | Lista con filtros rápidos (sin próxima cita, por terminar, **posible upsell**, sin compra ligada…) y ficha lateral con la vista previa de su tarjeta |
| 📍 Zonas | Clientas, paquetes activos, compras ligadas y ticket promedio por colonia o alcaldía |
| 🔗 Sin ligar | Ventas de Zettle que ninguna cita/evento reclama, y citas de cobro sin número de recibo |

## De dónde salen los datos
- **Clientas = Google Calendar.** `sync-tarjetas` lee los calendarios y llena `tarj_clientas` / `tarj_paquetes`. La vista `clientas_calendario` (migración 063) une eso con el domicilio y las compras, empatando por celular dentro de la misma sucursal.
- **La vista no expone el `token`** de la tarjeta (las tablas `tarj_*` están aisladas con RLS). Por eso la ficha **arma su propia vista previa** de la tarjeta (`TarjetaPreview.jsx`) en lugar de incrustar la real. Si cambia el diseño de la tarjeta real, hay que actualizar ese componente.
- **Domicilio:** columnas nuevas en `clientas` (migración 059). Hoy solo Polanco tiene domicilios (CSV de directorio). Cada punto lleva `geo_precision` (`calle` / `colonia` / `alcaldia` / `sin_ubicar`) y `geo_fuente`.

## Ventas ligadas por número de recibo de Zettle
Zettle no trae datos de la clienta, así que **no se liga por celular**. Se liga por el **número de recibo** ("#4130") que recepción anota en la cita o en la descripción del evento de Calendar.
- `zettle_recibos` (061): compras de Zettle (`sync-zettle?raw=true`, solo lectura). Se carga con `node scripts/cargar-zettle-recibos.mjs --aplicar`.
- `tarj_recibos` (062): números de recibo leídos de las descripciones del Calendar por la función **`recibos-calendario`** (solo lectura, scope `calendar.readonly`; no modifica eventos).
- Ambas tablas están aisladas (RLS sin políticas). El navegador solo ve totales por clienta a través de las vistas (063, 064).
- **No guardar el número de Zettle en `tickets.ticket_num`.** `App.nextTicketNum()` toma el mayor `ticket_num` de la tabla para numerar los tickets del POS; los números de Zettle (miles) lo desordenarían.
- La API de Zettle solo permite consultar **los últimos 3 años** (ventana móvil). Lo anterior no se puede recuperar.
- El cron de Zettle hacia `tickets` está apagado desde el 3-jul-2026; esas ventas sí están en `zettle_recibos`.

- **Una clienta puede tener dos recibos** (anticipo y liquidación). Se usan **todos** los números de cada cita (`#2978, #3002`), de cada ticket del POS (`#1750 y 1751`, `#6920/6936`) y de cada evento del Calendar. Un recibo cuenta como ligado si lo menciona una cita, un evento o un ticket del POS (misma cuenta o sucursal) con fecha a ≤180 días (la liquidación suele ser semanas después de la primera sesión).
- **Cómo se empata la clienta del calendario con su ficha** (`clientas_calendario.ficha_via`): (1) mismo celular en la misma sucursal (`celular`); (2) mismo celular en **otra** sucursal (`otra_sucursal`; si hay varias fichas, la de la sucursal con su última cita; **la ficha nunca se mueve de sucursal**, porque sus paquetes, tickets y citas llevan esa sucursal); (3) mismo **nombre completo** (dos palabras) en la misma sucursal, solo si es único (`nombre`; la ficha lo avisa para verificar). Sin celular en el calendario solo aplica (3).
- **Fichas creadas desde el calendario** (`scripts/crear-fichas-calendario.mjs <Sucursal> [--aplicar]`, migración 067): las clientas del calendario que no tienen ninguna ficha se crean en `clientas` con `ficha_origen = 'calendario'`, solo si tienen celular de 10 dígitos, nombre completo, al menos un paquete, **ninguna ficha con ese celular en ninguna sucursal** y ninguna homónima en la sucursal. La ficha se fecha con su primera sesión (sin pasar de hoy) para no inundar el inicio de la lista del POS. Repetible y reversible (`delete from clientas where ficha_origen = 'calendario' ...` mientras no tengan paquetes, citas ni tickets ligados). Piloto 3-dic-2026: Polanco, 48 fichas.
- **Formatos del número en el calendario:** `#4130`, `recibo 4130`, `ticket 4130`, `folio 4130` y el de **Coapa: `T:4130`** (también `t:4130` o `T.4130`). Un evento puede traer dos (anticipo y liquidación: `T:3932 T:4004`).
- **Dónde está el hueco (dic-2026).** Primeras sesiones de 2026 cuyo evento trae número: Valle 77%, Metepec 75%, Polanco 73%, Oriente 60%, **Coapa 53%**. De los recibos de 2026 sin ligar (655, ≈$1.32 millones), **528 son de Coapa**. Se buscó el número en todo el calendario (título, descripción, ubicación, invitados, eventos cancelados, con y sin prefijo, ventana de ±180 días), en `citas` (ticket, anticipo, notas) y en los tickets del POS: lo que queda no aparece en ningún lado. En Coapa el concepto de Zettle suele llevar el **nombre de la clienta**; ligar por nombre solo rescataría ~20% de esos recibos.

- **"Paquete sin ticket" (por paquete, no por clienta).** Cada paquete activo de láser (no mantenimiento ni regalo) lleva una marca `ticket` en `clientas_calendario.paquetes`: se enciende si hay un recibo de Zettle en el evento de alguna de sus sesiones **o** si el concepto de algún recibo ligado a la clienta menciona su servicio, **o** hay un ticket del POS de la clienta que lo menciona o se registró a ≤45 días de la primera sesión del paquete (así el ticket de un paquete nuevo anotado en la sesión 4 de otro paquete no lo deja "sin ticket"). Es una **heurística para revisar**: no asigna recibos a paquetes, solo avisa dónde conviene mirar. Se ve como filtro **Paquete sin ticket** (junto a **Sin teléfono** y **Sin ficha en el sistema**, que listan las clientas del calendario sin celular o sin ficha en el POS), como etiqueta "⚠ sin ticket" en cada paquete de la lista y de la tarjeta, y como fila de calidad en el Resumen.
- **Recibos en la ficha:** la vista `clientas_calendario_recibos` lista cada recibo ligado a la clienta (fecha, número, concepto, monto; los tickets del POS aparecen como "POS") para compararlos con sus paquetes.

## Cron y secretos (producción)
Cinco cron de pg_cron, uno por sucursal, **después** de `sync-tarjetas` (11:00–11:20 UTC):

| Cron | Horario (UTC) |
|---|---|
| `recibos-calendario-polanco` | 11:40 |
| `recibos-calendario-valle` | 11:42 |
| `recibos-calendario-coapa` | 11:44 |
| `recibos-calendario-metepec` | 11:46 |
| `recibos-calendario-oriente` | 11:48 |

Cada uno llama a `.../functions/v1/recibos-calendario?suc=<Sucursal>` con el header `x-key: <RECIBOS_KEY>` (mismo patrón que los cron de `sync-tarjetas`; la clave va dentro del comando del cron, **no en el repositorio**).
- Secreto: `RECIBOS_KEY` (`supabase secrets set RECIBOS_KEY=<valor>`). Usa además `GOOGLE_SERVICE_ACCOUNT_JSON`, que ya existe.
- Para recrear un cron: `select cron.schedule('recibos-calendario-<suc>', '<min> 11 * * *', $$select net.http_post(url := '…/recibos-calendario?suc=<Sucursal>', headers := '{"Content-Type":"application/json","Authorization":"Bearer <anon key>","x-key":"<RECIBOS_KEY>"}'::jsonb, body := '{}'::jsonb, timeout_milliseconds := 90000);$$);`
- Llamada manual con `?dry=1` calcula cifras sin escribir nada.
- Modos de solo lectura para auditar: `?buscar=4824,4809` (dónde aparece cada número en título o descripción, en cualquier formato), `?amplia=1` (busca los recibos que siguen sin ligar en todo el evento, incluidos cancelados) y `?calendarios=1` (nombres de los calendarios a los que tiene acceso la cuenta).

## Orden de las migraciones
`059` domicilio → `060` resumen → `061` zettle_recibos → `062` tarj_recibos → `063` vista del calendario → `064` sin ligar. Requieren las tablas `tarj_*` (051 en adelante) y `tarjetas_lealtad` (048). Son idempotentes (`if not exists` / `create or replace`).

## Scripts (`scripts/`)
1. `geocodificar-clientas.mjs "<csv>" <sucursal>` → geocodifica un CSV de directorio (Nominatim, gratis) y escribe `scripts/data/<sucursal>_geo.json`.
2. `importar-clientas-geo.mjs <sucursal> [--aplicar]` → empata por celular (o nombre único) y completa/crea fichas. Simula si no se pasa `--aplicar`.
3. `reintentar-ubicar.mjs [--aplicar]` → segundo intento con Photon para las `sin_ubicar` con texto.
4. `importar-direcciones-gemini.mjs [--aplicar]` → importa direcciones reescritas por un LLM (`scripts/data/gemini_lote_*.json`). El modelo **no** entrega coordenadas: el punto lo calcula OpenStreetMap y pasa validaciones (calle parecida, zona coincidente, ≤50 km de la sucursal).
5. `cargar-zettle-recibos.mjs [--aplicar]` → carga `scripts/data/zettle_raw.json` en `zettle_recibos`.

`scripts/data/` y `.cache/` están en `.gitignore` (contienen domicilios, datos personales).

Qué escribe cada uno: `importar-clientas-geo.mjs` completa datos vacíos (email, sexo, fecha de ingreso…) y **reescribe el domicilio y el punto** de la clienta que empata; nunca cambia nombre ni teléfono. `reintentar-ubicar.mjs` e `importar-direcciones-gemini.mjs` solo actualizan filas que siguen `sin_ubicar` y **nunca pisan** una ubicación existente.

## Decisiones y límites
- Mapa base: Esri gris (CARTO ya exige API key).
- A fecha de dic-2026 quedaron **172 clientas de Polanco sin ubicar** (84 sin texto de dirección y 88 con texto irrecuperable). Se decidió dejarlas así.
- Siguiente paso pendiente: pedir **CP o colonia** en la tarjeta de lealtad o en `/agendar`; hoy solo Polanco tiene domicilios.

## Completar lo que falta desde la lista (captura)
En la pestaña Clientas, los filtros **Sin teléfono**, **Paquete sin ticket** y **Sin domicilio** (y Sin ficha) muestran la columna «Completar aquí» con campos en la misma fila. Al guardar, la lista se recarga y la fila sale sola cuando ya no le falta nada. Solo lo ve quien entra al dashboard (la recepción del POS no ve la pestaña).
- **Celular** → tabla `clientas_ajustes` (el Calendar no se modifica). Se sugiere el de su ficha si existe.
- **Ticket** → tabla `clientas_recibos_manuales` (por clienta y paquete, hasta 4 recibos). Se valida contra `zettle_recibos_consulta` en la cuenta de Zettle de su sucursal y que el recibo esté a ≤180 días de la primera sesión. Se sugieren los 6 recibos sin ligar más cercanos. Las vistas `clientas_calendario`, `zettle_sin_cita` y `clientas_calendario_recibos` lo toman como una evidencia más.
- **Domicilio** → su ficha en `clientas` (`geo_fuente='equipo'`, `domicilio_capturado_por/en`); se ubica en el mapa al guardar. Si no tiene ficha se crea (`ficha_origen='dashboard'`, requiere celular).
- Código: `src/lib/captura.js`, `src/lib/domicilio.js`, `src/components/clientas/CompletarCampos.jsx`. Migraciones 063 (tablas y vistas), 064, 068.

## Clientas antiguas ("Todas") y Metepec
- **Interruptor arriba de la pestaña:** «Activas (calendario)» = solo las clientas que están en el Google Calendar; «Todas (con antiguas)» suma las fichas del POS que ya no están en el calendario, **una por persona** (vista `clientas_historicas`, migración 069; la clave de persona es el celular). Resumen, mapa, zonas y lista usan el mismo conjunto. Lo que depende del calendario (paquetes, citas, tarjeta, teléfono del calendario) se cuenta solo con las del calendario; el domicilio se cuenta con todas. Las antiguas salen sin paquetes ni sellos y con el estado «Antigua».
- **Tarjeta «Sin domicilio»** ya no se repite con «Direcciones por corregir»: es una sola fila que dice cuántas no tienen dirección escrita y cuántas la tienen pero el mapa no la ubicó.
- **Base de Metepec** (`CLIENTES METEPEC - Hoja 1.csv`): `scripts/importar-metepec.mjs` completa correo, fecha de nacimiento, domicilio escrito, cómo nos conoció y fecha de ingreso **solo en campos vacíos**, empatando por celular y nombre parecido y escribiendo en UNA ficha por persona (la que usa el dashboard o la más antigua; Metepec tiene una ficha por visita). Celulares repetidos en el CSV se fusionan si las filas parecen la misma persona.
- **Ubicar domicilios de Metepec** (en este orden): `ubicar-metepec.mjs` (Nominatim), `importar-direcciones-gemini.mjs --metepec` (lotes `metepec_gemini_N.json` + `metepec_n_estable.json`), `ubicar-por-zona.mjs --metepec` (punto de colonia/pueblo, aproximado), `ubicar-metepec-photon.mjs` (Photon, tolera faltas). Todos simulan por defecto, solo escriben con `--aplicar` y solo en filas `sin_ubicar`; `--excluir` descarta casos dudosos. Cada uno deja su `geo_fuente` (`metepec_csv`, `metepec_photon`, `metepec_gemini_zona`…) para poder deshacerlo.
- Google Maps Geocoding no se usó (pide cobro por adelantado). Nominatim necesita `User-Agent` cuando se llama desde Node.

## Valle y ubicación por colonia
- **Base de Valle** (`CLIENTES DEL VALLE - BD DEL VALLE.csv`): `scripts/importar-sucursal.mjs "<csv>" --sucursal=Valle [--aplicar]` (es `importar-metepec.mjs` generalizado; acepta cualquier sucursal). Mismas reglas: solo campos vacíos, empate por celular + nombre parecido, una ficha por persona.
- **Ubicar domicilios** (cada uno simula por defecto, `--aplicar` escribe solo en filas `sin_ubicar`, `--excluir` descarta casos dudosos, deja su `geo_fuente` para deshacer): `ubicar-photon.mjs --sucursal=X [--max-km=25 --con-numero]` (Photon, tolera faltas), `ubicar-nominatim.mjs --sucursal=X`, `ubicar-colonia.mjs --sucursal=X` (punto de colonia/alcaldía usando un catálogo de OpenStreetMap descargado con Overpass: `scripts/data/osm_colonias_cdmx.json`; solo cuando el texto menciona la colonia; aproximado).
- En una ciudad grande muchas calles se repiten entre alcaldías: por eso en Valle solo se aplican puntos con número de calle y a ≤ 25 km de la sucursal.
- Overpass exige un `User-Agent` (si no, responde 406).
