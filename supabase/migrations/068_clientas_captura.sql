-- Captura desde la pestaña Clientas (ver también 063: tablas clientas_ajustes y clientas_recibos_manuales).
-- Siguen el modelo de la app (tablas escritas con la clave pública del navegador, como clientas o tickets).

-- Domicilio: quién y cuándo lo capturó (las columnas del domicilio ya existen, 059). geo_fuente = 'equipo' marca lo capturado a mano.
alter table clientas
  add column if not exists domicilio_capturado_por text,
  add column if not exists domicilio_capturado_en timestamptz;

-- Consulta de recibos de Zettle SIN datos de clienta (mismo detalle que ya tiene la tabla tickets): para comprobar que el número capturado
-- existe y sugerir candidatos al completar un paquete sin ticket.
create or replace view zettle_recibos_consulta as
select numero, cuenta, fecha, total, servicios, sucursal_nombre from zettle_recibos;
