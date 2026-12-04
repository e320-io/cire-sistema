-- Vista de lectura para la pestaña "Clientas": una fila por clienta con su domicilio + lo que ya hay en el sistema
-- (paquetes, ventas, citas y tarjeta de lealtad). Solo lectura; no cambia ninguna tabla.
-- Índices por clienta_id (no existían): necesarios para que la vista responda en milisegundos.
create index if not exists citas_clienta_idx on citas (clienta_id);
create index if not exists paquetes_clienta_idx on paquetes (clienta_id);
create index if not exists paquetes_ticket_idx on paquetes (ticket_id) where ticket_id is not null;
create index if not exists tickets_clienta_idx on tickets (clienta_id);
analyze citas; analyze paquetes; analyze tickets;

create or replace view clientas_resumen as
select
  c.id, c.nombre, c.telefono, c.email, c.sucursal_id, c.sucursal_nombre,
  c.colonia, c.alcaldia, c.cp, c.lat, c.lng, c.geo_precision, c.direccion,
  c.como_nos_conocio, c.fecha_ingreso, c.created_at,
  coalesce(p.n_paquetes, 0)          as n_paquetes,
  coalesce(p.n_activos, 0)           as n_paquetes_activos,
  coalesce(p.sesiones_total, 0)      as sesiones_total,
  coalesce(p.sesiones_usadas, 0)     as sesiones_usadas,
  coalesce(p.ingreso_paquetes, 0)    as ingreso_paquetes,
  coalesce(t.ingreso_tickets, 0)     as ingreso_tickets,
  coalesce(p.ingreso_paquetes, 0) + coalesce(t.ingreso_tickets, 0) as ingreso_total,
  coalesce(t.n_tickets, 0)           as n_tickets_sueltos,
  p.servicio_top,
  ci.ultima_cita, ci.proxima_cita, coalesce(ci.n_completadas, 0) as n_citas_completadas,
  exists (select 1 from tarjetas_lealtad tl where tl.clienta_id = c.id::text) as tiene_tarjeta
from clientas c
left join lateral (
  select count(*) n_paquetes, count(*) filter (where activo) n_activos,
         sum(total_sesiones) filter (where activo) sesiones_total,
         sum(sesiones_usadas) filter (where activo) sesiones_usadas,
         sum(precio) ingreso_paquetes,
         (select servicio from paquetes x where x.clienta_id = c.id group by servicio order by count(*) desc, max(fecha_compra) desc limit 1) servicio_top
  from paquetes where clienta_id = c.id
) p on true
left join lateral (
  -- tickets que NO pertenecen a un paquete (evita contar dos veces la misma venta)
  select count(*) n_tickets, sum(total) ingreso_tickets
  from tickets tk where tk.clienta_id = c.id
    and not exists (select 1 from paquetes pq where pq.ticket_id = tk.id)
) t on true
left join lateral (
  select max(fecha) filter (where estado = 'completada') ultima_cita,
         min(fecha) filter (where estado = 'agendada' and fecha >= current_date) proxima_cita,
         count(*) filter (where estado = 'completada') n_completadas
  from citas where clienta_id = c.id
) ci on true;
