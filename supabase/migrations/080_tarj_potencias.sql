-- Potencias del equipo láser por zona y sesión, capturadas por la cosmetóloga al escanear la tarjeta de la clienta.
-- Mismo formato que citas.parametros_equipo del POS (zona, valores "000/000", realizada/perdida, razón), pero ligadas a la tarjeta
-- (que sale del Calendar), porque la mayoría de las sesiones no tiene cita en el POS. Dato clínico: solo lo leen las funciones (usuario del sistema).
create table if not exists tarj_potencias (
  id            uuid primary key default gen_random_uuid(),
  tarj_id       uuid not null references tarj_clientas(id) on delete cascade,
  fecha         date not null,
  paquete       text,
  sesion_n      int,
  zona          text not null,
  valores       text not null default '',
  estado        text not null default 'realizada' check (estado in ('realizada','perdida')),
  razon         text,
  capturado_por text,
  creado_en     timestamptz not null default now(),
  unique (tarj_id, fecha, zona)
);
create index if not exists tarj_potencias_clienta on tarj_potencias (tarj_id, fecha desc);
alter table tarj_potencias enable row level security;  -- sin políticas: solo las funciones (service role)
