-- Consultas para detectar qué NO está ligado entre ventas de Zettle y citas (pestaña Clientas > "Sin ligar").
-- Solo lectura. Requiere 061_zettle_recibos.sql y 062_tarj_recibos.sql (y la tabla tickets del POS).

-- Recibos de Zettle sin ligar: ni una cita del sistema, ni un evento del Google Calendar, ni un ticket del POS (misma cuenta/sucursal, fecha a ≤180 días), ni un número capturado a mano en el dashboard
-- trae ese número. Cada campo puede traer DOS números (anticipo y liquidación) y se revisan todos.
create or replace view zettle_sin_cita as
select z.zettle_uuid, z.sucursal_nombre, z.numero, z.fecha, z.servicios, z.total, z.metodo_pago
from zettle_recibos z
where not exists (
  select 1 from citas c
  cross join lateral regexp_matches(c.ticket_zettle, '[0-9]{2,9}', 'g') m
  where c.ticket_zettle ~ '[0-9]'
    and m[1]::bigint = z.numero
    and z.cuenta = case when c.sucursal_nombre in ('Valle', 'Polanco') then 'valle_polanco' else lower(c.sucursal_nombre) end
    and abs(z.fecha - c.fecha) <= 180
) and not exists (
  select 1 from tarj_recibos e
  where z.numero = any (e.recibos)
    and z.cuenta = case when e.sucursal in ('Valle', 'Polanco') then 'valle_polanco' else lower(e.sucursal) end
    and abs(z.fecha - e.fecha) <= 180
) and not exists (
  select 1 from tickets t
  cross join lateral regexp_matches(t.ticket_zettle, '[0-9]{2,9}', 'g') m
  where t.fuente = 'manual' and t.ticket_zettle ~ '[0-9]'
    and m[1]::bigint = z.numero
    and t.sucursal_nombre = z.sucursal_nombre
    and abs(z.fecha - t.fecha) <= 180
) and not exists (
  select 1 from clientas_recibos_manuales m
  where z.numero = any (m.numeros)
    and z.cuenta = case when m.sucursal in ('Valle', 'Polanco') then 'valle_polanco' else lower(m.sucursal) end
);

-- Citas de cobro (la sesión en que se vendió el paquete) ya completadas, sin número de recibo de Zettle.
create or replace view citas_cobro_sin_recibo as
select c.id, c.clienta_id, c.clienta_nombre, c.sucursal_nombre, c.fecha, c.hora_inicio, c.servicio, c.sesion_numero, c.total_pagado, c.metodo_pago
from citas c
where c.estado = 'completada' and c.es_cobro and c.fecha >= '2026-01-01'
  and (c.ticket_zettle is null or c.ticket_zettle !~ '\d');
