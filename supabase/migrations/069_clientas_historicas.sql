-- Clientas "antiguas": fichas del POS (tabla clientas) con UNA fila por persona y sucursal.
-- El POS crea una ficha por visita, así que una misma persona puede tener decenas de fichas (Valle: ~18,000 fichas); aquí se deja una sola,
-- la que mejor información tiene (con punto en el mapa, luego con correo, luego la más antigua). La clave de persona es el celular (últimos 10 dígitos);
-- las fichas sin celular se dejan tal cual (una por ficha). La pestaña Clientas resta las que ya están en el calendario (por ficha o por celular).
-- Solo lectura. La expresión del celular es exactamente la del índice clientas_tel10_idx (no cambiarla o la consulta se vuelve lenta).
create or replace view clientas_historicas as
select distinct on (sucursal_nombre, coalesce(nullif(right(regexp_replace(coalesce(telefono, ''), '\D', '', 'g'), 10), ''), id::text))
  id, nombre, telefono,
  nullif(right(regexp_replace(coalesce(telefono, ''), '\D', '', 'g'), 10), '') as tel10,
  email, sucursal_id, sucursal_nombre, colonia, alcaldia, cp, lat, lng, geo_precision, direccion, como_nos_conocio, fecha_ingreso, created_at
from clientas
order by sucursal_nombre, coalesce(nullif(right(regexp_replace(coalesce(telefono, ''), '\D', '', 'g'), 10), ''), id::text),
  (lat is null), (coalesce(btrim(email), '') = ''), (coalesce(btrim(direccion), '') = ''), created_at, id;

notify pgrst, 'reload schema';
