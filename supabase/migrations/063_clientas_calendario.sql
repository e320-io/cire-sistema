-- Vista de lectura: las clientas que salen del Google Calendar (tablas tarj_*, las llena sync-tarjetas) + su domicilio
-- (clientas, empatada por celular dentro de la misma sucursal) + sus compras (recibos de Zettle ligados por número de
-- recibo + tickets del POS, ver 061_zettle_recibos.sql).
-- NO incluye `token` (código privado de la tarjeta) ni `sin_asignar`/`titulo_calendario`: las tablas tarj_* siguen
-- aisladas para el navegador; esta vista solo expone nombre, celular y avance de sellos, igual que ya expone `clientas`.
-- Requiere: 059 (columnas de domicilio), 060 (clientas_resumen), 061 (zettle_recibos) y 062 (tarj_recibos).

-- Índice por celular normalizado (10 dígitos) + sucursal: sin él el empate recorre las 34 mil clientas por cada fila.
create index if not exists clientas_tel10_idx on clientas (sucursal_nombre, (right(regexp_replace(coalesce(telefono, ''), '\D', '', 'g'), 10)));
analyze clientas;

-- Captura desde la pestaña Clientas (el equipo completa lo que falta en la misma fila). Tablas escritas con la clave pública, como el resto de la app.
-- Celular de una clienta del calendario que no lo trae en el título de su evento: el calendario es la fuente y no se modifica desde aquí,
-- así que se guarda aparte y las vistas lo usan como "celular efectivo".
create table if not exists clientas_ajustes (
  tarj_id        uuid primary key,                                  -- tarj_clientas.id (estable entre lecturas del calendario)
  telefono       text not null check (telefono ~ '^[0-9]{10}$'),
  capturado_por  text,
  capturado_en   timestamptz not null default now()
);
-- Número(s) de recibo de Zettle capturados a mano para un paquete (anticipo y liquidación); las vistas lo tratan como un recibo más ligado.
create table if not exists clientas_recibos_manuales (
  id             uuid primary key default gen_random_uuid(),
  tarj_id        uuid not null,
  sucursal       text not null,
  paquete_nombre text not null,
  fecha_ref      date,                                              -- primera sesión del paquete (referencia)
  numeros        bigint[] not null,
  capturado_por  text,
  capturado_en   timestamptz not null default now()
);
create unique index if not exists clientas_recibos_manuales_paquete on clientas_recibos_manuales (tarj_id, paquete_nombre);

-- Auxiliares para decidir si un concepto (de un recibo de Zettle o de un ticket del POS) menciona el servicio de un paquete:
-- compara palabras de 5+ letras del nombre del paquete (sin acentos, sin palabras genéricas como "combo" o "laser") contra el concepto.
create or replace function cire_norm(t text) returns text language sql immutable as $$
  select btrim(regexp_replace(lower(translate(coalesce(t, ''), 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunaeiouun')), '[^a-z ]', ' ', 'g'))
$$;
create or replace function cire_menciona(paquete text, concepto text) returns boolean language sql immutable as $$
  select exists (
    select 1 from unnest(regexp_split_to_array(public.cire_norm(paquete), ' +')) w
    where length(w) >= 5
      and w <> all (array['combo', 'paquete', 'sesiones', 'sesion', 'laser', 'promo', 'depilacion', 'mantenimiento', 'completo', 'completa', 'completas', 'cambia', 'regalo'])
      and position(w in public.cire_norm(concepto)) > 0)
$$;

-- Nombre normalizado de dos palabras (sin acentos, emojis ni letras sueltas como la "a" de "a Brenda"): sirve para empatar una clienta del
-- calendario con su ficha por NOMBRE cuando no hay celular o no coincide.
-- (usa public.cire_norm con esquema: un índice sobre esta función se evalúa con una ruta de búsqueda restringida)
create or replace function cire_nom2(t text) returns text language sql immutable as $$
  select coalesce((select string_agg(w, ' ' order by o) from (
           select w, o from unnest(regexp_split_to_array(public.cire_norm(t), ' +')) with ordinality u(w, o) where length(w) > 1 order by o limit 2) q), '')
$$;
create index if not exists clientas_nom2_idx on clientas (sucursal_nombre, (cire_nom2(nombre)));
create index if not exists clientas_tel10_global_idx on clientas ((right(regexp_replace(coalesce(telefono, ''), '\D', '', 'g'), 10)));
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
  -- un elemento por paquete (sin sesiones): la lista muestra los sellos DESGLOSADOS, nunca la suma de paquetes.
  -- 'ticket' = el paquete tiene un recibo ligado: hay un número en el evento de alguna de sus sesiones, o el concepto de algún recibo
  -- de la clienta menciona su servicio (así el ticket de un paquete nuevo anotado en la sesión 4 de otro paquete no lo deja "sin ticket"),
  -- o hay un ticket del POS que lo menciona o se registró cerca de su primera sesión.
  coalesce(p.paquetes, '[]'::jsonb) as paquetes,
  coalesce(zt.ingreso, 0) as ingreso_zettle,
  coalesce(zt.n_recibos, 0) as n_recibos_zettle,
  zt.ultima as ultima_compra,
  coalesce(pos.ingreso, 0) as ingreso_pos,
  -- cómo se empató la ficha: 'celular' (misma sucursal), 'otra_sucursal' (mismo celular, ficha de otra sucursal) o 'nombre' (nombre completo único; conviene verificar)
  c.via as ficha_via, c.ficha_sucursal as ficha_sucursal,
  -- celular capturado a mano en el dashboard (el calendario no lo traía) y el de la ficha empatada (para sugerirlo)
  t.tel_manual as telefono_manual, c.ficha_telefono as ficha_telefono
from (
  -- celular efectivo: el del título del evento o, si no lo trae, el capturado a mano (clientas_ajustes)
  select tc.id, tc.sucursal, coalesce(tc.tel, aj.telefono) as tel, tc.nombre, tc.nivel, tc.estricta, (tc.tel is null and aj.telefono is not null) as tel_manual
  from tarj_clientas tc left join clientas_ajustes aj on aj.tarj_id = tc.id
) t
left join lateral (
  -- Ficha de la clienta en `clientas`: (1) mismo celular en la misma sucursal; (2) mismo celular en OTRA sucursal (si hay varias, la de la sucursal
  -- con su última cita; la ficha NO se mueve de sucursal porque sus paquetes, tickets y citas llevan esa sucursal); (3) mismo nombre completo
  -- en la misma sucursal, solo si es único (evita confundir homónimas).
  select * from (
    select c.id, c.colonia, c.alcaldia, c.cp, c.lat, c.lng, c.geo_precision, c.direccion, c.como_nos_conocio, c.fecha_ingreso, c.created_at,
           c.sucursal_nombre as ficha_sucursal, c.telefono as ficha_telefono, (c.lat is not null) as tiene_geo,
           case when c.sucursal_nombre = t.sucursal then 1 else 2 end as rango,
           case when c.sucursal_nombre = t.sucursal then 'celular' else 'otra_sucursal' end as via,
           (select max(ci.fecha) from citas ci where ci.clienta_id = c.id) as ultima_cita_ficha
    from clientas c
    where t.tel is not null and right(regexp_replace(coalesce(c.telefono, ''), '\D', '', 'g'), 10) = t.tel
    union all
    select c.id, c.colonia, c.alcaldia, c.cp, c.lat, c.lng, c.geo_precision, c.direccion, c.como_nos_conocio, c.fecha_ingreso, c.created_at,
           c.sucursal_nombre, c.telefono, (c.lat is not null), 3, 'nombre', (select max(ci.fecha) from citas ci where ci.clienta_id = c.id)
    from clientas c
    where c.sucursal_nombre = t.sucursal and cire_nom2(c.nombre) = cire_nom2(t.nombre) and cire_nom2(t.nombre) like '% %'
      and (select count(*) from clientas c3 where c3.sucursal_nombre = t.sucursal and cire_nom2(c3.nombre) = cire_nom2(t.nombre)) = 1
  ) x
  order by x.rango, x.ultima_cita_ficha desc nulls last, x.tiene_geo desc, x.created_at limit 1
) c on true
left join lateral (
  -- Recibos de Zettle ligados por número de recibo, desde (a) las citas de CUALQUIER ficha de esta clienta (mismo celular y sucursal,
  -- porque hay fichas duplicadas) y (b) la descripción de sus eventos en el Google Calendar. Cada recibo cuenta una sola vez.
  select count(*) n_recibos, sum(q.total) ingreso, max(q.fecha) ultima, array_agg(q.numero) numeros,
         string_agg(regexp_replace(lower(translate(coalesce(array_to_string(q.servicios, ' '), ''), 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunaeiouun')), '[^a-z ]', ' ', 'g'), ' | ') conceptos
  from (
    select z.zettle_uuid, z.total, z.fecha, z.numero, z.servicios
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
    select z.zettle_uuid, z.total, z.fecha, z.numero, z.servicios
    from tarj_recibos e
    cross join lateral unnest(e.recibos) n(num)
    join zettle_recibos z
      on z.numero = n.num
     and z.cuenta = case when e.sucursal in ('Valle', 'Polanco') then 'valle_polanco' else lower(e.sucursal) end
     and abs(z.fecha - e.fecha) <= 180
    where t.tel is not null and e.sucursal = t.sucursal and e.tel = t.tel
    union
    -- números capturados a mano en el dashboard para esta clienta (clientas_recibos_manuales)
    select z.zettle_uuid, z.total, z.fecha, z.numero, z.servicios
    from clientas_recibos_manuales m
    cross join lateral unnest(m.numeros) n(num)
    join zettle_recibos z
      on z.numero = n.num
     and z.cuenta = case when m.sucursal in ('Valle', 'Polanco') then 'valle_polanco' else lower(m.sucursal) end
    where m.tarj_id = t.id
  ) q
) zt on true
left join lateral (
  -- Tickets del POS (fuente manual) de cualquier ficha de esta clienta (mismo celular y sucursal): conceptos y fechas, para la marca `ticket` de los paquetes
  select string_agg(cire_norm(array_to_string(tk.servicios, ' ')), ' | ') conceptos, array_agg(tk.fecha) fechas
  from clientas c2 join tickets tk on tk.clienta_id = c2.id and tk.fuente = 'manual'
  where t.tel is not null and c2.sucursal_nombre = t.sucursal
    and right(regexp_replace(coalesce(c2.telefono, ''), '\D', '', 'g'), 10) = t.tel -- misma expresión que clientas_tel10_idx (si cambia, la base no usa el índice)
) posc on true
left join lateral (
  select count(*) n_paquetes,
         count(*) filter (where pq.estado = 'activo') n_activos,
         sum(pq.total) filter (where pq.estado = 'activo') total_activos,
         sum(pq.sellos) filter (where pq.estado = 'activo') sellos_activos,
         (select x.nombre from tarj_paquetes x where x.clienta_id = t.id
            order by (x.estado = 'activo') desc, x.ultima desc nulls last limit 1) paquete_actual,
         max(pq.ultima) ultima_cita,
         min((pq.proxima->>'fecha')::date) filter (where pq.estado = 'activo' and pq.proxima is not null) proxima_cita,
         bool_or(pq.estado = 'activo' and pq.proxima is null) cita_abierta,
         jsonb_agg(jsonb_build_object('nombre', pq.nombre, 'sellos', pq.sellos, 'total', pq.total, 'estado', pq.estado, 'mant', pq.mant, 'regalo', pq.regalo,
           'supuesto', pq.total_supuesto, 'tipo', pq.tipo, 'proxima', pq.proxima->>'fecha', 'ultima', pq.ultima,
           'primera', (select min((s->>'fecha')::date) from jsonb_array_elements(coalesce(pq.sesiones, '[]'::jsonb)) s where s->>'fecha' is not null),
           'ticket', (
             exists (
               select 1 from tarj_recibos e
               cross join lateral unnest(e.recibos) n(num)
               join zettle_recibos z on z.numero = n.num
                and z.cuenta = case when e.sucursal in ('Valle', 'Polanco') then 'valle_polanco' else lower(e.sucursal) end
                and abs(z.fecha - e.fecha) <= 180
               where e.sucursal = t.sucursal and e.tel = t.tel
                 and e.fecha in (select (s->>'fecha')::date from jsonb_array_elements(coalesce(pq.sesiones, '[]'::jsonb)) s where s->>'fecha' is not null))
             or cire_menciona(pq.nombre, zt.conceptos)
             -- un número capturado a mano para este paquete (existe en Zettle de la cuenta de la sucursal)
             or exists (select 1 from clientas_recibos_manuales m cross join lateral unnest(m.numeros) n(num)
                        join zettle_recibos z on z.numero = n.num and z.cuenta = case when m.sucursal in ('Valle', 'Polanco') then 'valle_polanco' else lower(m.sucursal) end
                        where m.tarj_id = t.id and m.paquete_nombre = pq.nombre)
             -- el POS (calculado una vez por clienta en `posc`): un ticket manual cuyo concepto menciona el servicio,
             -- o registrado a ≤45 días de la primera sesión del paquete
             or cire_menciona(pq.nombre, posc.conceptos)
             or exists (select 1 from unnest(coalesce(posc.fechas, '{}'::date[])) d
                        where abs(d - (select min((s->>'fecha')::date) from jsonb_array_elements(coalesce(pq.sesiones, '[]'::jsonb)) s where s->>'fecha' is not null)) <= 45)
           )) order by pq.orden) paquetes
  from tarj_paquetes pq where pq.clienta_id = t.id
) p on true
left join lateral (
  select ingreso_paquetes from clientas_resumen where id = c.id
) r on true
left join lateral (
  -- Tickets del POS del sistema (fuente manual) de esta clienta que NO son uno de los recibos de Zettle ya contados arriba
  select count(*) n, sum(tk.total) ingreso
  from tickets tk
  where tk.clienta_id = c.id and tk.fuente = 'manual'
    and not (array(select m[1]::bigint from regexp_matches(coalesce(tk.ticket_zettle, ''), '[0-9]{2,9}', 'g') m) && coalesce(zt.numeros, '{}'::bigint[]))
) pos on true;

-- Recibos ligados a cada clienta (para listarlos en la ficha, junto a sus paquetes): los de Zettle (por número en citas o en eventos
-- del Calendar) y los tickets del POS que no son ese mismo recibo. Misma lógica que las compras ligadas de la vista de arriba.
create or replace view clientas_calendario_recibos as
select t.id as tarj_id, x.numero, x.fecha, x.total, x.servicios, x.metodo_pago, x.origen
from (
  -- celular efectivo: el del título del evento o, si no lo trae, el capturado a mano (clientas_ajustes)
  select tc.id, tc.sucursal, coalesce(tc.tel, aj.telefono) as tel, tc.nombre, tc.nivel, tc.estricta, (tc.tel is null and aj.telefono is not null) as tel_manual
  from tarj_clientas tc left join clientas_ajustes aj on aj.tarj_id = tc.id
) t
cross join lateral (
  with zr as (
    select z.numero, z.fecha, z.total, z.servicios, z.metodo_pago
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
    select z.numero, z.fecha, z.total, z.servicios, z.metodo_pago
    from tarj_recibos e
    cross join lateral unnest(e.recibos) n(num)
    join zettle_recibos z
      on z.numero = n.num
     and z.cuenta = case when e.sucursal in ('Valle', 'Polanco') then 'valle_polanco' else lower(e.sucursal) end
     and abs(z.fecha - e.fecha) <= 180
    where t.tel is not null and e.sucursal = t.sucursal and e.tel = t.tel
    union
    select z.numero, z.fecha, z.total, z.servicios, z.metodo_pago
    from clientas_recibos_manuales m
    cross join lateral unnest(m.numeros) n(num)
    join zettle_recibos z
      on z.numero = n.num
     and z.cuenta = case when m.sucursal in ('Valle', 'Polanco') then 'valle_polanco' else lower(m.sucursal) end
    where m.tarj_id = t.id
  )
  select zr.numero, zr.fecha, zr.total, zr.servicios, zr.metodo_pago, 'zettle'::text origen from zr
  union all
  select null::bigint, tk.fecha, tk.total, tk.servicios, tk.metodo_pago, 'pos'::text
  from tickets tk
  where tk.fuente = 'manual'
    and tk.clienta_id = (select c2.id from clientas c2
                         where t.tel is not null and c2.sucursal_nombre = t.sucursal
                           and right(regexp_replace(coalesce(c2.telefono, ''), '\D', '', 'g'), 10) = t.tel
                         order by (c2.lat is not null) desc, c2.created_at limit 1)
    and not (array(select m[1]::bigint from regexp_matches(coalesce(tk.ticket_zettle, ''), '[0-9]{2,9}', 'g') m) && coalesce((select array_agg(zr2.numero) from zr zr2), '{}'::bigint[]))
) x;

-- Detalle de los paquetes de una clienta (para la vista previa de su tarjeta en la ficha). Igual que la tarjeta real, sin token.
create or replace view clientas_calendario_paquetes as
select clienta_id as tarj_id, orden, nombre, tipo, combo, mant, regalo, total, total_supuesto, sellos, por_confirmar,
       estado, proxima, ultima, leyendas, sesiones
from tarj_paquetes;
