-- Teléfono de la clienta y número de sesiones del paquete en ventas por anuncio.
-- Ejecutar en Supabase Dashboard > SQL Editor
alter table ventas_anuncios add column if not exists telefono text;
alter table ventas_anuncios add column if not exists sesiones integer;
