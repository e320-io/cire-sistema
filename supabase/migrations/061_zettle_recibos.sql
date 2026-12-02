-- Recibos de Zettle (tal como los devuelve la API de compras, solo últimos 3 años) para ligar compras con clientas
-- por el NÚMERO DE RECIBO que recepción anota en la cita ("#4130").
-- Tabla AISLADA (RLS sin políticas): el navegador no la lee; solo las vistas de abajo exponen totales por clienta.
-- NO se guarda en tickets.ticket_num a propósito: App.nextTicketNum() toma el mayor ticket_num de la tabla para numerar
-- los tickets del POS, y los números de Zettle (miles) lo desordenarían.
create table if not exists zettle_recibos (
  zettle_uuid     text primary key,
  cuenta          text not null,                 -- coapa | metepec | oriente | valle_polanco (cuenta Zettle compartida)
  numero          bigint not null,               -- purchaseNumber = el "#4130" del recibo
  fecha           date not null,
  sucursal_nombre text,
  servicios       text[],
  total           numeric,
  metodo_pago     text,
  cargado_en      timestamptz not null default now(),
  unique (cuenta, numero)
);
alter table zettle_recibos enable row level security;

-- Compras ligadas a cada clienta: cita con número de recibo → recibo de Zettle (misma cuenta, fecha a ≤45 días).
-- Un recibo cuenta una sola vez por clienta aunque lo citen varias sesiones.
create or replace view zettle_por_clienta as
select l.clienta_id, count(*) as n_recibos, sum(z.total) as ingreso, max(z.fecha) as ultima_compra,
       array_agg(z.numero) as numeros, array_agg(z.cuenta) as cuentas
from (
  select distinct c.clienta_id, z.zettle_uuid
  from citas c
  join zettle_recibos z
    on z.numero = (regexp_match(c.ticket_zettle, '\d+'))[1]::bigint
   and z.cuenta = case when c.sucursal_nombre in ('Valle', 'Polanco') then 'valle_polanco' else lower(c.sucursal_nombre) end
   and abs(z.fecha - c.fecha) <= 45
  where c.clienta_id is not null and c.ticket_zettle ~ '\d'
) l
join zettle_recibos z using (zettle_uuid)
group by l.clienta_id;
