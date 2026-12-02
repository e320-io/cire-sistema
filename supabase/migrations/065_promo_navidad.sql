-- Promo Navidad 2026: actualiza precio_promo (y MSI) del catálogo del POS según PROMOS NAVIDAD 2026.
-- Solo toca los servicios listados; el resto conserva su promo actual. No cambia precios regulares.
-- Ejecutar en Supabase Dashboard > SQL Editor
update public.catalogo as c set precio_promo = v.promo, msi = coalesce(v.msi, c.msi)
from (values
  ('Bikini Básico Mujer (8 ses)', 2000, '{3}'::integer[]),
  ('Sexy Bikini Mujer (8 ses)', 2250, '{3}'::integer[]),
  ('French Bikini Mujer (8 ses)', 3000, '{3}'::integer[]),
  ('Bikini Brazilian Mujer (8 ses)', 3500, '{3}'::integer[]),
  ('Crack Mujer (8 ses)', 1625, '{3}'::integer[]),
  ('Glúteos Mujer (8 ses)', 2250, '{3}'::integer[]),
  ('Medias Piernas Mujer (8 ses)', 3000, '{3}'::integer[]),
  ('Piernas Completas Mujer (8 ses)', 4500, '{3}'::integer[]),
  ('Brazos Completos Mujer (8 ses)', 3750, '{3}'::integer[]),
  ('Medios Brazos Mujer (8 ses)', 2500, '{3}'::integer[]),
  ('Axilas Mujer (8 ses)', 1500, '{3}'::integer[]),
  ('Espalda Completa Mujer (8 ses)', 4500, '{3}'::integer[]),
  ('Media Espalda Mujer (8 ses)', 2250, '{3}'::integer[]),
  ('Abdomen Mujer (8 ses)', 2000, '{3}'::integer[]),
  ('Línea de Abdomen Mujer (8 ses)', 1250, '{3}'::integer[]),
  ('Pecho Mujer (8 ses)', 2500, '{3}'::integer[]),
  ('Rostro Completo Mujer (8 ses)', 2500, '{3}'::integer[]),
  ('Bigote Mujer (8 ses)', 1000, '{3}'::integer[]),
  ('Mentón Mujer (8 ses)', 1000, '{3}'::integer[]),
  ('Patillas Mujer (8 ses)', 1000, '{3}'::integer[]),
  ('Rostro Completo Hombre (8 ses)', 2500, '{3}'::integer[]),
  ('Bigote Hombre (8 ses)', 1000, '{3}'::integer[]),
  ('Mentón Hombre (8 ses)', 1000, '{3}'::integer[]),
  ('Patillas Hombre (8 ses)', 1000, '{3}'::integer[]),
  ('Medio Rostro Mujer (8 ses)', 2000, '{3}'::integer[]),
  ('Combo Axilas Mujer (8 ses)', 5500, '{3}'::integer[]),
  ('Combo Bikini Mujer (8 ses)', 4500, '{3}'::integer[]),
  ('Combo Piernas Mujer (8 ses)', 7000, '{3,6}'::integer[]),
  ('Combo Playa Básico Mujer (8 ses)', 7000, '{3,6}'::integer[]),
  ('Combo Sexy Básico Mujer (8 ses)', 8000, '{3,6}'::integer[]),
  ('Combo Playa Sexy Mujer (8 ses)', 7000, '{3,6}'::integer[]),
  ('Combo Sexy Sexy Mujer (8 ses)', 8000, '{3,6}'::integer[]),
  ('Combo Playa French Mujer (8 ses)', 7000, '{3,6}'::integer[]),
  ('Combo Sexy French Mujer (8 ses)', 8000, '{3,6}'::integer[]),
  ('Combo Playa Brazilian Mujer (8 ses)', 7000, '{3,6}'::integer[]),
  ('Combo Sexy Brazilian Mujer (8 ses)', 8000, '{3,6}'::integer[]),
  ('Combo Rostro Mujer (8 ses)', 9000, '{3,6,9}'::integer[]),
  ('Cuerpo Completo Mujer (8 ses)', 9500, '{3,6,9}'::integer[]),
  ('Skin Repair (10 ses)', null::integer, null::integer[]),
  ('Cire Lift 1 sesión', 3000, '{3}'::integer[]),
  ('Cire Lift 2 sesiones', 5500, '{3}'::integer[]),
  ('Cire Body 1 sesión', null::integer, null::integer[]),
  ('Cire Body 6 sesiones', null::integer, null::integer[]),
  ('Cire Body 12 sesiones', null::integer, null::integer[]),
  ('Moldeo Cire-Na 1 ses', null::integer, null::integer[]),
  ('Moldeo Cire-Na 6 ses', null::integer, null::integer[]),
  ('Moldeo Cire-Na 12 ses', null::integer, null::integer[]),
  ('Cire Sculpt Anti 1 ses', null::integer, null::integer[]),
  ('Cire Sculpt Anti 6 ses', null::integer, null::integer[]),
  ('Cire Sculpt Anti 12 ses', null::integer, null::integer[]),
  ('DRENAJE LINFATICO', 700, null::integer[])
) as v(nombre, promo, msi)
where lower(btrim(c.nombre)) = lower(btrim(v.nombre));

-- Servicios nuevos
insert into public.catalogo (nombre, categoria, tipo, precio, sesiones, msi, orden) values
  ('Skin Clearance (1 ses)', 'Faciales', 'servicio', 649, 1, '{}', 1000),
  ('Skin Clearance (5 ses)', 'Faciales', 'servicio', 2500, 5, '{}', 1000),
  ('Skin Clearance (10 ses)', 'Faciales', 'servicio', 4500, 10, '{}', 1000),
  ('Cire Lift Corporal 1 sesión', 'Cire Lift (HIFU 4D)', 'servicio', 3000, 1, '{3}', 1000),
  ('Cire Lift Corporal 2 sesiones', 'Cire Lift (HIFU 4D)', 'servicio', 5500, 2, '{3}', 1000),
  ('Drenaje Linfático (5 ses)', 'Paquetes Especiales', 'servicio', 3750, 5, '{}', 1000),
  ('Drenaje Linfático (10 ses)', 'Paquetes Especiales', 'servicio', 5999, 10, '{}', 1000)
on conflict do nothing;
