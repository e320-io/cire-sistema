-- Vista de lectura: las clientas que salen del Google Calendar (tablas tarj_*, las llena sync-tarjetas) + su domicilio
-- (clientas, empatada por celular dentro de la misma sucursal) + sus compras (recibos de Zettle ligados por número de
-- recibo + tickets del POS, ver 061_zettle_recibos.sql).
-- NO incluye `token` (código privado de la tarjeta) ni `sin_asignar`/`titulo_calendario`: las tablas tarj_* siguen
-- aisladas para el navegador; esta vista solo expone nombre, celular y avance de sellos, igual que ya expone `clientas`.
-- Requiere: 059 (columnas de domicilio), 060 (clientas_resumen), 061 (zettle_recibos) y 062 (tarj_recibos).

-- Índice por celular normalizado (10 dígitos) + sucursal: sin él el empate recorre las 34 mil clientas por cada fila.
create index if not exists clientas_tel10_idx on clientas (sucursal_nombre, (right(regexp_replace(coalesce(telefono, ''), '\D', '', 'g'), 10)));
analyze clientas;

create or replace view clientas_calendario as
select
  t.id as id, t.sucursal as sucursal_nombre, t.tel as telefono, t.nombre, t.nivel, t.estricta,
  c.id as clienta_id, c.colonia, c.alcaldia, c.cp, c.lat, c.lng, c.geo_precision, c.direccion,
  c.como_nos_conocio, c.fecha_ingreso, null::timestamptz as created_at,
  coalesce(p.n_paquetes, 0) as n_paquetes,
  coalesce(p.n_activos, 0) as n_paquetes_activos,
  coalesce(p.total_activos, 0) as sesiones_total,
  coalesce(p.sellos_activos, 0) as sesiones_usadas,
  p.paquete_actual as servicio_top,
  p.ultima_cita, p.proxima_cita, coalesce(p.cita_abierta, false) as cita_abierta,
  -- Compras ligadas = recibos de Zettle (por el número que recepción anota en la cita) + tickets del POS que no sean ese mismo recibo
  coalesce(zt.ingreso, 0) + coalesce(pos.ingreso, 0) as ingreso_total,
  coalesce(r.ingreso_paquetes, 0) as ingreso_paquetes,
  coalesce(zt.n_recibos, 0) + coalesce(pos.n, 0) as n_ventas,
  0 as n_tickets_sueltos, true as tiene_tarjeta,
  -- un elemento por paquete (sin sesiones): la lista muestra los sellos DESGLOSADOS, nunca la suma de paquetes
  coalesce(p.paquetes, '[]'::jsonb) as paquetes,
  coalesce(zt.ingreso, 0) as ingreso_zettle,
  coalesce(zt.n_recibos, 0) as n_recibos_zettle,
  zt.ultima as ultima_compra,
  coalesce(pos.ingreso, 0) as ingreso_pos
from tarj_clientas t
left join lateral (
  select id, colonia, alcaldia, cp, lat, lng, geo_precision, direccion, como_nos_conocio, fecha_ingreso
  from clientas c
  where t.tel is not null and c.sucursal_nombre = t.sucursal
    and right(regexp_replace(coalesce(c.telefono, ''), '\D', '', 'g'), 10) = t.tel
  order by (c.lat is not null) desc, c.created_at limit 1
) c on true
left join lateral (
  select count(*) n_paquetes,
         count(*) filter (where estado = 'activo') n_activos,
         sum(total) filter (where estado = 'activo') total_activos,
         sum(sellos) filter (where estado = 'activo') sellos_activos,
         (select nombre from tarj_paquetes x where x.clienta_id = t.id
            order by (estado = 'activo') desc, ultima desc nulls last limit 1) paquete_actual,
         max(ultima) ultima_cita,
         min((proxima->>'fecha')::date) filter (where estado = 'activo' and proxima is not null) proxima_cita,
         bool_or(estado = 'activo' and proxima is null) cita_abierta,
         jsonb_agg(jsonb_build_object('nombre', nombre, 'sellos', sellos, 'total', total, 'estado', estado, 'mant', mant, 'regalo', regalo,
           'supuesto', total_supuesto, 'tipo', tipo, 'proxima', proxima->>'fecha', 'ultima', ultima) order by orden) paquetes
  from tarj_paquetes where clienta_id = t.id
) p on true
left join lateral (
  select ingreso_paquetes from clientas_resumen where id = c.id
) r on true
left join lateral (
  -- Recibos de Zettle ligados por número de recibo, desde (a) las citas de CUALQUIER ficha de esta clienta (mismo celular y sucursal,
  -- porque hay fichas duplicadas) y (b) la descripción de sus eventos en el Google Calendar. Cada recibo cuenta una sola vez.
  select count(*) n_recibos, sum(q.total) ingreso, max(q.fecha) ultima, array_agg(q.numero) numeros
  from (
    select z.zettle_uuid, z.total, z.fecha, z.numero
    from clientas cc
    join citas ci on ci.clienta_id = cc.id and ci.ticket_zettle ~ '[0-9]'
    cross join lateral regexp_matches(ci.ticket_zettle, '[0-9]{2,9}', 'g') mi
    join zettle_recibos z
      on z.numero = mi[1]::bigint
     and z.cuenta = case when ci.sucursal_nombre in ('Valle', 'Polanco') then 'valle_polanco' else lower(ci.sucursal_nombre) end
     and abs(z.fecha - ci.fecha) <= 180
    where t.tel is not null and cc.sucursal_nombre = t.sucursal
      and right(regexp_replace(coalesce(cc.telefono, ''), '\D', '', 'g'), 10) = t.tel
    union
    -- números anotados en la descripción de los eventos del Google Calendar de esta clienta (tarj_recibos, 062)
    select z.zettle_uuid, z.total, z.fecha, z.numero
    from tarj_recibos e
    cross join lateral unnest(e.recibos) n(num)
    join zettle_recibos z
      on z.numero = n.num
     and z.cuenta = case when e.sucursal in ('Valle', 'Polanco') then 'valle_polanco' else lower(e.sucursal) end
     and abs(z.fecha - e.fecha) <= 180
    where t.tel is not null and e.sucursal = t.sucursal and e.tel = t.tel
  ) q
) zt on true
left join lateral (
  -- Tickets del POS del sistema (fuente manual) de esta clienta que NO son uno de los recibos de Zettle ya contados arriba
  select count(*) n, sum(tk.total) ingreso
  from tickets tk
  where tk.clienta_id = c.id and tk.fuente = 'manual'
    and not (array(select m[1]::bigint from regexp_matches(coalesce(tk.ticket_zettle, ''), '[0-9]{2,9}', 'g') m) && coalesce(zt.numeros, '{}'::bigint[]))
) pos on true;

-- Detalle de los paquetes de una clienta (para la vista previa de su tarjeta en la ficha). Igual que la tarjeta real, sin token.
create or replace view clientas_calendario_paquetes as
select clienta_id as tarj_id, orden, nombre, tipo, combo, mant, regalo, total, total_supuesto, sellos, por_confirmar,
       estado, proxima, ultima, leyendas, sesiones
from tarj_paquetes;
