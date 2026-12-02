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
