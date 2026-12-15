-- Captura de wallet por recepción al terminar la sesión (Coapa): la ficha sale vacía y recepción anota, con la clienta enfrente,
-- qué paquete se hace, de cuántas sesiones y cuál sesión fue hoy. Eso manda sobre el cálculo del Calendar para ese paquete
-- (sync-tarjetas lo respeta cada noche). Una fila por clienta + paquete + día.
create table if not exists tarj_captura (
  id          uuid primary key default gen_random_uuid(),
  clienta_id  uuid not null references tarj_clientas(id) on delete cascade,
  paquete     text not null,
  total       int,                       -- null = sin total fijo (facial, moldeo…)
  sesion_n    int not null check (sesion_n >= 0),   -- sesión que se hizo ese día = sellos del paquete
  fecha       date not null,
  usuario     text,
  creado_en   timestamptz not null default now(),
  unique (clienta_id, paquete, fecha)
);
create index if not exists tarj_captura_clienta on tarj_captura (clienta_id, paquete, fecha desc);
alter table tarj_captura enable row level security;  -- sin políticas: solo las funciones (service role)
