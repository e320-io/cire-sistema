-- Números de recibo de Zettle que recepción anota en la descripción de cada evento del Google Calendar ("#4130").
-- Los llena la función `recibos-calendario` (solo lectura sobre Calendar). Tabla AISLADA: RLS activo y sin políticas.
create table if not exists tarj_recibos (
  sucursal       text not null,
  evento_id      text not null,
  fecha          date not null,
  titulo         text,
  tel            text,               -- celular de 10 dígitos tomado del título del evento ("🧊Nombre 5512345678")
  recibos        bigint[] not null,  -- números encontrados en la descripción
  fragmento      text,               -- texto alrededor del primer número (para auditar)
  actualizado_en timestamptz not null default now(),
  primary key (sucursal, evento_id)
);
create index if not exists tarj_recibos_tel on tarj_recibos (sucursal, tel);
alter table tarj_recibos enable row level security;
