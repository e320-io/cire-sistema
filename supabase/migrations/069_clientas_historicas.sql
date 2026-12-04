-- Clientas "antiguas": fichas del POS (tabla clientas) con UNA fila por persona y sucursal.
-- El POS crea una ficha por visita, así que una misma persona puede tener decenas de fichas (Valle: ~18,000 fichas) y muchas no traen celular.
-- Clave de persona: el NOMBRE COMPLETO normalizado (sin acentos ni signos, minúsculas) cuando tiene al menos dos palabras; si no, el celular (últimos 10 dígitos)
-- y, si tampoco hay, la propia ficha. De cada persona se deja la ficha con mejor información (con punto en el mapa, luego con correo, luego con dirección, luego la más antigua).
-- `nfull` se expone para que la pestaña reste las que ya están en el calendario (mismo nombre completo, misma ficha o mismo celular).
-- Solo lectura. La expresión del celular es exactamente la del índice clientas_tel10_idx.
create or replace view clientas_historicas as
with b as (
  select c.id, c.nombre, c.telefono, c.email, c.sucursal_id, c.sucursal_nombre, c.colonia, c.alcaldia, c.cp, c.lat, c.lng, c.geo_precision, c.direccion,
         c.como_nos_conocio, c.fecha_ingreso, c.created_at,
         nullif(right(regexp_replace(coalesce(c.telefono, ''), '\D', '', 'g'), 10), '') as tel10,
         regexp_replace(public.cire_norm(c.nombre), ' +', ' ', 'g') as nfull
  from clientas c
)
select distinct on (sucursal_nombre, case when nfull like '% %' then nfull else coalesce(tel10, id::text) end)
  id, nombre, telefono, tel10, nfull, email, sucursal_id, sucursal_nombre, colonia, alcaldia, cp, lat, lng, geo_precision, direccion, como_nos_conocio, fecha_ingreso, created_at
from b
order by sucursal_nombre, case when nfull like '% %' then nfull else coalesce(tel10, id::text) end,
  (lat is null), (coalesce(btrim(email), '') = ''), (coalesce(btrim(direccion), '') = ''), created_at, id;

notify pgrst, 'reload schema';
