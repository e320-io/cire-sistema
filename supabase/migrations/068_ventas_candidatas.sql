-- Candidatas a venta por anuncio, sacadas de los eventos ROJOS de Google Calendar (primera cita de una clienta nueva).
-- Las llena la función `ventas-candidatas` (solo lectura sobre Calendar) y se revisan en Meta Ads > Rendimiento > Ventas ("Por revisar").
-- Una candidata NO cuenta en el ROI hasta que alguien la agrega a `ventas_anuncios`.
--   nueva:      pendiente de revisar
--   agregada:   ya es una venta por anuncio (venta_id)
--   descartada: no vino de anuncio (recomendada, recompra, orgánica…)
-- Ejecutar en Supabase Dashboard > SQL Editor
create table if not exists ventas_candidatas (
  id                uuid primary key default gen_random_uuid(),
  sucursal          text not null,
  evento_id         text not null,
  fecha             date not null,
  nombre            text not null default '',
  telefono          text,
  titulo            text not null default '',
  descripcion       text not null default '',
  servicio          text,
  paquete           text not null default '',
  precio_sugerido   numeric(12,2),
  anticipo_sugerido numeric(12,2),
  recibos           int[] not null default '{}',
  estado            text not null default 'nueva' check (estado in ('nueva','agregada','descartada')),
  venta_id          uuid,
  actualizado_en    timestamptz not null default now(),
  unique (sucursal, evento_id)
);
create index if not exists ventas_candidatas_fecha_idx on ventas_candidatas (fecha);

-- Misma política abierta que ventas_anuncios (acceso con la anon key).
alter table ventas_candidatas enable row level security;
drop policy if exists "ventas_candidatas_todo" on ventas_candidatas;
create policy "ventas_candidatas_todo" on ventas_candidatas for all using (true) with check (true);

-- Sincronización diaria (7:00 am México = 13:00 UTC) del mes en curso. Requiere pg_net y haber desplegado la función.
-- select cron.schedule('ventas-candidatas-diario', '0 13 * * *', $$
--   select net.http_post(
--     url     := 'https://jsiobnixoibpanhnbxvj.supabase.co/functions/v1/ventas-candidatas',
--     headers := '{"Content-Type":"application/json","Authorization":"Bearer <ANON_KEY>"}'::jsonb,
--     body    := '{}'::jsonb);
-- $$);
