-- Consultas para detectar qué NO está ligado entre ventas de Zettle y citas (pestaña Clientas > "Sin ligar").
-- Solo lectura. Requiere 061_zettle_recibos.sql y 062_tarj_recibos.sql.

-- Recibos de Zettle sin ligar: ni una cita del sistema ni un evento del Google Calendar (misma cuenta, fecha a ≤45 días) trae ese número.
create or replace view zettle_sin_cita as
select z.zettle_uuid, z.sucursal_nombre, z.numero, z.fecha, z.servicios, z.total, z.metodo_pago
from zettle_recibos z
where not exists (
  select 1 from citas c
  where c.ticket_zettle ~ '\d'
    and (regexp_match(c.ticket_zettle, '\d+'))[1]::bigint = z.numero
    and z.cuenta = case when c.sucursal_nombre in ('Valle', 'Polanco') then 'valle_polanco' else lower(c.sucursal_nombre) end
    and abs(z.fecha - c.fecha) <= 45
) and not exists (
  select 1 from tarj_recibos e
  where z.numero = any (e.recibos)
    and z.cuenta = case when e.sucursal in ('Valle', 'Polanco') then 'valle_polanco' else lower(e.sucursal) end
    and abs(z.fecha - e.fecha) <= 45
);

-- Citas de cobro (la sesión en que se vendió el paquete) ya completadas, sin número de recibo de Zettle.
create or replace view citas_cobro_sin_recibo as
select c.id, c.clienta_id, c.clienta_nombre, c.sucursal_nombre, c.fecha, c.hora_inicio, c.servicio, c.sesion_numero, c.total_pagado, c.metodo_pago
from citas c
where c.estado = 'completada' and c.es_cobro and c.fecha >= '2026-01-01'
  and (c.ticket_zettle is null or c.ticket_zettle !~ '\d');
